# Code review checklist

The rules of the [Architecture and style guide](./Architecture&Style.md), collected into a checklist. An exception is recorded with a comment in the code.

Only what a human checks. Layer boundaries, file and folder naming, `any`, unsafe casts, floating promises, forbidden types, Tailwind classes, correctness of ARIA roles and labels, destructuring of a query result and DOM access in tests are covered by `pnpm lint`; the source of the rules is `apps/web/.oxlintrc.json`.

## Architecture

- [ ] `index.ts` contains only re-exports
- [ ] Code is split into the `ui` / `api` / `model` / `lib` segments
- [ ] Related slices are grouped into a folder
- [ ] UI components in `shared` have no domain state
- [ ] Complex component logic is moved into a hook: with a domain rule, into `model`; screen composition without domain knowledge, into `lib`
- [ ] A user scenario is handled by `features/*`, the page only composes
- [ ] The model is created by the owning slice, not by a form or a component
- [ ] Branching by node type is a "type → component" table, not an `if` chain
- [ ] A module with no counterpart in the domain lives in `shared`, not in `entities`
- [ ] Parts of one cohesive UI use the [composition conventions](./Architecture&Style.md#components). Shape and visual variants reuse a base. The compound API stays in the owning scope, and shared state has the narrowest owner it needs.

## Style

- [ ] A memoized component has the `Proto` suffix, `memo(Proto)` is what is exported
- [ ] Constants are in `SCREAMING_SNAKE_CASE`, grouped ones are an object with keys in `PascalCase`
- [ ] No magic strings; anything repeated more than twice is moved into a constant
- [ ] Custom logs are in upper case and in brackets: `[APPLY] ...`
- [ ] One component per file; fields and blocks are neighbouring files, helpers are in `model` or `lib`, JSX is not kept in variables ([`AGENTS.md`](../../AGENTS.md))
- [ ] Comments are only a contract the signature does not show or a non-obvious "why", one or two sentences ([root `AGENTS.md`](../../../../AGENTS.md))

## Maintainability

- [ ] `TODO` / `FIXME` come with an explanation and a link to the task
- [ ] `pnpm --filter web run check:react` passes (uses pinned `lint:react` against `apps/web/doctor.baseline.json`; enforces zero warnings via `--blocking warning` once the baseline is empty)
- [ ] Linter rule suppressions, `apps/web/doctor.config.jsonc` exclusions, `apps/web/doctor.baseline.json` entries, and inline disables are reviewed explicitly: each carries a reason, the narrowest file/rule scope, regression evidence, and a tracked exception issue; a cast in adapters is covered by `oxlint-disable-next-line` with an explanation
- [ ] `react-doctor` upgrades are verified against the current rule inventory in `apps/web/doctor.config.jsonc` and `apps/web/doctor.baseline.json`
- [ ] Runtime performance checks ([Performance guide](./Performance.md)) remain independent of static React Doctor checks
- [ ] No stubs passed off as an implementation: empty branches, "return a mock for now"

## Performance

- [ ] Function calls are moved out of the render body
- [ ] `memo` is used where it saves something (lists, tree nodes), not everywhere
- [ ] Functions in `props` of a memoized component are wrapped in `useCallback`
- [ ] A `props` spread is deliberate
- [ ] Unsubscribing happens in the `useEffect` cleanup

## State

- [ ] The store does not go to the network
- [ ] No subscription to the whole store
- [ ] A computed value is taken by a selector, not by calling an action after subscribing
- [ ] The number of selected fields in a component is reasonable
- [ ] A store with selectors is declared as `*Proto`, the result of `createReactSelectors` is what is exported
- [ ] The draft is not filled with default values
- [ ] An unrecognized node is kept without normalization
- [ ] The diff is computed by a selector, not stored in a field
- [ ] Stream snapshots are applied in a batch, not on every message
- [ ] [Route parameters and slice state](./StateManagement.md#the-applications-three-stores) each own their values. React Context does not carry frequently changing domain data to a whole compound tree.

## Requests

- [ ] GET goes through `useQuery`, everything else through `useMutation`
- [ ] The fetch function is separate from the hook and takes an `AxiosRequestConfig` with `signal`
- [ ] `queryKey` is built by a factory, not a literal
- [ ] The endpoint address is moved into a constant
- [ ] `gcTime` and `staleTime` are set, and `gcTime` is not lower than `staleTime`
- [ ] The response type is passed as a generic
- [ ] Transformations happen in `select`, the cache is not mutated
- [ ] After a mutation, invalidation runs with an exact key
- [ ] Error and success texts are set in `meta` as keys of the `shared` namespace, not as strings
- [ ] A runtime stream topic is not wrapped in Query; the handler takes a `StreamSource` and returns an unsubscribe function
- [ ] Mutations are not retried, Apply is not repeated automatically
- [ ] Polling is stopped on a hidden tab
- [ ] Daemon unavailability and a sing-box error are separate screen states

## Forms

- [ ] The form has a model derived from a Zod schema
- [ ] `useFormContext` is called with the model generic
- [ ] Fields are registered through `Controller`
- [ ] Field paths are written in dot notation
- [ ] The form is typed against the node type, not the whole config
- [ ] A mismatch between UI and DTO is resolved by an adapter schema, not by mapping on submit
- [ ] `.transform()` did not get into a generated schema
- [ ] When a list gets a form: it is built with `useFieldArray`, the row key is `field.id`. For now lists are edited by document patches in the store
- [ ] Submit does not send empty values and defaults
- [ ] Raw mode writes changes as one patch, a parse error does not erase the text
- [ ] When parsing of `sing-box check` output appears: a parsed error is attached to the field of its node. For now the output is shown in full in the apply bar

## Texts

- [ ] New text lives in the `i18n` of its slice, not as a string in code
- [ ] The component calls `useTranslation` with its own namespace
- [ ] Toast text lives in the `shared` namespace, not in the slice dictionary
- [ ] A new namespace is loaded by the route loader or the app entry
- [ ] A numeral is built with i18next pluralization, not by choosing the form in code
- [ ] Headings, buttons and labels use [sentence case](./Design.md#interface-copy)
- [ ] A phrase with markup is built with `<Trans>`, not by gluing several `t()` together
- [ ] New text is added to all languages: a key mismatch fails the build

## Styles

- [ ] Conditional classes are built with `cn()`
- [ ] Component variants are defined with `cva`
- [ ] Images are responsive
- [ ] No new `.css` files appeared (existing exception: `ProxyNodeLayout.module.css`)

## Design

- [ ] The applicable steps in the [UI workflow](./Design.md#ui-workflow) are complete, including browser verification and the prototype comparison when a prototype was used.
- [ ] [Layout stability](./Design.md#layout-stability-across-states) was checked across changes in status, temporary controls and help popovers.
- [ ] [Responsive layout](./Design.md#responsive-layout) fills the space allocated by the container. Controls stay reachable and text wraps without clipping at narrow, intermediate and wide widths and at 200% text resize. Check nested overflow as well as the document, with long names and translations.
- [ ] Each navigation or in-screen transition has one owner. Verify opening and closing, keyboard focus, and the immediate end state with reduced motion. Changes in normal-flow size commit once. Check [animation cost](./Design.md#animation-cost) on representative data when motion affects a large area. [Implementation](./Styles.md#transition-animation)

## Design verification

- [ ] Compare the implemented UI against the approved mockup and production handoff, not only unit tests
- [ ] Verify live rendered states in a browser at `1440` / `375` / `320` px in both light and dark themes (including expanded disclosures, native `<select>` controls and actions, with no horizontal scroll)
- [ ] Test live mutations over expanded or scrolled virtualized lists (reorder, edit, and delete while expanded; deep-link jump when scrolled; no row overlap or scroll jump) and run touched E2E specs with `--repeat-each`
- [ ] Separate missing backend, schema, or core capabilities from layout bugs using `generated.ts` and `daemon.generated.ts` instead of inventing fake UI state

## Tests

- [ ] The test checks behaviour, not implementation
- [ ] The test is isolated: its own `QueryClient`, a reset store, cleared mocks
- [ ] A new Zod schema has positive and negative cases
- [ ] A change in adapters comes with a golden round-trip fixture
- [ ] Timers in tests are fake, there are no real delays
- [ ] A virtualized list is tested with a size mock
