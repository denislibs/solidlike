# Чего ещё не хватает в `@flint/core`

Аудит по убыванию полезности — что есть в зрелых фреймворках (Solid, Vue, React, Angular) и чего пока нет у нас.

## P0 — серьёзные пробелы

### 1. `effect()` без возврата cleanup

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

### 3. Error boundaries как публичный API

В коде есть `_buildErrorFallback` для render-throws, в `parts.ts` есть `writeRenderError`. Это **внутреннее**. Пользователь не может перехватить ошибки render'а конкретно для своего поддерева.

```ts
// Желательно:
<ErrorBoundary fallback={(err) => <div>Oops: {err.message}</div>}>
  <RiskyChild />
</ErrorBoundary>
```

Сейчас единственный механизм — `_buildErrorFallback` на самом компоненте (override метода). Это работает но не композируется.

**Impact:** для приложений с user-supplied content (markdown, plugins) — must have.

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

### 5. Deep / Mutation-style store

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

### 6. Control-flow компоненты для JSX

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

### 14. Static analysis тегов для JSX

Сейчас валидация `imports: [...]` работает только для tagged templates (`validateRegisteredTags` пробегается по `customTags`, найденным парсером шаблона). JSX-children — динамические JSXNode-объекты, нет статической инфы.

Можно сделать AST-walker в `@flint/vite` или TS-плагин, который собирает custom-tags из JSX и валидирует.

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

| Приоритет | Что | Усилия | Impact |
|-----------|-----|--------|--------|
| **P0** | cleanup return из effect | core change, ~30 строк | enormous UX win |
| **P0** | error boundary public API | новый компонент | safety for real apps |
| **P0** | `batch()` | core change, ~20 строк | semantic clarity |
| **P1** | `store()` через Proxy | новый модуль, ~200 строк | mutation ergonomics |
| **P1** | `Show`/`For`/`Switch` JSX comps | новый модуль, ~150 строк | JSX-only sugar |
| **P2** | SSR groundwork | major undertaking | only if needed |

Если выбрать **одну вещь** — **cleanup return из effect**. Это самая часто упускаемая фича, влияет на каждый второй use-case с DOM/listeners/timers, и стоит копейки в реализации.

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
- **Error boundaries** — `_buildErrorFallback` на компоненте (internal API), dev-gated render-error placeholder

Это уже **довольно полная** база для production-приложений среднего размера. Главные пробелы — async story (Suspense), error composition (boundaries как компоненты), и SSR.
