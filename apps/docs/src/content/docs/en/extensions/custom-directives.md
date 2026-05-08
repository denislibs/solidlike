---
title: Custom directives
description: Build new attribute-style template helpers (long-press, tooltip, intersection).
---

Flint's template syntax has built-in directives: `@event`, `.prop`, `?attr`, `ref`. But you can write your own: behaviours that look like attributes in templates but execute custom DOM logic.

The pattern: a directive is a **callback ref** that wires up listeners and returns a cleanup. Conceptually identical to React's `useEffect` for DOM, but composes naturally with our `ref=` syntax.

## A long-press directive

```ts
// directives/long-press.ts
export function longPress(handler: () => void, ms = 600) {
  return (el: Element | null) => {
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const start = () => { timer = setTimeout(handler, ms); };
    const cancel = () => { if (timer) clearTimeout(timer); };

    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('pointerleave', cancel);

    // Cleanup runs when ref(null) fires (on unmount)
    return () => {
      el.removeEventListener('pointerdown', start);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('pointerleave', cancel);
      if (timer) clearTimeout(timer);
    };
  };
}
```

Usage:

```ts
html`
  <button ref=${longPress(() => deleteItem(id), 800)}>
    Hold to delete
  </button>
`
```

## A tooltip directive

```ts
// directives/tooltip.ts
export function tooltip(text: string) {
  return (el: Element | null) => {
    if (!el) return;
    const enter = () => showTooltip(el, text);
    const leave = () => hideTooltip();
    el.addEventListener('mouseenter', enter);
    el.addEventListener('mouseleave', leave);
    return () => {
      el.removeEventListener('mouseenter', enter);
      el.removeEventListener('mouseleave', leave);
      hideTooltip();
    };
  };
}

html`<button ref=${tooltip('Save your changes')}>Save</button>`
```

## A reactive directive

If your directive needs to react to signal changes, wrap your logic in an `effect`:

```ts
import { effect, type Signal } from '@flint/core';

export function intersection(
  isVisible: Signal<boolean>,
  options?: IntersectionObserverInit,
) {
  return (el: Element | null) => {
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { isVisible.value = entry?.isIntersecting ?? false; },
      options,
    );
    obs.observe(el);
    return () => obs.disconnect();
  };
}

// Usage
const visible = signal(false);

html`
  <section ref=${intersection(visible)}>
    Content here…
  </section>
  ${() => visible.value ? html`<analytics-pixel></analytics-pixel>` : null}
`
```

## Convention: directive factories

By convention, a directive is a **function that returns a callback ref**. Arguments are the directive's configuration. This composes well:

```ts
html`<button
  ref=${longPress(onDelete)}
  ref=${tooltip('Delete')}
></button>`
```

(Multiple `ref=` on one element is supported — Flint chains them.)

## Why not a special syntax?

Frameworks like Vue have `v-foo` directives baked into the parser. Flint deliberately doesn't — adding parser-level extensions ties the framework to a build step. The callback-ref approach gives you 95% of the ergonomics with zero compiler involvement.
