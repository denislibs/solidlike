# Часть 2. `readSignal` + `writeSignal` — сердце реактивности

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

В Части 1 мы разобрали из чего сделан мир: типы, глобальное состояние, константы. Теперь смотрим **как этот мир движется** — две функции, через которые проходит вся реактивность: чтение и запись сигнала.

---

## 2.1. Mental model: что такое "signal" в Solid

Прежде чем читать код — нужно правильно представлять API.

```ts
const [count, setCount] = createSignal(0);
count();        // → 0  (это вызов функции, не свойство!)
setCount(5);    // → 5
count();        // → 5
```

В Solid signal — это **пара функций**:
- `count` — это `readSignal.bind(state)`. Вызов `count()` читает значение и подписывает текущий Listener.
- `setCount` — это closure, которая вызывает `writeSignal(state, newValue)`.

**Где живёт состояние** — в объекте `SignalState`, который ни один из этих двух callable не выставляет наружу. Он "захвачен" через `bind` и closure соответственно. Если потерять обе ссылки — signal становится недостижимым и собирается GC.

Сравни с нашим API:
```ts
const c = signal(0);
c.value;       // → 0  (это getter)
c.value = 5;
c.value;       // → 5
```

У нас signal — это **объект с getter'ом** (instance of `SignalImpl`). State хранится внутри как `this.state`. Это даёт subclass-ability (`InputSignalImpl extends SignalImpl`), но стоит одной property-lookup на каждое чтение vs Solid'овский прямой function call.

---

## 2.2. `createSignal` построчно (S:227-261)

```ts
export function createSignal<T>(
  value?: T,
  options?: SignalOptions<T | undefined>
): Signal<T | undefined> {
  options = options ? Object.assign({}, signalOptions, options) : signalOptions;

  const s: SignalState<T | undefined> = {
    value,
    observers: null,
    observerSlots: null,
    comparator: options.equals || undefined
  };

  if (IS_DEV) {
    if (options.name) s.name = options.name;
    if (options.internal) {
      s.internal = true;
    } else {
      registerGraph(s);
      if (DevHooks.afterCreateSignal) DevHooks.afterCreateSignal(s);
    }
  }

  const setter: Setter<T | undefined> = (value?: unknown) => {
    if (typeof value === "function") {
      if (Transition && Transition.running && Transition.sources.has(s)) value = value(s.tValue);
      else value = value(s.value);
    }
    return writeSignal(s, value);
  };

  return [readSignal.bind(s), setter];
}
```

### Строка S:233 — options merging

```ts
options = options ? Object.assign({}, signalOptions, options) : signalOptions;
```

Если `options` не задан → используем shared singleton `signalOptions` (S:39) **напрямую без копирования**. Если задан → создаём новый объект с defaults из `signalOptions`, поверх — user-options.

Почему это важно: 99% сигналов создаются без `options`. Эти 99% не платят за `Object.assign` вообще. Только если есть кастомный equals или name — будет одна аллокация на signal.

У нас в `SignalImpl` конструкторе (F:1043-1045) аналогично: если options нет, `equals` остаётся `null` и используется default `Object.is` в writeSignal.

### Строки S:235-240 — конструкция SignalState

```ts
const s: SignalState<T | undefined> = {
  value,                                     // user-provided initial value
  observers: null,                           // lazy alloc
  observerSlots: null,                       // lazy alloc
  comparator: options.equals || undefined    // null/false → undefined → fallback to ===
};
```

**Object literal с фиксированным порядком полей.** V8 создаёт hidden class по этому порядку. Все signal'ы → одинаковый hidden class → inline caching работает.

`observers: null` — lazy allocation. Пока никто не подписан (signal только что создан), массивы не выделяются. Это экономит ~80 байт на сигнал.

`comparator: options.equals || undefined` — тонкость:
- Если `options.equals === false` → comparator = `undefined` → в writeSignal будет fallback на `===`. **Wait!** Это значит что `equals: false` в Solid **не отключает** equality check? Смотрим writeSignal (S:1335): `if (!node.comparator || !node.comparator(current, value))`. Если comparator undefined → `!undefined === true` → пропускаем check, всегда обновляем. Ага, значит `equals: false` работает как "always trigger". OK.
- Если `options.equals === customFn` → comparator = customFn.
- Если `options.equals === undefined` (не задано) → `undefined || undefined = undefined` → fallback на `===`.

Семантика: **отсутствие comparator'а = `===`-проверка**. Comparator всегда возвращает true когда значения "равны" (т.е. НЕ нужно обновлять).

### Строки S:242-250 — dev registration

```ts
if (IS_DEV) {
  if (options.name) s.name = options.name;
  if (options.internal) {
    s.internal = true;
  } else {
    registerGraph(s);
    if (DevHooks.afterCreateSignal) DevHooks.afterCreateSignal(s);
  }
}
```

В prod (IS_DEV=false) — весь блок исчезает.
В dev:
- Сохраняем `name` (для DevTools отображения).
- Если signal — internal (создан фреймворком), не регистрируем в DevTools.
- Иначе — `registerGraph(s)` добавляет signal в `Owner.sourceMap` (S:1156-1163), и вызывается DevHooks-коллбэк.

`registerGraph` — это как Solid рассказывает DevTools "появился новый узел в графе". При unmount Owner — sourceMap чистится через `delete node.sourceMap` в `cleanNode` (S:1718).

### Строки S:252-258 — setter

```ts
const setter: Setter<T | undefined> = (value?: unknown) => {
  if (typeof value === "function") {
    if (Transition && Transition.running && Transition.sources.has(s)) value = value(s.tValue);
    else value = value(s.value);
  }
  return writeSignal(s, value);
};
```

Setter может принимать:
- Скаляр: `setCount(5)`.
- Updater function: `setCount(prev => prev + 1)`.

Различает их через `typeof value === "function"`. Если function — вызывает её с предыдущим значением. **Tricky case в transition**: если signal участвует в transition (`Transition.sources.has(s)`), updater получает `tValue` (shadow), не `value` (committed). Это даёт корректную семантику "writes within transition compose on each other before commit".

Под конец — `writeSignal(s, value)`. Это и есть основная работа.

**Замыкание setter'а** — одно на signal. Объём захваченного: ссылка на `s`. ~50 байт на сигнал.

### Строка S:260 — return

```ts
return [readSignal.bind(s), setter];
```

`readSignal.bind(s)` — создаёт bound function где `this === s`. **Это второе и последнее замыкание на signal.** Накладные расходы — `Function.prototype.bind` создаёт specialized bound function в V8, очень дёшево.

**Итого на signal**: 1 SignalState объект + 1 setter closure + 1 bound function. Памяти примерно 200 байт + overhead.

---

## 2.3. `readSignal` построчно (S:1293-1330)

Это самая горячая функция в файле. Вызывается на КАЖДОЕ чтение сигнала из любого reactive scope. Её надо понять идеально.

```ts
export function readSignal(this: SignalState<any> | Memo<any>) {
  const runningTransition = Transition && Transition.running;
  if (
    (this as Memo<any>).sources &&
    (runningTransition ? (this as Memo<any>).tState : (this as Memo<any>).state)
  ) {
    if ((runningTransition ? (this as Memo<any>).tState : (this as Memo<any>).state) === STALE)
      updateComputation(this as Memo<any>);
    else {
      const updates = Updates;
      Updates = null;
      runUpdates(() => lookUpstream(this as Memo<any>), false);
      Updates = updates;
    }
  }
  if (Listener) {
    const observers = this.observers;
    if (!observers || observers[observers.length - 1] !== Listener) {
      const sSlot = observers ? observers.length : 0;
      if (!Listener.sources) {
        Listener.sources = [this];
        Listener.sourceSlots = [sSlot];
      } else {
        Listener.sources.push(this);
        Listener.sourceSlots!.push(sSlot);
      }
      if (!observers) {
        this.observers = [Listener];
        this.observerSlots = [Listener.sources.length - 1];
      } else {
        observers.push(Listener);
        this.observerSlots!.push(Listener.sources.length - 1);
      }
    }
  }
  if (runningTransition && Transition!.sources.has(this)) return this.tValue;
  return this.value;
}
```

Функция делает три вещи:
1. **(Memo only)** Если `this` — memo и оно dirty, пересчитать или валидировать lazy.
2. **(If Listener active)** Подписать listener на this.
3. **Вернуть value** (или tValue в transition).

### Строка S:1294 — runningTransition snapshot

```ts
const runningTransition = Transition && Transition.running;
```

Кэшируем "идёт ли сейчас transition" в локальную переменную. Используется 4 раза ниже — лучше один раз посчитать. JIT и сам бы кэшировал, но явно — надёжнее.

### Строки S:1295-1307 — lazy memo validation

```ts
if (
  (this as Memo<any>).sources &&
  (runningTransition ? (this as Memo<any>).tState : (this as Memo<any>).state)
) {
  if ((runningTransition ? (this as Memo<any>).tState : (this as Memo<any>).state) === STALE)
    updateComputation(this as Memo<any>);
  else {
    const updates = Updates;
    Updates = null;
    runUpdates(() => lookUpstream(this as Memo<any>), false);
    Updates = updates;
  }
}
```

Это **самый хитрый кусок readSignal**. Что происходит:

**Когда срабатывает**: только для Memo. Plain SignalState (созданные через `createSignal`) не имеют `.sources` поля (там только `value/observers/observerSlots/comparator`). У Memo есть — потому что Memo extends Computation, а Computation имеет `sources`.

Так что `(this as Memo).sources` — это проверка "this is a Memo".

**Если state != 0** (т.е. STALE или PENDING):
- **STALE** → `updateComputation(this)`. Это значит "пересчитать prямо сейчас". Memo обновляется, `value` становится свежим, state становится CLEAN.
- **PENDING** → нужно проверить **действительно ли** upstream изменился, и только если да — пересчитать. Это **lazy validation**:
  - Снимаем `Updates` глобал в локалку `updates` (на случай если мы внутри write wave).
  - Сбрасываем `Updates = null` чтобы lookUpstream не пушила в чужую очередь.
  - Вызываем `lookUpstream(this)` через `runUpdates(_, false)` — он рекурсивно поднимется по `this.sources`, найдёт реально-STALE memo'ы, и рекурсивно их обновит. Если все upstream'ы при проверке оказались CLEAN — пересчёта не будет.
  - Восстанавливаем `Updates = updates`.

**Зачем такая сложность?** Чтобы избежать ложных пересчётов. Сценарий:
```
A → B → C
```
A signal, B = memo(A * 2), C = memo(B + 1).

Если A пишется → B.state = STALE, C.state = PENDING (через markDownstream).
Если кто-то читает C: state PENDING → lookUpstream → проверяем B (STALE) → запускаем B → A=5, B=10, B.state=CLEAN → возвращаемся к C → пересчитываем C → C=11, CLEAN.

Если бы C было STALE напрямую — мы бы пересчитали C **прежде чем** B был обновлён. Через PENDING + lookUpstream получаем правильный порядок без явной топологической сортировки.

Это **главная фишка Solid'а** относительно наивных реализаций. PENDING позволяет lazy-валидацию "вверх по графу".

В Flint мы делаем то же самое (F:380-391, F:473-490 для `lookUpstream`).

### Строки S:1308-1326 — subscription (parallel arrays)

```ts
if (Listener) {
  const observers = this.observers;
  if (!observers || observers[observers.length - 1] !== Listener) {
    const sSlot = observers ? observers.length : 0;
    if (!Listener.sources) {
      Listener.sources = [this];
      Listener.sourceSlots = [sSlot];
    } else {
      Listener.sources.push(this);
      Listener.sourceSlots!.push(sSlot);
    }
    if (!observers) {
      this.observers = [Listener];
      this.observerSlots = [Listener.sources.length - 1];
    } else {
      observers.push(Listener);
      this.observerSlots!.push(Listener.sources.length - 1);
    }
  }
}
```

Если есть активный Listener — подпишем его на this.

**Dedup** (S:1310): `if (!observers || observers[observers.length - 1] !== Listener)`. Проверяем **только последнего** добавленного observer'а. Если это уже Listener — значит он только что подписался (прочитал signal два раза подряд). Пропускаем повторную подписку.

Почему только последний а не Set? Потому что dedup'а **не обязан быть совершенным**. Если interleaved reads (читаем A, потом B, потом снова A) — будет два subscription'а A→Listener. Это **не баг** — просто чуть больше работы на cleanup. Slot bookkeeping остаётся консистентным.

Set'ы (как наш v1) были бы O(1) dedup, но Set'ы дороже массивов в V8 (более сложный hidden class, hashing). Trade-off в пользу O(N) dedup-by-last + редкие дубликаты.

**Параллельные массивы** (S:1311-1325):
```
sSlot = observers ? observers.length : 0;   // куда мы попадём в observers[]

// Push в Listener.sources/sourceSlots
Listener.sources.push(this);                // this — это signal
Listener.sourceSlots.push(sSlot);           // позиция Listener'а в observers[]

// Push в this.observers/observerSlots
this.observers.push(Listener);              // Listener — это computation
this.observerSlots.push(Listener.sources.length - 1);  // позиция signal'а в sources[]
```

После этого инвариант:
- `Listener.sources[i] === this`
- `this.observers[Listener.sourceSlots[i]] === Listener`
- `Listener.sources[this.observerSlots[j]] === this` (где `j` — позиция Listener в observers)

Это даёт **O(1) cleanup**. Когда Listener disposed, `cleanNode` (S:1681) пробегает `Listener.sources`, для каждого знает `sourceSlots[i]` — индекс себя в `source.observers`. Делает swap-with-last для удаления.

**Lazy alloc**: `!Listener.sources` → создать массив `[this]`. Иначе push. Аналогично для `this.observers`.

### Строки S:1328-1329 — return value

```ts
if (runningTransition && Transition!.sources.has(this)) return this.tValue;
return this.value;
```

Если идёт transition И этот сигнал писался в shadow-режим → возвращаем `tValue` (shadow). Иначе — `value`. Это даёт "видимость" внутри transition: writes inside transition видят свои собственные writes, но мир снаружи всё ещё видит committed `value`.

В Flint этого нет вообще — мы просто `return state.value` (F:393).

---

## 2.4. `writeSignal` построчно (S:1332-1367)

```ts
export function writeSignal(node: SignalState<any> | Memo<any>, value: any, isComp?: boolean) {
  let current =
    Transition && Transition.running && Transition.sources.has(node) ? node.tValue : node.value;
  if (!node.comparator || !node.comparator(current, value)) {
    if (Transition) {
      const TransitionRunning = Transition.running;
      if (TransitionRunning || (!isComp && Transition.sources.has(node))) {
        Transition.sources.add(node);
        node.tValue = value;
      }
      if (!TransitionRunning) node.value = value;
    } else node.value = value;
    if (node.observers && node.observers.length) {
      runUpdates(() => {
        for (let i = 0; i < node.observers!.length; i += 1) {
          const o = node.observers![i];
          const TransitionRunning = Transition && Transition.running;
          if (TransitionRunning && Transition!.disposed.has(o)) continue;
          if (TransitionRunning ? !o.tState : !o.state) {
            if (o.pure) Updates!.push(o);
            else Effects!.push(o);
            if ((o as Memo<any>).observers) markDownstream(o as Memo<any>);
          }
          if (!TransitionRunning) o.state = STALE;
          else o.tState = STALE;
        }
        if (Updates!.length > 10e5) {
          Updates = [];
          if (IS_DEV) throw new Error("Potential Infinite Loop Detected.");
          throw new Error();
        }
      }, false);
    }
  }
  return value;
}
```

### Строки S:1333-1334 — current value lookup

```ts
let current =
  Transition && Transition.running && Transition.sources.has(node) ? node.tValue : node.value;
```

Если транзиция идёт и node в её sources — current это shadow value. Иначе — committed value. Это нужно чтобы comparator сравнивал next с правильным "current".

### Строка S:1335 — comparator check

```ts
if (!node.comparator || !node.comparator(current, value)) { ... }
```

**Тонкий код.** Логика:
- Если `comparator === undefined` (default `===`-сравнение): `!undefined === true` → first part true → проходим в block.

Стоп. Это означает что без comparator мы **всегда** проходим в block? Это что, никогда не deduplicate'ит?

Перечитаем... Действительно, `if (!node.comparator || ...)`. Если comparator undefined → выражение true → пишем. Если comparator есть и говорит "равны" → second part false → НЕ пишем. Если comparator есть и говорит "разные" → second part true → пишем.

Но это значит **дефолтное поведение — всегда писать без сравнения**?

Возвращаемся к `createSignal` (S:239): `comparator: options.equals || undefined`. Если `options.equals` не задан → undefined.

Но в S:233: `options = options ? Object.assign({}, signalOptions, options) : signalOptions`. А `signalOptions = { equals: equalFn }`. То есть defaults содержат `equals: equalFn` (это `===`).

Значит когда user не передаёт options → используется `signalOptions` напрямую → `options.equals === equalFn` → `comparator = equalFn`.

OK! Дефолтный comparator — `equalFn (a, b) => a === b`. То есть **дефолт это `===`-сравнение**.

`comparator === undefined` происходит **только** когда юзер явно передал `{ equals: false }`. Это и значит "отключить equals, всегда обновлять".

Хорошо. Логика проста: "если нет comparator'а (явно отключен) ИЛИ comparator вернул `false` (значения разные) — пишем".

### Строки S:1336-1343 — value assignment с transition

```ts
if (Transition) {
  const TransitionRunning = Transition.running;
  if (TransitionRunning || (!isComp && Transition.sources.has(node))) {
    Transition.sources.add(node);
    node.tValue = value;
  }
  if (!TransitionRunning) node.value = value;
} else node.value = value;
```

**Без transition**: просто `node.value = value`. Простой случай.

**С transition** — две ветки:
- Если transition **running** (фаза recompute) ИЛИ (это не self-publish memo'а И node уже в transition sources) → пишем в `tValue`, регистрируем node в transition.sources.
- Если transition **не running** (transition в "стадии накопления writes") → пишем И в `value` тоже (commit сразу).

`isComp` — флаг "это пишет memo сам про себя" (S:1421 — `writeSignal(node as Memo, nextValue, true)`). Это не "user write", а "memo обновил своё value". Поэтому при isComp=true мы пишем в tValue только если transition уже running.

Всё это — для семантики "transition копит writes в shadow-слое, потом atomic-commit'ит при resolve".

### Строки S:1344-1364 — observer notification

```ts
if (node.observers && node.observers.length) {
  runUpdates(() => {
    for (let i = 0; i < node.observers!.length; i += 1) {
      const o = node.observers![i];
      const TransitionRunning = Transition && Transition.running;
      if (TransitionRunning && Transition!.disposed.has(o)) continue;
      if (TransitionRunning ? !o.tState : !o.state) {
        if (o.pure) Updates!.push(o);
        else Effects!.push(o);
        if ((o as Memo<any>).observers) markDownstream(o as Memo<any>);
      }
      if (!TransitionRunning) o.state = STALE;
      else o.tState = STALE;
    }
    if (Updates!.length > 10e5) {
      Updates = [];
      if (IS_DEV) throw new Error("Potential Infinite Loop Detected.");
      throw new Error();
    }
  }, false);
}
```

Запускаем `runUpdates(_, false)` — это начинает write-wave если её ещё нет, и пушит работу в `Updates`/`Effects` очереди.

**Loop по observers**:

```
for each observer o:
  if (TransitionRunning && Transition.disposed.has(o)) continue;
  // ↑ Пропускаем observer'ов, которые помечены на dispose в transition.

  if (o.state === CLEAN) {  // (или tState === 0 для transition)
    if (o.pure) Updates.push(o);   // memo / render-effect
    else Effects.push(o);           // user-effect / render-effect (non-pure)
    if (o is Memo) markDownstream(o);  // cascading PENDING marker
  }
  o.state = STALE;  // (или tState = STALE)
```

Алгоритм:
1. Если observer **was** clean → пушим в нужную очередь. Если он memo с собственными observers → запускаем `markDownstream` (S:1667) для каскадного PENDING-маркирования всех downstream'ов.
2. Всегда ставим state = STALE.

Почему "if was clean → push": если он уже STALE/PENDING, он уже либо в очереди, либо был зашедулен ранее и его lookUpstream обработает. Дублировать в очереди не нужно.

### Строки S:1358-1362 — runaway protection

```ts
if (Updates!.length > 10e5) {
  Updates = [];
  if (IS_DEV) throw new Error("Potential Infinite Loop Detected.");
  throw new Error();
}
```

Если в очереди > 1,000,000 элементов — это патология (effects мутуально дёргают друг друга, или один effect пишет 1M сигналов в цикле). Чистим очередь, бросаем error. В prod — голый Error без сообщения (минимизация bundle size).

**Заметка**: 10e5 это 1,000,000, не 100,000! `10e5 === 10 * 10^5 === 1000000`. Это очень большое число. Реально страница уже зависнет на секунды прежде чем мы дойдём до этой границы.

В Flint наш `MAX_WAVE_ITERS = 100` — это лимит на **итерации drain'а**, не на размер очереди. Это **разные** метрики. У нас аналог Solid'овского лимита — `pending.length > 1e6` (F:439).

---

## 2.5. Полный пример: что происходит при `setX(5)`

```ts
const [x, setX] = createSignal(0);
const [y, setY] = createSignal(10);

createEffect(() => console.log(x() + y()));
// → "10"

setX(5);
// → "15"
```

Пошагово:

**1. `createSignal(0)`:**
- Создаётся `xState = { value: 0, observers: null, observerSlots: null, comparator: equalFn }`.
- Возвращается `[readSignal.bind(xState), xSetter]`.

**2. `createSignal(10)`:**
- Аналогично `yState`.

**3. `createEffect(() => console.log(x() + y()))`:**
- Создаётся Computation `eff` с `fn = () => console.log(x() + y())`, `pure: false`, `user: true`, `state: STALE`.
- `Effects ? Effects.push(eff) : updateComputation(eff)`. Effects = null (нет волны), значит сразу `updateComputation(eff)`.

**4. `updateComputation(eff)`:**
- `cleanNode(eff)` — пусто, sources null.
- `runComputation(eff, undefined, ExecCount=1)`:
  - `Listener = Owner = eff`.
  - `eff.fn(undefined)` → внутри вызывается `x()` → `readSignal.call(xState)`:
    - Memo branch не сработает (sources на plain SignalState undefined).
    - Listener = eff → подписываем: `eff.sources = [xState]`, `eff.sourceSlots = [0]`, `xState.observers = [eff]`, `xState.observerSlots = [0]`.
    - Return `xState.value` = 0.
  - Дальше `y()` → аналогично подписываем на yState. После: `eff.sources = [xState, yState]`, `yState.observers = [eff]`.
  - `console.log(0 + 10)` → "10".
  - Возвращает `undefined`.
  - `eff.value = undefined`, `eff.updatedAt = 1`.

**5. `setX(5)`:**
- Вызывается `xSetter(5)`:
  - `typeof 5 !== "function"` → пропускаем updater branch.
  - `writeSignal(xState, 5)`:
    - `current = xState.value = 0`.
    - `!comparator || !comparator(0, 5)` → comparator = equalFn → `equalFn(0, 5) = false` → второй part true → проходим.
    - Transition = null → `xState.value = 5`.
    - `xState.observers.length === 1`, есть.
    - `runUpdates(() => {...}, false)`:
      - Updates was null → `Updates = []`.
      - Effects was null → `Effects = []`.
      - `ExecCount = 2`.
      - Запускаем fn:
        - Loop: `o = eff`, `o.state === 0` (clean) → `o.pure === false` → `Effects.push(eff)`. eff is not memo, skip markDownstream. `o.state = STALE`.
      - `Updates.length === 0`, skip throw.
      - Возвращаем. fn done.
      - `completeUpdates(false)`:
        - `Updates = []` → `runQueue([])` → noop. `Updates = null`.
        - wait = false, продолжаем.
        - Transition = null, пропускаем.
        - `Effects = [eff]`, `Effects = null`, `runUpdates(() => runEffects(eff), false)`:
          - Updates = [], ExecCount = 3.
          - `runEffects = runUserEffects` (потому что мы создали user-effect ранее, S:365 setil).
          - `runUserEffects([eff])`:
            - Loop: `e = eff`, `e.user === true` → kept for second pass (`queue[userLength++] = e`).
            - userLength = 1.
            - sharedConfig skip (нет hydration).
            - Second loop: `runTop(eff)`.
          - `runTop(eff)`:
            - `state === STALE`, ancestors walk: eff.owner = что-то, не computation (root) → break.
            - ancestors = [eff].
            - Reverse loop, i=0, `state === STALE` → `updateComputation(eff)`.
          - `updateComputation(eff)`:
            - `cleanNode(eff)` — чистит старые sources (xState, yState).
            - `runComputation(eff, undefined, 3)`:
              - Listener = Owner = eff.
              - `eff.fn()` → `x()` → subscribe to xState → return 5. `y()` → subscribe to yState → return 10.
              - `console.log(15)` → "15".

Done. `setX(5)` вернулся, callstack пустой.

**Что нужно отметить:**
- User-effect re-run произошёл **в том же call-stack'е** что и `setX(5)`. Никаких microtask'ов.
- `Updates` обработался первым (он пустой). Потом `Effects` через `runUpdates` (новая под-волна). Это значит **внутри drain'а Effects мог быть ещё один write**, который добавил бы в новые Updates → они бы тоже drainились.
- `cleanNode + recompute` — eff потерял старые подписки, набрал новые. Если в новом run он не читает `y()` — он бы не подписался на yState. Это и есть **dynamic dependency tracking**.

---

## 2.6. Сравнение с Flint

| Аспект | Solid `readSignal` | Flint `readSignal` |
|---|---|---|
| API | `this` через bind | param `state` |
| Transition branches | везде | нет |
| Memo lazy validation | да | да (F:380-391) |
| Subscribe dedup | last-observer (S:1310) | last-observer (F:342) |
| Lazy alloc observers | да | да |
| Return | `tValue` или `value` | всегда `value` |

| Аспект | Solid `writeSignal` | Flint `writeSignal` |
|---|---|---|
| Comparator | per-signal `comparator` | per-signal `equals` |
| Default equality | `===` (`equalFn`) | `Object.is` |
| `equals: false` | comparator=undefined → always write | equals=`() => false` |
| Transition writes | в `tValue` + sources.add | нет |
| Queue split | `Updates` (pure) / `Effects` (rest) | `pending` (pure sync) / `asyncEffects` (microtask) |
| Cycle protection | `Updates.length > 10e5` | `Listener.running` sync check + `MAX_WAVE_ITERS` + `pending > 1e6` |
| Mark downstream | yes | yes (F:435) |

**Главное расхождение в горячем пути**: Solid'овская проверка `runningTransition` в каждой ветке. Если транзиций нет — JIT соптимизирует (Transition === null), но проверка-то есть в коде. Без неё код был бы на ~15% короче.

Наш writeSignal не имеет transition-веток, но имеет **дополнительную** sync cycle-detection (F:417-423). Это walk по observers в худшем случае, но срабатывает только когда `Listener.running === true` — а это бывает **только** во время выполнения тела какого-нибудь computation. На "обычном" `s.value = x` снаружи эффекта проверка инстант exit'ится через `Listener === null` или `!Listener.running`.

---

## Что нужно запомнить из Части 2

1. **Solid signal = два callable** (readSignal.bind + closure setter), state живёт в захваченном объекте. Наш SignalImpl — один объект, два getter/setter.

2. **`readSignal` делает 3 вещи**: lazy-validate memo, subscribe Listener, return value. Всё остальное — transition-ветки.

3. **`writeSignal` делает 2 вещи**: записать value (с учётом comparator), пометить observers как STALE и зашедулить в Updates/Effects.

4. **PENDING + lookUpstream** — это lazy validation вверх по графу. Позволяет избежать ложных пересчётов при глубоких зависимостях.

5. **Параллельные массивы `sources[i] ↔ observers[j]`** через `sourceSlots[i] = j` и `observerSlots[j] = i` — даёт O(1) cleanup через swap-with-last.

6. **Default equality** — `===` в Solid, `Object.is` в нас. `NaN === NaN` это `false`, `Object.is(NaN, NaN)` это `true`.

7. **runaway protection через размер очереди** (10e5) — последняя линия защиты, не первая. Первая — `updatedAt === ExecCount` блокировка в runComputation.

8. **runUpdates wraps the write**: каждый write вне волны → создаёт mini-волну с allocate Updates/Effects, drain, deallocate. Внутри уже идущей волны — просто push'ит в существующие.
