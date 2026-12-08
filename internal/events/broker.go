package events

import (
	"sync"
	"time"
)

type Topic string

const (
	TopicConnected Topic = "connected"
	TopicJobs      Topic = "jobs"
	TopicVideos    Topic = "videos"
	TopicStreams   Topic = "streams"
	TopicLibrary   Topic = "library"
	TopicAutopilot Topic = "autopilot"
)

const subscriberBufferSize = 64

type Event struct {
	Topic     Topic     `json:"topic"`
	Action    string    `json:"action,omitempty"`
	ID        string    `json:"id,omitempty"`
	Timestamp time.Time `json:"timestamp"`
}

type Publisher interface {
	Publish(event Event)
}

type Broker struct {
	mu          sync.RWMutex
	nextID      uint64
	subscribers map[uint64]chan Event
	closed      bool
	done        chan struct{}
}

func NewBroker() *Broker {
	return &Broker{
		subscribers: make(map[uint64]chan Event),
		done:        make(chan struct{}),
	}
}

func (b *Broker) Subscribe() (<-chan Event, func()) {
	ch := make(chan Event, subscriberBufferSize)
	if b == nil {
		return ch, func() {}
	}
	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		return ch, func() {}
	}
	b.nextID++
	id := b.nextID
	b.subscribers[id] = ch
	b.mu.Unlock()
	return ch, func() {
		b.mu.Lock()
		delete(b.subscribers, id)
		b.mu.Unlock()
	}
}

func (b *Broker) Publish(event Event) {
	if b == nil {
		return
	}
	if event.Timestamp.IsZero() {
		event.Timestamp = time.Now().UTC()
	}
	b.mu.RLock()
	defer b.mu.RUnlock()
	if b.closed {
		return
	}
	for _, ch := range b.subscribers {
		select {
		case ch <- event:
		default:
		}
	}
}

func (b *Broker) Done() <-chan struct{} {
	if b == nil {
		ch := make(chan struct{})
		close(ch)
		return ch
	}
	return b.done
}

func (b *Broker) Close() {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed {
		return
	}
	b.closed = true
	close(b.done)
	clear(b.subscribers)
}
