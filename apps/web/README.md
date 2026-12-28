# web: the metabox SPA

React 19 + TypeScript + Vite. The build goes to `apps/web/dist` and is embedded into the daemon (`apps/metaboxd`).

A workspace package. Commands are in `scripts` of `package.json`: `dev`, `build`, `test`; from the repository root they run as `pnpm --filter web <script>`. Lint and formatting are shared across the repository and run only from the root: `pnpm lint` and `pnpm format`; the package has no `lint` script of its own. `lint:react` runs the pinned `react-doctor` scan with telemetry and supply-chain checks disabled. `check:react` runs the blocking React Doctor gate used in CI: it compares a full scan against `doctor.baseline.json` by rule and fingerprint, fails on errors, new warnings, incomplete scans, malformed reports, and tool failures, and switches to `--blocking warning` (zero warnings) once the baseline is empty. Rule exceptions and their reasons live in `doctor.config.jsonc`; every change to exclusions, baseline entries, or inline disables requires explicit review with a reason, narrow scope, regression evidence, and a tracked issue. Runtime performance checks stay independent of React Doctor.

Frontend rules: [`AGENTS.md`](./AGENTS.md); guides: [`docs/`](./docs/README.md); product requirements: [`docs/PRD.md`](../../docs/PRD.md).
