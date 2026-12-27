package route

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"maps"
	"strings"
	"sync"
	"time"
)

const (
	counterShrinkFloor    = 256
	maxRememberedRuleHits = 4096
)

// RuleHits are the hits of one rule of the running process.
type RuleHits struct {
	Index int    `json:"index"`
	Hits  uint64 `json:"hits"`
	// Counted is whether the rule is visible in the connection list at all. The Clash API writes for
	// a connection only the rule on which the iteration stopped, and only for
	// connections that went to an outbound: `sniff` and `resolve` do not stop
	// the iteration, an intercepted DNS and a rejected connection do not get into the list.
	// For such rules zero would mean not "did not fire" but "not visible".
	Counted bool `json:"counted"`
}

// Hits is the response of the rule hit counter handler.
//
// The count is observed, not exact: a connection that opened and closed
// between two snapshots will no longer be shown by core and will not get into the count.
type Hits struct {
	// Seconds is how long the count has been running. It lives in the daemon memory and starts with its
	// start: the router has no real-time clock, so a duration is returned,
	// not a start moment.
	Seconds int64 `json:"seconds"`
	// Rules is an entry for each rule of the running process, in its order.
	// The panel compares the length with route.rules of the applied document, as with
	// the route explanation.
	Rules []RuleHits `json:"rules"`
	// Final counts connections that matched no rule and went to
	// route.final.
	Final uint64 `json:"final"`
}

// Counter counts how many connections fell on each rule, by snapshots
// `/connections`.
//
// Works for the whole daemon lifetime, whether the panel is open or not: the second exception
// to the rule "no background polling without a consumer", after traffic accounting:
// a connection not noticed in time is not restored retroactively.
// The price at idle is one connections snapshot per interval, the rule list when
// a rule is met that is not in the remembered list, and the outbound list when
// tags or the running config change. The runtime stream reads this same snapshot
// through Snapshots: the daemon has no second `/connections` poll.
//
// The count is kept by the rule conditions and action, not by number: after an
// apply that reordered the rules the count stays with its own rule.
type Counter struct {
	source Source
	log    *slog.Logger
	opts   CounterOptions

	seen             map[string]uint64
	seenSeq          uint64
	peakSeen         int
	connections      []clashConnection
	fresh            []clashConnection
	matches          []Match
	rules            []Rule
	outbounds        map[string]string
	outboundRevision string
	outboundRefresh  time.Time
	outboundConfig   map[string]struct{}
	outboundPending  map[string]struct{}
	volumeTotal      int64

	mu      sync.Mutex
	started time.Time
	hits    map[string]uint64
	final   uint64

	stop context.CancelFunc
	done chan struct{}
}

// SizeRecorder accepts the number of live connections of a snapshot. The counter takes the snapshot
// once a second anyway, so the connection count history is kept by it too, not by
// a second poll.
type SizeRecorder interface {
	Record(count int)
}

// CounterOptions sets the polling period and the consumers of the taken snapshot.
type CounterOptions struct {
	// Interval is the period of the `/connections` snapshot.
	Interval time.Duration
	// Retry is the pause after a failed snapshot, the same meaning as RetryInterval
	// of the runtime stream: with sing-box down the constant daemon polls wait
	// the same. Zero means Interval.
	Retry time.Duration
	// Sizes accepts the number of live connections of each snapshot; nil means not needed.
	Sizes SizeRecorder
	// Snapshots accepts the raw snapshot of each successful poll, so the runtime
	// stream gets connections without its own trip to the Clash API.
	// nil means not needed.
	Snapshots func(json.RawMessage)
	// Volumes accepts the bytes of each snapshot split by outbound kind; nil means
	// not needed, and then `/proxies` is not read either.
	Volumes VolumeRecorder
	// TrafficConfig returns the config revision and its tags from the existing runtime
	// resolver. A read error leaves retained volumes intact.
	TrafficConfig func(context.Context) (string, map[string]struct{}, error)
}

// NewCounter assembles the counter. It starts no polling: Start brings it up.
func NewCounter(source Source, log *slog.Logger, opts CounterOptions) *Counter {
	return &Counter{
		source: source,
		log:    log,
		opts:   opts,
		seen:   map[string]uint64{},
		hits:   map[string]uint64{},
	}
}

// Start brings the polling up for the whole daemon runtime.
func (c *Counter) Start() {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.stop != nil {
		return
	}

	ctx, cancel := context.WithCancel(context.Background())
	c.stop, c.done = cancel, make(chan struct{})
	c.started = time.Now()

	go func(done chan struct{}) {
		defer close(done)
		c.run(ctx)
	}(c.done)
}

// Close stops the polling and waits for it.
func (c *Counter) Close() {
	c.mu.Lock()
	stop, done := c.stop, c.done
	c.stop, c.done = nil, nil
	c.mu.Unlock()

	if stop == nil {
		return
	}

	stop()
	<-done
}

func (c *Counter) run(ctx context.Context) {
	for {
		err := c.observe(ctx)
		if err != nil && ctx.Err() == nil {
			c.log.Debug("snapshot for rule hit counting not taken", "err", err)
		}

		pause := c.opts.Interval
		if err != nil && c.opts.Retry > 0 {
			pause = c.opts.Retry
		}

		timer := time.NewTimer(pause)

		select {
		case <-ctx.Done():
			timer.Stop()

			return
		case <-timer.C:
		}
	}
}

// observe counts the connections that were not in the previous snapshot.
func (c *Counter) observe(ctx context.Context) error {
	body, err := c.source.Snapshot(ctx, "/connections")
	if err != nil {
		return fmt.Errorf("connections: %w", err)
	}

	snapshot := clashConnections{Connections: c.connections[:0]}
	if err := json.Unmarshal(body, &snapshot); err != nil {
		clear(snapshot.Connections)
		return fmt.Errorf("parse connections snapshot: %w", err)
	}
	defer func() {
		clear(snapshot.Connections)
		if cap(snapshot.Connections) > counterShrinkFloor && len(snapshot.Connections)*4 < cap(snapshot.Connections) {
			c.connections = nil
		} else {
			c.connections = snapshot.Connections[:0]
		}
	}()

	if c.opts.Sizes != nil {
		c.opts.Sizes.Record(len(snapshot.Connections))
	}

	if c.opts.Snapshots != nil {
		c.opts.Snapshots(body)
	}

	if c.opts.Volumes != nil {
		c.recordVolumes(ctx, snapshot)
	}

	// seen and rules are touched only by the polling goroutine, under the mutex lies only
	// what Hits reads.
	rules := c.rules
	c.seenSeq++
	stamp := c.seenSeq
	if cap(c.fresh) > counterShrinkFloor && len(snapshot.Connections)*4 < cap(c.fresh) {
		c.fresh = nil
	}
	fresh := c.fresh[:0]

	for _, connection := range snapshot.Connections {
		prev := c.seen[connection.ID]
		if prev != stamp {
			c.seen[connection.ID] = stamp
			if prev == 0 {
				fresh = append(fresh, connection)
			}
		}
	}
	for id, seenAt := range c.seen {
		if seenAt != stamp {
			delete(c.seen, id)
		}
	}
	c.peakSeen = max(c.peakSeen, len(c.seen))
	if c.peakSeen > counterShrinkFloor && len(c.seen)*4 < c.peakSeen {
		shrunk := make(map[string]uint64, len(c.seen))
		maps.Copy(shrunk, c.seen)
		c.seen = shrunk
		c.peakSeen = len(c.seen)
	}

	if cap(c.matches) < len(fresh) || (cap(c.matches) > counterShrinkFloor && len(fresh)*4 < cap(c.matches)) {
		c.matches = make([]Match, len(fresh))
	} else {
		c.matches = c.matches[:len(fresh)]
	}
	matches := c.matches
	refreshed := false

	for i, connection := range fresh {
		matches[i] = matchRule(connection.Rule, rules)

		// A rule that is not in the remembered list means the process
		// restarted on another config. The list is reread once per
		// snapshot: a connection not found in the fresh one either stays unknown.
		if matches[i].Kind == KindUnknown && !refreshed {
			refreshed = true

			if next, err := readRules(ctx, c.source); err == nil {
				rules = next
				matches[i] = matchRule(connection.Rule, rules)
			}
		}
	}

	c.rules = rules

	c.mu.Lock()
	for _, match := range matches {
		switch match.Kind {
		case KindFinal:
			c.final++
		case KindRule:
			c.hits[hitKey(match.Conditions, match.Action)]++
		case KindUnknown:
		}
	}
	if len(c.hits) > maxRememberedRuleHits && len(rules) > 0 {
		active := make(map[string]struct{}, len(rules))
		for _, rule := range rules {
			active[hitKey(rule.Conditions, rule.Action)] = struct{}{}
		}
		for key := range c.hits {
			if _, ok := active[key]; !ok {
				delete(c.hits, key)
			}
		}
	}
	c.mu.Unlock()

	clear(fresh)
	c.fresh = fresh[:0]
	clear(matches)

	return nil
}

// Hits returns the count by the rules of the running process. The rule list is read
// anew: the rule number is determined by what is loaded now.
func (c *Counter) Hits(ctx context.Context) (Hits, error) {
	rules, err := readRules(ctx, c.source)
	if err != nil {
		return Hits{}, err
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	counted := map[string]bool{}
	out := Hits{
		Seconds: int64(time.Since(c.started) / time.Second),
		Rules:   make([]RuleHits, 0, len(rules)),
		Final:   c.final,
	}

	for _, rule := range rules {
		key := hitKey(rule.Conditions, rule.Action)
		hits := uint64(0)

		// A rule with the same conditions and action lower in the list
		// never fires: the router stops at the first one.
		if !counted[key] {
			counted[key] = true
			hits = c.hits[key]
		}

		out.Rules = append(out.Rules, RuleHits{Index: rule.Index, Hits: hits, Counted: countable(rule.Action)})
	}

	return out, nil
}

// countable reports whether a connection with this action can end up in the connection
// list with this rule: only a route to an outbound, `route(...)` or
// `bypass(...)` with an outbound.
func countable(action string) bool {
	name, arguments, _ := strings.Cut(action, "(")

	switch name {
	case "route":
		return true
	case "bypass":
		return strings.TrimSuffix(arguments, ")") != ""
	default:
		return false
	}
}

func hitKey(conditions, action string) string {
	return conditions + "\x00" + action
}
