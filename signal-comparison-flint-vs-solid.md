# Сравнение реактивных движков: Flint `signal-v2.ts` vs Solid `signal.ts`

Дата: 2026-06-06. Ветка: `feat/owner-tree`.

Все ссылки на файлы абсолютные:
- F = `/Users/denisurevic/Documents/framework-frontend/packages/core/src/signal-v2.ts`
- S = `/Users/denisurevic/Documents/framework-frontend/references/solid/packages/solid/src/reactive/signal.ts`

---

## Краткая выжимка (TL;DR)

**Что общее (специально перенято):** Owner-tree, object-literal Computation, sources/sourceSlots arrays, STALE/PENDING/CLEAN, runComputation swap, cleanNode каскад, lookUpstream/markDownstream — всё это структурно совпадает.

**Где Flint меньше Solid:**
- Никаких transitions/suspense/shadow-graph (`tValue`, `tState`, `tOwned`) — это ~5-7 полей на каждой структуре и ветка в каждой горячей функции.
- Нет DevHooks, `sourceMap`, `name`, `IS_DEV` — нет накладных проверок.
- Нет `createComputed`, `createReaction`, `createResource`, `createDeferred`, `on`, `onMount`, `createContext`, ExternalSource.

**Где Flint иначе:**
- **Бипартитная очередь** vs одна Solid'овская. Pure → sync `pending`, user → `asyncEffects` через microtask. Контракт v1 "writes coalesce в один re-run".
- **Topo-sort по `depth`** на каждом drain — глобальная гарантия parent-before-child даже между ветками. Solid обходится ancestor-walk.
- **4-уровневая cycle detection**: `running` флаг на `Computation`, `MAX_WAVE_ITERS=100` в обоих дрейнах, sync проверка self-write в `writeSignal` (бросает прямо в setter caller'а, не через 100 микротасков). У Solid только `Updates.length > 10e5`.

**Где Flint больше:**
- Facade слой: `SignalImpl` class (подклассуемый для `InputSignalImpl`), `signal()`/`derived()` возвращают Signal-shape с `.value`, `effect()`/`renderEffect()` возвращают **disposer**.
- Hard-kill в disposer: `asyncEffects.delete + cleanNode + node.fn = null + detachFromOwned`. Solid просто делает `cleanNode`.
- `flushSync` — нужен у нас потому что user-effects async; у Solid не нужен.
- `derived()` lazy (первое вычисление при первом `.value`). Solid `createMemo` eager.

**Perf-trade-offs:** Flint hot-path короче (нет transition-веток на каждой функции), но платит за `queue.sort(byDepth)` на каждом drain + microtask hop на user-effects + sync-cycle-walk по observers в `writeSignal`. Net-результат на krausest — `1.08x vanilla` (победа над Solid на create/replace/swap/remove, паритет на append/clear).

---

## 1. Базовые структуры данных (Computation / Owner / SignalState)

### Owner

| Поле | Solid (S:95-102) | Flint (F:62-73) |
|---|---|---|
| `owned` | есть | есть |
| `cleanups` | есть | есть |
| `owner` | есть | есть |
| `context` | `any \| null` | `Record<symbol, unknown> \| null` (строже) |
| `sourceMap?` | есть (DevTools) | **нет** |
| `name?` | есть (DevTools) | **нет** |
| `depth` | **нет** | **есть** (F:72) — числовая глубина для топосорта |

### SignalState

| Поле | Solid (S:85-93) | Flint (F:84-89) |
|---|---|---|
| `value` | есть | есть |
| `observers`/`observerSlots` | есть | есть |
| `comparator`/`equals` | `comparator?` | `equals: …\|null` |
| `tValue?` | **есть** (shadow для transition) | **нет** |
| `name?` / `internal?` | DevTools / SSR | **нет** |
| `extends SourceMapValue` | да | нет |

### Computation

| Поле | Solid (S:104-115) | Flint (F:111-141) |
|---|---|---|
| `fn` | `EffectFunction<…>` (не null) | `((cur:unknown)=>unknown) \| null` (для hard-kill) |
| `state` | есть | есть |
| `tState?` | **есть** (shadow) | **нет** |
| `sources`/`sourceSlots` | есть | есть |
| `value?` | `Init` | `unknown` |
| `updatedAt` | `number \| null` | `number` (init 0) |
| `pure` | есть | есть |
| `user?` | **есть** (флаг user-effect → runUserEffects) | заменён на `pure=false` + отдельную очередь |
| `suspense?` | **есть** | **нет** |
| `sync` | — | **есть** (F:125) — true для renderEffect |
| `running` | — | **есть** (F:133) — флаг для синхронной cycle-detection |
| `depth` | — | **есть** (F:140) — для topo-sort по глубине |

### Memo

Solid (S:407-410): `Memo extends SignalState & Computation`, плюс `tOwned?` (children, созданные внутри transition).
Flint (F:144-146): `Memo extends Computation & SignalState`. **Нет** `tOwned`.

### Transition / DevHooks

Solid (S:117-127): целый `TransitionState` объект (`sources`, `effects`, `promises`, `disposed`, `queue`, `scheduler`, `running`, `done`, `resolve`).
Solid (S:64-75): `DevHooks` — `afterUpdate`, `afterCreateOwner`, `afterCreateSignal`, `afterRegisterGraph`.

В Flint обоих **нет**.

### Что Flint добавил

- `sync: boolean` — флаг "это render-effect, который должен идти в `pending`".
- `running: boolean` — синхронное обнаружение self-reference (F:133, использовано в F:377-378 и F:417-423, F:538-540).
- `depth: number` — для `byDepth` сортировки в дрейне (F:696-698).
- `context` ужесточён до `Record<symbol, unknown>`.

### Что Flint убрал

- Transition (tValue/tState/tOwned).
- `user?`, `suspense?` поля.
- `name?`, `sourceMap?`, `internal?` (DevTools).
- ExternalSource hook в `createComputation` (S:1475-1497).

---

## 2. Модель планирования

### Solid: одна очередь + Effects

Solid (S:59-60, 1537-1603): два массива `Updates` (для pure) и `Effects` (для user) на модуле, оба наполняются внутри `runUpdates`. `completeUpdates` гонит сначала `Updates` (через `runQueue` или `scheduleQueue` если транзиция), потом разбирается с Transition'ом, потом гонит `Effects` через `runUserEffects` (S:1627-1649) — там сначала прогоняются **не-user**, а потом user-effects одним рекурсивным `runUpdates`.

Ключевое: **всё в одной "волне"** — user-effects сохраняются в `Effects[]` и сливаются на той же микротаске, не через `queueMicrotask`. Если ничего не происходит — flush синхронный к концу `runUpdates`.

### Flint: бипартитное расщепление

Flint (F:160-170): `pending: Computation[]` (только pure — memos + renderEffects) и `asyncEffects: Set<Computation>` (user effects).

- Pure (`pure=true`) → `pending` → синхронный дрейн в той же волне `writeSignal`.
- Не-pure (`pure=false`) → `asyncEffects` + `queueMicrotask(flushAsyncEffects)` (F:176-182).

`flushAsyncEffects` (F:184-220) сам выходит на fixed-point с собственным MAX_WAVE_ITERS и **топосортирует по `depth`** перед прогоном.

`runUpdates` (F:643-690) тоже сортирует pending по depth (F:680) — гарантия "parent перед child".

### Почему так

Контракт v1 Flint требовал: несколько `signal.value = x` подряд внутри тика → **один** re-run user `effect()`, через microtask. Render-effects (DOM binding) обязаны быть синхронными — иначе DOM не консистентен на момент возврата из setter'а. Бипартитное расщепление формализует это.

### Trade-offs

- **+** Чёткая граница "sync DOM / async user code" — нет необходимости в флаге `user?` на каждом узле.
- **+** Топосорт по `depth` (а не по порядку push) → детерминированный порядок parent→child даже когда write случился в случайном узле.
- **−** Два независимых счётчика итераций (F:191 в `flushAsyncEffects` и F:658 в `runUpdates`) — runaway может срабатывать дважды на разных границах.
- **−** Microtask overhead: даже один `effect()` ждёт `queueMicrotask` на каждом re-run.
- **−** `flushSync` (F:1263-1269) теперь должен явно дёргать обе очереди.

---

## 3. Обнаружение циклов

### Solid

Только один защитник — `Updates.length > 10e5` в `writeSignal` (S:1358-1362) → "Potential Infinite Loop Detected". То есть лимит на размер очереди, а не на количество итераций. Если cascade крутится по 10 узлов 100к раз — Solid это пропустит (но в большинстве патологий очередь раздувается).

Других explicit cycle-checks нет. Лимита по числу drain-итераций тоже нет — `completeUpdates` идёт линейно.

### Flint

Четыре уровня защиты:

1. **Синхронная самозапись** (F:417-423): в `writeSignal`, если текущий `Listener.running === true` и среди наблюдателей этого сигнала есть сам `Listener` — `throw` прямо в stack-trace вызывающего setter'а. Это поверх Solid: эффект, который читает и пишет тот же сигнал, диагностируется немедленно, а не после 100 микротасков.
2. **Reading own value during compute** (F:377-378 в readSignal, F:538-540 в runComputation) — проверка `node.running`.
3. **MAX_WAVE_ITERS = 100** (F:692, F:668) — лимит на итерации синхронного дрейна.
4. **MAX_WAVE_ITERS** в `flushAsyncEffects` (F:191-205) — то же для async-очереди, но не бросает (мы внутри microtask), а логирует.
5. **`pending.length > 1e6`** (F:439-442) — аналог Solid'овского `10e5`.

Концептуальная разница: Flint оптимизирован под "не зависай UI, бросай быстро"; Solid — "доверяй пользователю, не делай лишних проверок".

---

## 4. createRoot / createMemo / createEffect / createRenderEffect

### createRoot

Solid (S:150-185): принимает опциональный `detachedOwner`, имеет dev-mode ветку с warning при детачнутом disposer. Закладывает `cleanNode(root)` в `untrack(...)` (S:172).

Flint (F:854-872): без `detachedOwner`. Просто создаёт `root` объектом и зовёт `cleanNode(root)` напрямую. Inheriting `context` из текущего Owner (F:859) — но `owner: null`.

### createMemo

Solid (S:442-465): возвращает `readSignal.bind(c)` (просто Accessor). Поддерживает Transition — если `Scheduler && Transition.running`, кладёт в `Updates` без вычисления.
Flint (F:781-800): возвращает `() => readSignal(c)` (стрелка). Никакой Transition-логики.

### createEffect

Solid (S:360-371): создаёт Computation, ставит `c.user = true` (если не `render: true`), вешает Suspense-контекст, и **кладёт в `Effects!` если есть** иначе сразу `updateComputation(c)`. Так первый run может отложиться до завершения родительской волны.

Flint (F:823-830): `createComputation(..., pure=false, STALE, sync=false)`, потом **сразу** `updateComputation(c)`. Первый run всегда синхронный; деферренность только для re-run'ов (через `asyncEffects`).

Solid `createEffect` действительно **post-render-deferred даже на первый run** (если волна уже идёт). Flint этого не делает.

### createRenderEffect

Solid (S:329-337): тот же шаблон, что и `createEffect`, но `pure=false` — там `pure=false` (S:334) и сразу `updateComputation`. То есть в Solid обычный render-effect это `pure=false, user=undefined`. В Updates/Effects попадает по `o.pure`, не по user-флагу.
Flint (F:808-815): `pure=true, sync=true`. Это значит Flint renderEffect ходит в `pending` (а не в asyncEffects), что **противоположно** Solid'у. В Solid render-effects попадают в `Effects[]` (но синхронно дрейнятся всё равно). У Flint они идут в синхронной части.

Это семантически примерно эквивалентно, но достигается по-разному.

### Возвращаемое значение

Solid: всё это `void` (только memo возвращает Accessor).
Flint: `createEffect`/`createRenderEffect` возвращают `Computation` (F:811, F:826), чтобы фасадный `makeEffect` (F:1207-1244) мог построить disposer — `asyncEffects.delete + cleanNode + node.fn = null + detachFromOwned`.

---

## 5. Обработка ошибок

### Solid

- `castError` (S:1731-1734) — нормализация в Error.
- `handleError` (S:1744-1757) — лукапит `owner.context[ERROR]` (одна общая Symbol-константа, лениво создаётся при первом `catchError`/`onError`). Если внутри Effects-фазы — оборачивает в "псевдо-Computation" с одним `fn`, чтобы прогнать обработчик в нужном порядке.
- `catchError` (S:1024-1036) — создаёт **пустую Computation** как новый Owner, ставит на её context `[ERROR]: [handler]`. Поддерживает Transition (`Transition.sources.add(Owner)`).
- `onError` (S:1804-1814) с `mutateContext` (S:1816-1828) — DEPRECATED, мутирует context рекурсивно вниз по owned-tree.

### Flint

- `lookupErrorHandlers` (F:295-305) + `handleError` (F:312-322) — то же по сути: walk owner-chain, найти ERROR_HANDLERS list, прогнать.
- `catchError` (F:890-916) **не создаёт Computation**, а **меняет `Owner.context` на месте** (F:903-906) на копию-с-новым-обработчиком, потом восстанавливает в finally. Работает даже без Owner (sync try/catch внутри fn — F:898-900, hadOwner).
- Нет аналога Solid'овского "оборачиваем обработчик в псевдо-Computation для Effects-фазы". Обработчик зовётся синхронно прямо в `handleError`.
- В `runComputation` при ошибке (F:549-562) Flint **очищает owned-subtree** перед вызовом handleError — Solid делает то же (S:1401-1411), но только если `pure`.

Ключевая разница: Solid стратегичнее (Transition-aware, defer in Effects); Flint простее (sync stack walk, без отложенности).

---

## 6. Transitions / concurrency

Flint **не имеет** ничего.

Что в Solid задействовано (то, что пришлось бы добавить):

- `Transition: TransitionState | null` (S:52) — модульное состояние.
- `tValue?` на SignalState (S:89), `tState?` на Computation (S:107), `tOwned?` на Memo (S:409).
- `Scheduler` (S:53) + `enableScheduling` (S:1062-1064).
- `startTransition` (S:1073-1102) — Promise-based; собирает write'ы в shadow-graph.
- `useTransition` / `transPending` (S:1105, S:1120-1122).
- Транзакционная ветка в `writeSignal` (S:1336-1342, 1348-1356) — параллельная запись в `tValue`.
- Транзакционная ветка в `readSignal` (S:1294-1307, 1328) — выбор `tState`/`tValue` если внутри transition.
- Транзакционная ветка в `createComputation` (S:1453-1456), `createMemo` (S:460-462), `createComputed` (S:304), `createRenderEffect` (S:335).
- `runTop` (S:1505, 1514, 1519-1525, 1526-1533) — disposed-set check, ancestors with tState.
- `lookUpstream`/`markDownstream` (S:1652-1664, 1667-1678) — tState ветки.
- `scheduleQueue` (S:1609-1625) — отдаёт элементы через `Scheduler!()`.
- `completeUpdates` (S:1563-1597) — finish-transition блок: коммит `v.value = v.tValue`, очистка disposed, переход `tOwned → owned`.
- `cleanNode` (S:1700-1717) — ветка `tOwned`, `reset(node, true)` для pure в running-transition.
- `reset` (S:1721-1729) — собственная функция, добавляет в `Transition.disposed`.
- `Suspense` integration: `SuspenseContext`, `c.suspense`, `useContext(SuspenseContext)` (S:367-368, 397-399), `runTop` suspense-bailout (S:1508), `createResource` весь блок (S:580-761) с `loadedUnderTransition`.

Surface area: ~5-7 новых полей на каждой структуре, отдельный объект состояния, ветки в каждой "горячей" функции (read/write/runTop/lookUpstream/markDownstream/createComputation/updateComputation/cleanNode/completeUpdates), Promise-ориентированный API.

---

## 7. External sources

Solid (S:54-57, 129-137, 1267-1290, 1475-1497): `ExternalSourceConfig`, `enableExternalSource`, `ExternalSource { track, dispose }`, и интеграция в `createComputation` — если конфиг есть, оборачивает `c.fn` в `track`-функцию с собственной trigger-парой. Поддерживает chaining (S:1271-1289).

Flint: ничего.

Что Flint **дополнительно** пропустил (мелочи, но связанные):
- Кастомный `equals: false` через объект — Solid (S:233): `signalOptions` мерджится; Flint (F:766) обрабатывает `equals === false` особым случаем (`() => false`), но без объекта-по-умолчанию.
- `createComputed` отсутствует целиком (S:298-306).
- `createReaction` (S:386-405) — отсутствует.
- `createDeferred` (S:782-806) с requestCallback — отсутствует.
- `createResource` (S:580-761) — отсутствует.
- `on` (S:965-987), `onMount` (S:995-997) — отсутствуют.
- `children` (S:1233-1243), `resolveChildren` (S:1759-1775) — JSX-specific, в `signal-v2.ts` отсутствует (но это и не задача движка).
- `createContext`/`useContext` (S:1198-1219) — отсутствует (у Flint вместо этого DI через `Owner.context[DI_PROVIDERS]`, F:991-992).
- `getSuspenseContext` (S:1262-1264) — отсутствует.

---

## 8. Что Flint добавил поверх Solid

### Facade-слой (F:998-1269)

- **`SignalImpl` class** (F:1042-1091) — экспонирует `.value` getter/setter, `peek()`, `subscribe()`. Подклассуем (`@flint/element` extends для `InputSignalImpl`).
- **`signal()` factory** (F:1095-1097) — возвращает `new SignalImpl(...)`.
- **`derived()`** (F:1102-1158) — возвращает Signal-shape объект с getter/setter (setter throws). Внутри держит `subs: Set<(v)=>void>` и `startDerivedSubLoop` (F:1163-1175), который через `createRoot + createRenderEffect` мостит memo → callback-subscribers.
- **`effect()` / `renderEffect()`** (F:1194-1205) — возвращают **disposer**. Solid возвращает `void`.
- **`makeEffect`** (F:1207-1244) — wraps fn, чтобы если она вернула функцию — зарегистрировать как onCleanup. Disposer делает hard-kill: `asyncEffects.delete(node)` + `cleanNode(node)` + `node.fn = null` + `detachFromOwned(owner, node)`.
- **`EffectOptions.owned: false`** (F:1178-1183, F:1231-1233) — opt-out из родительской дисциплины: detach сразу, единственный путь дисpose — ручной disposer.
- **`flushSync`** (F:1263-1269) — дренирует обе очереди синхронно. У Solid нет аналога (всё уже синхронно).
- **`setOwner`/`createOwner`** (F:249-269) — публично, для интеграции с Injector. Solid не экспонирует это.

### Sync cycle detection в writeSignal

Уже описано в §3. Solid этого вообще не делает — он надеется на `Updates.length > 10e5`.

### Hard-kill в disposer'е

F:1235-1243. `node.fn = null` означает, что любой straggler (write, который попал в очередь до disposer'а, но runComputation вызовется после) станет no-op через guard в F:537 (`if (node.fn === null) return;`) и F:585. У Solid нет понятия "hard-kill" — disposer там это `cleanNode` через `createRoot`, который сбрасывает sources/observers, но fn остаётся.

### `depth`-based topo-sort

F:140, F:696-698. Solid использует ancestor-walk в `runTop` (S:1510-1516) — лезет вверх по owner-chain до dirty parent'а и обновляет сверху вниз. Это даёт корректность parent-before-child **в пределах одной owner-цепочки**. Flint добавляет глобальную сортировку очереди по depth — корректность parent-before-child **между разными ветками дерева** в одной волне. Это сильнее.

---

## 9. Различия, влияющие на производительность

### + В пользу Flint

- **Меньше веток в hot path.** `readSignal` (F:369-394) vs Solid (S:1293-1330): Solid делает `runningTransition = Transition && Transition.running` и проверяет его на каждом branch. У Flint этой переменной нет — каждая ветка короче на ~3 проверки. То же в `writeSignal`, `markDownstream`, `lookUpstream`, `runTop`, `updateComputation`. На горячих сигналах это заметно (сотни тысяч read/write в секунду).
- **Нет shadow-полей** в SignalState/Computation/Memo. Меньше памяти на узел, лучше cache-locality. Hidden class на ~3 свойства короче.
- **Нет DevHooks/sourceMap/name overhead** — нет проверок `IS_DEV && DevHooks.afterX && DevHooks.afterX(...)` (S:174, 248, 1499, 1601).
- **`derived()` lazy** (F:1107) — STALE на создании, первое чтение триггерит `updateComputation`. Solid `createMemo` (S:463) вызывает `updateComputation` сразу.

### − В пользу Solid

- **Microtask на каждый user-effect re-run** в Flint. Solid гонит всё в одной волне без `queueMicrotask`. На массовых write'ах в одном тике Flint платит цену перехода в microtask queue.
- **Сортировка `queue.sort(byDepth)`** (F:680, F:211) на каждом draine. `Array.sort` это O(n log n) с constant factor — против Solid'овского "просто бери в порядке push". На большом числе pending computations это видно.
- **MAX_WAVE_ITERS** = 100 — фактически постоянный счётчик инкремента+сравнения на каждый внешний loop. Дешёво, но не нулевое.
- **Sync cycle-check в writeSignal** (F:417-423) — линейный walk по observers ради сравнения с Listener. Срабатывает только когда `Listener.running` — это редко, но проверка `if (Listener !== null && Listener.running)` есть на каждом write.
- **`asyncEffects: Set<Computation>`** — Set vs array. Add/delete O(1), но iteration через `[...asyncEffects]` каждую итерацию (F:206) — выделение нового массива.

### Нейтрально

- `byDepth` сортировка стабильная (F:695), но в Solid порядок ancestor-walk даёт ту же гарантию иначе.
- Flint в `derived()` создаёт **отдельный root + renderEffect** на каждый первый `subscribe()` (F:1167-1174). У Solid `subscribe` нет вообще — это Flint-specific. Один effect на derived, не масштабируется хуже.

---

## 10. DevHooks / DevTools

Solid (S:64-75): `DevHooks` глобальный объект с 4 коллбэками. Вызывается в:
- `createRoot` (S:174): `afterCreateOwner(root)`.
- `createSignal` (S:248): `afterCreateSignal(s)` + `registerGraph(s)`.
- `createComputation` (S:1499): `afterCreateOwner(c)`.
- `completeUpdates` (S:1601): `afterUpdate()`.
- `registerGraph` (S:1156-1163) — пушит SourceMapValue в `Owner.sourceMap`.

Плюс `IS_DEV` константа (S:32) и dev-only поля `name?`, `internal?`, `sourceMap?`.

Flint не имеет ничего из этого. Никаких хуков, никакого `IS_DEV`, никаких `name`-полей. Solid-DevTools на Flint работать не будет без портирования всей этой инфраструктуры.

---

## Сводка крупных архитектурных решений

| Аспект | Solid | Flint |
|---|---|---|
| Очереди | `Updates` (pure) + `Effects` (user/render) в одной волне | `pending` (pure, sync) + `asyncEffects` (user, microtask) |
| Порядок re-run | Ancestor-walk в `runTop` | Глобальный topo-sort по `depth` |
| Cycle detection | `Updates.length > 10e5` | 4-уровневая (`running` flag + 2× `MAX_WAVE_ITERS=100` + `pending > 1e6`) |
| Transitions | Полный shadow-graph (tValue/tState/tOwned) | Нет |
| Suspense | Integrated | Нет |
| DevHooks | 4 коллбэка + sourceMap + IS_DEV | Нет |
| ExternalSource | enableExternalSource + per-Computation wrap | Нет |
| Public API | `[get, set]` tuple, `effect → void` | `signal().value`, `derived()`, `effect → disposer` |
| Subclassing API | Нет (closure-based) | `SignalImpl` class + protected `state` |
| Hard-kill disposer | Нет (cleanNode только) | `fn=null` + `asyncEffects.delete` + `cleanNode` + `detachFromOwned` |
| Sync cycle check | Нет | В `writeSignal` (F:417-423) |
| `flushSync` | Не нужен (всё sync) | Нужен (F:1263-1269) для дренажа async |
| Createsignal default `equals` | `===` через `equalFn` | `Object.is` |
| `createComputed` | Есть | Нет |
| `createReaction` | Есть | Нет |
| `createResource` | Есть | Нет |
| `createDeferred` | Есть | Нет |
| `children`/`on`/`onMount` | Есть | Нет |
| `createContext`/`useContext` | Есть (JSX-aware) | Заменены DI через Owner.context[DI_PROVIDERS] |

---

## Семантические расхождения, на которые стоит обратить внимание

1. **Flint user-effect re-run всегда отложен в microtask** — Solid этого не делает. Тест `set(); expect(effectRan).toBe(true)` пройдёт в Solid, но не в Flint (нужен `await Promise.resolve()` или `flushSync`).
2. **Flint renderEffect = `pure=true, sync=true`** — у Solid renderEffect это `pure=false`. Семантика "синхронно к концу волны" совпадает, но через разные механизмы.
3. **Flint `derived()` lazy** — первая вычисление откладывается до первого `.value`. Solid `createMemo` вычисляется сразу.
4. **Flint subscribe**-callback'и — отдельный канал помимо реактивного графа (`SignalImpl.subs`, `derived` через `startDerivedSubLoop`). Solid таких subscribe'ов не имеет.
5. **Sync cycle detection** в Flint выкидывает на месте setter'а, у Solid — в лучшем случае после переполнения очереди.
