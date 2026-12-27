package clashapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
)

var errOutboundTagsUnread = errors.New("outbound tags have not been read")

// OutboundTags projects configured tags and controller settings from the applied config bytes,
// caching both projections by SHA-256 digest without retaining the config document itself.
type OutboundTags struct {
	mu          sync.Mutex
	read        func(context.Context) ([]byte, error)
	revision    string
	tags        map[string]struct{}
	settings    Settings
	err         error
	settingsErr error
}

// NewOutboundTags uses the existing config reader so tag refresh does not add a disk poll.
func NewOutboundTags(read func(context.Context) ([]byte, error)) *OutboundTags {
	return &OutboundTags{
		read:        read,
		err:         errOutboundTagsUnread,
		settingsErr: errOutboundTagsUnread,
	}
}

func (o *OutboundTags) Read(ctx context.Context) ([]byte, error) {
	o.mu.Lock()
	defer o.mu.Unlock()

	data, err := o.read(ctx)
	if err != nil {
		o.err = err
		o.settingsErr = err

		return nil, err
	}

	o.refreshLocked(data)

	return data, nil
}

// Resolve reads the current config bytes and returns the Clash controller settings,
// skipping JSONC masking and unmarshaling when the config SHA-256 digest is unchanged.
func (o *OutboundTags) Resolve(ctx context.Context) (Settings, error) {
	o.mu.Lock()
	defer o.mu.Unlock()

	data, err := o.read(ctx)
	if err != nil {
		o.err = err
		o.settingsErr = err

		return Settings{}, err
	}

	o.refreshLocked(data)

	return o.settings, o.settingsErr
}

func (o *OutboundTags) refreshLocked(data []byte) {
	sum := sha256.Sum256(data)
	revision := hex.EncodeToString(sum[:])
	if o.revision == revision && o.err == nil && o.settingsErr == nil {
		return
	}

	o.tags, o.settings, o.err, o.settingsErr = projectOutboundTagsAndSettings(data)
	o.revision = revision
}

// Current returns an immutable tag set from the last successful resolver read.
// The digest identifies bytes read from disk, independent of the core process.
func (o *OutboundTags) Current(ctx context.Context) (string, map[string]struct{}, error) {
	if err := ctx.Err(); err != nil {
		return "", nil, err
	}

	o.mu.Lock()
	defer o.mu.Unlock()

	if o.err != nil {
		return "", nil, o.err
	}

	return o.revision, o.tags, nil
}

// Configured refreshes the applied inventory on demand before an absence check.
func (o *OutboundTags) Configured(ctx context.Context) (map[string]struct{}, error) {
	if _, err := o.Read(ctx); err != nil {
		return nil, err
	}

	_, tags, err := o.Current(ctx)

	return tags, err
}

func projectOutboundTagsAndSettings(data []byte) (map[string]struct{}, Settings, error, error) {
	type entry struct {
		Tag string `json:"tag"`
	}

	masked := mask(data)

	var clashCfg struct {
		Experimental struct {
			ClashAPI struct {
				ExternalController string `json:"external_controller"`
				Secret             string `json:"secret"`
			} `json:"clash_api"`
		} `json:"experimental"`
	}
	var settings Settings
	var settingsErr error
	if err := json.Unmarshal(masked, &clashCfg); err != nil {
		settingsErr = fmt.Errorf("read clash_api: %w", err)
	} else {
		settings = Settings{
			Address: clashCfg.Experimental.ClashAPI.ExternalController,
			Secret:  clashCfg.Experimental.ClashAPI.Secret,
		}
	}

	var tagCfg struct {
		Outbounds []entry `json:"outbounds"`
		Endpoints []entry `json:"endpoints"`
	}
	if err := json.Unmarshal(masked, &tagCfg); err != nil {
		return nil, settings, fmt.Errorf("read outbound tags: %w", err), settingsErr
	}

	tags := make(map[string]struct{}, len(tagCfg.Outbounds)+len(tagCfg.Endpoints))
	for _, group := range [][]entry{tagCfg.Outbounds, tagCfg.Endpoints} {
		for _, item := range group {
			if item.Tag != "" {
				tags[item.Tag] = struct{}{}
			}
		}
	}

	return tags, settings, nil, settingsErr
}

type outboundProxies struct {
	Proxies map[string]struct {
		Type string `json:"type"`
	} `json:"proxies"`
}

// ReadOutboundTypes includes group, server and endpoint tags from a complete proxy list.
func ReadOutboundTypes(ctx context.Context, source LatencySource) (map[string]string, error) {
	body, err := source.Snapshot(ctx, "/proxies")
	if err != nil {
		return nil, fmt.Errorf("outbound list: %w", err)
	}

	var list outboundProxies
	if err := json.Unmarshal(body, &list); err != nil {
		return nil, fmt.Errorf("parse outbound list: %w", err)
	}

	if list.Proxies == nil {
		return nil, errors.New("proxy snapshot has no outbound list")
	}

	types := make(map[string]string, len(list.Proxies))
	for tag, proxy := range list.Proxies {
		if tag == "" || proxy.Type == "" {
			return nil, errors.New("proxy snapshot entry has no tag or type")
		}
		types[tag] = proxy.Type
	}

	return types, nil
}
