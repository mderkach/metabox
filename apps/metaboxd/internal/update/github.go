package update

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

const (
	defaultGitHubAPI  = "https://api.github.com"
	defaultGitHubRepo = "mderkach/metabox"

	maxReleasesBytes = 4 << 20
	pinAssetName     = "sing-box-extended.sha256"
)

type githubRelease struct {
	TagName    string        `json:"tag_name"`
	Draft      bool          `json:"draft"`
	Prerelease bool          `json:"prerelease"`
	Body       string        `json:"body"`
	Assets     []githubAsset `json:"assets"`
}

type githubAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
}

func (c *Checker) checkGitHub(ctx context.Context, client *http.Client, channel Channel) (checkOutcome, error) {
	apiBase := strings.TrimRight(c.opts.GitHubAPI, "/")
	if apiBase == "" {
		apiBase = defaultGitHubAPI
	}
	repo := c.opts.GitHubRepo
	if repo == "" {
		repo = defaultGitHubRepo
	}

	endpoint := fmt.Sprintf("%s/repos/%s/releases?per_page=30", apiBase, repo)
	req, err := c.newRequest(ctx, endpoint, "application/vnd.github+json")
	if err != nil {
		return checkOutcome{}, err
	}

	resp, err := client.Do(req)
	if err != nil {
		return checkOutcome{}, fmt.Errorf("fetch GitHub releases: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return checkOutcome{}, fmt.Errorf("fetch GitHub releases: HTTP %d", resp.StatusCode)
	}

	raw, err := readBounded(resp.Body, maxReleasesBytes)
	if err != nil {
		return checkOutcome{}, fmt.Errorf("read GitHub releases: %w", err)
	}

	var releases []githubRelease
	if err := json.Unmarshal(raw, &releases); err != nil {
		return checkOutcome{}, fmt.Errorf("parse GitHub releases: %w", err)
	}

	var chosen *githubRelease
	var bestVersion string

	for i := range releases {
		rel := &releases[i]
		if rel.Draft {
			continue
		}
		if channel == ChannelStable && rel.Prerelease {
			continue
		}

		sem, hasAPK := releaseMetaboxVersion(*rel)
		if !hasAPK {
			continue
		}
		if channel == ChannelStable && hasPrerelease(sem) {
			continue
		}

		if chosen == nil || CompareSemver(sem, bestVersion) > 0 {
			chosen = rel
			bestVersion = sem
		}
	}

	if chosen == nil {
		return checkOutcome{}, errNoChannelRelease
	}

	core, err := c.fetchGitHubReleasePin(ctx, client, chosen.Assets)
	if err != nil {
		return checkOutcome{}, err
	}

	notes := clampUTF8(strings.TrimSpace(chosen.Body), maxNotesBytes)

	return checkOutcome{
		metabox: &MetaboxRelease{
			Latest: bestVersion,
			Source: SourceGitHub,
			Notes:  notes,
		},
		core: core,
	}, nil
}

func releaseMetaboxVersion(rel githubRelease) (string, bool) {
	sem, _, ok := releaseMetaboxAsset(rel)

	return sem, ok
}

func releaseMetaboxAsset(rel githubRelease) (semver string, asset githubAsset, ok bool) {
	var apkSemver string
	var foundAsset githubAsset
	var hasAPK bool

	for _, candidate := range rel.Assets {
		if !strings.HasPrefix(candidate.Name, "metaboxd-") || !strings.HasSuffix(candidate.Name, ".apk") {
			continue
		}
		hasAPK = true
		foundAsset = candidate
		rawVer := strings.TrimSuffix(strings.TrimPrefix(candidate.Name, "metaboxd-"), ".apk")
		if sem, err := APKVersionToSemver(rawVer); err == nil {
			apkSemver = sem
		} else if sem, err := normalizeSemver(rawVer); err == nil {
			apkSemver = sem
		}

		break
	}
	if !hasAPK {
		return "", githubAsset{}, false
	}

	if tagSem, err := normalizeSemver(rel.TagName); err == nil {
		return tagSem, foundAsset, true
	}
	if apkSemver != "" {
		return apkSemver, foundAsset, true
	}

	return "", githubAsset{}, false
}

func (c *Checker) fetchGitHubReleasePin(ctx context.Context, client *http.Client, assets []githubAsset) (*CoreRelease, error) {
	var pinURL string
	for _, asset := range assets {
		if asset.Name == pinAssetName {
			pinURL = asset.BrowserDownloadURL

			break
		}
	}

	if pinURL == "" {
		return c.embeddedCoreRelease(), nil
	}

	req, err := c.newRequest(ctx, pinURL, "")
	if err != nil {
		return nil, err
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch release %s: %w", pinAssetName, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("fetch release %s: HTTP %d", pinAssetName, resp.StatusCode)
	}

	body, err := readBounded(resp.Body, maxPinBytes)
	if err != nil {
		return nil, fmt.Errorf("read release %s: %w", pinAssetName, err)
	}

	pin, err := ParsePin(string(body))
	if err != nil {
		return nil, err
	}

	return &CoreRelease{
		Latest: pin.Version,
		SHA256: pin.SHA256,
	}, nil
}
