package version

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestParseCorePin(t *testing.T) {
	sumA := "493c942e9429431df8aae2ed7df589bf3ab285f32f49d49453ee133dbd842f38"
	sumB := "f4252d7982755ed07a1d530beeeb01da31a9d635812fc07a4fa32e65e4822dd8"

	tests := []struct {
		name    string
		input   string
		wantVer string
		wantLen int
		wantErr bool
	}{
		{
			name: "valid multi-arch manifest",
			input: sumA + "  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_cortex-a53.apk\n" +
				sumB + "  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_generic.apk\n",
			wantVer: "1.14.3-extended-2.7.3",
			wantLen: 2,
		},
		{
			name:    "crlf line endings",
			input:   sumA + "  sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\r\n",
			wantVer: "1.14.3-extended-2.7.3",
			wantLen: 1,
		},
		{
			name:    "empty manifest",
			input:   "\n  \n",
			wantErr: true,
		},
		{
			name:    "single space separator",
			input:   sumA + " sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\n",
			wantErr: true,
		},
		{
			name:    "uppercase hex digest",
			input:   "493C942E9429431DF8AAE2ED7DF589BF3AB285F32F49D49453EE133DBD842F38  sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\n",
			wantErr: true,
		},
		{
			name:    "short digest",
			input:   "abcd  sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\n",
			wantErr: true,
		},
		{
			name:    "unexpected package filename",
			input:   sumA + "  other_1.0.0_openwrt_x86_64.apk\n",
			wantErr: true,
		},
		{
			name: "mismatched versions across architectures",
			input: sumA + "  sing-box-extended_1.14.3-extended-2.7.3_openwrt_aarch64_cortex-a53.apk\n" +
				sumB + "  sing-box-extended_1.14.4-extended-2.7.4_openwrt_x86_64.apk\n",
			wantErr: true,
		},
		{
			name: "duplicate architecture",
			input: sumA + "  sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\n" +
				sumB + "  sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\n",
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pin, err := ParseCorePin([]byte(tt.input))
			if tt.wantErr {
				if err == nil {
					t.Fatalf("ParseCorePin succeeded with %+v, want error", pin)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseCorePin error: %v", err)
			}
			if pin.Version != tt.wantVer {
				t.Errorf("version: got %q, want %q", pin.Version, tt.wantVer)
			}
			if len(pin.Assets) != tt.wantLen {
				t.Errorf("assets count: got %d, want %d", len(pin.Assets), tt.wantLen)
			}
		})
	}
}

func TestReadCorePinFromFS(t *testing.T) {
	t.Run("missing pin returns ErrCorePinNotEmbedded", func(t *testing.T) {
		root := fstest.MapFS{
			"pin/.gitkeep": &fstest.MapFile{Data: []byte("placeholder")},
		}
		_, err := readCorePin(root)
		if !errors.Is(err, ErrCorePinNotEmbedded) {
			t.Fatalf("readCorePin error: got %v, want %v", err, ErrCorePinNotEmbedded)
		}
	})

	t.Run("present pin returns raw bytes", func(t *testing.T) {
		want := []byte("493c942e9429431df8aae2ed7df589bf3ab285f32f49d49453ee133dbd842f38  sing-box-extended_1.14.3-extended-2.7.3_openwrt_x86_64.apk\n")
		root := fstest.MapFS{
			embeddedPinPath: &fstest.MapFile{Data: want},
		}
		got, err := readCorePin(root)
		if err != nil {
			t.Fatalf("readCorePin error: %v", err)
		}
		if !bytes.Equal(got, want) {
			t.Errorf("readCorePin: got %q, want %q", got, want)
		}
	})
}

func TestRootCorePinFileAndFreshness(t *testing.T) {
	rootPath := filepath.Join("..", "..", "..", "..", "sing-box-extended.sha256")
	wantBytes, err := os.ReadFile(rootPath)
	if err != nil {
		t.Fatalf("read %s: %v", rootPath, err)
	}

	pin, err := ParseCorePin(wantBytes)
	if err != nil {
		t.Fatalf("ParseCorePin(%s): %v", rootPath, err)
	}
	for _, arch := range []string{"aarch64_cortex-a53", "aarch64_generic", "x86_64"} {
		asset, ok := pin.Asset(arch)
		if !ok {
			t.Errorf("missing arch %q in %s", arch, rootPath)
			continue
		}
		if asset.Arch != arch || asset.SHA256 == "" || asset.Filename == "" {
			t.Errorf("incomplete asset for %q: %+v", arch, asset)
		}
	}

	embeddedBytes, err := RawCorePin()
	if errors.Is(err, ErrCorePinNotEmbedded) {
		return
	}
	if err != nil {
		t.Fatalf("RawCorePin error: %v", err)
	}
	if !bytes.Equal(embeddedBytes, wantBytes) {
		t.Fatalf("embedded pin differs from %s; run `make embed-pin` to refresh it", rootPath)
	}
}
