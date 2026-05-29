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

## Multi-провайдеры — массив под одним токеном

Когда несколько источников должны вкладывать в один и тот же реестр — HTTP interceptors, route guards, analytics plugins, стратегии валидации — объявляйте каждого с `multi: true`. Injector соберёт их в массив:

```ts
import { InjectionToken } from '@flint/core';

interface Interceptor { intercept(req: Request): Request; }
export const INTERCEPTORS = new InjectionToken<Interceptor[]>('INTERCEPTORS');

@Component({
  selector: 'app-root',
  providers: [
    { provide: INTERCEPTORS, useClass: AuthInterceptor,    multi: true },
    { provide: INTERCEPTORS, useClass: LoggingInterceptor, multi: true },
    { provide: INTERCEPTORS, useClass: RetryInterceptor,   multi: true },
  ],
})
class AppRoot extends FlintElement { /* ... */ }

class HttpClient {
  #interceptors = inject(INTERCEPTORS);   // → Interceptor[]
}
```

Правила:
- Все провайдеры одного токена должны быть согласованы по `multi`. Смешивание `multi: true` и обычного провайдера для одного токена бросает ошибку при парсинге.
- Все четыре формы работают: `useClass`, `useValue`, `useFactory`, `useExisting`.
- Порядок в массиве — в порядке объявления в `providers: [...]`.
- Массив закеширован: повторный `inject(TOKEN)` возвращает ту же ссылку.
- **Multi НЕ мержится через parent → child.** Child injector со своими multi провайдерами получает только свой список, без конкатенации с parent'ом. Чтобы расширить — переобъявите на уровне child'а.

Если multi-токен может не иметь провайдеров — спрашивайте optional:

```ts
const plugins = inject(PLUGINS, { optional: true }) ?? [];
```

## Запуск кода вне компонента — `runInInjectionContext`

`inject()` требует активного контекста инжекции (конструктор компонента, инициализатор поля, factory). Для тестов, server-side рендеринга или любого кода которому нужно создать сервисы вне Flint-компонента — используйте `runInInjectionContext`:

```ts
import { runInInjectionContext, Injector, parseProviders, inject } from '@flint/core';

// Собираем дерево injector'ов вручную:
const inj = new Injector(null, parseProviders([CartService, HttpService]));

// Внутри колбэка `inject()` работает:
const cart = runInInjectionContext(inj, () => inject(CartService));
cart.add('sku-1');
```

Предыдущий current injector восстанавливается когда `fn` возвращается — даже если бросает — так что вложенные вызовы работают безопасно. Это же механизм, через который фреймворк входит в per-request scope на сервере: каждый SSR-запрос получает своё дерево injector'ов, и рендер выполняется внутри `runInInjectionContext(requestInjector, ...)`.

## Циклические зависимости

Если два сервиса инжектят друг друга в конструкторах / инициализаторах полей — фатальная ошибка:

```ts
class A { b = inject(B); }
class B { a = inject(A); }
// new A() → inject(B) → new B() → inject(A), но A в процессе создания → throw
```

Flint выводит полный путь, чтобы найти петлю быстрее:

```
Flint: cyclic DI: A → B → A (use forwardRef() to break the cycle, or restructure)
```

Путь собирается через injector'ы, поэтому цикл `parent → child → parent` тоже поймается. Алиасы `useExisting`, ссылающиеся друг на друга, детектятся так же. Авто-инстанциированные классы (без явного `providers: [...]`) тоже участвуют в детекции — вместо бесконечной рекурсии получите понятную ошибку.

### Разрыв цикла через `forwardRef`

Когда цикл архитектурно осмыслен (event bus + подписчики, parent/child сервисы говорящие в обе стороны), оборачивайте одну сторону в `forwardRef`. Injector возвращает ленивый прокси, который резолвит реальный объект только при первом обращении к свойству — к этому моменту оба экземпляра уже созданы:

```ts
import { Component, FlintElement, inject, forwardRef } from '@flint/core';

class A {
  // Инициализатор поля выполняется при создании A. Без forwardRef это
  // запустило бы создание B, который бы инжектил A → цикл.
  b = inject(forwardRef(() => B));

  greet(): string { return 'A says: ' + this.b.name; }
}

class B {
  a = inject(A);
  name = 'B';
  describeA(): string { return 'B sees: ' + this.a.constructor.name; }
}
```

`a.b` — это прокси: методы автоматически биндятся на реальный экземпляр, чтение/запись свойств проксируются, `instanceof` работает (`getPrototypeOf` форвардится). Для потребителя ведёт себя как обычный объект — ленивость незаметна.

`forwardRef` также решает **TDZ-кейс**, когда нужный класс объявлен ниже в том же модуле:

```ts
class Consumer {
  // `Service` ещё не объявлен в этой точке модуля —
  // forwardRef откладывает разрешение ссылки до первого обращения.
  service = inject(forwardRef(() => Service));
}

class Service { /* ... */ }
```

### Когда НЕ стоит использовать `forwardRef`

Если тянетесь к `forwardRef` снова и снова — архитектура, скорее всего, неправильная. Два сервиса, которые взаимно зависят, почти всегда можно разделить:

- Вынести общее состояние в третий сервис, от которого зависят оба.
- Инжектить в одну сторону, а обратное направление сделать через **события** (`output()` из компонента, или dedicated event bus).
- Поднять цикличное взаимодействие в parent-сервис, который оркестрирует обоих.

`forwardRef` — для случаев, когда реструктурирование сделает только хуже, а не как «пилюля от циклов» по умолчанию.

## Lifecycle и cleanup

При unmount'е компонента его `Injector` диспозится. Сервисы, закешенные в этом injector'е, получают вызов `onDestroy()`, если он определён:

```ts
class Realtime implements OnDestroy {
  #ws = new WebSocket(url);
  onDestroy() { this.#ws.close(); }
}
```

`onDestroy()` вызывается один раз, ПОСЛЕ того как зарегистрированные cleanup'ы injector'а (effects, resources) уже отработали — к этому моменту всё реактивное уже остановлено. Если `onDestroy()` одного сервиса бросает — ошибка логируется, остальные хуки всё равно вызовутся.

Для большинства случаев лучше оборачивать setup в `effect()` — его cleanup-возвращалка автоматически вызывается при dispose injector'а:

```ts
import { effect } from '@flint/core';

class Polling {
  constructor() {
    effect(() => {
      const id = setInterval(() => { /* ... */ }, 5_000);
      return () => clearInterval(id);
    });
  }
}
```

`onDestroy()` оставляйте для одноразовой логики выключения, которая не вписывается в реактивный scope.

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
