# Flint — Performance Optimization Plan

План оптимизаций для Flint, отсортированный по реальному ROI. Базовая идея: догнать Solid по mount/update без жертв в нашей архитектуре (Custom Elements + tagged-template-without-build + DI).

---

## Шаг 0 — Измерения (без этого нельзя)

> Без чисел любая оптимизация — догадка. Это **первая неделя** работы.

### Что нужно

- **js-framework-benchmark adapter** — стандартный harness. Solid там стоит ~1.05x от vanilla. Где сейчас Flint — никто не знает.
- **Micro-benchmark suite** в `packages/core/test/perf/`:
  - mount: 1000 простых компонентов
  - mount: 100 сложных компонентов (с deep nesting)
  - keyed list update: insert/remove/swap 1000 items
  - single signal update под 100 deep observers
  - cleanup: mass-unmount 500 items
- **Memory profile**: heap snapshot до/после 100 update cycles. Замер GC churn.

### Baseline должны включать

Все три config'а Flint:
- tagged templates (`html\`\``)
- JSX без pre-compile (через runtime `jsx()` factory)
- JSX **с** pre-compile pass (наш TS pre-pass из ветки `feat/jsx-to-template-compile`)

И сравнение со Solid + lit-html + raw DOM в качестве baseline.

---

## 🟢 Уровень 1 — Большие архитектурные win'ы

### #1 — Compile-time prop classification

**Что**: расширить `jsx-template-precompile.ts` так, чтобы каждый prop становился **прямым вызовом специализированного сеттера**, а не проходил через runtime `classifyProp + switch + commitPart`.

**Текущее runtime**:
```js
applyProp(el, 'class', cls, 'div')
  → classifyProp('class', 'div') → {kind: 'attribute', name: 'class'}
  → switch (kind):
       case 'attribute': commitAttribute(part, cls)
         → reactive(part, cls, write):
             if isSignal(cls) → effect(() => write(cls.value))
             write(val): setAttribute(part.node, 'class', val)
```

5 функций, switch, allocation объекта Part.

**После оптимизации**:
```js
_$setClassName(el, cls)
// Где _$setClassName это:
function _$setClassName(el, src) {
  if (isSignal(src)) effect(() => el.className = String(src.value));
  else if (typeof src === 'function') effect(() => el.className = String(src()));
  else el.className = String(src);
}
```

Один вызов, без switch. Без allocation Part. Прямое присваивание `className` (быстрее чем `setAttribute('class', …)` в ~10x по DOM benchmark'ам).

**Цена реализации**: ~3 недели.

- Расширить precompile: при serialize attr'а, если на compile-time знаем mapping (`class` → `_$className`, `style` → `_$style`, `onClick` → `_$delegate('click')`), генерировать прямой вызов вместо template hole.
- Добавить runtime helpers в `@flint/core` (~10 функций: `_$className`, `_$style`, `_$bool`, `_$prop`, `_$attr`, `_$ref`, `_$event`, `_$insert`).
- Не сломать существующие tagged-template path (там runtime classify остаётся).

**ROI**: ~20-30% mount speedup на типичном UI. Это та оптимизация, после которой Flint догоняет Solid по mount-time.

**Риск**: средний. Нужно поддерживать **два** runtime path'а (precompiled fast path + tagged template legacy path), пока `html\`\`` остаётся first-class.

---

### #2 — Inline keyed reconciler per `<For>`

**Что**: для каждого `items.map(item => <Template />)` в коде генерировать **специализированный reconcile-код** вместо вызова общего `reconcileKeyed`.

**Сейчас**:
```ts
items.map(it => html`<li key=${it.id}>${it.text}</li>`)
// → массив TemplateResult объектов (allocation N раз)
// → ChildPart передаёт в reconcileKeyed(parent, marker, prev, new)
// → reconcileKeyed строит Map по key, делает diff, moveBefore, insertBefore
```

Общий код. Каждый item — allocation TemplateResult + MountedItem + parts array.

**После**:
```js
// Кодоген генерирует:
_$keyedList(parent, marker, items, KEY_FN, CREATE_FN, UPDATE_FN);

const KEY_FN = it => it.id;
const CREATE_FN = it => {
  // inline template clone for <li><text></text></li>
  const el = _$liTpl.cloneNode(true);
  _$textContent(el, it.text);
  return { nodes: [el], parts: [/* text writer */] };
};
const UPDATE_FN = (item, it) => {
  // inline update specific to this template
  if (item.lastText !== it.text) {
    item.textNode.data = it.text;
    item.lastText = it.text;
  }
};
```

Inline всё. Никакого `sameShape`, никакого общего dispatch, минимум allocation.

**Цена реализации**: ~4 недели.

- Распознавать паттерн `array.map(... template-expr)` в pre-compile pass.
- Codegen рекомендованного skeleton'а + update logic.
- Не ломать общий reconciler для случаев которые pre-compile не покрывает.
- **LIS-оптимизация** для optimal moves (~30 строк дополнительно): Vue 3 делает longest increasing subsequence, минимизирует `moveBefore`. На развороте 1000 элементов — 999 moves vs log(N).

**ROI**: ~30-50% speedup на keyed list operations. На «1000 swap rows» benchmark — самый видимый win.

**Риск**: высокий — кодоген сложный, потенциал багов. Нужны тесты на каждый edge case.

---

## 🟡 Уровень 2 — Средние идеи

### #3 — Event delegation

**Что**: один listener на корне приложения вместо одного listener на каждый `onClick`.

**Сейчас**: `<button onClick={fn}>` → `button.addEventListener('click', fn)`. На 1000 кнопок — 1000 listeners.

**После**: один `document.addEventListener('click', e => dispatch(e))` ловит bubbling click. WeakMap `node → handler` хранит куда послать.

**Цена**: ~1 неделя. Простой код, но нужно правильно работать с:
- `stopPropagation` — handler должен возможность остановить распространение.
- `composedPath` — для shadow DOM.
- Прохождение через Shadow DOM (если когда-то добавим shadow=open).
- `preventDefault` — handler должен возвращать значение или модифицировать e.

**ROI**: для типичного приложения **низкий** (десятки kb памяти на 1000 listeners). Для приложений с **очень** большими keyed списками (data-tables, виртуализация) — **высокий**.

**Риск**: низкий. React/Solid делают так же успешно.

---

### #4 — Inline single-dep tracker

**Что**: `effect`/`derived` чаще всего зависят от **одного** сигнала. Сейчас они носят `Set<Signal>` для deps — Set дорогой (allocation, iteration overhead).

**Сейчас**:
```ts
class EffectImpl {
  deps: Set<Signal> = new Set();
  // GC, hash table, iteration cost
}
```

**После**:
```ts
class EffectImpl {
  deps: Signal | Set<Signal> | null = null;
  // single-dep fast path: just one ref
}
```

Когда `deps.size <= 1` — храним просто ref. При втором dep — апгрейд в Set.

**Цена**: ~1 неделя. Аккуратная замена в `signal.ts` + тесты.

**ROI**: микро-оптимизация. ~5% на mount/update в типичном dashboard'е (10k реактивных точек). Memory ~30% меньше per effect.

**Риск**: низкий — изолированный refactor.

---

## 🟠 Уровень 3 — Микро

### #5 — Bulk dispose

**Что**: при mass-unmount (закрыли modal с 500 items) сейчас каждый part вызывает `disposePart` → `effect.dispose()` → iterates deps → каждый signal `trackers.delete(effect)`. O(N×M).

**После**: помечать tracker'ов «owner-tag». При mass-unmount проходить signals **один** раз, удалять группой.

**Цена**: ~2 недели. Нужен reverse-index или tagging.

**ROI**: заметен только при mass-unmount UX (закрытие больших списков, переход между routes с длинными pages). На типичной странице — невидим.

**Риск**: средний — нужен правильный invariant что owner-tag консистентен.

---

## 🔴 Что НЕ оптимизировать

Перечислю anti-list — то, что выглядит как оптимизация, но даёт мало или ломает что-то ценное:

| Идея | Почему НЕТ |
|---|---|
| ❌ Объединить несколько Parts в один effect | Потеряем гранулярность DOM updates. Каскадная инвалидация. |
| ❌ Async scheduling DOM writes через rAF | Сломает sync semantics microtask. Нелепо без concurrent mode. |
| ❌ Owner tree unification | Большой refactor ради concept clarity. Perf не растёт. |
| ❌ Replace dom-expressions целиком | Тесно сопряжён с Solid reactive, vendoring опасен. |
| ❌ Skip-effect для статических значений | Уже есть в `reactive()`. |
| ❌ DocumentFragment для update | Уже есть для initial mount. Для update сломает sync. |

И отдельно:

- **❌ `<Suspense>` сейчас** — это **feature**, не оптимизация. Сначала perf, потом UX-features.

---

## Конкретный план на месяц

Если выделить **один месяц** на perf и ничего больше не делать:

```
Неделя 1: Benchmark suite
   ✓ js-framework-benchmark adapter для Flint
   ✓ 5 micro-benchmarks (mount, update, list ops, memory)
   ✓ Baseline numbers: где мы сейчас vs Solid
   ✓ CI integration — bench на каждом PR

Недели 2-4: Compile-time prop classification (#1)
   ✓ Расширить pre-compile pass
   ✓ Добавить runtime helpers (_$className, _$style, _$bool, ...)
   ✓ Не сломать tagged-template path
   ✓ Run benchmarks → ожидаемо +20-30% mount

Недели 5-8: Inline keyed reconciler (#2)
   ✓ Распознать map-pattern в AST
   ✓ Codegen specialized reconcile
   ✓ LIS-оптимизация перестановок
   ✓ Edge case тесты
   ✓ Run benchmarks → +30-50% on list ops
```

После этого Flint должен по synthetic benchmarks стоять **очень близко** к Solid:
- Mount: возможно на 5-10% медленнее (compile-time vs runtime template parsing).
- Update: **pair** с Solid.

### Опционально (если останется время)

- **Event delegation** (1 неделя) — для приложений с большими списками.
- **Inline single-dep tracker** (1 неделя) — memory + микро-speed.
- **Bulk dispose** (2 недели) — для mass-unmount UX-flows.

---

## Главный принцип

**Сначала measure, потом optimize.** У нас сейчас может быть так, что 80% perf хуже Solid'а — это **одна** конкретная горячая точка в `parts.ts` или `reconciler.ts`. Маленький fix может дать большой win, не требуя ни компилятора, ни архитектурных переделок.

Поэтому **первый шаг — bench**. Это не звучит сексуально, но это правильный путь.

Без чисел любая оценка ROI выше — догадка. С числами — можно фокусироваться на единственной правильной оптимизации.

---

## Связанные документы

- [`signals-and-rendering.md`](./signals-and-rendering.md) — как работает реактивность и обновление DOM.
- [`reconciler.md`](./reconciler.md) — детали keyed/indexed reconcile логики.
- [`context-per-call-stack.md`](./context-per-call-stack.md) — фундамент tracker системы.
- [`rendering-and-reconciling.md`](./rendering-and-reconciling.md) — простое объяснение rendering pipeline.
- [`core-gaps.md`](./core-gaps.md) — features list, частично пересекается с этим планом в P0/P1.
