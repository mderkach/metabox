---
title: React 19 API Changes
impact: MEDIUM
impactDescription: cleaner component definitions and context usage
tags: react19, refs, context, hooks
---

## React 19 API Changes

> **⚠️ React 19+ only.** Skip this if you're on React 18 or earlier.

In React 19, `ref` can be a regular prop and `use()` can read Context. Prefer a ref prop in new Metabox components. Keep generated shadcn primitives unchanged.

**Incorrect (forwardRef in React 19):**

```tsx
const ComposerInput = forwardRef<TextInput, Props>((props, ref) => {
  return <TextInput ref={ref} {...props} />;
});
```

**Correct (ref as a regular prop):**

```tsx
function ComposerInput({ ref, ...props }: Props & { ref?: React.Ref<TextInput> }) {
  return <TextInput ref={ref} {...props} />;
}
```

**Context with a top-level hook:**

```tsx
const value = useContext(MyContext);
```

**Context with `use()`:**

```tsx
const value = use(MyContext);
```

`use()` can also be called conditionally, unlike `useContext()`.
