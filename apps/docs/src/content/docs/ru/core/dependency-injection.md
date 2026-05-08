---
title: Dependency Injection
description: Иерархические injector'ы, сервисы и scoped-провайдеры.
---

У каждого компонента Flint свой `Injector`. Вызов `inject(Service)` идёт вверх по родителям, пока не найдёт провайдер. Модель идентична иерархическому DI Angular.

Так Flint заменяет глобальные store'ы: сервисы scoped'ятся на поддеревья, lifetime автоматический, в тестах провайдеры подменяются без глобалов.

## Сервис

Сервис — это просто класс. По умолчанию **корневой injector** лениво создаёт один экземпляр при первом запросе:

```ts
// catalog.service.ts
export class CatalogService {
  search = signal('');
  filtered = derived(/* … */);
  // …
}
```

## Inject его

```ts
import { Component, FlintElement, inject } from '@flint/core';
import { CatalogService } from './catalog.service.js';

@Component({ selector: 'catalog-page', shadow: 'none' })
export class CatalogPage extends FlintElement {
  #catalog = inject(CatalogService);

  render() { /* используем this.#catalog */ }
}
```

`inject(CatalogService)` идёт вверх: injector этого компонента → родительский → … → root. Побеждает первый провайдер.

## Scoped-инстанс

Дать поддереву свой экземпляр:

```ts
@Component({
  selector: 'cart-section',
  providers: [CartService],   // короткая запись: класс как self-providing token
})
export class CartSection extends FlintElement {
  #cart = inject(CartService);   // резолвится в собственный инстанс этой секции
}
```

Дети `<cart-section>`, резолвящие `CartService`, найдут этот провайдер до того как дойдут до root'а.

## Формы провайдеров

```ts
providers: [
  CartService,                            // короткая запись класса
  { provide: CartService, useClass: CartService },     // явный класс
  { provide: ApiBase, useValue: 'https://api.dev' },   // значение
  { provide: Logger, useFactory: () => new Logger(env) },// фабрика
]
```

## InjectionToken

Для токенов, которые не являются классами (например, конфигурационные значения), используйте `InjectionToken`:

```ts
import { InjectionToken } from '@flint/core';

export const API_URL = new InjectionToken<string>('API_URL');

// провайд
@Component({
  selector: 'app-root',
  providers: [{ provide: API_URL, useValue: 'https://api.example.com' }],
})

// потребление
class ApiClient {
  url = inject(API_URL);
}
```

## Опциональный inject

```ts
const logger = inject(Logger, { optional: true });
// → Logger | null
```

Если провайдер не найден — `optional: true` вернёт `null` вместо броска ошибки.

## Lifecycle и cleanup

При unmount'е компонента его `Injector` диспозится. Сервисы, **принадлежащие этому injector'у**, попадают в cleanup. У сервисов с методом `dispose()` он вызывается автоматически:

```ts
class Realtime {
  #ws = new WebSocket(url);
  dispose() { this.#ws.close(); }
}
```

Также можно регистрировать ручные cleanup'ы через `Injector#registerCleanup(fn)` изнутри конструктора сервиса.

## Подмена в тестах

В `@flint/testing` есть `provideMock(token, mockInstance)` — подменяет провайдер на время теста:

```ts
import { mount, provideMock } from '@flint/testing';

provideMock(CatalogService, fakeCatalog);
const handle = mount(CatalogPage);
```

Никаких глобалов, mocking'а модулей, шпионства за импортами.

## Зачем иерархический DI?

- **Scoping явный.** `<cart-section>` со своим `CartService` не может протечь в соседей.
- **Lifetime автоматический.** Сервис умирает вместе с поддеревом-владельцем.
- **Тесты чистые.** Подмена провайдеров на тест без monkey-patching'а модулей.
- **Код развязан.** Компоненты спрашивают *что* им нужно, не *откуда* это берётся.
