---
title: JSX
description: Default Flint authoring syntax — type-safe props, compile-time checks, IDE autocomplete. Side-by-side comparisons with tagged templates for every pattern.
---

Flint supports two interchangeable template syntaxes — JSX is the recommended default for typed projects, tagged templates remain available for zero-build situations:

```ts
// JSX — default, full type-safety on every prop
render() { return <button onClick={this.inc}>{this.count}</button>; }

// Tagged template — alternative, no build required
render() { return html`<button @click=${this.inc}>${this.count}</button>`; }
```

Both go through the **same** reactive runtime: signals in expressions, parts that bind to DOM nodes, the same `imports: [...]` declarations, the same lifecycle. JSX is a stylistic choice, not a different framework.

This page covers every pattern with **side-by-side examples** in both syntaxes so you can match the mental model from whichever side you're coming from.

## When to choose JSX

| | Tagged template | JSX |
|---|---|---|
| Build step needed | No — works in plain `.ts` | Yes — TS compiler (no extra plugin) |
| Type-checking of element props | None (template literal is opaque to TS) | Full — caught at compile time |
| `input.required<T>()` enforcement | Runtime only | **Compile error** if prop missing |
| Mental load for new contributors | "It's a template literal, you can read it" | "It's JSX, like React/Solid" |
| Same syntax for HTML and components | Yes | Yes |
| IDE autocomplete on prop names | No | Yes (after codegen) |
| Tooling required for full DX | None | TS compiler + (optional) `@flint/vite`, `@flint/jsx-codegen` |

If your team comes from React / Solid / Preact and values type-safety on every prop, JSX gives the strongest signal-to-noise. If you value zero-tooling and small mental model, templates win.

The framework treats both as first-class — production examples (`examples/shop`) use templates; `examples/jsx-counter` uses JSX. You won't lose features either way.

## Setup

Three steps.

**1. `tsconfig.json`:**

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@flint/core"
  }
}
```

TypeScript rewrites `<div onClick={fn}>x</div>` into `jsx('div', { onClick: fn, children: 'x' })` and imports the runtime from `@flint/core/jsx-runtime`.

**2. Bundler** — esbuild / Vite read the tsconfig automatically. For raw esbuild:

```bash
esbuild src/main.tsx --bundle --jsx=automatic --jsx-import-source=@flint/core --outfile=dist/main.js
```

esbuild **does NOT** support TC39 Stage-3 decorators. If you use `@Component` decorators (you should) you need either:
- The **[`@flint/vite`](/en/packages/vite/) plugin** (recommended — handles SWC transform automatically)
- Or run SWC / Babel yourself before bundling.

**3. (Recommended) Codegen for typed Custom Elements:**

```bash
pnpm add -D @flint/jsx-codegen
pnpm flint-jsx-codegen --src ./src --out ./src/flint-jsx.d.ts --watch
```

Without codegen, `<my-card price={5} />` isn't typed against `MyCard`'s `input`/`output` fields. After running it, every `@Component({ selector: '...' })` is registered, and JSX uses on it for type inference (including `input.required<T>()` enforcement).

The Vite plugin runs codegen automatically — you don't need to call the CLI yourself if you use it.

## Minimal example — same component in both forms

### Tagged template

```ts
import { Component, FlintElement, html, signal, input, output } from '@flint/core';

@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start   = input<number>(0);
  changed = output<number>();
  #count  = signal(0);

  onMount() { this.#count.value = this.start.value; }

  #inc = () => {
    this.#count.value++;
    this.changed.emit(this.#count.peek());
  };

  render() {
    return html`
      <div class="row">
        <button @click=${this.#inc}>+</button>
        <span class="count">${this.#count}</span>
        ${() => this.#count.value > 10 ? html`<em>(high)</em>` : null}
      </div>
    `;
  }
}
```

### JSX

```tsx
import { Component, FlintElement, signal, input, output } from '@flint/core';

@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start   = input<number>(0);
  changed = output<number>();
  #count  = signal(0);

  onMount() { this.#count.value = this.start.value; }

  #inc = () => {
    this.#count.value++;
    this.changed.emit(this.#count.peek());
  };

  render() {
    return (
      <div class="row">
        <button onClick={this.#inc}>+</button>
        <span class="count">{this.#count}</span>
        {() => this.#count.value > 10 && <em>(high)</em>}
      </div>
    );
  }
}
```

Everything outside `render()` is identical. `@Component`, decorators, fields, lifecycle, services — all framework-level concepts work the same.

---

## Patterns side-by-side

### Static text and elements

```ts
// Template
html`<h1>Hello</h1>`
```

```tsx
// JSX
<h1>Hello</h1>
```

### Reactive text from a signal

The signal subscribes itself; updates re-write only the text node, no parent re-render.

```ts
// Template
html`<span>${this.count}</span>`
```

```tsx
// JSX
<span>{this.count}</span>
```

### Reactive text from a computed expression (thunk)

A function value subscribes to whatever signals it reads internally.

```ts
// Template
html`<span>${() => this.count.value * 2}</span>`
```

```tsx
// JSX
<span>{() => this.count.value * 2}</span>
```

### Conditional rendering

A thunk that returns `null` removes the subtree.

```ts
// Template
html`
  <div>
    ${() => this.open.value ? html`<dialog>Hello</dialog>` : null}
  </div>
`
```

```tsx
// JSX
<div>
  {() => this.open.value && <dialog>Hello</dialog>}
</div>
```

Both `false` and `null` render as nothing.

### Control-flow components: `<Show>`, `<For>`, `<Switch>`

For more idiomatic conditional and list rendering, Flint ships **control-flow JSX components**: `Show`, `For`, `Switch` / `Match` / `Otherwise`. They look like regular components but the JSX runtime recognises a branding symbol and dispatches them through a fast path — no Custom Element is created, no extra DOM box.

```tsx
import { Show, For, Switch, Match, Otherwise } from '@flint/core';

render() {
  return (
    <>
      <Show when={this.visible} fallback={() => <Empty />}>
        {() => <Modal />}
      </Show>

      <For each={this.items} empty={() => <p>No items.</p>}>
        {(item, i) => <Item key={item.id} index={i} text={item.text} />}
      </For>

      <Switch>
        <Match when={() => mode.value === 'a'}>{() => <A />}</Match>
        <Match when={() => mode.value === 'b'}>{() => <B />}</Match>
        <Otherwise>{() => <C />}</Otherwise>
      </Switch>
    </>
  );
}
```

**Key conventions:**

- **Children are always thunks** (`() => <Item />`) — that's how we delay evaluation and re-run reactively. The plain-thunk pattern (`{() => visible.value && <Modal />}`) works exactly the same way under the hood; the components are sugar over it.
- **`when` / `each`** accept Signal, plain value, or a thunk. Use a Signal for the most common reactive case; a thunk is convenient for derived predicates without declaring a separate `derived(...)`.
- **`<For each={items}>`** runs through the same keyed reconciler as a manual `.map()` — provide stable `key={item.id}` for identity preservation across reorders.
- **`<Switch>`** picks the first `<Match>` whose `when` is truthy. `<Otherwise>` is the optional final branch.

These components don't appear in the DOM tree — they're transparent. `<Show>` wrapping `<Modal />` renders just the modal at that position, not `<show><modal/></show>`.

Use them when reading from a Signal/store inside JSX expressions feels noisy:

```tsx
{/* before — thunk pattern */}
{() => store.todos.length === 0
  ? <Empty />
  : store.todos.map(t => <Item key={t.id} text={t.text} />)}

{/* after — control-flow components */}
<For each={() => store.todos} empty={() => <Empty />}>
  {(t) => <Item key={t.id} text={t.text} />}
</For>
```

Tagged templates have no equivalent — the `${cond && html\`\`}` idiom is already the standard there.

### Lists

Both syntaxes accept arrays and **both support `key` for keyed reconciliation** — preserved DOM identity on reorder, insertion, removal. This is what `flipList`, focus retention, and third-party widget state rely on.

```ts
// Template
html`
  <ul>
    ${this.items.value.map(it => html`
      <li key=${it.id}>${it.name}</li>
    `)}
  </ul>
`
```

```tsx
// JSX
<ul>
  {this.items.value.map(it => <li key={it.id}>{it.name}</li>)}
</ul>
```

In JSX, `key` is consumed by the runtime — it never reaches the DOM as a `key` attribute. Both code paths run through the same reconciler; mixed arrays of template and JSX items in the same list also reorder correctly.

**One caveat for JSX:** when a same-key item updates in place, the in-place patch keeps the **root element** identity but rebuilds its children. If you need stable identity for nested DOM (e.g. an inner `<canvas>` whose render state must survive parent updates), wrap that inner DOM as its own keyed item or use the template form for that subtree.

### Static attributes

```ts
// Template
html`<div class="card" id="x">…</div>`
```

```tsx
// JSX
<div class="card" id="x">…</div>
```

### Reactive attributes (signal as a value)

The attribute is re-written whenever the signal changes.

```ts
// Template
html`<div class=${this.cls}>…</div>`
```

```tsx
// JSX
<div class={this.cls}>…</div>
```

### Boolean attributes

Toggled via `el.toggleAttribute(name, true/false)` based on the value's truthiness.

```ts
// Template — explicit `?` prefix
html`<button ?disabled=${this.busy}>…</button>`
```

```tsx
// JSX — boolean value triggers boolean-attribute routing automatically
<button disabled={this.busy}>…</button>
```

JSX uses a static lookup table of standard HTML boolean attributes (`disabled`, `hidden`, `readonly`, `required`, `multiple`, `autofocus`, `loop`, `muted`, `open`, etc.). For non-standard boolean attributes use `attr:foo={value}` and pass `'' / null` to control presence.

### JS properties (not attributes)

Some properties don't have an attribute equivalent or aren't the source of truth (`value` on `<input>` after the user types, `checked`, `selected`, `indeterminate`, `innerHTML`). Templates need the `.prop=` prefix to write a property; JSX routes these automatically.

```ts
// Template — explicit `.` prefix
html`<input .value=${this.text} />`
```

```tsx
// JSX — property-only name → routed to property
<input value={this.text} />
```

### Forcing property or attribute when the heuristic doesn't fit

```tsx
// JSX-only escape hatches
<input attr:value={this.placeholder} />   {/* set HTML attribute, not the DOM property */}
<my-card prop:internalKey={this.id} />    {/* set JS property even though name lacks dash detection */}
```

In templates the prefix syntax (`.prop=`, `attr=`) is already explicit, no escape hatch needed.

### Two-way binding for form inputs: `bind:`

`bind:value={signal}` wires the signal in both directions: signal → element on change, element → signal on every `input` event. Equivalent to the manual `value={s}` + `onInput={...}` pattern, just terser.

```tsx
const name = signal('');
const agreed = signal(false);

<input bind:value={name} placeholder="Name" />
<input type="checkbox" bind:checked={agreed} />
<textarea bind:value={comment} />
```

Works for any element property whose value is observable via the `input` event — that covers `<input>`, `<textarea>`, `<select>`, `<input type="checkbox">`, `<input type="radio">`, and contenteditable.

**Constraints:**
- The value MUST be a writable `Signal<T>`. Passing a plain value or a `derived` throws — there's nowhere to write back to.
- Listens on `input` (synchronous on every keystroke / toggle). For lazier semantics, fall back to the manual `value` + `onChange` pattern.

### Reactive CSS variables and properties: `style:`

`style:--name={signal}` sets a CSS custom property; `style:color={signal}` sets a regular property. The value is `element.style.setProperty()`-style — strings, numbers, or anything `String(v)` returns sensibly. Set to `null` / `false` to remove the property.

```tsx
const hue = signal(180);
const opacity = signal(1);

<div
  class="card"
  style:--hue={hue}
  style:--opacity={() => opacity.value.toFixed(2)}
  style:color={() => `hsl(${hue.value}, 50%, 50%)`}
>
  …
</div>
```

```css
.card {
  background: hsl(var(--hue), 50%, 50%);
  opacity: var(--opacity);
}
```

The signal updates the CSS variable; the browser does the rest of the work (entire CSS cascade re-evaluates against the new variable). Big win over manually applying inline styles per property.

Accepts `Signal<T>`, a thunk, or a static value. Static values are applied once; signals / thunks wire an effect.

### Native DOM events

```ts
// Template
html`<button @click=${this.#onClick}>Save</button>`
```

```tsx
// JSX — on<Event> with first letter lowercased to the DOM event name
<button onClick={this.#onClick}>Save</button>
```

Naming rule: strip `on`, lowercase the first letter. `onMouseDown` → `'mouseDown'`. Native HTML multi-word events (`'mousedown'`, `'contextmenu'`) are already lowercase — write `onmousedown` directly if you need them.

### Custom events from `output()`

Field name = event name **verbatim**, no kebab conversion. In JSX, `output()` field `itemAdded` becomes prop `onItemAdded` (capitalized after the `on`).

```ts
// Defining: same in both
class ProductCard extends FlintElement {
  itemAdded = output<{ id: string }>();
  /* … */
}

// Listening — template
html`<product-card @itemAdded=${(e) => console.log(e.detail.id)}></product-card>`
```

```tsx
// Listening — JSX
<product-card onItemAdded={(e) => console.log(e.detail.id)} />
```

The handler receives a `CustomEvent<T>` matching the `output<T>()` payload type. The codegen wires this typing automatically.

### Refs — callback form

```ts
// Template
html`<canvas ${ref((el) => { this.#ctx = el.getContext('2d'); })}></canvas>`
// or
html`<canvas ref=${(el) => { this.#ctx = el.getContext('2d'); }}></canvas>`
```

```tsx
// JSX
<canvas ref={(el) => { this.#ctx = el.getContext('2d'); }} />
```

### Refs — RefObject form

```ts
const myRef = ref<HTMLDivElement>();

// Template
html`<div ${myRef}></div>`
// or
html`<div ref=${myRef}></div>`

// later: myRef.current
```

```tsx
const myRef = ref<HTMLDivElement>();

// JSX
<div ref={myRef} />

// later: myRef.current
```

### Children via `<slot>`

Both forms use the standard Web Components `<slot>` element. Light-DOM children passed to a component get projected into the matching `<slot>` automatically. For `shadow: 'none'` Flint polyfills the projection.

Component definition — template:

```ts
@Component({ selector: 'my-card', shadow: 'none' })
class MyCard extends FlintElement {
  render() {
    return html`
      <article class="card">
        <header><slot name="header"></slot></header>
        <div><slot>Default content</slot></div>
      </article>
    `;
  }
}
```

Component definition — JSX:

```tsx
@Component({ selector: 'my-card', shadow: 'none' })
class MyCard extends FlintElement {
  render() {
    return (
      <article class="card">
        <header><slot name="header"></slot></header>
        <div><slot>Default content</slot></div>
      </article>
    );
  }
}
```

Usage — template:

```ts
html`
  <my-card>
    <h2 slot="header">Title</h2>
    <p>Body content</p>
  </my-card>
`
```

Usage — JSX:

```tsx
<my-card>
  <h2 slot="header">Title</h2>
  <p>Body content</p>
</my-card>
```

### `input` and `input.required`

Same runtime semantics in both syntaxes — the difference is **compile-time enforcement** of required props.

```ts
@Component({ selector: 'my-button', shadow: 'none' })
class MyButton extends FlintElement {
  label   = input.required<string>();                // required — no default
  variant = input<'primary' | 'secondary'>('primary'); // optional with default
  pressed = output<void>();

  render() { /* … */ }
}
```

Template usage — no compile-time check. Forgetting `label` only throws at runtime:

```ts
html`<my-button @pressed=${fn}></my-button>`  // ❌ runtime: "input 'label' is required"
html`<my-button label="Save" @pressed=${fn}></my-button>`  // ✅
```

JSX usage — TypeScript catches it at compile time:

```tsx
<my-button onPressed={fn} />              // ❌ TS error: Property 'label' is missing
<my-button label="Save" onPressed={fn} /> // ✅
```

This is one of the biggest reasons to use JSX in a typed codebase.

### Fragments

```ts
// Template — array of TemplateResults
render() {
  return html`${[
    html`<a></a>`,
    html`<b></b>`,
  ]}`;
}
```

```tsx
// JSX — <>…</> fragment short-hand
render() {
  return (
    <>
      <a />
      <b />
    </>
  );
}
```

Fragments render their children directly into the parent, no wrapping element.

### Spread props and pass-through

JSX supports the React-style `{...obj}` spread. The compiler emits `jsx('tag', { ...obj, ... })` and our runtime iterates the merged props through the same smart-routing table — events, attributes, properties, refs all work identically whether they came from a literal prop or a spread.

```tsx
const props = { class: 'primary', disabled: true, onClick: handler };

<button {...props}>Save</button>
```

Works the same on Custom Elements:

```tsx
const cardProps = { price: 99, onItemAdded: handler };
<my-card {...cardProps} />
```

#### Order matters

Later wins. Spread first, then override:

```tsx
<button {...defaults} class="override">…</button>
{/* class === 'override' even if defaults.class was set */}
```

#### Typing the spread object

Import attribute types from `@flint/core/jsx-runtime`:

```tsx
import type {
  HTMLAttributes,           // common base for any element
  HTMLButtonAttributes,     // <button>
  HTMLInputAttributes,      // <input>
  HTMLAnchorAttributes,     // <a>
  FlintProps,               // Flint Custom Elements
  Bindable,                 // T | Signal<T>
} from '@flint/core/jsx-runtime';

// Compose your own
type MyButtonProps = HTMLButtonAttributes & {
  variant?: 'primary' | 'secondary';
  loading?: Bindable<boolean>;
};

const props: MyButtonProps = {
  disabled: false,
  variant: 'primary',
  loading: someSignal,
};
<button {...props}>Save</button>

// FlintProps<C> derives all props (input/output/HTMLAttributes) for a class
import type { MyCard } from './my-card.js';
type CardProps = FlintProps<MyCard>;

const cardProps: CardProps = { price: 99, onItemAdded: handler };
<my-card {...cardProps} />
```

#### Wrapper component with pass-through props

In Flint, components are classes — no function components. The idiomatic "wrapper" pattern uses an `input` field to receive a props bag and spreads it inside `render()`:

```tsx
import { Component, FlintElement, input } from '@flint/core';
import type { HTMLButtonAttributes } from '@flint/core/jsx-runtime';

@Component({ selector: 'app-button', shadow: 'none' })
export class AppButton extends FlintElement {
  variant = input<'primary' | 'secondary'>('primary');
  // Accept any native button prop the caller wants to pass through
  extra = input<HTMLButtonAttributes>({});

  render() {
    return (
      <button
        {...this.extra.value}
        class={() => `btn btn--${this.variant.value}`}
      >
        <slot></slot>
      </button>
    );
  }
}

// Usage:
<app-button variant="primary" extra={{ disabled: busy, autofocus: true, onClick: save }}>
  Save
</app-button>
```

#### `Omit` to keep one prop controlled

If the wrapper owns a specific prop (e.g. `class`), `Omit` it from the pass-through type so callers can't override:

```tsx
@Component({ selector: 'app-button', shadow: 'none' })
class AppButton extends FlintElement {
  variant = input.required<'primary' | 'secondary'>();
  extra = input<Omit<HTMLButtonAttributes, 'class'>>({});

  render() {
    return (
      <button {...this.extra.value} class={`btn btn--${this.variant.value}`}>
        <slot></slot>
      </button>
    );
  }
}
```

#### No native spread in tagged templates

Tagged templates don't have a spread syntax. Two options:

1. Spell each binding explicitly:
   ```ts
   html`<button
     class=${props.class}
     ?disabled=${props.disabled}
     @click=${props.onClick}
   >x</button>`
   ```
2. Build a JSX-spread wrapper (like `<app-button>` above) and use it from your template — the `.extra=${...}` property binding passes the whole bag, and the wrapper spreads it inside its JSX `render()`.

If you mostly author in templates but need spread for one component, the wrapper approach is usually less churn than rewriting every binding.

---

## Mixing JSX and tagged templates

Both forms are interchangeable in the same project, **same file**, even **same render method**:

```tsx
import { html } from '@flint/core';

@Component({ selector: 'mixed-example', shadow: 'none' })
class Mixed extends FlintElement {
  render() {
    return (
      <section>
        {/* JSX expression slot embedding a tagged template */}
        {html`<header>${this.title}</header>`}
        <my-card />
      </section>
    );
  }
}
```

And the other direction — a JSX node inside a template slot:

```ts
import { jsx } from '@flint/core/jsx-runtime';

html`<div>${jsx('strong', { children: 'JSX inside template' })}</div>`
```

Both call the same mount path; the same disposal lifecycle applies to all reactive parts.

This is useful when migrating a project gradually, or when one syntax fits a specific case better — e.g. a keyed list in template form embedded inside a mostly-JSX render method.

---

## Event naming rule (detailed)

JSX strips the `on` prefix and lowercases the first letter to derive the DOM event name. The rest is left intact.

| JSX prop | DOM event | Native? |
|---|---|---|
| `onClick` | `'click'` | ✓ |
| `onChange` | `'change'` | ✓ |
| `onInput` | `'input'` | ✓ |
| `onSubmit` | `'submit'` | ✓ |
| `onKeyDown` | `'keyDown'` | ✗ (native is `'keydown'`) |
| `onMouseDown` | `'mouseDown'` | ✗ (native is `'mousedown'`) |
| `onItemAdded` | `'itemAdded'` | ✓ (matches `output()` field name) |
| `onmousedown` | `'mousedown'` | ✓ — write lowercase for multi-word natives |
| `oncontextmenu` | `'contextmenu'` | ✓ — same reason |

The framework doesn't carry a built-in list of "which DOM events are lowercased natively" — the single rule (lowercase first letter) is easier to remember than a special-case table. For native multi-word events, write the prop in HTML attribute style (`onmousedown`, `oncontextmenu`).

For custom events from `output()`, the field name already matches the event name verbatim (Flint dropped kebab conversion in v0.x). So `output()` field `itemAdded` exactly equals JSX prop `onItemAdded`.

---

## Smart prop routing — full reference

JSX doesn't have prefix syntax like `.prop=` / `?bool=` / `@event=` in templates. Flint routes each prop based on this table, in order:

| Rule | Match | Effect |
|---|---|---|
| 1 | name is `ref` | Bind callback or RefObject |
| 2 | name is `key` or `children` | Ignored at prop level |
| 3 | name starts with `on` + chars | Event listener via `addEventListener` |
| 4 | name starts with `attr:` | Force HTML attribute (`setAttribute`) |
| 5 | name starts with `prop:` | Force JS property |
| 6 | name starts with `bind:` | Two-way binding (Signal required) — write to property + listen on `input` event |
| 7 | name starts with `style:` | Reactive CSS variable / property via `element.style.setProperty` |
| 8 | tag name contains `-` (Custom Element) | Default to **property** |
| 9 | name in HTML boolean-attrs set | `toggleAttribute` |
| 10 | name in HTML property-only set | JS property |
| 11 | anything else on an HTML element | HTML attribute |

**HTML boolean attributes set:** `disabled, hidden, readonly, required, checked, selected, multiple, autofocus, autoplay, controls, defer, loop, muted, open, reversed, async, novalidate, formnovalidate, itemscope, nomodule, allowfullscreen, default`

**HTML property-only set:** `value, checked, selected, defaultValue, defaultChecked, indeterminate, innerHTML, textContent, innerText, srcObject, volume, muted, currentTime, playbackRate`

(Some names overlap — property-only wins, because the live state lives on the property after user interaction.)

For Web Components / Flint components (any tag with a dash), every prop is treated as a **property** by default unless it starts with `attr:` / `on` / `ref`. This is because component inputs typically accept rich values (signals, objects, callbacks) that don't survive HTML-attribute serialization.

---

## TypeScript integration

### `IntrinsicElements` and `CustomElements`

The JSX namespace exposes two extension points:

```ts
namespace JSX {
  type IntrinsicElements =
    & HTMLElementAttributeMap                            // standard HTML
    & SVGElementAttributeMap                             // SVG (svg/g/path/...)
    & { [K in keyof CustomElements]: FlintProps<CustomElements[K]> };

  interface CustomElements {
    // User-extendable via declaration merging
  }
}
```

The codegen writes this `CustomElements` interface from your `@Component({ selector })` decorators:

```ts
// flint-jsx.d.ts (auto-generated)
import type { MyCard } from './ui/my-card.js';

declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'my-card': MyCard;
  }
}
```

After that, `<my-card>` is a known JSX tag with `FlintProps<MyCard>` typing.

### `FlintProps<C>` mapped type

Builds the prop type from a component class:

- **`input.required<T>()` fields** → **non-optional** props of type `Bindable<T> = T | Signal<T>`
- `input<T>(default)` fields → optional props of type `Bindable<T>`
- Plain `Signal<T>` fields → optional bindable props
- `output<T>()` fields → optional `on<FieldName>` handlers receiving `CustomEvent<T>`
- All standard HTML attributes (`class`, `id`, `style`, `aria-*`, `data-*`, DOM `on*` events, `ref`)

### HTML attribute types

Every HTML tag in `IntrinsicElements` is typed against `HTMLAttributes<E>` (common to every element) **plus** an element-specific interface when there are unique attributes worth narrowing. All props are `Bindable<T> = T | Signal<T>` — signals are accepted everywhere.

The base interface every HTML element extends:

```ts
import type { HTMLAttributes, AriaAttributes, DOMEventHandlers, Bindable, RefHandler } from '@flint/core/jsx-runtime';

interface HTMLAttributes<E extends Element = Element>
  extends AriaAttributes, DOMEventHandlers<E>
{
  id?:        Bindable<string>;
  class?:     Bindable<string>;
  className?: Bindable<string>;
  style?:     Bindable<string>;
  title?:     Bindable<string>;
  lang?:      Bindable<string>;
  dir?:       Bindable<'ltr' | 'rtl' | 'auto'>;
  tabIndex?:  Bindable<number>;
  hidden?:    Bindable<boolean>;
  draggable?: Bindable<boolean | 'true' | 'false'>;
  // ...spellcheck, translate, contentEditable, inert

  ref?:      RefHandler<E>;
  key?:      string | number;
  children?: unknown;

  // Escape hatches
  [dataAttr:     `data-${string}`]: Bindable<string | number | boolean> | undefined;
  [attrOverride: `attr:${string}`]: unknown;
  [propOverride: `prop:${string}`]: unknown;
}
```

`HTMLAttributes` already includes:
- **All ARIA attributes** via `AriaAttributes` — `role`, `aria-label`, `aria-hidden`, `aria-expanded`, etc.
- **All DOM events** via `DOMEventHandlers<E>` — `onClick`, `onInput`, `onKeyDown`, `onSubmit`, pointer/drag/touch/clipboard/composition events.
- **`data-*` / `attr:*` / `prop:*`** index signatures — typed escape hatches.

#### Element-specific interfaces

22 element interfaces add typed attributes for tags that benefit from them. Importable from `@flint/core/jsx-runtime`:

| Tag | Type |
|-----|------|
| `<a>` | `HTMLAnchorAttributes` |
| `<input>` | `HTMLInputAttributes` |
| `<textarea>` | `HTMLTextAreaAttributes` |
| `<select>` | `HTMLSelectAttributes` |
| `<option>` | `HTMLOptionAttributes` |
| `<button>` | `HTMLButtonAttributes` |
| `<form>` | `HTMLFormAttributes` |
| `<label>` | `HTMLLabelAttributes` |
| `<img>` | `HTMLImgAttributes` |
| `<iframe>` | `HTMLIframeAttributes` |
| `<video>` | `HTMLVideoAttributes` |
| `<audio>` | `HTMLAudioAttributes` |
| `<link>` | `HTMLLinkAttributes` |
| `<meta>` | `HTMLMetaAttributes` |
| `<script>` | `HTMLScriptAttributes` |
| `<dialog>` | `HTMLDialogAttributes` |
| `<details>` | `HTMLDetailsAttributes` |
| `<progress>` | `HTMLProgressAttributes` |
| `<meter>` | `HTMLMeterAttributes` |
| `<table>` | `HTMLTableAttributes` |
| `<ol>` | `HTMLOlAttributes` |
| `<li>` | `HTMLLiAttributes` |

Every one of these extends `HTMLAttributes<HTMLElementType>` — you get the base set plus narrowed attrs (e.g. `<input type="checkbox">` only accepts the known input types, `<button type=…>` only accepts `'button' | 'submit' | 'reset'`).

Sample from `HTMLInputAttributes`:

```ts
interface HTMLInputAttributes extends HTMLAttributes<HTMLInputElement> {
  type?: Bindable<
    | 'text' | 'password' | 'email' | 'url' | 'tel' | 'search' | 'number'
    | 'checkbox' | 'radio' | 'date' | 'datetime-local' | 'month' | 'time' | 'week'
    | 'file' | 'hidden' | 'image' | 'range' | 'color' | 'submit' | 'reset' | 'button'
  >;
  value?:    Bindable<string | number>;
  checked?:  Bindable<boolean>;
  required?: Bindable<boolean>;
  pattern?:  Bindable<string>;
  // ...placeholder, name, disabled, readonly, min, max, step, maxLength, etc.
}
```

#### Tags using the base `HTMLAttributes` only

Tags without unique attributes — `<div>`, `<span>`, `<section>`, `<h1>`–`<h6>`, `<p>`, `<header>`, `<footer>`, `<nav>`, `<aside>`, `<main>`, `<article>`, `<ul>`, `<dl>`, `<figure>`, `<code>`, etc. — are typed as `HTMLAttributes<HTMLElement>` directly. Common props (`class`, `id`, `style`, `aria-*`, `data-*`, events, `ref`) work without any extra import.

#### Picking the right type when building a wrapper

Always use the element-specific interface when one exists — you get narrower autocomplete and stricter checks:

```tsx
// Bad — accepts any HTML element's props
function badWrapper(extra: HTMLAttributes) { /* ... */ }

// Good — only accepts <button> props
function goodWrapper(extra: HTMLButtonAttributes) { /* ... */ }
```

If you need to wrap multiple elements with a shared core, intersect:

```tsx
import type { HTMLInputAttributes } from '@flint/core/jsx-runtime';
type FieldProps = HTMLInputAttributes & { label: string };
```

### SVG support

SVG is supported out of the box — the runtime opens the SVG namespace whenever it sees `<svg>` (or `<math>` for MathML), so children mount via `createElementNS` automatically. `<foreignObject>` reverts to the HTML namespace for its descendants.

```tsx
<svg width={200} height={200} viewBox="0 0 200 200">
  <circle cx={100} cy={100} r={50} fill="tomato" />
  <path d="M10 10 L190 190" stroke="black" stroke-width={2} />
</svg>
```

Attribute names follow the SVG spec — **kebab-case** (`stroke-width`, `fill-opacity`, `stop-color`, `stroke-linecap`). camelCase names that the SVG spec uses (`viewBox`, `preserveAspectRatio`, `gradientUnits`) stay camelCase.

All SVG element interfaces are exported from `@flint/core/jsx-runtime`:

| Group | Tags | Type |
|-------|------|------|
| **Containers** | `<svg>` | `SVGSVGAttributes` |
| | `<g>` `<defs>` `<symbol>` | `SVGGAttributes` / `SVGDefsAttributes` / `SVGSymbolAttributes` |
| | `<use>` `<switch>` `<foreignObject>` `<view>` | `SVGUseAttributes` / `SVGSwitchAttributes` / `SVGForeignObjectAttributes` / `SVGViewAttributes` |
| **Shapes** | `<circle>` | `SVGCircleAttributes` |
| | `<ellipse>` | `SVGEllipseAttributes` |
| | `<rect>` | `SVGRectAttributes` |
| | `<line>` `<polyline>` `<polygon>` | `SVGLineAttributes` / `SVGPolylineAttributes` / `SVGPolygonAttributes` |
| | `<path>` | `SVGPathAttributes` |
| **Text** | `<text>` `<tspan>` `<textPath>` | `SVGTextAttributes` / `SVGTSpanAttributes` / `SVGTextPathAttributes` |
| **Paint servers** | `<linearGradient>` `<radialGradient>` `<stop>` `<pattern>` | `SVGLinearGradientAttributes` / `SVGRadialGradientAttributes` / `SVGStopAttributes` / `SVGPatternAttributes` |
| **Clip / mask / marker** | `<clipPath>` `<mask>` `<marker>` | `SVGClipPathAttributes` / `SVGMaskAttributes` / `SVGMarkerAttributes` |
| **Image** | `<image>` | `SVGImageAttributes` |
| **Filter** | `<filter>` | `SVGFilterAttributes` |
| **Filter primitives** | `<feGaussianBlur>` `<feOffset>` `<feFlood>` `<feBlend>` `<feColorMatrix>` `<feComposite>` `<feMorphology>` `<feMerge>` `<feMergeNode>` `<feDropShadow>` `<feTurbulence>` `<feDisplacementMap>` `<feConvolveMatrix>` `<feComponentTransfer>` `<feFuncR/G/B/A>` `<feDiffuseLighting>` `<feSpecularLighting>` `<feDistantLight>` `<fePointLight>` `<feSpotLight>` `<feImage>` `<feTile>` | `SVGFE*Attributes` |
| **SMIL animation** | `<animate>` `<animateTransform>` `<animateMotion>` `<set>` `<mpath>` | `SVGAnimate*Attributes` / `SVGSetAttributes` / `SVGMPathAttributes` |

Every SVG element interface extends `SVGAttributes<E>`, which combines:
- **`SVGCoreAttributes`** — `id`, `class`, `style`, `lang`, `tabIndex`, `xml:lang`, `xml:space`, ARIA attributes, all DOM events, `ref`, `key`, escape hatches.
- **`SVGPresentationAttributes`** — kebab-case painting attrs (`fill`, `stroke`, `stroke-width`, `opacity`, `fill-rule`, `stroke-linecap`, etc.), text attrs (`font-family`, `text-anchor`, `dominant-baseline`), marker/clip/filter references.
- **`transform`** and **`transform-origin`** — apply to nearly every element.

Reactive signals work the same as on HTML attrs:

```tsx
const radius = signal(20);

<svg width={200} height={200}>
  <circle cx={100} cy={100} r={radius} fill="blue" />
</svg>
```

Keyed reconciliation also threads the SVG namespace through, so this is safe:

```tsx
<svg viewBox="0 0 100 100">
  {() => points.value.map(p =>
    <circle key={p.id} cx={p.x} cy={p.y} r={3} fill="red" />
  )}
</svg>
```

### Manual registration (without codegen)

If you don't run the codegen, register your components manually:

```ts
import type { MyCard } from './my-card.js';

declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'my-card': MyCard;
    'untyped-tag': unknown;   // bypass typing for ad-hoc tags
  }
}
```

### Limitations of the current type system

- **Excess-property checks are weakened** by `data-*` / `attr:*` / `prop:*` index signatures on `HTMLAttributes`. Mistyped prop names on intrinsic HTML elements (`<div clss="x" />`) may slip past at compile time. A later release will tighten this.
- **`jsx()` direct calls** without going through JSX syntax bypass `IntrinsicElements` type-checking by overload resolution. Type-checking only works when TypeScript compiles `<my-card />` → `jsx('my-card', {...})`. Direct calls with computed tag strings fall back to a generic signature.

---

## Static tag validation (build-time)

When the Vite plugin runs codegen, it also performs a **static check**: every Custom Element tag (a name containing a dash) referenced in JSX must come from a class listed in the same component's `imports: [...]`.

```tsx
// button.tsx
@Component({ selector: 'my-button' })
export class MyButton {}

// app.tsx
@Component({ selector: 'my-app', imports: [] })   // ← MyButton missing
export class MyApp {
  render() {
    return <my-button label="x" />;
  }
}
```

In the dev server log:

```
flint:codegen — 1 JSX tag(s) used without imports declaration:
  <my-button> in <my-app> (app.tsx) — add MyButton to imports: [...]
```

Fix by adding the class:

```tsx
import { MyButton } from './button.js';

@Component({ selector: 'my-app', imports: [MyButton] })
export class MyApp { /* ... */ }
```

### How it works

The TypeScript AST walker in `@flint/jsx-codegen` collects two things per `@Component` class:

- **`imports: [Class1, Class2]`** — identifiers from the decorator config.
- **JSX tag usage** — every `<dashed-tag />` literal inside the class body (across all methods, arrow functions, conditional expressions, nested JSX).

Plain HTML / SVG tags (`<div>`, `<span>`, `<circle>`) are ignored — they're not subject to import validation. The validator then resolves each imported class identifier to its declared `@Component({ selector })` and compares.

### What's reported, what's silent

| Situation | Behaviour |
|-----------|-----------|
| Tag listed in `imports`, matches a declared selector | ✓ silent |
| Tag's class declared elsewhere in the project but not imported here | **warning** with class name to add |
| Tag not declared by any `@Component` in the project | **silent by default** — typically a cross-package element like `<router-link>` from `@flint/router`. Strict mode (via `validateJsxTags` directly) surfaces these too |

### Limitations

- **Static tag names only.** Dynamic JSX like `const Tag = condition ? A : B; <Tag />` isn't tracked — there's no resolvable identifier to look up.
- **`imports` array must be a literal.** Spread (`imports: [...sharedList]`) and computed expressions can't be resolved statically.
- **ESM aliases.** If you import `MyButton` under an alias (`import { MyButton as Btn }`) and pass `Btn` to `imports: [Btn]`, the validator looks for a class **named `Btn`** elsewhere in the project and won't find it. Use the original name in `imports`.
- **Tagged templates** are validated **at runtime** via the existing template walker (already covered before this feature). Static JSX validation is build-time only and complements — it doesn't replace — the runtime check for `html\`\``.

### Programmatic access

```ts
import { scanDirectory, validateJsxTags, formatIssue } from '@flint/jsx-codegen';

const decls = scanDirectory('./src');
const issues = validateJsxTags(decls);

for (const issue of issues) {
  console.warn(formatIssue(issue));
}
```

Useful for CI gates that should fail on unregistered tags, or custom IDE diagnostics.

---

## Limitations (current MVP)

- **No HMR for `@Component` modules.** The Vite plugin does a full-page reload on changes to files containing `@Component` decorators (Custom Elements registry is a singleton — see [`@flint/vite` HMR section](/en/packages/vite/#why-full-reload)). Non-component code (services, signals, utils) gets standard Vite HMR.
- **In-place patch for keyed JSX rebuilds inner children** while keeping the root element. If you need DOM identity for nested elements (a `<canvas>` inside a keyed `<li>`), wrap them as their own keyed item.

---

## Example app

`examples/jsx-counter/` in the framework repo is a working starting point:

```
examples/jsx-counter/
├── package.json       # vite + @flint/vite + @flint/core
├── vite.config.ts     # one flint() plugin call
├── tsconfig.json      # jsxImportSource: "@flint/core"
├── index.html         # <script type="module" src="/src/main.tsx">
└── src/
    ├── button.tsx     # reusable <my-button label="..." onPressed={...}>
    ├── counter.tsx    # <my-counter start={N} onChanged={...}>
    ├── app.tsx        # composes both
    ├── main.tsx       # bootstrap(JsxCounterApp)
    └── flint-jsx.d.ts # generated by codegen — do not edit
```

`pnpm dev` opens http://localhost:5180 with full HMR, TypeScript errors in the browser overlay, automatic codegen. Edit any `.tsx` file — see the response in <500ms.
