package cert

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestPanelIssuesOwnRootWithoutPair(t *testing.T) {
	store := newMemStore()

	panel, err := Panel(t.Context(), store, testLogger(t), Source{Hosts: []string{"192.168.1.1", "router.lan"}})
	if err != nil {
		t.Fatalf("Panel: %v", err)
	}

	if panel.Config == nil || panel.CA == nil || panel.Metadata == nil {
		t.Fatalf("config=%v ca=%v metadata=%v: expected all from the own root",
			panel.Config != nil, panel.CA != nil, panel.Metadata != nil)
	}

	if len(panel.CA()) == 0 || len(store.files[CACertName]) == 0 {
		t.Error("the own root was not issued and handed out")
	}

	meta := panel.Metadata()
	if !meta.DaemonCA || !meta.CAAvailable {
		t.Errorf("DaemonCA=%v CAAvailable=%v, want true/true", meta.DaemonCA, meta.CAAvailable)
	}
	if meta.CASHA256 == "" || meta.CAExpiresAt.IsZero() || meta.ExpiresAt.IsZero() {
		t.Errorf("incomplete daemon CA metadata: %+v", meta)
	}
	wantHosts := []string{"127.0.0.1", "192.168.1.1", "::1", "localhost", "router.lan"}
	if !slices.Equal(meta.Hosts, wantHosts) {
		t.Errorf("hosts = %v, want %v", meta.Hosts, wantHosts)
	}
}

func TestPanelServesTheOwnerPair(t *testing.T) {
	issued := newMemStore()
	m := newManager(t, issued, []string{"192.168.1.1"}, testNow)

	dir := t.TempDir()
	certPath := filepath.Join(dir, "panel.crt")
	keyPath := filepath.Join(dir, "panel.key")

	for path, name := range map[string]string{certPath: ServerCertName, keyPath: ServerKeyName} {
		if err := os.WriteFile(path, issued.files[name], 0o600); err != nil {
			t.Fatal(err)
		}
	}

	store := newMemStore()

	panel, err := Panel(t.Context(), store, testLogger(t), Source{Cert: certPath, Key: keyPath})
	if err != nil {
		t.Fatalf("Panel: %v", err)
	}

	if panel.CA != nil {
		t.Error("a ready pair handed out a root")
	}
	if len(panel.Config.Certificates) != 1 || !panel.Config.Certificates[0].Leaf.NotAfter.Equal(m.Expiry()) {
		t.Error("the served certificate is not the owner's")
	}
	if len(store.files) != 0 {
		t.Error("a ready pair issued certificates of its own")
	}
	if panel.Metadata == nil {
		t.Fatal("a ready pair omitted certificate metadata")
	}

	meta := panel.Metadata()
	if meta.DaemonCA || meta.CAAvailable {
		t.Errorf("DaemonCA=%v CAAvailable=%v, want false/false", meta.DaemonCA, meta.CAAvailable)
	}
	if meta.CASHA256 != "" || !meta.CAExpiresAt.IsZero() {
		t.Errorf("custom pair exposed CA metadata: %+v", meta)
	}
	if !meta.ExpiresAt.Equal(m.Expiry().UTC()) {
		t.Errorf("ExpiresAt = %v, want %v", meta.ExpiresAt, m.Expiry().UTC())
	}
	wantHosts := []string{"127.0.0.1", "192.168.1.1", "::1", "localhost"}
	if !slices.Equal(meta.Hosts, wantHosts) {
		t.Errorf("hosts = %v, want %v", meta.Hosts, wantHosts)
	}
}

func TestPanelRefusesWithoutCertificates(t *testing.T) {
	t.Run("pair not read", func(t *testing.T) {
		dir := t.TempDir()

		_, err := Panel(t.Context(), newMemStore(), testLogger(t), Source{
			Cert: filepath.Join(dir, "missing.crt"),
			Key:  filepath.Join(dir, "missing.key"),
		})
		if err == nil {
			t.Error("a missing pair was accepted")
		}
	})

	for name, src := range map[string]Source{
		"certificate without key": {Cert: "/etc/ssl/panel.crt", Hosts: []string{"192.168.1.1"}},
		"key without certificate": {Key: "/etc/ssl/panel.key", Hosts: []string{"192.168.1.1"}},
	} {
		t.Run(name, func(t *testing.T) {
			store := newMemStore()

			if _, err := Panel(t.Context(), store, testLogger(t), src); err == nil {
				t.Error("half a pair was accepted")
			}
			if len(store.files) != 0 {
				t.Error("half a pair issued the daemon's own root")
			}
		})
	}

	t.Run("store refuses the own root", func(t *testing.T) {
		store := newMemStore()
		store.writeErr = errors.New("файловая система только для чтения")

		if _, err := Panel(t.Context(), store, testLogger(t), Source{Hosts: []string{"192.168.1.1"}}); err == nil {
			t.Error("the panel started without a stored root")
		}
	})
}
