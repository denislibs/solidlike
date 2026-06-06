# Часть 3. Жизнь Computation: рождение, выполнение, пересчёт

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

В Части 2 мы разобрали как сигнал хранит подписки. Теперь смотрим **что собственно подписывается** — Computation: тот узел, который имеет `fn` (функцию-вычислитель) и который может реагировать на изменения upstream-сигналов.

Четыре функции составляют lifecycle Computation'а:
1. **`createComputation`** — рождение узла, привязка к Owner-tree.
2. **`runComputation`** — выполнение `fn`, обновление графа подписок, публикация value.
3. **`updateComputation`** — обёртка: clean + run.
4. **`runTop`** — schedule-aware run: учитывает порядок родителей, обрабатывает PENDING через lookUpstream.

`createMemo` / `createEffect` / `createRenderEffect` — это **фабрики** поверх этих четырёх. Они конструируют узел через `createComputation` и кикают его первый run через `updateComputation`.

---

## 3.1. Общая картина — один lifecycle

```
createMemo(fn)
  └─ createComputation(fn, init, pure=true, state=STALE)
     ├─ Создаёт object literal { fn, state, sources: null, ... }
     ├─ Привязывает к Owner.owned
     └─ Возвращает узел c
  └─ c.observers = null  ← делаем из Computation'а Memo (добавляем SignalState поля)
  └─ updateComputation(c)
     ├─ cleanNode(c)              ← пусто на первом запуске
     └─ runComputation(c, init, ExecCount):
        ├─ swap Owner/Listener = c
        ├─ nextValue = c.fn(init)  ← внутри происходят readSignal вызовы → subscribe
        ├─ restore Owner/Listener
        └─ writeSignal(c, nextValue, isComp=true)  ← для memo это публикация value

Позже, при setX(5):
  └─ writeSignal(xState, 5)
     ├─ xState.value = 5
     ├─ for o of observers:
     │    Updates.push(o)         ← наш memo
     │    o.state = STALE
     └─ completeUpdates():
        └─ runQueue(Updates):
           └─ runTop(c):
              ├─ state === STALE, walk ancestors
              ├─ ancestors = [c]
              └─ updateComputation(c) → cleanNode → runComputation → ...
```

---

## 3.2. `createComputation` построчно (S:1432-1502)

```ts
function createComputation<Next, Init = unknown>(
  fn: EffectFunction<Init | Next, Next>,
  init: Init,
  pure: boolean,
  state: ComputationState = STALE,
  options?: EffectOptions
): Computation<Init | Next, Next> {
  const c: Computation<Init | Next, Next> = {
    fn,
    state: state,
    updatedAt: null,
    owned: null,
    sources: null,
    sourceSlots: null,
    cleanups: null,
    value: init,
    owner: Owner,
    context: Owner ? Owner.context : null,
    pure
  };

  if (Transition && Transition.running) {
    c.state = 0;
    c.tState = state;
  }

  if (Owner === null)
    IS_DEV &&
      console.warn(
        "computations created outside a `createRoot` or `render` will never be disposed"
      );
  else if (Owner !== UNOWNED) {
    if (Transition && Transition.running && (Owner as Memo<Init, Next>).pure) {
      if (!(Owner as Memo<Init, Next>).tOwned) (Owner as Memo<Init, Next>).tOwned = [c];
      else (Owner as Memo<Init, Next>).tOwned!.push(c);
    } else {
      if (!Owner.owned) Owner.owned = [c];
      else Owner.owned.push(c);
    }
  }

  if (IS_DEV && options && options.name) c.name = options.name;

  if (ExternalSourceConfig && c.fn) { ... }

  if (IS_DEV) DevHooks.afterCreateOwner && DevHooks.afterCreateOwner(c);

  return c;
}
```

### Строки S:1439-1451 — object literal

```ts
const c: Computation<Init | Next, Next> = {
  fn,
  state: state,
  updatedAt: null,
  owned: null,
  sources: null,
  sourceSlots: null,
  cleanups: null,
  value: init,
  owner: Owner,
  context: Owner ? Owner.context : null,
  pure
};
```

**Object literal в фиксированном порядке полей.** V8 создаёт hidden class по этому порядку. Все Computation'ы (memo, effect, render-effect) — одинаковый hidden class → inline caching, монорморфный property access.

Если бы мы использовали `class Computation { ... }` и `new Computation()` — тоже OK, но object literal даёт control над порядком инициализации без overhead'а constructor call.

Заметь — никаких `user`, `suspense`, `tState`. Это **опциональные** поля, добавляются позже когда нужно (например `c.user = true` в createEffect, S:369).

`updatedAt: null` — это важно. Не `0` а именно `null`. Используется как sentinel "ни разу не запускался". В `runComputation` (S:1419): `if (!node.updatedAt || node.updatedAt <= time)` — `null` falsy → проходим в block. В `runTop` (S:1512): `!node.updatedAt || node.updatedAt < ExecCount` — `null` falsy → ancestor walk идёт вверх.

`value: init` — стартовое значение. Для memo, после первого run'а, это станет result'ом fn. Для effect — тоже, но обычно undefined.

`owner: Owner` — снимаем snapshot текущего Owner. Эта computation теперь "принадлежит" этому Owner.

`context: Owner ? Owner.context : null` — наследуем context. **Это важный механизм** — DI / ErrorBoundary / SuspenseContext передаются через context. При создании дочерней computation мы копируем ссылку на context родителя.

Важно: **копия ссылки**, не deep clone. Если потом catchError mutateContext'нет родителя — это **может не отразиться** на детях, потому что у них уже свой context-pointer. Решается через `mergeProps`/clone в catchError (S:1024-1036).

`pure` — флаг "это memo/render-effect или нет".

### Строки S:1453-1456 — transition init

```ts
if (Transition && Transition.running) {
  c.state = 0;
  c.tState = state;
}
```

Если узел создаётся **внутри transition'а** (например, memo вычислилось в shadow-режиме):
- `state = 0` (CLEAN в реальном графе — этот узел "ещё не существует" в committed view).
- `tState = state` (STALE в shadow — нужно посчитать).

Это даёт изоляцию: новые memo внутри transition не "видны" обычному графу пока transition не закоммитится.

В Flint этого нет — у нас просто `state = STALE` всегда.

### Строки S:1458-1471 — привязка к Owner

```ts
if (Owner === null)
  IS_DEV &&
    console.warn(
      "computations created outside a `createRoot` or `render` will never be disposed"
    );
else if (Owner !== UNOWNED) {
  if (Transition && Transition.running && (Owner as Memo<Init, Next>).pure) {
    if (!(Owner as Memo<Init, Next>).tOwned) (Owner as Memo<Init, Next>).tOwned = [c];
    else (Owner as Memo<Init, Next>).tOwned!.push(c);
  } else {
    if (!Owner.owned) Owner.owned = [c];
    else Owner.owned.push(c);
  }
}
```

**Три ветки**:

**1. `Owner === null`** (S:1458-1462) — computation создаётся **вне** createRoot/render. Это утечка: никто никогда не задиспозит этот узел. Warning в dev, тишина в prod. Эту проверку у нас в Flint **нет** — но мы должны бы добавить (типичная ошибка пользователей).

**2. `Owner === UNOWNED`** (S:1463) — мы внутри detached root (createRoot без dispose-параметра). UNOWNED специально не имеет `owned` поля для накопления (потому что **никогда не диспозится**). Не привязываем — узел "свободно плавает". 

В нашем Flint мы делаем то же самое (F:525): `if (Owner !== null && Owner !== UNOWNED) push`.

**3. Normal case** (S:1467-1470) — push в `Owner.owned`. Lazy alloc: `if (!Owner.owned) [c] else push`.

**Specialty в transition** (S:1464-1466): если идёт transition И Owner это pure-computation → push в `Owner.tOwned` вместо `Owner.owned`. Это даёт **shadow ownership tree** — внутри transition'а pure computation'ы плодят детей в shadow-список. На коммите transition'а: `tOwned → owned` (S:1583).

Зачем? Если transition аборнётся (например, бросит ошибку, или другая transition обгонит) — shadow-tree удаляется без затрагивания реального `owned`. Это даёт **rollback semantics**.

### Строка S:1473 — name (DevTools)

```ts
if (IS_DEV && options && options.name) c.name = options.name;
```

Простая запись имени для DevTools отображения.

### Строки S:1475-1497 — External source wrapping

```ts
if (ExternalSourceConfig && c.fn) {
  const sourceFn = c.fn;
  const [track, trigger] = createSignal<void>(undefined, { equals: false });
  const ordinary = ExternalSourceConfig.factory(sourceFn, trigger);
  onCleanup(() => ordinary.dispose());
  let inTransition: ExternalSource | undefined;
  const triggerInTransition: () => void = () =>
    startTransition(trigger).then(() => {
      if (inTransition) {
        inTransition.dispose();
        inTransition = undefined;
      }
    });
  c.fn = x => {
    track();
    if (Transition && Transition.running) {
      if (!inTransition)
        inTransition = ExternalSourceConfig!.factory(sourceFn, triggerInTransition);
      return inTransition.track(x);
    }
    return ordinary.track(x);
  };
}
```

Активируется только если `enableExternalSource(factory, untrack)` был вызван. Тогда **каждый Computation** оборачивает свою fn в external track:

1. Создаём служебный signal `track/trigger` с `equals: false` (всегда триггерит на write).
2. Создаём `ordinary` external source через factory.
3. Регистрируем onCleanup для disposing external source при cleanup узла.
4. Заменяем `c.fn`:
   - Сначала вызываем `track()` — подписываем себя на служебный signal (чтобы внешний trigger мог нас разбудить).
   - Если в transition — используем `inTransition` external source (lazy-created), который через `triggerInTransition` запускает startTransition вместо direct trigger'а.
   - Иначе — обычный `ordinary.track(x)`.

Это очень специфическая фича. Solid её добавил для интеграции с другими реактивными системами (типа RxJS observables) — внешняя система может trigger'ить реактивность Solid'а через `trigger()`, и Solid знает что эта computation зависит от неё.

В Flint этого нет. Если понадобится — можно сделать аналогично.

### Строка S:1499 — DevHooks

```ts
if (IS_DEV) DevHooks.afterCreateOwner && DevHooks.afterCreateOwner(c);
```

DevTools узнают о новом узле.

### Строка S:1501 — return

```ts
return c;
```

Возвращаем сам узел. Дальше вызывающий код может его обогатить — например, в `createMemo` (S:457-459):

```ts
const c = createComputation(...) as Partial<Memo>;
c.observers = null;          // ← добавляем SignalState поля
c.observerSlots = null;
c.comparator = options.equals || undefined;
```

Это превращает Computation в Memo "по факту". В TypeScript это `Partial<Memo>` cast, но runtime просто добавляет поля.

---

## 3.3. `runComputation` построчно (S:1393-1430)

Это **горячая** функция. Каждый recompute проходит через неё.

```ts
function runComputation(node: Computation<any>, value: any, time: number) {
  let nextValue;
  const owner = Owner,
    listener = Listener;
  Listener = Owner = node;
  try {
    nextValue = node.fn(value);
  } catch (err) {
    if (node.pure) {
      if (Transition && Transition.running) {
        node.tState = STALE;
        (node as Memo<any>).tOwned && (node as Memo<any>).tOwned!.forEach(cleanNode);
        (node as Memo<any>).tOwned = undefined;
      } else {
        node.state = STALE;
        node.owned && node.owned.forEach(cleanNode);
        node.owned = null;
      }
    }
    node.updatedAt = time + 1;
    return handleError(err);
  } finally {
    Listener = listener;
    Owner = owner;
  }
  if (!node.updatedAt || node.updatedAt <= time) {
    if (node.updatedAt != null && "observers" in node) {
      writeSignal(node as Memo<any>, nextValue, true);
    } else if (Transition && Transition.running && node.pure) {
      if (!Transition.sources.has(node as Memo<any>)) node.value = nextValue;
      Transition.sources.add(node as Memo<any>);
      (node as Memo<any>).tValue = nextValue;
    } else node.value = nextValue;
    node.updatedAt = time;
  }
}
```

### Строки S:1395-1397 — Owner/Listener swap

```ts
let nextValue;
const owner = Owner,
  listener = Listener;
Listener = Owner = node;
```

Сохраняем текущие Owner/Listener в локальные `owner` и `listener`. Ставим оба глобала на `node`.

**Один свап-присвоение `Listener = Owner = node`** — это идиома "присвой обоим одно значение". Минимальный код.

Теперь:
- Любая `readSignal` внутри fn подпишет `node`.
- Любой `createComputation` внутри fn привяжется к `node` как Owner.
- Любой `onCleanup` внутри fn привяжется к `node.cleanups`.

### Строка S:1399 — invoke fn

```ts
nextValue = node.fn(value);
```

Вызов пользовательской функции с прошлым value. Это **может занять любое время** и сделать **что угодно** — синхронные writes в сигналы, создание новых computation'ов, чтение, throw.

Внутри fn:
- Read'ы триггерят subscribe.
- Write'ы триггерят writeSignal → runUpdates(_, false) → возможно nested wave.
- onCleanup пушит в `node.cleanups`.
- createComputation создаёт child node, привязанный к `node`.

### Строки S:1400-1414 — error handling

```ts
} catch (err) {
  if (node.pure) {
    if (Transition && Transition.running) {
      node.tState = STALE;
      (node as Memo<any>).tOwned && (node as Memo<any>).tOwned!.forEach(cleanNode);
      (node as Memo<any>).tOwned = undefined;
    } else {
      node.state = STALE;
      node.owned && node.owned.forEach(cleanNode);
      node.owned = null;
    }
  }
  node.updatedAt = time + 1;
  return handleError(err);
}
```

Если fn бросил:

**Если pure** (memo / render-effect):
- В transition: `tState = STALE`, чистим `tOwned`.
- Не в transition: `state = STALE`, чистим `owned`.

Зачем чистить owned? Потому что partial run мог создать половину детей перед throw'ом. Эти half-created дети — мусор. Чистим, чтобы следующий run начался с чистого листа.

**Если НЕ pure** (user-effect) — **ничего не делаем** с состоянием. Не помечаем как STALE, не чистим owned. Идея: user-effect упал → его дети могут быть валидными → не уничтожаем их.

Это **семантически отличается от Flint**. В Flint (F:549-556) мы **всегда** чистим owned и ставим STALE, независимо от pure/non-pure.

Дальше:
- `node.updatedAt = time + 1` — помечаем "обновлён в следующей волне". Это значит в текущей волне его больше не возьмём (`updatedAt > time`), но в любой следующей — да.
- `return handleError(err)` — отдаём ошибку обработчику (если нет — re-throw).

### Строки S:1415-1418 — finally restore

```ts
} finally {
  Listener = listener;
  Owner = owner;
}
```

Восстанавливаем globals. Даже если fn бросил, даже если handleError бросил — Owner/Listener вернутся к prior state. Это **гарантия** что reactive graph не сломается из-за непойманного error'а.

### Строки S:1419-1429 — publish nextValue

```ts
if (!node.updatedAt || node.updatedAt <= time) {
  if (node.updatedAt != null && "observers" in node) {
    writeSignal(node as Memo<any>, nextValue, true);
  } else if (Transition && Transition.running && node.pure) {
    if (!Transition.sources.has(node as Memo<any>)) node.value = nextValue;
    Transition.sources.add(node as Memo<any>);
    (node as Memo<any>).tValue = nextValue;
  } else node.value = nextValue;
  node.updatedAt = time;
}
```

Это часть, где **memo публикует** своё новое значение.

**Условие S:1419** `!node.updatedAt || node.updatedAt <= time` — "ещё не обновлялся в этой волне или раньше". Если уже обновлялся (`updatedAt > time`, что могло случиться при self-write через writeSignal) — пропускаем повторную публикацию. **Это и есть Solid'овская cycle protection.**

**Три ветки публикации**:

**1. Memo второй раз и далее** (S:1420-1421):
```ts
if (node.updatedAt != null && "observers" in node) {
  writeSignal(node as Memo<any>, nextValue, true);
}
```
Условие: `updatedAt != null` (не первый запуск) И `"observers" in node` (это memo). Тогда **вызываем writeSignal**, который будет:
- Сравнивать с comparator.
- Если изменилось — пометить observers как STALE, запихнуть в Updates/Effects.
- Каскадировать markDownstream.

Третий параметр `true` — это `isComp` флаг "это memo пишет себя". В writeSignal он используется чтобы избежать double-marking в transition (S:1338).

**2. Transition self-publish memo** (S:1422-1426):
```ts
} else if (Transition && Transition.running && node.pure) {
  if (!Transition.sources.has(node as Memo<any>)) node.value = nextValue;
  Transition.sources.add(node as Memo<any>);
  (node as Memo<any>).tValue = nextValue;
}
```
Memo вычислилось внутри transition. Если ещё не в transition.sources — также пишем в `value` (committed). Регистрируем в sources. Пишем в `tValue`.

**3. First run, или non-memo** (S:1427):
```ts
} else node.value = nextValue;
```
Просто `node.value = nextValue`. Никакой каскад не нужен:
- Memo первый раз — у него ещё нет observers (никто его не прочитал).
- User-effect / render-effect — у них нет observers вообще (они не Memo).

**`node.updatedAt = time`** (S:1428) — marking "обновился в эту волну". Это блокирует повторный update в той же волне.

---

## 3.4. `updateComputation` построчно (S:1369-1391)

```ts
function updateComputation(node: Computation<any>) {
  if (!node.fn) return;
  cleanNode(node);
  const time = ExecCount;
  runComputation(
    node,
    Transition && Transition.running && Transition.sources.has(node as Memo<any>)
      ? (node as Memo<any>).tValue
      : node.value,
    time
  );

  if (Transition && !Transition.running && Transition.sources.has(node as Memo<any>)) {
    queueMicrotask(() => {
      runUpdates(() => {
        Transition && (Transition.running = true);
        Listener = Owner = node;
        runComputation(node, (node as Memo<any>).tValue, time);
        Listener = Owner = null;
      }, false);
    });
  }
}
```

### Строка S:1370 — fn guard

```ts
if (!node.fn) return;
```

Если у узла нет fn (disposed как-то?) — exit. В обычном Solid `fn` всегда есть (он не nullable). Эта проверка скорее defensive. В Flint мы используем `fn = null` для hard-kill в disposer — у нас этот guard критичен.

### Строка S:1371 — cleanNode

```ts
cleanNode(node);
```

**Чистим узел перед run'ом.** Это значит:
- Отписываемся от всех source'ов (sources/sourceSlots — empty).
- Diposeим всех children (owned — empty).
- Запускаем cleanups в reverse.

После cleanNode узел "пустой" — никаких подписок, никаких детей, никаких cleanups. Но fn остался, value остался, owner остался.

Это даёт **dynamic dependency tracking**: каждый run строит граф подписок с нуля. Если в этом run'е fn не прочитал X — мы на X не подписаны.

В Flint мы делаем то же самое (F:586): `cleanNode(node); runComputation(...)`.

### Строки S:1372-1379 — runComputation invocation

```ts
const time = ExecCount;
runComputation(
  node,
  Transition && Transition.running && Transition.sources.has(node as Memo<any>)
    ? (node as Memo<any>).tValue
    : node.value,
  time
);
```

Снимаем snapshot ExecCount в `time`. Это **wave id** на момент start'а update'а. Передаём в runComputation, чтобы он знал когда узел был обновлён.

Передаём **prev value** — `tValue` если transition + node в transition.sources, иначе `value`. Это то что попадёт в fn как первый параметр (`(prev) => next`).

### Строки S:1381-1390 — async transition recompute

```ts
if (Transition && !Transition.running && Transition.sources.has(node as Memo<any>)) {
  queueMicrotask(() => {
    runUpdates(() => {
      Transition && (Transition.running = true);
      Listener = Owner = node;
      runComputation(node, (node as Memo<any>).tValue, time);
      Listener = Owner = null;
    }, false);
  });
}
```

Сложный edge case. Условие:
- Transition существует.
- НЕ running (стадия накопления writes).
- Node уже в transition.sources.

Значит: transition открыт, мы только что обычно обновили этот узел (написали в `value`), но он также в transition.sources с tValue. Нужно через microtask пересчитать ещё раз в transition-режиме чтобы tValue получило правильное значение.

Это патч для GitHub Issue #2046 (упомянуто в комменте S:1423). Очень специфичный edge case.

---

## 3.5. `runTop` построчно (S:1504-1535)

Это **schedule-aware runner**. Вызывается из `runQueue` (S:1605) для каждого узла в очереди.

```ts
function runTop(node: Computation<any>) {
  const runningTransition = Transition && Transition.running;
  if ((runningTransition ? node.tState : node.state) === 0) return;
  if ((runningTransition ? node.tState : node.state) === PENDING) return lookUpstream(node);
  if (node.suspense && untrack(node.suspense.inFallback!)) return node.suspense.effects!.push(node);
  const ancestors = [node];
  while (
    (node = node.owner as Computation<any>) &&
    (!node.updatedAt || node.updatedAt < ExecCount)
  ) {
    if (runningTransition && Transition!.disposed.has(node)) return;
    if (runningTransition ? node.tState : node.state) ancestors.push(node);
  }
  for (let i = ancestors.length - 1; i >= 0; i--) {
    node = ancestors[i];
    if (runningTransition) {
      let top = node,
        prev = ancestors[i + 1];
      while ((top = top.owner as Computation<any>) && top !== prev) {
        if (Transition!.disposed.has(top)) return;
      }
    }
    if ((runningTransition ? node.tState : node.state) === STALE) {
      updateComputation(node);
    } else if ((runningTransition ? node.tState : node.state) === PENDING) {
      const updates = Updates;
      Updates = null;
      runUpdates(() => lookUpstream(node, ancestors[0]), false);
      Updates = updates;
    }
  }
}
```

### Строки S:1505-1508 — early exits

```ts
const runningTransition = Transition && Transition.running;
if ((runningTransition ? node.tState : node.state) === 0) return;
if ((runningTransition ? node.tState : node.state) === PENDING) return lookUpstream(node);
if (node.suspense && untrack(node.suspense.inFallback!)) return node.suspense.effects!.push(node);
```

**Три быстрых exit'а**:

1. **state === CLEAN** — нечего делать, return.
2. **state === PENDING** — не STALE, вызываем `lookUpstream` (это рекурсивно поднимется проверить ancestors). Возвращаем.
3. **Suspense fallback** — если узел внутри Suspense, и Suspense сейчас отображает fallback (не контент) — кладём узел в `suspense.effects` для отложенного запуска когда Suspense выйдет из fallback'а.

Если ни одно из условий — значит state === STALE, продолжаем.

### Строки S:1509-1516 — ancestor walk

```ts
const ancestors = [node];
while (
  (node = node.owner as Computation<any>) &&
  (!node.updatedAt || node.updatedAt < ExecCount)
) {
  if (runningTransition && Transition!.disposed.has(node)) return;
  if (runningTransition ? node.tState : node.state) ancestors.push(node);
}
```

**Walk вверх по owner chain.** Условие продолжения:
- `node = node.owner` — поднимаемся к родителю. Если null — exit while.
- `!node.updatedAt || node.updatedAt < ExecCount` — родитель **не обновлялся в этой волне**. Если уже обновлялся — exit (он свежий, можно начать с этого уровня).

В цикле:
- Если transition И этот родитель disposed — abort полностью (return). Disposed-в-transition узлы не должны больше run'ить.
- Если у родителя state != CLEAN (STALE или PENDING) — добавляем в ancestors.

**Идея**: вместо того чтобы напрямую обновлять только node, мы поднимаемся вверх и собираем всех "грязных" предков. Потом обновим их сверху вниз — гарантия что родитель обновился до того как мы.

В **Flint** мы делаем то же самое в `runTop` (F:602-610), плюс ещё топосортируем queue по depth (F:680). Solid топосорта не делает — только ancestor walk per node.

### Строки S:1517-1534 — top-down update

```ts
for (let i = ancestors.length - 1; i >= 0; i--) {
  node = ancestors[i];
  if (runningTransition) {
    let top = node,
      prev = ancestors[i + 1];
    while ((top = top.owner as Computation<any>) && top !== prev) {
      if (Transition!.disposed.has(top)) return;
    }
  }
  if ((runningTransition ? node.tState : node.state) === STALE) {
    updateComputation(node);
  } else if ((runningTransition ? node.tState : node.state) === PENDING) {
    const updates = Updates;
    Updates = null;
    runUpdates(() => lookUpstream(node, ancestors[0]), false);
    Updates = updates;
  }
}
```

**Loop reverse** — `i = ancestors.length - 1; i >= 0; i--`. Идём от самого старого ancestor'а к node. То есть **сверху вниз по owner-tree**.

В каждой итерации:

**Transition-only check** (S:1519-1525): между текущим ancestor'ом и prev (предыдущим обработанным, либо undefined для первой итерации) — есть ли disposed узлы? Если да — abort. Это защита от обработки уже-помеченных-на-dispose в transition.

**Update logic**:
- Если **STALE** → `updateComputation(node)`. Рекомпьют со всеми подписками с нуля.
- Если **PENDING** → `lookUpstream` через runUpdates wrap. lookUpstream поднимется вверх по этому узлу's sources, найдёт STALE memo'ы, **обновит их**. Если все upstream'ы оказались CLEAN после check'а — узел сам становится CLEAN без recompute.

`runUpdates(_, false)` обёртка с `Updates = null` нужна чтобы lookUpstream не мешал текущей очереди.

---

## 3.6. Полный сценарий: рождение memo + первое чтение + setX

```ts
createRoot(() => {
  const [x, setX] = createSignal(1);
  const doubled = createMemo(() => x() * 2);  // ← lifecycle starts here

  console.log(doubled());  // → 2
  setX(5);
  console.log(doubled());  // → 10
});
```

### Шаг 1: createMemo(() => x() * 2)

Внутри `createMemo` (S:434-465):

```ts
options = { equals: equalFn };
const c = createComputation(
  fn = () => x() * 2,
  value = undefined,
  pure = true,
  state = 0,        // ← important! state = 0, not STALE
  options
);
c.observers = null;
c.observerSlots = null;
c.comparator = equalFn;
updateComputation(c);  // ← кикает первый run
return readSignal.bind(c);
```

Заметь: `state = 0` (CLEAN) при создании. **Solid создаёт memo как CLEAN.** Это потому что `updateComputation` сразу пересчитает его и выставит CLEAN.

В Flint мы делаем `state = STALE` (F:1102-1107) и **НЕ** вызываем updateComputation — наш memo lazy. Это разница.

### Шаг 2: createComputation выполняется

`c = { fn: ()=>x()*2, state: 0, updatedAt: null, owned: null, sources: null, sourceSlots: null, cleanups: null, value: undefined, owner: rootOwner, context: null, pure: true }`

Затем `c.observers = null`, `c.observerSlots = null`, `c.comparator = equalFn` — теперь это полноценный Memo.

### Шаг 3: updateComputation(c)

- `node.fn` есть → continue.
- `cleanNode(c)` — sources null → noop.
- `time = ExecCount` (например, 1).
- `runComputation(c, undefined, 1)`:
  - `Listener = Owner = c`.
  - `c.fn(undefined)` →
    - `x()` → `readSignal.call(xState)`:
      - Memo branch: xState.sources is undefined (plain signal) → skip.
      - Listener = c → subscribe: `c.sources = [xState]`, `c.sourceSlots = [0]`, `xState.observers = [c]`, `xState.observerSlots = [0]`.
      - Return `xState.value = 1`.
    - `1 * 2 = 2`.
  - `nextValue = 2`.
  - Restore Owner/Listener (back to root and null).
  - Publish:
    - `!c.updatedAt || c.updatedAt <= 1` → `!null || ...` → true → enter.
    - `c.updatedAt != null && "observers" in c` → `null != null === false` → first part false → skip writeSignal branch.
    - Transition.running false → skip.
    - **Else: `c.value = 2`.**
    - `c.updatedAt = 1`.

После: c = { ..., value: 2, updatedAt: 1, sources: [xState], sourceSlots: [0], observers: null, ... }.

### Шаг 4: console.log(doubled())

`doubled` это `readSignal.bind(c)`. Вызов → `readSignal.call(c)`:

- `c.sources` это `[xState]` (truthy), `c.state === 0` (CLEAN) → second part of condition is 0 → skip memo-validation branch.
- `Listener === null` (мы не в reactive scope) → skip subscribe.
- Return `c.value = 2`.

→ "2".

### Шаг 5: setX(5)

Setter → `writeSignal(xState, 5)`:
- `current = xState.value = 1`.
- `equalFn(1, 5) === false` → enter.
- `xState.value = 5`.
- `xState.observers = [c]`, length 1.
- `runUpdates(() => {...}, false)`:
  - Updates = [], Effects = [], ExecCount = 2.
  - Loop: `o = c`. `o.state === 0` → enter:
    - `o.pure === true` → `Updates.push(c)`.
    - `"observers" in c` → c is Memo → `markDownstream(c)`:
      - `c.observers` is null → return (никто не подписан на c пока).
  - `o.state = STALE`.
  - completeUpdates(false):
    - `Updates = [c]`, `runQueue([c])`:
      - `runTop(c)`:
        - `c.state === STALE`, не CLEAN, не PENDING, не suspense.
        - ancestors = [c]. Walk up: c.owner = rootOwner, rootOwner.updatedAt === undefined (falsy) → continue. rootOwner.state??? rootOwner — это plain Owner literal без state поля. Поэтому `node.state` будет undefined → falsy → не пушим в ancestors.
        - Actually wait, `node = node.owner as Computation`. Тип каст, но root — это Owner, не Computation. Поля fn/state/sources/sourceSlots/value/updatedAt/pure отсутствуют.
        - `!node.updatedAt || node.updatedAt < ExecCount` → `!undefined || ...` → true → продолжаем.
        - Внутри `if (runningTransition ? node.tState : node.state)` — node.state undefined → falsy → НЕ push.
        - Next iteration: node = root.owner = null → while exits.
        - ancestors = [c].
        - Reverse loop, i=0, node=c, state=STALE → `updateComputation(c)`:
          - cleanNode(c) — drops sources, drops xState.observers link.
          - runComputation(c, 2, 2):
            - Listener = Owner = c.
            - `c.fn(2)` → `x()` → subscribe (new xState.observers=[c]) → return 5. `5 * 2 = 10`.
            - nextValue = 10.
            - Publish:
              - updatedAt = 1, 1 <= 2 → enter.
              - `updatedAt != null && "observers" in c` → true → `writeSignal(c, 10, true)`:
                - current = 2. equalFn(2, 10) = false → enter.
                - c.value = 10.
                - c.observers null → exit без notify.
              - updatedAt = 2.
    - `Updates = null`. Effects = [], no user effects, skip.
- writeSignal returns.

После: c.value = 10.

### Шаг 6: console.log(doubled())

`readSignal.call(c)`:
- c.sources truthy, c.state = 0 (CLEAN, set by updateComputation indirectly? wait...).

Actually let me re-check. `runComputation` не выставляет state. `updateComputation` тоже. Where does state get reset to CLEAN?

Hmm, looking at the code... `cleanNode` (S:1716-1717) resets state to 0 at the end:
```ts
if (Transition && Transition.running) (node as Computation<any>).tState = 0;
else (node as Computation<any>).state = 0;
```

So `cleanNode(c)` at the start of updateComputation → state = 0. Then runComputation runs → state stays 0. After that node is CLEAN.

OK so c.state === 0 after run. Read returns c.value = 10.

→ "10".

---

## 3.7. Сравнение с Flint

| Аспект | Solid | Flint |
|---|---|---|
| createComputation init state | `STALE` для memo, `0` для memo-in-transition | `STALE` всегда |
| Memo на создании | Eager: `updateComputation` сразу (S:463) | Lazy: state=STALE, first read триггерит (F:1115) |
| `running` cycle flag | Нет | Есть (F:541) — sync детекция self-read |
| Error → owned cleanup | Только если pure (S:1401) | Всегда (F:549-556) |
| Owner attachment branch для UNOWNED | Skip push (S:1463) | Skip push (F:525) |
| Owner == null warning | dev-only console.warn (S:1458-1462) | **Нет** — мы должны добавить |
| External source wrap | Есть (S:1475-1497) | Нет |
| runTop ancestor walk | Да (S:1509-1516) | Да (F:602-610) |
| Queue topo-sort | Нет | Да (F:680) — global sort by depth |
| Suspense fallback bailout | Есть (S:1508) | Нет |

**Наибольшие различия для понимания**:

1. **Eager vs lazy memo**. У Solid memo сразу пересчитывается. У нас — ждёт первого чтения. Это значит у Solid `createMemo(fn)` без последующего чтения — это **fn вызов + 1 subscription'ы + value**. У нас — только узел в графе, никаких подписок.

2. **Error semantics для pure vs non-pure**. У Solid pure-error cleanup'ит owned, non-pure — нет. У нас единообразно. Это значит у Solid user-effect, упавший в одном из re-run'ов, **сохраняет** созданные ранее onCleanup'ы и child computation'ы. У нас они пропадают.

3. **Цикл self-write детектится по-разному**. У Solid через `updatedAt === time` блок в S:1419 (тихо обрывает каскад). У нас через `running` флаг (бросает sync error в setter'е).

4. **runTop без топосорта** в Solid. Это значит порядок re-run внутри одной волны зависит от **push order** в Updates/Effects + ancestor walks. У нас глобальная sort by depth гарантирует parent-before-child даже между разными ветками tree.

---

## Что нужно запомнить из Части 3

1. **createComputation = object literal в фиксированном порядке + push в Owner.owned**. Plus optional transition tOwned branch.

2. **runComputation = swap Owner/Listener → fn() → restore → publish nextValue через writeSignal**. updatedAt блокирует повторный update в одной волне.

3. **updateComputation = cleanNode + runComputation**. Это даёт dynamic dependency tracking (граф подписок строится с нуля каждый run).

4. **runTop = ancestor walk + top-down update**. Гарантия parent-before-child в одной owner-chain. Между chains — порядок зависит от queue push order.

5. **Owner ≠ Listener swap pattern**: `Listener = Owner = node` устанавливает оба, `Listener = listener; Owner = owner` восстанавливает в finally. Это идиома, через которую проходит ВСЯ реактивность.

6. **`pure` определяет**: куда пушится при notification (Updates vs Effects), как обрабатывается error (cleanup owned или нет), считается ли участником transition shadow tree (tOwned vs owned).

7. **Cycle protection в Solid тихая**: `updatedAt === time` skip'ит повторный update. Не throw'ит. Если ты пишешь self-loop в effect — он просто остановится после 1-2 итераций без сообщения.

8. **Memo публикация через writeSignal(c, nextValue, true)** — это и есть момент когда memo "обновляется" с точки зрения downstream graph'а. isComp=true говорит "не делай transition-ветки которые ожидают user-write".
