# Часть 7. `createRoot` / `untrack` / `batch` / `runWithOwner` — границы scope'а

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

В Частях 2-6 мы видели как реактивность **работает внутри**. Теперь смотрим как она **входит и выходит** из чужого кода — четыре функции, которые определяют **границы** активного reactive scope'а:

- **`createRoot`** — создаёт **новый** scope с собственным lifetime. Точка входа в реактивный мир.
- **`untrack`** — временно **отключает** tracking. Reads внутри не подпишутся на текущий Listener.
- **`batch`** — группирует несколько writes в **одну** волну.
- **`runWithOwner`** — выполняет код в **указанном** Owner-scope. Используется для async resumption.

Плюс две introspection-функции: `getOwner`, `getListener`.

Все они манипулируют двумя глобалами — `Owner` и `Listener` — через swap+finally паттерн. Это **универсальная идиома** Solid, которую мы видели в `runComputation` (Часть 3).

---

## 7.1. Mental model: Owner vs Listener

Прежде чем читать код, нужно держать в голове **две роли** этих глобалов:

### `Owner` — кто моя мама

- **Используется при создании** новых Computation/cleanup'ов.
- При `createComputation` (S:1448): `owner: Owner` — снимаем snapshot.
- При `onCleanup` (S:1010-1011): push в `Owner.cleanups`.
- Определяет **lifetime** — когда Owner disposed → cascade dispose ко всем `owned`.

### `Listener` — кто меня подпишет если я прочитаюсь

- **Используется при чтении** signal'ов.
- При `readSignal` (S:1308): если Listener truthy → subscribe.
- Определяет **dependency tracking** — какие computation'ы будут пересчитаны при write.

### Обычное состояние

Чаще всего `Owner === Listener` — оба указывают на одну и ту же Computation. Например, во время `runComputation` мы делаем `Listener = Owner = node` (S:1397).

### Где они расходятся

- **`untrack(fn)`**: Listener = null, Owner stays. Reads inside не subscribe, но onCleanup всё ещё привязывается.
- **`createRoot(fn)`**: Listener = null, Owner = root. Внутри fn нет активного tracker'а до первого `createEffect`/`createMemo`.
- **`runWithOwner(o, fn)`**: Listener = null, Owner = o. То же что createRoot но без создания нового scope.

То есть: **Listener = null часто, Owner = null редко**. Owner = null означает "мы вне любого scope" — обычно это значит ошибка дизайна (computations будут leak).

---

## 7.2. `createRoot` построчно (S:150-185)

```ts
export function createRoot<T>(fn: RootFunction<T>, detachedOwner?: typeof Owner): T {
  const listener = Listener,
    owner = Owner,
    unowned = fn.length === 0,
    current = detachedOwner === undefined ? owner : detachedOwner,
    root: Owner = unowned
      ? IS_DEV
        ? { owned: null, cleanups: null, context: null, owner: null }
        : UNOWNED
      : {
          owned: null,
          cleanups: null,
          context: current ? current.context : null,
          owner: current
        },
    updateFn = unowned
      ? IS_DEV
        ? () =>
            fn(() => {
              throw new Error("Dispose method must be an explicit argument to createRoot function");
            })
        : fn
      : () => fn(() => untrack(() => cleanNode(root)));

  if (IS_DEV) DevHooks.afterCreateOwner && DevHooks.afterCreateOwner(root);

  Owner = root;
  Listener = null;

  try {
    return runUpdates(updateFn as () => T, true)!;
  } finally {
    Listener = listener;
    Owner = owner;
  }
}
```

### Строки S:151-154 — snapshots

```ts
const listener = Listener,
  owner = Owner,
  unowned = fn.length === 0,
  current = detachedOwner === undefined ? owner : detachedOwner,
```

Снимаем текущие Listener/Owner. Эти будут восстановлены в finally.

`unowned = fn.length === 0` — это **detection trick**. Если функция объявлена с **нулём аргументов** → considered "unowned" mode. Если с одним (даже unused) → "owned" mode с dispose-callback'ом.

Это значит:
```ts
createRoot(() => { /* unowned, dispose never available */ });
createRoot((dispose) => { /* owned, dispose callback to call */ });
createRoot((_dispose) => { /* owned, even with unused param */ });
```

JS способ "is this fn 0-arity or N-arity" через `.length`. Хитрый, но работает.

`current` — это **актуальный parent** для нашего root. Если `detachedOwner` передан явно → используем его. Иначе — текущий Owner.

`detachedOwner` parameter позволяет создать root, который "цепляется" не к текущему scope'у, а к указанному. Это для advanced использования (например, Portal с custom scope).

### Строки S:155-164 — root construction

```ts
root: Owner = unowned
  ? IS_DEV
    ? { owned: null, cleanups: null, context: null, owner: null }
    : UNOWNED
  : {
      owned: null,
      cleanups: null,
      context: current ? current.context : null,
      owner: current
    },
```

**Если unowned**:
- В dev: **новый** объект `{ owned: null, cleanups: null, context: null, owner: null }` — чтобы DevTools видели каждый detached root отдельно.
- В prod: **singleton `UNOWNED`** (S:44-49) — общий для всех detached scope'ов. Экономия allocation. Trade-off: все unowned shared один Owner.

**Если owned**:
- Свежий объект.
- `context: current ? current.context : null` — наследуем context от current parent.
- `owner: current` — parent в tree.

### Строки S:165-174 — updateFn

```ts
updateFn = unowned
  ? IS_DEV
    ? () =>
        fn(() => {
          throw new Error("Dispose method must be an explicit argument to createRoot function");
        })
    : fn
  : () => fn(() => untrack(() => cleanNode(root)));
```

Что мы будем вызывать через runUpdates.

**Unowned + dev**: вызываем fn с фейк-dispose, который throws при попытке вызова. Это для catching багов "ты сказал .length === 0 но потом хочешь dispose".

**Unowned + prod**: просто `updateFn = fn`. Никаких аргументов не передаём.

**Owned**: `updateFn = () => fn(realDispose)` где `realDispose = () => untrack(() => cleanNode(root))`.

Почему `untrack` вокруг cleanNode? Чтобы reads/writes которые могут произойти **внутри cleanup'ов** не подписали никого. Cleanup это side-effect, не reactive computation.

**Closure capture**: realDispose замыкает `root` permanently. Если ты сохранил dispose в long-lived место — root тоже не GC'нется.

### Строка S:175 — DevHook

```ts
if (IS_DEV) DevHooks.afterCreateOwner && DevHooks.afterCreateOwner(root);
```

DevTools узнают о новом root.

### Строки S:177-184 — swap + run + restore

```ts
Owner = root;
Listener = null;

try {
  return runUpdates(updateFn as () => T, true)!;
} finally {
  Listener = listener;
  Owner = owner;
}
```

Swap: Owner = root, Listener = null. **Listener = null** — это значит внутри updateFn первый read signal'а не подпишется ни на кого. Только когда createEffect/createMemo создадут child Computation — внутри их `runComputation` swap'нется Listener на эту child computation.

`runUpdates(updateFn, true)` — init=true. Это **scope boundary mode** (не write-wave). См. Часть 4: при init=true `runUpdates` не allocate'ит Updates queue, signal writes сами создают mini-волны.

`!` после вызова — TypeScript non-null assertion. runUpdates может return undefined при catch, но в нормальном flow возвращает результат updateFn.

`finally`: восстанавливаем оба global'а. Гарантировано — даже если runUpdates throws, restore произойдёт.

---

## 7.3. `untrack` построчно (S:895-905)

```ts
export function untrack<T>(fn: Accessor<T>): T {
  if (!ExternalSourceConfig && Listener === null) return fn();

  const listener = Listener;
  Listener = null;
  try {
    if (ExternalSourceConfig) return ExternalSourceConfig.untrack(fn);
    return fn();
  } finally {
    Listener = listener;
  }
}
```

11 строк. Простая, но критически важная функция.

### Строка S:896 — fast path

```ts
if (!ExternalSourceConfig && Listener === null) return fn();
```

Если нет External Source И Listener уже null → нечего untrack'ать → straight call. Это **оптимизация** для частого случая когда мы untrack снаружи реактивного scope.

В **Flint** мы делаем то же (F:823): `if (Listener === null) return fn();`.

### Строки S:898-905 — swap + run + restore

```ts
const listener = Listener;
Listener = null;
try {
  if (ExternalSourceConfig) return ExternalSourceConfig.untrack(fn);
  return fn();
} finally {
  Listener = listener;
}
```

Стандартный swap-and-restore паттерн. **Только Listener меняется**. Owner stays — это значит:

- Reads inside fn не подпишутся (Listener = null).
- onCleanup inside fn привяжется к outer Owner.
- createComputation inside fn создаст child outer Owner'а.

Это и есть **семантика untrack'а** — "не трогай tracking, но scope ownership trees интактен".

ExternalSource branch — если есть external system (RxJS), используем её untrack чтобы внешняя система тоже знала.

---

## 7.4. `batch` построчно (S:884-886)

```ts
export function batch<T>(fn: Accessor<T>): T {
  return runUpdates(fn, false) as T;
}
```

3 строки. Самая короткая публичная функция в файле.

Делегирует напрямую в `runUpdates(fn, false)`. `init=false` означает "это write-wave, аллоцируй Updates queue".

Эффект (см. Часть 4):
- Если уже внутри волны → guard `if (Updates) return fn()` (S:1538) — просто fn() выполняется в существующей очереди.
- Если вне волны → создаётся новая волна с Updates=[], Effects=[], ExecCount++.

Все signal writes внутри fn попадают в общие Updates/Effects. Effects drain происходит **один раз** в конце.

В Flint (F:850-852): один-в-один:
```ts
export function batch<T>(fn: () => T): T {
  return runUpdates(fn, false) as T;
}
```

---

## 7.5. `runWithOwner` построчно (S:1046-1059)

```ts
export function runWithOwner<T>(o: typeof Owner, fn: () => T): T | undefined {
  const prev = Owner;
  const prevListener = Listener;
  Owner = o;
  Listener = null;
  try {
    return runUpdates(fn, true)!;
  } catch (err) {
    handleError(err);
  } finally {
    Owner = prev;
    Listener = prevListener;
  }
}
```

Похож на createRoot, но **без создания нового scope** — использует уже существующий `o`.

### Когда нужно

Сценарий: ты внутри createEffect, делаешь `fetch().then(data => { /* что делать? */ })`. К моменту resolve'а promise'а реактивный scope уже unwound — Owner вернулся к чему-то другому, Listener тоже.

Если ты в .then делаешь createEffect — он создаст orphan computation (или привяжется к чужому Owner'у, ещё хуже).

Решение:
```ts
const owner = getOwner();
fetch().then(data => {
  runWithOwner(owner, () => {
    createEffect(...);  // ← теперь правильно scoped
  });
});
```

### Строки S:1047-1050 — snapshot + swap

```ts
const prev = Owner;
const prevListener = Listener;
Owner = o;
Listener = null;
```

Listener = null (как в createRoot). Owner = o (переданный).

### Строки S:1051-1058 — run + handle + restore

```ts
try {
  return runUpdates(fn, true)!;
} catch (err) {
  handleError(err);
} finally {
  Owner = prev;
  Listener = prevListener;
}
```

`runUpdates(fn, true)` — init=true (scope boundary).

**Note**: есть **catch**, в отличие от createRoot. Solid'овский createRoot **не имеет** catch — там в runUpdates встроена обработка через completeUpdates → handleError. А runWithOwner ловит здесь напрямую, потому что используется для async-resumption, где ошибка не имеет понятного "outer scope" для попадания (мы внутри Promise callback'а).

В Flint (F:281-293) аналогично — мы тоже catch здесь.

---

## 7.6. Introspection: `getOwner` / `getListener`

```ts
export function getListener() {
  return Listener;
}

export function getOwner() {
  return Owner;
}
```

2 строки каждая. Просто return текущего глобала.

Используются в:
- `getOwner` — для capture'а scope в async resumption (см. runWithOwner).
- `getListener` — реже. В Flint мы exposeим только getOwner. Внутри Solid используется для `createReaction` и аналогов.

---

## 7.7. Полный сценарий: nested roots

```ts
let outerDispose, innerDispose;

createRoot((d1) => {
  outerDispose = d1;
  const [a, setA] = createSignal(1);
  
  createEffect(() => console.log("outer:", a()));
  
  createRoot((d2) => {
    innerDispose = d2;
    createEffect(() => console.log("inner:", a()));
  });
});

setA(5);     // Outputs: "outer: 5", "inner: 5"
innerDispose();
setA(10);    // Outputs: "outer: 10" (inner gone)
outerDispose();
setA(100);   // No output (everything gone)
```

### Setup phase

**createRoot #1 (outer)**:
- snapshots: listener=null, owner=null.
- unowned = false (fn.length === 1).
- current = null (no parent), root1 = `{ owned: null, ..., owner: null, context: null }`.
- updateFn = `() => fn1(() => untrack(() => cleanNode(root1)))`.
- swap: Owner = root1, Listener = null.
- runUpdates(updateFn, true):
  - init = true → Updates stays null.
  - Effects = [], ExecCount++.
  - try: updateFn():
    - fn1(disposeCallback1):
      - outerDispose = disposeCallback1.
      - createSignal(1) → aState.
      - **createEffect(() => console.log("outer:", a()))**:
        - eff1 = createComputation(..., false, STALE) — owner = root1, attached to root1.owned.
        - eff1.user = true.
        - Effects truthy ([]) → Effects.push(eff1).
      - **createRoot #2 (inner)**:
        - snapshots: listener=null, owner=root1.
        - unowned = false.
        - current = root1, root2 = `{ ..., owner: root1, context: null }`.
        - updateFn2 = `() => fn2(() => untrack(() => cleanNode(root2)))`.
        - swap: Owner = root2, Listener = null.
        - runUpdates(updateFn2, true):
          - Guard: Updates is null (createRoot #1 не аллоцировала) → enter.
          - init = true → не аллоцируем Updates.
          - Effects is `[]` (created by createRoot #1) → truthy → `wait = true`.
          - ExecCount++.
          - try: updateFn2():
            - fn2(disposeCallback2):
              - innerDispose = disposeCallback2.
              - **createEffect(...)**:
                - eff2 = createComputation, owner = root2, push to root2.owned.
                - eff2.user = true.
                - Effects truthy → push eff2. Effects = [eff1, eff2].
            - fn2 done.
          - completeUpdates(wait=true):
            - Updates null → skip.
            - **wait=true → return immediately**. Effects не дренятся (родительский completeUpdates обработает).
        - finally: Owner = root1, Listener = null.
    - fn1 done.
  - completeUpdates(wait=false) (для outer):
    - Updates null → skip.
    - wait = false → continue.
    - e = Effects = [eff1, eff2]. Effects = null.
    - e.length > 0 → runUpdates(() => runEffects(e), false):
      - Allocate new Updates=[], Effects=[], ExecCount++.
      - runUserEffects([eff1, eff2]):
        - First pass: both eff.user → queue = [eff1, eff2], userLength = 2.
        - Second pass: runTop(eff1) → updateComputation → subscribe to aState, log "outer: 1". runTop(eff2) → updateComputation → subscribe to aState (snapshot owner=eff2 inside its run), log "inner: 1".
      - completeUpdates(false): empty, devhook.
- finally: Owner = null, Listener = null.

After setup:
- root1.owned = [eff1, root2-as-Computation? **NO**] — wait. Did root2 get pushed to root1.owned?

Let me re-check. `createComputation` pushes to Owner.owned. `createRoot` doesn't use createComputation — it creates a plain Owner literal. So root2 is **NOT** in root1.owned. **root2 — detached from root1's lifetime!**

This is a critical detail. **Nested createRoot is NOT lifetime-attached.** root2.owner = root1 (set in S:163) but root1.owned does NOT contain root2.

So if outerDispose runs cleanNode(root1):
- root1.owned = [eff1].
- cleanNode(eff1) — dispose eff1 from aState's observers.
- **root2 untouched**. eff2 still subscribed to aState!

This is **intentional design** in Solid. nested createRoot creates **independent lifetimes**. To make them joined, you'd need explicit `onCleanup(() => innerDispose())` in outer scope.

Actually let me re-read createRoot... S:163: `owner: current` — root2.owner = root1. But nothing pushes root2 into root1.owned. Right, root1.owned only receives Computations created via createComputation.

OK. Let me continue:

- aState.observers = [eff1, eff2] (both effects subscribed).
- root1.owned = [eff1].
- root2.owned = [eff2].

### setA(5)

writeSignal(aState, 5):
- value = 5.
- observers = [eff1, eff2] → loop:
  - eff1.state CLEAN → push Effects, eff1.state = STALE.
  - eff2.state CLEAN → push Effects, eff2.state = STALE.
- completeUpdates → drain Effects via runUserEffects.
- runTop(eff1) → updateComputation → log "outer: 5".
- runTop(eff2) → updateComputation → log "inner: 5".

### innerDispose()

`innerDispose = () => untrack(() => cleanNode(root2))`.

- untrack: Listener=null, fn().
- cleanNode(root2):
  - sources: root2 has no sources field → skip.
  - tOwned: skip.
  - owned: root2.owned = [eff2]. cleanNode(eff2):
    - sources: eff2.sources = [aState]. Swap-with-last:
      - source = aState (pop). index = ??? (slot of eff2 в aState.observers).
      - aState.observers was [eff1, eff2]. eff2 was at index 1 (after eff1).
      - obs = aState.observers. obs.pop() = eff2 (n). s = aState.observerSlots.pop().
      - index (1) === obs.length (1) after pop → skip swap. aState.observers now = [eff1].
    - tOwned/owned/cleanups: skip (all null).
    - state = 0.
  - root2.owned = null.
  - cleanups null → skip.
  - state = 0.

After:
- aState.observers = [eff1] (only outer effect now).
- root2 disconnected.

### setA(10)

writeSignal → loop observers = [eff1] → push → drain → log "outer: 10". ✓

### outerDispose()

`outerDispose = () => untrack(() => cleanNode(root1))`.

- cleanNode(root1):
  - sources: skip.
  - tOwned: skip.
  - owned: root1.owned = [eff1]. cleanNode(eff1):
    - sources: [aState]. Swap-with-last:
      - source = aState. index = 0 (eff1 was sole observer).
      - obs.pop() = eff1. index (0) === obs.length (0) → skip swap. aState.observers = [].
  - root1.owned = null.

After:
- aState.observers = [].

### setA(100)

writeSignal:
- value = 100.
- observers.length = 0 → skip if-block. **Nothing happens.**

No output.

---

## 7.8. Полный сценарий: untrack inside effect

```ts
createRoot(() => {
  const [a, setA] = createSignal("a-init");
  const [b, setB] = createSignal("b-init");
  
  createEffect(() => {
    console.log("eff:", a(), untrack(() => b()));
  });
  
  setA("a-new");  // → "eff: a-new b-init"   (re-ran)
  setB("b-new");  // → no output             (b not tracked!)
  setA("a-2");    // → "eff: a-2 b-new"      (reads latest b on next a-trigger)
});
```

Эффект подписался **только на a**. `b()` внутри `untrack` не подписал effect на b.

Под капотом:
1. createEffect runs first time:
   - Listener = Owner = eff.
   - effFn():
     - a() → readSignal(aState):
       - Listener = eff → subscribe. eff.sources = [aState].
       - Return "a-init".
     - `untrack(() => b())`:
       - Listener = null (swap).
       - b() → readSignal(bState):
         - Listener === null → skip subscribe.
         - Return "b-init".
       - Restore Listener = eff.
     - console.log("eff:", "a-init", "b-init").
   - Restore globals.

После:
- aState.observers = [eff].
- bState.observers = null. **eff not subscribed to b**.

setA("a-new") → triggers eff → re-runs → reads a, untrack b. Subscribes to a again. Logs new values of both.

setB("b-new") → bState.observers = null → no notify. Effect не запускается.

setA("a-2") → re-runs effect → reads a (new), untrack b (reads CURRENT b.value = "b-new"). Logs.

**Это и есть idiom** — "read X but don't re-run when X changes". Очень распространённый паттерн для зависимостей-shortcuts: "при изменении query, fetch с current pageSize".

---

## 7.9. Полный сценарий: runWithOwner across async

```ts
createRoot(() => {
  const [data, setData] = createSignal(null);
  const owner = getOwner();
  
  fetch("/api").then(res => res.json()).then(json => {
    runWithOwner(owner, () => {
      setData(json);
      createEffect(() => {
        console.log("data:", data());
      });
    });
  });
});
```

Без runWithOwner: `.then(json => createEffect(...))` создал бы effect с Owner = null (мы вне createRoot scope в момент resolve'а). Это leak — effect никогда не disposed.

С runWithOwner: effect создаётся под `owner` (тот же что был при getOwner()) — диспозится когда createRoot закроется.

Пошагово:

1. createRoot setup. owner = root.
2. `getOwner()` снимает snapshot Owner === root.
3. fetch starts. createRoot's updateFn returns. completeUpdates done. **createRoot exited**. Owner restored to whatever was before.
4. ... время идёт ...
5. fetch resolves. `.then(json => runWithOwner(owner, ...))`:
   - runWithOwner: snapshots prev=null/whatever, prevListener=null. swap Owner = root (snapshot), Listener = null.
   - runUpdates(fn, true):
     - try: fn():
       - setData(json) → triggers any subscriber'ов data.
       - createEffect(...) — owner is root → push в root.owned. Effects? Probably allocated by setData's mini-wave actually...

Actually let me think. setData triggers writeSignal → runUpdates(_, false). guard `if (Updates) return fn()` — Updates is null at this point (we just entered runUpdates init=true which doesn't allocate Updates). So new wave starts, Updates=[], Effects=[], ExecCount++. Iterate observers (none yet, no one subscribed to data). completeUpdates: Updates empty, Effects empty. Done. Mini-wave finished.

Then createEffect:
- runEffects = runUserEffects (maybe set earlier? if not, gets set now first time).
- eff = createComputation(..., false, STALE). owner = root. Pushed to root.owned.
- eff.user = true.
- Effects? Now we're back in runUpdates(init=true)'s scope — but it didn't allocate Effects either. Wait, S:1542 `if (Effects) wait=true; else Effects=[]`. At runWithOwner's runUpdates entry: Effects was null → allocated [].
- `Effects ? Effects.push(eff) : updateComputation(eff)` — Effects truthy → push.

After fn done:
- runUpdates completeUpdates(wait=false):
  - drain Effects = [eff] via nested runUpdates → runUserEffects → runTop(eff) → execute → log "data: <json>".

- finally: restore Owner=prev, Listener=prevListener.

After:
- root.owned contains the new eff.
- eff subscribed to dataState.
- Future setData triggers eff re-run.

When createRoot disposed → cleanNode(root) → cleanNode(eff) → effect disposed properly.

**This is the magic of `runWithOwner` + `getOwner`**: bridges async boundaries while preserving lifetime semantics.

---

## 7.10. Сравнение с Flint

| Аспект | Solid | Flint |
|---|---|---|
| `createRoot` с unowned (fn.length=0) | UNOWNED singleton | **нет** — всегда normal scope |
| `createRoot` `detachedOwner` parameter | да | нет |
| dev-mode warning при unowned dispose() | да | нет |
| `untrack` fast path при Listener=null | да | да (F:823) |
| `untrack` ExternalSource branch | да | нет |
| `batch` API | да (S:884) | да (F:850) |
| `runWithOwner` catch | да (S:1053) | да (F:281-293) |
| `getOwner` / `getListener` | оба exposed | только getOwner exposed |
| `setOwner` exposed | нет | да (F:249-253) — для Injector integration |
| `createOwner` exposed | нет | да (F:261-269) |

**Главные отличия**:

1. **Нет unowned-mode в Flint**. createRoot всегда создаёт свежий root объект. Мы экономим singleton overhead, но платим allocation. Для нас это OK — мы используем createRoot редко (только в mapArrayKeyed per-row и top-level).

2. **`setOwner` / `createOwner` экспонированы у нас** — это для Injector integration. Solid этого не делает (DI — opt-in package solid-js/store), но у нас core знает про Injector.

3. **`createRoot` не имеет dev-warnings** в Flint. Это пробел — Solid'овский warning "computations created outside createRoot will never be disposed" нам бы тоже не помешал.

4. **`detachedOwner` parameter** — advanced fishка Solid для Portal-like компонентов. Мы не имеем.

5. **runUpdates init=true semantics** идентичны: scope boundary без allocate'а Updates.

---

## 7.11. Idiomatic patterns — типичное использование

### 1. createRoot для long-lived stores

```ts
let dispose;
const store = createRoot((d) => {
  dispose = d;
  const [count, setCount] = createSignal(0);
  return { count, setCount };
});
```

Store живёт до dispose. Useful для singletons.

### 2. untrack для "read but don't track"

```ts
createEffect(() => {
  // re-run when token changes, but always use latest endpoint
  fetch(untrack(() => endpoint()), { headers: { Auth: token() } });
});
```

### 3. batch для multiple writes

```ts
batch(() => {
  setFirstName("John");
  setLastName("Doe");
  setAge(30);
});  // ← single re-render
```

### 4. runWithOwner для async

```ts
const owner = getOwner();
setTimeout(() => {
  runWithOwner(owner, () => {
    // anything created here is owned by snapshot scope
  });
}, 1000);
```

### 5. untrack inside cleanup

```ts
onCleanup(() => {
  // untrack потому что cleanup shouldn't subscribe to anything
  const finalVal = untrack(() => signal());
  saveToStorage(finalVal);
});
```

---

## Что нужно запомнить из Части 7

1. **Owner ≠ Listener**. Owner — кто моя мама (lifetime). Listener — кто меня подпишет (tracking). Обычно одинаковые, untrack их разделяет.

2. **createRoot** — создаёт scope с своим lifetime. `fn.length === 0` определяет unowned mode (dispose недоступен, singleton UNOWNED). С аргументом — нормальный scope с dispose callback'ом.

3. **`runUpdates(fn, true)`** — это **scope boundary mode**, не write-wave. Не аллоцирует Updates. Signal writes внутри создают свои mini-волны.

4. **createRoot nested == NOT lifetime-attached**. Inner root становится child через `owner: parent`, но parent.owned его **не содержит**. Inner живёт отдельной жизнью. Чтобы привязать — explicit `onCleanup(() => innerDispose)`.

5. **untrack меняет ТОЛЬКО Listener**. Owner stays. Поэтому onCleanup внутри untrack привязывается к outer scope.

6. **untrack fast path** для Listener=null — straight call без swap. Экономит overhead в hot path.

7. **batch = `runUpdates(fn, false)`**. Thin wrapper. Re-entrant via guard в runUpdates.

8. **runWithOwner** — для async resumption. Снимаешь Owner через getOwner, потом восстанавливаешь через runWithOwner. Спасает от orphan computations.

9. **Все четыре функции — swap+finally pattern**. snapshot globals → swap → try { run } finally { restore }. Универсальная идиома Solid.

10. **`runWithOwner` имеет catch**, createRoot не имеет. Потому что runWithOwner вызывается из async-boundary где outer scope для error'а не очевиден.
