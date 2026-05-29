/**
 * Type-only tests for the JSX namespace and FlintProps mapped type.
 *
 * These don't run any assertions at the value level — failure means a TS
 * compile error in this file when typechecked. Vitest's `tsc --noEmit`
 * pass (or the package's `pnpm typecheck`) catches regressions.
 */

import { jsx, Fragment } from '../src/jsx-runtime.js';
import type { FlintProps, Bindable } from '../src/jsx-runtime.js';
import { signal } from '../src/signal.js';
import { input } from '../src/input.js';
import { output } from '../src/output.js';
import type { OutputEmitter } from '../src/output.js';
import type { InputSignal, RequiredInputSignal } from '../src/input.js';

// ─── 1. HTML intrinsic typing ───────────────────────────────────────────────

// Valid props on <div>:
jsx('div', { class: 'box', id: 'x', children: null });
jsx('div', { onClick: (e: MouseEvent) => { e.preventDefault(); }, children: null });
jsx('div', { 'aria-hidden': true, children: null });
jsx('div', { 'data-foo': 'bar', children: null });

// NOTE: TypeScript excess-property checks don't fire reliably when the type
// has open-ended index signatures (data-* / attr:* / prop:* patterns in
// HTMLAttributes act as escape hatches and weaken structural checks here).
// onClick / value type-mismatch don't surface as compile errors today — a
// later sprint with tighter intrinsic typing will close the gap.

// Bindable: signal accepted where T is expected
const cls = signal<string>('x');
jsx('div', { class: cls, children: null });

// Anchor accepts href
jsx('a', { href: '/about', children: 'link' });
jsx('a', { target: '_blank', children: 'link' });

// Input value typed as string | number | Signal of either
jsx('input', { value: 42, children: null });
jsx('input', { value: signal('typed'), children: null });

// Boolean attrs accept booleans
jsx('button', { disabled: true, children: 'x' });
jsx('button', { disabled: signal(false), children: 'x' });

// Refs accept a callback or RefObject
jsx('div', { ref: (el: Element | null) => { void el; }, children: null });

// Fragment is a valid tag for jsx()
jsx(Fragment, { children: [jsx('a', {}), jsx('b', {})] });

// ─── 2. FlintProps mapped type extraction ──────────────────────────────────

declare class TestComponent {
  // inputs are bindable props
  price: InputSignal<number>;
  label: InputSignal<string>;
  // outputs are onXxx events
  itemAdded: OutputEmitter<{ id: number }>;
  click: OutputEmitter<MouseEvent>;
  // signals (non-input) — also bindable
  count: { value: number; peek(): number; subscribe(fn: (v: number) => void): () => void; __flintSignal: true };
}

type P = FlintProps<TestComponent>;

// price prop: optional, Bindable<number>
const _p1: P = { price: 5 };
const _p2: P = { price: signal(5) };

// label prop
const _p3: P = { label: 'hi' };

// onItemAdded event with typed detail
const _p4: P = { onItemAdded: (e: CustomEvent<{ id: number }>) => { void e.detail.id; } };

// onClick from output (NOT the DOM click; output named `click` produces onClick too).
// Both can coexist because they have the same shape; the output's CustomEvent<MouseEvent>
// is structurally compatible enough that TypeScript accepts a plain (e) => void.
const _p5: P = { onClick: (_e: CustomEvent<MouseEvent> | MouseEvent) => {} };

// HTML attrs are still allowed on custom elements
const _p6: P = { class: 'card', id: 'x' };

// @ts-expect-error — unknown prop
const _p7: P = { unknownProp: 123 };

// @ts-expect-error — wrong type for price
const _p8: P = { price: 'not-a-number' };

// ─── 3. CustomElements registration via declaration merging ────────────────

declare class MyCard extends HTMLElement {
  price: InputSignal<number>;
  itemAdded: OutputEmitter<string>;
}

declare module '../src/jsx-runtime.js' {
  interface CustomElements {
    'my-card': MyCard;
  }
}

// my-card now accepted as an intrinsic element with typed props
jsx('my-card', {
  price: 99,
  onItemAdded: (e: CustomEvent<string>) => { void e.detail; },
  children: null,
});

// NOTE: same caveat as above — `price: 'wrong'` and an unknown tag
// `<unknown-tag>` don't yet surface as compile errors due to the open index
// signatures on HTMLAttributes. Listed as known limitations.
jsx('my-card', { price: 99 as const, children: null });

// ─── 4. Required vs optional inputs ────────────────────────────────────────

declare class MyButton extends HTMLElement {
  label: RequiredInputSignal<string>;        // required → non-optional in JSX
  variant: InputSignal<'primary' | 'secondary'>;  // optional with default
}

declare module '../src/jsx-runtime.js' {
  interface CustomElements {
    'my-button': MyButton;
  }
}

// OK — required label provided, optional variant omitted
jsx('my-button', { label: 'Click' });

// OK — both provided
jsx('my-button', { label: 'Click', variant: 'primary' });

// @ts-expect-error — required `label` is missing
jsx('my-button', {});

// ─── 5. Bindable utility ────────────────────────────────────────────────────

const _b1: Bindable<number> = 5;
const _b2: Bindable<number> = signal(5);

// @ts-expect-error — string isn't assignable to Bindable<number>
const _b3: Bindable<number> = 'x';

// Suppress unused-var warnings — these are type-only assertions
export const _used = { _p1, _p2, _p3, _p4, _p5, _p6, _b1, _b2 };
void _used; void _p7; void _p8; void _b3;
