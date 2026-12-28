import { describe, expect, it } from 'vitest';

import {
  DEFAULT_BASELINE_PATH,
  LOCAL_CHECK_COMMAND,
  REMEDIATION_DOCS_URL,
  blockingModeForBaseline,
  evaluateReport,
  formatAnnotations,
  formatSummary,
  loadBaseline,
  normalizeFilePath,
  parseBaseline,
} from './reactDoctorGate.js';

const REPORT_SCHEMA_VERSION = 3;
const SCANNED_FILES = 1578;
const BASE_LINE_A = 81;
const BASE_LINE_B = 39;
const BASE_LINE_C = 29;
const RELOCATED_LINE_C = 54;
const NEW_LINE = 12;
const BASE_COLUMN = 17;
const BASELINE_COUNT_NOTES = 3;
const BASELINE_TOTAL = 5;
const CRASH_EXIT_CODE = 2;

const FP_DEFER_AWAIT = '8e0cc7ea5e3cc19c68a1122c84fed87a8219c4f669079e037cbefe9d19e1e9a4';
const FP_ARRAY_KEY = 'dca99bc28ef11c9d72caaa70356ae58b214263351a7c2c10bf2cc95ed6d5cb84';
const FP_GIANT_COMPONENT = '57c70c6b8adeae1de0de6c09ee09a023d7fbce876ccb389175b2e85edd68dbab';
const FP_NEW_WARNING = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

const BASELINE_FIXTURE = parseBaseline(
  JSON.stringify({
    schemaVersion: 1,
    findings: [
      {
        rule: 'react-doctor/async-defer-await',
        filePath: 'src/features/Update/UpdateSystem/api/UpdateSystem.api.ts',
        fingerprint: FP_DEFER_AWAIT,
        count: 1,
        reason: 'Tracked in #657',
      },
      {
        rule: 'react-doctor/no-array-index-as-key',
        filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
        fingerprint: FP_ARRAY_KEY,
        count: BASELINE_COUNT_NOTES,
        reason: 'Tracked in #657',
      },
      {
        rule: 'react-doctor/no-giant-component',
        filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemUploadDialog.tsx',
        fingerprint: FP_GIANT_COMPONENT,
        count: 1,
        reason: 'Tracked in #657',
      },
    ],
  })
);

const EMPTY_BASELINE = parseBaseline(JSON.stringify({ schemaVersion: 1, findings: [] }));

function makeDiagnostic(overrides) {
  return {
    filePath: 'src/shared/ui/Example.tsx',
    normalizedFilePath: 'src/shared/ui/Example.tsx',
    plugin: 'react-doctor',
    rule: 'no-array-index-as-key',
    severity: 'warning',
    title: 'Array index used as a key',
    message: 'Use a stable id instead of the array index.',
    help: 'Replace index with a stable key.',
    line: NEW_LINE,
    column: BASE_COLUMN,
    endLine: NEW_LINE,
    category: 'Bugs',
    fingerprint: FP_NEW_WARNING,
    ...overrides,
  };
}

function makeReport(diagnostics, overrides = {}) {
  const errorCount = diagnostics.filter((item) => item.severity === 'error').length;
  const warningCount = diagnostics.filter((item) => item.severity === 'warning').length;

  return JSON.stringify({
    schemaVersion: REPORT_SCHEMA_VERSION,
    version: '0.9.23',
    ok: true,
    mode: 'full',
    reactDetected: true,
    directory: '/home/runner/work/metabox/metabox/apps/web',
    diff: null,
    projects: [
      {
        directory: '/home/runner/work/metabox/metabox/apps/web',
        packageRoot: '/home/runner/work/metabox/metabox/apps/web',
        complete: true,
        skippedChecks: [],
        analyzedFileCount: SCANNED_FILES,
        scannedFileCount: SCANNED_FILES,
        diagnostics,
      },
    ],
    diagnostics,
    summary: {
      errorCount,
      warningCount,
      affectedFileCount: new Set(diagnostics.map((item) => item.filePath)).size,
      totalDiagnosticCount: diagnostics.length,
      score: null,
      scoreLabel: null,
    },
    elapsedMilliseconds: 100,
    error: null,
    ...overrides,
  });
}

function makeOldDiagnostics() {
  return [
    makeDiagnostic({
      filePath: 'src/features/Update/UpdateSystem/api/UpdateSystem.api.ts',
      normalizedFilePath: 'src/features/Update/UpdateSystem/api/UpdateSystem.api.ts',
      rule: 'async-defer-await',
      line: BASE_LINE_A,
      fingerprint: FP_DEFER_AWAIT,
    }),
    makeDiagnostic({
      filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      normalizedFilePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      rule: 'no-array-index-as-key',
      line: BASE_LINE_B,
      fingerprint: FP_ARRAY_KEY,
    }),
    makeDiagnostic({
      filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      normalizedFilePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      rule: 'no-array-index-as-key',
      line: BASE_LINE_B + 1,
      fingerprint: FP_ARRAY_KEY,
    }),
    makeDiagnostic({
      filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      normalizedFilePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      rule: 'no-array-index-as-key',
      line: BASE_LINE_B + CRASH_EXIT_CODE,
      fingerprint: FP_ARRAY_KEY,
    }),
    makeDiagnostic({
      filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemUploadDialog.tsx',
      normalizedFilePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemUploadDialog.tsx',
      rule: 'no-giant-component',
      line: BASE_LINE_C,
      fingerprint: FP_GIANT_COMPONENT,
    }),
  ];
}

describe('baseline loading and blocking mode', () => {
  it('loads the committed baseline file and validates its schema invariants', () => {
    const committed = loadBaseline(DEFAULT_BASELINE_PATH);
    expect(committed.schemaVersion).toBe(1);
    expect(Array.isArray(committed.findings)).toBe(true);
    expect(committed.totalCount).toBeGreaterThanOrEqual(0);
    expect(committed.totalCount).toBe(committed.findings.reduce((sum, item) => sum + item.count, 0));
    expect(blockingModeForBaseline(committed)).toBe(committed.totalCount === 0 ? 'warning' : 'error');
  });

  it('switches to --blocking warning when the baseline is empty', () => {
    expect(blockingModeForBaseline(EMPTY_BASELINE)).toBe('warning');
    expect(blockingModeForBaseline(BASELINE_FIXTURE)).toBe('error');
  });

  it('rejects malformed or duplicate baseline entries', () => {
    expect(() => parseBaseline('{not json')).toThrow(/Malformed baseline JSON/);
    expect(() =>
      parseBaseline(
        JSON.stringify({
          schemaVersion: 1,
          findings: [
            {
              rule: 'react-doctor/no-giant-component',
              filePath: 'src/a.tsx',
              fingerprint: FP_GIANT_COMPONENT,
              count: 1,
              reason: 'First',
            },
            {
              rule: 'react-doctor/no-giant-component',
              filePath: 'src/a.tsx',
              fingerprint: FP_GIANT_COMPONENT,
              count: 1,
              reason: 'Duplicate',
            },
          ],
        })
      )
    ).toThrow(/Duplicate baseline entry/);
  });
});

describe('evaluateReport fixtures', () => {
  it('passes a clean scan with an empty baseline in zero-warning mode', () => {
    const result = evaluateReport({
      rawReportText: makeReport([]),
      baseline: EMPTY_BASELINE,
      exitCode: 0,
    });

    expect(result.verdict).toBe('pass');
    expect(result.blockingMode).toBe('warning');
    expect(result.summary.warningCount).toBe(0);
    expect(result.summary.newWarningCount).toBe(0);
    expect(result.failures).toEqual([]);
  });

  it('enforces --blocking warning and fails when a previously fixed warning returns under an empty baseline', () => {
    const returnedWarning = makeDiagnostic({
      filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      normalizedFilePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
      rule: 'no-array-index-as-key',
      line: BASE_LINE_B,
      fingerprint: FP_ARRAY_KEY,
    });
    const result = evaluateReport({
      rawReportText: makeReport([returnedWarning]),
      baseline: EMPTY_BASELINE,
      exitCode: 1,
    });

    expect(result.verdict).toBe('fail');
    expect(result.blockingMode).toBe('warning');
    expect(result.summary.newWarningCount).toBe(1);
    expect(result.diagnostics[0].rule).toBe('react-doctor/no-array-index-as-key');
    expect(result.diagnostics[0].filePath).toBe('src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx');
    expect(result.failures).toEqual([]);
  });

  it('passes when findings match the reviewed baseline (old)', () => {
    const result = evaluateReport({
      rawReportText: makeReport(makeOldDiagnostics()),
      baseline: BASELINE_FIXTURE,
      exitCode: 0,
    });

    expect(result.verdict).toBe('pass');
    expect(result.summary.matchedWarningCount).toBe(BASELINE_TOTAL);
    expect(result.summary.newWarningCount).toBe(0);
    expect(result.summary.removedWarningCount).toBe(0);
  });

  it('fails when a new warning is added alongside baselined findings (new)', () => {
    const result = evaluateReport({
      rawReportText: makeReport([...makeOldDiagnostics(), makeDiagnostic({})]),
      baseline: BASELINE_FIXTURE,
      exitCode: 0,
    });

    expect(result.verdict).toBe('fail');
    expect(result.summary.newWarningCount).toBe(1);
    expect(result.summary.matchedWarningCount).toBe(BASELINE_TOTAL);
  });

  it('passes when a baselined finding shifts to a different line (relocated)', () => {
    const relocated = makeOldDiagnostics();
    relocated[relocated.length - 1] = {
      ...relocated[relocated.length - 1],
      line: RELOCATED_LINE_C,
      endLine: RELOCATED_LINE_C,
    };

    const result = evaluateReport({
      rawReportText: makeReport(relocated),
      baseline: BASELINE_FIXTURE,
      exitCode: 0,
    });

    expect(result.verdict).toBe('pass');
    expect(result.summary.matchedWarningCount).toBe(BASELINE_TOTAL);
    expect(result.summary.newWarningCount).toBe(0);
  });

  it('passes and reports count reduction when a baselined warning is fixed (removed)', () => {
    const remaining = makeOldDiagnostics().slice(1);
    const result = evaluateReport({
      rawReportText: makeReport(remaining),
      baseline: BASELINE_FIXTURE,
      exitCode: 0,
    });

    expect(result.verdict).toBe('pass');
    expect(result.summary.removedWarningCount).toBe(1);
    expect(result.summary.newWarningCount).toBe(0);
  });

  it('does not let removing an old warning offset a new warning', () => {
    const swapped = [...makeOldDiagnostics().slice(1), makeDiagnostic({})];
    const result = evaluateReport({
      rawReportText: makeReport(swapped),
      baseline: BASELINE_FIXTURE,
      exitCode: 0,
    });

    expect(result.verdict).toBe('fail');
    expect(result.summary.warningCount).toBe(BASELINE_TOTAL);
    expect(result.summary.removedWarningCount).toBe(1);
    expect(result.summary.newWarningCount).toBe(1);
  });

  it('fails when an extra occurrence exceeds the baseline count for the same fingerprint', () => {
    const extraSameRule = [
      ...makeOldDiagnostics(),
      makeDiagnostic({
        filePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
        normalizedFilePath: 'src/features/Update/UpdateSystem/ui/UpdateSystemNotes.tsx',
        rule: 'no-array-index-as-key',
        line: RELOCATED_LINE_C,
        fingerprint: FP_ARRAY_KEY,
      }),
    ];

    const result = evaluateReport({
      rawReportText: makeReport(extraSameRule),
      baseline: BASELINE_FIXTURE,
      exitCode: 0,
    });

    expect(result.verdict).toBe('fail');
    expect(result.summary.newWarningCount).toBe(1);
  });

  it('always fails on error-level findings even if matching a baseline fingerprint', () => {
    const asError = makeDiagnostic({
      filePath: 'src/features/Update/UpdateSystem/api/UpdateSystem.api.ts',
      normalizedFilePath: 'src/features/Update/UpdateSystem/api/UpdateSystem.api.ts',
      rule: 'async-defer-await',
      severity: 'error',
      fingerprint: FP_DEFER_AWAIT,
    });

    const result = evaluateReport({
      rawReportText: makeReport([asError]),
      baseline: BASELINE_FIXTURE,
      exitCode: 1,
    });

    expect(result.verdict).toBe('fail');
    expect(result.summary.errorCount).toBe(1);
    expect(result.failures).toEqual([]);
  });
});

describe('incomplete scans, malformed JSON, and tool failures', () => {
  it('fails on missing, malformed, or non-object JSON reports', () => {
    const missing = evaluateReport({ rawReportText: null, baseline: EMPTY_BASELINE, exitCode: 1 });
    expect(missing.verdict).toBe('fail');
    expect(missing.failures.some((item) => item.includes('did not write a JSON report'))).toBe(true);

    const malformed = evaluateReport({ rawReportText: '{broken', baseline: EMPTY_BASELINE, exitCode: 0 });
    expect(malformed.verdict).toBe('fail');
    expect(malformed.failures.some((item) => item.includes('Malformed React Doctor JSON'))).toBe(true);

    for (const payload of ['null', '[]', '"string"', '123']) {
      const nonObject = evaluateReport({ rawReportText: payload, baseline: EMPTY_BASELINE, exitCode: 0 });
      expect(nonObject.verdict).toBe('fail');
      expect(nonObject.failures).toContain('React Doctor JSON report root must be an object');
    }

    const emptyObject = evaluateReport({ rawReportText: '{}', baseline: EMPTY_BASELINE, exitCode: 0 });
    expect(emptyObject.verdict).toBe('fail');
    expect(emptyObject.failures.some((item) => item.includes('no scanned projects'))).toBe(true);
    expect(emptyObject.failures.some((item) => item.includes('"diagnostics" must be an array'))).toBe(true);
  });

  it('fails when filesScanned or scannedFileCount is zero', () => {
    const zeroProjectFiles = evaluateReport({
      rawReportText: makeReport([], {
        projects: [
          {
            complete: true,
            skippedChecks: [],
            analyzedFileCount: 0,
            scannedFileCount: 0,
          },
        ],
      }),
      baseline: EMPTY_BASELINE,
      exitCode: 0,
    });

    expect(zeroProjectFiles.verdict).toBe('fail');
    expect(zeroProjectFiles.failures.some((item) => item.includes('scannedFileCount is 0'))).toBe(true);
    expect(zeroProjectFiles.failures.some((item) => item.includes('analyzedFileCount is 0'))).toBe(true);

    const zeroTopLevelFiles = evaluateReport({
      rawReportText: makeReport([], { filesScanned: 0 }),
      baseline: EMPTY_BASELINE,
      exitCode: 0,
    });

    expect(zeroTopLevelFiles.verdict).toBe('fail');
    expect(zeroTopLevelFiles.failures.some((item) => item.includes('filesScanned is 0'))).toBe(true);
  });

  it('fails on incomplete scans and skipped checks or projects', () => {
    const incompleteProject = evaluateReport({
      rawReportText: makeReport([], {
        projects: [
          {
            complete: false,
            skippedChecks: ['dead-code'],
            analyzedFileCount: 1,
            scannedFileCount: SCANNED_FILES,
          },
        ],
        skippedProjects: [{ directory: '/runner/apps/web', reason: 'max-duration' }],
      }),
      baseline: EMPTY_BASELINE,
      exitCode: 0,
    });

    expect(incompleteProject.verdict).toBe('fail');
    expect(incompleteProject.failures.some((item) => item.includes('did not complete'))).toBe(true);
    expect(incompleteProject.failures.some((item) => item.includes('skipped checks'))).toBe(true);
    expect(incompleteProject.failures.some((item) => item.includes('project(s) skipped'))).toBe(true);
    expect(incompleteProject.failures.some((item) => item.includes('analyzed 1 of'))).toBe(true);
  });

  it('fails on non-full mode, tool error, and unexpected exit codes', () => {
    const nonFull = evaluateReport({
      rawReportText: makeReport([], { mode: 'diff', ok: false, error: { message: 'boom' } }),
      baseline: EMPTY_BASELINE,
      exitCode: CRASH_EXIT_CODE,
    });

    expect(nonFull.verdict).toBe('fail');
    expect(nonFull.failures.some((item) => item.includes('must be "full"'))).toBe(true);
    expect(nonFull.failures.some((item) => item.includes('tool error: boom'))).toBe(true);
    expect(nonFull.failures.some((item) => item.includes(`unexpected status ${CRASH_EXIT_CODE}`))).toBe(true);
  });
});

describe('reporting, annotations, and sanitization', () => {
  it('strips host paths from sanitized diagnostics and emits summary and annotations', () => {
    const webDir = '/home/runner/work/metabox/metabox/apps/web';
    expect(normalizeFilePath(`${webDir}/src/shared/ui/Example.tsx`, webDir)).toBe('src/shared/ui/Example.tsx');

    const result = evaluateReport({
      rawReportText: makeReport([
        makeDiagnostic({
          filePath: `${webDir}/src/shared/ui/Example.tsx`,
          normalizedFilePath: `${webDir}/src/shared/ui/Example.tsx`,
        }),
      ]),
      baseline: EMPTY_BASELINE,
      exitCode: 1,
      webDir,
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('/home/runner');
    expect(result.diagnostics[0].filePath).toBe('src/shared/ui/Example.tsx');

    const summary = formatSummary(result);
    expect(summary).toContain('FAIL');
    expect(summary).toContain('react-doctor/no-array-index-as-key');
    expect(summary).toContain(`apps/web/src/shared/ui/Example.tsx:${NEW_LINE}`);
    expect(summary).toContain(LOCAL_CHECK_COMMAND);
    expect(summary).toContain(REMEDIATION_DOCS_URL);

    const annotations = formatAnnotations(result);
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toContain(
      `::error file=apps/web/src/shared/ui/Example.tsx,line=${NEW_LINE},col=${BASE_COLUMN}`
    );
    expect(annotations[0]).toContain('react-doctor/no-array-index-as-key');
    expect(annotations[0]).toContain(LOCAL_CHECK_COMMAND);
  });
});
