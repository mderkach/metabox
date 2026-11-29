---
name: vercel-composition-patterns
description: React composition patterns that scale. Use when refactoring components with
  boolean prop proliferation, building flexible component libraries, or
  designing reusable APIs. Triggers on tasks involving compound components,
  render props, context providers, or component architecture. Includes React 19
  API changes.
license: MIT
metadata:
  author: vercel
  version: '1.0.0'
---

# React Composition Patterns

Composition patterns for building flexible, maintainable React components. Avoid
boolean prop proliferation by using compound components, lifting state, and
composing internals. These patterns make codebases easier for both humans and AI
agents to work with as they scale.

## Metabox conventions

Read the frontend [architecture guide](../../../apps/web/docs/guides/Architecture&Style.md#components) and [state ownership rules](../../../apps/web/docs/guides/StateManagement.md#area-of-responsibility) before applying the examples.

- Reuse a base component and use `cva` for presentation variants. Use named wrappers around that base when variants expose different behavior, slots, or actions. Keep controlled props such as `open` when they express real state.
- Expose a compound API for parts that make up one coherent UI, such as `ConnectionTable.Root`, `.Toolbar`, and `.Body`, or the regions of a walkthrough. Keep one component per file and export externally used parts through the owning slice's public API. A shared namespace can express the relationship even when props and children carry all the data.
- In `HowItWorks`, a glossary panel and its term link are a candidate for `Terms.Panel` and `Terms.Link`. Consider a separate walkthrough API for choices and groups if callers need to assemble those parts. Keep the API within the page slice and give each namespace a coherent purpose.
- Use a small local Context only for UI coordination shared by the compound parts. Subscribe to domain state through narrow selectors in the owning slice and keep HTTP state in TanStack Query. The provider examples below illustrate UI composition.

## When to Apply

Reference these guidelines when:

- Refactoring components with many boolean props
- Building reusable component libraries
- Designing flexible component APIs
- Reviewing component architecture
- Working with compound components or context providers

## Rule Categories by Priority

| Priority | Category                | Impact | Prefix          |
| -------- | ----------------------- | ------ | --------------- |
| 1        | Component Architecture  | HIGH   | `architecture-` |
| 2        | State Management        | MEDIUM | `state-`        |
| 3        | Implementation Patterns | MEDIUM | `patterns-`     |
| 4        | React 19 APIs           | MEDIUM | `react19-`      |

## Quick Reference

### 1. Component Architecture (HIGH)

- `architecture-avoid-boolean-props` - Don't add boolean props to customize
  behavior; use composition
- `architecture-compound-components` - Expose cooperating component parts as a
  compound API

### 2. State Management (MEDIUM)

- `state-decouple-implementation` - Keep component state with its owner
- `state-context-interface` - Define a narrow contract for parts sharing UI state
- `state-lift-state` - Lift local UI state when siblings need to coordinate

### 3. Implementation Patterns (MEDIUM)

- `patterns-explicit-variants` - Compose a shared base to expose distinct behaviors
- `patterns-children-over-render-props` - Use children for composition instead
  of renderX props

### 4. React 19 APIs (MEDIUM)

> **⚠️ React 19+ only.** Skip this section if using React 18 or earlier.

- `react19-no-forwardref` - Prefer a ref prop for new components. Use `use()` for
  context when it helps, and leave generated shadcn primitives untouched.

## How to Use

Read individual rule files for detailed explanations and code examples:

```
rules/architecture-avoid-boolean-props.md
rules/state-context-interface.md
```

Each rule file contains:

- Brief explanation of why it matters
- Incorrect code example with explanation
- Correct code example with explanation
- Additional context and references

## Full Compiled Document

The upstream `AGENTS.md` compiles the generic examples. Apply the Metabox conventions above when referring to it.
