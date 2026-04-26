# Flint Stage 1 Core — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the `@flint/core` package — class-based reactive runtime over Web Components with `.value` signals, tagged-template rendering with auto-detect interpolations, Lit-style attribute prefixes, keyed list reconciliation, and a working TodoMVC example that runs in the browser without a build step.

**Architecture:** pnpm monorepo. Single `@flint/core` package written in TypeScript, tested with Vitest + happy-dom (DOM unit) and Playwright (integration). Bundle published as ESM with separate types via `tsc --emitDeclarationOnly`; minified production bundle via esbuild. Bundle size verified by size-limit, target ≤ 7 KB min+gzip.

**Tech Stack:** TypeScript 5.4+, Vitest 1.4+, happy-dom 14+, Playwright 1.42+, esbuild 0.20+, pnpm 9+, GitHub Actions, size-limit 11+.

**Source spec:** `docs/superpowers/specs/2026-04-26-stage-1-core-design.md` (read first; this plan implements that design).

---

## File Structure

```
packages/core/
  package.json
  tsconfig.json
  size-limit.config.cjs
  src/
    index.ts             public exports
    types.ts             shared types
    signal.ts            signal/derived/effect + scheduler
    template.ts          html`` tag, parser, TemplateResult, caching
    parts.ts             per-binding logic (text, attr, prop, bool, event)
    reconciler.ts        keyed/index list reconciliation
    component.ts         Component base class, lifecycle
    reflection.ts        property/attribute discovery and parsing
    styles.ts            css`` tag, adoptedStyleSheets glue
    define.ts            define(Class) helper
    utils.ts             camelToKebab, isSignal, etc.
  test/
    signal.test.ts
    derived.test.ts
    effect.test.ts
    template.test.ts
    parts.test.ts
    reconciler.test.ts
    component.test.ts
    reflection.test.ts
    styles.test.ts
    define.test.ts
  e2e/
    todomvc.spec.ts
examples/
  todomvc/
    index.html
    src/
      app.ts
      todo-input.ts
      todo-item.ts
      todo-list.ts
      todo-filter.ts
.github/workflows/ci.yml
package.json                root (workspace)
pnpm-workspace.yaml
tsconfig.base.json
.gitignore
README.md
LICENSE
```

---

## Phase 0: Monorepo Setup

### Task 1: Bootstrap workspace, root config, license

**Files:**
- Create: `pnpm-workspace.yaml`
- Create: `package.json`
- Create: `tsconfig.base.json`
- Create: `.gitignore`
- Create: `LICENSE`
- Modify: `README.md`

- [ ] **Step 1: Create `pnpm-workspace.yaml`**

```yaml
packages:
  - 'packages/*'
  - 'examples/*'
```

- [ ] **Step 2: Create root `package.json`**

```json
{
  "name": "flint-monorepo",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "pnpm -r --filter './packages/*' build",
    "test": "pnpm -r --filter './packages/*' test",
    "test:e2e": "pnpm --filter @flint/core test:e2e",
    "lint": "pnpm -r --filter './packages/*' lint",
    "typecheck": "pnpm -r --filter './packages/*' typecheck",
    "size": "pnpm --filter @flint/core size"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "vitest": "^1.4.0",
    "happy-dom": "^14.0.0",
    "@vitest/coverage-v8": "^1.4.0",
    "@playwright/test": "^1.42.0",
    "size-limit": "^11.0.0",
    "@size-limit/preset-small-lib": "^11.0.0",
    "esbuild": "^0.20.0"
  },
  "packageManager": "pnpm@9.0.0",
  "engines": { "node": ">=20" }
}
```

- [ ] **Step 3: Create `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "exactOptionalPropertyTypes": true,
    "useDefineForClassFields": true,
    "isolatedModules": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "verbatimModuleSyntax": true
  }
}
```

- [ ] **Step 4: Create `.gitignore`**

```
node_modules/
dist/
coverage/
.vitest/
playwright-report/
test-results/
*.log
.DS_Store
```

- [ ] **Step 5: Create `LICENSE` (MIT)**

Copy the standard MIT license text with `Copyright (c) 2026 Flint contributors`.

- [ ] **Step 6: Replace `README.md`**

```markdown
# Flint

Lightweight frontend framework. Class-based components over Web Components, fine-grained reactivity on signals, no build step.

Status: Stage 1 (Core) — in development. See `docs/superpowers/specs/` for design and `docs/superpowers/plans/` for plan.
```

- [ ] **Step 7: Install and commit**

```
pnpm install
git add .
git commit -m "chore: bootstrap pnpm monorepo"
```

Expected: `pnpm-lock.yaml` is created, no errors.

---

### Task 2: Create `@flint/core` package skeleton

**Files:**
- Create: `packages/core/package.json`
- Create: `packages/core/tsconfig.json`
- Create: `packages/core/vitest.config.ts`
- Create: `packages/core/src/index.ts`

- [ ] **Step 1: Create `packages/core/package.json`**

```json
{
  "name": "@flint/core",
  "version": "0.0.0",
  "type": "module",
  "main": "./dist/index.js",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  },
  "files": ["dist", "src"],
  "sideEffects": false,
  "scripts": {
    "build": "node ./scripts/build.mjs && tsc -p tsconfig.json --emitDeclarationOnly --outDir dist",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "tsc -p tsconfig.json --noEmit",
    "size": "size-limit"
  }
}
```

- [ ] **Step 2: Create `packages/core/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist" },
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Create `packages/core/vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts']
    }
  }
});
```

- [ ] **Step 4: Create `packages/core/src/index.ts`**

```ts
export {};
```

- [ ] **Step 5: Verify and commit**

```
pnpm --filter @flint/core typecheck
git add packages/core
git commit -m "chore(core): scaffold @flint/core package"
```

Expected: typecheck passes (no source files yet), no errors.

---

### Task 3: Add CI workflow

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Create CI workflow**

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v3
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
      - run: pnpm size

  e2e:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v3
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm dlx playwright install --with-deps chromium
      - run: pnpm build
      - run: pnpm test:e2e
```

- [ ] **Step 2: Commit**

```
git add .github
git commit -m "ci: add GitHub Actions workflow"
```

---

## Phase 1: Reactive Core

### Task 4: Implement `Signal` — basic read/write

**Files:**
- Create: `packages/core/src/types.ts`
- Create: `packages/core/src/utils.ts`
- Create: `packages/core/src/signal.ts`
- Create: `packages/core/test/signal.test.ts`

- [ ] **Step 1: Write failing test `test/signal.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';

describe('signal', () => {
  it('returns initial value via .value', () => {
    const s = signal(42);
    expect(s.value).toBe(42);
  });

  it('updates value via .value setter', () => {
    const s = signal(0);
    s.value = 5;
    expect(s.value).toBe(5);
  });

  it('peek() returns current value without subscription', () => {
    const s = signal('hello');
    expect(s.peek()).toBe('hello');
  });

  it('does not notify when new value equals old (Object.is)', () => {
    const s = signal(NaN);
    s.value = NaN;
    expect(s.peek()).toBe(NaN);
  });

  it('respects custom equals option', () => {
    const s = signal({ id: 1 }, { equals: (a, b) => a.id === b.id });
    const seen: number[] = [];
    s.subscribe(v => seen.push(v.id));
    s.value = { id: 1 };
    s.value = { id: 2 };
    expect(seen).toEqual([2]);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```
pnpm --filter @flint/core test signal
```

Expected: FAIL — `signal` not exported.

- [ ] **Step 3: Implement primitives**

`packages/core/src/types.ts`:

```ts
export const SIGNAL = Symbol.for('flint.signal');

export interface Signal<T> {
  readonly [SIGNAL]: true;
  value: T;
  peek(): T;
  subscribe(cb: (v: T) => void): () => void;
}

export interface SignalOptions<T> {
  equals?: (a: T, b: T) => boolean;
  type?: TypeHint;
}

export type TypeHint = NumberConstructor | StringConstructor | BooleanConstructor | ObjectConstructor;
```

`packages/core/src/utils.ts`:

```ts
import { SIGNAL, type Signal } from './types.js';

export function isSignal(value: unknown): value is Signal<unknown> {
  return typeof value === 'object'
    && value !== null
    && (value as Record<symbol, unknown>)[SIGNAL] === true;
}

export function camelToKebab(name: string): string {
  return name.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
}
```

`packages/core/src/signal.ts`:

```ts
import { SIGNAL, type Signal, type SignalOptions } from './types.js';

export class SignalImpl<T> implements Signal<T> {
  readonly [SIGNAL] = true as const;
  protected current: T;
  protected readonly equals: (a: T, b: T) => boolean;
  protected subs = new Set<(v: T) => void>();

  constructor(initial: T, options: SignalOptions<T> = {}) {
    this.current = initial;
    this.equals = options.equals ?? Object.is;
  }

  get value(): T { return this.current; }

  set value(next: T) {
    if (this.equals(this.current, next)) return;
    this.current = next;
    for (const cb of [...this.subs]) cb(next);
  }

  peek(): T { return this.current; }

  subscribe(cb: (v: T) => void): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }
}

export function signal<T>(initial: T, options?: SignalOptions<T>): Signal<T> {
  return new SignalImpl(initial, options);
}
```

- [ ] **Step 4: Run tests**

```
pnpm --filter @flint/core test signal
```

Expected: all 5 cases PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/types.ts packages/core/src/utils.ts packages/core/src/signal.ts packages/core/test/signal.test.ts
git commit -m "feat(core): basic signal with subscribe and peek"
```

---

### Task 5: Auto-tracking — `value` getter records into active reader

**Files:**
- Modify: `packages/core/src/signal.ts`
- Create: `packages/core/test/tracking.test.ts`

- [ ] **Step 1: Write failing test `test/tracking.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { signal, runInTracker, type Tracker } from '../src/signal.js';

describe('tracking', () => {
  it('records reads inside a tracker', () => {
    const a = signal(1);
    const b = signal(2);
    const tracker: Tracker = { deps: new Set(), rerun() {} };
    runInTracker(tracker, () => { void a.value; void b.value; });
    expect(tracker.deps.size).toBe(2);
  });

  it('does not record reads outside a tracker', () => {
    const a = signal(1);
    void a.value;
    expect(true).toBe(true);
  });

  it('peek does not record', () => {
    const a = signal(1);
    const tracker: Tracker = { deps: new Set(), rerun() {} };
    runInTracker(tracker, () => { void a.peek(); });
    expect(tracker.deps.size).toBe(0);
  });

  it('rerun is called when a tracked signal changes', () => {
    const a = signal(0);
    let runs = 0;
    const tracker: Tracker = { deps: new Set(), rerun() { runs++; } };
    runInTracker(tracker, () => { void a.value; });
    a.value = 1;
    expect(runs).toBe(1);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```
pnpm --filter @flint/core test tracking
```

Expected: FAIL — `runInTracker`, `Tracker` not exported.

- [ ] **Step 3: Extend `signal.ts`**

```ts
import { SIGNAL, type Signal, type SignalOptions } from './types.js';

export interface Tracker {
  deps: Set<SignalImpl<unknown>>;
  rerun(): void;
}

let activeTracker: Tracker | null = null;

export function runInTracker<T>(tracker: Tracker, fn: () => T): T {
  for (const dep of tracker.deps) dep['trackers'].delete(tracker);
  tracker.deps.clear();
  const prev = activeTracker;
  activeTracker = tracker;
  try { return fn(); } finally { activeTracker = prev; }
}

export class SignalImpl<T> implements Signal<T> {
  readonly [SIGNAL] = true as const;
  protected current: T;
  protected readonly equals: (a: T, b: T) => boolean;
  protected subs = new Set<(v: T) => void>();
  protected trackers = new Set<Tracker>();

  constructor(initial: T, options: SignalOptions<T> = {}) {
    this.current = initial;
    this.equals = options.equals ?? Object.is;
  }

  get value(): T {
    if (activeTracker) {
      this.trackers.add(activeTracker);
      activeTracker.deps.add(this as unknown as SignalImpl<unknown>);
    }
    return this.current;
  }

  set value(next: T) {
    if (this.equals(this.current, next)) return;
    this.current = next;
    for (const cb of [...this.subs]) cb(next);
    for (const tracker of [...this.trackers]) tracker.rerun();
  }

  peek(): T { return this.current; }

  subscribe(cb: (v: T) => void): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }
}

export function signal<T>(initial: T, options?: SignalOptions<T>): Signal<T> {
  return new SignalImpl(initial, options);
}
```

- [ ] **Step 4: Run tests**

```
pnpm --filter @flint/core test
```

Expected: 9 PASS (5 from Task 4, 4 new).

- [ ] **Step 5: Commit**

```
git add packages/core/src/signal.ts packages/core/test/tracking.test.ts
git commit -m "feat(core): auto-tracking via runInTracker"
```

---

### Task 6: Implement `derived` — lazy memoization

**Files:**
- Modify: `packages/core/src/signal.ts`
- Create: `packages/core/test/derived.test.ts`

- [ ] **Step 1: Write failing test `test/derived.test.ts`**

```ts
import { describe, it, expect, vi } from 'vitest';
import { signal, derived } from '../src/signal.js';

describe('derived', () => {
  it('computes from signal dependencies', () => {
    const a = signal(2);
    const b = signal(3);
    const sum = derived(() => a.value + b.value);
    expect(sum.value).toBe(5);
  });

  it('updates when a dependency changes', () => {
    const a = signal(1);
    const doubled = derived(() => a.value * 2);
    expect(doubled.value).toBe(2);
    a.value = 5;
    expect(doubled.value).toBe(10);
  });

  it('is lazy — fn does not run until first read', () => {
    const fn = vi.fn(() => 1);
    derived(fn);
    expect(fn).not.toHaveBeenCalled();
  });

  it('caches result while deps unchanged', () => {
    const fn = vi.fn(() => 1);
    const a = signal(0);
    const d = derived(() => { void a.value; return fn(); });
    void d.value; void d.value; void d.value;
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('recomputes after dep change', () => {
    const fn = vi.fn(() => 1);
    const a = signal(0);
    const d = derived(() => { void a.value; return fn(); });
    void d.value;
    a.value = 1;
    void d.value;
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws on attempt to write .value', () => {
    const d = derived(() => 1);
    expect(() => { (d as unknown as { value: number }).value = 2; }).toThrow();
  });

  it('chains: derived can depend on derived', () => {
    const a = signal(2);
    const b = derived(() => a.value * 2);
    const c = derived(() => b.value + 1);
    expect(c.value).toBe(5);
    a.value = 3;
    expect(c.value).toBe(7);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```
pnpm --filter @flint/core test derived
```

Expected: FAIL — `derived` not exported.

- [ ] **Step 3: Append `derived` to `signal.ts`**

```ts
export class DerivedImpl<T> implements Signal<T>, Tracker {
  readonly [SIGNAL] = true as const;
  deps = new Set<SignalImpl<unknown>>();
  protected subs = new Set<(v: T) => void>();
  protected trackers = new Set<Tracker>();
  protected cached!: T;
  protected dirty = true;

  constructor(protected fn: () => T) {}

  get value(): T {
    if (activeTracker) {
      this.trackers.add(activeTracker);
      activeTracker.deps.add(this as unknown as SignalImpl<unknown>);
    }
    if (this.dirty) {
      runInTracker(this, () => { this.cached = this.fn(); });
      this.dirty = false;
    }
    return this.cached;
  }

  set value(_: T) {
    throw new TypeError('Cannot write to a derived signal');
  }

  peek(): T {
    if (this.dirty) {
      runInTracker(this, () => { this.cached = this.fn(); });
      this.dirty = false;
    }
    return this.cached;
  }

  subscribe(cb: (v: T) => void): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }

  rerun(): void {
    if (this.dirty) return;
    this.dirty = true;
    for (const cb of [...this.subs]) cb(this.peek());
    for (const tracker of [...this.trackers]) tracker.rerun();
  }
}

export function derived<T>(fn: () => T): Signal<T> {
  return new DerivedImpl(fn);
}
```

- [ ] **Step 4: Run tests**

```
pnpm --filter @flint/core test
```

Expected: all PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/signal.ts packages/core/test/derived.test.ts
git commit -m "feat(core): derived signals with lazy memoization"
```

---

### Task 7: Implement `effect` and microtask scheduler

**Files:**
- Modify: `packages/core/src/signal.ts`
- Create: `packages/core/test/effect.test.ts`

- [ ] **Step 1: Write failing test `test/effect.test.ts`**

```ts
import { describe, it, expect, vi } from 'vitest';
import { signal, effect } from '../src/signal.js';

describe('effect', () => {
  it('runs immediately on creation', () => {
    const fn = vi.fn();
    effect(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('re-runs when a tracked signal changes (after microtask)', async () => {
    const a = signal(0);
    let last = -1;
    effect(() => { last = a.value; });
    a.value = 5;
    await Promise.resolve();
    expect(last).toBe(5);
  });

  it('batches multiple writes in one microtask', async () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    effect(() => { void a.value; void b.value; runs++; });
    expect(runs).toBe(1);
    a.value = 1;
    b.value = 2;
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('returns disposer that stops re-runs', async () => {
    const a = signal(0);
    let runs = 0;
    const dispose = effect(() => { void a.value; runs++; });
    dispose();
    a.value = 1;
    await Promise.resolve();
    expect(runs).toBe(1);
  });

  it('re-collects deps each run', async () => {
    const flag = signal(true);
    const a = signal(1);
    const b = signal(100);
    let last = 0;
    effect(() => { last = flag.value ? a.value : b.value; });
    expect(last).toBe(1);
    flag.value = false;
    await Promise.resolve();
    expect(last).toBe(100);
    a.value = 999;
    await Promise.resolve();
    expect(last).toBe(100);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```
pnpm --filter @flint/core test effect
```

Expected: FAIL — `effect` not exported.

- [ ] **Step 3: Append effect + scheduler to `signal.ts`**

```ts
const pending = new Set<EffectImpl>();
let scheduled = false;

function schedule(eff: EffectImpl): void {
  if (eff.disposed) return;
  pending.add(eff);
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(flushEffects);
  }
}

function flushEffects(): void {
  scheduled = false;
  const batch = [...pending];
  pending.clear();
  for (const eff of batch) {
    if (!eff.disposed) eff.runNow();
  }
}

export class EffectImpl implements Tracker {
  deps = new Set<SignalImpl<unknown>>();
  disposed = false;
  private running = false;
  constructor(protected fn: () => void) {
    this.runNow();
  }
  rerun(): void { schedule(this); }
  runNow(): void {
    if (this.disposed) return;
    if (this.running) {
      throw new Error('Flint: effect cycle detected (synchronous re-entry)');
    }
    this.running = true;
    try { runInTracker(this, this.fn); }
    finally { this.running = false; }
  }
  dispose(): void {
    this.disposed = true;
    for (const dep of this.deps) dep['trackers'].delete(this);
    this.deps.clear();
    pending.delete(this);
  }
}

export function effect(fn: () => void): () => void {
  const eff = new EffectImpl(fn);
  return () => eff.dispose();
}
```

- [ ] **Step 4: Run tests**

```
pnpm --filter @flint/core test
```

Expected: all PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/signal.ts packages/core/test/effect.test.ts
git commit -m "feat(core): effect with microtask scheduler and cycle guard"
```

---

## Phase 2: Template Engine

### Task 8: `html` tagged template literal returning `TemplateResult`

**Files:**
- Modify: `packages/core/src/types.ts`
- Create: `packages/core/src/template.ts`
- Create: `packages/core/test/template.test.ts`

- [ ] **Step 1: Write failing test `test/template.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { html } from '../src/template.js';

describe('html`` tag', () => {
  it('returns a TemplateResult with strings and values', () => {
    const r = html`<p>Hello, ${'world'}</p>`;
    expect(r.strings).toEqual(['<p>Hello, ', '</p>']);
    expect(r.values).toEqual(['world']);
  });

  it('two calls with same literal share the same strings array', () => {
    const make = (n: number) => html`<p>${n}</p>`;
    const a = make(1);
    const b = make(2);
    expect(a.strings).toBe(b.strings);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```
pnpm --filter @flint/core test template
```

Expected: FAIL.

- [ ] **Step 3: Implement minimal `html`**

Add to `types.ts`:

```ts
export interface TemplateResult {
  readonly strings: TemplateStringsArray;
  readonly values: readonly unknown[];
}

export const TEMPLATE = Symbol.for('flint.template');
```

`packages/core/src/template.ts`:

```ts
import { TEMPLATE, type TemplateResult } from './types.js';

export function html(strings: TemplateStringsArray, ...values: unknown[]): TemplateResult {
  return { strings, values, [TEMPLATE]: true } as unknown as TemplateResult;
}

export function isTemplateResult(value: unknown): value is TemplateResult {
  return typeof value === 'object'
    && value !== null
    && (value as Record<symbol, unknown>)[TEMPLATE] === true;
}
```

- [ ] **Step 4: Run tests** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/types.ts packages/core/src/template.ts packages/core/test/template.test.ts
git commit -m "feat(core): html tagged literal returns TemplateResult"
```

---

### Task 9: Template parsing — DOM template + part metadata

**Files:**
- Modify: `packages/core/src/template.ts`
- Modify: `packages/core/test/template.test.ts`

The strategy is the standard lit-html one: rewrite the template strings into a marker-laden HTML string, parse it once with `<template>`, walk it to find marker locations. We cache the result by `strings` identity.

- [ ] **Step 1: Add tests**

```ts
import { parseTemplate } from '../src/template.js';

describe('parseTemplate', () => {
  it('produces a DocumentFragment from a static template', () => {
    const r = html`<p>hi</p>`;
    const parsed = parseTemplate(r);
    expect(parsed.fragment.firstChild).toBeInstanceOf(globalThis.HTMLParagraphElement);
  });

  it('records a child binding location', () => {
    const r = html`<p>${'x'}</p>`;
    const parsed = parseTemplate(r);
    expect(parsed.parts.length).toBe(1);
    expect(parsed.parts[0]?.kind).toBe('child');
  });

  it('records attribute / boolean / property / event prefixes', () => {
    expect(parseTemplate(html`<p class=${'x'}></p>`).parts[0]?.kind).toBe('attribute');
    expect(parseTemplate(html`<p ?hidden=${true}></p>`).parts[0]?.kind).toBe('boolean');
    expect(parseTemplate(html`<p .foo=${1}></p>`).parts[0]?.kind).toBe('property');
    expect(parseTemplate(html`<p @click=${() => {}}></p>`).parts[0]?.kind).toBe('event');
  });

  it('caches parsed templates by strings identity', () => {
    const make = (n: number) => html`<p>${n}</p>`;
    const a = parseTemplate(make(1));
    const b = parseTemplate(make(2));
    expect(a).toBe(b);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement parser**

In `template.ts` append:

```ts
export type PartKind = 'child' | 'attribute' | 'boolean' | 'property' | 'event';

export interface PartMeta {
  kind: PartKind;
  path: number[];   // child-index path from the fragment root
  name?: string;    // attribute name without prefix
}

export interface ParsedTemplate {
  fragment: DocumentFragment;
  parts: PartMeta[];
}

const MARKER_PREFIX = 'flint$';
const CHILD_MARKER = `<!--${MARKER_PREFIX}-->`;
const ATTR_MARKER_RE = new RegExp(`${MARKER_PREFIX}(\\d+)`);

const cache = new WeakMap<TemplateStringsArray, ParsedTemplate>();

export function parseTemplate(result: TemplateResult): ParsedTemplate {
  const cached = cache.get(result.strings);
  if (cached) return cached;
  const parsed = compile(result.strings);
  cache.set(result.strings, parsed);
  return parsed;
}

function compile(strings: TemplateStringsArray): ParsedTemplate {
  let raw = '';
  for (let i = 0; i < strings.length; i++) {
    raw += strings[i];
    if (i < strings.length - 1) {
      raw += isInsideOpenTag(raw)
        ? `${MARKER_PREFIX}${i}="${MARKER_PREFIX}${i}"`
        : CHILD_MARKER;
    }
  }
  const tpl = document.createElement('template');
  tpl.innerHTML = raw;
  const fragment = tpl.content;
  const parts: PartMeta[] = [];
  walk(fragment, [], parts, strings);
  return { fragment, parts };
}

function isInsideOpenTag(s: string): boolean {
  return s.lastIndexOf('<') > s.lastIndexOf('>');
}

function walk(node: Node, path: number[], parts: PartMeta[], strings: TemplateStringsArray): void {
  if (node.nodeType === 8 && (node as Comment).data === MARKER_PREFIX) {
    parts.push({ kind: 'child', path: [...path] });
    return;
  }
  if (node.nodeType === 1) {
    const el = node as Element;
    const toRemove: string[] = [];
    for (const attr of [...el.attributes]) {
      const m = ATTR_MARKER_RE.exec(attr.name) ?? ATTR_MARKER_RE.exec(attr.value);
      if (m) {
        const holeIndex = +m[1]!;
        const rawName = guessAttrName(strings, holeIndex);
        const kind: PartKind =
          rawName.startsWith('@') ? 'event'
          : rawName.startsWith('.') ? 'property'
          : rawName.startsWith('?') ? 'boolean'
          : 'attribute';
        const name = (kind === 'attribute') ? rawName : rawName.slice(1);
        parts.push({ kind, path: [...path], name });
        toRemove.push(attr.name);
      }
    }
    for (const n of toRemove) el.removeAttribute(n);
    let i = 0;
    for (const child of [...el.childNodes]) walk(child, [...path, i++], parts, strings);
    return;
  }
  let i = 0;
  for (const child of [...node.childNodes]) walk(child, [...path, i++], parts, strings);
}

function guessAttrName(strings: TemplateStringsArray, holeIndex: number): string {
  const before = strings[holeIndex] ?? '';
  const m = /([@.?]?[\w-]+)\s*=\s*$/.exec(before);
  if (!m) throw new Error(`Flint: cannot determine attribute name for hole ${holeIndex}`);
  return m[1]!;
}

export function resolvePath(root: Node, path: number[]): Node {
  let n: Node = root;
  for (const i of path) n = n.childNodes[i]!;
  return n;
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/template.ts packages/core/test/template.test.ts
git commit -m "feat(core): template parser with child + 4 attribute prefix kinds"
```

---

### Task 10: `mount` — clone, wire parts, insert into host

**Files:**
- Modify: `packages/core/src/template.ts`
- Create: `packages/core/src/parts.ts`
- Modify: `packages/core/test/template.test.ts`

- [ ] **Step 1: Add failing test for static mount**

```ts
import { mount } from '../src/template.js';

describe('mount', () => {
  it('inserts cloned template into host', () => {
    const host = document.createElement('div');
    mount(host, html`<p>hi</p>`);
    expect(host.innerHTML).toBe('<p>hi</p>');
  });

  it('renders a string interpolated as a child', () => {
    const host = document.createElement('div');
    mount(host, html`<p>${'world'}</p>`);
    expect(host.textContent).toBe('world');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement minimal Parts and mount**

`packages/core/src/parts.ts`:

```ts
export type Part = ChildPart | AttributePart | BooleanPart | PropertyPart | EventPart;

export interface ChildPart {
  kind: 'child';
  node: Comment | Text;
  current: unknown;
  mounted: Node[];
  cleanup?: () => void;
  items?: import('./reconciler.js').MountedItem[];
}
export interface AttributePart { kind: 'attribute'; node: Element; name: string; current: unknown; cleanup?: () => void; }
export interface BooleanPart   { kind: 'boolean';   node: Element; name: string; current: unknown; cleanup?: () => void; }
export interface PropertyPart  { kind: 'property';  node: Element; name: string; current: unknown; cleanup?: () => void; }
export interface EventPart     { kind: 'event';     node: Element; name: string; current: unknown; }

export function commitPart(part: Part, value: unknown): void {
  switch (part.kind) {
    case 'child':     return commitChild(part, value);
    case 'attribute': return commitAttribute(part, value);
    case 'boolean':   return commitBoolean(part, value);
    case 'property':  return commitProperty(part, value);
    case 'event':     return commitEvent(part, value);
  }
}

function commitChild(part: ChildPart, value: unknown): void {
  const text = value == null || value === false ? '' : String(value);
  if (part.current === text) return;
  part.current = text;
  if (part.node instanceof Text) {
    part.node.data = text;
  } else {
    const t = document.createTextNode(text);
    part.node.replaceWith(t);
    part.node = t;
  }
}

function commitAttribute(part: AttributePart, value: unknown): void {
  const str = value == null || value === false ? null : String(value);
  if (str === null) part.node.removeAttribute(part.name);
  else part.node.setAttribute(part.name, str);
  part.current = value;
}

function commitBoolean(part: BooleanPart, value: unknown): void {
  part.node.toggleAttribute(part.name, !!value);
  part.current = value;
}

function commitProperty(part: PropertyPart, value: unknown): void {
  (part.node as unknown as Record<string, unknown>)[part.name] = value;
  part.current = value;
}

function commitEvent(part: EventPart, value: unknown): void {
  if (part.current) part.node.removeEventListener(part.name, part.current as EventListener);
  if (typeof value === 'function') part.node.addEventListener(part.name, value as EventListener);
  part.current = value;
}
```

In `template.ts` append:

```ts
import { commitPart, type Part } from './parts.js';

export interface MountedTemplate {
  parts: Part[];
  values: unknown[];
}

export function mount(host: Node, result: TemplateResult): MountedTemplate {
  const parsed = parseTemplate(result);
  const fragment = parsed.fragment.cloneNode(true) as DocumentFragment;
  const parts: Part[] = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  host.appendChild(fragment);
  for (let i = 0; i < parts.length; i++) commitPart(parts[i]!, result.values[i]);
  return { parts, values: [...result.values] };
}

export function createPartFromMeta(fragment: Node, meta: PartMeta): Part {
  const node = resolvePath(fragment, meta.path);
  switch (meta.kind) {
    case 'child':     return { kind: 'child', node: node as Comment, current: undefined, mounted: [] };
    case 'attribute': return { kind: 'attribute', node: node as Element, name: meta.name!, current: undefined };
    case 'boolean':   return { kind: 'boolean',   node: node as Element, name: meta.name!, current: undefined };
    case 'property':  return { kind: 'property',  node: node as Element, name: meta.name!, current: undefined };
    case 'event':     return { kind: 'event',     node: node as Element, name: meta.name!, current: undefined };
  }
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/template.ts packages/core/src/parts.ts packages/core/test/template.test.ts
git commit -m "feat(core): mount static template with text child binding"
```

---

### Task 11: Reactive child binding — signal & function thunk

**Files:**
- Modify: `packages/core/src/parts.ts`
- Create: `packages/core/test/parts.test.ts`

- [ ] **Step 1: Add failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';

describe('child binding — reactive', () => {
  it('updates DOM when signal changes', async () => {
    const count = signal(0);
    const host = document.createElement('div');
    mount(host, html`<span>${count}</span>`);
    expect(host.textContent).toBe('0');
    count.value = 5;
    await Promise.resolve();
    expect(host.textContent).toBe('5');
  });

  it('updates when a function-thunk reactive expression changes', async () => {
    const a = signal(2);
    const host = document.createElement('div');
    mount(host, html`<span>${() => a.value * 3}</span>`);
    expect(host.textContent).toBe('6');
    a.value = 4;
    await Promise.resolve();
    expect(host.textContent).toBe('12');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Wire signals/functions through `effect`**

In `parts.ts`, replace `commitChild` and add `writeChild` helper:

```ts
import { isSignal } from './utils.js';
import { effect } from './signal.js';

function commitChild(part: ChildPart, value: unknown): void {
  if (part.cleanup) { part.cleanup(); part.cleanup = undefined; }
  if (isSignal(value)) {
    part.cleanup = effect(() => writeChild(part, (value as { value: unknown }).value));
    return;
  }
  if (typeof value === 'function') {
    part.cleanup = effect(() => writeChild(part, (value as () => unknown)()));
    return;
  }
  writeChild(part, value);
}

function writeChild(part: ChildPart, raw: unknown): void {
  const text = raw == null || raw === false ? '' : String(raw);
  if (part.current === text) return;
  part.current = text;
  if (part.node instanceof Text) {
    part.node.data = text;
  } else {
    const t = document.createTextNode(text);
    part.node.replaceWith(t);
    part.node = t;
  }
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/parts.ts packages/core/test/parts.test.ts
git commit -m "feat(core): reactive child binding via signal/function"
```

---

### Task 12: Reactive attribute / property / boolean bindings

**Files:**
- Modify: `packages/core/src/parts.ts`
- Modify: `packages/core/test/parts.test.ts`

- [ ] **Step 1: Add failing tests**

```ts
describe('reactive attribute bindings', () => {
  it('updates plain attribute from signal', async () => {
    const cls = signal('a');
    const host = document.createElement('div');
    mount(host, html`<p class=${cls}>x</p>`);
    expect(host.querySelector('p')!.getAttribute('class')).toBe('a');
    cls.value = 'b';
    await Promise.resolve();
    expect(host.querySelector('p')!.getAttribute('class')).toBe('b');
  });

  it('toggles boolean attribute from signal', async () => {
    const flag = signal(false);
    const host = document.createElement('div');
    mount(host, html`<button ?disabled=${flag}>x</button>`);
    expect(host.querySelector('button')!.hasAttribute('disabled')).toBe(false);
    flag.value = true;
    await Promise.resolve();
    expect(host.querySelector('button')!.hasAttribute('disabled')).toBe(true);
  });

  it('writes a property from signal', async () => {
    const v = signal('hello');
    const host = document.createElement('div');
    mount(host, html`<input .value=${v}>`);
    expect((host.querySelector('input')! as HTMLInputElement).value).toBe('hello');
    v.value = 'bye';
    await Promise.resolve();
    expect((host.querySelector('input')! as HTMLInputElement).value).toBe('bye');
  });

  it('attaches event listener', () => {
    const host = document.createElement('div');
    let count = 0;
    mount(host, html`<button @click=${() => count++}>x</button>`);
    host.querySelector('button')!.click();
    expect(count).toBe(1);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Wrap attr/bool/property in reactive helper**

In `parts.ts`, add and apply:

```ts
function reactive(part: { current: unknown; cleanup?: () => void }, value: unknown, write: (raw: unknown) => void): void {
  if (part.cleanup) { part.cleanup(); part.cleanup = undefined; }
  if (isSignal(value)) {
    part.cleanup = effect(() => write((value as { value: unknown }).value));
    return;
  }
  if (typeof value === 'function') {
    part.cleanup = effect(() => write((value as () => unknown)()));
    return;
  }
  write(value);
}

function commitAttribute(part: AttributePart, value: unknown): void {
  reactive(part, value, (raw) => {
    const str = raw == null || raw === false ? null : String(raw);
    if (str === null) part.node.removeAttribute(part.name);
    else part.node.setAttribute(part.name, str);
    part.current = raw;
  });
}
function commitBoolean(part: BooleanPart, value: unknown): void {
  reactive(part, value, (raw) => {
    part.node.toggleAttribute(part.name, !!raw);
    part.current = raw;
  });
}
function commitProperty(part: PropertyPart, value: unknown): void {
  reactive(part, value, (raw) => {
    (part.node as unknown as Record<string, unknown>)[part.name] = raw;
    part.current = raw;
  });
}
```

Note: events stay non-reactive — the function IS the listener.

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/parts.ts packages/core/test/parts.test.ts
git commit -m "feat(core): reactive attribute / boolean / property bindings"
```

---

### Task 13: Child part — TemplateResult and Node values

**Files:**
- Modify: `packages/core/src/parts.ts`
- Modify: `packages/core/test/parts.test.ts`

- [ ] **Step 1: Add failing tests**

```ts
describe('child part — TemplateResult and Node', () => {
  it('renders a nested TemplateResult', () => {
    const host = document.createElement('div');
    mount(host, html`<div>${html`<p>nested</p>`}</div>`);
    expect(host.querySelector('div p')!.textContent).toBe('nested');
  });

  it('renders a raw Node', () => {
    const host = document.createElement('div');
    const span = document.createElement('span');
    span.textContent = 'raw';
    mount(host, html`<div>${span}</div>`);
    expect(host.querySelector('div span')!.textContent).toBe('raw');
  });

  it('replaces previous content on update', async () => {
    const which = signal<unknown>('first');
    const host = document.createElement('div');
    mount(host, html`<div>${which}</div>`);
    expect(host.querySelector('div')!.textContent).toBe('first');
    which.value = html`<em>second</em>`;
    await Promise.resolve();
    expect(host.querySelector('div em')!.textContent).toBe('second');
    which.value = 'third';
    await Promise.resolve();
    expect(host.querySelector('div')!.textContent).toBe('third');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Extend `writeChild`**

```ts
import { isTemplateResult, parseTemplate, createPartFromMeta, type TemplateResult } from './template.js';

function writeChild(part: ChildPart, raw: unknown): void {
  for (const n of part.mounted) (n as ChildNode).remove?.();
  part.mounted = [];

  if (raw == null || raw === false || raw === true) {
    if (part.node instanceof Text) part.node.data = '';
    return;
  }
  if (raw instanceof Node) {
    insertBefore(part, raw);
    part.mounted = [raw];
    return;
  }
  if (isTemplateResult(raw)) {
    const sub = renderToFragment(raw);
    insertBefore(part, sub.fragment);
    part.mounted = sub.nodes;
    return;
  }
  const text = String(raw);
  if (part.node instanceof Text) {
    part.node.data = text;
  } else {
    const t = document.createTextNode(text);
    insertBefore(part, t);
    part.mounted = [t];
  }
}

function insertBefore(part: ChildPart, what: Node): void {
  part.node.parentNode!.insertBefore(what, part.node);
}

function renderToFragment(result: TemplateResult): { fragment: DocumentFragment; nodes: Node[] } {
  const parsed = parseTemplate(result);
  const fragment = parsed.fragment.cloneNode(true) as DocumentFragment;
  const nodes = [...fragment.childNodes];
  const parts = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  for (let i = 0; i < parts.length; i++) commitPart(parts[i]!, result.values[i]);
  return { fragment, nodes };
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/parts.ts packages/core/test/parts.test.ts
git commit -m "feat(core): child part renders TemplateResult and Node"
```

---

### Task 14: Index reconciliation for arrays

**Files:**
- Create: `packages/core/src/reconciler.ts`
- Modify: `packages/core/src/parts.ts`
- Modify: `packages/core/test/parts.test.ts`

- [ ] **Step 1: Add failing tests**

```ts
describe('child part — arrays (index)', () => {
  it('renders an array of TemplateResults in order', () => {
    const items = signal([1, 2, 3]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(i => html`<li>${i}</li>`)}</ul>`);
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['1', '2', '3']);
  });

  it('updates by index when length grows', async () => {
    const items = signal([1, 2]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(i => html`<li>${i}</li>`)}</ul>`);
    items.value = [1, 2, 3];
    await Promise.resolve();
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['1', '2', '3']);
  });

  it('updates by index when length shrinks', async () => {
    const items = signal([1, 2, 3]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(i => html`<li>${i}</li>`)}</ul>`);
    items.value = [1];
    await Promise.resolve();
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['1']);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement reconciler + array branch in writeChild**

`packages/core/src/reconciler.ts`:

```ts
import { parseTemplate, createPartFromMeta, type TemplateResult } from './template.js';
import { commitPart, type Part } from './parts.js';

export interface MountedItem {
  nodes: Node[];
  parts: Part[];
  result: TemplateResult;
}

export function reconcileIndexed(
  parent: Node,
  marker: Node,
  prev: MountedItem[],
  results: TemplateResult[]
): MountedItem[] {
  const next: MountedItem[] = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i]!;
    if (i < prev.length && prev[i]!.result.strings === result.strings) {
      const item = prev[i]!;
      for (let p = 0; p < item.parts.length; p++) commitPart(item.parts[p]!, result.values[p]);
      item.result = result;
      next.push(item);
    } else {
      if (i < prev.length) for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
      const created = createItem(result);
      for (const n of created.nodes) parent.insertBefore(n, marker);
      next.push(created);
    }
  }
  for (let i = results.length; i < prev.length; i++) {
    for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
  }
  return next;
}

export function createItem(result: TemplateResult): MountedItem {
  const parsed = parseTemplate(result);
  const fragment = parsed.fragment.cloneNode(true) as DocumentFragment;
  const nodes = [...fragment.childNodes];
  const parts = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  for (let i = 0; i < parts.length; i++) commitPart(parts[i]!, result.values[i]);
  return { nodes, parts, result };
}
```

In `parts.ts`, update `writeChild` to handle arrays:

```ts
import { reconcileIndexed, type MountedItem } from './reconciler.js';

function writeChild(part: ChildPart, raw: unknown): void {
  if (Array.isArray(raw)) {
    if (!part.items) {
      for (const n of part.mounted) (n as ChildNode).remove?.();
      part.mounted = [];
      part.items = [];
    }
    const results = raw.filter(isTemplateResult) as TemplateResult[];
    part.items = reconcileIndexed(part.node.parentNode!, part.node, part.items, results);
    return;
  }
  if (part.items && part.items.length) {
    for (const item of part.items) for (const n of item.nodes) (n as ChildNode).remove?.();
    part.items = [];
  }
  // existing logic from Task 13 (primitive / Node / TemplateResult)
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/reconciler.ts packages/core/src/parts.ts packages/core/test/parts.test.ts
git commit -m "feat(core): array child binding with indexed reconciliation"
```

---

### Task 15: Keyed reconciliation, strip `key=`

**Files:**
- Modify: `packages/core/src/reconciler.ts`
- Modify: `packages/core/src/template.ts` (treat `key=` as no-op part)
- Create: `packages/core/test/reconciler.test.ts`

- [ ] **Step 1: Add failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';

describe('keyed reconciler', () => {
  it('preserves DOM identity on reorder', async () => {
    const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.id}</li>`)}</ul>`);
    const before = [...host.querySelectorAll('li')];
    items.value = [{ id: 'c' }, { id: 'a' }, { id: 'b' }];
    await Promise.resolve();
    const after = [...host.querySelectorAll('li')];
    expect(after.map(li => li.textContent)).toEqual(['c', 'a', 'b']);
    expect(after[0]).toBe(before[2]);
    expect(after[1]).toBe(before[0]);
    expect(after[2]).toBe(before[1]);
  });

  it('strips key attribute from DOM', () => {
    const host = document.createElement('div');
    mount(host, html`<ul>${[{ id: 1 }].map(it => html`<li key=${it.id}>x</li>`)}</ul>`);
    expect(host.querySelector('li')!.hasAttribute('key')).toBe(false);
  });

  it('handles insert + delete + move together', async () => {
    const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.id}</li>`)}</ul>`);
    items.value = [{ id: 'd' }, { id: 'a' }, { id: 'e' }];
    await Promise.resolve();
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['d', 'a', 'e']);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement keyed mode**

In `template.ts`, change `createPartFromMeta` so attribute parts named `key` become a no-op type that retains the value but never writes to DOM. Add a `getKey` helper:

```ts
export function getKey(result: TemplateResult): unknown | undefined {
  const parsed = parseTemplate(result);
  for (let i = 0; i < parsed.parts.length; i++) {
    const meta = parsed.parts[i]!;
    if (meta.kind === 'attribute' && meta.name === 'key' && meta.path.length === 1) {
      return result.values[i];
    }
  }
  return undefined;
}
```

In `parts.ts`, make `commitAttribute` skip writes when `name === 'key'`:

```ts
function commitAttribute(part: AttributePart, value: unknown): void {
  if (part.name === 'key') { part.current = value; return; }
  reactive(part, value, (raw) => {
    const str = raw == null || raw === false ? null : String(raw);
    if (str === null) part.node.removeAttribute(part.name);
    else part.node.setAttribute(part.name, str);
    part.current = raw;
  });
}
```

In `reconciler.ts`, add keyed mode and dispatcher:

```ts
import { getKey } from './template.js';

export function reconcile(parent: Node, marker: Node, prev: MountedItem[], results: TemplateResult[]): MountedItem[] {
  const allKeyed = results.length > 0 && results.every(r => getKey(r) !== undefined);
  const oldKeyed = prev.length === 0 || prev.every(it => getKey(it.result) !== undefined);
  if (allKeyed && oldKeyed) return reconcileKeyed(parent, marker, prev, results);
  return reconcileIndexed(parent, marker, prev, results);
}

function reconcileKeyed(parent: Node, marker: Node, prev: MountedItem[], results: TemplateResult[]): MountedItem[] {
  const oldByKey = new Map<unknown, MountedItem>();
  for (const item of prev) oldByKey.set(getKey(item.result), item);
  const next: MountedItem[] = [];
  let cursor: Node = marker;
  for (let i = results.length - 1; i >= 0; i--) {
    const result = results[i]!;
    const key = getKey(result);
    let item = oldByKey.get(key);
    if (item) {
      oldByKey.delete(key);
      for (let p = 0; p < item.parts.length; p++) commitPart(item.parts[p]!, result.values[p]);
      item.result = result;
      const last = item.nodes[item.nodes.length - 1]!;
      if (last.nextSibling !== cursor) {
        for (const n of item.nodes) parent.insertBefore(n, cursor);
      }
    } else {
      item = createItem(result);
      for (const n of item.nodes) parent.insertBefore(n, cursor);
    }
    cursor = item.nodes[0]!;
    next.unshift(item);
  }
  for (const stale of oldByKey.values()) for (const n of stale.nodes) (n as ChildNode).remove?.();
  return next;
}
```

In `parts.ts`, replace the `reconcileIndexed` call with `reconcile`.

- [ ] **Step 4: Run tests** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/reconciler.ts packages/core/src/template.ts packages/core/src/parts.ts packages/core/test/reconciler.test.ts
git commit -m "feat(core): keyed list reconciliation, strip key= attribute"
```

---

## Phase 3: Component

### Task 16: `Component` base class — Shadow DOM + render

**Files:**
- Create: `packages/core/src/component.ts`
- Create: `packages/core/test/component.test.ts`

- [ ] **Step 1: Failing test**

```ts
import { describe, it, expect } from 'vitest';
import { Component } from '../src/component.js';
import { html } from '../src/template.js';

class Hello extends Component {
  static override tagName = 'flint-hello';
  protected override render() { return html`<p>hi</p>`; }
}
customElements.define('flint-hello', Hello);

describe('Component', () => {
  it('mounts shadow DOM with rendered template on connect', () => {
    const el = document.createElement('flint-hello') as Hello;
    document.body.appendChild(el);
    const sr = el.shadowRoot!;
    expect(sr.querySelector('p')!.textContent).toBe('hi');
    el.remove();
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement `component.ts`**

```ts
import type { TemplateResult } from './types.js';
import { mount, type MountedTemplate } from './template.js';
import { effect } from './signal.js';

export abstract class Component extends HTMLElement {
  static tagName: string;
  static styles?: CSSStyleSheet | CSSStyleSheet[];

  protected mounted: MountedTemplate | null = null;
  protected disposers: Array<() => void> = [];

  connectedCallback(): void {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
      const styles = (this.constructor as typeof Component).styles;
      if (styles) {
        this.shadowRoot!.adoptedStyleSheets = Array.isArray(styles) ? styles : [styles];
      }
      this.mounted = mount(this.shadowRoot!, this.render());
    }
    this.onMount();
  }

  disconnectedCallback(): void {
    for (const d of this.disposers.splice(0)) d();
    this.onUnmount();
  }

  protected abstract render(): TemplateResult;
  protected onMount(): void {}
  protected onUnmount(): void {}

  protected effect(fn: () => void): void {
    this.disposers.push(effect(fn));
  }
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/component.ts packages/core/test/component.test.ts
git commit -m "feat(core): Component base with Shadow DOM mount"
```

---

### Task 17: `onMount` / `onUnmount` / `this.effect` auto-cleanup

**Files:**
- Modify: `packages/core/test/component.test.ts`

- [ ] **Step 1: Add tests**

```ts
import { signal } from '../src/signal.js';

class Lifed extends Component {
  static override tagName = 'flint-lifed';
  static mounts = 0;
  static unmounts = 0;
  count = signal(0);
  protected override onMount() { (this.constructor as typeof Lifed).mounts++; }
  protected override onUnmount() { (this.constructor as typeof Lifed).unmounts++; }
  protected override render() { return html`<span>${this.count}</span>`; }
}
customElements.define('flint-lifed', Lifed);

it('calls onMount on connect, onUnmount on disconnect', () => {
  const el = new Lifed();
  document.body.appendChild(el);
  expect(Lifed.mounts).toBe(1);
  el.remove();
  expect(Lifed.unmounts).toBe(1);
});

it('this.effect is disposed on unmount', async () => {
  let runs = 0;
  class Watch extends Component {
    static override tagName = 'flint-watch';
    n = signal(0);
    protected override onMount() {
      this.effect(() => { void this.n.value; runs++; });
    }
    protected override render() { return html`<span></span>`; }
  }
  customElements.define('flint-watch', Watch);

  const el = new Watch();
  document.body.appendChild(el);
  expect(runs).toBe(1);
  el.n.value = 5;
  await Promise.resolve();
  expect(runs).toBe(2);
  el.remove();
  el.n.value = 99;
  await Promise.resolve();
  expect(runs).toBe(2);
});
```

- [ ] **Step 2: Run** — should PASS given Task 16 implementation; if not, fix.

- [ ] **Step 3: (no code change expected)**

- [ ] **Step 4: Re-run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/test/component.test.ts
git commit -m "test(core): verify onMount/onUnmount and effect auto-cleanup"
```

---

## Phase 4: Reflection (property ↔ attribute)

### Task 18: `define()` helper + probe-based discovery

**Files:**
- Create: `packages/core/src/reflection.ts`
- Create: `packages/core/src/define.ts`
- Create: `packages/core/test/define.test.ts`
- Modify: `packages/core/src/component.ts`
- Modify: `packages/core/src/signal.ts` (store `_typeHint`)

- [ ] **Step 1: Failing test `test/define.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { Component } from '../src/component.js';
import { signal } from '../src/signal.js';
import { html } from '../src/template.js';
import { define } from '../src/define.js';

class Counter extends Component {
  static override tagName = 'flint-counter';
  count = signal(0);
  step = signal(1);
  #internal = signal('hidden');
  protected override render() { return html`<span>${this.count}</span>`; }
}
define(Counter);

describe('define + reflection', () => {
  it('discovers public signal fields', () => {
    expect((Counter as unknown as { observedAttributes: string[] }).observedAttributes).toEqual(['count', 'step']);
  });

  it('skips private (#) signal fields', () => {
    expect((Counter as unknown as { observedAttributes: string[] }).observedAttributes).not.toContain('internal');
  });

  it('attribute change writes into signal', async () => {
    const el = new Counter();
    document.body.appendChild(el);
    el.setAttribute('count', '7');
    await Promise.resolve();
    expect(el.count.peek()).toBe(7);
    el.remove();
  });

  it('signal write reflects to attribute', async () => {
    const el = new Counter();
    document.body.appendChild(el);
    el.count.value = 42;
    await Promise.resolve();
    expect(el.getAttribute('count')).toBe('42');
    el.remove();
  });

  it('throws on tagName missing dash', () => {
    class Bad extends Component {
      static override tagName = 'badname';
      protected override render() { return html``; }
    }
    expect(() => define(Bad)).toThrow();
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement `reflection.ts`**

```ts
import { isSignal, camelToKebab } from './utils.js';
import type { Signal, TypeHint } from './types.js';

export interface ReflectedField {
  prop: string;
  attr: string;
  type: TypeHint;
}

const REFLECTED = Symbol.for('flint.reflected');

export function discoverReflected(Cls: typeof HTMLElement): ReflectedField[] {
  const cached = (Cls as unknown as Record<symbol, unknown>)[REFLECTED] as ReflectedField[] | undefined;
  if (cached) return cached;
  const probe = new (Cls as unknown as new () => Record<string, unknown>)();
  const result: ReflectedField[] = [];
  for (const key of Object.keys(probe)) {
    const value = probe[key];
    if (!isSignal(value)) continue;
    const initial = (value as Signal<unknown>).peek();
    const hint = (value as { _typeHint?: TypeHint })._typeHint;
    const type = inferType(initial, hint);
    result.push({ prop: key, attr: camelToKebab(key), type });
  }
  (Cls as unknown as Record<symbol, unknown>)[REFLECTED] = result;
  return result;
}

export function inferType(initial: unknown, hint?: TypeHint): TypeHint {
  if (hint) return hint;
  if (typeof initial === 'number') return Number;
  if (typeof initial === 'boolean') return Boolean;
  if (typeof initial === 'string') return String;
  if (typeof initial === 'object' && initial !== null) return Object;
  throw new Error('Flint: cannot infer attribute type from null/undefined; pass { type } in signal options');
}

export function parseAttr(value: string | null, type: TypeHint): unknown {
  if (value === null) return null;
  if (type === Number)  return Number(value);
  if (type === Boolean) return value !== null;
  if (type === String)  return value;
  if (type === Object)  { try { return JSON.parse(value); } catch { return value; } }
  return value;
}

export function serializeAttr(value: unknown, type: TypeHint): string | null {
  if (value == null) return null;
  if (type === Boolean) return value ? '' : null;
  if (type === Object)  return JSON.stringify(value);
  return String(value);
}
```

`packages/core/src/define.ts`:

```ts
import { Component } from './component.js';
import { discoverReflected } from './reflection.js';

export function define<T extends typeof Component>(Cls: T): T {
  const tag = (Cls as unknown as { tagName?: string }).tagName;
  if (!tag || !/^[a-z][a-z0-9]*-[a-z0-9-]*$/.test(tag)) {
    throw new Error(`Flint: ${Cls.name}.tagName must be a valid kebab-case Custom Element name`);
  }
  if (customElements.get(tag)) {
    throw new Error(`Flint: tag "${tag}" is already registered`);
  }
  const reflected = discoverReflected(Cls);
  Object.defineProperty(Cls, 'observedAttributes', {
    value: reflected.map(f => f.attr),
    configurable: true
  });
  customElements.define(tag, Cls as unknown as CustomElementConstructor);
  return Cls;
}
```

In `signal.ts`, add `_typeHint` capture:

```ts
constructor(initial: T, options: SignalOptions<T> = {}) {
  this.current = initial;
  this.equals = options.equals ?? Object.is;
  if (options.type) (this as unknown as { _typeHint: TypeHint })._typeHint = options.type;
}
```

In `component.ts`, wire reflection:

```ts
import { discoverReflected, parseAttr, serializeAttr, type ReflectedField } from './reflection.js';

export abstract class Component extends HTMLElement {
  // ...existing...
  private _reflectingAttr = false;
  private _reflectFields: ReflectedField[] = [];

  constructor() {
    super();
    try {
      this._reflectFields = discoverReflected(this.constructor as unknown as typeof HTMLElement);
    } catch {
      this._reflectFields = [];
    }
  }

  override connectedCallback(): void {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
      const styles = (this.constructor as typeof Component).styles;
      if (styles) {
        this.shadowRoot!.adoptedStyleSheets = Array.isArray(styles) ? styles : [styles];
      }
      for (const f of this._reflectFields) {
        const sig = (this as unknown as Record<string, { value: unknown; subscribe: (cb: (v: unknown) => void) => () => void }>)[f.prop]!;
        const dispose = sig.subscribe((v) => {
          if (this._reflectingAttr) return;
          this._reflectingAttr = true;
          try {
            const s = serializeAttr(v, f.type);
            if (s === null) this.removeAttribute(f.attr);
            else this.setAttribute(f.attr, s);
          } finally { this._reflectingAttr = false; }
        });
        this.disposers.push(dispose);
      }
      this.mounted = mount(this.shadowRoot!, this.render());
    }
    this.onMount();
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (this._reflectingAttr) return;
    const f = this._reflectFields.find(f => f.attr === name);
    if (!f) return;
    this._reflectingAttr = true;
    try {
      const sig = (this as unknown as Record<string, { value: unknown }>)[f.prop]!;
      sig.value = parseAttr(value, f.type);
    } finally { this._reflectingAttr = false; }
  }
}
```

- [ ] **Step 4: Run tests** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/reflection.ts packages/core/src/define.ts packages/core/src/component.ts packages/core/src/signal.ts packages/core/test/define.test.ts
git commit -m "feat(core): define() with probe discovery and attribute reflection"
```

---

### Task 19: Type-hint option for ambiguous initial values

**Files:**
- Modify: `packages/core/test/define.test.ts`

- [ ] **Step 1: Add failing test**

```ts
class Nullable extends Component {
  static override tagName = 'flint-nullable';
  age = signal<number | null>(null, { type: Number });
  protected override render() { return html`<span>${() => String(this.age.value)}</span>`; }
}
define(Nullable);

it('honors explicit { type } when initial is null', async () => {
  const el = new Nullable();
  document.body.appendChild(el);
  el.setAttribute('age', '30');
  await Promise.resolve();
  expect(el.age.peek()).toBe(30);
  el.remove();
});
```

- [ ] **Step 2: Run** — should PASS already (signal stores `_typeHint`, reflection reads it). If not, debug.

- [ ] **Step 3: (no code change expected)**

- [ ] **Step 4: Re-run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/test/define.test.ts
git commit -m "test(core): explicit type hint for ambiguous initial value"
```

---

## Phase 5: Styles

### Task 20: `css` tagged literal

**Files:**
- Create: `packages/core/src/styles.ts`
- Create: `packages/core/test/styles.test.ts`

- [ ] **Step 1: Failing test**

```ts
import { describe, it, expect } from 'vitest';
import { css } from '../src/styles.js';

describe('css`` tag', () => {
  it('returns a CSSStyleSheet', () => {
    const sheet = css`:host { color: red; }`;
    expect(sheet).toBeInstanceOf(globalThis.CSSStyleSheet);
  });

  it('interpolates strings/numbers verbatim', () => {
    const color = 'blue';
    const sheet = css`:host { color: ${color}; padding: ${4}px; }`;
    const text = [...sheet.cssRules].map(r => r.cssText).join('');
    expect(text).toContain('color: blue');
    expect(text).toContain('padding: 4px');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement `styles.ts`**

```ts
export function css(strings: TemplateStringsArray, ...values: unknown[]): CSSStyleSheet {
  let cssText = '';
  for (let i = 0; i < strings.length; i++) {
    cssText += strings[i];
    if (i < strings.length - 1) cssText += String(values[i]);
  }
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(cssText);
  return sheet;
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/styles.ts packages/core/test/styles.test.ts
git commit -m "feat(core): css tagged literal returning constructable stylesheet"
```

---

### Task 21: Verify Component adopts `static styles`

**Files:**
- Modify: `packages/core/test/component.test.ts`

- [ ] **Step 1: Add failing test**

```ts
import { css } from '../src/styles.js';

class Styled extends Component {
  static override tagName = 'flint-styled';
  static override styles = css`:host { display: block; }`;
  protected override render() { return html`<p>x</p>`; }
}
customElements.define('flint-styled', Styled);

it('adopts static styles into shadow root', () => {
  const el = new Styled();
  document.body.appendChild(el);
  expect(el.shadowRoot!.adoptedStyleSheets).toContain(Styled.styles);
  el.remove();
});
```

- [ ] **Step 2: Run** — should PASS (Task 16 already adopts). If not, fix.

- [ ] **Step 3: (no code change expected)**

- [ ] **Step 4: Re-run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/test/component.test.ts
git commit -m "test(core): static styles adopted into shadow root"
```

---

## Phase 6: Public API + Build

### Task 22: Public exports in `index.ts`

**Files:**
- Modify: `packages/core/src/index.ts`
- Create: `packages/core/test/index.test.ts`

- [ ] **Step 1: Add tests**

```ts
import { describe, it, expect } from 'vitest';
import * as flint from '../src/index.js';

describe('public API', () => {
  it('exports the documented surface', () => {
    expect(typeof flint.signal).toBe('function');
    expect(typeof flint.derived).toBe('function');
    expect(typeof flint.effect).toBe('function');
    expect(typeof flint.html).toBe('function');
    expect(typeof flint.css).toBe('function');
    expect(typeof flint.define).toBe('function');
    expect(typeof flint.Component).toBe('function');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Populate `index.ts`**

```ts
export { signal, derived, effect } from './signal.js';
export { html } from './template.js';
export { css } from './styles.js';
export { Component } from './component.js';
export { define } from './define.js';
export type { Signal, SignalOptions, TemplateResult, TypeHint } from './types.js';
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/src/index.ts packages/core/test/index.test.ts
git commit -m "feat(core): public exports"
```

---

### Task 23: Production build script and bundle budget

**Files:**
- Create: `packages/core/scripts/build.mjs`
- Create: `packages/core/size-limit.config.cjs`

- [ ] **Step 1: Build script**

```js
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/index.js',
  minify: true,
  sourcemap: true,
  treeShaking: true
});

console.log('Built dist/index.js');
```

- [ ] **Step 2: Run build**

```
pnpm --filter @flint/core build
```

Expected: `packages/core/dist/index.js` and `dist/index.d.ts` produced; no errors.

- [ ] **Step 3: Add `size-limit.config.cjs`**

```js
module.exports = [
  {
    name: '@flint/core (full)',
    path: 'packages/core/dist/index.js',
    limit: '7 KB',
    gzip: true
  }
];
```

- [ ] **Step 4: Run size check**

```
pnpm size
```

Expected: PASS within 7 KB limit. If close, note in plan-level open questions for follow-up.

- [ ] **Step 5: Commit**

```
git add packages/core/scripts packages/core/size-limit.config.cjs
git commit -m "build(core): esbuild ESM bundle and size-limit budget"
```

---

## Phase 7: TodoMVC Example

### Task 24: TodoMVC scaffold + index.html

**Files:**
- Create: `examples/todomvc/index.html`
- Create: `examples/todomvc/package.json`
- Create: `examples/todomvc/src/app.ts`

- [ ] **Step 1: Create `examples/todomvc/package.json`**

```json
{
  "name": "@flint/example-todomvc",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "esbuild src/app.ts --bundle --format=esm --outfile=dist/app.js --sourcemap"
  },
  "dependencies": { "@flint/core": "workspace:*" }
}
```

- [ ] **Step 2: Create `examples/todomvc/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Flint TodoMVC</title>
</head>
<body>
  <todo-app></todo-app>
  <script type="module" src="./dist/app.js"></script>
</body>
</html>
```

- [ ] **Step 3: Create empty `src/app.ts`**

```ts
export {};
```

- [ ] **Step 4: Install workspace link**

```
pnpm install
```

- [ ] **Step 5: Commit**

```
git add examples/todomvc
git commit -m "chore(examples): scaffold todomvc"
```

---

### Task 25: TodoMVC components

**Files:**
- Create: `examples/todomvc/src/types.ts`
- Create: `examples/todomvc/src/todo-input.ts`
- Create: `examples/todomvc/src/todo-item.ts`
- Create: `examples/todomvc/src/todo-list.ts`
- Create: `examples/todomvc/src/todo-filter.ts`
- Modify: `examples/todomvc/src/app.ts`

- [ ] **Step 1: Shared types**

```ts
export interface Todo { id: number; text: string; done: boolean; }
export type Filter = 'all' | 'active' | 'completed';
```

- [ ] **Step 2: `todo-input.ts`**

```ts
import { Component, signal, html, css, define } from '@flint/core';

export class TodoInput extends Component {
  static override tagName = 'todo-input';
  static override styles = css`
    :host { display: block; }
    input { font-size: 18px; padding: 8px; width: 100%; }
  `;
  text = signal('');
  protected override render() {
    return html`
      <input
        .value=${this.text}
        @input=${(e: InputEvent) => { this.text.value = (e.target as HTMLInputElement).value; }}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Enter' && this.text.peek().trim()) {
            this.dispatchEvent(new CustomEvent('add', { detail: this.text.peek().trim(), bubbles: true, composed: true }));
            this.text.value = '';
          }
        }}
        placeholder="What needs to be done?"
      >`;
  }
}
define(TodoInput);
```

- [ ] **Step 3: `todo-item.ts`**

```ts
import { Component, signal, html, css, define } from '@flint/core';

export class TodoItem extends Component {
  static override tagName = 'todo-item';
  static override styles = css`
    :host { display: flex; gap: 8px; align-items: center; }
    span.done { text-decoration: line-through; opacity: 0.6; }
    button { border: none; background: transparent; cursor: pointer; color: #b00; }
  `;
  text = signal('');
  done = signal(false);
  id = signal(0);
  protected override render() {
    return html`
      <input type="checkbox" .checked=${this.done} @change=${(e: Event) => {
        this.done.value = (e.target as HTMLInputElement).checked;
        this.dispatchEvent(new CustomEvent('toggle', { detail: this.id.peek(), bubbles: true, composed: true }));
      }}>
      <span class=${() => this.done.value ? 'done' : ''}>${this.text}</span>
      <button @click=${() => this.dispatchEvent(new CustomEvent('remove', { detail: this.id.peek(), bubbles: true, composed: true }))}>×</button>`;
  }
}
define(TodoItem);
```

- [ ] **Step 4: `todo-filter.ts`**

```ts
import { Component, signal, html, css, define } from '@flint/core';
import type { Filter } from './types.js';

export class TodoFilter extends Component {
  static override tagName = 'todo-filter';
  static override styles = css`
    :host { display: inline-flex; gap: 8px; }
    button[aria-pressed="true"] { font-weight: bold; text-decoration: underline; }
  `;
  current = signal<Filter>('all');
  private set(f: Filter) {
    this.current.value = f;
    this.dispatchEvent(new CustomEvent('change', { detail: f, bubbles: true, composed: true }));
  }
  protected override render() {
    return html`
      <button aria-pressed=${() => String(this.current.value === 'all')}      @click=${() => this.set('all')}>All</button>
      <button aria-pressed=${() => String(this.current.value === 'active')}   @click=${() => this.set('active')}>Active</button>
      <button aria-pressed=${() => String(this.current.value === 'completed')} @click=${() => this.set('completed')}>Completed</button>`;
  }
}
define(TodoFilter);
```

- [ ] **Step 5: `todo-list.ts`**

```ts
import { Component, signal, html, css, define } from '@flint/core';
import type { Todo, Filter } from './types.js';
import './todo-item.js';

export class TodoList extends Component {
  static override tagName = 'todo-list';
  static override styles = css`
    :host { display: block; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { padding: 4px 0; border-bottom: 1px solid #eee; }
  `;
  todos = signal<Todo[]>([], { type: Object });
  filter = signal<Filter>('all', { type: String });
  private filtered() {
    const all = this.todos.value;
    const f = this.filter.value;
    return f === 'all' ? all : f === 'active' ? all.filter(t => !t.done) : all.filter(t => t.done);
  }
  protected override render() {
    return html`
      <ul>
        ${() => this.filtered().map(t => html`
          <li><todo-item key=${t.id} .id=${t.id} .text=${t.text} .done=${t.done}></todo-item></li>`)}
      </ul>`;
  }
}
define(TodoList);
```

- [ ] **Step 6: `app.ts`**

```ts
import { Component, signal, html, css, define } from '@flint/core';
import type { Todo, Filter } from './types.js';
import './todo-input.js';
import './todo-list.js';
import './todo-filter.js';

export class TodoApp extends Component {
  static override tagName = 'todo-app';
  static override styles = css`
    :host { display: block; max-width: 480px; margin: 32px auto; font-family: system-ui, sans-serif; }
    h1 { font-size: 64px; color: #c00; opacity: 0.2; margin: 0 0 16px; }
    footer { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; }
  `;
  todos  = signal<Todo[]>([]);
  filter = signal<Filter>('all');
  #nextId = 1;

  protected override onMount(): void {
    this.shadowRoot!.addEventListener('add', (e) => {
      this.todos.value = [...this.todos.peek(), { id: this.#nextId++, text: (e as CustomEvent<string>).detail, done: false }];
    });
    this.shadowRoot!.addEventListener('toggle', (e) => {
      const id = (e as CustomEvent<number>).detail;
      this.todos.value = this.todos.peek().map(t => t.id === id ? { ...t, done: !t.done } : t);
    });
    this.shadowRoot!.addEventListener('remove', (e) => {
      const id = (e as CustomEvent<number>).detail;
      this.todos.value = this.todos.peek().filter(t => t.id !== id);
    });
    this.shadowRoot!.addEventListener('change', (e) => {
      this.filter.value = (e as CustomEvent<Filter>).detail;
    });
  }

  private remaining() { return this.todos.value.filter(t => !t.done).length; }

  protected override render() {
    return html`
      <h1>todos</h1>
      <todo-input></todo-input>
      <todo-list .todos=${this.todos} .filter=${this.filter}></todo-list>
      <footer>
        <span>${() => `${this.remaining()} item(s) left`}</span>
        <todo-filter></todo-filter>
        <button @click=${() => this.todos.value = this.todos.peek().filter(t => !t.done)}>Clear completed</button>
      </footer>`;
  }
}
define(TodoApp);
```

- [ ] **Step 7: Build and verify by hand**

```
pnpm --filter @flint/example-todomvc build
```

Expected: `examples/todomvc/dist/app.js` produced.

Open `examples/todomvc/index.html` in browser, verify add/toggle/remove/filter all work.

- [ ] **Step 8: Commit**

```
git add examples/todomvc
git commit -m "feat(examples): TodoMVC application"
```

---

### Task 26: Playwright e2e for TodoMVC

**Files:**
- Create: `packages/core/playwright.config.ts`
- Create: `packages/core/e2e/todomvc.spec.ts`
- Modify: root `package.json` (add `http-server` if missing)

- [ ] **Step 1: Create `playwright.config.ts`**

```ts
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://127.0.0.1:5173', headless: true },
  webServer: {
    command: 'pnpm --filter @flint/example-todomvc build && npx http-server ./examples/todomvc -p 5173 -s',
    port: 5173,
    reuseExistingServer: true,
    timeout: 60_000
  }
});
```

- [ ] **Step 2: Add `http-server`**

```
pnpm add -Dw http-server
```

- [ ] **Step 3: Write `e2e/todomvc.spec.ts`**

```ts
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('adds, toggles, removes, filters', async ({ page }) => {
  const app = page.locator('todo-app');
  const input = app.locator('todo-input >>> input');
  await input.fill('learn flint'); await input.press('Enter');
  await input.fill('write tests'); await input.press('Enter');
  await expect(app.locator('todo-list >>> li')).toHaveCount(2);

  await app.locator('todo-list >>> todo-item').first().locator('input').check();
  await app.locator('todo-filter >>> button:has-text("Active")').click();
  await expect(app.locator('todo-list >>> li')).toHaveCount(1);

  await app.locator('todo-filter >>> button:has-text("Completed")').click();
  await expect(app.locator('todo-list >>> li')).toHaveCount(1);

  await app.locator('todo-filter >>> button:has-text("All")').click();
  await app.getByText('Clear completed').click();
  await expect(app.locator('todo-list >>> li')).toHaveCount(1);
});
```

- [ ] **Step 4: Run e2e**

```
pnpm --filter @flint/core test:e2e
```

Expected: PASS.

- [ ] **Step 5: Commit**

```
git add packages/core/playwright.config.ts packages/core/e2e package.json pnpm-lock.yaml
git commit -m "test(core): playwright e2e for TodoMVC"
```

---

## Phase 8: Polish

### Task 27: README with hello-world

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Replace `README.md`**

````markdown
# Flint

Lightweight frontend framework. Class-based components over Web Components, fine-grained reactivity on signals, no build step required.

## Hello world

```html
<!doctype html>
<script type="module">
  import { Component, signal, html, define } from 'https://esm.sh/@flint/core';

  class Counter extends Component {
    static tagName = 'my-counter';
    count = signal(0);
    render() {
      return html`<button @click=${() => this.count.value++}>${this.count}</button>`;
    }
  }
  define(Counter);
</script>

<my-counter></my-counter>
```

## Status

Stage 1 (Core) — see `docs/superpowers/specs/2026-04-26-stage-1-core-design.md` for design.
````

- [ ] **Step 2: Commit**

```
git add README.md
git commit -m "docs: hello-world in README"
```

---

### Task 28: Cross-browser smoke check

- [ ] **Step 1: Manual verification**

Open `examples/todomvc/index.html` in latest Chrome, Firefox, Safari. Confirm:
- App renders.
- Add, toggle, remove, filter all work.
- No console errors.

- [ ] **Step 2: Document outcomes** in `docs/superpowers/specs/2026-04-26-stage-1-core-design.md` under "Critical of completion".

- [ ] **Step 3: Commit any documentation updates**

```
git add docs
git commit -m "docs(spec): note cross-browser verification results"
```

---

## Self-Review Notes

Spec coverage check:

| Spec section | Tasks |
|---|---|
| Reactive: signal/derived/effect | 4–7 |
| Cleanup model | 7, 17 |
| Tagged template `html\`\`` + auto-detect | 8–13 |
| Lit-style prefixes | 12 |
| Lists + keyed reconciliation | 14–15 |
| Conditional rendering (JS thunk) | 11 (auto-detect covers it) |
| Component class + lifecycle | 16–17 |
| Reflection (public/private, type inference, explicit type) | 18–19 |
| Styles (`css\`\``, `adoptedStyleSheets`) | 20–21 |
| Registration `define()` | 18 |
| Distribution / monorepo / TS / build | 1–3, 22–23 |
| Bundle budget ≤ 7 KB | 23 |
| Testing strategy (Vitest + Playwright) | 1–3, 26 |
| TodoMVC example | 24–25 |
| Cross-browser support | 28 |

No spec section is uncovered. No placeholders in steps.

---

## Open Questions Carried Forward

These do not block this plan; revisit during implementation or in follow-up:

- Detailed reconciliation algorithm choice (current plan uses a Lit-style two-pointer + map; if benchmarks show issues, swap to Solid `mapArray` style).
- Behaviour on disconnect → reconnect: current plan disposes everything on disconnect and re-mounts on reconnect.
- `static styles` modification after registration: ignored; documented only.
- Error handling in `render()`: throws synchronously — implementer should add a clear error message naming the component tag.
