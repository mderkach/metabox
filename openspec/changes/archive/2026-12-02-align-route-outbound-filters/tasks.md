## 1. Routes filters

- [x] 1.1 Implement outbound transfer, the notice and the reset controls (AC-129). Cover the navigation and recovery scenarios in the router and mock-stand tests and map them in `docs/Verification.md`. Run `pnpm --filter web test` and `pnpm --filter web test:e2e simpleRoutes.e2e.test.ts --workers=1 --grep "Routes views|Editor filter|rule filters"`.
- [x] 1.2 Compare the controls with v11 in both themes at desktop and narrow widths, with keyboard and touch (AC-129). Run `pnpm --filter web check:design`.
- [x] 1.3 Update the English and Russian user documentation and validate the specification (AC-129). Run `pnpm spec:check` and `make trace-check`.
