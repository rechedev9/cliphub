package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"log"
	"runtime/debug"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/httpapi"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/tasks"
)

type taskHandler func(context.Context, *asynq.Task) error

var _ httpapi.JobCanceler = (*inlineQueue)(nil)

const inlineDefaultQueue = "inline"

const inlineMinimumPendingTasks = 1024

const inlineParseAttemptTimeout = 15 * time.Minute

const inlineDiscardCompensationTimeout = 10 * time.Second

var (
	errInlineQueueFull      = errors.New("inline queue is full")
	errInlineQueueDiscarded = errors.New("inline queue task discarded during shutdown")
	errInlineQueueCanceled  = errors.New("inline queue task canceled")
)

type inlineTask struct {
	task       *asynq.Task
	id         string
	policy     inlineTaskPolicy
	transition func(error) error
	uniqueKey  inlineUniqueKey
	unique     bool
}

// inlineTaskPolicy describes work the desktop queue owns after a task leaves
// the FIFO. Only deterministic parser work is safe to retry automatically;
// recording and other media work remain terminal after one attempt.
type inlineTaskPolicy struct {
	attemptTimeout time.Duration
	maxRetries     int
}

func defaultInlineTaskPolicy(taskType string) inlineTaskPolicy {
	switch taskType {
	// A tactical analysis is one idempotent parse pass, so it retries like the
	// other demo scans rather than like a capture.
	case tasks.TypeParseDemo, tasks.TypeScanRoster, tasks.TypeAnalyzeTactical, tasks.TypeAnalyzeLibraryDemo:
		return inlineTaskPolicy{
			attemptTimeout: inlineParseAttemptTimeout,
			maxRetries:     1,
		}
	default:
		return inlineTaskPolicy{}
	}
}

// inlineUniqueKey identifies the logical work a unique task represents. For
// task types with a tasks.UniqueScope (one capture per job, one compose per
// job, one render per job+variant) the identity is that scope; otherwise the
// payload bytes.
type inlineUniqueKey struct {
	queue    string
	taskType string
	identity [sha256.Size]byte
}

func inlineUniqueKeyFor(queue string, task *asynq.Task) inlineUniqueKey {
	key := inlineUniqueKey{queue: queue, taskType: task.Type()}
	if scope, ok := tasks.UniqueScope(task); ok {
		key.identity = sha256.Sum256([]byte(scope))
	} else {
		key.identity = sha256.Sum256(task.Payload())
	}
	return key
}

type inlineUniqueLock struct {
	taskID    string
	expiresAt time.Time
}

// isCaptureTaskType reports whether a task records with CS2/HLAE. Capture
// tasks run on a dedicated serial lane: the recorder launches a single
// cs2.exe, so two concurrent captures — even for different jobs — collide
// with "cs2.exe is already running". Every other task type keeps the
// concurrent worker pool; see isRenderTaskType for the renders it holds back.
func isCaptureTaskType(taskType string) bool {
	return taskType == tasks.TypeRecordDemo || taskType == tasks.TypeCinematic
}

// isRenderTaskType reports whether a task is an FFmpeg render. A render does
// not start while a capture is queued or running: minutes of FFmpeg next to
// CS2 and HLAE compete for CPU, memory, disk and NVENC and can cost capture
// frames. Parses, scans and downloads still run: they are short or
// network-bound, and the user is waiting on them.
func isRenderTaskType(taskType string) bool {
	switch taskType {
	case tasks.TypeComposeFinal, tasks.TypeRenderVariant, tasks.TypeRenderStreamClip, tasks.TypeRenderTimeline:
		return true
	default:
		return false
	}
}

type inlineTaskQueue struct {
	mu     sync.Mutex
	ready  *sync.Cond
	tasks  []inlineTask
	closed bool
	max    int
}

func newInlineTaskQueue(maxPending int) *inlineTaskQueue {
	queue := &inlineTaskQueue{max: maxPending}
	queue.ready = sync.NewCond(&queue.mu)
	return queue
}

func (q *inlineTaskQueue) push(ctx context.Context, task inlineTask, transition func(error) error) error {
	q.mu.Lock()
	defer q.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return applyInlineEnqueueTransition(transition, err)
	}
	if q.closed {
		return applyInlineEnqueueTransition(transition, fmt.Errorf("inline queue is shut down"))
	}
	if len(q.tasks) >= q.max {
		return applyInlineEnqueueTransition(transition, errInlineQueueFull)
	}
	if err := applyInlineEnqueueTransition(transition, nil); err != nil {
		return err
	}
	q.tasks = append(q.tasks, task)
	q.ready.Signal()
	return nil
}

// pop waits for the oldest task that runnable accepts (any task when runnable
// is nil) and takes it out of the FIFO, keeping the order of the rest. A
// background task only runs when no other accepted task is waiting.
func (q *inlineTaskQueue) pop(runnable func(inlineTask) bool) (inlineTask, bool) {
	q.mu.Lock()
	defer q.mu.Unlock()
	for !q.closed {
		if task, ok := q.take(runnable, false); ok {
			return task, true
		}
		if task, ok := q.take(runnable, true); ok {
			return task, true
		}
		q.ready.Wait()
	}
	return inlineTask{}, false
}

// take removes the oldest accepted task that is, or is not, background work.
// The caller holds q.mu.
func (q *inlineTaskQueue) take(runnable func(inlineTask) bool, background bool) (inlineTask, bool) {
	for index, task := range q.tasks {
		if isBackgroundTask(task) != background || (runnable != nil && !runnable(task)) {
			continue
		}
		copy(q.tasks[index:], q.tasks[index+1:])
		q.tasks[len(q.tasks)-1] = inlineTask{}
		q.tasks = q.tasks[:len(q.tasks)-1]
		if len(q.tasks) == 0 {
			q.tasks = nil
		}
		return task, true
	}
	return inlineTask{}, false
}

// isBackgroundTask is library analysis: a full demo scan nobody waits on, so
// a Crear parse or scan queued after it still runs first.
func isBackgroundTask(task inlineTask) bool {
	return task.task != nil && task.task.Type() == tasks.TypeAnalyzeLibraryDemo
}

// wake makes waiting workers look at the FIFO again after the answer of their
// runnable filter changed. It takes the lock so a worker cannot miss it
// between checking the filter and waiting.
func (q *inlineTaskQueue) wake() {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.ready.Broadcast()
}

// remove takes every pending task that matches out of the FIFO, keeping the
// order of the rest.
func (q *inlineTaskQueue) remove(matches func(inlineTask) bool) []inlineTask {
	q.mu.Lock()
	defer q.mu.Unlock()
	var removed []inlineTask
	kept := q.tasks[:0]
	for _, task := range q.tasks {
		if matches(task) {
			removed = append(removed, task)
			continue
		}
		kept = append(kept, task)
	}
	for i := len(kept); i < len(q.tasks); i++ {
		q.tasks[i] = inlineTask{}
	}
	q.tasks = kept
	if len(q.tasks) == 0 {
		q.tasks = nil
	}
	return removed
}

func (q *inlineTaskQueue) close() []inlineTask {
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.closed {
		return nil
	}
	q.closed = true
	discarded := q.tasks
	q.tasks = nil
	q.ready.Broadcast()
	return discarded
}

type inlineQueue struct {
	handlers      map[string]taskHandler
	concurrency   int
	observability *obs.Recorder

	ctx          context.Context
	tasks        *inlineTaskQueue
	captureTasks *inlineTaskQueue
	wg           sync.WaitGroup
	stopClose    func() bool
	nextID       atomic.Uint64

	// captures counts the capture tasks queued or running; renders wait
	// while it is above zero.
	captures atomic.Int64

	closeMu      sync.Mutex
	closeStarted bool
	closeDone    chan struct{}
	closeErr     error

	uniqueMu    sync.Mutex
	uniqueLocks map[inlineUniqueKey]inlineUniqueLock
	now         func() time.Time

	// running maps a job id to its attempts in flight, so CancelJob can stop
	// one job without touching the others.
	runningMu    sync.Mutex
	running      map[string]map[*inlineRunningAttempt]struct{}
	runningTypes map[string]int
}

type inlineRunningAttempt struct {
	cancel   context.CancelFunc
	canceled bool
	taskType string
}

func newInlineQueue(handlers map[string]taskHandler, concurrency int) *inlineQueue {
	if concurrency < 1 {
		concurrency = 1
	}
	maxPending := inlineMinimumPendingTasks
	if workerBuffer := concurrency * 2; workerBuffer > maxPending {
		maxPending = workerBuffer
	}
	return &inlineQueue{
		handlers:     handlers,
		concurrency:  concurrency,
		tasks:        newInlineTaskQueue(maxPending),
		captureTasks: newInlineTaskQueue(maxPending),
		closeDone:    make(chan struct{}),
		uniqueLocks:  make(map[inlineUniqueKey]inlineUniqueLock),
		now:          time.Now,
		running:      make(map[string]map[*inlineRunningAttempt]struct{}),
		runningTypes: make(map[string]int),
	}
}

func (q *inlineQueue) withObservability(rec *obs.Recorder) *inlineQueue {
	q.observability = rec
	return q
}

func (q *inlineQueue) Start(ctx context.Context) {
	q.ctx = ctx
	q.stopClose = context.AfterFunc(ctx, q.closePending)
	for i := 0; i < q.concurrency; i++ {
		q.wg.Add(1)
		go q.run(ctx, q.tasks, q.poolRunnable)
	}
	// The capture lane always has exactly one worker; see isCaptureTaskType.
	q.wg.Add(1)
	go q.run(ctx, q.captureTasks, nil)
}

// poolRunnable holds renders and library analysis back while a capture is
// queued or running, so neither competes with CS2 for the CPU and GPU.
func (q *inlineQueue) poolRunnable(task inlineTask) bool {
	if task.task == nil || q.captures.Load() == 0 {
		return true
	}
	return !isRenderTaskType(task.task.Type()) && !isBackgroundTask(task)
}

// releaseCaptures records that n capture tasks left the capture lane and wakes
// the pool when none remain, so the renders it held back can start.
func (q *inlineQueue) releaseCaptures(n int) {
	if n > 0 && q.captures.Add(int64(-n)) == 0 {
		q.tasks.wake()
	}
}

func (q *inlineQueue) Enqueue(task *asynq.Task, opts ...asynq.Option) (*asynq.TaskInfo, error) {
	return q.enqueue(task, nil, opts...)
}

// EnqueueWithTransition serializes a caller-owned state transition with the
// queue's admission decision. The callback receives nil for accepted work or
// the rejection error for duplicate/full/shutdown decisions. Accepted work is
// not visible to workers until the callback succeeds. If shutdown later
// discards accepted work before completion, the callback runs again with
// errInlineQueueDiscarded so its durable state can be compensated. The
// admission invocation runs while queue locks serialize the transition with
// task visibility, so it must not call Enqueue or EnqueueWithTransition on
// this queue. The later discard invocation runs without those queue locks.
func (q *inlineQueue) EnqueueWithTransition(task *asynq.Task, transition func(error) error, opts ...asynq.Option) (*asynq.TaskInfo, error) {
	return q.enqueue(task, transition, opts...)
}

func (q *inlineQueue) enqueue(task *asynq.Task, transition func(error) error, opts ...asynq.Option) (*asynq.TaskInfo, error) {
	if task == nil {
		return nil, applyInlineEnqueueTransition(transition, fmt.Errorf("inline queue cannot enqueue nil task"))
	}
	if handler, ok := q.handlers[task.Type()]; !ok || handler == nil {
		return nil, applyInlineEnqueueTransition(transition, fmt.Errorf("inline queue handler is not configured for %s", task.Type()))
	}
	if q.ctx == nil {
		return nil, applyInlineEnqueueTransition(transition, fmt.Errorf("inline queue is not started"))
	}
	options, err := parseInlineEnqueueOptions(opts)
	if err != nil {
		return nil, applyInlineEnqueueTransition(transition, err)
	}
	id := fmt.Sprintf("inline-%d", q.nextID.Add(1))
	policy := defaultInlineTaskPolicy(task.Type())
	if options.maxRetry != nil && *options.maxRetry != policy.maxRetries {
		return nil, applyInlineEnqueueTransition(transition, fmt.Errorf(
			"inline queue retry policy for %s is %d, got %d",
			task.Type(), policy.maxRetries, *options.maxRetry,
		))
	}
	queued := inlineTask{task: task, id: id, policy: policy, transition: transition}
	if options.uniqueTTL > 0 {
		queued.unique = true
		queued.uniqueKey = inlineUniqueKeyFor(options.queue, task)
	}
	if err := q.push(queued, options.uniqueTTL, transition); err != nil {
		obs.EmitTrace(obs.WithTrace(context.Background(), obs.TraceContext{JobID: obs.TaskJobID(task.Payload()), Operation: task.Type()}), obs.TraceEntry{Event: "task.rejected", Level: "error", Message: err.Error()})
		return nil, err
	}
	queuedMessage := "Task accepted by the local queue"
	if isRenderTaskType(task.Type()) && q.captures.Load() > 0 {
		queuedMessage = "Task accepted by the local queue; it starts after the capture"
	}
	obs.EmitTrace(obs.WithTrace(context.Background(), obs.TraceContext{JobID: obs.TaskJobID(task.Payload()), Operation: task.Type()}), obs.TraceEntry{Event: "task.queued", Message: queuedMessage})
	return &asynq.TaskInfo{
		ID:        id,
		Queue:     options.queue,
		Type:      task.Type(),
		Payload:   task.Payload(),
		Headers:   task.Headers(),
		State:     asynq.TaskStatePending,
		Retried:   0,
		MaxRetry:  policy.maxRetries,
		Timeout:   policy.attemptTimeout,
		Retention: 0,
	}, nil
}

// CancelJob drops the pending tasks of one job and cancels its attempts in
// flight. A dropped task is compensated like a shutdown discard, and a
// canceled attempt fails through its handler's own terminal path. It reports
// whether there was anything to stop. A task between the FIFO and its first
// attempt is missed, so a caller that must be sure calls again.
func (q *inlineQueue) CancelJob(jobID uuid.UUID) bool {
	return q.cancelTasks(jobID, "")
}

func (q *inlineQueue) CancelTask(jobID uuid.UUID, taskType string) bool {
	return q.cancelTasks(jobID, taskType)
}

func (q *inlineQueue) cancelTasks(jobID uuid.UUID, taskType string) bool {
	id := jobID.String()
	matches := func(task inlineTask) bool {
		return task.task != nil && obs.TaskJobID(task.task.Payload()) == id && (taskType == "" || task.task.Type() == taskType)
	}
	// Same order as closing: take the tasks under the unique lock, then
	// compensate outside it with each lease still installed.
	q.uniqueMu.Lock()
	pending := q.tasks.remove(matches)
	captures := q.captureTasks.remove(matches)
	pending = append(pending, captures...)
	q.uniqueMu.Unlock()
	q.releaseCaptures(len(captures))
	for _, task := range pending {
		if err := applyInlineDiscardTransition(task, errInlineQueueCanceled); err != nil {
			log.Printf("inline queue: %v", err)
		}
		q.releaseUnique(task)
	}

	q.runningMu.Lock()
	attempts := q.running[id]
	stopped := 0
	for attempt := range attempts {
		if taskType != "" && attempt.taskType != taskType {
			continue
		}
		attempt.canceled = true
		attempt.cancel()
		stopped++
	}
	q.runningMu.Unlock()
	return len(pending) > 0 || stopped > 0
}

func (q *inlineQueue) trackAttempt(jobID, taskType string, cancel context.CancelFunc) *inlineRunningAttempt {
	attempt := &inlineRunningAttempt{cancel: cancel, taskType: taskType}
	if jobID == "" {
		return attempt
	}
	q.runningMu.Lock()
	defer q.runningMu.Unlock()
	if q.running[jobID] == nil {
		q.running[jobID] = make(map[*inlineRunningAttempt]struct{})
	}
	q.running[jobID][attempt] = struct{}{}
	return attempt
}

// untrackAttempt reports whether CancelJob canceled the attempt.
func (q *inlineQueue) untrackAttempt(jobID string, attempt *inlineRunningAttempt) bool {
	q.runningMu.Lock()
	defer q.runningMu.Unlock()
	delete(q.running[jobID], attempt)
	if len(q.running[jobID]) == 0 {
		delete(q.running, jobID)
	}
	return attempt.canceled
}

func (q *inlineQueue) Shutdown(ctx context.Context) error {
	if q.stopClose != nil {
		q.stopClose()
	}
	closeErr := q.closePendingWithin(ctx)
	done := make(chan struct{})
	go func() {
		q.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
		return closeErr
	case <-ctx.Done():
		return errors.Join(closeErr, ctx.Err())
	}
}

func (q *inlineQueue) closePending() {
	ctx, cancel := context.WithTimeout(context.Background(), inlineDiscardCompensationTimeout)
	defer cancel()
	if err := q.closePendingWithin(ctx); err != nil {
		log.Printf("inline queue: close pending tasks: %v", err)
	}
}

func (q *inlineQueue) closePendingWithin(ctx context.Context) error {
	q.closeMu.Lock()
	if q.closeStarted {
		done := q.closeDone
		q.closeMu.Unlock()
		select {
		case <-done:
			q.closeMu.Lock()
			err := q.closeErr
			q.closeMu.Unlock()
			return err
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	q.closeStarted = true
	q.closeMu.Unlock()

	err := q.finishClosePending(ctx)
	q.closeMu.Lock()
	q.closeErr = err
	close(q.closeDone)
	q.closeMu.Unlock()
	return err
}

func (q *inlineQueue) finishClosePending(ctx context.Context) error {
	// Serialize closing with unique admission, then release the lock before
	// durable compensation. Each lease remains installed until its callback
	// finishes, so a re-drive cannot overtake the state transition.
	q.uniqueMu.Lock()
	discarded := q.tasks.close()
	captures := q.captureTasks.close()
	discarded = append(discarded, captures...)
	q.uniqueMu.Unlock()
	q.releaseCaptures(len(captures))

	var errs []error
	for index, task := range discarded {
		if err := ctx.Err(); err != nil {
			for _, remaining := range discarded[index:] {
				q.releaseUnique(remaining)
			}
			errs = append(errs, fmt.Errorf(
				"discard compensation stopped with %d task(s) unresolved: %w",
				len(discarded)-index,
				err,
			))
			break
		}
		if err := q.compensateDiscardedWithin(ctx, task); err != nil {
			errs = append(errs, err)
			q.releaseUnique(task)
			if ctx.Err() != nil {
				for _, remaining := range discarded[index+1:] {
					q.releaseUnique(remaining)
				}
				errs = append(errs, fmt.Errorf(
					"discard compensation stopped with %d task(s) unresolved: %w",
					len(discarded)-index,
					ctx.Err(),
				))
				break
			}
			continue
		}
		q.releaseUnique(task)
	}
	return errors.Join(errs...)
}

var demoReadingTasks = map[string]bool{
	tasks.TypeParseDemo:          true,
	tasks.TypeScanRoster:         true,
	tasks.TypeAnalyzeTactical:    true,
	tasks.TypeAnalyzeLibraryDemo: true,
}

func (q *inlineQueue) run(ctx context.Context, lane *inlineTaskQueue, runnable func(inlineTask) bool) {
	defer q.wg.Done()
	for {
		queued, ok := lane.pop(runnable)
		if !ok {
			return
		}
		q.runPopped(ctx, queued)
		if lane == q.captureTasks {
			q.releaseCaptures(1)
		}
	}
}

func (q *inlineQueue) runPopped(ctx context.Context, queued inlineTask) {
	task := queued.task
	if task == nil {
		return
	}
	handler := q.handlers[task.Type()]
	if handler == nil {
		log.Printf("inline queue: no handler for %s", task.Type())
		return
	}
	q.countRunning(task.Type(), 1)
	defer q.countRunning(task.Type(), -1)
	err := q.process(ctx, queued, handler)
	if err != nil {
		log.Printf("inline queue: %s failed: %v", task.Type(), err)
	}
	// Hand the heap back to Windows now: Go would keep the ~80 MB a demo
	// parse leaves for minutes, while CS2 starts its capture.
	if demoReadingTasks[task.Type()] {
		debug.FreeOSMemory()
	}
}

func (q *inlineQueue) process(ctx context.Context, queued inlineTask, handler taskHandler) error {
	err, handlerStarted := q.handle(ctx, queued, handler)
	if !handlerStarted && ctx.Err() != nil {
		// The task has already left the pending FIFO, so closePending cannot see
		// it. Compensate only when cancellation wins before the first handler
		// attempt. Once a handler starts, its own terminal path owns the durable
		// failure detail and must not be overwritten by admission compensation.
		q.compensateDiscarded(queued)
		q.releaseUnique(queued)
		return err
	}
	// The uniqueness lease belongs to the logical task, including all of its
	// attempts. Release it only after success or retry exhaustion so the
	// desktop's explicit Retry action can enqueue the task again after the
	// queue no longer owns it.
	q.releaseUnique(queued)
	return err
}

func (q *inlineQueue) handle(ctx context.Context, queued inlineTask, handler taskHandler) (error, bool) {
	var err error
	handlerStarted := false
	jobID := obs.TaskJobID(queued.task.Payload())
	for attempt := 0; attempt <= queued.policy.maxRetries; attempt++ {
		if parentErr := ctx.Err(); parentErr != nil {
			return parentErr, handlerStarted
		}

		attemptCtx := tasks.WithTaskAttempt(ctx, attempt, queued.policy.maxRetries)
		attemptCtx = obs.WithTrace(attemptCtx, obs.TraceContext{JobID: jobID, AttemptID: uuid.NewString(), Operation: queued.task.Type(), Attempt: attempt + 1})
		attemptCtx, cancel := context.WithCancel(attemptCtx)
		cancelTimeout := func() {}
		if queued.policy.attemptTimeout > 0 {
			attemptCtx, cancelTimeout = context.WithTimeout(attemptCtx, queued.policy.attemptTimeout)
		}
		running := q.trackAttempt(jobID, queued.task.Type(), cancel)
		handlerStarted = true
		startedAt := time.Now()
		err = executeTracedTask(attemptCtx, queued.task, handler)
		canceledByJob := q.untrackAttempt(jobID, running)
		cancelTimeout()
		cancel()
		q.recordAttemptSpan(queued.task.Type(), err, time.Since(startedAt))
		if err == nil {
			return nil, handlerStarted
		}
		if ctx.Err() != nil {
			return err, handlerStarted
		}
		if canceledByJob {
			// A handler leaves the durable state active on a non-final
			// attempt, expecting a retry that a canceled job never gets.
			if attempt < queued.policy.maxRetries {
				if compensateErr := applyInlineDiscardTransition(queued, errInlineQueueCanceled); compensateErr != nil {
					log.Printf("inline queue: %v", compensateErr)
				}
			}
			return err, handlerStarted
		}
		// The handler marks a failure no retry can change, such as a POV demo.
		if attempt == queued.policy.maxRetries || errors.Is(err, asynq.SkipRetry) {
			return err, handlerStarted
		}
		log.Printf(
			"inline queue: %s attempt %d failed, retrying: %v",
			queued.task.Type(), attempt+1, err,
		)
	}
	return err, handlerStarted
}

func (q *inlineQueue) recordAttemptSpan(name string, err error, duration time.Duration) {
	if q.observability == nil {
		return
	}
	result := "ok"
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		result = "timeout"
	case errors.Is(err, context.Canceled):
		result = "cancelled"
	case err != nil:
		result = "error"
	}
	_ = q.observability.RecordSpan(obs.Span{
		Stage:      obs.StageWorker,
		Name:       name,
		Result:     result,
		DurationMS: duration.Milliseconds(),
	})
	switch name {
	case tasks.TypeRecordDemo:
		_ = q.observability.RecordFunnel(obs.FunnelEvent{Name: "funnel.capture_completed", Outcome: result})
	case tasks.TypeRenderVariant, tasks.TypeComposeFinal, tasks.TypeRenderStreamClip, tasks.TypeRenderTimeline:
		_ = q.observability.RecordFunnel(obs.FunnelEvent{Name: "funnel.render_completed", Outcome: result})
	}
}

func executeTracedTask(ctx context.Context, task *asynq.Task, handler taskHandler) (err error) {
	started := time.Now()
	obs.EmitTrace(ctx, obs.TraceEntry{Event: "attempt.started", Message: "Task attempt started"})
	done := make(chan struct{})
	heartbeatStopped := make(chan struct{})
	go func() {
		defer close(heartbeatStopped)
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				obs.EmitTrace(ctx, obs.TraceEntry{Event: "attempt.heartbeat", Message: "Task attempt remains active", DurationMS: time.Since(started).Milliseconds()})
			}
		}
	}()
	defer func() {
		close(done)
		<-heartbeatStopped
		entry := obs.TraceEntry{Event: "attempt.finished", Message: "Task attempt completed", Outcome: "ok", DurationMS: time.Since(started).Milliseconds()}
		if recovered := recover(); recovered != nil {
			entry.Level, entry.Outcome, entry.Message = "error", "error", fmt.Sprintf("panic: %v\n%s", recovered, debug.Stack())
			obs.EmitTrace(ctx, entry)
			panic(recovered)
		}
		if err != nil {
			entry.Level, entry.Outcome, entry.Message = "error", "error", err.Error()
			if errors.Is(err, context.DeadlineExceeded) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
				entry.Outcome = "timeout"
			}
			if errors.Is(err, context.Canceled) || errors.Is(ctx.Err(), context.Canceled) {
				entry.Outcome = "cancelled"
			}
		}
		obs.EmitTrace(ctx, entry)
	}()
	return handler(ctx, task)
}

func (q *inlineQueue) compensateDiscarded(task inlineTask) {
	if err := applyInlineDiscardTransition(task, errInlineQueueDiscarded); err != nil {
		log.Printf("inline queue: %v", err)
	}
}

func (q *inlineQueue) compensateDiscardedWithin(ctx context.Context, task inlineTask) error {
	if task.transition == nil {
		return applyInlineDiscardTransition(task, errInlineQueueDiscarded)
	}
	done := make(chan error, 1)
	go func() {
		done <- applyInlineDiscardTransition(task, errInlineQueueDiscarded)
	}()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return fmt.Errorf("compensate discarded task %s: %w", task.id, ctx.Err())
	}
}

// applyInlineDiscardTransition tells the task's owner that accepted work will
// not run. reason is errInlineQueueDiscarded or errInlineQueueCanceled.
func applyInlineDiscardTransition(task inlineTask, reason error) error {
	if task.task != nil {
		entry := obs.TraceEntry{Event: "task.discarded", Level: "warn", Message: "Queued task discarded during shutdown", Outcome: "interrupted"}
		if errors.Is(reason, errInlineQueueCanceled) {
			entry.Message, entry.Outcome = "Task canceled with its job", "cancelled"
		}
		obs.EmitTrace(obs.WithTrace(context.Background(), obs.TraceContext{JobID: obs.TaskJobID(task.task.Payload()), Operation: task.task.Type()}), entry)
	}
	if task.transition == nil {
		return nil
	}
	if err := task.transition(reason); err != nil {
		return fmt.Errorf("compensate discarded task %s: %w", task.id, err)
	}
	return nil
}

type inlineEnqueueOptions struct {
	queue     string
	uniqueTTL time.Duration
	maxRetry  *int
}

func parseInlineEnqueueOptions(opts []asynq.Option) (inlineEnqueueOptions, error) {
	// Asynq does not expose options attached inside NewTask. Every current
	// uniqueness call site supplies Unique directly to Enqueue, which is the
	// option surface this local queue deliberately implements.
	result := inlineEnqueueOptions{queue: inlineDefaultQueue}
	for _, opt := range opts {
		if opt == nil {
			continue
		}
		switch opt.Type() {
		case asynq.QueueOpt:
			queue, ok := opt.Value().(string)
			if !ok {
				return inlineEnqueueOptions{}, fmt.Errorf("inline queue option %s has invalid queue value", opt.String())
			}
			if strings.TrimSpace(queue) == "" {
				return inlineEnqueueOptions{}, fmt.Errorf("queue name must contain one or more characters")
			}
			result.queue = queue
		case asynq.UniqueOpt:
			ttl, ok := opt.Value().(time.Duration)
			if !ok {
				return inlineEnqueueOptions{}, fmt.Errorf("inline queue option %s has invalid unique TTL", opt.String())
			}
			if ttl < time.Second {
				return inlineEnqueueOptions{}, fmt.Errorf("unique TTL cannot be less than 1s")
			}
			result.uniqueTTL = ttl
		case asynq.MaxRetryOpt:
			retries, ok := opt.Value().(int)
			if !ok {
				return inlineEnqueueOptions{}, fmt.Errorf("inline queue option %s has invalid retry value", opt.String())
			}
			result.maxRetry = &retries
		default:
			return inlineEnqueueOptions{}, fmt.Errorf("inline queue does not support option %s", opt.String())
		}
	}
	return result, nil
}

func (q *inlineQueue) push(task inlineTask, uniqueTTL time.Duration, transition func(error) error) error {
	if !isCaptureTaskType(task.task.Type()) {
		return q.pushLane(q.tasks, task, uniqueTTL, transition)
	}
	// Count the capture before it is visible, so no render starts between its
	// admission and its first attempt.
	q.captures.Add(1)
	err := q.pushLane(q.captureTasks, task, uniqueTTL, transition)
	if err != nil {
		q.releaseCaptures(1)
	}
	return err
}

func (q *inlineQueue) pushLane(lane *inlineTaskQueue, task inlineTask, uniqueTTL time.Duration, transition func(error) error) error {
	if !task.unique {
		return lane.push(q.ctx, task, transition)
	}
	q.uniqueMu.Lock()
	defer q.uniqueMu.Unlock()

	now := q.now()
	if lock, ok := q.uniqueLocks[task.uniqueKey]; ok && now.Before(lock.expiresAt) {
		return applyInlineEnqueueTransition(transition, asynq.ErrDuplicateTask)
	}
	if err := lane.push(q.ctx, task, transition); err != nil {
		return err
	}
	q.uniqueLocks[task.uniqueKey] = inlineUniqueLock{
		taskID:    task.id,
		expiresAt: now.Add(uniqueTTL),
	}
	return nil
}

func applyInlineEnqueueTransition(transition func(error) error, decision error) error {
	if transition == nil {
		return decision
	}
	if err := transition(decision); err != nil {
		if decision == nil {
			return fmt.Errorf("apply accepted inline queue transition: %w", err)
		}
		return fmt.Errorf("apply rejected inline queue transition after %v: %w", decision, err)
	}
	return decision
}

func (q *inlineQueue) releaseUnique(task inlineTask) {
	if !task.unique {
		return
	}
	q.uniqueMu.Lock()
	defer q.uniqueMu.Unlock()
	q.releaseUniqueLocked(task)
}

func (q *inlineQueue) releaseUniqueLocked(task inlineTask) {
	if !task.unique {
		return
	}
	lock, ok := q.uniqueLocks[task.uniqueKey]
	if ok && lock.taskID == task.id {
		delete(q.uniqueLocks, task.uniqueKey)
	}
}
