---
title: Resources
description: Асинхронные данные с race-safety, AbortController и авто-cleanup.
---

`resource()` — правильный примитив для асинхронных данных: fetch'ей, запросов, всего что возвращает Promise. Берёт на себя скучное: AbortController при перезатёртых вызовах, race-free обновления состояния, cleanup при unmount'е компонента-владельца.

```ts
import { resource } from '@flint/core';

const productsRes = resource<Product[]>(
  (signal) => fetch('/api/products', { signal }).then(r => r.json()),
  { initialValue: [] },
);

// В любом реактивном контексте (шаблон, derived, effect):
productsRes.data.value;     // Product[]
productsRes.error.value;    // unknown | null
productsRes.loading.value;  // boolean
```

## Реактивный fetcher

Если fetcher читает сигналы — resource **автоматически перезапрашивает** при их изменении. Предыдущий in-flight запрос прерывается.

```ts
const search = signal('');

const results = resource<Product[]>(
  (signal) => {
    const q = search.value;
    return q
      ? fetch(`/api/search?q=${q}`, { signal }).then(r => r.json())
      : Promise.resolve([]);
  },
  { initialValue: [] },
);
```

Введите `'foo'`, затем быстро `'foobar'` — первый запрос отменится, выиграет второй.

## API

```ts
interface Resource<T> {
  data: ReadonlySignal<T>;
  error: ReadonlySignal<unknown | null>;
  loading: ReadonlySignal<boolean>;
  refetch(): void;
  dispose(): void;
}

interface ResourceOptions<T> {
  initialValue?: T;
}

function resource<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  options?: ResourceOptions<T>,
): Resource<T>;
```

### `data`

Последний успешный результат. До первого успеха равно `initialValue` (или `undefined`, если не задано).

### `error`

Последняя ошибка. Очищается при следующем успешном fetch'е.

### `loading`

`true` пока запрос в полёте. Возвращается в `false` при успехе **или** ошибке.

### `refetch()`

Принудительно перезапускает fetcher с текущими значениями сигналов. In-flight запрос (если есть) прерывается.

### `dispose()`

Ручное уничтожение ресурса. Прерывает in-flight запрос и снимает наблюдение за сигналами. Обычно не нужен — resource авто-диспозится при unmount'е компонента-владельца.

## Внутри компонентов

```ts
@Component({ selector: 'product-page', shadow: 'none' })
export class ProductPage extends FlintElement {
  id = input.required<string>();

  #productRes = resource<Product>((signal) =>
    fetch(`/api/products/${this.id.value}`, { signal }).then(r => r.json()),
  );

  render() {
    return html`
      ${() => this.#productRes.loading.value
        ? html`<spinner></spinner>`
        : this.#productRes.error.value
        ? html`<error-card .err=${this.#productRes.error}></error-card>`
        : html`<product-detail .product=${this.#productRes.data}></product-detail>`}
    `;
  }
}
```

Когда `this.id.value` меняется — resource перезапрашивает. При unmount'е `<product-page>` in-flight запрос прерывается и resource диспозится.

## Когда `resource`, когда `effect`

| `resource` | `effect` |
|---|---|
| Загрузка данных со состояниями `loading` / `error` / `data` | Синхронизация с не-data побочкой (DOM, таймер, third-party SDK) |
| Нужен авто-abort при перезатирании | Долгоживущая подписка (WebSocket, observer) |
| Нужен авто-dispose при unmount | Нужна логика cleanup'а между перезапусками |

`resource` построен поверх `effect` плюс `AbortController` на каждый запуск.

## Частые паттерны

### Пагинация

```ts
const page = signal(1);
const items = resource<Page<Item>>(
  (signal) => fetch(`/api/items?page=${page.value}`, { signal }).then(r => r.json()),
);

// page.value++ → авто-refetch
```

### Optimistic updates

```ts
const local = signal<Item[]>([]);
const items = resource<Item[]>(/* fetch */, { initialValue: [] });

// derived объединяет server + local оптимистичные
const view = derived(() => [...items.data.value, ...local.value]);
```

### Ручной refresh

```ts
const items = resource<Item[]>(/* fetch */);

html`<button @click=${() => items.refetch()}>Обновить</button>`
```

## Частые ошибки

- **Забыть прокинуть `signal` в fetch.** Без `fetch(url, { signal })` in-flight запрос продолжается после refetch — racy.
- **Использовать `resource` для разовых сайд-эффектов.** Если нет формы `data`/`error` — `effect` проще.
- **Читать `data.value` до проверки `loading`.** До первого успеха `data.value` равно `initialValue` (или `undefined`).
