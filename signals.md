# Архитектура реактивности в Flint

Три примитива, один общий механизм трекинга. Файл — `packages/core/src/signal.ts`, ~260 строк.

## Три actor'а

| | `signal()` | `derived()` | `effect()` |
|---|---|---|---|
| Запись | `.value = x` | ❌ (TypeError) | ❌ |
| Чтение | `.value`, `.peek()` | `.value`, `.peek()` | n/a |
| Запуск | по запросу | **лениво** (на читателей) | **eager**, сразу + батчинг через microtask |
| Реакция | не реагирует | реагирует на источники | реагирует на источники |
| Lifecycle | вечный | вечный (пока есть refs) | dispose() → отписки |

## Один общий интерфейс — `Tracker`

```ts
interface Tracker {
  deps: Set<SignalImpl<unknown>>;  // на какие сигналы я подписан
  rerun(): void;                    // что делать при изменении
}
```

Этот интерфейс реализуют **DerivedImpl** и **EffectImpl**. Так что для signal'а они эквивалентны — оба "слушатели" одного типа.

## Глобальное состояние сборки deps — `activeTracker`

```ts
let activeTracker: Tracker | null = null;

function runInTracker(tracker, fn) {
  for (const dep of tracker.deps) dep.trackers.delete(tracker);  // отписаться от старых
  tracker.deps.clear();
  const prev = activeTracker;
  activeTracker = tracker;
  try { return fn(); } finally { activeTracker = prev; }
}
```

Это **классический pattern "context per call stack"**: пока выполняется `fn`, любое `.value` getter'а узнаёт "кто сейчас читает" через эту глобальную переменную. `finally` восстанавливает предыдущий tracker (для вложенных derived/effect).

Перед сборкой — **сначала отписываемся от всех старых deps**. Поэтому каждый rerun даёт **свежий список зависимостей** — если effect перестал читать какой-то сигнал, он от него автоматически отпишется.

## READ: как signal попадает в deps

```ts
get value(): T {
  if (activeTracker) {
    this.trackers.add(activeTracker);              // signal → запоминает читателя
    activeTracker.deps.add(this);                  // читатель → запоминает источник
  }
  return this.current;
}
```

**Симметричная регистрация в обе стороны.** Это важно: при `dispose()` эффекта нужно знать какие signals от него надо отписать (через `deps`), а при write — кого уведомить (через `trackers`).

`peek()` пропускает эту регистрацию — читает без подписки.

## WRITE: как уведомляются слушатели

```ts
set value(next: T) {
  if (this.equals(this.current, next)) return;     // равенство — no-op
  this.current = next;
  for (const cb of [...this.subs]) cb(next);       // subscribe() callbacks
  for (const tracker of [...this.trackers]) tracker.rerun();  // derived/effect
}
```

Два канала уведомления:
- **`subs`** — это явные `.subscribe(cb)` подписчики. Вызываются **синхронно**. Чисто для интеграций (FLIP анимации, persisting, и т.п.).
- **`trackers`** — это `derived`/`effect`. Их `rerun()` ведёт себя по-разному (см. ниже).

`[...this.subs]` создаёт snapshot — если callback во время итерации модифицирует Set (unsubscribe), не поломает iteration.

`equals` по умолчанию `Object.is`. Это значит **identity equality**: новый массив той же формы триггерит уведомление. Для дешёвой "structural" семантики передавай custom equals.

## Derived — ленивая мемоизация

```ts
class DerivedImpl implements Signal<T>, Tracker {
  deps = new Set();        // на что я подписан
  trackers = new Set();    // кто слушает МЕНЯ (другие derived/effect через мой value)
  cached: T;
  dirty = true;
}
```

**Главное:** derived одновременно и Signal (его читают), и Tracker (он сам читает). Это даёт **цепочки**: `derived → derived → effect`.

### Lazy чтение

```ts
get value() {
  if (activeTracker) {
    this.trackers.add(activeTracker);     // меня кто-то читает — запоминаю
    activeTracker.deps.add(this);
  }
  if (this.dirty) this.recompute();
  return this.cached;
}

private recompute() {
  runInTracker(this, () => { this.cached = this.fn(); });
  this.dirty = false;
}
```

`recompute` — это `runInTracker(this, fn)`. Когда `fn` читает другие сигналы, **я** становлюсь их активным трекером. Я регистрируюсь в их `trackers`, они попадают в мой `deps`.

### Reaction

```ts
rerun(): void {
  if (this.dirty) return;            // уже грязный — не дёргать дважды
  this.dirty = true;
  for (const cb of [...this.subs]) cb(this.peek());     // peek триггерит recompute
  for (const tracker of [...this.trackers]) tracker.rerun();
}
```

Когда исходник меняется → derived помечается dirty → **синхронно** дёргает свои `trackers` (down-stream derived/effect). Те в свою очередь dirty'ятся. Происходит каскад **синхронных rerun()-вызовов**.

Но! Для effect'ов `rerun()` это просто `schedule(this)` (в microtask) — не выполнение прямо сейчас. То есть синхронная фаза только **отмечает dirty + ставит effect'ы в очередь**, а сами effect'ы fire'ятся через microtask.

## Effect — eager + batched

```ts
class EffectImpl implements Tracker {
  rerun(): void {
    if (this.running) throw new Error('cycle');
    schedule(this);                                       // не runNow — а в очередь
  }
}

const pending = new Set<EffectImpl>();
let scheduled = false;

function schedule(eff) {
  pending.add(eff);
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(flushEffects);
  }
}

function flushEffects() {
  scheduled = false;
  const batch = [...pending];
  pending.clear();
  for (const eff of batch) eff.runNow();   // (в try/catch)
}
```

Это **батчинг**:
- 100 синхронных `signal.value = ...` подряд → `rerun()` → `schedule()` → `pending.add()` (Set дедупит) → один microtask
- На microtask boundary всё уже сошлось → эффект запускается ОДИН раз, видит финальное состояние всех своих зависимостей

`Set` гарантирует что один и тот же effect не зашедулится дважды в один батч.

## Поток данных целиком — пример

```ts
const a = signal(0);
const b = signal(10);
const sum = derived(() => a.value + b.value);
const dbl = derived(() => sum.value * 2);

effect(() => console.log('dbl:', dbl.value));
// → "dbl: 20"

a.value = 5;
// Sync phase:
//   a.subs ничего, a.trackers = {sum}
//   sum.rerun(): dirty=true, sum.trackers={dbl}, dbl.rerun()
//   dbl.rerun(): dirty=true, dbl.trackers={effect}, effect.rerun()
//   effect.rerun(): schedule(effect) — добавили в pending, ставим microtask
//
// Microtask phase (flushEffects):
//   effect.runNow():
//     runInTracker(effect, fn) — снимаем старые deps, ставим activeTracker = effect
//     fn(): читает dbl.value → dbl был dirty → recompute → читает sum → sum dirty → recompute → читает a, b
//     deps собрались заново: a, b, sum, dbl
//   → "dbl: 30"
```

## Cycle detection — два уровня

### Sync re-entry (running flag)

```ts
runNow(): void {
  if (this.running) throw new Error('cycle (synchronous re-entry)');
  this.running = true;
  try { runInTracker(this, this.fn); }
  finally { this.running = false; }
}
```

Если `fn` написал в сигнал, который сам читает (`a.value = a.value + 1`), `a.notify` → `effect.rerun` → `schedule()` — но wait, schedule async. Однако `rerun()` сам проверяет `if (this.running) throw` — синхронно ловит self-write.

Поэтому **прямой self-write** падает мгновенно.

### Mutual cycle (MAX_RERUNS)

A пишет → B'ит rerun → B пишет → A'ит rerun. Каждый по очереди в своём microtask wave. Self-running check не срабатывает — между ними microtask boundary. Нужен другой механизм.

```ts
const liveCounters = new Set<EffectImpl>();

runNow() {
  this.rerunCount++;
  liveCounters.add(this);
  if (this.rerunCount > MAX_RERUNS) throw new Error('re-run limit exceeded');
  ...
}

flushEffects() {
  ...
  if (pending.size === 0) {
    // Каскад полностью утих — все счётчики обнуляем
    for (const eff of liveCounters) eff.rerunCount = 0;
    liveCounters.clear();
  }
}
```

**Каскад утих** = после wave'а `pending` пуст → reset. Если в wave N effectA запустился, его fn записал → effectB запланирован → pending не пуст → счётчики **не** сбрасываются. На wave N+1 effectB → pending пуст? Нет, он запланировал effectA. И т.д.

Через ~100 wave'ов A.rerunCount > MAX_RERUNS → throw. Throw ловится в flushEffects → `console.error`. Цикл порван.

## untrack — escape hatch

```ts
function untrack<T>(fn: () => T): T {
  const prev = activeTracker;
  activeTracker = null;          // ← никакой dep collection
  try { return fn(); } finally { activeTracker = prev; }
}
```

Внутри effect'а хочешь прочитать сигнал **без подписки** на его изменения:

```ts
effect(() => {
  const mode = this.mode.value;          // tracked
  const debug = untrack(() => debugSig.value);  // НЕ tracked
  if (mode === 'live') sendTelemetry(debug);
});
```

Effect перезапустится только при изменении `mode`, не `debug`.

## Тонкости / неочевидное

1. **Lazy derived без читателей не пересчитывается.** Если ты сделал `const d = derived(...)` но никто его не читал — `d.dirty` остаётся `true`. Recompute случится при первом `d.value`. Это значит и `deps` пустые — derived не знает что слушать.

2. **`subscribe()` форсит recompute.** Иначе подписчики не получат уведомлений на изменение источников — derived не зарегистрировался как tracker.

3. **`rerun()` derived'а возвращается рано если `dirty`.** Иначе при множественных одновременных изменениях источников происходила бы повторная работа.

4. **`signal.value` setter с `equals(...)` true → ничего не делает.** Это батчинг "вырожденных" обновлений — экономит трекеры от лишних rerun.

5. **`subs` и `trackers` это `Set` — дедупликация бесплатная.** Один и тот же tracker не зарегистрируется дважды.

6. **`effect()` capture'ит injector** через `setCurrentInjector(owner)` в каждом rerun — асинхронные `inject()` в effect'е резолвятся через "правильный" контекст компонента.

7. **`owned: false`** — effect'ы внутри `parts.ts` не регистрируются в injector cleanup — у них своя цепочка disposal через part. Защита от двойного dispose.

8. **`Set` snapshot через `[...]`** — `for (const cb of [...this.subs]) cb(next)` копирует чтобы итерация не сломалась если callback unsubscribe'ит сам себя.

9. **Throw в effect'е не крашит браузер.** flushEffects ловит, логирует через `console.error`. Cascade прерывается естественно (failing effect не успел записать в signals).

10. **Effect dispose** чистит `deps` (отписывает от signals), `pending` (если был запланирован), `liveCounters` (если есть rerunCount).
