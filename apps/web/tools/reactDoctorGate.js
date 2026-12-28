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

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Normalizes a diagnostic file path to forward slashes relative to `apps/web/`. */
export function normalizeFilePath(rawPath, webDir = WEB_DIR) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    return '';
  }

  let normalized = rawPath.trim();

  if (path.isAbsolute(normalized)) {
    const relative = path.relative(webDir, normalized);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      normalized = relative;
    }
  }

  normalized = normalized.replaceAll('\\', '/').replace(/^\.\//, '');

  if (normalized.startsWith(REPO_WEB_PREFIX)) {
    normalized = normalized.slice(REPO_WEB_PREFIX.length);
  }

  return normalized;
}

/** Builds a repository-root relative path for GitHub annotations and job summaries. */
export function toRepoPath(normalizedPath) {
  if (!normalizedPath) {
    return REPO_WEB_PREFIX;
  }

  return normalizedPath.startsWith(REPO_WEB_PREFIX) ? normalizedPath : `${REPO_WEB_PREFIX}${normalizedPath}`;
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value !== '') {
      return value;
    }
  }

  return '';
}

/** Resolves the canonical `plugin/rule` identifier for a diagnostic. */
export function formatRuleId(diagnostic) {
  const rule = typeof diagnostic.rule === 'string' ? diagnostic.rule.trim() : '';
  const plugin = typeof diagnostic.plugin === 'string' ? diagnostic.plugin.trim() : '';

  if (plugin && rule && !rule.startsWith(`${plugin}/`)) {
    return `${plugin}/${rule}`;
  }

  return firstNonEmpty(rule, plugin, 'unknown/unknown');
}

/** Computes the stable matching key `(rule, filePath, fingerprint)` for baseline comparison. */
export function diagnosticKey(rule, filePath, fingerprint) {
  return `${rule}\0${filePath}\0${fingerprint}`;
}

function fallbackFingerprint(rule, filePath, message) {
  return createHash('sha256').update(`${rule}\0${filePath}\0${message}`).digest('hex');
}

function sanitizeDiagnostic(diagnostic, webDir) {
  const rule = formatRuleId(diagnostic);
  const filePath = normalizeFilePath(diagnostic.normalizedFilePath ?? diagnostic.filePath, webDir);
  const message = typeof diagnostic.message === 'string' ? diagnostic.message.trim() : '';
  const fingerprint =
    typeof diagnostic.fingerprint === 'string' && diagnostic.fingerprint.trim() !== ''
      ? diagnostic.fingerprint.trim()
      : fallbackFingerprint(rule, filePath, message);

  return {
    severity: typeof diagnostic.severity === 'string' ? diagnostic.severity : 'unknown',
    rule,
    filePath,
    line:
      typeof diagnostic.line === 'number' && Number.isInteger(diagnostic.line) && diagnostic.line > 0
        ? diagnostic.line
        : 1,
    column:
      typeof diagnostic.column === 'number' && Number.isInteger(diagnostic.column) && diagnostic.column > 0
        ? diagnostic.column
        : 1,
    endLine:
      typeof diagnostic.endLine === 'number' && Number.isInteger(diagnostic.endLine) && diagnostic.endLine > 0
        ? diagnostic.endLine
        : undefined,
    title: typeof diagnostic.title === 'string' ? diagnostic.title.trim() : '',
    message,
    help: typeof diagnostic.help === 'string' ? diagnostic.help.trim() : '',
    category: typeof diagnostic.category === 'string' ? diagnostic.category.trim() : '',
    fingerprint,
  };
}

function compareDiagnostics(left, right) {
  const byFile = left.filePath.localeCompare(right.filePath);
  if (byFile !== 0) {
    return byFile;
  }

  const byLine = left.line - right.line;
  if (byLine !== 0) {
    return byLine;
  }

  const byColumn = left.column - right.column;
  if (byColumn !== 0) {
    return byColumn;
  }

  const byRule = left.rule.localeCompare(right.rule);
  if (byRule !== 0) {
    return byRule;
  }

  return left.fingerprint.localeCompare(right.fingerprint);
}

/** Parses and validates the reviewed baseline JSON file. */
export function parseBaseline(rawText, baselinePath = DEFAULT_BASELINE_PATH) {
  let parsed;

  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error(
      `Malformed baseline JSON in ${baselinePath}: ${error instanceof Error ? error.message : String(error)}`
    );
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

    const rule = typeof entry.rule === 'string' ? entry.rule.trim() : '';
    const filePath = normalizeFilePath(entry.filePath);
    const fingerprint = typeof entry.fingerprint === 'string' ? entry.fingerprint.trim() : '';
    const reason = typeof entry.reason === 'string' ? entry.reason.trim() : '';
    const { count } = entry;

    if (!rule || !filePath || !fingerprint || !reason) {
      throw new Error(`Invalid baseline entry at index ${index}: rule, filePath, fingerprint, and reason are required`);
    }

    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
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

  return {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    findings: entries,
    totalCount,
  };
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
  const failures = [];

  if (!isPlainObject(report)) {
    return ['React Doctor JSON report root must be an object'];
  }

  if (typeof report.schemaVersion !== 'number' || !Number.isInteger(report.schemaVersion) || report.schemaVersion < 1) {
    failures.push(`Unsupported or missing report schemaVersion: ${String(report.schemaVersion)}`);
  }

  if (report.ok !== true) {
    failures.push('React Doctor reported ok !== true');
  }

  if (report.error != null) {
    const errorMessage =
      isPlainObject(report.error) && typeof report.error.message === 'string'
        ? report.error.message
        : 'unknown tool error';
    failures.push(`React Doctor reported tool error: ${errorMessage}`);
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
 * Evaluates a parsed or raw React Doctor JSON report against a validated baseline.
 * Returns a structured verdict, count summary, sanitized diagnostics, and any failures.
 */
export function evaluateReport({ rawReportText, baseline, exitCode = 0, spawnError = '', webDir = WEB_DIR }) {
  const blockingMode = blockingModeForBaseline(baseline);
  const failures = [];

  if (typeof spawnError === 'string' && spawnError !== '') {
    failures.push(`Failed to launch React Doctor: ${spawnError}`);
  }

  let report = null;

  if (typeof rawReportText !== 'string' || rawReportText.trim() === '') {
    failures.push('React Doctor did not write a JSON report');
  } else {
    try {
      report = JSON.parse(rawReportText);
    } catch (error) {
      failures.push(`Malformed React Doctor JSON report: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (report !== null) {
    failures.push(...validateReportStructure(report));
  }

  const diagnostics =
    report !== null && Array.isArray(report.diagnostics)
      ? report.diagnostics
          .filter(isPlainObject)
          .map((item) => sanitizeDiagnostic(item, webDir))
          .sort(compareDiagnostics)
      : [];

  if (report !== null && Array.isArray(report.diagnostics) && diagnostics.length !== report.diagnostics.length) {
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
      continue;
    }

    if (item.severity === 'warning') {
      const key = diagnosticKey(item.rule, item.filePath, item.fingerprint);
      const slot = baselineBudget.get(key);

      if (slot && slot.remaining > 0) {
        slot.remaining -= 1;
        matchedWarnings.push({ ...item, status: 'baselined' });
      } else {
        newWarnings.push({ ...item, status: 'new' });
      }

      continue;
    }

    unknownSeverity.push({ ...item, status: 'error' });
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

  if (report !== null && isPlainObject(report.summary)) {
    if (report.summary.errorCount !== actualErrorCount) {
      failures.push(
        `Report summary errorCount (${String(report.summary.errorCount)}) disagrees with diagnostics (${actualErrorCount})`
      );
    }

    if (report.summary.warningCount !== actualWarningCount) {
      failures.push(
        `Report summary warningCount (${String(report.summary.warningCount)}) disagrees with diagnostics (${actualWarningCount})`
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

  const affectedFiles = new Set(diagnostics.map((item) => item.filePath).filter(Boolean));
  let analyzedFileCount = 0;
  let scannedFileCount = 0;

  if (report !== null && Array.isArray(report.projects)) {
    for (const project of report.projects) {
      if (isPlainObject(project)) {
        if (typeof project.analyzedFileCount === 'number') {
          analyzedFileCount += project.analyzedFileCount;
        }
        if (typeof project.scannedFileCount === 'number') {
          scannedFileCount += project.scannedFileCount;
        }
      }
    }
  }

  const blockingFindings = [...errors, ...newWarnings, ...unknownSeverity];
  const passed = failures.length === 0 && blockingFindings.length === 0;

  return {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    toolVersion: report !== null && typeof report.version === 'string' ? report.version : null,
    mode: report !== null && typeof report.mode === 'string' ? report.mode : null,
    blockingMode,
    verdict: passed ? 'pass' : 'fail',
    failures,
    summary: {
      errorCount: actualErrorCount,
      warningCount: actualWarningCount,
      baselineWarningCount: baseline.totalCount,
      newWarningCount: newWarnings.length,
      removedWarningCount,
      matchedWarningCount: matchedWarnings.length,
      affectedFileCount: affectedFiles.size,
      analyzedFileCount,
      scannedFileCount,
    },
    diagnostics: [...blockingFindings, ...matchedWarnings],
    removedWarnings,
  };
}

function escapeAnnotationProperty(value) {
  return String(value)
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A')
    .replaceAll(':', '%3A')
    .replaceAll(',', '%2C');
}

function escapeAnnotationMessage(value) {
  return String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

/** Formats GitHub Actions workflow command annotations for blocking findings and gate failures. */
export function formatAnnotations(result) {
  const lines = [];

  for (const failure of result.failures) {
    const title = escapeAnnotationProperty('React Doctor gate');
    const message = escapeAnnotationMessage(
      `${failure} | Local: ${LOCAL_CHECK_COMMAND} | Docs: ${REMEDIATION_DOCS_URL}`
    );
    lines.push(`::error title=${title}::${message}`);
  }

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
    const message = escapeAnnotationMessage(details);

    lines.push(`::error file=${file},line=${item.line},col=${item.column},title=${title}::${message}`);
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
    lines.push('', '#### Gate failures', '');
    for (const failure of result.failures) {
      lines.push(`- ${failure}`);
    }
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
      {
        cwd: webDir,
        encoding: 'utf8',
      }
    );

    const rawReportText = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : null;
    const spawnError = proc.error ? proc.error.message : '';
    const exitCode = typeof proc.status === 'number' ? proc.status : 1;

    return { rawReportText, exitCode, spawnError };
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

    if (arg === '--baseline' && argv[index + 1]) {
      options.baselinePath = path.resolve(argv[index + 1]);
      index += 1;
    } else if (arg === '--report' && argv[index + 1]) {
      options.reportPath = path.resolve(argv[index + 1]);
      index += 1;
    } else if (arg === '--summary' && argv[index + 1]) {
      options.summaryPath = path.resolve(argv[index + 1]);
      index += 1;
    } else if (arg === '--artifact' && argv[index + 1]) {
      options.artifactPath = path.resolve(argv[index + 1]);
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

function writeArtifact(artifactPath, result) {
  if (!artifactPath) {
    return;
  }

  mkdirSync(path.dirname(artifactPath), { recursive: true });
  writeFileSync(artifactPath, `${JSON.stringify(result, null, JSON_INDENT)}\n`, 'utf8');
}

function writeSummary(summaryPath, markdown) {
  if (!summaryPath) {
    return;
  }

  mkdirSync(path.dirname(summaryPath), { recursive: true });
  writeFileSync(summaryPath, markdown, { encoding: 'utf8', flag: 'a' });
}

function main() {
  let options;

  try {
    options = parseArgs(process.argv.slice(ARGV_OFFSET));
  } catch (error) {
    console.error(`[REACT-DOCTOR] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }

  let result;

  try {
    const baseline = loadBaseline(options.baselinePath);
    const blockingMode = blockingModeForBaseline(baseline);

    const scan = options.reportPath
      ? {
          rawReportText: existsSync(options.reportPath) ? readFileSync(options.reportPath, 'utf8') : null,
          exitCode: 0,
          spawnError: '',
        }
      : runReactDoctorScan(blockingMode, WEB_DIR);

    result = evaluateReport({
      rawReportText: scan.rawReportText,
      baseline,
      exitCode: scan.exitCode,
      spawnError: scan.spawnError,
      webDir: WEB_DIR,
    });
  } catch (error) {
    result = {
      schemaVersion: BASELINE_SCHEMA_VERSION,
      toolVersion: null,
      mode: null,
      blockingMode: 'warning',
      verdict: 'fail',
      failures: [error instanceof Error ? error.message : String(error)],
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
  writeSummary(options.summaryPath, markdown);
  writeArtifact(options.artifactPath, result);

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
