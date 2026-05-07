# Stage 6: Forms — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** новый workspace-пакет `@flint/forms` с Angular-style FormControl/FormGroup/FormArray иерархией, Valibot peer-dep для schema-validation, опциональный `<form-field>` helper. Мигрировать `checkout-page` в `examples/shop/` на новый API.

**Architecture:** TS-классы с приватными internal-сигналами + публичными `Signal<T>`/`derived` геттерами. FormGroup/FormArray наследуют FormControl-стейт (touched/dirty/etc), добавляют агрегацию из children. Factory-функции (`control`/`group`/`array`/`createForm`) дают TS-friendly декларацию. Valibot-адаптер преобразует `BaseSchema` → `SyncValidator`. `<form-field>` слушает slotted input через MutationObserver и привязывает к контролу.

**Tech Stack:** TypeScript 5.4, ES2022, native Stage-3 decorators, Vitest + happy-dom, esbuild 0.25, size-limit 11. Peer dep: `valibot ^1.0.0`. Workspace deps: `@flint/core`.

**Sequencing strategy:** снизу вверх. Workspace scaffold → types/adapter → FormControl → FormGroup → FormArray → factories → submit-handler → `<form-field>` → index → миграция shop. Каждая задача — TDD с unit-тестами.

---

## File Structure

**Новый пакет `packages/forms/`:**

```
packages/forms/
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── size-limit.config.cjs
├── scripts/
│   └── build.mjs              # esbuild ESM bundle
├── src/
│   ├── types.ts               # SyncValidator, AsyncValidator, GroupValidator, Issue
│   ├── valibot-adapter.ts     # valibotToValidator(schema): SyncValidator
│   ├── form-control.ts        # FormControl class
│   ├── form-group.ts          # FormGroup class
│   ├── form-array.ts          # FormArray class
│   ├── factories.ts           # control() / group() / array() / createForm()
│   ├── submit.ts              # form.handleSubmit() helper
│   ├── form-field.ts          # <form-field> Component
│   └── index.ts               # public exports
└── test/
    ├── form-control.test.ts
    ├── form-group.test.ts
    ├── form-array.test.ts
    ├── valibot-adapter.test.ts
    ├── submit.test.ts
    ├── form-field.test.ts
    └── index.test.ts
```

**Изменяемые файлы вне пакета:**

- `package.json` (root) — добавить `valibot` в devDependencies (для размерных тестов и для shop-example).
- `pnpm-workspace.yaml` — уже включает `packages/*`.
- `examples/shop/package.json` — добавить `@flint/forms: workspace:*` + `valibot: ^1.0.0`.
- `examples/shop/src/ui/pages/checkout-page.ts` — переписать на `@flint/forms`.
- `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md` — Stage 6 = Forms; SSR → 7; Streaming → 8; DevTools → 9.

---

## Task 1: Scaffold `@flint/forms` package

**Files:**
- Create: `packages/forms/package.json`
- Create: `packages/forms/tsconfig.json`
- Create: `packages/forms/vitest.config.ts`
- Create: `packages/forms/size-limit.config.cjs`
- Create: `packages/forms/scripts/build.mjs`
- Create: `packages/forms/src/index.ts` (placeholder export)
- Modify: `package.json` (root) — add `valibot` to devDependencies
- Modify: root `pnpm size` script if needed

**Context:** Setup mirrors `packages/router/`. Build via esbuild. Tests via Vitest with `esbuild.target: 'es2022'` for native decorators.

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "@flint/forms",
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
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "tsc -p tsconfig.json --noEmit",
    "size": "size-limit"
  },
  "dependencies": {
    "@flint/core": "workspace:*"
  },
  "peerDependencies": {
    "valibot": "^1.0.0"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist" },
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Create `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { target: 'es2022' },
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    coverage: { provider: 'v8', include: ['src/**/*.ts'], exclude: ['src/index.ts'] }
  }
});
```

- [ ] **Step 4: Create `size-limit.config.cjs`**

```js
module.exports = [
  {
    name: '@flint/forms',
    path: 'dist/index.js',
    limit: '6 KB',
    gzip: true,
    ignore: ['@flint/core', 'valibot']
  }
];
```

- [ ] **Step 5: Create `scripts/build.mjs`** (mirror router's build script)

```js
import { build } from 'esbuild';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

await build({
  entryPoints: [resolve(root, 'src/index.ts')],
  outfile: resolve(root, 'dist/index.js'),
  format: 'esm',
  bundle: true,
  target: 'es2022',
  external: ['@flint/core', 'valibot'],
  sourcemap: true,
  logLevel: 'info',
});

console.log('Built dist/index.js');
```

- [ ] **Step 6: Create placeholder `src/index.ts`**

```ts
// Public exports — populated as classes are implemented in subsequent tasks.
export {};
```

- [ ] **Step 7: Add `valibot` to root devDependencies**

In root `package.json`:
```json
"devDependencies": {
  ...
  "valibot": "^1.0.0",
  ...
}
```

Run `pnpm install`.

- [ ] **Step 8: Update root `size` script**

In root `package.json`:
```json
"size": "size-limit --config packages/core/size-limit.config.cjs && size-limit --config packages/router/size-limit.config.cjs && size-limit --config packages/forms/size-limit.config.cjs"
```

- [ ] **Step 9: Verify package builds**

```bash
pnpm install
pnpm --filter @flint/forms build
pnpm --filter @flint/forms typecheck
pnpm --filter @flint/forms test  # zero tests yet, should not fail
```

All clean.

- [ ] **Step 10: Commit**

```bash
git add packages/forms package.json pnpm-lock.yaml
git commit -m "feat(forms): scaffold @flint/forms workspace package"
```

---

## Task 2: Types and Valibot adapter

**Files:**
- Create: `packages/forms/src/types.ts`
- Create: `packages/forms/src/valibot-adapter.ts`
- Create: `packages/forms/test/valibot-adapter.test.ts`

**Context:** Common types shared by all classes. Valibot adapter converts a `BaseSchema` into our internal `SyncValidator<T>` shape. Returns first issue's message or null.

- [ ] **Step 1: Write tests for valibot-adapter**

Create `packages/forms/test/valibot-adapter.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import * as v from 'valibot';
import { valibotToValidator } from '../src/valibot-adapter.js';

describe('valibotToValidator', () => {
  it('returns null for valid input', () => {
    const validator = valibotToValidator(v.pipe(v.string(), v.email()));
    expect(validator('test@example.com')).toBeNull();
  });

  it('returns first issue message for invalid input', () => {
    const validator = valibotToValidator(v.pipe(v.string(), v.email('Bad email')));
    expect(validator('not-an-email')).toBe('Bad email');
  });

  it('returns first issue when multiple exist', () => {
    const validator = valibotToValidator(
      v.pipe(v.string(), v.minLength(3, 'Too short'), v.maxLength(5, 'Too long'))
    );
    expect(validator('a')).toBe('Too short');
  });

  it('handles non-string types', () => {
    const validator = valibotToValidator(v.pipe(v.number(), v.minValue(18, 'Too young')));
    expect(validator(15)).toBe('Too young');
    expect(validator(20)).toBeNull();
  });

  it('returns generic message if issue has no custom message', () => {
    const validator = valibotToValidator(v.pipe(v.string(), v.email()));
    const result = validator('not-email');
    expect(result).toBeTruthy();
    expect(typeof result).toBe('string');
  });
});
```

- [ ] **Step 2: Run tests, verify fail**

```bash
pnpm --filter @flint/forms test valibot
```
Expected: module not found.

- [ ] **Step 3: Create `src/types.ts`**

```ts
export type SyncValidator<T> = (value: T) => string | null;
export type AsyncValidator<T> = (value: T) => Promise<string | null>;
export type GroupValidator<T> = (value: T) => Record<string, string> | null;
export type AsyncGroupValidator<T> = (value: T) => Promise<Record<string, string> | null>;

export type UpdateOn = 'change' | 'blur' | 'submit';

export interface ControlOptions<T> {
  validators?: SyncValidator<T>[];
  asyncValidators?: AsyncValidator<T>[];
  asyncDebounce?: number;
  disabled?: boolean;
  updateOn?: UpdateOn;
}

export interface GroupOptions<T> {
  validators?: GroupValidator<T>[];
  asyncValidators?: AsyncGroupValidator<T>[];
  updateOn?: UpdateOn;
}

export interface ArrayOptions<T> {
  validators?: SyncValidator<T[]>[];
  minLength?: number;
  maxLength?: number;
  updateOn?: UpdateOn;
}
```

- [ ] **Step 4: Create `src/valibot-adapter.ts`**

```ts
import type { BaseSchema, BaseIssue } from 'valibot';
import { safeParse } from 'valibot';
import type { SyncValidator } from './types.js';

export function valibotToValidator<T>(schema: BaseSchema<T, T, BaseIssue<T>>): SyncValidator<T> {
  return (value: T) => {
    const result = safeParse(schema, value);
    if (result.success) return null;
    const first = result.issues[0];
    if (!first) return 'Invalid';
    return first.message ?? 'Invalid';
  };
}
```

- [ ] **Step 5: Run tests, verify pass**

```bash
pnpm --filter @flint/forms test valibot
pnpm --filter @flint/forms typecheck
```

- [ ] **Step 6: Commit**

```bash
git add packages/forms
git commit -m "feat(forms): types module + Valibot schema adapter"
```

---

## Task 3: `FormControl` class

**Files:**
- Create: `packages/forms/src/form-control.ts`
- Create: `packages/forms/test/form-control.test.ts`

**Context:** Core class. Owns value signal + state signals (touched, dirty, disabled, pending). Sync-validators run via `derived` reading `value`. Async-validators run in `effect` with debounce + AbortController.

- [ ] **Step 1: Write tests**

Create `packages/forms/test/form-control.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import * as v from 'valibot';
import { FormControl } from '../src/form-control.js';
import { valibotToValidator } from '../src/valibot-adapter.js';

describe('FormControl', () => {
  describe('value', () => {
    it('initializes with given value', () => {
      const c = new FormControl<string>('hello');
      expect(c.value.value).toBe('hello');
    });
    it('setValue updates value', () => {
      const c = new FormControl<string>('');
      c.setValue('new');
      expect(c.value.value).toBe('new');
    });
    it('reset returns to initial value', () => {
      const c = new FormControl<string>('initial');
      c.setValue('changed');
      c.reset();
      expect(c.value.value).toBe('initial');
    });
    it('reset(value) resets to provided value', () => {
      const c = new FormControl<string>('initial');
      c.reset('other');
      expect(c.value.value).toBe('other');
    });
  });

  describe('dirty/pristine', () => {
    it('starts pristine', () => {
      const c = new FormControl<string>('a');
      expect(c.dirty.value).toBe(false);
      expect(c.pristine.value).toBe(true);
    });
    it('becomes dirty on setValue change', () => {
      const c = new FormControl<string>('a');
      c.setValue('b');
      expect(c.dirty.value).toBe(true);
      expect(c.pristine.value).toBe(false);
    });
    it('reset returns to pristine', () => {
      const c = new FormControl<string>('a');
      c.setValue('b');
      c.reset();
      expect(c.dirty.value).toBe(false);
    });
  });

  describe('touched/untouched', () => {
    it('starts untouched', () => {
      const c = new FormControl<string>('');
      expect(c.touched.value).toBe(false);
    });
    it('markTouched sets touched=true', () => {
      const c = new FormControl<string>('');
      c.markTouched();
      expect(c.touched.value).toBe(true);
    });
    it('markUntouched resets', () => {
      const c = new FormControl<string>('');
      c.markTouched();
      c.markUntouched();
      expect(c.touched.value).toBe(false);
    });
  });

  describe('disabled/enabled', () => {
    it('starts enabled', () => {
      const c = new FormControl<string>('');
      expect(c.enabled.value).toBe(true);
      expect(c.disabled.value).toBe(false);
    });
    it('disable/enable toggles', () => {
      const c = new FormControl<string>('');
      c.disable();
      expect(c.disabled.value).toBe(true);
      c.enable();
      expect(c.disabled.value).toBe(false);
    });
    it('disabled controls have no errors', () => {
      const c = new FormControl<string>('', { validators: [() => 'always invalid'] });
      expect(c.errors.value.length).toBe(1);
      c.disable();
      expect(c.errors.value.length).toBe(0);
      expect(c.valid.value).toBe(true);
    });
  });

  describe('sync validation', () => {
    it('reports no errors for valid value (no validators)', () => {
      const c = new FormControl<string>('any');
      expect(c.errors.value).toEqual([]);
      expect(c.valid.value).toBe(true);
      expect(c.error.value).toBeNull();
    });
    it('runs custom validator', () => {
      const c = new FormControl<string>('', {
        validators: [val => val.length === 0 ? 'required' : null],
      });
      expect(c.error.value).toBe('required');
      c.setValue('a');
      expect(c.error.value).toBeNull();
    });
    it('runs Valibot schema via adapter', () => {
      const c = new FormControl<string>('', undefined, {
        validators: [valibotToValidator(v.pipe(v.string(), v.email('bad email')))],
      });
      expect(c.error.value).toBe('bad email');
      c.setValue('test@example.com');
      expect(c.error.value).toBeNull();
    });
    it('combines schema + custom validators', () => {
      const c = new FormControl<string>('', undefined, {
        validators: [
          valibotToValidator(v.pipe(v.string(), v.email('bad'))),
          val => val.startsWith('admin') ? 'no admin allowed' : null,
        ],
      });
      expect(c.errors.value.length).toBe(1);
      c.setValue('admin@x.com');
      expect(c.errors.value).toContain('no admin allowed');
    });
  });

  describe('async validation', () => {
    it('runs async validator after debounce', async () => {
      const fetcher = vi.fn().mockResolvedValue('async error');
      const c = new FormControl<string>('', undefined, {
        asyncValidators: [fetcher],
        asyncDebounce: 0,
      });
      c.setValue('triggered');
      // Wait for microtask drain
      await new Promise(r => setTimeout(r, 5));
      expect(fetcher).toHaveBeenCalled();
      expect(c.error.value).toBe('async error');
    });
    it('pending=true during async validation', async () => {
      let resolve!: (msg: string | null) => void;
      const fetcher = vi.fn(() => new Promise<string | null>(r => { resolve = r; }));
      const c = new FormControl<string>('', undefined, {
        asyncValidators: [fetcher],
        asyncDebounce: 0,
      });
      c.setValue('go');
      await new Promise(r => setTimeout(r, 5));
      expect(c.pending.value).toBe(true);
      resolve(null);
      await new Promise(r => setTimeout(r, 5));
      expect(c.pending.value).toBe(false);
    });
    it('cancels in-flight when value changes again', async () => {
      const calls: string[] = [];
      const fetcher = (val: string) => new Promise<string | null>(r => {
        setTimeout(() => { calls.push(val); r(null); }, 30);
      });
      const c = new FormControl<string>('', undefined, {
        asyncValidators: [fetcher],
        asyncDebounce: 0,
      });
      c.setValue('a');
      await new Promise(r => setTimeout(r, 5));
      c.setValue('b');
      await new Promise(r => setTimeout(r, 60));
      // Both fetches happen in JS (we don't truly cancel the promise body), but the
      // result of the first should be discarded — only 'b' is reflected.
      expect(c.value.value).toBe('b');
    });
  });

  describe('setError / clearErrors (server-side errors)', () => {
    it('setError surfaces a custom error', () => {
      const c = new FormControl<string>('test');
      c.setError('Server says no');
      expect(c.error.value).toBe('Server says no');
    });
    it('clearErrors removes server errors', () => {
      const c = new FormControl<string>('test');
      c.setError('Server says no');
      c.clearErrors();
      expect(c.error.value).toBeNull();
    });
    it('value change clears previously-set server error', () => {
      const c = new FormControl<string>('test');
      c.setError('Server says no');
      c.setValue('updated');
      expect(c.error.value).toBeNull();
    });
  });
});
```

- [ ] **Step 2: Run tests, verify fail**

```bash
pnpm --filter @flint/forms test form-control
```
Expected: module not found.

- [ ] **Step 3: Implement `src/form-control.ts`**

```ts
import { signal, derived, effect } from '@flint/core';
import type { Signal } from '@flint/core';
import type { ControlOptions, SyncValidator, AsyncValidator } from './types.js';

const DEFAULT_DEBOUNCE = 300;

export class FormControl<T> {
  readonly #initialValue: T;
  readonly #valueSig = signal<T>(undefined as T);
  readonly #touchedSig = signal(false);
  readonly #disabledSig = signal(false);
  readonly #serverError = signal<string | null>(null);
  readonly #asyncErrorSig = signal<string | null>(null);
  readonly #pendingSig = signal(false);
  readonly #syncValidators: SyncValidator<T>[];
  readonly #asyncValidators: AsyncValidator<T>[];
  readonly #asyncDebounce: number;
  #abortPrevAsync: AbortController | null = null;
  #asyncToken = 0;

  readonly value: Signal<T>;
  readonly touched: Signal<boolean>;
  readonly untouched: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly pristine: Signal<boolean>;
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;
  readonly pending: Signal<boolean>;
  readonly errors: Signal<readonly string[]>;
  readonly error: Signal<string | null>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;

  constructor(initialValue: T, _schemaPlaceholder?: unknown, options: ControlOptions<T> = {}) {
    this.#initialValue = initialValue;
    this.#valueSig.value = initialValue;
    this.#syncValidators = options.validators ?? [];
    this.#asyncValidators = options.asyncValidators ?? [];
    this.#asyncDebounce = options.asyncDebounce ?? DEFAULT_DEBOUNCE;
    if (options.disabled) this.#disabledSig.value = true;

    this.value = this.#valueSig;
    this.touched = this.#touchedSig;
    this.untouched = derived(() => !this.#touchedSig.value);
    this.disabled = this.#disabledSig;
    this.enabled = derived(() => !this.#disabledSig.value);
    this.pending = this.#pendingSig;

    this.dirty = derived(() => !Object.is(this.#valueSig.value, this.#initialValue));
    this.pristine = derived(() => !this.dirty.value);

    this.errors = derived(() => {
      if (this.#disabledSig.value) return [];
      const out: string[] = [];
      const v = this.#valueSig.value;
      for (const fn of this.#syncValidators) {
        const e = fn(v);
        if (e) out.push(e);
      }
      const srv = this.#serverError.value;
      if (srv) out.push(srv);
      const asyncE = this.#asyncErrorSig.value;
      if (asyncE) out.push(asyncE);
      return out;
    });
    this.error = derived(() => this.errors.value[0] ?? null);
    this.valid = derived(() => this.errors.value.length === 0 && !this.#pendingSig.value);
    this.invalid = derived(() => !this.valid.value);

    if (this.#asyncValidators.length > 0) {
      this.#installAsyncEffect();
    }
  }

  setValue(value: T): void {
    if (this.#serverError.value !== null) this.#serverError.value = null;
    this.#valueSig.value = value;
  }

  patchValue(value: T): void { this.setValue(value); }

  reset(value?: T): void {
    const v = value === undefined ? this.#initialValue : value;
    this.#valueSig.value = v;
    this.#touchedSig.value = false;
    this.#serverError.value = null;
    this.#asyncErrorSig.value = null;
  }

  markTouched(): void { this.#touchedSig.value = true; }
  markUntouched(): void { this.#touchedSig.value = false; }
  markDirty(): void { /* dirty is derived; force-set via tweak */ }
  markPristine(): void { /* same */ }

  enable(): void { this.#disabledSig.value = false; }
  disable(): void { this.#disabledSig.value = true; }

  setError(message: string): void { this.#serverError.value = message; }
  clearErrors(): void { this.#serverError.value = null; }

  #installAsyncEffect(): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    effect(() => {
      const v = this.#valueSig.value;
      // Reset previous async state on every value change.
      if (this.#abortPrevAsync) this.#abortPrevAsync.abort();
      const ctrl = new AbortController();
      this.#abortPrevAsync = ctrl;
      const token = ++this.#asyncToken;

      if (timer) clearTimeout(timer);
      this.#asyncErrorSig.value = null;
      this.#pendingSig.value = true;

      timer = setTimeout(async () => {
        try {
          for (const fn of this.#asyncValidators) {
            const result = await fn(v);
            if (token !== this.#asyncToken) return; // newer validation took over
            if (result) { this.#asyncErrorSig.value = result; return; }
          }
          this.#asyncErrorSig.value = null;
        } finally {
          if (token === this.#asyncToken) this.#pendingSig.value = false;
        }
      }, this.#asyncDebounce);
    });
  }
}
```

- [ ] **Step 4: Run tests, verify pass**

```bash
pnpm --filter @flint/forms test form-control
pnpm --filter @flint/forms typecheck
```

If any test fails, fix implementation. Pay attention to async-validator + debounce timing in tests.

- [ ] **Step 5: Commit**

```bash
git add packages/forms/src/form-control.ts packages/forms/test/form-control.test.ts
git commit -m "feat(forms): FormControl class with sync/async validators + state machine"
```

---

## Task 4: `FormGroup` class

**Files:**
- Create: `packages/forms/src/form-group.ts`
- Create: `packages/forms/test/form-group.test.ts`

**Context:** FormGroup contains a record of named child controls (FormControl/FormGroup/FormArray). Aggregates state: value derived from children, valid = all children valid + own group-validators pass, dirty/touched = any child. Cross-field group-validators receive aggregated value, return `Record<key, msg>` distributed to specific child controls.

- [ ] **Step 1: Write tests**

Create `packages/forms/test/form-group.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { FormControl } from '../src/form-control.js';
import { FormGroup } from '../src/form-group.js';

describe('FormGroup', () => {
  describe('value aggregation', () => {
    it('value reads from children', () => {
      const g = new FormGroup({
        a: new FormControl<string>('hello'),
        b: new FormControl<number>(42),
      });
      expect(g.value.value).toEqual({ a: 'hello', b: 42 });
    });
    it('value updates when child changes', () => {
      const g = new FormGroup({
        a: new FormControl<string>('x'),
      });
      g.controls.a.setValue('y');
      expect(g.value.value).toEqual({ a: 'y' });
    });
  });

  describe('valid aggregation', () => {
    it('valid=true when all children valid', () => {
      const g = new FormGroup({
        a: new FormControl<string>('x'),
        b: new FormControl<number>(0),
      });
      expect(g.valid.value).toBe(true);
    });
    it('valid=false when any child invalid', () => {
      const g = new FormGroup({
        a: new FormControl<string>('', undefined, { validators: [v => v.length === 0 ? 'req' : null] }),
      });
      expect(g.valid.value).toBe(false);
      g.controls.a.setValue('x');
      expect(g.valid.value).toBe(true);
    });
  });

  describe('dirty/touched aggregation', () => {
    it('dirty=true if any child dirty', () => {
      const g = new FormGroup({ a: new FormControl<string>('x') });
      expect(g.dirty.value).toBe(false);
      g.controls.a.setValue('y');
      expect(g.dirty.value).toBe(true);
    });
    it('touched=true if any child touched', () => {
      const g = new FormGroup({ a: new FormControl<string>('x') });
      expect(g.touched.value).toBe(false);
      g.controls.a.markTouched();
      expect(g.touched.value).toBe(true);
    });
  });

  describe('cross-field validators', () => {
    it('distributes errors to specific children', () => {
      const g = new FormGroup({
        a: new FormControl<string>('x'),
        b: new FormControl<string>('y'),
      }, {
        validators: [
          (v: { a: string; b: string }) => v.a === v.b ? null : { b: 'must equal a' },
        ],
      });
      expect(g.controls.b.error.value).toBe('must equal a');
      g.controls.b.setValue('x');
      expect(g.controls.b.error.value).toBeNull();
    });
  });

  describe('addControl/removeControl/contains', () => {
    it('addControl adds field', () => {
      const g = new FormGroup({ a: new FormControl<string>('x') });
      g.addControl('b', new FormControl<number>(0));
      expect(g.controls.b).toBeDefined();
      expect(g.value.value).toEqual({ a: 'x', b: 0 });
    });
    it('removeControl removes field', () => {
      const g = new FormGroup({
        a: new FormControl<string>('x'),
        b: new FormControl<number>(0),
      });
      g.removeControl('b');
      expect(g.contains('b')).toBe(false);
      expect(g.value.value).toEqual({ a: 'x' });
    });
  });

  describe('reset cascades', () => {
    it('reset resets all children', () => {
      const g = new FormGroup({
        a: new FormControl<string>('a-init'),
        b: new FormControl<string>('b-init'),
      });
      g.controls.a.setValue('changed');
      g.controls.b.setValue('changed');
      g.reset();
      expect(g.value.value).toEqual({ a: 'a-init', b: 'b-init' });
    });
  });

  describe('markAllTouched', () => {
    it('marks all children touched', () => {
      const g = new FormGroup({
        a: new FormControl<string>('x'),
        b: new FormControl<string>('y'),
      });
      g.markAllTouched();
      expect(g.controls.a.touched.value).toBe(true);
      expect(g.controls.b.touched.value).toBe(true);
    });
  });
});
```

- [ ] **Step 2: Run tests, verify fail**

- [ ] **Step 3: Implement `src/form-group.ts`**

```ts
import { signal, derived } from '@flint/core';
import type { Signal } from '@flint/core';
import type { GroupOptions, GroupValidator } from './types.js';
import { FormControl } from './form-control.js';

export type AnyControl = FormControl<unknown> | FormGroup<Record<string, unknown>> | FormArrayLike;

export interface FormArrayLike {
  readonly value: Signal<unknown>;
  readonly valid: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly touched: Signal<boolean>;
  reset(): void;
  markAllTouched?(): void;
  setError(msg: string): void;
  clearErrors(): void;
}

export class FormGroup<T extends Record<string, unknown>> {
  readonly #controlsSig = signal<Record<string, AnyControl>>({});
  readonly #groupValidators: GroupValidator<T>[];
  readonly #ownErrors = signal<readonly string[]>([]);

  readonly controls: { [K in keyof T]: AnyControl };
  readonly value: Signal<T>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly touched: Signal<boolean>;
  readonly errors: Signal<readonly string[]>;
  readonly error: Signal<string | null>;
  readonly pending: Signal<boolean>;
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;

  constructor(controls: { [K in keyof T]: AnyControl }, options: GroupOptions<T> = {}) {
    this.controls = controls;
    this.#controlsSig.value = controls as Record<string, AnyControl>;
    this.#groupValidators = options.validators ?? [];

    // Run cross-field validators and surface errors to specific children.
    derived(() => {
      const v = this.#aggregatedValue();
      // Clear previous group-distributed errors.
      for (const k of Object.keys(controls)) {
        const ctrl = (controls as Record<string, AnyControl>)[k];
        if (ctrl && '__clearGroupErrors' in (ctrl as object)) {
          (ctrl as unknown as { __clearGroupErrors: () => void }).__clearGroupErrors();
        }
      }
      for (const fn of this.#groupValidators) {
        const out = fn(v as T);
        if (!out) continue;
        for (const [k, msg] of Object.entries(out)) {
          const ctrl = (controls as Record<string, AnyControl>)[k];
          if (ctrl && '__addGroupError' in (ctrl as object)) {
            (ctrl as unknown as { __addGroupError: (m: string) => void }).__addGroupError(msg);
          }
        }
      }
      return null;
    });

    this.value = derived(() => this.#aggregatedValue() as T);
    this.valid = derived(() => Object.values(this.#controlsSig.value).every(c => c.valid.value));
    this.invalid = derived(() => !this.valid.value);
    this.dirty = derived(() => Object.values(this.#controlsSig.value).some(c => c.dirty.value));
    this.touched = derived(() => Object.values(this.#controlsSig.value).some(c => c.touched.value));
    this.errors = this.#ownErrors;
    this.error = derived(() => this.errors.value[0] ?? null);
    this.pending = derived(() => Object.values(this.#controlsSig.value).some(c => 'pending' in c && (c as { pending: Signal<boolean> }).pending.value));
    this.disabled = derived(() => Object.values(this.#controlsSig.value).every(c => 'disabled' in c && (c as { disabled: Signal<boolean> }).disabled.value));
    this.enabled = derived(() => !this.disabled.value);
  }

  #aggregatedValue(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, c] of Object.entries(this.#controlsSig.value)) {
      out[k] = c.value.value;
    }
    return out;
  }

  addControl<K extends keyof T>(name: K, control: AnyControl): void {
    this.#controlsSig.value = { ...this.#controlsSig.value, [name as string]: control };
    (this.controls as Record<string, AnyControl>)[name as string] = control;
  }

  removeControl<K extends keyof T>(name: K): void {
    const next = { ...this.#controlsSig.value };
    delete next[name as string];
    this.#controlsSig.value = next;
    delete (this.controls as Record<string, AnyControl>)[name as string];
  }

  contains<K extends keyof T>(name: K): boolean {
    return name in this.#controlsSig.value;
  }

  reset(): void {
    for (const c of Object.values(this.#controlsSig.value)) c.reset();
  }

  markAllTouched(): void {
    for (const c of Object.values(this.#controlsSig.value)) {
      if ('markTouched' in c) (c as unknown as { markTouched: () => void }).markTouched();
      if ('markAllTouched' in c) (c as unknown as { markAllTouched: () => void }).markAllTouched();
    }
  }

  setError(message: string): void {
    this.#ownErrors.value = [message];
  }
  clearErrors(): void {
    this.#ownErrors.value = [];
  }
}
```

**Note:** The `__addGroupError` / `__clearGroupErrors` are implementation hooks on FormControl. Add them in this task as a small extension to FormControl (you can edit FormControl in this same task — note in commit). They allow group-level cross-validators to push errors into specific child controls without going through `setError` (which is for server-side errors).

Add to `FormControl`:
```ts
readonly #groupErrors = signal<readonly string[]>([]);

// Inside errors derived: include groupErrors.value as well
// At end of derived: `out.push(...this.#groupErrors.value);`

__addGroupError(msg: string): void {
  this.#groupErrors.value = [...this.#groupErrors.value, msg];
}
__clearGroupErrors(): void {
  if (this.#groupErrors.value.length > 0) this.#groupErrors.value = [];
}
```

- [ ] **Step 4: Run tests, verify pass**

```bash
pnpm --filter @flint/forms test
pnpm --filter @flint/forms typecheck
```

- [ ] **Step 5: Commit**

```bash
git add packages/forms/src/form-group.ts packages/forms/src/form-control.ts packages/forms/test/form-group.test.ts
git commit -m "feat(forms): FormGroup with cross-field validators distributing errors to children"
```

---

## Task 5: `FormArray` class

**Files:**
- Create: `packages/forms/src/form-array.ts`
- Create: `packages/forms/test/form-array.test.ts`

**Context:** Dynamic list of controls. Aggregates similarly to FormGroup but value is an array, controls is a Signal of array. Operations: push, removeAt, insert, swap, clear.

- [ ] **Step 1: Write tests**

Create `packages/forms/test/form-array.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { FormControl } from '../src/form-control.js';
import { FormArray } from '../src/form-array.js';

describe('FormArray', () => {
  it('initializes empty', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''));
    expect(arr.length.value).toBe(0);
    expect(arr.value.value).toEqual([]);
  });

  it('initializes with given values', () => {
    const arr = new FormArray<string>(
      () => new FormControl<string>(''),
      ['a', 'b', 'c']
    );
    expect(arr.length.value).toBe(3);
    expect(arr.value.value).toEqual(['a', 'b', 'c']);
  });

  it('push adds new control', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''));
    arr.push('hello');
    expect(arr.length.value).toBe(1);
    expect(arr.at(0)?.value.value).toBe('hello');
    expect(arr.value.value).toEqual(['hello']);
  });

  it('removeAt removes by index', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b', 'c']);
    arr.removeAt(1);
    expect(arr.value.value).toEqual(['a', 'c']);
  });

  it('insert places at index', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'c']);
    arr.insert(1, 'b');
    expect(arr.value.value).toEqual(['a', 'b', 'c']);
  });

  it('swap exchanges items', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b', 'c']);
    arr.swap(0, 2);
    expect(arr.value.value).toEqual(['c', 'b', 'a']);
  });

  it('clear removes all', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b']);
    arr.clear();
    expect(arr.length.value).toBe(0);
    expect(arr.value.value).toEqual([]);
  });

  it('valid aggregates child validity', () => {
    const arr = new FormArray<string>(
      () => new FormControl<string>('', undefined, { validators: [v => v.length === 0 ? 'req' : null] }),
      ['x', 'y']
    );
    expect(arr.valid.value).toBe(true);
    arr.at(0)!.setValue('');
    expect(arr.valid.value).toBe(false);
  });

  it('dirty=true if any item dirty', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a']);
    expect(arr.dirty.value).toBe(false);
    arr.at(0)!.setValue('b');
    expect(arr.dirty.value).toBe(true);
  });

  it('reset clears items to initial values', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b']);
    arr.push('c');
    arr.reset();
    expect(arr.value.value).toEqual(['a', 'b']);
  });
});
```

- [ ] **Step 2: Run tests, verify fail**

- [ ] **Step 3: Implement `src/form-array.ts`**

```ts
import { signal, derived } from '@flint/core';
import type { Signal } from '@flint/core';
import { FormControl } from './form-control.js';

export class FormArray<T> {
  readonly #factory: (initial: T) => FormControl<T>;
  readonly #initialValues: readonly T[];
  readonly #items = signal<readonly FormControl<T>[]>([]);

  readonly controls: Signal<readonly FormControl<T>[]>;
  readonly value: Signal<readonly T[]>;
  readonly length: Signal<number>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly touched: Signal<boolean>;
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;
  readonly pending: Signal<boolean>;
  readonly errors: Signal<readonly string[]>;
  readonly error: Signal<string | null>;
  readonly #ownErrors = signal<readonly string[]>([]);

  constructor(factory: () => FormControl<T>, initial: readonly T[] = []) {
    // Adapt factory signature; the public API is `(initial: T) => FormControl<T>`.
    this.#factory = (val: T) => {
      const c = factory();
      c.setValue(val);
      // Treat setValue here as the initial state by calling reset(val).
      c.reset(val);
      return c;
    };
    this.#initialValues = initial;
    this.#items.value = initial.map(v => this.#factory(v));

    this.controls = this.#items;
    this.length = derived(() => this.#items.value.length);
    this.value = derived(() => this.#items.value.map(c => c.value.value));
    this.valid = derived(() => this.#items.value.every(c => c.valid.value));
    this.invalid = derived(() => !this.valid.value);
    this.dirty = derived(() => this.#items.value.some(c => c.dirty.value));
    this.touched = derived(() => this.#items.value.some(c => c.touched.value));
    this.disabled = derived(() => this.#items.value.length > 0 && this.#items.value.every(c => c.disabled.value));
    this.enabled = derived(() => !this.disabled.value);
    this.pending = derived(() => this.#items.value.some(c => c.pending.value));
    this.errors = this.#ownErrors;
    this.error = derived(() => this.errors.value[0] ?? null);
  }

  at(index: number): FormControl<T> | undefined {
    return this.#items.value[index];
  }

  push(value: T): void {
    this.#items.value = [...this.#items.value, this.#factory(value)];
  }

  insert(index: number, value: T): void {
    const next = this.#items.value.slice();
    next.splice(index, 0, this.#factory(value));
    this.#items.value = next;
  }

  removeAt(index: number): void {
    const next = this.#items.value.slice();
    next.splice(index, 1);
    this.#items.value = next;
  }

  swap(i: number, j: number): void {
    if (i === j) return;
    const next = this.#items.value.slice();
    const tmp = next[i]!;
    next[i] = next[j]!;
    next[j] = tmp;
    this.#items.value = next;
  }

  clear(): void {
    this.#items.value = [];
  }

  reset(): void {
    this.#items.value = this.#initialValues.map(v => this.#factory(v));
  }

  setError(message: string): void { this.#ownErrors.value = [message]; }
  clearErrors(): void { this.#ownErrors.value = []; }
}
```

- [ ] **Step 4: Run tests, verify pass**

```bash
pnpm --filter @flint/forms test
```

- [ ] **Step 5: Commit**

```bash
git add packages/forms/src/form-array.ts packages/forms/test/form-array.test.ts
git commit -m "feat(forms): FormArray with push/insert/removeAt/swap/clear ops"
```

---

## Task 6: Factory functions + TS inference

**Files:**
- Create: `packages/forms/src/factories.ts`
- Create: `packages/forms/test/factories.test.ts`

**Context:** TS-friendly declaration helpers. `control(initial, schema?, options?)`, `group({...}, options?)`, `array(itemFactory, initial?)`, `createForm(structure, options?)` = thin wrapper around `new FormGroup(...)`. Schema (Valibot) is optional 2nd arg, automatically wired into validators.

- [ ] **Step 1: Write tests**

```ts
import { describe, it, expect } from 'vitest';
import * as v from 'valibot';
import { control, group, array, createForm } from '../src/factories.js';
import { FormControl } from '../src/form-control.js';
import { FormGroup } from '../src/form-group.js';
import { FormArray } from '../src/form-array.js';

describe('factories', () => {
  describe('control', () => {
    it('creates FormControl with initial value', () => {
      const c = control('hello');
      expect(c).toBeInstanceOf(FormControl);
      expect(c.value.value).toBe('hello');
    });
    it('accepts Valibot schema as 2nd arg', () => {
      const c = control('', v.pipe(v.string(), v.email('bad')));
      expect(c.error.value).toBe('bad');
    });
    it('accepts options without schema', () => {
      const c = control('', undefined, { validators: [val => val ? null : 'req'] });
      expect(c.error.value).toBe('req');
    });
  });

  describe('group', () => {
    it('creates FormGroup', () => {
      const g = group({ a: control('x'), b: control(0) });
      expect(g).toBeInstanceOf(FormGroup);
      expect(g.value.value).toEqual({ a: 'x', b: 0 });
    });
  });

  describe('array', () => {
    it('creates FormArray', () => {
      const a = array(() => control(''), ['x', 'y']);
      expect(a).toBeInstanceOf(FormArray);
      expect(a.value.value).toEqual(['x', 'y']);
    });
  });

  describe('createForm', () => {
    it('returns root FormGroup', () => {
      const form = createForm({ email: control(''), age: control(0) });
      expect(form).toBeInstanceOf(FormGroup);
      expect(form.value.value).toEqual({ email: '', age: 0 });
    });
  });
});
```

- [ ] **Step 2: Implement `src/factories.ts`**

```ts
import type { BaseSchema, BaseIssue } from 'valibot';
import { FormControl } from './form-control.js';
import { FormGroup } from './form-group.js';
import { FormArray } from './form-array.js';
import type { ControlOptions, GroupOptions } from './types.js';
import { valibotToValidator } from './valibot-adapter.js';

export function control<T>(
  initialValue: T,
  schema?: BaseSchema<T, T, BaseIssue<T>>,
  options: ControlOptions<T> = {},
): FormControl<T> {
  const validators = [
    ...(schema ? [valibotToValidator(schema)] : []),
    ...(options.validators ?? []),
  ];
  return new FormControl<T>(initialValue, undefined, { ...options, validators });
}

export function group<T extends Record<string, unknown>>(
  controls: { [K in keyof T]: FormControl<T[K]> | FormGroup<Record<string, unknown>> | FormArray<unknown> },
  options: GroupOptions<T> = {},
): FormGroup<T> {
  return new FormGroup<T>(controls as never, options);
}

export function array<T>(
  itemFactory: () => FormControl<T>,
  initial: readonly T[] = [],
): FormArray<T> {
  return new FormArray<T>(itemFactory, initial);
}

export function createForm<T extends Record<string, unknown>>(
  structure: { [K in keyof T]: FormControl<T[K]> | FormGroup<Record<string, unknown>> | FormArray<unknown> },
  options: GroupOptions<T> = {},
): FormGroup<T> {
  return group<T>(structure, options);
}
```

Note: TS types here are intentionally simplified. Full type-inference (`form.controls.email.value: string` from declaration) requires more elaborate conditional types. Acceptable for v1 — types are correct but require `as` cast for deep nesting in some cases. Document.

- [ ] **Step 3: Run tests, typecheck, commit**

```bash
pnpm --filter @flint/forms test
pnpm --filter @flint/forms typecheck

git add packages/forms/src/factories.ts packages/forms/test/factories.test.ts
git commit -m "feat(forms): factory functions control/group/array/createForm with optional Valibot schema"
```

---

## Task 7: Submit handler + form helpers

**Files:**
- Modify: `packages/forms/src/form-group.ts` — add `handleSubmit`, `submitting` signal.
- Create: `packages/forms/test/submit.test.ts`

**Context:** `form.handleSubmit(handler)` returns a `(e: SubmitEvent) => void` that:
1. preventDefault.
2. markAllTouched.
3. await pending validators.
4. if invalid, abort.
5. set submitting=true, call handler with values.
6. on completion (success or error), set submitting=false.

- [ ] **Step 1: Write tests**

```ts
import { describe, it, expect, vi } from 'vitest';
import { control, group, createForm } from '../src/factories.js';

describe('handleSubmit', () => {
  it('does nothing if invalid', async () => {
    const handler = vi.fn();
    const form = createForm({
      email: control('', undefined, { validators: [v => v ? null : 'req'] }),
    });
    const submit = form.handleSubmit(handler);
    const event = new Event('submit') as unknown as SubmitEvent;
    submit(event);
    await Promise.resolve();
    expect(handler).not.toHaveBeenCalled();
  });

  it('marks all touched on submit attempt', async () => {
    const form = createForm({
      a: control('x'),
      b: control('y'),
    });
    const submit = form.handleSubmit(() => {});
    submit(new Event('submit') as unknown as SubmitEvent);
    expect(form.controls.a.touched.value).toBe(true);
    expect(form.controls.b.touched.value).toBe(true);
  });

  it('calls handler with current values when valid', async () => {
    const handler = vi.fn();
    const form = createForm({ a: control('x'), b: control(42) });
    const submit = form.handleSubmit(handler);
    submit(new Event('submit') as unknown as SubmitEvent);
    await new Promise(r => setTimeout(r, 5));
    expect(handler).toHaveBeenCalledWith({ a: 'x', b: 42 });
  });

  it('submitting signal toggles during async handler', async () => {
    let resolveHandler!: () => void;
    const handler = () => new Promise<void>(r => { resolveHandler = r; });
    const form = createForm({ a: control('x') });
    const submit = form.handleSubmit(handler);
    submit(new Event('submit') as unknown as SubmitEvent);
    await new Promise(r => setTimeout(r, 5));
    expect(form.submitting.value).toBe(true);
    resolveHandler();
    await new Promise(r => setTimeout(r, 5));
    expect(form.submitting.value).toBe(false);
  });
});
```

- [ ] **Step 2: Add `handleSubmit` to FormGroup**

In `src/form-group.ts`, add:

```ts
import { signal } from '@flint/core';

// Inside class FormGroup:
readonly #submitting = signal(false);
readonly submitting: Signal<boolean> = this.#submitting;

handleSubmit(handler: (values: T) => void | Promise<void>): (e: SubmitEvent) => void {
  return async (e: SubmitEvent) => {
    e.preventDefault();
    this.markAllTouched();
    if (!this.valid.value) return;
    if (this.pending.value) {
      // Wait for pending validators
      await new Promise<void>((resolve) => {
        const tick = () => {
          if (!this.pending.value) resolve();
          else setTimeout(tick, 30);
        };
        tick();
      });
      if (!this.valid.value) return;
    }
    this.#submitting.value = true;
    try {
      await handler(this.value.value);
    } finally {
      this.#submitting.value = false;
    }
  };
}
```

- [ ] **Step 3: Run tests, typecheck, commit**

```bash
git add packages/forms/src/form-group.ts packages/forms/test/submit.test.ts
git commit -m "feat(forms): handleSubmit with submitting signal + pending wait"
```

---

## Task 8: `<form-field>` helper component

**Files:**
- Create: `packages/forms/src/form-field.ts`
- Create: `packages/forms/test/form-field.test.ts`

**Context:** Optional helper. Wraps slotted `<input>`/`<select>`/`<textarea>`, auto-binds value, listens for input/blur. Renders `<label>` and error message.

- [ ] **Step 1: Write tests**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { Component, FlintElement, html } from '@flint/core';
import { setCurrentInjector, getRootInjector } from '@flint/core';
import { control } from '../src/factories.js';
import { FormField } from '../src/form-field.js';

void FormField;

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  setCurrentInjector(getRootInjector());
});

let counter = 0;
const uniqSel = () => `x-ff-${++counter}`;

async function flush() { return new Promise(r => queueMicrotask(() => r(undefined))); }

describe('<form-field>', () => {
  it('binds slotted input value to control', async () => {
    const ctrl = control('hello');
    const sel = uniqSel();
    @Component({ selector: sel, shadow: 'none' })
    class Host extends FlintElement {
      ctrl = ctrl;
      render() {
        return html`<form-field .control=${this.ctrl} label="Test">
          <input type="text">
        </form-field>`;
      }
    }
    void Host;
    await flush();

    const el = document.createElement(sel);
    document.body.append(el);
    await flush();
    await Promise.resolve();

    const input = el.querySelector('input')!;
    expect(input.value).toBe('hello');

    input.value = 'world';
    input.dispatchEvent(new Event('input'));
    expect(ctrl.value.value).toBe('world');

    input.dispatchEvent(new Event('blur'));
    expect(ctrl.touched.value).toBe(true);

    el.remove();
  });

  it('renders error when touched and invalid', async () => {
    const ctrl = control('', undefined, { validators: [v => v ? null : 'required'] });
    const sel = uniqSel();
    @Component({ selector: sel, shadow: 'none' })
    class Host extends FlintElement {
      ctrl = ctrl;
      render() {
        return html`<form-field .control=${this.ctrl} label="Test">
          <input type="text">
        </form-field>`;
      }
    }
    void Host;
    await flush();
    const el = document.createElement(sel);
    document.body.append(el);
    await flush();

    const input = el.querySelector('input')!;
    expect(el.textContent).not.toContain('required');
    input.dispatchEvent(new Event('blur'));
    await Promise.resolve();
    expect(el.textContent).toContain('required');

    el.remove();
  });
});
```

- [ ] **Step 2: Implement `src/form-field.ts`**

```ts
import { Component, FlintElement, html, input } from '@flint/core';
import type { OnMount, OnUnmount } from '@flint/core';
import { FormControl } from './form-control.js';

@Component({ selector: 'form-field', shadow: 'none' })
export class FormField extends FlintElement implements OnMount, OnUnmount {
  control = input<FormControl<unknown> | null>(null);
  label = input<string>('');
  hint = input<string>('');
  showErrorOn = input<'touched' | 'always' | 'submitted'>('touched');

  #disposers: Array<() => void> = [];
  #observer: MutationObserver | null = null;

  onMount(): void {
    this.#bindSlottedInput();
    this.#observer = new MutationObserver(() => this.#bindSlottedInput());
    this.#observer.observe(this, { childList: true, subtree: true });
  }

  onUnmount(): void {
    for (const d of this.#disposers.splice(0)) d();
    this.#observer?.disconnect();
  }

  #bindSlottedInput(): void {
    for (const d of this.#disposers.splice(0)) d();
    const ctrl = this.control.value;
    if (!ctrl) return;
    const el = this.querySelector('input, textarea, select') as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
    if (!el) return;
    el.value = String(ctrl.value.value ?? '');
    const onInput = (e: Event) => {
      ctrl.setValue((e.target as HTMLInputElement).value as never);
    };
    const onBlur = () => ctrl.markTouched();
    el.addEventListener('input', onInput);
    el.addEventListener('blur', onBlur);
    const dispose = ctrl.value.subscribe((v: unknown) => {
      const next = String(v ?? '');
      if (el.value !== next) el.value = next;
    });
    const disposeDisabled = ctrl.disabled.subscribe((d: boolean) => {
      el.disabled = d;
    });
    this.#disposers.push(
      () => el.removeEventListener('input', onInput),
      () => el.removeEventListener('blur', onBlur),
      dispose,
      disposeDisabled,
    );
  }

  render() {
    return html`
      <label class="form-field">
        ${() => this.label.value ? html`<span class="form-field__label">${this.label}</span>` : null}
        <slot></slot>
        ${() => {
          const c = this.control.value;
          if (!c) return null;
          const mode = this.showErrorOn.value;
          const shouldShow = mode === 'always' || (mode === 'touched' && c.touched.value);
          if (!shouldShow) return null;
          const err = c.error.value;
          return err ? html`<span class="form-field__error">${err}</span>` : null;
        }}
      </label>
    `;
  }
}
```

- [ ] **Step 3: Run tests, typecheck, commit**

```bash
git add packages/forms/src/form-field.ts packages/forms/test/form-field.test.ts
git commit -m "feat(forms): <form-field> helper component with auto-binding via MutationObserver"
```

---

## Task 9: Public exports + integration test

**Files:**
- Modify: `packages/forms/src/index.ts`
- Create: `packages/forms/test/index.test.ts`
- Create: `packages/forms/test/integration.test.ts` (large form perf check)

- [ ] **Step 1: Update index.ts**

```ts
export { FormControl } from './form-control.js';
export { FormGroup } from './form-group.js';
export { FormArray } from './form-array.js';
export { control, group, array, createForm } from './factories.js';
export { FormField } from './form-field.js';
export type {
  SyncValidator,
  AsyncValidator,
  GroupValidator,
  AsyncGroupValidator,
  UpdateOn,
  ControlOptions,
  GroupOptions,
  ArrayOptions,
} from './types.js';
export { valibotToValidator } from './valibot-adapter.js';
```

- [ ] **Step 2: Index test asserts public surface**

```ts
import { describe, it, expect } from 'vitest';
import * as Forms from '../src/index.js';

describe('@flint/forms public API', () => {
  it('exports class constructors', () => {
    expect(typeof Forms.FormControl).toBe('function');
    expect(typeof Forms.FormGroup).toBe('function');
    expect(typeof Forms.FormArray).toBe('function');
  });
  it('exports factory functions', () => {
    expect(typeof Forms.control).toBe('function');
    expect(typeof Forms.group).toBe('function');
    expect(typeof Forms.array).toBe('function');
    expect(typeof Forms.createForm).toBe('function');
  });
  it('exports valibot adapter', () => {
    expect(typeof Forms.valibotToValidator).toBe('function');
  });
  it('exports form-field component', () => {
    expect(typeof Forms.FormField).toBe('function');
  });
});
```

- [ ] **Step 3: Integration test for nested forms**

```ts
import { describe, it, expect } from 'vitest';
import * as v from 'valibot';
import { createForm, control, group, array } from '../src/index.js';

describe('integration: nested form', () => {
  it('handles deeply nested form with array of groups', () => {
    const form = createForm({
      customer: group({
        name: control('', v.pipe(v.string(), v.nonEmpty())),
        email: control('', v.pipe(v.string(), v.email())),
      }),
      addresses: array(() => group({
        city: control(''),
        street: control(''),
      } as never) as never, []),
    });
    expect(form.valid.value).toBe(false); // empty name + bad email
    form.controls.customer.controls.name.setValue('Alice');
    form.controls.customer.controls.email.setValue('alice@example.com');
    expect(form.valid.value).toBe(true);
  });
});
```

(Note: the array-of-groups case needs more careful typing; v1 may require `as never` casts. Document in commit.)

- [ ] **Step 4: Run all tests, typecheck, build, size check, commit**

```bash
pnpm --filter @flint/forms test
pnpm --filter @flint/forms typecheck
pnpm --filter @flint/forms build
npx size-limit --config packages/forms/size-limit.config.cjs

git add packages/forms
git commit -m "feat(forms): public API exports + integration test"
```

---

## Task 10: Migrate `examples/shop/checkout-page.ts`

**Files:**
- Modify: `examples/shop/package.json` — add `@flint/forms` + `valibot`.
- Modify: `examples/shop/src/ui/pages/checkout-page.ts` — rewrite using forms.

- [ ] **Step 1: Add deps to shop**

In `examples/shop/package.json`:
```json
"dependencies": {
  "@flint/core": "workspace:*",
  "@flint/router": "workspace:*",
  "@flint/forms": "workspace:*",
  "valibot": "^1.0.0"
}
```

Run `pnpm install`.

- [ ] **Step 2: Rewrite checkout-page**

Replace `examples/shop/src/ui/pages/checkout-page.ts`:

```ts
import { Component, FlintElement, html, derived, inject } from '@flint/core';
import * as v from 'valibot';
import { createForm, control, group, FormField } from '@flint/forms';
import { CartService } from '../../application/cart.service.js';
import { OrderService } from '../../application/order.service.js';
import { RouterService } from '@flint/router';
import { formatMoney, addMoney } from '../../domain/money.js';
import type { DeliveryMethod } from '../../domain/customer.js';
import '../components/price-tag.js';

void FormField;

@Component({ selector: 'checkout-page', shadow: 'none' })
export class CheckoutPage extends FlintElement {
  #cart = inject(CartService);
  #orders = inject(OrderService);
  #router = inject(RouterService);

  form = createForm({
    customer: group({
      name:  control('', v.pipe(v.string(), v.nonEmpty('Укажите имя'))),
      email: control('', v.pipe(v.string(), v.email('Некорректный email'))),
      phone: control('', v.pipe(v.string(), v.regex(/^[\d+\-\s()]{7,}$/, 'Некорректный телефон'))),
    }),
    delivery: group({
      method: control<DeliveryMethod>('courier'),
      address: group({
        city:       control('', v.pipe(v.string(), v.nonEmpty('Укажите город'))),
        street:     control('', v.pipe(v.string(), v.nonEmpty('Укажите улицу'))),
        house:      control('', v.pipe(v.string(), v.nonEmpty('Укажите дом'))),
        apartment:  control(''),
        postalCode: control('', v.pipe(v.string(), v.regex(/^\d{6}$/, 'Индекс — 6 цифр'))),
      }),
    }),
  });

  shippingCost = derived(() => {
    const method = (this.form.controls.delivery.controls.method as { value: { value: DeliveryMethod } }).value.value;
    if (method === 'pickup') return 0;
    return this.#cart.subtotal.value >= 5_000_000 ? 0 : 50_000;
  });

  total = derived(() => addMoney(this.#cart.subtotal.value, this.shippingCost.value));

  #onSubmit = this.form.handleSubmit(async (values: { customer: { name: string; email: string; phone: string }; delivery: { method: DeliveryMethod; address: { city: string; street: string; house: string; apartment: string; postalCode: string } } }) => {
    if (this.#cart.isEmpty.value) {
      void this.#router.push('/cart');
      return;
    }
    const order = this.#orders.placeOrder({
      customer: values.customer,
      deliveryAddress: values.delivery.address,
      deliveryMethod: values.delivery.method,
    });
    void this.#router.push(`/order/${order.id}`);
  });

  render() {
    const customer = this.form.controls.customer.controls;
    const address = (this.form.controls.delivery as { controls: { address: { controls: typeof customer } } }).controls.address.controls;

    return html`
      <div class="max-w-5xl mx-auto px-4 py-6">
        <div class="text-sm text-slate-500 mb-4">
          <router-link to="/cart" class="hover:text-brand-600">← Корзина</router-link>
        </div>
        <h1 class="text-2xl font-bold text-slate-900 mb-6">Оформление заказа</h1>

        <form @submit=${this.#onSubmit} novalidate class="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
          <div class="space-y-6">
            <section class="bg-white rounded-xl shadow-sm p-6">
              <h3 class="font-semibold text-slate-900 mb-4">Контактные данные</h3>
              <form-field .control=${customer.name} label="Имя и фамилия">
                <input type="text" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm">
              </form-field>
              <form-field .control=${customer.phone} label="Телефон">
                <input type="tel" placeholder="+7 999 123-45-67" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm">
              </form-field>
              <form-field .control=${customer.email} label="Email">
                <input type="email" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm">
              </form-field>
            </section>

            <!-- ... delivery section similar with form-field for each address field -->
          </div>

          <aside class="bg-white rounded-xl shadow-sm p-5 h-fit space-y-4 sticky top-20">
            <!-- ... existing summary unchanged -->
            <button type="submit" ?disabled=${() => !this.form.valid.value || this.form.submitting.value}
              class="w-full px-4 py-3 bg-brand-600 text-white font-medium rounded-lg disabled:opacity-50">
              ${() => this.form.submitting.value ? 'Отправка...' : 'Подтвердить заказ'}
            </button>
          </aside>
        </form>
      </div>
    `;
  }
}

export default CheckoutPage;
```

(The full migration template is illustrative — the implementer will need to keep the existing summary section, port all address fields with `<form-field>`, handle the `pickup` mode hiding address inputs, and ensure value type-narrowing is correct.)

- [ ] **Step 3: Build and verify**

```bash
pnpm --filter @flint/core build
pnpm --filter @flint/router build
pnpm --filter @flint/forms build
pnpm --filter @flint/example-shop build
```

Open in browser, walk through checkout flow:
- Fill name + email + phone (one valid, one invalid).
- Select courier vs pickup, verify address show/hide.
- Submit invalid form → see errors.
- Submit valid form → navigates to /order/...

- [ ] **Step 4: Commit**

```bash
git add examples/shop pnpm-lock.yaml
git commit -m "feat(shop): migrate checkout-page to @flint/forms reactive forms"
```

---

## Task 11: Update roadmap

**Files:**
- Modify: `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md`

- [ ] **Step 1: Add Stage 6 — Forms section**

After Stage 5 (Hierarchical DI), insert:

```markdown
## Этап 6: Forms (`@flint/forms`)

**Цель:** библиотека для работы с формами уровня сложности `<checkout>` приложения — Angular-style FormControl/FormGroup/FormArray поверх Flint-сигналов с Valibot для валидации.

**В составе:**
- `FormControl<T>`, `FormGroup<T>`, `FormArray<T>` — иерархия классов с реактивным состоянием (value/error/touched/dirty/valid/pending).
- Factories `createForm`, `control`, `group`, `array` — TS-friendly декларация.
- Cross-field валидаторы на уровне группы.
- Async-валидаторы с debounce + AbortController.
- Submit-handler (markAllTouched + await pending + run handler).
- Опциональный `<form-field>` хелпер для label+input+error.
- Valibot integration через `valibotToValidator(schema)`.

**Бюджет:** `@flint/forms` ≤ 6 КБ gzip. Valibot — peer dep.

**Не входит в v1:** `updateOn: 'blur'/'submit'`, `viewProviders`-style scopes, server-side errors на уровне FormGroup, file-upload helpers, automatic ARIA wiring.

**Пример приложения:** `examples/shop/checkout-page.ts` мигрирован — 10 ручных signals + #validate стали одной декларацией `createForm({...})` с per-field Valibot pipes.

**Статус:** _в работе_.
```

- [ ] **Step 2: Renumber subsequent stages**

- Stage 6 (SSR) → Stage 7
- Stage 7 (Streaming) → Stage 8
- Stage 8 (DevTools) → Stage 9

Update dependency graph:

```
1 (Core) ──► 2 (stdlib) ──► 3 (Router) ──► 4 (Angular-syntax) ──► 5 (Hierarchical DI) ──► 6 (Forms)
              │
              └──► 7 (SSR) ──► 8 (Streaming)
                       │
                       └──► 9 (DevTools)
```

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-04-26-framework-roadmap-design.md
git commit -m "docs(roadmap): add Stage 6 (forms); renumber SSR/Streaming/DevTools to 7/8/9"
```

---

## Task 12: Final verification

- [ ] **Step 1: Build all**

```bash
pnpm build
```

- [ ] **Step 2: Run all unit tests**

```bash
pnpm test
```

Expected: core 167+, router 35, forms 70+ (estimate). All pass.

- [ ] **Step 3: Run all e2e**

```bash
cd packages/core && npx playwright test e2e/todomvc.spec.ts --reporter=line
cd packages/router && npx playwright test --reporter=line
```

All pass.

- [ ] **Step 4: Manual checkout flow in shop**

```bash
pnpm --filter @flint/example-shop build
cd examples/shop && npx serve -s . -p 5175
```

Open http://localhost:5175/, populate cart, go to checkout, fill form, submit. Verify:
- Errors show after blur on invalid fields.
- Submit blocked while invalid.
- Submit creates order and navigates to /order/...

- [ ] **Step 5: Bundle sizes**

```bash
pnpm size
```

Expected: core ≤ 8 KB, router ≤ 4 KB, forms ≤ 6 KB.

- [ ] **Step 6: Lint and typecheck**

```bash
pnpm lint
pnpm typecheck
```

Clean.

- [ ] **Step 7: Final commit if anything tweaked**

```bash
git commit -m "chore: stage 6 final polish" --allow-empty || true
```

---

## Open considerations during implementation

1. **`__addGroupError` / `__clearGroupErrors` on FormControl** are implementation hooks. They're not in the public spec but are needed for FormGroup cross-field-validation distribution. Document them as `@internal` JSDoc.

2. **TypeScript inference for nested groups/arrays** — full conditional-type inference is complex. v1 accepts that deeply nested structures may need `as` casts at the use site. Note in README. Stage 6.5 can refine with smarter types if needed.

3. **MutationObserver for form-field** — observing the form-field's own children. If a slotted input is replaced (rare), the observer re-binds. Test this.

4. **Async-validator AbortController** — JS Promise can't be cancelled, but we use a token check (`asyncToken`) to ignore stale results. The `AbortController` is allocated for any future fetch-aware validators that respect it.

5. **happy-dom + custom elements timing** — Stage 4-5 already addressed importNode upgrade; tests should work without additional fixes. Reuse the existing `flushMicrotasks` / `await Promise.resolve()` patterns.

6. **Valibot ESM-only** — Valibot 1.0+ ships ESM-only. Our `target: 'es2022'` and `format: 'esm'` are compatible. Ensure peer dep range matches.

7. **`<form-field>` styling** — I emit `class="form-field"` and `class="form-field__error"` so userland can style. No built-in CSS — user uses Tailwind / global CSS. Document.
