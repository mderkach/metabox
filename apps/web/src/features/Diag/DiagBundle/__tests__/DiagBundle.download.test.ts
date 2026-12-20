// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE } from '@entities/Diag/__tests__/DiagBundle.fixture';

import {
  diagnosticBundleFilename,
  downloadDiagnosticBundle,
  formatDiagnosticBundle,
} from '../model/DiagBundle.download';

describe('DiagBundle download helpers', () => {
  it('formats the bundle deterministically with 2-space indentation', () => {
    const formatted = formatDiagnosticBundle(DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE);
    expect(formatted).toContain('"kind": "metabox.diagnostic-bundle"');
    expect(formatted).toContain('"restorable": false');
    expect(JSON.parse(formatted)).toEqual(DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE);
  });

  it('produces a timestamped JSON filename', () => {
    expect(diagnosticBundleFilename('2026-04-01T10:05:00Z')).toBe('metabox-diagnostics-2026-04-01T10-05-00.json');
  });

  it('downloads the exact previewed string without re-serialization', async () => {
    const capturedBlobs: Blob[] = [];
    const createObjectURL = vi.fn<(obj: Blob | MediaSource) => string>((obj) => {
      if (obj instanceof Blob) {
        capturedBlobs.push(obj);
      }
      return 'blob:mock-bundle';
    });
    const revokeObjectURL = vi.fn<(url: string) => void>();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const anchor = document.createElement('a');
    const click = vi.spyOn(anchor, 'click').mockImplementation(() => undefined);
    const originalCreateElement = document.createElement.bind(document);
    const createElement = vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'a') {
        return anchor;
      }
      return originalCreateElement(tagName);
    });

    const payload = formatDiagnosticBundle(DIAGNOSTIC_BUNDLE_HEALTHY_FIXTURE);
    downloadDiagnosticBundle(payload, 'metabox-diagnostics-2026-04-01T10-05-00.json');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(capturedBlobs).toHaveLength(1);
    expect(await capturedBlobs[0]?.text()).toBe(payload);
    expect(anchor.download).toBe('metabox-diagnostics-2026-04-01T10-05-00.json');
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-bundle');

    createElement.mockRestore();
    click.mockRestore();
    vi.unstubAllGlobals();
  });
});
