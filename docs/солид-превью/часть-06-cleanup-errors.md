# Часть 6. `cleanNode` + `onCleanup` + Error handling (`catchError` / `handleError`)

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

В Частях 2-5 мы смотрели как реактивность **работает**. Теперь смотрим как она **умирает** — что происходит когда узлы disposed (вручную или каскадом), и что когда внутри fn бросается исключение.

Эти два механизма тесно связаны: error-обработка в Solid использует те же Owner-context, что и DI, и tear-down при error часть idiomatic disposal-path. Поэтому одна часть для обоих.

---

## 6.1. Жизнь и смерть Computation — общая картина

В Solid узел может быть в одном из трёх "макро-состояний":

1. **Alive** — есть `fn`, есть `owner`, есть подписки (sources/observers), есть owned children. Реагирует на changes, может пересчитываться.

2. **Cleaned (mid-update)** — `cleanNode` сработал: sources пустые, owned пустые, cleanups запустились. Но `fn` ещё есть, узел может быть пересчитан следующим `runComputation` (создаст новые sources/owned).

3. **Disposed (после parent dispose)** — `cleanNode` сработал И никто больше не вызовет `runComputation`. Узел висит мёртвым грузом в памяти пока GC не доберётся (когда все ссылки на него исчезнут).

**Важно**: Solid не имеет explicit "disposed" флага. `cleanNode` это **idempotent** операция — её можно вызвать сколько угодно раз. После вызова state = 0, sources = null, owned = null, cleanups = null. Если потом кто-то вызовет `updateComputation` → она сделает cleanNode (no-op) + runComputation (запустит fn заново). Узел воскрес.

То есть **диспоз это просто отсутствие будущих updateComputation вызовов**. Граф подписок мёртв — никто на этот узел не смотрит как на observer. Но сам объект жив пока GC не убрал.

В **Flint** мы добавили **hard-kill**: disposer (от `effect(...)`) после cleanNode делает `node.fn = null`. Это значит даже если кто-то случайно вызовет updateComputation — она сразу выйдет (`if (node.fn === null) return`). Защита от resurrection.

---

## 6.2. `onCleanup` построчно (S:1007-1013)

```ts
export function onCleanup<T extends () => any>(fn: T): T {
  if (Owner === null)
    IS_DEV && console.warn("cleanups created outside a `createRoot` or `render` will never be run");
  else if (Owner.cleanups === null) Owner.cleanups = [fn];
  else Owner.cleanups.push(fn);
  return fn;
}
```

7 строк, делает три вещи:

1. **Если нет Owner** — warning в dev, тишина в prod. Cleanup которому некуда привязаться — потерянная функция.

2. **Lazy alloc** — `cleanups === null` → создаём `[fn]`. Иначе push. Это экономит память на узлах без cleanup'ов (большинство).

3. **Return fn** — для chain'а. Можно писать `const handler = onCleanup(() => ...)` — handler это та же функция.

**Привязка к Owner, не к Listener.** Это значит даже внутри `untrack(() => onCleanup(fn))` cleanup всё равно привяжется к outer scope. Это design choice — cleanup это о lifetime, не о tracking.

В **Flint** мы делаем то же (F:874-878): `if (Owner === null) return; if (Owner.cleanups === null) [fn] else push`. Отличие — мы не возвращаем fn (не реализован return-pattern).

---

## 6.3. `cleanNode` построчно (S:1681-1719)

Это **главный disposer**. Вызывается из:
- `updateComputation` (S:1371) — перед каждым re-run, чтобы сбросить старые подписки.
- `reset` (S:1726-1728) — в transition-режиме при cleanup'е pure-узла.
- `completeUpdates` (S:1576, 1581) — при commit'е transition'а для disposed узлов.

Полный код:

```ts
function cleanNode(node: Owner) {
  let i;
  if ((node as Computation<any>).sources) {
    while ((node as Computation<any>).sources!.length) {
      const source = (node as Computation<any>).sources!.pop()!,
        index = (node as Computation<any>).sourceSlots!.pop()!,
        obs = source.observers;
      if (obs && obs.length) {
        const n = obs.pop()!,
          s = source.observerSlots!.pop()!;
        if (index < obs.length) {
          n.sourceSlots![s] = index;
          obs[index] = n;
          source.observerSlots![index] = s;
        }
      }
    }
  }

  if ((node as Memo<any>).tOwned) {
    for (i = (node as Memo<any>).tOwned!.length - 1; i >= 0; i--)
      cleanNode((node as Memo<any>).tOwned![i]);
    delete (node as Memo<any>).tOwned;
  }
  if (Transition && Transition.running && (node as Memo<any>).pure) {
    reset(node as Computation<any>, true);
  } else if (node.owned) {
    for (i = node.owned.length - 1; i >= 0; i--) cleanNode(node.owned[i]);
    node.owned = null;
  }

  if (node.cleanups) {
    for (i = node.cleanups.length - 1; i >= 0; i--) node.cleanups[i]();
    node.cleanups = null;
  }
  if (Transition && Transition.running) (node as Computation<any>).tState = 0;
  else (node as Computation<any>).state = 0;
  IS_DEV && delete node.sourceMap;
}
```

Три фазы: **detach from sources** → **cascade to children** → **run cleanups** → reset state.

### Фаза 1: detach from sources (S:1683-1698)

```ts
if ((node as Computation<any>).sources) {
  while ((node as Computation<any>).sources!.length) {
    const source = (node as Computation<any>).sources!.pop()!,
      index = (node as Computation<any>).sourceSlots!.pop()!,
      obs = source.observers;
    if (obs && obs.length) {
      const n = obs.pop()!,
        s = source.observerSlots!.pop()!;
      if (index < obs.length) {
        n.sourceSlots![s] = index;
        obs[index] = n;
        source.observerSlots![index] = s;
      }
    }
  }
}
```

**Swap-with-last algorithm**. На каждой итерации `while`:

1. **Pop** последний source из `node.sources`. То же для `sourceSlots`. Помним `index = sourceSlots.pop()` — это позиция нашего node в `source.observers` массиве.

2. **Pop** последний observer из `source.observers`. То же для `source.observerSlots`. Это `n` (другой observer, который был последним).

3. **Если `index < obs.length`** — это значит мы не были последним в `obs`. Заменяем нашу позицию на popped observer:
   - `obs[index] = n` — наш слот теперь n.
   - `observerSlots[index] = s` — слот n обновлён.
   - `n.sourceSlots![s] = index` — n's bookkeeping тоже patched.

**Если `index === obs.length`** (мы были последним) — pop уже сделал работу, ничего больше не делаем.

Почему swap-with-last а не splice? Потому что splice — O(N). Swap-with-last — O(1) на element. Total O(K) где K — число sources у node. Vs splice'ов было бы O(K * N) в худшем случае.

Это и есть **главная фишка параллельных массивов с slot-индексами**. Без `sourceSlots`/`observerSlots` cleanup был бы O(K * N), что становится узким горлом на сложных графах.

После этой фазы:
- `node.sources` — пустой массив.
- `node.sourceSlots` — пустой массив.
- Все `source.observers` массивы более не содержат node.
- Other observers (n's) которые переехали на наше место — их `sourceSlots` тоже скорректированы.

**Note**: `sources` и `sourceSlots` остаются как пустые массивы (`length === 0`), не nullified. Это для того чтобы при следующем runComputation re-use массивы без re-allocation. Memory-efficient micro-opt.

### Фаза 2: cascade tOwned (S:1700-1704) — только в transition

```ts
if ((node as Memo<any>).tOwned) {
  for (i = (node as Memo<any>).tOwned!.length - 1; i >= 0; i--)
    cleanNode((node as Memo<any>).tOwned![i]);
  delete (node as Memo<any>).tOwned;
}
```

Если у узла есть shadow-children из transition'а — cleanNode по ним в reverse order (LIFO). Затем delete tOwned.

LIFO важен потому что children создавались в order (push to array), а cleanup в reverse — LIFO семантика (последний созданный — первый disposed). Это даёт правильный teardown для stack-like scoped resources.

### Фаза 3: cascade owned (S:1705-1710)

```ts
if (Transition && Transition.running && (node as Memo<any>).pure) {
  reset(node as Computation<any>, true);
} else if (node.owned) {
  for (i = node.owned.length - 1; i >= 0; i--) cleanNode(node.owned[i]);
  node.owned = null;
}
```

Две альтернативы:

**Если в transition + узел pure** → `reset(node, true)`. Reset (см. ниже) не делает полный teardown — он лишь добавляет в `Transition.disposed` для отложенного cleanup на commit. Это даёт **transactional disposal** — если transition аборнётся, узлы остаются.

**Иначе** (normal case): for-loop в reverse, cleanNode для каждого child. Затем `node.owned = null`.

Reverse order — LIFO, как с tOwned.

`node.owned = null` (а не `[]`) — освобождаем reference на массив. Если узел disposed навсегда — GC может убрать массив.

### Фаза 4: run cleanups (S:1712-1715)

```ts
if (node.cleanups) {
  for (i = node.cleanups.length - 1; i >= 0; i--) node.cleanups[i]();
  node.cleanups = null;
}
```

Запускаем все cleanup'ы в reverse order (LIFO). Затем nullify.

**Что если cleanup бросает?** Solid **не оборачивает** в try/catch. Если cleanup throws — он пропагирует наверх через cleanNode → останавливает остальные cleanups → останавливает остальной teardown.

В **Flint** мы оборачиваем (F:738-744): `try { node.cleanups[i]!(); } catch (err) { console.error(...); }`. Это даёт более robust teardown — один битый cleanup не останавливает остальные.

### Фаза 5: state reset (S:1716-1717)

```ts
if (Transition && Transition.running) (node as Computation<any>).tState = 0;
else (node as Computation<any>).state = 0;
```

Сбрасываем state в 0 (CLEAN). Это значит **если этот узел ещё в Updates/Effects** — runTop пройдёт early-exit "state === 0".

### Финал (S:1718)

```ts
IS_DEV && delete node.sourceMap;
```

В dev — удаляем DevTools sourceMap. В prod — no-op.

### Что НЕ делает cleanNode

- **Не nullify `fn`** — узел можно re-run после cleanNode (это и делает updateComputation).
- **Не nullify `owner`** — узел остаётся в owner-tree.
- **Не удаляет себя из `parent.owned`** — родитель всё ещё считает нас child'ом. Это очень важный momentum: если parent позже disposed → он будет cleanNode нас ещё раз. Idempotent — это OK.
- **Не nullify `value`** — последнее значение остаётся доступно через `node.value`.

---

## 6.4. `reset` построчно (S:1721-1729)

```ts
function reset(node: Computation<any>, top?: boolean) {
  if (!top) {
    node.tState = 0;
    Transition!.disposed.add(node);
  }
  if (node.owned) {
    for (let i = 0; i < node.owned.length; i++) reset(node.owned[i]);
  }
}
```

Вспомогательная функция для cleanup'а в transition.

**Если `top !== true`** (мы внутри рекурсии):
- `tState = 0` (CLEAN в shadow-graph).
- Добавляем в `Transition.disposed` Set.

`top === true` (первый вызов из cleanNode S:1706) — не помечаем самого node, только его детей. Логика: самого node будет нормально cleanup'нут в cleanNode, а его children — отложенно через Transition.disposed.

**Рекурсия по `owned`** (не `tOwned`) — это нормальные children, которые в transition'е нужно ОТЛОЖЕННО disposed (не сразу), чтобы transition мог откатиться.

`Transition.disposed` Set потом используется в `completeUpdates` (S:1576) при commit:
```ts
runUpdates(() => {
  for (const d of disposed) cleanNode(d);
  ...
}, false);
```

То есть disposed-узлы получают normal cleanNode только при commit transition'а.

В Flint этого нет (нет transition'ов).

---

## 6.5. Error handling — концепция

Solid'овская модель error-handling'а:

**Error boundary** — это `catchError(fn, handler)`. Он создаёт **новый Owner** (новый Computation) с `context[ERROR] = [handler]`. Любая throw внутри `fn` (или внутри scoped child computation) пойдёт через `handleError(err)`, который найдёт ERROR в context-chain и вызовет handler.

**ERROR — это lazy Symbol** (S:40). Создаётся при первом catchError или onError. В программах без error boundary — Symbol не существует, no overhead.

**Context inheritance**: каждый Computation на создании копирует `context = Owner ? Owner.context : null` (S:1449). Это **shallow** — children сразу видят catchError handler, который установил parent.

**Error propagation**:
1. Throw происходит в `runComputation` (S:1399-1414).
2. `handleError(err)` ищет handlers в `context[ERROR]` по owner-chain.
3. Если handlers найдены — вызываются.
4. Если handler сам throws — re-recurses в outer scope.
5. Если не найдены — `throw error` (uncaught).

Дополнительная сложность: **если throw происходит в Effects-фазе** — handler оборачивается в псевдо-Computation и пушится в Effects queue, чтобы запуститься в правильный момент drain'а.

---

## 6.6. `catchError` построчно (S:1024-1036)

```ts
export function catchError<T>(fn: () => T, handler: (err: Error) => void) {
  ERROR || (ERROR = Symbol("error"));
  Owner = createComputation(undefined!, undefined, true);
  Owner.context = { ...Owner.context, [ERROR]: [handler] };
  if (Transition && Transition.running) Transition.sources.add(Owner as Memo<any>);
  try {
    return fn();
  } catch (err) {
    handleError(err);
  } finally {
    Owner = Owner.owner;
  }
}
```

### Строка S:1025 — lazy Symbol

```ts
ERROR || (ERROR = Symbol("error"));
```

Если ERROR null (первый вызов) — создаём Symbol. Иначе — используем существующий. Один Symbol на всё приложение.

### Строка S:1026 — create new Owner

```ts
Owner = createComputation(undefined!, undefined, true);
```

Создаём **новый Computation** с `fn = undefined`, `init = undefined`, `pure = true`. Этот Computation — **специальный**: у него нет fn, он не будет run'нут. Он существует только как Owner-нод в tree, чтобы держать context.

`createComputation` (S:1432) автоматически:
- Привяжет к старому Owner (push в `Owner.owned`).
- Скопирует `context = Owner.context`.

После строки S:1026 — мы заменили глобал Owner на этот новый узел.

### Строка S:1027 — install handler

```ts
Owner.context = { ...Owner.context, [ERROR]: [handler] };
```

Клонируем context (`{ ...Owner.context }`) и добавляем `[ERROR]: [handler]`. **Новый объект** — important потому что shallow inheritance означает что у других children parent'а — старый context.

Note: handler хранится как **array** `[handler]`. Это для того чтобы поддержать stacking — `onError` (deprecated) добавляет в этот array, см. ниже.

### Строка S:1028 — transition awareness

```ts
if (Transition && Transition.running) Transition.sources.add(Owner as Memo<any>);
```

Регистрируем новый Owner в Transition.sources. Чтобы он попал в transition commit / rollback machinery.

### Строки S:1029-1035 — try / catch / finally

```ts
try {
  return fn();
} catch (err) {
  handleError(err);
} finally {
  Owner = Owner.owner;
}
```

Запускаем fn. Если sync throw — handleError. В finally — восстанавливаем Owner (это owner предыдущего владельца — parent'а нашего нового Computation'а).

**Важно**: handler invokes только при sync throw из fn. **Async throws** (например effect, который throws в re-run'е через минуту) — поймает handleError(err) от runComputation в фазе re-run, **который пройдёт по owner-chain** и найдёт наш handler через `context[ERROR]`.

То есть catchError имеет **две природы**:
1. **Sync wrap** — direct try/catch на fn.
2. **Async owner-tree handler** — через установку handler'а в context'е, ждёт async errors из child computation'ов.

---

## 6.7. `castError` (S:1731-1734)

```ts
function castError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(typeof err === "string" ? err : "Unknown error", { cause: err });
}
```

Нормализация в Error:
- Если уже Error — return as is.
- Если string — wrap в new Error(string).
- Иначе — `new Error("Unknown error", { cause: err })`. Сохраняем оригинал через `cause`.

Это даёт **uniform error interface** для handler'ов. Они всегда получают Error с message и stack.

---

## 6.8. `runErrors` (S:1736-1742)

```ts
function runErrors(err: unknown, fns: ((err: any) => void)[], owner: Owner | null) {
  try {
    for (const f of fns) f(err);
  } catch (e) {
    handleError(e, (owner && owner.owner) || null);
  }
}
```

Запускает handlers в loop. Если handler сам throws — escalates через `handleError(e, owner.owner)` — passes ошибку к **outer** boundary.

Это позволяет nested catchError делать "не справился — пусть outer боундари справится".

---

## 6.9. `handleError` (S:1744-1757)

```ts
function handleError(err: unknown, owner = Owner) {
  const fns = ERROR && owner && owner.context && owner.context[ERROR];
  const error = castError(err);
  if (!fns) throw error;

  if (Effects)
    Effects.push({
      fn() {
        runErrors(error, fns, owner);
      },
      state: STALE
    } as unknown as Computation<any>);
  else runErrors(error, fns, owner);
}
```

### Строка S:1745 — lookup handlers

```ts
const fns = ERROR && owner && owner.context && owner.context[ERROR];
```

Short-circuit chain:
- `ERROR` — null если ни одного catchError ни разу не было → fns = null.
- `owner` — null если мы вне scope → fns = null.
- `owner.context` — null если нет context'а → fns = null.
- `owner.context[ERROR]` — undefined если не было catchError в этом owner-chain → fns = undefined.

Hmm wait, `owner.context[ERROR]` — это lookup на **текущем** owner.context. **Не на owner-chain**. Это значит handleError смотрит **только** на context **переданного** owner. Не лазит вверх.

Но это не баг! Потому что **createComputation копирует context из parent** (S:1449). И catchError создаёт **новый** Computation с context = `{ ...parentContext, [ERROR]: [handler] }`. Это значит **child созданный после catchError имеет handler в своём context**. Inherited через копирование на момент создания child'а.

Так что lookup `owner.context[ERROR]` работает — context каждого Computation **уже содержит** все handlers из ancestor catchError'ов. Это **structural sharing** через clone-on-write.

Сложность: если **после** создания child'а кто-то делает `onError` (deprecated) — он мутирует parent.context **и** mutateContext'нет children. См. S:1816-1828.

### Строки S:1747 — bail out

```ts
if (!fns) throw error;
```

Нет handlers нигде по chain → re-throw. Это будет uncaught error.

### Строки S:1749-1756 — Effects-aware handling

```ts
if (Effects)
  Effects.push({
    fn() {
      runErrors(error, fns, owner);
    },
    state: STALE
  } as unknown as Computation<any>);
else runErrors(error, fns, owner);
```

**Если мы внутри волны** (`Effects` truthy):
- Создаём **псевдо-Computation** с fn = runErrors-callback и state = STALE.
- Push в Effects queue.
- Это значит handler **отложится** до Effects drain'а — runQueue → runTop → его `fn()` запустится.

**Если вне волны** — runErrors напрямую (sync).

Зачем псевдо-Computation? Потому что Effects drain имеет правильный порядок (через runUserEffects 2-pass split). Handler должен запуститься **после** всех render-effects, **в фазе** user-effects (там как раз место для side-effects).

В **Flint** мы делаем проще (F:312-322): `handleError` синхронно вызывает все handlers, без отложки в Effects. Это менее точный порядок, но проще.

---

## 6.10. `onError` (deprecated) + `mutateContext` (S:1804-1828)

```ts
export function onError(fn: (err: Error) => void): void {
  ERROR || (ERROR = Symbol("error"));
  if (Owner === null)
    IS_DEV &&
      console.warn("error handlers created outside a `createRoot` or `render` will never be run");
  else if (Owner.context === null || !Owner.context[ERROR]) {
    // terrible de-opt
    Owner.context = { ...Owner.context, [ERROR]: [fn] };
    mutateContext(Owner, ERROR, [fn]);
  } else Owner.context[ERROR].push(fn);
}
```

Старый API. Идея: добавить handler **на текущий Owner** без создания нового Computation.

Проблема: если Owner.context уже скопирован в children (через createComputation), то добавление к Owner.context не отразится на children'ах.

Решение: `mutateContext` (S:1816-1828) рекурсивно идёт по `owned` и проставляет новый ERROR ключ. Это **mutation** — нарушает immutability которую сохраняет catchError.

Комментарий S:1810 — `// terrible de-opt`. Solid сами признают что это плохой паттерн. Поэтому deprecated.

В катечError мы делаем чисто: новый Computation, новый context. Children, созданные после catchError, в своём scope.

В Flint мы тоже сделали чисто — наш catchError (F:890-916) меняет `Owner.context` на месте, но restore'ит в finally. То есть наш подход — **scoped mutation, не permanent**. У нас нет `onError` deprecated API.

---

## 6.11. Полный сценарий: createRoot dispose → cascade

```ts
let disposer;
const root = createRoot((d) => {
  disposer = d;
  const [count, setCount] = createSignal(0);
  
  createEffect(() => {
    console.log("effect run, count =", count());
    onCleanup(() => console.log("effect cleanup"));
  });
  
  return "result";
});

setTimeout(() => disposer(), 1000);
```

### Шаг 1: createRoot — setup

`createRoot(fn)`:
- fn.length === 1 (один arg), unowned = false.
- root = `{ owned: null, cleanups: null, context: parentCtx, owner: parent }`.
- updateFn = `() => fn(() => untrack(() => cleanNode(root)))`.
- IS_DEV → afterCreateOwner(root).
- swap Owner = root, Listener = null.
- `runUpdates(updateFn, true)`:
  - Updates is null → enter.
  - init = true → не аллоцируем Updates.
  - Effects = [].
  - ExecCount++.
  - try: updateFn() →
    - fn(disposeCallback) where disposeCallback = `() => untrack(() => cleanNode(root))`.

### Шаг 2: внутри fn

- `disposer = d` — сохраняем callback в outer scope.
- `createSignal(0)` — создаёт countState. Не привязывает к Owner (signals не привязываются).
- `createEffect(...)`:
  - runEffects = runUserEffects (первый user-effect).
  - Создаёт Computation `eff` с pure=false, user=true.
  - Effects = [] truthy (не null) → push в Effects: `Effects.push(eff)`.
- `return "result"` → updateFn returns.

### Шаг 3: completeUpdates(false)

- Updates is null → noop.
- wait = false.
- Transition = null → skip.
- e = Effects = [eff]. Effects = null.
- e.length > 0 → `runUpdates(() => runEffects(e), false)`:
  - Updates = [], Effects = [], ExecCount++.
  - runEffects = runUserEffects(e):
    - First pass: o = eff, e.user === true → queue[0] = eff, userLength = 1.
    - sharedConfig skip.
    - Second pass: runTop(eff):
      - state === STALE → ancestors = [eff]. Walk up to root → root has no state field → falsy → not pushed.
      - Reverse, updateComputation(eff):
        - cleanNode(eff): sources null → skip. owned null → skip. cleanups null → skip. state = 0.
        - runComputation(eff, undefined, ExecCount):
          - Listener = Owner = eff.
          - fn():
            - count() → subscribe eff to countState.
            - console.log("effect run, count = 0").
            - **onCleanup(() => console.log("effect cleanup"))** — Owner is eff → `eff.cleanups = [cleanupFn]`.
          - Restore Owner/Listener.
          - Publish: eff.value = undefined.

After Шаг 3:
- countState.observers = [eff], countState.observerSlots = [0].
- eff = { fn: ..., sources: [countState], sourceSlots: [0], owned: null, cleanups: [cleanupFn], owner: root, state: 0, value: undefined, ... }
- root.owned = [eff].
- Console: "effect run, count = 0".

### Шаг 4: 1 секунда спустя — `disposer()`

`disposer = () => untrack(() => cleanNode(root))`.

- untrack: Listener = listener (was null), Listener = null, try fn(), finally restore.
- fn: `cleanNode(root)`:
  - Фаза 1 (detach sources): root.sources undefined (Owner не имеет sources) → skip.
  - Фаза 2 (tOwned): root.tOwned undefined → skip.
  - Фаза 3 (owned):
    - Transition null, skip first branch.
    - root.owned = [eff]. Loop reverse, i=0, cleanNode(eff):
      - Фаза 1 (detach sources):
        - eff.sources = [countState], length 1.
        - while loop:
          - source = countState (pop). index = 0 (pop). obs = countState.observers = [eff].
          - obs.length === 1, n = eff (pop). s = 0 (pop).
          - index (0) === obs.length (0) после pop → skip the swap block.
        - sources/sourceSlots now empty arrays.
      - countState.observers is now empty array. countState.observerSlots empty array.
      - Фаза 2 (tOwned): skip.
      - Фаза 3 (owned): eff.owned is null → skip.
      - Фаза 4 (cleanups):
        - eff.cleanups = [cleanupFn]. Loop reverse, i=0, cleanupFn() → console.log("effect cleanup").
        - eff.cleanups = null.
      - Фаза 5 (state reset): eff.state = 0 (already).
      - delete eff.sourceMap (dev only).
    - root.owned = null.
  - Фаза 4 (cleanups): root.cleanups null → skip.
  - Фаза 5: root.state — root has no state field, set state = 0 anyway (no-op for plain Owner).

After dispose:
- root.owned = null. root forgot eff.
- eff still exists in memory (closure on disposer + maybe other references), но disconnected:
  - eff.sources empty. eff.observers undefined. eff.cleanups null.
  - countState.observers empty. **eff больше не получит триггер от setCount.**

Если setCount(5) после dispose:
- writeSignal(countState, 5):
  - value = 5.
  - countState.observers = [] (empty). length 0 → skip if-block. Nothing happens.

**Effect never re-runs**. Disposed.

Console output:
```
effect run, count = 0
// 1 second later
effect cleanup
```

---

## 6.12. Полный сценарий: error в effect → catchError ловит

```ts
createRoot(() => {
  const [n, setN] = createSignal(0);
  catchError(
    () => {
      createEffect(() => {
        if (n() === 1) throw new Error("bad");
        console.log("n =", n());
      });
    },
    (err) => console.log("caught:", err.message)
  );
  
  setN(1);
});
```

### Шаг 1: createRoot setup (как раньше)

Root = `{ owned: null, ... }`. Owner = root.

### Шаг 2: createSignal(0) — countState.

### Шаг 3: catchError(fn, handler):

- ERROR = Symbol("error") (lazy create).
- Owner = createComputation(undefined!, undefined, true):
  - Создаёт `errBoundary = { fn: undefined, state: STALE, pure: true, owner: root, context: root.context, sources: null, ... }`.
  - Push в `root.owned = [errBoundary]`.
  - Owner = errBoundary.
- Owner.context = `{ [ERROR]: [handler] }`.
- try fn():

### Шаг 4: createEffect(...):

- runEffects = runUserEffects (already).
- eff = `createComputation(effFn, undefined, false, STALE)`. 
  - eff.owner = errBoundary (current Owner). eff.context = errBoundary.context = `{ [ERROR]: [handler] }`. **Important**: eff inherits ERROR-handler через context copy.
  - Push в `errBoundary.owned = [eff]`.
- eff.user = true.
- Effects? Effects = [] (мы внутри createRoot's runUpdates init=true) — actually wait. init=true означает Updates not allocated. But Effects = [] (S:1542).
- `Effects ? Effects.push(eff) : updateComputation(eff)`. Effects = [] is truthy → push. **eff отложен в Effects, не запустился прямо сейчас.**

### Шаг 5: setN(1):

- writeSignal(countState, 1):
  - countState.value = 1.
  - countState.observers = ??? eff ещё не запускался, не подписался. countState.observers = null. → skip if-block.

OK так setN happens before effect first run. No observer marking.

### Шаг 6: fn() in catchError returns. finally: Owner = errBoundary.owner = root. Catch error? No throw yet.

catchError returns.

### Шаг 7: createRoot's updateFn done. completeUpdates(false):

- Updates null → skip.
- wait false.
- Transition null → skip.
- e = Effects = [eff]. Effects = null.
- e.length > 0 → runUpdates(() => runEffects(e), false):
  - Updates = [], Effects = [], ExecCount++.
  - runUserEffects([eff]):
    - First pass: eff.user → queue[0] = eff, userLength = 1.
    - Second pass: runTop(eff):
      - state === STALE → ancestors walk: eff.owner = errBoundary (Computation, has fn? **fn is undefined**, hmm).
        - `(!node.updatedAt || node.updatedAt < ExecCount)` — errBoundary.updatedAt is null → !null is true → continue.
        - `runningTransition ? node.tState : node.state` — errBoundary.state === STALE (от createComputation default).
        - Push errBoundary в ancestors.
        - Next iter: errBoundary.owner = root. root.updatedAt undefined → continue. root.state undefined → falsy → no push.
        - root.owner = null → while exits.
      - ancestors = [eff, errBoundary].
      - Reverse: i=1, node=errBoundary, state STALE → updateComputation(errBoundary):
        - `if (!node.fn) return;` — **errBoundary.fn is undefined** → return. Skip!
      - i=0, node=eff, state STALE → updateComputation(eff):
        - cleanNode(eff): empty.
        - runComputation(eff, undefined, ExecCount):
          - Listener = Owner = eff.
          - effFn():
            - n() → subscribe to countState. Read countState.value = 1.
            - **n() === 1 → throw new Error("bad")**.
          - **catch in runComputation** (S:1400):
            - eff.pure === false → skip pure-cleanup branch.
            - eff.updatedAt = time + 1.
            - return handleError(err):
              - owner = Owner = eff (default).
              - fns = `ERROR && eff && eff.context && eff.context[ERROR]` = `[handler]`. ✓
              - error = castError(err) = Error("bad").
              - Effects = [] truthy → push pseudo-Computation:
                ```
                Effects.push({
                  fn() { runErrors(error, [handler], eff); },
                  state: STALE
                });
                ```
          - finally: restore Owner = root, Listener = null.
      - Loop done.
    - **Effects now has [pseudoComp]** — но мы внутри runUpdates'а с этой Effects... Это значит pseudoComp пушится в **текущую** Effects queue (которую мы инициализировали в S:1542).

  - completeUpdates(false) для nested runUpdates:
    - Updates null → skip.
    - Effects = [pseudoComp]. e = [pseudoComp]. Effects = null.
    - runUpdates(() => runEffects(e), false):
      - Updates = [], Effects = [], ExecCount++.
      - runEffects = runUserEffects([pseudoComp]):
        - First pass: pseudoComp.user? Not set → !e.user is true → **runTop(pseudoComp)**:
          - state === STALE → ancestors = [pseudoComp]. Walk up: pseudoComp.owner = undefined (мы не создавали через createComputation, мы вручную сделали object) → falsy → exit while.
          - Reverse, updateComputation(pseudoComp):
            - cleanNode(pseudoComp): sources undefined → skip. owned undefined → skip. cleanups undefined → skip.
            - runComputation(pseudoComp, undefined, ExecCount):
              - Listener = Owner = pseudoComp.
              - pseudoComp.fn() → runErrors(error, [handler], eff):
                - try: for f of [handler]: f(error) → **handler(Error("bad"))** → console.log("caught: bad").
              - Restore.
        - userLength remains 0 (pseudoComp wasn't user-flagged).
        - Second pass loop doesn't run.
      - completeUpdates(false): Updates [] noop. Effects [] noop. Dev hook.

Console output:
```
caught: bad
```

Note: `console.log("n =", ...)` never logged because throw happened before it.

После всего:
- eff disposed via failed runComputation? No, eff is still alive: error handling doesn't dispose it. Just marks state = STALE and updatedAt = time+1.
- Next setN(2) would trigger eff again (eff is still in countState.observers).

This is intentional. Solid позволяет error-boundary "поймать ошибку и продолжить". Effect остаётся жив. Если хочешь — handler может вызвать диспоз самостоятельно.

---

## 6.13. Сравнение с Flint

| Аспект | Solid | Flint |
|---|---|---|
| `onCleanup` warning при `Owner === null` | dev-only (S:1009) | **silent** (F:874-878) |
| `onCleanup` return value | возвращает fn | не возвращает |
| `cleanNode` cleanup try/catch | нет | да (F:738-744) |
| `cleanNode` nullify fn после dispose | нет | нет в cleanNode (есть в Flint disposer'е) |
| `reset` for transition | да | нет |
| `castError` нормализация | да (S:1731) | нет |
| `catchError` создаёт новый Computation | да | **нет** — меняет Owner.context на месте + restore в finally |
| `catchError` без Owner | undefined behavior | работает (sync try/catch) |
| `handleError` defer в Effects | да | нет — sync вызов |
| `onError` (deprecated mutateContext) | есть | нет |
| ERROR constant | lazy Symbol | eager symbol |
| Error stack walk | через owner.context (built via inheritance) | через owner.owner walk |

**Главные смысловые различия**:

1. **catchError API** — у Solid создаётся новый Computation. У нас mutate existing Owner.context + restore. У нас проще, но семантически чуть другой: при rethrow handler'ом внутри Solid'овской catchError ошибка идёт через **`handleError(e, owner.owner)`**, где owner — наш специальный errBoundary Computation. У нас — через `owner.owner.owner...` walk до следующего ERROR_HANDLERS.

2. **handleError defer** — Solid откладывает sync error в effect-фазе в queue. Это даёт правильный order vs другие effects. Мы вызываем sync — может нарушить order но проще.

3. **cleanup try/catch** — мы более robust к битым cleanup'ам. Solid если cleanup throws — теряет остальные.

4. **`fn` nullification** — наш disposer hard-kill'ит fn. Solid просто cleanNode'ает (узел может resurrected через updateComputation).

5. **`onError` deprecated** — мы не реализовали (правильно — это плохой API).

---

## Что нужно запомнить из Части 6

1. **`cleanNode` это idempotent operation**. Не nullify-ит fn/owner — узел может re-run после cleanNode (что и делает updateComputation).

2. **`cleanNode` фазы**: detach sources (swap-with-last O(K)) → cascade tOwned (transition) → cascade owned (LIFO) → run cleanups (LIFO) → reset state.

3. **`onCleanup` привязывается к Owner, не Listener**. Внутри untrack cleanup всё равно привяжется к outer scope.

4. **Swap-with-last** в detach-from-sources даёт O(K) cleanup вместо O(K*N). Главный win параллельных массивов.

5. **`reset` для transition** — отложенный disposal через `Transition.disposed` Set. Cleanup на commit, rollback при abort.

6. **catchError создаёт новый Computation** только для держать context. Этот Computation **никогда не run'ится** (fn = undefined, updateComputation S:1370 early exit).

7. **Context inheritance shallow + clone-on-write** в catchError. Children created after catchError получают handler в **своём** context. Поэтому handleError lookup smотрит **только** на owner.context — этого достаточно.

8. **ERROR lazy Symbol**. Не создаётся до первого catchError. Zero overhead в приложениях без error boundaries.

9. **handleError может defer в Effects** через псевдо-Computation. Это для правильного порядка handler'ов внутри drain-волны.

10. **Solid не try/catch cleanups** — один битый cleanup останавливает teardown. Мы — robust (try/catch вокруг каждого).
