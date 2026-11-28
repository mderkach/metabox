package config

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

const lastRunningName = "last-running.json"

// Recovery identifies the most recent subscription entry dropped from the core cache.
type Recovery struct {
	Tag    string    `json:"tag"`
	Reason string    `json:"reason"`
	At     time.Time `json:"at"`
}

type lastRunningState struct {
	Sum      string    `json:"sum,omitempty"`
	Recovery *Recovery `json:"recovery,omitempty"`
}

// LastRunningSum returns an empty string when no valid confirmation is on disk.
func (s *Store) LastRunningSum(ctx context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	saved, err := s.readLastRunning(ctx)

	return saved.Sum, err
}

// Recovery returns the last dropped subscription until it is dismissed.
func (s *Store) Recovery(ctx context.Context) (*Recovery, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	saved, err := s.readLastRunning(ctx)

	return saved.Recovery, err
}

func (s *Store) readLastRunning(ctx context.Context) (lastRunningState, error) {
	if err := ctx.Err(); err != nil {
		return lastRunningState{}, err
	}

	data, err := s.readStateFile(lastRunningName)
	if errors.Is(err, ErrNoState) {
		return lastRunningState{}, nil
	}
	if err != nil {
		return lastRunningState{}, err
	}

	var fields struct {
		Sum      json.RawMessage `json:"sum"`
		Recovery json.RawMessage `json:"recovery"`
	}
	if json.Unmarshal(data, &fields) != nil {
		return lastRunningState{}, nil
	}

	var saved lastRunningState
	if len(fields.Sum) > 0 {
		var sum string
		if json.Unmarshal(fields.Sum, &sum) == nil && validConfigSum(sum) {
			saved.Sum = sum
		}
	}

	if len(fields.Recovery) > 0 {
		var notice Recovery
		if json.Unmarshal(fields.Recovery, &notice) == nil && notice.Tag != "" && notice.Reason != "" && !notice.At.IsZero() {
			saved.Recovery = &notice
		}
	}

	return saved, nil
}

// RecordLastRunningSum writes only a changed fingerprint, including after a daemon restart.
func (s *Store) RecordLastRunningSum(ctx context.Context, sum string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if !validConfigSum(sum) {
		return errors.New("invalid last-running config sum")
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	saved, err := s.readLastRunning(ctx)
	if err != nil {
		return err
	}
	if saved.Sum == sum {
		return nil
	}

	saved.Sum = sum

	return s.writeLastRunning(saved)
}

// RecordRecovery replaces any earlier notice, even before the first confirmed config sum.
func (s *Store) RecordRecovery(ctx context.Context, recovery Recovery) error {
	return s.setRecovery(ctx, &recovery)
}

// DismissRecovery also succeeds when there is no notice to dismiss.
func (s *Store) DismissRecovery(ctx context.Context) error {
	return s.setRecovery(ctx, nil)
}

func (s *Store) setRecovery(ctx context.Context, recovery *Recovery) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	saved, err := s.readLastRunning(ctx)
	if err != nil {
		return err
	}
	if recovery == nil && saved.Recovery == nil {
		return nil
	}

	saved.Recovery = recovery

	return s.writeLastRunning(saved)
}

func (s *Store) writeLastRunning(saved lastRunningState) error {
	data, err := json.Marshal(saved)
	if err != nil {
		return fmt.Errorf("encode last-running state: %w", err)
	}

	return s.writeStateFile(lastRunningName, data)
}

func validConfigSum(sum string) bool {
	if len(sum) != hex.EncodedLen(sha256.Size) || sum != strings.ToLower(sum) {
		return false
	}

	_, err := hex.DecodeString(sum)

	return err == nil
}
