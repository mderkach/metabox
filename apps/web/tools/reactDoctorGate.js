// Evaluates a full React Doctor JSON report against the reviewed baseline, failing on
// errors, new warnings, incomplete scans, malformed reports, and tool failures.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const WEB_DIR = path.resolve(import.meta.dirname, '..');
export const DEFAULT_BASELINE_PATH = path.join(WEB_DIR, 'doctor.baseline.json');
export const LOCAL_CHECK_COMMAND = 'pnpm --filter web run check:react';
export const LOCAL_SCAN_COMMAND = 'pnpm --filter web run lint:react';
export const REMEDIATION_DOCS_URL = 'https://www.react.doctor/';
export const POLICY_DOC_PATH = 'apps/web/docs/guides/ReviewChecklist.md';

const BASELINE_SCHEMA_VERSION = 1;
const REPORT_SCHEMA_WITH_COMPLETE = 3;
const JSON_INDENT = 2;
const ARGV_OFFSET = 2;
const REPO_WEB_PREFIX = 'apps/web/';
const MAX_SUMMARY_MESSAGE_LENGTH = 200;

const VALUE_FLAG_KEYS = {
  '--baseline': 'baselinePath',
  '--report': 'reportPath',
  '--summary': 'summaryPath',
  '--artifact': 'artifactPath',
};

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isPositiveInt = (value) => typeof value === 'number' && Number.isInteger(value) && value > 0;
const trimmedString = (value) => (typeof value === 'string' ? value.trim() : '');
const errorText = (error) => (error instanceof Error ? error.message : String(error));
const firstNonEmpty = (...values) => values.find((value) => typeof value === 'string' && value !== '') ?? '';

/** Normalizes a diagnostic file path to forward slashes relative to `apps/web/`. */
export function normalizeFilePath(rawPath, webDir = WEB_DIR) {
  let normalized = trimmedString(rawPath);
  if (!normalized) {
    return '';
  }

  if (path.isAbsolute(normalized)) {
    const relative = path.relative(webDir, normalized);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      normalized = relative;
    }
  }

  normalized = normalized.replaceAll('\\', '/').replace(/^\.\//, '');
  return normalized.startsWith(REPO_WEB_PREFIX) ? normalized.slice(REPO_WEB_PREFIX.length) : normalized;
}

/** Builds a repository-root relative path for GitHub annotations and job summaries. */
export function toRepoPath(normalizedPath) {
  if (!normalizedPath) {
    return REPO_WEB_PREFIX;
  }

  return normalizedPath.startsWith(REPO_WEB_PREFIX) ? normalizedPath : `${REPO_WEB_PREFIX}${normalizedPath}`;
}

/** Resolves the canonical `plugin/rule` identifier for a diagnostic. */
export function formatRuleId(diagnostic) {
  const rule = trimmedString(diagnostic.rule);
  const plugin = trimmedString(diagnostic.plugin);

  if (plugin && rule && !rule.startsWith(`${plugin}/`)) {
    return `${plugin}/${rule}`;
  }

  return firstNonEmpty(rule, plugin, 'unknown/unknown');
}

/** Computes the stable matching key `(rule, filePath, fingerprint)` for baseline comparison. */
export function diagnosticKey(rule, filePath, fingerprint) {
  return `${rule}\0${filePath}\0${fingerprint}`;
}

function sanitizeDiagnostic(diagnostic, webDir) {
  const rule = formatRuleId(diagnostic);
  const filePath = normalizeFilePath(diagnostic.normalizedFilePath ?? diagnostic.filePath, webDir);
  const message = trimmedString(diagnostic.message);
  const fingerprint =
    trimmedString(diagnostic.fingerprint) ||
    createHash('sha256').update(`${rule}\0${filePath}\0${message}`).digest('hex');

  return {
    severity: typeof diagnostic.severity === 'string' ? diagnostic.severity : 'unknown',
    rule,
    filePath,
    line: isPositiveInt(diagnostic.line) ? diagnostic.line : 1,
    column: isPositiveInt(diagnostic.column) ? diagnostic.column : 1,
    endLine: isPositiveInt(diagnostic.endLine) ? diagnostic.endLine : undefined,
    title: trimmedString(diagnostic.title),
    message,
    help: trimmedString(diagnostic.help),
    category: trimmedString(diagnostic.category),
    fingerprint,
  };
}

function compareDiagnostics(left, right) {
  const comparisons = [
    left.filePath.localeCompare(right.filePath),
    left.line - right.line,
    left.column - right.column,
    left.rule.localeCompare(right.rule),
    left.fingerprint.localeCompare(right.fingerprint),
  ];

  return comparisons.find((delta) => delta !== 0) ?? 0;
}

/** Parses and validates the reviewed baseline JSON file. */
export function parseBaseline(rawText, baselinePath = DEFAULT_BASELINE_PATH) {
  let parsed;

  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error(`Malformed baseline JSON in ${baselinePath}: ${errorText(error)}`);
  }

  if (!isPlainObject(parsed)) {
    throw new Error(`Invalid baseline in ${baselinePath}: root must be a JSON object`);
  }

  if (parsed.schemaVersion !== BASELINE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported baseline schemaVersion in ${baselinePath}: expected ${BASELINE_SCHEMA_VERSION}, got ${String(parsed.schemaVersion)}`
    );
  }

  if (!Array.isArray(parsed.findings)) {
    throw new Error(`Invalid baseline in ${baselinePath}: "findings" must be an array`);
  }

  const entries = [];
  const seenKeys = new Set();
  let totalCount = 0;

  for (const [index, entry] of parsed.findings.entries()) {
    if (!isPlainObject(entry)) {
      throw new Error(`Invalid baseline entry at index ${index}: expected an object`);
    }

    const rule = trimmedString(entry.rule);
    const filePath = normalizeFilePath(entry.filePath);
    const fingerprint = trimmedString(entry.fingerprint);
    const reason = trimmedString(entry.reason);
    const { count } = entry;

    if (!rule || !filePath || !fingerprint || !reason) {
      throw new Error(`Invalid baseline entry at index ${index}: rule, filePath, fingerprint, and reason are required`);
    }

    if (!isPositiveInt(count)) {
      throw new Error(`Invalid baseline entry at index ${index}: count must be a positive integer`);
    }

    const key = diagnosticKey(rule, filePath, fingerprint);
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate baseline entry at index ${index} for ${rule} in ${filePath}`);
    }

    seenKeys.add(key);
    totalCount += count;
    entries.push({ rule, filePath, fingerprint, count, reason });
  }

  return { schemaVersion: BASELINE_SCHEMA_VERSION, findings: entries, totalCount };
}

/** Loads and validates a baseline file from disk. */
export function loadBaseline(baselinePath = DEFAULT_BASELINE_PATH) {
  if (!existsSync(baselinePath)) {
    throw new Error(`Baseline file does not exist: ${baselinePath}`);
  }

  return parseBaseline(readFileSync(baselinePath, 'utf8'), baselinePath);
}

/** Returns the supported React Doctor `--blocking` mode for the given baseline. */
export function blockingModeForBaseline(baseline) {
  return baseline.totalCount === 0 ? 'warning' : 'error';
}

function validateReportStructure(report) {
  if (!isPlainObject(report)) {
    return ['React Doctor JSON report root must be an object'];
  }

  const failures = [];

  if (!isPositiveInt(report.schemaVersion)) {
    failures.push(`Unsupported or missing report schemaVersion: ${String(report.schemaVersion)}`);
  }
  if (report.ok !== true) {
    failures.push('React Doctor reported ok !== true');
  }
  if (report.error != null) {
    const message =
      isPlainObject(report.error) && typeof report.error.message === 'string'
        ? report.error.message
        : 'unknown tool error';
    failures.push(`React Doctor reported tool error: ${message}`);
  }
  if (report.mode !== 'full') {
    failures.push(`React Doctor scan mode must be "full", got ${JSON.stringify(report.mode)}`);
  }
  if (report.reactDetected === false) {
    failures.push('React Doctor did not detect React in the scanned project');
  }
  if (report.baselineDegraded === true) {
    failures.push('React Doctor reported degraded baseline comparison');
  }
  if (typeof report.filesScanned === 'number' && report.filesScanned <= 0) {
    failures.push(`Incomplete scan: filesScanned is ${report.filesScanned}`);
  }
  if (Array.isArray(report.skippedProjects) && report.skippedProjects.length > 0) {
    failures.push(`Incomplete scan: ${report.skippedProjects.length} project(s) skipped`);
  }

  if (!Array.isArray(report.projects) || report.projects.length === 0) {
    failures.push('Incomplete scan: report contains no scanned projects');
  } else {
    for (const [index, project] of report.projects.entries()) {
      if (!isPlainObject(project)) {
        failures.push(`Invalid project entry at index ${index}`);
        continue;
      }

      if (report.schemaVersion >= REPORT_SCHEMA_WITH_COMPLETE && project.complete !== true) {
        failures.push(`Incomplete scan: project #${index + 1} did not complete`);
      } else if (project.complete === false) {
        failures.push(`Incomplete scan: project #${index + 1} marked incomplete`);
      }

      if (Array.isArray(project.skippedChecks) && project.skippedChecks.length > 0) {
        failures.push(`Incomplete scan: skipped checks (${project.skippedChecks.join(', ')})`);
      }

      if (typeof project.scannedFileCount !== 'number' || project.scannedFileCount <= 0) {
        failures.push(`Incomplete scan: project #${index + 1} scannedFileCount is ${String(project.scannedFileCount)}`);
      }

      if (typeof project.analyzedFileCount === 'number') {
        if (project.analyzedFileCount <= 0) {
          failures.push(`Incomplete scan: project #${index + 1} analyzedFileCount is ${project.analyzedFileCount}`);
        } else if (
          typeof project.scannedFileCount === 'number' &&
          project.analyzedFileCount < project.scannedFileCount
        ) {
          failures.push(`Incomplete scan: analyzed ${project.analyzedFileCount} of ${project.scannedFileCount} files`);
        }
      }
    }
  }

  if (!Array.isArray(report.diagnostics)) {
    failures.push('Invalid report: "diagnostics" must be an array');
  }
  if (!isPlainObject(report.summary)) {
    failures.push('Invalid report: "summary" must be an object');
  }

  return failures;
}

/**
 * Evaluates a raw React Doctor JSON report against a validated baseline.
 * Returns a structured verdict, count summary, sanitized diagnostics, and any failures.
 */
export function evaluateReport({ rawReportText, baseline, exitCode = 0, spawnError = '', webDir = WEB_DIR }) {
  const blockingMode = blockingModeForBaseline(baseline);
  const failures = [];

  if (typeof spawnError === 'string' && spawnError !== '') {
    failures.push(`Failed to launch React Doctor: ${spawnError}`);
  }

  let report = null;
  let parsed = false;

  if (typeof rawReportText !== 'string' || rawReportText.trim() === '') {
    failures.push('React Doctor did not write a JSON report');
  } else {
    try {
      report = JSON.parse(rawReportText);
      parsed = true;
    } catch (error) {
      failures.push(`Malformed React Doctor JSON report: ${errorText(error)}`);
    }
  }

  if (parsed) {
    failures.push(...validateReportStructure(report));
  }

  const reportObj = isPlainObject(report) ? report : null;
  const rawDiagnostics = reportObj && Array.isArray(reportObj.diagnostics) ? reportObj.diagnostics : [];
  const diagnostics = rawDiagnostics
    .filter(isPlainObject)
    .map((item) => sanitizeDiagnostic(item, webDir))
    .sort(compareDiagnostics);

  if (diagnostics.length !== rawDiagnostics.length) {
    failures.push('Invalid report: one or more diagnostic entries are not objects');
  }

  const baselineBudget = new Map(
    baseline.findings.map((entry) => [
      diagnosticKey(entry.rule, entry.filePath, entry.fingerprint),
      { entry, remaining: entry.count },
    ])
  );

  const errors = [];
  const newWarnings = [];
  const matchedWarnings = [];
  const unknownSeverity = [];

  for (const item of diagnostics) {
    if (item.severity === 'error') {
      errors.push({ ...item, status: 'error' });
    } else if (item.severity === 'warning') {
      const slot = baselineBudget.get(diagnosticKey(item.rule, item.filePath, item.fingerprint));
      if (slot && slot.remaining > 0) {
        slot.remaining -= 1;
        matchedWarnings.push({ ...item, status: 'baselined' });
      } else {
        newWarnings.push({ ...item, status: 'new' });
      }
    } else {
      unknownSeverity.push({ ...item, status: 'error' });
    }
  }

  if (unknownSeverity.length > 0) {
    failures.push(`Invalid report: ${unknownSeverity.length} diagnostic(s) have an unknown severity`);
  }

  const removedWarnings = [];
  let removedWarningCount = 0;

  for (const { entry, remaining } of baselineBudget.values()) {
    if (remaining > 0) {
      removedWarningCount += remaining;
      removedWarnings.push({
        rule: entry.rule,
        filePath: entry.filePath,
        fingerprint: entry.fingerprint,
        count: remaining,
      });
    }
  }

  const actualErrorCount = errors.length;
  const actualWarningCount = matchedWarnings.length + newWarnings.length;

  if (reportObj && isPlainObject(reportObj.summary)) {
    if (reportObj.summary.errorCount !== actualErrorCount) {
      failures.push(
        `Report summary errorCount (${String(reportObj.summary.errorCount)}) disagrees with diagnostics (${actualErrorCount})`
      );
    }
    if (reportObj.summary.warningCount !== actualWarningCount) {
      failures.push(
        `Report summary warningCount (${String(reportObj.summary.warningCount)}) disagrees with diagnostics (${actualWarningCount})`
      );
    }
  }

  if (typeof exitCode === 'number' && exitCode !== 0) {
    const expectedBlockingExit =
      exitCode === 1 && (actualErrorCount > 0 || (blockingMode === 'warning' && actualWarningCount > 0));
    if (!expectedBlockingExit) {
      failures.push(`React Doctor exited with unexpected status ${exitCode}`);
    }
  }

  let analyzedFileCount = 0;
  let scannedFileCount = 0;

  if (reportObj && Array.isArray(reportObj.projects)) {
    for (const project of reportObj.projects) {
      if (isPlainObject(project)) {
        analyzedFileCount += typeof project.analyzedFileCount === 'number' ? project.analyzedFileCount : 0;
        scannedFileCount += typeof project.scannedFileCount === 'number' ? project.scannedFileCount : 0;
      }
    }
  }

  const blockingFindings = [...errors, ...newWarnings, ...unknownSeverity];

  return {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    toolVersion: reportObj && typeof reportObj.version === 'string' ? reportObj.version : null,
    mode: reportObj && typeof reportObj.mode === 'string' ? reportObj.mode : null,
    blockingMode,
    verdict: failures.length === 0 && blockingFindings.length === 0 ? 'pass' : 'fail',
    failures,
    summary: {
      errorCount: actualErrorCount,
      warningCount: actualWarningCount,
      baselineWarningCount: baseline.totalCount,
      newWarningCount: newWarnings.length,
      removedWarningCount,
      matchedWarningCount: matchedWarnings.length,
      affectedFileCount: new Set(diagnostics.map((item) => item.filePath).filter(Boolean)).size,
      analyzedFileCount,
      scannedFileCount,
    },
    diagnostics: [...blockingFindings, ...matchedWarnings],
    removedWarnings,
  };
}

const escapeAnnotationMessage = (value) =>
  String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

const escapeAnnotationProperty = (value) =>
  escapeAnnotationMessage(value).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** Formats GitHub Actions workflow command annotations for blocking findings and gate failures. */
export function formatAnnotations(result) {
  const lines = result.failures.map(
    (failure) =>
      `::error title=${escapeAnnotationProperty('React Doctor gate')}::${escapeAnnotationMessage(
        `${failure} | Local: ${LOCAL_CHECK_COMMAND} | Docs: ${REMEDIATION_DOCS_URL}`
      )}`
  );

  for (const item of result.diagnostics) {
    if (item.status === 'baselined') {
      continue;
    }

    const file = escapeAnnotationProperty(toRepoPath(item.filePath));
    const title = escapeAnnotationProperty(`React Doctor (${item.severity}: ${item.rule})`);
    const details = [
      firstNonEmpty(item.message, item.title, item.rule),
      item.help ? `Fix: ${item.help}` : '',
      `Docs: ${REMEDIATION_DOCS_URL}`,
      `Local: ${LOCAL_CHECK_COMMAND}`,
    ]
      .filter(Boolean)
      .join(' | ');

    lines.push(
      `::error file=${file},line=${item.line},col=${item.column},title=${title}::${escapeAnnotationMessage(details)}`
    );
  }

  return lines;
}

function escapeMarkdownCell(value) {
  const collapsed = String(value).replaceAll(/\s+/g, ' ').trim();
  const truncated =
    collapsed.length > MAX_SUMMARY_MESSAGE_LENGTH
      ? `${collapsed.slice(0, MAX_SUMMARY_MESSAGE_LENGTH - 1)}…`
      : collapsed;

  return truncated.replaceAll('|', '\\|');
}

/** Formats the Markdown summary written to `$GITHUB_STEP_SUMMARY` and console output. */
export function formatSummary(result) {
  const { summary } = result;
  const delta = summary.warningCount - summary.baselineWarningCount;
  const signedDelta = delta > 0 ? `+${delta}` : String(delta);
  const modeLabel =
    result.blockingMode === 'warning' ? 'zero-warning (`--blocking warning`)' : 'baseline-diff (`--blocking error`)';

  const lines = [
    '### React Doctor',
    '',
    `- **Verdict:** ${result.verdict.toUpperCase()}`,
    `- **Mode:** ${modeLabel}`,
    `- **Errors:** ${summary.errorCount}`,
    `- **Warnings:** ${summary.warningCount} (baseline: ${summary.baselineWarningCount}, new: ${summary.newWarningCount}, removed: ${summary.removedWarningCount}, net delta: ${signedDelta})`,
    `- **Local command:** \`${LOCAL_CHECK_COMMAND}\` (raw scan: \`${LOCAL_SCAN_COMMAND}\`)`,
    `- **Remediation & policy:** [React Doctor docs](${REMEDIATION_DOCS_URL}) · \`${POLICY_DOC_PATH}\` · \`apps/web/doctor.config.jsonc\``,
  ];

  if (result.failures.length > 0) {
    lines.push('', '#### Gate failures', '', ...result.failures.map((failure) => `- ${failure}`));
  }

  if (result.diagnostics.length > 0) {
    lines.push('', '| Status | Severity | Rule | Place | Message |', '| --- | --- | --- | --- | --- |');
    for (const item of result.diagnostics) {
      const place = `${toRepoPath(item.filePath)}:${item.line}`;
      const message = escapeMarkdownCell(firstNonEmpty(item.message, item.title, item.rule));
      lines.push(`| ${item.status} | ${item.severity} | \`${item.rule}\` | \`${place}\` | ${message} |`);
    }
  } else if (result.failures.length === 0) {
    lines.push('', 'No React Doctor findings.');
  }

  if (result.removedWarnings.length > 0) {
    lines.push(
      '',
      `Resolved ${summary.removedWarningCount} baselined warning(s). Prune \`apps/web/doctor.baseline.json\` once those fixes land to tighten the gate.`
    );
  }

  return `${lines.join('\n')}\n`;
}

/** Runs the pinned `lint:react` script in `apps/web` and captures the JSON report. */
export function runReactDoctorScan(blockingMode, webDir = WEB_DIR) {
  const tempDir = mkdtempSync(path.join(tmpdir(), 'react-doctor-gate-'));
  const reportPath = path.join(tempDir, 'report.json');

  try {
    const proc = spawnSync(
      'pnpm',
      ['run', 'lint:react', '--blocking', blockingMode, '--json', '--json-out', reportPath],
      { cwd: webDir, encoding: 'utf8' }
    );

    return {
      rawReportText: existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : null,
      exitCode: typeof proc.status === 'number' ? proc.status : 1,
      spawnError: proc.error ? proc.error.message : '',
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const envSummary = process.env.GITHUB_STEP_SUMMARY ?? '';
  const options = {
    baselinePath: DEFAULT_BASELINE_PATH,
    reportPath: null,
    summaryPath: envSummary !== '' ? envSummary : null,
    artifactPath: null,
    annotations: process.env.GITHUB_ACTIONS === 'true',
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') {
      continue;
    }

    const valueKey = VALUE_FLAG_KEYS[arg];
    if (valueKey && argv[index + 1]) {
      options[valueKey] = path.resolve(argv[index + 1]);
      index += 1;
    } else if (arg === '--annotations') {
      options.annotations = true;
    } else if (arg === '--no-annotations') {
      options.annotations = false;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function writeFileEnsured(filePath, content, flag = 'w') {
  if (!filePath) {
    return;
  }

  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { encoding: 'utf8', flag });
}

function main() {
  let options;

  try {
    options = parseArgs(process.argv.slice(ARGV_OFFSET));
  } catch (error) {
    console.error(`[REACT-DOCTOR] ${errorText(error)}`);
    process.exitCode = 1;
    return;
  }

  let result;

  try {
    const baseline = loadBaseline(options.baselinePath);
    const scan = options.reportPath
      ? {
          rawReportText: existsSync(options.reportPath) ? readFileSync(options.reportPath, 'utf8') : null,
          exitCode: 0,
          spawnError: '',
        }
      : runReactDoctorScan(blockingModeForBaseline(baseline), WEB_DIR);

    result = evaluateReport({ ...scan, baseline, webDir: WEB_DIR });
  } catch (error) {
    result = {
      schemaVersion: BASELINE_SCHEMA_VERSION,
      toolVersion: null,
      mode: null,
      blockingMode: 'warning',
      verdict: 'fail',
      failures: [errorText(error)],
      summary: {
        errorCount: 0,
        warningCount: 0,
        baselineWarningCount: 0,
        newWarningCount: 0,
        removedWarningCount: 0,
        matchedWarningCount: 0,
        affectedFileCount: 0,
        analyzedFileCount: 0,
        scannedFileCount: 0,
      },
      diagnostics: [],
      removedWarnings: [],
    };
  }

  const markdown = formatSummary(result);
  process.stdout.write(markdown);
  writeFileEnsured(options.summaryPath, markdown, 'a');
  writeFileEnsured(options.artifactPath, `${JSON.stringify(result, null, JSON_INDENT)}\n`);

  if (options.annotations) {
    for (const annotation of formatAnnotations(result)) {
      process.stdout.write(`${annotation}\n`);
    }
  }

  process.exitCode = result.verdict === 'pass' ? 0 : 1;
}

if (import.meta.main) {
  main();
}
