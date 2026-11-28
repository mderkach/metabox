package events

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"metabox/internal/clashapi"
	"metabox/internal/singbox"
)

// TrafficStream delivers valid samples from one connection to /traffic.
type TrafficStream func(ctx context.Context, sample func(up, down int64)) error

type trafficTracker struct {
	source   *ClashSource
	resolve  clashapi.Resolver
	identify func(context.Context) (singbox.RevisionIdentity, error)
	listener func(context.Context, int, int) string
	save     func(context.Context, string) error
	log      *slog.Logger
}

// NewTrafficStream records the loaded config only when the same managed process
// owns the pinned controller before connecting and at the first valid sample.
func NewTrafficStream(
	source *ClashSource, resolve clashapi.Resolver,
	identify func(context.Context) (singbox.RevisionIdentity, error),
	listener func(context.Context, int, int) string,
	save func(context.Context, string) error, log *slog.Logger,
) TrafficStream {
	tracker := trafficTracker{source: source, resolve: resolve, identify: identify, listener: listener, save: save, log: log}
	return tracker.stream
}

type trafficRun struct {
	revision singbox.RevisionIdentity
	listener string
}

func (t *trafficTracker) run(ctx context.Context, port int) trafficRun {
	if port == 0 {
		return trafficRun{}
	}
	revision, err := t.identify(ctx)
	if err != nil {
		return trafficRun{}
	}
	socket := t.listener(ctx, revision.PID, port)
	if socket == "" {
		return trafficRun{}
	}

	return trafficRun{revision: revision, listener: socket}
}

func (t *trafficTracker) stream(ctx context.Context, sample func(int64, int64)) error {
	settings, err := t.resolve(ctx)
	if err != nil {
		return err
	}

	src := t.source
	pinned, port := settings.PinLocalController(ctx)
	if port != 0 {
		src, err = src.WithController(pinned)
		if err != nil {
			return err
		}
	}

	before := t.run(ctx, port)
	first := true
	var pending string
	var retry time.Time

	streamCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	return src.Stream(streamCtx, "/traffic", func(line json.RawMessage) {
		var rates struct {
			Up   *int64 `json:"up"`
			Down *int64 `json:"down"`
		}
		if json.Unmarshal(line, &rates) != nil || rates.Up == nil || rates.Down == nil || *rates.Up < 0 || *rates.Down < 0 {
			return
		}

		sample(*rates.Up, *rates.Down)
		if first {
			first = false
			if after := t.run(ctx, port); after != before {
				// A restart can cross the dial itself. Retry on a fresh connection.
				cancel()
				return
			}
			pending = before.revision.SHA256
		}

		if pending != "" && !time.Now().Before(retry) {
			if err := t.save(ctx, pending); err != nil {
				t.log.Warn("last running config not saved", "err", err)
				retry = time.Now().Add(time.Minute)
				return
			}
			pending = ""
		}
	})
}
