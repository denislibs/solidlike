---
title: Stage 6 — `@flint/forms` (Angular-style reactive forms + Valibot)
date: 2026-05-07
status: design (awaiting review)
parent: 2026-04-26-framework-roadmap-design.md
---

# Stage 6: Forms — детальный спек

Новый workspace-пакет `@flint/forms`. Reactive-formы Angular-стиля (`FormControl`/`FormGroup`/`FormArray`) поверх Flint-сигналов. Валидация — через Valibot (peer dependency). Опциональный helper-компонент `<form-field>`. Цель — заменить boilerplate ручных signal'ов + manual validate в больших формах одной декларацией.

## Цель и не-цель

**Цель.** Декларативно описать форму любого размера (50+ полей, вложенные группы, динамические массивы), привязать к input'ам через signal-binding, получить per-field state (value/error/touched/dirty/pending) бесплатно. Реализовать поверх Flint-сигналов так, чтобы re-render касался только изменённого поля.

**Не входит:**
- File upload helpers (FormData, multipart) — userland.
- Animations on validation transitions — userland.
- A11y wrappers (`aria-invalid`, `aria-describedby`) — рекомендация в docs, but no auto-binding.
- i18n для error-сообщений — userland передаёт уже-локализованные строки в Valibot pipes.
- Server-rendering формы (state hydration) — Stage 8 SSR.
- Время отзыва (debounce) встроенного валидатора — userland через `effect()` или `derived()`.

## Решения, зафиксированные в brainstorm

| | Выбор |
|---|---|
| Ментальная модель | **Angular-style** иерархия классов: `FormControl`/`FormGroup`/`FormArray`. |
| Валидация | **Valibot** (`v.pipe(v.string(), v.email())`) per-control + group-level cross-validators. Не Zod. |
| Форма pipeline | Не root-схема. Каждый контрол имеет свой optional Valibot schema. Группа поддерживает дополнительный sync/async валидатор для cross-field. |
| Helper-компонент | **Да, optional `<form-field>`** для типичного `<label>+input+error` layout'а. |
| Bundle | ≤ 6 КБ gzip (без Valibot — peer dep). |
| TypeScript | Полностью типизированы values/controls. `form.controls.email.value: string`. |

## Целевой API: примеры

### Базовая форма

```ts
import * as v from 'valibot';
import { createForm, control, group, array } from '@flint/forms';

const form = createForm({
  email:    control('', v.pipe(v.string(), v.email('Некорректный email'))),
  password: control('', v.pipe(v.string(), v.minLength(8, 'Минимум 8 символов'))),
  age:      control(0,  v.pipe(v.number(), v.minValue(18, 'Совершеннолетние'))),
});

// Доступ к контролам:
form.controls.email.value          // ← Signal<string>
form.controls.email.error          // ← derived: первое сообщение об ошибке (или null)
form.controls.email.errors         // ← derived: все issue (массив)
form.controls.email.touched        // ← Signal<boolean>
form.controls.email.dirty          // ← Signal<boolean>
form.controls.email.valid          // ← derived
form.controls.email.setValue('x')
form.controls.email.markTouched()
form.controls.email.reset()

// Form-level:
form.value                         // ← derived: { email, password, age }
form.valid                         // ← derived: все controls valid
form.dirty                         // ← derived: any control dirty
form.errors                        // ← derived: aggregate { email: 'Некорректный', ... }
form.submitting                    // ← Signal<boolean>
form.handleSubmit(async values => { /* ... */ })  // ← возвращает (e: Event) => void
form.reset()
```

### Вложенные группы

```ts
const form = createForm({
  customer: group({
    name:  control('', v.pipe(v.string(), v.nonEmpty())),
    email: control('', v.pipe(v.string(), v.email())),
  }),
  address: group({
    city:   control(''),
    street: control(''),
  }),
});

form.controls.customer.controls.email.value;
form.controls.address.value;       // { city, street }
form.controls.address.valid;
```

### Динамические массивы

```ts
const form = createForm({
  tags: array<string>([], v.pipe(v.string(), v.minLength(2))),
});

form.controls.tags.controls         // FormControl<string>[]
form.controls.tags.length           // Signal<number>
form.controls.tags.push('hello')    // добавляет новый control с тем же schema
form.controls.tags.removeAt(0)
form.controls.tags.at(0)            // FormControl<string> | undefined
form.controls.tags.value            // string[] (derived)
```

### Cross-field validation

```ts
const form = createForm({
  password:        control('', v.pipe(v.string(), v.minLength(8))),
  confirmPassword: control(''),
}, {
  validators: [
    (value) => value.password !== value.confirmPassword
      ? { confirmPassword: 'Пароли не совпадают' }
      : null,
  ],
});
```

Group-level validator получает `value` (объект всех вложенных контролов), возвращает либо `null` (всё ок), либо `Record<path, errorMessage>`. Ошибки распределяются по соответствующим контролам.

### Async-валидация

```ts
const form = createForm({
  username: control('', undefined, {
    asyncValidators: [
      async (value) => {
        const taken = await api.checkUsernameAvailable(value);
        return taken ? 'Уже занято' : null;
      },
    ],
    asyncDebounce: 300,
  }),
});

form.controls.username.pending   // Signal<boolean> — true пока async идёт
form.controls.username.error     // показывает sync-error раньше async
```

### Использование в компоненте Flint

```ts
@Component({ selector: 'login-form', shadow: 'none' })
class LoginForm extends FlintElement {
  form = createForm({
    email:    control('', v.pipe(v.string(), v.email())),
    password: control('', v.pipe(v.string(), v.minLength(8))),
  });

  #onSubmit = this.form.handleSubmit(async values => {
    await api.login(values);
  });

  render() {
    const { email, password } = this.form.controls;
    return html`
      <form @submit=${this.#onSubmit} novalidate>
        <input
          type="email"
          .value=${email.value}
          @input=${(e: Event) => email.setValue((e.target as HTMLInputElement).value)}
          @blur=${() => email.markTouched()}>
        ${() => email.touched.value && email.error.value
          ? html`<span class="text-red-600 text-sm">${email.error.value}</span>`
          : null}

        <input
          type="password"
          .value=${password.value}
          @input=${(e: Event) => password.setValue((e.target as HTMLInputElement).value)}
          @blur=${() => password.markTouched()}>
        ${() => password.touched.value && password.error.value
          ? html`<span class="text-red-600 text-sm">${password.error.value}</span>`
          : null}

        <button type="submit" ?disabled=${() => !this.form.valid.value || this.form.submitting.value}>
          ${() => this.form.submitting.value ? 'Отправка…' : 'Войти'}
        </button>
      </form>
    `;
  }
}
```

### С `<form-field>` хелпером

```ts
@Component({ selector: 'login-form', shadow: 'none' })
class LoginForm extends FlintElement {
  form = createForm({
    email:    control('', v.pipe(v.string(), v.email())),
    password: control('', v.pipe(v.string(), v.minLength(8))),
  });

  render() {
    return html`
      <form @submit=${this.form.handleSubmit(async values => api.login(values))}>
        <form-field .control=${this.form.controls.email} label="Email">
          <input type="email" slot="input">
        </form-field>

        <form-field .control=${this.form.controls.password} label="Пароль">
          <input type="password" slot="input">
        </form-field>

        <button type="submit" ?disabled=${() => !this.form.valid.value}>Войти</button>
      </form>
    `;
  }
}
```

`<form-field>`:
- Рендерит `<label>${label}</label>` + slot для input + контейнер для ошибки.
- Автоматически привязывает `<input>` (slotted) к `control` через `addEventListener('input'/'blur')` и подписывается на `value` signal.
- Показывает `error` если `touched && !valid`.
- Можно override через `<span slot="error">${customError}</span>`.

## API surface (полный)

### Factory-функции

```ts
declare function createForm<T extends FormStructure>(
  structure: T,
  options?: FormGroupOptions<InferGroupValue<T>>,
): FormGroup<InferGroupValue<T>>;

declare function control<T>(
  initialValue: T,
  schema?: v.BaseSchema<T, T, v.BaseIssue<T>>,
  options?: ControlOptions<T>,
): FormControl<T>;

declare function group<T extends FormStructure>(
  structure: T,
  options?: FormGroupOptions<InferGroupValue<T>>,
): FormGroup<InferGroupValue<T>>;

declare function array<T>(
  initialValues: T[],
  itemSchema?: v.BaseSchema<T, T, v.BaseIssue<T>>,
  options?: FormArrayOptions<T>,
): FormArray<T>;

interface ControlOptions<T> {
  validators?: SyncValidator<T>[];           // дополнительно к Valibot schema
  asyncValidators?: AsyncValidator<T>[];
  asyncDebounce?: number;                    // ms
  disabled?: boolean;
  updateOn?: 'change' | 'blur' | 'submit';   // когда валидируется (default 'change')
}

interface FormGroupOptions<T> {
  validators?: GroupValidator<T>[];
  asyncValidators?: AsyncGroupValidator<T>[];
  updateOn?: 'change' | 'blur' | 'submit';
}

interface FormArrayOptions<T> {
  validators?: SyncValidator<T[]>[];
  // size constraints через Valibot wrap'нутый snippet ИЛИ
  minLength?: number;
  maxLength?: number;
}

type SyncValidator<T> = (value: T) => string | null;
type AsyncValidator<T> = (value: T) => Promise<string | null>;
type GroupValidator<T> = (value: T) => Record<keyof T & string, string> | null;
type AsyncGroupValidator<T> = (value: T) => Promise<Record<keyof T & string, string> | null>;
```

### `FormControl<T>`

```ts
interface FormControl<T> {
  readonly value: Signal<T>;
  readonly errors: Signal<readonly string[]>;
  readonly error: Signal<string | null>;       // first or null
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;
  readonly touched: Signal<boolean>;
  readonly untouched: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly pristine: Signal<boolean>;
  readonly pending: Signal<boolean>;            // async-валидация в процессе
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;

  setValue(value: T): void;
  patchValue(partial: Partial<T>): void;        // для object-controls
  reset(value?: T): void;                       // вернуться к initial или указанному
  markTouched(): void;
  markUntouched(): void;
  markDirty(): void;
  markPristine(): void;
  enable(): void;
  disable(): void;

  /** Отключить sync/async-validation на время. Например, при программных операциях. */
  withoutValidation(fn: () => void): void;

  // Internal — для form-field helper:
  __bindInput(el: HTMLInputElement): () => void;  // returns dispose
}
```

### `FormGroup<T>`

`FormGroup<T extends Record<string, unknown>>` extends `FormControl<T>` (наследует все state-сигналы) и добавляет:

```ts
interface FormGroup<T> extends Omit<FormControl<T>, 'setValue' | 'patchValue'> {
  readonly controls: { [K in keyof T]: ControlFor<T[K]> };

  setValue(value: T): void;
  patchValue(partial: DeepPartial<T>): void;

  addControl<K extends keyof T>(name: K, control: ControlFor<T[K]>): void;
  removeControl<K extends keyof T>(name: K): void;
  contains<K extends keyof T>(name: K): boolean;

  /** Возвращает event-handler для <form @submit>; markAllTouched + run validation +
   *  если valid — вызывает handler. Управляет submitting signal. */
  handleSubmit(handler: (values: T) => void | Promise<void>): (e: SubmitEvent) => void;
  readonly submitting: Signal<boolean>;
}

type ControlFor<T> =
  T extends Array<infer U>
    ? FormArray<U>
    : T extends Record<string, unknown>
      ? FormGroup<T>
      : FormControl<T>;
```

### `FormArray<T>`

Также extends `FormControl<T[]>`:

```ts
interface FormArray<T> extends Omit<FormControl<T[]>, 'setValue'> {
  readonly controls: Signal<readonly ControlFor<T>[]>;
  readonly length: Signal<number>;

  setValue(value: T[]): void;
  at(index: number): ControlFor<T> | undefined;
  push(value: T): void;
  insert(index: number, value: T): void;
  removeAt(index: number): void;
  clear(): void;
  swap(i: number, j: number): void;
}
```

### `<form-field>` helper

```ts
@Component({ selector: 'form-field', shadow: 'none' })
class FormField extends FlintElement {
  control = input<FormControl<unknown> | null>(null);
  label   = input<string>('');
  hint    = input<string>('');           // optional helper text
  showErrorOn = input<'touched' | 'always' | 'submitted'>('touched');
}
```

Slots:
- default — input element. Auto-binds via `__bindInput()`.
- `error` — override стандартного error rendering.
- `hint` — override стандартного hint.

### Public exports от `@flint/forms`

```ts
// classes
export { FormControl, FormGroup, FormArray };

// factories
export { createForm, control, group, array };

// types
export type {
  FormControlOptions,
  FormGroupOptions,
  FormArrayOptions,
  SyncValidator,
  AsyncValidator,
  GroupValidator,
  AsyncGroupValidator,
  ControlFor,
  InferGroupValue,
};

// helper
export { FormField };
```

## Внутренняя архитектура

### Слои

```
factories (createForm/control/group/array)
    │
    ▼
classes (FormControl, FormGroup, FormArray)
    │
    ▼
state-engine (signals + derived for state machine)
    │
    ▼
valibot adapter (safeParse → string | null)
```

### `FormControl` state engine

Каждый `FormControl` владеет:
- `_value: Signal<T>` (внутренний WritableSignal).
- `_initialValue: T` (для reset).
- `_touched: Signal<boolean>`.
- `_dirty: derived` (current !== initial).
- `_disabled: Signal<boolean>`.
- `_syncErrors: derived` — массив string из всех sync-валидаторов + Valibot.
- `_asyncErrors: Signal<readonly string[]>` — заполняется async-валидаторами после debounce.
- `_pending: Signal<boolean>` — true пока async-валидация идёт.
- `errors: derived` — concat sync + async.
- `valid: derived` — `errors.length === 0 && !pending`.

Sync-валидаторы запускаются через `derived(() => validate(value))` — авто-rerun при изменении `value`. Поэтому update O(1) для одного поля.

Async-валидаторы запускаются через effect c debounce: `effect(() => { const v = value.value; clearTimeout(timer); timer = setTimeout(async () => { ... }, debounce); })`. Cancel предыдущей в полёте через AbortController при новом изменении.

### Valibot integration

```ts
import * as v from 'valibot';

function valibotToValidator<T>(schema: v.BaseSchema<T, T, v.BaseIssue<T>>): SyncValidator<T> {
  return (value: T) => {
    const result = v.safeParse(schema, value);
    if (result.success) return null;
    return result.issues[0]?.message ?? 'Invalid';
  };
}
```

Тонко: один schema может вернуть несколько issues (например, pipe с min+max). Берём первый. Для расширенного UI (показывать все issues) есть `errors` (множественное), но `error` (single) — для типичного случая.

### `FormGroup` state aggregation

- `controls: { ... }` — словарь контролов.
- `value: derived(() => Object.fromEntries(...controls.map(c => [k, c.value.value])))`.
- `valid: derived(() => allChildren.every(c => c.valid.value))`.
- `dirty: derived(() => any(c => c.dirty.value))`.
- `touched: derived(() => any(c => c.touched.value))`.

Добавление/удаление контрола обновляет внутренний `_controlsRevision` signal (счётчик), от которого зависят `value`/`valid`/etc.

### `FormArray` дешёвый push

- `_items: Signal<readonly FormControl<T>[]>`.
- `push(v)`: создаёт новый FormControl, конкатит в `_items`. Все derived-агрегаты пересчитываются.
- `removeAt(i)`: filter, plus dispose сигналов старого контрола (cleanup async-таймеров).

### Submit-handler

```ts
handleSubmit(handler: (values: T) => void | Promise<void>) {
  return async (e: SubmitEvent) => {
    e.preventDefault();
    this.markAllTouched();
    if (!this.valid.peek()) return;
    if (this.pending.peek()) {
      // wait for async validation
      await new Promise<void>(r => {
        const dispose = effect(() => { if (!this.pending.value) { dispose(); r(); } });
      });
      if (!this.valid.peek()) return;
    }
    this._submitting.value = true;
    try {
      await handler(this.value.peek());
    } finally {
      this._submitting.value = false;
    }
  };
}
```

### `<form-field>` binding

В onMount:
1. Найти `<input>`/`<select>`/`<textarea>` среди slotted children.
2. Установить `el.value = control.value.peek()`.
3. addEventListener `input` → `control.setValue(el.value)`.
4. addEventListener `blur` → `control.markTouched()`.
5. Подписаться на `control.value` → `el.value = v`.
6. Подписаться на `control.disabled` → `el.disabled = v`.
7. cleanup на disconnect.

Helper использует mutation observer чтобы повторить bind если slotted children меняются.

## Migration: shop checkout-page

### Stage 5 (текущий)

```ts
class CheckoutPage extends FlintElement {
  // ~10 signals
  name = signal('');
  email = signal('');
  phone = signal('');
  city = signal('');
  street = signal('');
  house = signal('');
  apartment = signal('');
  postalCode = signal('');
  deliveryMethod = signal<DeliveryMethod>('courier');
  errors = signal<Record<string, string>>({});

  // ручной validate с regex
  #validate(): boolean {
    const e: Record<string, string> = {};
    if (!this.name.value.trim()) e.name = 'Укажите имя';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.value)) e.email = 'Некорректный email';
    // ... 7 более строк
    this.errors.value = e;
    return Object.keys(e).length === 0;
  }

  #onSubmit = (e: Event) => {
    e.preventDefault();
    if (!this.#validate()) return;
    // ... build order, navigate
  };
}
```

### Stage 6 (после миграции)

```ts
class CheckoutPage extends FlintElement {
  form = createForm({
    customer: group({
      name:  control('', v.pipe(v.string(), v.trim(), v.nonEmpty('Укажите имя'))),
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
    }, {
      // Если самовывоз — адрес не валидируется
      validators: [(value) => value.method === 'pickup' ? null : null],
    }),
  });

  #onSubmit = this.form.handleSubmit(async values => {
    const order = inject(OrderService).placeOrder({
      customer: values.customer,
      deliveryAddress: values.delivery.address,
      deliveryMethod: values.delivery.method,
    });
    void inject(RouterService).push(`/order/${order.id}`);
  });

  render() {
    return html`
      <form @submit=${this.#onSubmit}>
        <form-field .control=${this.form.controls.customer.controls.name} label="Имя">
          <input type="text">
        </form-field>
        <form-field .control=${this.form.controls.customer.controls.email} label="Email">
          <input type="email">
        </form-field>
        ...
        <button type="submit" ?disabled=${() => !this.form.valid.value || this.form.submitting.value}>
          ${() => this.form.submitting.value ? 'Отправка…' : 'Подтвердить'}
        </button>
      </form>
    `;
  }
}
```

Сокращение: ~210 → ~120 строк (form definition вместо 10 signals + #validate + 8 input handlers).

## Bundle budget

- `FormControl` + state engine: ~1.5 КБ.
- `FormGroup` agg-logic: ~0.7 КБ.
- `FormArray` + ops: ~0.6 КБ.
- factories `control`/`group`/`array`/`createForm`: ~0.3 КБ.
- Valibot adapter: ~0.2 КБ.
- Submit-handler + utility: ~0.4 КБ.
- `<form-field>` helper: ~1 КБ.
- TypeScript types/inference: 0 (compile-time).

**Итого:** ~5 КБ gzip без `<form-field>`, ~6 КБ с ним. Бюджет: **6 КБ**.

Valibot — peer dependency, не входит в `@flint/forms` bundle. Реальное приложение должно установить `valibot` явно.

## TypeScript: type-inference

```ts
type InferGroupValue<T> = {
  [K in keyof T]: InferControlValue<T[K]>;
};

type InferControlValue<C> =
  C extends FormControl<infer T> ? T :
  C extends FormGroup<infer T> ? T :
  C extends FormArray<infer T> ? T[] :
  never;
```

Цепочка inference:
- `createForm({ email: control('', schema) })` → factory-функция возвращает `FormGroup<{email: string}>`.
- `form.controls.email` → `FormControl<string>`.
- `form.value` → `Signal<{email: string}>`.

Для глубоко вложенных групп TS должен корректно выводить через рекурсивный mapped type. Может потребоваться `// @ts-expect-error` в edge-cases — закроем при тестировании.

## Тестовая стратегия

`packages/forms/test/`:
- `form-control.test.ts` — sync/async-валидаторы, touched/dirty, reset, disable.
- `form-group.test.ts` — agg-state, addControl/removeControl, cross-validators.
- `form-array.test.ts` — push/removeAt/insert, length signal.
- `valibot-adapter.test.ts` — schema → validator преобразование, multi-issue extraction.
- `submit.test.ts` — handleSubmit flow (valid/invalid), submitting signal, async pending wait.
- `form-field.test.ts` — binding к input, error rendering, slot override.
- `integration.test.ts` — большая форма (50 fields, group+array nested), perf test что update О(1).

Интеграционный e2e через checkout-page миграцию shop'а.

## Открытые вопросы (закрыть в плане или v2)

1. **Validation strategy `updateOn`** — Angular имеет `'change' | 'blur' | 'submit'`. v1 — только `'change'`. `'blur'` и `'submit'` отложены если нет явной нужды.
2. **Field-level dependent disabling** (например, disable city if pickup) — sync-effect от пользователя через `effect(() => form.controls.city.disabled.value = method === 'pickup')`. Не нужен встроенный API.
3. **Form persistence** (localStorage auto-save) — userland через `effect(() => storage.write(form.value.value))`. Не входит.
4. **Server-side errors** — `form.controls.email.setError('Email уже занят')` API. v1: добавить `setError(msg)` / `clearErrors()` на FormControl.
5. **Reset all touched on form-level** — `form.markAllTouched()` (для submit), `form.markAllUntouched()`.
6. **Disable Valibot dependency для maximum minimal usage** — те, кто не хотят Valibot, передают plain SyncValidator. Schema-параметр опционален. Текущий API уже это поддерживает: `control(initial, undefined, { validators: [...] })`.

## Критерии готовности

- 100+ unit-тестов в `packages/forms/test/`, все зелёные.
- `@flint/forms` ≤ 6 КБ gzip min.
- Checkout-page в `examples/shop/` мигрирован, e2e тесты shop'а зелёные.
- Все existing core (167) + router (35) тесты зелёные.
- TypeScript inference работает для вложенных групп до 3+ уровней.
- README в `packages/forms/` с quick-start примером.
- Roadmap обновлён: Stage 6 = Forms; SSR сдвигается на Stage 7; Streaming → 8; DevTools → 9.

## Архитектурное замечание

Это **первый "stdlib"-style пакет** Flint'a — он не критичен для существования framework'a (как core/router), а решает специфический use-case (формы) в духе React-Hook-Form / Vuelidate / Angular-Reactive-Forms. Подход к проектированию: «один очевидный способ» (Angular-style), без compete-modes (как у RHF, где есть и hooks-API и Controller).

Будущие "stdlib"-пакеты по этому шаблону: `@flint/intl` (i18n), `@flint/animations` (per-component enter/leave), `@flint/testing` (test utils). Но это не сейчас.
