# Чего ещё не хватает в `@flint/core`

Аудит по убыванию полезности — что есть в зрелых фреймворках (Solid, Vue, React, Angular) и чего пока нет у нас.

> **Статус:** 5 из 20 P0–P3 пунктов реализованы в текущей итерации (см. ✅ ниже). Новые предложения — в самом конце, секция [P4](#p4--новые-идеи).

## P0 — серьёзные пробелы

### 1. ✅ `effect()` без возврата cleanup *(сделано)*

```ts
// Сейчас:
effect(() => {
  const handler = () => ...;
  window.addEventListener('scroll', handler);
  // ← как теперь отписаться когда signal изменится и effect перезапустится?
});
```

Solid, Vue, React, Angular — все поддерживают **возврат cleanup-функции из тела effect'а**:

```ts
effect(() => {
  const handler = () => ...;
  window.addEventListener('scroll', handler);
  return () => window.removeEventListener('scroll', handler);
});
```

Перед каждым rerun вызывается предыдущий cleanup. На dispose — тоже. Без этого приходится класть disposers в массив + руками чистить в `onUnmount` → boilerplate и баги.

**Impact:** huge. Используется в любой работе с DOM listeners, таймерами, observers, third-party libs.

**Реализовано в `feat/effect-cleanup-error-boundary` (commit `0ab56a2`).** Body может вернуть `() => void` — вызывается перед каждым rerun и на dispose. Errors в cleanup логируются, не пропагируются. Non-function returns молча игнорируются.

### 2. `batch()` — явный barrier для записей

```ts
batch(() => {
  user.name.value = 'Alice';
  user.email.value = 'a@b.com';
  user.role.value = 'admin';
});
// effects запускаются ОДИН раз, не три
```

Сейчас effect'ы уже батчатся в microtask (Set), но **derived recompute и subs срабатывают сразу** в каждой записи. Synchronous subscribers (FLIP, persist, dev-проверки) видят промежуточные состояния. Batch объединил бы и derived/sub-уведомления.

**Impact:** в большинстве сценариев microtask-батчинг effect'ов уже достаточен. Но для phase-show-rendering (`flipList` snapshots до записи) — batch() даёт чёткую "transaction" семантику.

### 3. ✅ Error boundaries как публичный API *(сделано)*

В коде есть `_buildErrorFallback` для render-throws, в `parts.ts` есть `writeRenderError`. Это **внутреннее**. Пользователь не может перехватить ошибки render'а конкретно для своего поддерева.

```ts
// Желательно:
<ErrorBoundary fallback={(err) => <div>Oops: {err.message}</div>}>
  <RiskyChild />
</ErrorBoundary>
```

Сейчас единственный механизм — `_buildErrorFallback` на самом компоненте (override метода). Это работает но не композируется.

**Impact:** для приложений с user-supplied content (markdown, plugins) — must have.

**Реализовано в `feat/effect-cleanup-error-boundary` (commit `2856135`).** Custom Element `<error-boundary>` принимает `fallback` и `content` (thunk). При throw в `render()` потомка диспатчится `flint:error` event; boundary вызывает `preventDefault()` чтобы забрать ошибку, swap'ит content на fallback. Поддерживает retry, вложенность (inner wins), синхронные throws из самого thunk'а.

### 4. Readonly view сигнала

```ts
class Counter extends FlintElement {
  #count = signal(0);
  count = readonly(this.#count);  // exposed as Signal<number>, без .value setter

  inc() { this.#count.value++; }
}
```

Сейчас если хочешь экспонировать сигнал как **read-only**, в TS он остаётся `Signal<T>` с writable `value`. Можно через приватное поле + getter, но это руками.

`readonly(sig)` вернёт прокси с throwing setter — `value=` бросает.

**Impact:** не критично (можно обойтись), но idiomatic для public API'й сервисов.

## P1 — заметные удобства

### 5. ✅ Deep / Mutation-style store *(сделано)*

```ts
const todos = store({ items: [], filter: 'all' });
todos.items.push({ id: 1, text: 'foo' });  // реактивно!
todos.filter = 'active';
```

Сейчас приходится:

```ts
const todos = signal([]);
todos.value = [...todos.value, newItem];  // immutable spread
```

Mutation-стиль через Proxy — большое UX-улучшение для нетривиальных моделей. Solid имеет `createStore`, Vue — `reactive`. Это **не обязано** заменить signal, может сосуществовать.

**Impact:** для крупных state'ов сильно сокращает boilerplate.

**Реализовано в `feat/store-and-control-flow` (commit `4829bca`).** `store(initial)` — Proxy с per-key lazy `SignalImpl`. Array mutators (push/splice/sort/...) фаерят `length` + per-index signals чьи значения изменились. Identity сохраняется. Caveats: `Map`/`Set`/`Date`/class-instances — opaque; новые ключи реактивны только после первого read; `Object.keys` не трекается.

### 6. ✅ Control-flow компоненты для JSX *(сделано)*

Сейчас в JSX условные ренеры — это thunks:

```tsx
{() => visible.value ? <Modal /> : null}
{() => items.value.map(i => <Item key={i.id} />)}
{() => {
  const m = mode.value;
  if (m === 'a') return <A />;
  if (m === 'b') return <B />;
  return <C />;
}}
```

Удобнее были бы Solid-стиль компоненты:

```tsx
<Show when={visible}><Modal /></Show>
<For each={items}>{(i) => <Item key={i.id} />}</For>
<Switch>
  <Match when={mode.eq('a')}><A /></Match>
  <Match when={mode.eq('b')}><B /></Match>
  <Otherwise><C /></Otherwise>
</Switch>
```

Лучше читается, типизация автоматически делает narrowing.

**Impact:** UX-сахар. Для template'ов уже есть `${cond && html\`...\`}` который сравнимо читаем.

**Реализовано в `feat/store-and-control-flow` (commit `e0145b0`).** Branded функции (через Symbol). `mountJSXNode` детектит брэнд и идёт fast-path: invoke с props+children, mount результата через `mountChild`. Никакого Custom Element, никакого DOM-бокса. Show/Match принимают и eager JSX, и thunk. For всегда thunk (children — функция от item).

### 7. Suspense / async-aware rendering

`resource()` есть — отлично. Но в render-tree оборачивать ручками:

```tsx
{() => {
  if (data.loading.value) return <Spinner />;
  if (data.error.value) return <Err msg={data.error.value} />;
  return <Content data={data.data.value} />;
}}
```

Хочется:

```tsx
<Suspense fallback={<Spinner />}>
  <Content data={data} />
</Suspense>
```

Может быть streaming-friendly (постепенный рендер по мере резолва).

**Impact:** medium. Можно жить с thunk-pattern.

### 8. Lazy components / code-splitting helper

```ts
const HeavyEditor = lazy(() => import('./heavy-editor.js'));

@Component({ imports: [HeavyEditor] })
class App { ... }
```

Сейчас динамический импорт компонента приходится оборачивать самому: `import()` → ждать → `customElements.define` → render. Helper бы автоматизировал + интегрировал с Suspense.

**Impact:** для крупных SPA важно.

## P2 — для зрелости

### 9. Effect cleanup на signal-уровне `onCleanup()`

Solid имеет `onCleanup(fn)` — регистрирует cleanup на текущем reactive scope (effect / root / component). Альтернатива возвращаемой функции из effect'а — когда у тебя несколько cleanup'ов в одной effect'е:

```ts
effect(() => {
  const a = setInterval(...);
  const b = navigator.geolocation.watchPosition(...);
  onCleanup(() => clearInterval(a));
  onCleanup(() => navigator.geolocation.clearWatch(b));
});
```

Без `onCleanup` либо возврат-чейн (одна функция), либо ручной список.

### 10. Type-safe template values

Сейчас:

```ts
html`<div class=${someUnknown}>${x}</div>`
```

TS не проверяет что `someUnknown` это `string | Signal<string>`. Hole values типизированы как `unknown` в TemplateStringsArray.

Tagged-template типизация принципиально ограничена (TS не понимает контекст hole'а), но есть workaround — статический анализатор в `@flint/jsx-codegen` или дополнительная Babel/SWC step, который порождает типизированный invocation.

**Impact:** низкий приоритет, потому что **JSX уже даёт полную типизацию**. Для template-only кода — пробел.

### 11. Devtools / inspector

Сейчас debugging — `console.log`. Нет:
- Списка живых сигналов и подписчиков
- Графа reactivity dependencies
- Time-travel (undo/redo signal writes)
- Inspector компонентного дерева с props

Vue/Solid имеют DevTools extension. У Flint custom-element-based архитектура — браузерный elements inspector частично покрывает, но reactive граф не виден.

**Impact:** для крупных приложений важно. Для small/medium — без проблем без devtools.

### 12. SSR / Hydration

Сейчас Flint = client-only. Custom Elements рендерятся на клиенте, никакого DSD (declarative shadow DOM), никакой стриминг, никакой resumability.

Если когда-нибудь захочется SEO / fast TTFB / Edge rendering — придётся:
- Сделать версию `mount` которая работает на сервере (jsdom или специальный stub DOM)
- Сериализатор Component → HTML с маркерами для гидрации
- Хелперы на клиенте: подключиться к существующему DOM, не пересоздавая, а только подвязывая parts/effects

Очень крупная фича. Многие фреймворки начинают как client-only и потом долго добавляют SSR (или специально начинают с резюме). React → Next → server components — 10 лет эволюции.

**Impact:** для большинства SPA не критично; для public-facing → серьёзный gap.

### 13. Streaming HTML / progressive rendering

Связано с SSR. Не отрисовать всё сразу, а потоково.

### 14. ✅ Static analysis тегов для JSX *(сделано)*

Сейчас валидация `imports: [...]` работает только для tagged templates (`validateRegisteredTags` пробегается по `customTags`, найденным парсером шаблона). JSX-children — динамические JSXNode-объекты, нет статической инфы.

Можно сделать AST-walker в `@flint/vite` или TS-плагин, который собирает custom-tags из JSX и валидирует.

**Реализовано в `feat/jsx-static-validation` (commits `e25b4b1`, `4c1cfb4`).** Scanner в `@flint/jsx-codegen` собирает per `@Component` поля `imports: [...]` и dashed JSX тэги, использованные в теле. `validateJsxTags()` сравнивает: `not-imported` (тэг есть в проекте, но не в imports), `unknown` (тэг не объявлен — обычно cross-package). Vite plugin логирует `not-imported` после codegen. Programmatic API для CI gates.

### 15. Resource — production polish

Текущий `resource()` хорош (AbortController, race-safe). Нет:
- Cache по ключу с TTL
- Retry с backoff
- Mutation API + auto-invalidation (React Query style)
- Optimistic updates

Это можно вынести в `@flint/resource` поверх core'а.

## P3 — мелочи / nice-to-have

### 16. `derived()` с custom equality

```ts
const expensive = derived(() => heavyCompute(x.value), {
  equals: (a, b) => a.id === b.id,  // skip subscribers if id matches
});
```

Сейчас `derived` не принимает options. `signal()` принимает (`SignalOptions.equals`). Унифицировать.

### 17. `svg\`\`` tagged template helper

Сейчас `html\`<svg>...\`` парсится HTML парсером, который в общем-то правильно его поднимает — но если SVG-фрагмент **не** обёрнут в `<svg>`, парсинг сломается. `svg\`<path d="..."/>\`` ставил бы SVG-context явно.

JSX уже это решает per-element. Template — не очень.

### 18. `untrack` для одного значения

Сейчас:

```ts
const fresh = untrack(() => sig.value);
```

Может быть удобнее:

```ts
const fresh = peek(sig);  // вместо .peek() — функция-форма
```

Очень мелко.

### 19. Сигнал-helpers

- `pulse(value, duration)` — signal который сам сбрасывается через N мс
- `debounce(sig, ms)`, `throttle(sig, ms)` — но это уже есть в `@flint/utils`?
- `useTransition()` (low-priority updates)

### 20. Strict mode / dev double-render

React Strict Mode рендерит компоненты дважды чтобы поймать побочные эффекты. Опциональный режим "паранойя" в Flint — каждый effect/derived запускается дважды и сравнивается результат → ловит non-pure derived'ы.

## Что делать в первую очередь

| Приоритет | Что | Усилия | Impact | Статус |
|-----------|-----|--------|--------|--------|
| **P0** | cleanup return из effect | core change, ~30 строк | enormous UX win | ✅ done |
| **P0** | error boundary public API | новый компонент | safety for real apps | ✅ done |
| **P0** | `batch()` | core change, ~20 строк | semantic clarity | ⏳ open |
| **P0** | `readonly()` view сигнала | core helper, ~10 строк | API safety | ⏳ open |
| **P1** | `store()` через Proxy | новый модуль, ~200 строк | mutation ergonomics | ✅ done |
| **P1** | `Show`/`For`/`Switch` JSX comps | новый модуль, ~150 строк | JSX-only sugar | ✅ done |
| **P1** | Suspense + Resource integration | новый компонент | async-aware UX | ⏳ open |
| **P1** | Lazy components helper | новый helper | code splitting | ⏳ open |
| **P2** | static JSX-tag validation | codegen + vite | imports correctness | ✅ done |
| **P2** | SSR groundwork | major undertaking | only if needed | ⏳ open |

Из изначальных 20 пунктов реализовано **5** (1, 3, 5, 6, 14). Остаются P0: `batch()` и `readonly()` — копеечная реализация, большое API-влияние. Дальше — Suspense, lazy.

## Что уже есть и крепко стоит

Для перспективы — список **уже реализованных** фич core'а, чтобы не упустить из виду:

- **Signals** — `signal`, `derived`, `effect`, `untrack` + cycle detection (sync + MAX_RERUNS)
- **Templates** — `html\`\``, кэширование по `strings` identity, smart walker, marker-based parts
- **JSX** — full tagged-template+JSX dual front-end, общая Part-машинерия в `parts.ts`
- **Custom Elements** — `@Component` decorator, `FlintElement` base, hierarchical injector, shadow/light DOM
- **Lifecycle** — `onMount`, `onUnmount`, `disconnectedCallback` cleanup chain
- **DI** — `inject`, `provideRoot`, `InjectionToken`, `forwardRef`, hierarchical resolution, cycle detection
- **Reactive props** — `input`, `input.required`, `output` с typed CustomEvent
- **Refs** — `ref()` factory, both object and callback forms, **reactive ref signals** (added this week)
- **Resource** — `resource()` с AbortController и race-safe latest-wins
- **Styles** — `css\`\``, `adoptedStyleSheets` через shadow root
- **Reconciler** — keyed + indexed, `moveBefore` для Custom Elements (Chromium 133+), DocumentFragment batching, mixed template+JSX в одном списке
- **SVG** — полные types (~50 элементов), namespace propagation через materializer + reconciler
- **Dev mode** — `setDevMode`, `warnOnce` с dedup, tag validation, key warnings (no-keys / mixed-keys / dup-key)
- **Error boundaries** — `_buildErrorFallback` на компоненте + composable `<error-boundary>` через `flint:error` event
- **`store()`** — deep reactive Proxy, per-key signals, array mutators обёрнуты
- **Control-flow JSX** — `Show`/`For`/`Switch`/`Match`/`Otherwise` через branded функции
- **Effect cleanup** — `effect(() => { ...; return cleanup; })`

Это уже **довольно полная** база для production-приложений среднего размера. Главные пробелы — async story (Suspense), SSR, devtools.

---

## P4 — новые идеи

После реализации первой пятёрки фич всплыли новые векторы развития. По убыванию полезности:

### 21. Глобальный сторе (singleton-store без DI)

`store()` сейчас живёт там, где его создали. Для DI используется `@Component({ providers: [TodoStore] })`. Но для **глобального state** (текущий пользователь, theme, feature flags) DI избыточен — нужен просто экспорт.

```ts
// store/auth.ts
export const auth = store<{ user: User | null; loading: boolean }>({
  user: null,
  loading: false,
});

// любой компонент
import { auth } from '../store/auth.js';
render() {
  return <div>{auth.user?.name ?? 'Anonymous'}</div>;
}
```

Это уже **работает** — `store()` экспортируется и можно импортировать. Просто нужно зафиксировать паттерн в docs + добавить пример в `examples/`. Реализация = 0 строк кода, чистый docs.

### 22. View Transitions API — компонент `<view-transition>`

Браузерное API `document.startViewTransition()` — мощный инструмент для animated transitions (свайпы между страницами, expand/collapse элементов). Сейчас пользователь должен оборачивать вручную:

```ts
if (document.startViewTransition) {
  document.startViewTransition(() => store.page = 'next');
} else {
  store.page = 'next';
}
```

Хелпер `viewTransition(fn)` или `<view-transition>` компонент:

```tsx
import { viewTransition } from '@flint/animations';

<button onClick={() => viewTransition(() => store.page = 'next')}>Next</button>
```

Под капотом — тот же feature-detect + fallback. Малая абстракция, большой UX-выигрыш для приложений где переходы важны (галерея, dashboards).

### 23. Animated signal — `tween(signal, ...)` / `spring(...)`

Когда сигнал содержит число и ты хочешь чтобы UI **плавно перешёл** между состояниями (не мгновенно). Vue / Solid / Motion имеют такие хелперы.

```ts
const value = signal(0);
const animated = tween(value, { duration: 300, easing: 'cubic-bezier(0.4,0,0.2,1)' });

// При value.value = 100, animated.value пробегает 0→100 через 300ms
// Components, читающие animated.value, видят промежуточные кадры (rAF tick).
```

Реализация: новый Signal который слушает source через subscribe, на каждое изменение запускает rAF-loop с interpolation. ~80 строк. Можно положить в `@flint/animations`.

### 24. Form-helpers — `<input bind:value={signal}>` syntax sugar

Сейчас two-way binding на input:
```tsx
<input
  value={name}
  onInput={(e) => name.value = (e.target as HTMLInputElement).value}
/>
```

Хочется:
```tsx
<input bind:value={name} />
```

Это можно сделать через JSX-prop-routing — `bind:foo` префикс детектится, создаётся attribute-write + event-handler пара. Аналог `attr:` / `prop:`. Полезно для форм с десятками input'ов.

Реализация: новая ветка в `classifyProp`, ~30 строк. Может пакетом `@flint/forms`.

### 25. CSS-in-JS интеграция через сигналы

Сейчас стилизация через `css\`\``/`adoptedStyleSheets` (статика) и CSS Modules (тоже статика). Реактивные CSS-variables работают:

```ts
const hue = signal(180);
element.style.setProperty('--hue', String(hue.value));
// + effect для обновления
```

Хелпер `bindStyle(element, '--hue', signal)` или JSX-prop `style:--hue={hue}` упростил бы. Использует обычные CSS-variables, не магия.

```tsx
<div style:--hue={hue} class="card">...</div>
```

В CSS: `background: hsl(var(--hue), 50%, 50%);`. Меняешь сигнал → CSS-переменная → весь CSS пересчитывается браузером бесплатно.

### 26. `derived()` с custom equality (поднимаем с P3 #16)

Тривиальная имплементация — переиспользует уже существующий `SignalOptions.equals`:

```ts
const items = derived(() => filter(allItems.value), { equals: shallowArrayEq });
```

`derived` сейчас игнорирует optional opts. Сделать его принимающим — копейки кода.

### 27. `untrack` shortcut — `peek(signal)`

Вместо `untrack(() => sig.value)`, помещаем:

```ts
import { peek } from '@flint/core';
const fresh = peek(sig);  // == sig.peek() но "одна точка вызова"
```

На самом деле каждый Signal уже имеет `.peek()`. Это просто синтаксический сахар + symmetry с `untrack`. ~3 строки.

### 28. Test utilities — `@flint/testing`

Для unit-тестов компонентов сейчас приходится:
- `document.createElement('my-thing')`
- Установить required inputs через `__setFromAttr`
- `document.body.appendChild()`
- `await flush()`
- Запрашивать `el.querySelector()`

Хелпер:
```ts
import { mount, fire, click } from '@flint/testing';

const el = mount(MyButton, { props: { label: 'Save', disabled: true } });
click(el.querySelector('button')!);
expect(el).toHaveTextContent('Save');
el.cleanup();
```

Под капотом — нормальная установка inputs + cleanup helper. Может уже частично есть в `@flint/testing`, но стоит подсмотреть и доработать.

### 29. HMR через partial component update (вместо full reload)

Сейчас при изменении файла с `@Component` — full page reload. Это безопасно (CustomElements registry — singleton, нельзя переопределить класс), но дорого: теряется весь state.

Идея: при HMR-патче файла,
- Создать новую версию класса
- НЕ вызывать `customElements.define` повторно
- Для каждого живого instance: остановить старый rendering, переписать prototype на новый класс, перерендерить с сохранением полей
- Сохранение signals/inputs/outputs гарантирует state preservation

Сложно, но Vite-плагины Solid / Lit делают похожее. Может сэкономить много времени в разработке крупных приложений.

### 30. `derived.async()` — derived с async fn

`derived(() => fetch(...).then(r => r.json()))` сейчас сломано (derived ожидает синхронный возврат). Для async есть `resource()`, но он тяжёлый (отдельный API).

Лёгкий `derivedAsync(async () => ...)` — Signal<T | undefined> который пересчитывается при изменении deps, race-safe (latest wins).

### 31. `selector(items, predicate)` — мемоизированный фильтр

Частый паттерн `derived(() => items.value.filter(p))` создаёт новый массив каждый раз. Если ничего не изменилось — это лишний alloc + reconciler-diff. `selector` мемоизирует:

```ts
const active = selector(todos, (t) => !t.done);
// active.value === active.value во времени, если содержимое не менялось
```

Тонкость в правильной мемоизации (поэлементное сравнение).

### 32. Лёгкая интернационализация — `i18n` через signal

Один сигнал с текущим языком + Map ключ→перевод. Возможно отдельный пакет `@flint/i18n`, но базовая интеграция через core (типизированный helper) была бы естественной.

### 33. `@Component({ keepAlive: true })` — preserve state на unmount

Когда роутер перестраивает страницу, компонент unmount'ится → теряется состояние. Vue имеет `<keep-alive>`. Эквивалент: `keepAlive: true` в конфиге компонента — на unmount не диспозим parts/injector, а замораживаем; на reconnect — размораживаем.

Сложно (нужен механизм заморозки signal-cascade), но даёт огромный UX-выигрыш для tab-like интерфейсов.

### 34. `derived().peek()` snapshot — debugger-friendly inspector

Сейчас debugging реактивности — через `console.log`. Хелпер `inspect(signal)` который возвращает структуру:
```ts
{
  value: 5,
  subscribers: 3,
  trackers: ['effectA', 'derivedB'],
  deps: [],   // что я слушаю (только derived/effect)
}
```

Полезно для отладки "почему этот эффект перезапускается". Дешевый шаг к devtools.

### 35. View update fences — `flush()` API

`await flush()` (или `await tick()`) — promise который резолвится после следующего flushEffects. Полезно в тестах:

```ts
button.click();
await flush();
expect(counter.textContent).toBe('1');
```

Сейчас работает `await Promise.resolve()` (microtask), но это implicit. Явный API понятнее + работает даже если в будущем эффекты переедут с microtask на rAF.

---

## Если бы реализовывать P4 — порядок

1. **P0**: `batch()` и `readonly()` (~50 строк суммарно) — выжимаем оставшиеся P0
2. **#21 Глобальный store-паттерн** — нулевой код, нужен только docs+пример
3. **#22 View Transitions helper** — ~30 строк, мощный UX
4. **#28 Test utilities** — практическая ценность для адопции
5. **#26 derived custom equality** — копейки
6. **#27 peek shortcut** — копейки

Остальное — по запросу.

Главный концептуальный пробел — **async story** (Suspense + lazy + улучшенный resource). Если делать большой шаг — это.
