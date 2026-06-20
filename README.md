# Flint

A fine-grained reactive frontend framework. **Signals** for state, **function components** for structure, **JSX** for templates — and zero virtual DOM. When `count` changes, only the text node showing `count` updates. Nothing re-renders.

Closest in spirit to Solid.js, with two additions baked in: **hierarchical dependency injection** and an opt-in **Custom Elements** layer for shipping reusable widgets.

```tsx
import { signal, derived, render } from '@flint/core';
import '@flint/dom-runtime';

const Counter = () => {
  const count = signal(0);
  const doubled = derived(() => count.value * 2);

  return (
    <button onClick={() => count.value++}>
      {count} (×2 = {doubled})
    </button>
  );
};

render(() => <Counter />, document.getElementById('app')!);
```

No class, no decorator, no Custom Element. A component is a plain function that runs **once** and returns JSX; reactivity afterwards flows entirely through signals.

## The three bets

1. **Signals beat the virtual DOM.** Fine-grained reactivity (`signal` → `derived` → `effect`) updates exactly the DOM that changed. No diffing, no scheduler heuristics, no `useMemo`, no deps arrays.
2. **Function components by default.** Mount with `render(fn, host)` — no build-time class machinery, great tree-shaking, a model anyone from React / Solid / Preact reads instantly. Reach for Custom Elements only when you actually need a reusable `<my-tag>`.
3. **JSX or tagged templates — equal first-class citizens.** JSX with typed props and IDE autocomplete; `html\`\`` tagged templates for zero-build pages. **The same reactive runtime sits under both.**

## Reactivity in one minute

One primitive — `signal` — and everything is built from it:

```ts
import { signal, derived, effect, store } from '@flint/core';

const count = signal(0);              // read/write reactive cell
const doubled = derived(() => count.value * 2);   // memoized, auto-tracked

effect(() => {                        // re-runs when its reads change
  console.log(count.value, doubled.value);
});

count.value = 5;                      // effect runs once (batched)

// `store` — a deep reactive proxy for mutation-style state:
const state = store({ todos: [] as string[], filter: 'all' });
state.todos.push('write README');     // tracked at key granularity
```

- **Automatic dependency tracking** — read a signal inside `derived`/`effect`, you're subscribed. No dependency lists.
- **No memoization ceremony** — `derived` is already memoized; there are no re-renders to skip.
- **Owner tree** — `render()` (and `createRoot`) create a scope; every `effect`, `resource`, and `onCleanup` under it is disposed together.

## Dependency injection, not prop drilling

Services are plain classes; `inject` walks up the injector chain. Providers are scoped per subtree, cleaned up automatically.

```tsx
import { derived, store, inject, For } from '@flint/core';

class TodoStore {
  state = store({ todos: [] as Todo[] });
  remaining = derived(() => this.state.todos.filter(t => !t.done).length);
  add(text: string) { this.state.todos.push({ id: nextId++, text, done: false }); }
}

const TodoList = () => {
  const store = inject(TodoStore);
  return <For each={store.state.todos}>{(t) => <li>{t.text}</li>}</For>;
};

render(() => <TodoList />, host, { providers: [TodoStore] });
```

## Custom Elements when you need them — `@flint/element`

Same JSX, same signals — but packaged as a real browser Custom Element with typed inputs/outputs. Use this for reusable widgets, embeds, or interop with non-Flint pages.

```tsx
import { signal } from '@flint/core';
import { Component, FlintElement, input, output, bootstrap } from '@flint/element';

@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start = input<number>(0);        // typed prop:  <my-counter start={5} />
  changed = output<number>();      // typed event: onChanged={...}
  #count = signal(0);

  onMount() { this.#count.value = this.start.value; }

  render() {
    return (
      <button onClick={() => { this.#count.value++; this.changed.emit(this.#count.peek()); }}>
        {this.#count}
      </button>
    );
  }
}

bootstrap(MyCounter);   // registers <my-counter> with the browser
```

## JSX prop routing

The same bindings work in JSX and tagged templates:

| Binding | Goes to | Example |
| --- | --- | --- |
| `onClick={fn}` | event listener (delegated for common events) | `onInput`, `onChange`, … |
| `disabled={sig}` | boolean attribute | `checked`, `hidden`, `required`, … |
| `value={sig}` | property (auto-routed for inputs) | `<input value={name} />` |
| `class={sig}` | reactive class string | |
| `style:--hue={sig}` | reactive CSS custom property | |
| `bind:value={sig}` | two-way binding | signal ↔ input |
| `ref={obj}` | ref object or callback | |
| `key={id}` | keyed reconciliation (consumed, not emitted) | list items |

The reconciler reorders with `Node.moveBefore` so Custom Elements aren't disconnected/reconnected on a move.

## Packages

**Core**

- **`@flint/core`** — signals (`signal`, `derived`, `effect`, `renderEffect`, `batch`, `untrack`, `createRoot`, `createSelector`), `store`, `resource`, `render`, lifecycle (`onMount`, `onCleanup`), hierarchical DI (`inject`, `provideRoot`, `Injector`, `InjectionToken`, `forwardRef`), control-flow (`Show`, `For`, `Index`, `Switch`/`Match`/`Otherwise`, `Dynamic`, `ErrorBoundary`), `ref`, `mergeProps`/`splitProps`, `children`, and `html\`\``/`css\`\``.
- **`@flint/element`** — opt-in Custom Element layer: `@Component`, `FlintElement`, `bootstrap`, `defineElement`, `input`/`input.required`, `output`.

**JSX & build**

- **`@flint/dom-runtime`** — compiled-JSX target: imperative DOM helpers (no template parsing).
- **`@flint/jsx-compiler`** — SWC-based JSX → DOM-runtime compiler.
- **`@flint/jsx-codegen`** — generates `.d.ts` for typed Custom-Element JSX and statically validates tags against `imports: [...]`.
- **`@flint/vite`** — Vite plugin: SWC decorator transform, codegen-on-watch, TypeScript overlay, full reload on `@Component` edits.
- **`@flint/template`** — `html\`\`` tagged-template runtime (Parts + reconciler) for the zero-build path.

**Stdlib**

- **`@flint/router`** — History-API routing: `createRouter`, `RouterOutlet`, `RouterLink`, guards, lazy routes.
- **`@flint/forms`** — `FormControl` / `FormGroup` / `FormArray` over signals, with Valibot validation.
- **`@flint/store`** — module-level stores over signals.
- **`@flint/animations`** — FLIP, tween, View Transitions helpers.
- **`@flint/portal`**, **`@flint/head`**, **`@flint/utils`**, **`@flint/testing`**.

## Setup

JSX needs a compile step. With Vite:

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { flint } from '@flint/vite';

export default defineConfig({
  plugins: [flint()],
});
```

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@flint/core"
  }
}
```

Prefer no build? Author with `html\`\`` tagged templates (`@flint/template`) — plain JavaScript, paste it into a `<script type="module">`. See the docs.

## Status

Stages 1–5 shipped: **Core** (signals, templates), **Extensions** (`ref`, `untrack`, DI), **Router**, **Custom-Element syntax** (`@Component`, `input`/`output`), and **hierarchical DI**. Recent work: the **owner-tree** migration (Solid-style scope management) and **block-level reactivity**.

Not shipped yet: **SSR / hydration** and a declarative `<Suspense>` (use `resource()` today). Both are on the roadmap.

## Docs & examples

- Docs site: `apps/docs` (intro, core/JSX, extensions, packages)
- Examples: `examples/jsx-todomvc` (function components + DI + animations), `examples/jsx-counter` (Custom Elements), `examples/shopjsx` (router + forms + offline)
- Design specs & roadmap: `docs/superpowers/specs/`

## Development

```bash
pnpm install
pnpm build        # build all packages
pnpm test         # unit tests
pnpm test:e2e     # cross-browser Playwright (Chromium + Firefox + WebKit)
pnpm typecheck
pnpm size         # size-limit for core / router / forms
```

Requires Node ≥ 20 and pnpm.
