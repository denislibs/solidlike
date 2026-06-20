# Flint — собственный путь к нереальной производительности

Альтернатива копированию Solid. Идеи где у нас есть архитектурная свобода которой
Solid не имеет, и где можно радикально выиграть.

---

## Откуда берётся "нереальная производительность"

Все мейнстрим-фреймворки строятся вокруг одного компромисса:
**runtime reactive graph vs compile-time inlined code**. Шкала:

```
react/preact ──── vue ──── solid ──── million ──── svelte 4 ──── vanilla
   (всё runtime)                                    (всё compile)
```

Чем правее — тем меньше runtime overhead, тем больше нужен компилятор.
Solid близок к runtime-границе оптимума.
**Чтобы их обойти — надо двигаться вправо**, в зону которую Solid сознательно
не занял (потому что они хотели runtime-универсальность для Hyperscript /
Hot Module Replacement / etc).

Мы — фреймворк с **жёсткой compiler-dependency**. Без `@flint/jsx-compiler`
JSX-режим не работает, без `@flint/vite` ничего не собирается. Мы можем
себе позволить **полагаться на компилятор гораздо сильнее чем Solid**.
Это наша единственная архитектурная свобода. **Использовать.**

---

## Идея 1: Block-level reactivity (Million-style)

**Суть**: в `<For>` 99% строк — это одна и та же форма шаблона с разными
значениями. Все 1000 рядов имеют одинаковую структуру
`<tr><td>id</td><td>label</td>...`. Зачем держать **N эффектов на каждое
поле каждого ряда**, если можно держать **1 эффект на всю строку**?

**Реализация**:
- Компилятор детектит `<For>{(r) => <tr>...</tr>}</For>` и эмитит
  **block template** — функцию-патчер строки
- На каждую строку — **один** Computation, читающий ВСЕ поля строки разом
- Block stores last-seen values в `cache: any[]`. На re-run:
  `foreach binding if (next !== cache[i]) { patch(); cache[i] = next; }`

**Цена**: per-row tracking теряется. Если у строки 5 полей и одно
меняется — пересчитается весь patch (5 if-checks вместо одного
effect-rerun). Но **trade-off часто выгодный**: 5 cheap if'ов дешевле
1 effect rerun (deps walk + Set add/remove + closure run).

**Что выигрывает**:
- `create 1k`: 2000 effects → 1000 effects (×2 быстрее на allocation)
- `select row`: ослабит наш 1000-effect-следящих-за-один-signal-pattern,
  потому что row-block не подписан per-row на selectedId — он subscribed
  на собственный block-state, который изменился только у одного.

**Million.js на krausest бьёт Solid** именно так. Можно адаптировать модель.

---

## Идея 2: Compile-time inlined patcher (Svelte-style без Svelte)

Сейчас компилятор эмитит:
```js
const tr = _$tmpl();
const td1 = tr.firstChild;
_$insert(td1, () => row.label.value);  // ← runtime wrapper
```

`_$insert` → проверка типа → `_$effect` → создание EffectImpl → setup tracking.

**Что эмитить вместо**:
```js
const tr = _$tmpl();
const td1 = tr.firstChild;
const _t1 = document.createTextNode(row.label.value);
td1.appendChild(_t1);
// Per-row patcher function:
return (next: Row) => {
  if (_t1.data !== next.label) _t1.data = next.label;
};
```

**Компилятор знает**:
- `row.label` — primitive
- `td1` — известный текстовый слот
- Никакой реактивный wrapper не нужен

Patcher вызывается из block-effect (см. Идея 1) или из `<For>` напрямую
при reorder.

**Что нужно**: serious compile-time анализ. Тип значения
(Signal vs primitive vs derived). Конкретная позиция в template. Когда
патчить. Это **3-4 недели нормального** compiler-development'а.

---

## Идея 3: Hybrid hot/cold signals

Сейчас все signals одного типа. Любой `signal(0)` — это `SignalImpl`
с `Set`/`Set`/`current`.

**Что если**:

**Hot signals** для per-row state в больших списках:
- Сторадж — **typed array** в общем буфере
- `signal(0)` в hot mode → `{kind: 'hot', bufferIdx: 12}`
- Read = `buffer[12]`, write = `buffer[12] = v; markHotIndex(12)`
- Все подписчики — **сами компиляторно-сгенерированные patcher'ы**,
  активируемые batch'ем:
  `for (let i = 0; i < dirtyIndices.length; i++) patchers[i](buffer[dirtyIndices[i]])`
- **Никаких Set, никаких observers, никаких аллокаций**

**Cold signals** для общего state:
- Обычная Solid-style модель

**Компилятор решает кто кто**: signals, объявленные внутри `<For>` mapFn →
hot. Глобальные / module-level → cold.

**Что выигрывает**: hot signal `read = arr[i]` это **3 нс** против
нашего `signal.value = ~30 нс`. На 1000 рядов × 2 hot signals × 1 read
per partial update = ~50µs сэкономили. На бенче это 5-10% улучшение
для partial update.

**Цена**: сложность. Два signal-runtime в одном core. Компилятор
должен правильно классифицировать.

---

## Идея 4: Zero-effect for proven-static expressions

Сейчас компилятор любую `{props.row.id}` оборачивает в effect (через
`_$insert(td, () => row.id)`). Это требует runtime check
`typeof === 'function'`.

Что если компилятор **доказывает на compile-time**, что выражение
никогда не меняется в течение жизни компонента?

```ts
const RowView = (props: { row: Row }) => {
  return <tr>
    <td>{props.row.id}</td>      {/* id — const поле row, не меняется */}
    <td>{() => props.row.label.value}</td>   {/* label — signal */}
  </tr>;
};
```

Компилятор:
- Видит `props.row.id` — нет signal access → **emit без wrapper'а**:
  `_$el.firstChild.textContent = props.row.id`
- Видит `() => props.row.label.value` — есть `.value` → wrap в effect

**Цена**: type-info нужен. Без TS-плагина или AST-аналитика этого не
сделать. **Долго**.

**Альтернатива**: дать пользователю manual hint через JSX namespace,
например `<td const>{props.row.id}</td>` или
`{/*@once*/ props.row.id}`. Уже есть `/*@once*/` маркер в нашем
компиляторе для component-props
(`jsx-compiler/src/index.ts:1310`). Расширить на все expression-сlot'ы.

---

## Идея 5: Template-level memoization

Сейчас `<RowView row={r} />` всегда создаёт новый `<tr>` через
template clone + populate.

**Что если** template — это не "клонировать каждый раз", а
"клонировать **только если ещё нет**"?

Реализация: per-row кэш `Map<rowKey, Element>`. При первом mount
строки — `clone + populate + cache.set(key, el)`. При диспозе строки —
НЕ удалять из cache, **отложить**. При повторном mount строки с тем же
key — **переиспользовать кэш**.

**Что выигрывает**: replace 1k с **повторяющимся** датасетом (хотя в
krausest replace всегда новые ids, бенч этого не покажет). В реальных
апп: пейджинация, фильтр — часто те же строки появляются заново.

**Цена**: leak risk, нужно LRU/TTL очистка. Сложно сделать правильно.

---

## Идея 6: Single global flush, не sync-on-write

Сейчас наш renderEffect синхронно flush'ит на каждом signal write.
Для 100-writes partial update это **100 микро-flush'ей**.

Solid использует bipartite очередь — write добавляет в Updates,
flush один раз.

Можем пойти дальше: **никакого автоматического flush** вообще, кроме
`requestAnimationFrame`. Все writes в течение кадра аккумулируются.
Flush на следующий rAF.

**Что выигрывает**: 100 writes → 1 flush. Меньше CPU, **главное —
меньше layout thrashing**.

**Цена**: тесты типа `sig.value = 5; expect(el.textContent).toBe('5')`
ломаются (нужен `await raf()`). У Solid тесты на `createRenderEffect`
тоже асинхронные → они приняли эту цену.

---

## Идея 7: Statically-typed DI без runtime lookup

Сейчас `inject(MyService)` делает Map.get в Injector chain. Каждый
inject в RowView × 1000 строк = 1000 lookups.

**Что если** компилятор знает структуру DI и эмитит прямую ссылку:
```ts
// before
const router = inject(RouterService);
// after compiler
const router = __scope3.routerService;
```

Реализация: AST-проход через все `inject(X)` calls, build static
graph. Heavy compiler work, но **inject() становится бесплатным** —
просто property access.

---

## Идея 8: Specialized list reconciler per call-site

Сейчас `mapArrayKeyed` — универсальный алгоритм. На каждом call-site
та же логика, та же 5-фазная reorder.

**Что если** компилятор анализирует call-site и эмитит специализированный
reconciler:

```ts
// <For each={rows} by={r => r.id}>{(r) => <Row r={r} />}</For>
// compiled:
const reconciler = makeSpecializedReconciler({
  keyFn: 'id',         // ← compile-time string for property access
  rowBuilder: makeRowFactory(/* template + bindings */),
  // No closure over mapFn — inlined
});
```

Реконсилер избавлен от runtime function calls для `keyFn` (это просто
`item.id`), от индирекции в `mapFn` (это всё inlined). Чистый цикл,
V8-friendly.

**Что выигрывает**: 30-50% на reorder operations (swap, reverse).
Близко к vanilla speed.

---

## Идея 9: Persistent DOM pool

Большие списки часто оперируют тем же количеством DOM-узлов (1000
rows in/out). Вместо `createElement → use → remove → GC`, поддерживать
**pool неактивных нод**.

При диспозе строки — node возвращается в pool. При создании новой —
берём из pool, перезаписываем содержимое. GC не задействован.

**Что выигрывает**: меньше GC pressure → меньше pauses в long-running
app.

**Цена**: complexity, edge cases (что если pool-node имеет лишние
attrs / event listeners). Решаемо.

---

## Идея 10: Direct WebGL / Canvas для горячих списков (radical)

100% не подойдёт для всех случаев, но: для **виртуализированных таблиц
на 100k+ строк** Canvas-rendered лист на пару порядков быстрее DOM.
Сделать опциональный backend `<For backend="canvas">` который рендерит
в Canvas, а не DOM.

**Out of scope** для общей перфы, но как opt-in для big-data UI'ев —
игровой changer.

---

## Приоритезированный путь

Если цель **обойти Solid на бенчмарках + быть лидером**:

### Phase A — быстрая победа (~3-5 дней)

1. **Block-level patching для `<For>`** (Идея 1). Самое результативное.
   Компилятор детектит pattern `<For>{(r) => <KnownShape>}</For>` и эмитит
   block-patcher. Все другие случаи fallback на текущий путь.
2. **`createSelector` API** + ad-hoc реализация (~50 LOC). Closes
   `select row`.

**Ожидаемый эффект**: geomean 1.07× → 0.95-0.98× vs vanilla. **Обгоним
Solid (1.04×).**

### Phase B — закрепить (~1 неделя)

3. **Compile-time static detection** для primitive-выражений
   (Идея 4 manual через `/*@once*/`). Закрывает `create 1k`.
4. **Specialized list reconciler per call-site** (Идея 8). Closes
   `replace 1k` + `reverse`.

**Ожидаемый эффект**: geomean 0.90-0.92×. **На пару процентов БЫСТРЕЕ
vanilla**, потому что компилятор может оптимизировать то что vanilla
руками не оптимизирует (например, `if (cache !== next)` skip writes).

### Phase C — radical (~2-3 недели)

5. **Hybrid hot/cold signals** (Идея 3). Per-row state в typed array
   buffer.
6. **Persistent DOM pool** (Идея 9). GC pressure ↓.

**Ожидаемый эффект**: geomean 0.85-0.88×. **Заметно быстрее vanilla
на realistic workloads**, потому что мы делаем меньше work чем vanilla
делает наивно.

---

## Главная интуиция

**Solid выбрал**: runtime-универсальный fine-grained tracking.
Дорого один эффект, но дёшево думать про модель.

**Наш путь**: **specialize compiler aggressively for the common
pattern** (list of rows with same shape, primitive bindings,
selector-style highlighting). Solid не делает этого, потому что хочет
работать без компилятора (Hyperscript) тоже.

**Million.js, vanjs, hummingbird** доказывают что это возможно. Все
три на krausest **бьют Solid** в среднем на 5-15%.

Свой путь = **сделать компилятор умнее**, а не реактивный layer ещё
тоньше.

---

## Сводная таблица

| идея | effort | риск | ожидаемый эффект | приоритет |
|---|---|---|---|---|
| 1. Block-level patching | 3-5 дн | средний | -10% on create/select | **A** |
| 2. Inlined patcher | 3-4 нед | высокий | -20% on create | C |
| 3. Hot/cold signals | 1-2 нед | высокий | -5% on partial | C |
| 4. Static detection | 2-3 дн (manual) | низкий | -5% on create | B |
| 5. Template memoization | 1 нед | средний | edge-case wins | C |
| 6. rAF-only flush | 2 дн | средний (API break) | -10% on burst writes | C |
| 7. Static DI | 1 нед | средний | -3% all ops | C |
| 8. Specialized reconciler | 3-5 дн | средний | -15% on reorders | **B** |
| 9. DOM pool | 1 нед | средний | -GC pressure | C |
| 10. Canvas backend | 1+ нед | низкий (opt-in) | virt. lists only | C |
| createSelector API | 0.5 дн | низкий | -50% on select row | **A** |
| Per-row Owner (mapArrayKeyed) | 0.5 дн | низкий | bug fix + perf | **A** |

**Phase A** даёт наибольший ROI и закрывает наши главные провалы
(select row, утечки в `<For>`). Стоит брать первой.
