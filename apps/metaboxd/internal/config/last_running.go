package config

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

const lastRunningName = "last-running.json"

type lastRunningState struct {
	Sum string `json:"sum"`
}

// LastRunningSum returns an empty string when no valid confirmation is on disk.
func (s *Store) LastRunningSum(ctx context.Context) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	return s.lastRunningSum()
}

func (s *Store) lastRunningSum() (string, error) {
	data, err := s.readStateFile(lastRunningName)
	if errors.Is(err, ErrNoState) {
		return "", nil
	}
	if err != nil {
		return "", err
	}

	var saved lastRunningState
	if json.Unmarshal(data, &saved) != nil || !validConfigSum(saved.Sum) {
		return "", nil
	}

	return saved.Sum, nil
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

	saved, err := s.lastRunningSum()
	if err != nil {
		return err
	}
	if saved == sum {
		return nil
	}

	data, err := json.Marshal(lastRunningState{Sum: sum})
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
