---
title: '@flint/testing'
description: mount, flushEffects, mockSignal, provideMock — примитивы для тестирования компонентов Flint.
---

`@flint/testing` — рекомендуемый способ unit-тестировать компоненты Flint. Работает с Vitest + happy-dom (тоже с jsdom). Пять маленьких функций покрывают типовые задачи.

```bash
pnpm add -D @flint/testing vitest happy-dom
```

`vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
  },
});
```

| Экспорт | Назначение |
|---|---|
| [`mount()`](#mount) | Вставить компонент в DOM, вернуть handle |
| [`flushEffects()`](#flusheffects) | Прогнать микротаски — эффекты/derived/resource устаканятся |
| [`mockSignal()`](#mocksignal) | Обернуть сигнал spy-счётчиками |
| [`provideMock()`](#providemock) | Привязать mock-инстанс к DI-токену в root |
| [`resetMocks()`](#resetmocks) | Откатить все `provideMock` |

---

## `mount()`

Смонтировать компонент Flint для теста. Регистрирует custom element при необходимости, применяет начальные пропы, вставляет в DOM — `connectedCallback` срабатывает, компонент рендерится.

### Сигнатура

```ts
function mount<E extends HTMLElement = HTMLElement>(
  ComponentClass: typeof FlintElement,
  options?: MountOptions,
): MountHandle<E>;

interface MountOptions<P = Record<string, unknown>> {
  /** Начальные пропы перед первым рендером. */
  props?: Partial<P>;
  /** Опциональный контейнер; по умолчанию свежий <div> в document.body. */
  container?: HTMLElement;
}

interface MountHandle<E extends HTMLElement = HTMLElement> {
  readonly el: E;                                 // смонтированный элемент
  update(props: Record<string, unknown>): void;   // новые пропы реактивно
  unmount(): void;                                // убрать из DOM
}
```

### Базовое использование

```ts
import { describe, it, expect } from 'vitest';
import { mount, flushEffects } from '@flint/testing';
import { Counter } from './counter.js';

describe('<my-counter>', () => {
  it('стартует с заданного начального значения', () => {
    const handle = mount(Counter, { props: { initial: 5 } });
    expect(handle.el.textContent).toContain('5');
    handle.unmount();
  });

  it('инкрементируется по клику', async () => {
    const handle = mount(Counter);

    const btn = handle.el.querySelector('button.inc')!;
    btn.dispatchEvent(new MouseEvent('click'));
    await flushEffects();

    expect(handle.el.textContent).toContain('1');
    handle.unmount();
  });
});
```

### Что делает `mount`

1. Читает `@Component`-селектор класса через `getComponentSelector()`.
2. Если ещё не зарегистрирован — вызывает `customElements.define()`.
3. Создаёт контейнер `<div>` и добавляет в `document.body` (чтобы layout/CSS работали).
4. Создаёт элемент. **Ставит начальные пропы ДО append'а** (чтобы первый рендер их видел).
5. Append'ит элемент — `connectedCallback` срабатывает, компонент монтируется.
6. Возвращает handle.

Деталь «set props до attach» важна: если `el.setAttribute('foo', 'bar')` после `connectedCallback` — первый рендер компонента видел недостающий проп. `mount({ props })` это решает.

### Обновление пропов

```ts
const handle = mount(ProductCard, { props: { product: initialProduct } });
expect(handle.el.querySelector('.price')!.textContent).toBe('$10');

handle.update({ product: { ...initialProduct, price: 20 } });
await flushEffects();
expect(handle.el.querySelector('.price')!.textContent).toBe('$20');
```

`update()` пишет через `InputSignal` по trusted-attribute пути — ровно то, что делает `.product=${...}` в шаблоне родителя.

### DOM-запросы

Handle даёт `el` — используйте стандартные DOM API:

```ts
const handle = mount(MyComponent);

handle.el.querySelector('button.save')          // кнопка save
handle.el.querySelectorAll('li')                // список
handle.el.shadowRoot?.textContent               // если shadow:'open'

// События:
handle.el.querySelector('input')!.value = 'hi';
handle.el.querySelector('input')!.dispatchEvent(new Event('input'));
```

`query`/`queryByText`/`fire`-хелперов на handle намеренно **нет**. Стандартные DOM API хорошо известны, типизированы, не требуют учить новый словарь.

Если хотите богаче поиск — [@testing-library/dom](https://testing-library.com/docs/dom-testing-library/intro/) отлично работает поверх `handle.el`.

---

## `flushEffects()`

Прогнать ожидающие микротаски — эффекты, derived-перезапуски, цепочки `resource()` устакаются перед assertion'ами.

```ts
async function flushEffects(): Promise<void>;
```

```ts
import { mount, flushEffects } from '@flint/testing';

const handle = mount(Search);
const input = handle.el.querySelector('input')!;
input.value = 'hello';
input.dispatchEvent(new Event('input'));

await flushEffects();         // ← debounce, derived, resource устаканятся
expect(handle.el.querySelector('.results')!.children.length).toBe(3);
```

Внутри — 16 циклов `await Promise.resolve()`. Эффекты батчатся в одну микротаску; глубокие цепочки (resource → fetcher → запись) обычно укладываются в 3-4. 16 — с запасом.

При реальных таймерах (`setTimeout`, `setInterval`) — используйте Vitest'овые [`vi.useFakeTimers()`](https://vitest.dev/api/vi.html#vi-usefaketimers) и `vi.advanceTimersByTime()` вместе с `flushEffects`.

---

## `mockSignal()`

Обернуть реальный сигнал spy-счётчиками для записей `.value` и вызовов `.subscribe()`. Сигнал остаётся полностью реактивным — derived/effect реагируют, — но тесты могут проверить, сколько раз кто-то его прочитал/записал.

```ts
function mockSignal<T>(initial: T): MockSignal<T>;

interface MockSignal<T> extends Signal<T> {
  readonly writeCount: number;
  readonly subscribeCount: number;
  resetCounts(): void;
}
```

### Пример

```ts
import { mockSignal, mount, provideMock } from '@flint/testing';
import { CounterService } from './counter.service.js';

it('читает count-сигнал ровно один раз', () => {
  const count = mockSignal(0);
  provideMock(CounterService, { count });

  const handle = mount(MyButton);
  expect(count.subscribeCount).toBe(1);

  count.value = 5;
  expect(count.writeCount).toBe(1);
});
```

### Когда использовать

- Проверить, что сервис реально вызывался (а не замокан в null)
- Поймать непреднамеренные double-подписки (баг производительности)
- Доказать, что derived не читает сигнал, от которого не должен зависеть

Для обычных «UI отрисовал такое-то число?» — просто проверяйте DOM, это понятнее.

---

## `provideMock()`

Привязать mock-инстанс к DI-токену в корневом injector'е. Используйте в `beforeEach`, откатывайте через `resetMocks()`.

```ts
function provideMock<T>(token: ServiceToken<T>, instance: T): void;
function resetMocks(): void;
```

### Пример

```ts
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { mount, flushEffects, provideMock, resetMocks } from '@flint/testing';
import { AuthService } from './auth.service.js';
import { UserMenu } from './user-menu.js';
import { signal } from '@flint/core';

afterEach(() => resetMocks());

describe('<user-menu>', () => {
  it('показывает logout когда залогинен', () => {
    provideMock(AuthService, {
      isLoggedIn: signal(true),
      user: signal({ name: 'Ada' }),
      logout: vi.fn(),
    } as unknown as AuthService);

    const handle = mount(UserMenu);
    expect(handle.el.textContent).toContain('Logout');
    handle.unmount();
  });
});
```

`provideMock` пишет в **корневой** injector. Компоненты, делающие `inject(AuthService)`, найдут mock.

Subtree-scoped провайдеры в `@Component({ providers: [...] })` `provideMock` НЕ замещает — они побеждают. (Обычно так и нужно, но имейте в виду.)

### `resetMocks()`

Удаляет все токены, зарегистрированные через `provideMock` с последнего reset'а. Вызывайте в `afterEach`:

```ts
afterEach(() => resetMocks());
```

Забудете — mock'и протекают между тестами, и тест проходит из-за mock'а предыдущего теста — худший вид false-positive.

---

## Паттерны

### Тест счётчика

```ts
import { mount, flushEffects } from '@flint/testing';
import { Counter } from './counter.js';

it('считает', async () => {
  const handle = mount(Counter);

  const inc = handle.el.querySelectorAll('button')[1] as HTMLButtonElement;
  inc.click();
  await flushEffects();

  expect(handle.el.textContent).toContain('1');
  handle.unmount();
});
```

### Тест guard'а

```ts
import { describe, it, expect } from 'vitest';
import { signal } from '@flint/core';
import { provideMock, resetMocks } from '@flint/testing';
import { afterEach } from 'vitest';
import { requireAuth } from './guards.js';
import { AuthService } from './auth.service.js';
import type { Route } from '@flint/router';

afterEach(() => resetMocks());

it('редиректит неавторизованных', () => {
  provideMock(AuthService, { isLoggedIn: signal(false) } as AuthService);

  const to: Route = {
    path: '/admin', fullPath: '/admin',
    params: {}, query: {}, hash: '', matched: [],
  };
  const result = requireAuth(to, to as Route);

  expect(result).toMatch(/^\/login\?next=/);
});
```

### Тест формы

```ts
import { mount, flushEffects } from '@flint/testing';
import { SignupForm } from './signup-form.js';

it('показывает ошибку при невалидном email', async () => {
  const handle = mount(SignupForm);

  const input = handle.el.querySelector('input[name=email]') as HTMLInputElement;
  input.value = 'bad';
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  await flushEffects();

  expect(handle.el.textContent).toContain('Invalid email');
});
```

### Тест resource

```ts
import { mount, flushEffects } from '@flint/testing';
import { vi } from 'vitest';
import { ProductPage } from './product-page.js';

it('показывает loading, потом продукт', async () => {
  vi.spyOn(global, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ id: 1, name: 'Widget' }))
  );

  const handle = mount(ProductPage, { props: { id: '1' } });
  expect(handle.el.querySelector('spinner')).toBeTruthy();

  await flushEffects();
  expect(handle.el.textContent).toContain('Widget');
});
```

---

## Частые ошибки

- **Забыть `await flushEffects()` перед assertion'ом.** Эффекты в микротасках; без flush'а проверяется пред-обновлённый DOM.
- **Забыть `afterEach(() => resetMocks())`.** Mock'и протекают — тест проходит по неправильной причине.
- **Использовать `vi.mock('./auth.service')` для подмены сервисов.** Ломает lookup DI. Используйте `provideMock(AuthService, ...)`.
- **Assertion'ы по shadow DOM при `shadow: 'open'`.** Идите через `handle.el.shadowRoot?.querySelector(...)`. Для `shadow: 'none'` — прямо на `handle.el`.
- **Вызов `mount` без `unmount` в больших suite'ах.** Каждый mount добавляет `<div>` в `document.body`; без unmount протекает DOM и может ломать селекторы вроде `'button'`.
