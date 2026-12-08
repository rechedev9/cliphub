package events

import (
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestBrokerPublishAndUnsubscribe(t *testing.T) {
	broker := NewBroker()
	defer broker.Close()

	ch1, unsub1 := broker.Subscribe()
	ch2, unsub2 := broker.Subscribe()
	defer unsub2()

	broker.Publish(Event{Topic: TopicJobs, Action: "created", ID: "job-1"})

	for idx, ch := range []<-chan Event{ch1, ch2} {
		select {
		case ev := <-ch:
			if ev.Topic != TopicJobs || ev.Action != "created" || ev.ID != "job-1" {
				t.Fatalf("sub %d got unexpected event: %+v", idx, ev)
			}
			if ev.Timestamp.IsZero() {
				t.Fatalf("sub %d got zero timestamp", idx)
			}
		case <-time.After(time.Second):
			t.Fatalf("sub %d timed out waiting for event", idx)
		}
	}

	unsub1()
	broker.Publish(Event{Topic: TopicVideos, Action: "ready", ID: "job-1"})

	select {
	case ev := <-ch1:
		t.Fatalf("unsubscribed channel received event: %+v", ev)
	default:
	}

	select {
	case ev := <-ch2:
		if ev.Topic != TopicVideos || ev.Action != "ready" {
			t.Fatalf("sub 2 got unexpected event: %+v", ev)
		}
	case <-time.After(time.Second):
		t.Fatal("sub 2 timed out waiting for second event")
	}
}

func TestBrokerDropsSlowSubscriberWithoutBlocking(t *testing.T) {
	broker := NewBroker()
	defer broker.Close()

	slow, unsubSlow := broker.Subscribe()
	defer unsubSlow()
	fast, unsubFast := broker.Subscribe()
	defer unsubFast()

	for i := range subscriberBufferSize + 25 {
		broker.Publish(Event{Topic: TopicStreams, Action: "progress", ID: fmt.Sprintf("s-%d", i)})
	}

	if len(slow) != subscriberBufferSize {
		t.Fatalf("slow buffer len = %d, want %d", len(slow), subscriberBufferSize)
	}
	if len(fast) != subscriberBufferSize {
		t.Fatalf("fast buffer len = %d, want %d", len(fast), subscriberBufferSize)
	}
}

func TestBrokerCloseAndConcurrentPublish(t *testing.T) {
	broker := NewBroker()
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, unsub := broker.Subscribe()
			defer unsub()
			for j := range 50 {
				broker.Publish(Event{Topic: TopicLibrary, Action: "updated", ID: fmt.Sprintf("m-%d", j)})
			}
		}()
	}
	wg.Wait()
	broker.Close()
	broker.Close()

	select {
	case <-broker.Done():
	default:
		t.Fatal("expected Done channel to be closed")
	}

	broker.Publish(Event{Topic: TopicAutopilot, Action: "discovered"})
}
