---
title: Расширения DI
description: Multi-token провайдеры, scoped-сервисы и middleware роутера через DI.
---

DI во Flint — маленький фокусный механизм. На этой странице — паттерны его расширения: multi-токены, scoped-сервисы на поддерево, композиция middleware роутера через DI.

## Multi-токены

Иногда нужно **несколько провайдеров** на один ключ — плагины аналитики, валидаторы, middleware. Используйте `multi: true`:

```ts
import { InjectionToken } from '@flint/core';

export const ANALYTICS_PROVIDERS = new InjectionToken<AnalyticsTracker[]>(
  'ANALYTICS_PROVIDERS', { multi: true }
);

@Component({
  selector: 'app-root',
  providers: [
    { provide: ANALYTICS_PROVIDERS, useValue: new GoogleAnalytics(), multi: true },
    { provide: ANALYTICS_PROVIDERS, useValue: new Mixpanel(),         multi: true },
  ],
})
```

Inject как массив:

```ts
const trackers = inject(ANALYTICS_PROVIDERS);    // AnalyticsTracker[]
trackers.forEach(t => t.track('page_view'));
```

## Scoped-сервисы

Сервис, зарегистрированный в `providers` компонента, создаётся заново для этого поддерева. Используйте для «состояния визарда», «контекста формы», «корзины этого чек-аута»:

```ts
class WizardState {
  step = signal(0);
  data = signal<Record<string, unknown>>({});
  next() { this.step.value++; }
}

@Component({
  selector: 'signup-wizard',
  shadow: 'none',
  providers: [WizardState],     // у каждого <signup-wizard> свой инстанс
})
export class SignupWizard extends FlintElement {
  state = inject(WizardState);
  // …
}

// Дети: inject(WizardState) получает тот же per-wizard инстанс
@Component({ selector: 'wizard-step-1', shadow: 'none' })
export class WizardStep1 extends FlintElement {
  #state = inject(WizardState);
  // …
}
```

При unmount'е `<signup-wizard>` его `WizardState` диспозится автоматически (вместе со всеми его сигналами/эффектами).

## Middleware роутера через DI

У роутера нет понятия «middleware» — guards ближе всего, и они получают callback `inject`. Композим middleware через DI:

```ts
const TRACKERS = new InjectionToken<NavigationTracker[]>('TRACKERS', { multi: true });

interface NavigationTracker {
  onNavigate(to: RouteLocation, from: RouteLocation): void;
}

const trackingGuard: NavigationGuard = (to, from, ctx) => {
  const trackers = ctx.inject(TRACKERS);
  for (const t of trackers) t.onNavigate(to, from);
};

createRouter({
  routes: [
    { path: '*', component: () => import('./layout.js'), guard: trackingGuard },
  ],
});
```

Теперь любой может зарегистрировать tracker, провайдя `TRACKERS` где-то в дереве.

## Подмена сервисов в тестах

`provideMock(token, instance)` из `@flint/testing` подменяет провайдер на время теста. Подмена scoped — не протекает между тестами.

```ts
beforeEach(() => {
  provideMock(AuthService, fakeAuth);
});
```

Это поддерживаемый способ подмены сервисов. Не `vi.mock()` на модуль — он ломает цепочку lookup'а DI.

## Lifecycle: `dispose()` и `registerCleanup`

У сервисов, принадлежащих injector'у, есть шанс почистить за собой:

```ts
class Realtime {
  #ws: WebSocket;
  constructor(injector: Injector) {
    this.#ws = new WebSocket(url);
    injector.registerCleanup(() => this.#ws.close());
  }
}
```

Или реализуйте `dispose()`:

```ts
class CacheLayer {
  dispose() { /* вызывается при dispose'е владельца-injector'а */ }
}
```

Оба срабатывают при unmount'е компонента-владельца.
