# Часть 31. S.js Internal Implementation — Clock, DataNode, ComputationNode, Queue, run/dispose

Файл: `references/S/src/S.ts` (832 строки). Часть 2 — internal architecture (S:360-832).

В Часть 30 мы видели **public API**. Теперь смотрим **движок** — как S.js на самом деле работает. Это и есть **то, на чём основан Solid'овский signal.ts**.

---

## 31.1. Архитектура — minimal kernel

S.js'овский engine состоит из **5 классов** + **glue functions**:
- `Clock` — global time + change/update/dispose queues.
- `DataNode` — source signal.
- `ComputationNode` — derived/effect node (extends Owner semantics).
- `Log` — bipartite reference (data ↔ computation subscriptions).
- `Queue` — simple expandable queue.

Plus **5 module globals**: RootClock, RunningClock, Listener, Owner, LastNode.

Total kernel — ~470 строк. Highly distilled.

---

## 31.2. `Clock` class (S:363-369)

```ts
class Clock {
  time = 0;

  changes = new Queue<DataNode>();        // batched changes to data nodes
  updates = new Queue<ComputationNode>(); // computations to update
  disposes = new Queue<ComputationNode>(); // disposals after batch
}
```

**Global state container**. Three queues:
- **`changes`** — DataNode'ы с pending writes. Processed first.
- **`updates`** — ComputationNode'ы marked STALE. Processed second.
- **`disposes`** — ComputationNode'ы для cleanup. Processed third.

**`time`** — monotonic counter, бамп'ится между batches. Akin to Solid'овский `ExecCount`.

**One clock per application** typically (RootClock).

---

## 31.3. `RootClockProxy` (S:371-375)

```ts
var RootClockProxy = {
  time: function () {
    return RootClock.time;
  },
};
```

3 lines. Wrapper exposing RootClock.time через method (not direct property). Returned by `node.clock()` calls.

**Why proxy**? Encapsulation. Внешний код может смотреть на time через `node.clock().time()` без direct access к RootClock. Allows future refactoring (e.g., subclocks see Часть 32 if we did that).

---

## 31.4. `DataNode` class (S:377-423)

```ts
class DataNode {
  pending = NOTPENDING as any;
  log = null as Log | null;

  constructor(public value: any) {}

  current() {
    if (Listener !== null) {
      logDataRead(this);
    }
    return this.value;
  }

  next(value: any) {
    if (RunningClock !== null) {
      if (this.pending !== NOTPENDING) {
        // value has already been set once, check for conflicts
        if (value !== this.pending) {
          throw new Error("conflicting changes: " + value + " !== " + this.pending);
        }
      } else {
        // add to list of changes
        this.pending = value;
        RootClock.changes.add(this);
      }
    } else {
      // not batching, respond to change now
      if (this.log !== null) {
        this.pending = value;
        RootClock.changes.add(this);
        event();
      } else {
        this.value = value;
      }
    }
    return value!;
  }

  clock() {
    return RootClockProxy;
  }
}
```

### Fields

- **`value`** — committed value.
- **`pending`** — staged write within current clock tick. `NOTPENDING` sentinel (S:488) marks "no pending".
- **`log`** — bipartite Log instance OR null. Lazy alloc on first read with Listener.

### `current()` (read)

```ts
current() {
  if (Listener !== null) {
    logDataRead(this);
  }
  return this.value;
}
```

If Listener active → register subscription. Return committed value.

Note: **No memo validation**. Plain DataNode не имеет sources — нет smart pull-validate logic как у memo. Это **проще** Solid'овского `readSignal` (Часть 2) — memo case there это extra branches.

### `next(value)` (write)

**Three sub-cases**:

**1. Inside batch + pending exists** (S:392-401):
```ts
if (this.pending !== NOTPENDING) {
  if (value !== this.pending) {
    throw new Error("conflicting changes: ...");
  }
}
```

**Conflict detection**: if signal already written in this batch с different value → throw.

This is **stricter than Solid**. Solid'овский writeSignal silently picks last value.

**2. Inside batch + first write** (S:402-406):
```ts
} else {
  this.pending = value;
  RootClock.changes.add(this);
}
```

Stage pending value, queue self для apply at batch end.

**3. Outside batch** (S:407-416):
```ts
} else {
  if (this.log !== null) {
    this.pending = value;
    RootClock.changes.add(this);
    event();  // ← immediate flush
  } else {
    this.value = value;
  }
}
```

- **If has observers** (log truthy) → queue + immediate `event()` flush.
- **If no observers** → direct write (`value = value`). No event needed.

Optimization: signal с no subscribers — write is just property assignment. **Zero overhead**.

Solid тоже check'ит `if (state.observers && state.observers.length)` before runUpdates wrap.

### `clock()` (S:420-422)

Returns RootClockProxy. INode interface implementation.

---

## 31.5. `ComputationNode` class (S:425-456)

```ts
class ComputationNode {
  fn = null as ((v: any) => any) | null;
  value = undefined as any;
  age = -1;
  state = CURRENT;
  source1 = null as null | Log;
  source1slot = 0;
  sources = null as null | Log[];
  sourceslots = null as null | number[];
  log = null as Log | null;
  owned = null as ComputationNode[] | null;
  cleanups = null as ((final: boolean) => void)[] | null;

  constructor() {}

  current() {
    if (Listener !== null) {
      if (this.age === RootClock.time) {
        if (this.state === RUNNING)
          throw new Error("circular dependency");
        else updateNode(this);
      }
      logComputationRead(this);
    }
    return this.value;
  }

  clock() {
    return RootClockProxy;
  }
}
```

### Fields (10 total)

**Reactivity**:
- **`fn`** — computation function. Null after dispose.
- **`value`** — last computed value.
- **`age`** — clock.time at last update. -1 if never.
- **`state`** — CURRENT (0), STALE (1), RUNNING (2).

**Subscriptions (sources)**:
- **`source1`** — first source's Log (single inline optimization).
- **`source1slot`** — our slot index в source1.nodes.
- **`sources`** — additional sources (array).
- **`sourceslots`** — our slot indices in those.

**Subscribers (log)**:
- **`log`** — Log instance for THIS computation if anyone reads it as accessor.

**Owner tree**:
- **`owned`** — child computations.
- **`cleanups`** — cleanup functions.

### Notable: **source1 + sources split**

Most computations have **just 1 source** (e.g., `S(() => x() * 2)` — only x).
S.js stores first source inline (`source1`/`source1slot`) — **no array allocation**.
Only second+ go into `sources`/`sourceslots` arrays.

Memory optimization: huge majority of nodes pay 2 properties vs Solid'овских 2 arrays (`sources`/`sourceSlots` always arrays even с single element).

This is **a real micro-optimization** Solid не делает.

### `current()` (S:440-451)

```ts
current() {
  if (Listener !== null) {
    if (this.age === RootClock.time) {
      if (this.state === RUNNING)
        throw new Error("circular dependency");
      else updateNode(this);
    }
    logComputationRead(this);
  }
  return this.value;
}
```

**Read computation value**:

1. **If Listener active**:
   - **If age === current time** AND **state === RUNNING** → **circular dependency throw**.
   - **If age === current time** (but not RUNNING) → `updateNode(this)` — refresh if stale.
   - Always: `logComputationRead` (subscribe).

2. Return value.

**Circular dependency detection** — inline в read. If we're reading a computation that's currently computing itself → error.

Note: `this.age === RootClock.time` doesn't mean "needs update" — it means **already touched this tick**. updateNode internally checks `state === STALE`.

Compare to Solid'овский readSignal (Часть 2) — separate `updateComputation` call. S.js'овский tighter inline.

### `clock()` (S:453-455)

Returns RootClockProxy.

---

## 31.6. `Log` class (S:458-463)

```ts
class Log {
  node1 = null as null | ComputationNode;
  node1slot = 0;
  nodes = null as null | ComputationNode[];
  nodeslots = null as null | number[];
}
```

**Bipartite subscription record**. Same pattern as ComputationNode'овский source1/sources:
- **`node1`/`node1slot`** — first subscriber (single inline opt).
- **`nodes`/`nodeslots`** — additional subscribers.

DataNode has 1 Log (created lazy on first read with Listener).
ComputationNode имеет 1 Log (for users reading IT as accessor).

**Parallel arrays + slots** — same idea as Solid (`observers`/`observerSlots`) (Часть 2). S.js пионер этого pattern'а.

---

## 31.7. `Queue<T>` class (S:465-485)

```ts
class Queue<T> {
  items = [] as T[];
  count = 0;

  reset() {
    this.count = 0;
  }

  add(item: T) {
    this.items[this.count++] = item;
  }

  run(fn: (item: T) => void) {
    var items = this.items;
    for (var i = 0; i < this.count; i++) {
      fn(items[i]!);
      items[i] = null!;
    }
    this.count = 0;
  }
}
```

**Manual array-based queue**. `count` separate from `items.length` для **reuse**:

- `add(item)` — `items[count++] = item`. **Don't shrink array**.
- `reset()` — `count = 0`. **No deallocation**.
- `run(fn)` — process items[0..count], call fn, then `items[i] = null!` (release reference), reset count.

**`items[i] = null!`** — important for GC. Without this, processed items stay referenced in items[] array (capacity often > count).

Why custom Queue vs JS Array? **Memory reuse**. Array stays allocated, count tracks logical length. Adding many → growing once. Reset → no shrink, ready for next batch.

For hot work like update queues — significant.

Solid использует plain arrays (`Updates = []`) — reallocate each wave. S.js'овский pattern is more disciplined.

---

## 31.8. Constants (S:487-499)

```ts
var NOTPENDING = {},
  CURRENT = 0,
  STALE = 1,
  RUNNING = 2,
  UNOWNED = new ComputationNode();

// "Globals" used to keep track of current system state
var RootClock = new Clock(),
  RunningClock = null as Clock | null,
  Listener = null as ComputationNode | null,
  Owner = null as ComputationNode | null,
  LastNode = null as ComputationNode | null;
```

### State constants

- **`NOTPENDING = {}`** — unique sentinel object. Used by DataNode.pending to mark "no pending write". Reference equality check (`pending !== NOTPENDING`).
- **`CURRENT = 0, STALE = 1, RUNNING = 2`** — computation states. Solid имеет same trio (CLEAN/STALE/PENDING) — different name "PENDING" vs "RUNNING" with subtle different meaning.

**Note: S.js'овский STALE means "needs update"** like Solid'овский STALE. **PENDING нет вообще** в S.js — нет lazy validation через pull-up. S.js всегда eager: STALE = will update in batch drain.

This is **simpler model than Solid**. Solid'овский PENDING + lookUpstream (Часть 5) gives O(changed) updates. S.js gets O(all-downstream).

**`RUNNING`** state — flag for circular dependency detection. Set during fn execution.

### `UNOWNED = new ComputationNode()`

Singleton owner для `fn.length === 0` roots. Computations under UNOWNED never disposed (live forever).

### Globals

- **`RootClock`** — singleton clock.
- **`RunningClock`** — currently running clock (или null). Truthy = inside batch.
- **`Listener`** — current tracker. Reads subscribe.
- **`Owner`** — current owner. New computations attach.
- **`LastNode`** — **cached recycled node**! Used by `getCandidateNode`/`recycleOrClaimNode`. Reusable across S() calls.

**`LastNode` recycling** — Solid not имеет equivalent. Each computation in Solid = new object. S.js stash'ит recycled nodes для immediate reuse.

---

## 31.9. `makeComputationNode` (S:502-537)

```ts
var makeComputationNodeResult = {
  node: null as null | ComputationNode,
  value: undefined as any,
};
function makeComputationNode<T>(
  fn: (v: T | undefined) => T,
  value: T | undefined,
  orphan: boolean,
  sample: boolean,
): { node: ComputationNode | null; value: T } {
  var node = getCandidateNode(),
    owner = Owner,
    listener = Listener,
    toplevel = RunningClock === null;

  Owner = node;
  Listener = sample ? null : node;

  if (toplevel) {
    value = execToplevelComputation(fn, value);
  } else {
    value = fn(value);
  }

  Owner = owner;
  Listener = listener;

  var recycled = recycleOrClaimNode(node, fn, value, orphan);

  if (toplevel) finishToplevelComputation(owner, listener);

  makeComputationNodeResult.node = recycled ? null : node;
  makeComputationNodeResult.value = value!;

  return makeComputationNodeResult;
}
```

### Reused result object

```ts
var makeComputationNodeResult = { node, value };
```

**Module-level mutable object**. `makeComputationNode` mutates and returns it. **Zero allocation per call** для return value. JS optimization.

Concern: not re-entrant safe (recursive makeComputationNode call would overwrite). But S.js synchronous model means this is fine.

### Step by step

1. **Get candidate node** (from cache или fresh).
2. Snapshot owner / listener.
3. **`toplevel` flag**: `RunningClock === null` — мы вне batch.
4. **Swap globals**: Owner = node. Listener = node (or null if sample mode).
5. **Execute fn**:
   - **toplevel** → wrap в execToplevelComputation (sets clock, handles flush).
   - **inside batch** → just `fn(value)`.
6. **Restore globals**.
7. **`recycleOrClaimNode`** — decide if node can be folded into parent OR claim it.
8. If toplevel → flush updates через finishToplevelComputation.
9. Populate reusable result object, return.

`sample: boolean` — if true, fn runs без Listener (sampled, no tracking). Used internally for `S.on` `ev`-tracking case.

`orphan: boolean` — if true, don't attach to parent. Used internally for nodes that shouldn't be parent-disposed.

---

## 31.10. `execToplevelComputation` + `finishToplevelComputation` (S:539-568)

```ts
function execToplevelComputation<T>(
  fn: (v: T | undefined) => T,
  value: T | undefined,
) {
  RunningClock = RootClock;
  RootClock.changes.reset();
  RootClock.updates.reset();

  try {
    return fn(value);
  } finally {
    Owner = Listener = RunningClock = null;
  }
}

function finishToplevelComputation(
  owner: ComputationNode | null,
  listener: ComputationNode | null,
) {
  if (RootClock.changes.count > 0 || RootClock.updates.count > 0) {
    RootClock.time++;
    try {
      run(RootClock);
    } finally {
      RunningClock = null;
      Owner = owner;
      Listener = listener;
    }
  }
}
```

**`execToplevelComputation`** — wrap fn в clock-active scope:
- Set RunningClock = RootClock.
- Reset queues.
- Run fn.
- Reset globals в finally.

**`finishToplevelComputation`** — flush if work pending:
- If changes OR updates pending → bump time, call `run(RootClock)`.
- Restore globals в finally.

This is **the heart of S.js batching**. Toplevel computations:
- Run user fn (may collect changes/updates).
- THEN flush через run.

Same architecture as Solid'овский `runUpdates(_, true)` (init=true) + `completeUpdates`. Different naming, same idea.

---

## 31.11. `getCandidateNode` + `recycleOrClaimNode` (S:570-624)

```ts
function getCandidateNode() {
  var node = LastNode;
  if (node === null) node = new ComputationNode();
  else LastNode = null;
  return node;
}

function recycleOrClaimNode<T>(
  node: ComputationNode,
  fn: (v: T | undefined) => T,
  value: T,
  orphan: boolean,
) {
  var _owner = orphan || Owner === null || Owner === UNOWNED ? null : Owner,
    recycle =
      node.source1 === null &&
      ((node.owned === null && node.cleanups === null) ||
        _owner !== null),
    i: number;

  if (recycle) {
    LastNode = node;

    if (_owner !== null) {
      if (node.owned !== null) {
        if (_owner.owned === null) _owner.owned = node.owned;
        else for (i = 0; i < node.owned.length; i++) {
            _owner.owned.push(node.owned[i]);
          }
        node.owned = null;
      }

      if (node.cleanups !== null) {
        if (_owner.cleanups === null) _owner.cleanups = node.cleanups;
        else for (i = 0; i < node.cleanups.length; i++) {
            _owner.cleanups.push(node.cleanups[i]);
          }
        node.cleanups = null;
      }
    }
  } else {
    node.fn = fn;
    node.value = value;
    node.age = RootClock.time;

    if (_owner !== null) {
      if (_owner.owned === null) _owner.owned = [node];
      else _owner.owned.push(node);
    }
  }

  return recycle;
}
```

### `getCandidateNode`

Returns cached LastNode OR creates fresh. Caches null'd. So next call gets fresh again.

**One-deep cache**. Если 2 fresh creations needed in row — second is new alloc.

### `recycleOrClaimNode` — the magic

Decides: **can this newly-executed computation be RECYCLED**?

**Recycle conditions**:
- `node.source1 === null` — **fn read no signals** (no subscriptions).
- AND either **no owned children + no cleanups** OR **owner exists** (so we can transfer).

Logic: if computation has no sources, no children, no cleanups → it's effectively **static**. No need to keep node alive. Return null from makeComputationNode → S() returns simple value-cache function.

**If has children/cleanups** but owner exists → **transfer to owner**. Children become owner's children. Cleanups become owner's cleanups. Node free again.

**Recycle = `LastNode = node`** — stash for next getCandidateNode.

**Claim** (not recycle): set fn/value/age, attach to owner.

### Why this matters

For typical app pattern:
```ts
S.root(() => {
  for (const item of items) {
    const display = S(() => formatStatic(item));  // ← no sources!
  }
});
```

100 items → 100 attempted computations → S.js **recycles 100 nodes**. Memory benefit: ~100 nodes saved.

Solid тоже создаст 100 узлов и держит их. S.js intelligently folds away.

**Limitation**: only works для truly static computations. Anything with sources → can't recycle (we'd lose reactivity).

---

## 31.12. `logRead`, `logDataRead`, `logComputationRead` (S:626-670)

```ts
function logRead(from: Log) {
  var to = Listener!,
    fromslot: number,
    toslot = to.source1 === null
      ? -1
      : to.sources === null
        ? 0
        : to.sources.length;

  if (from.node1 === null) {
    from.node1 = to;
    from.node1slot = toslot;
    fromslot = -1;
  } else if (from.nodes === null) {
    from.nodes = [to];
    from.nodeslots = [toslot];
    fromslot = 0;
  } else {
    fromslot = from.nodes.length;
    from.nodes.push(to);
    from.nodeslots!.push(toslot);
  }

  if (to.source1 === null) {
    to.source1 = from;
    to.source1slot = fromslot;
  } else if (to.sources === null) {
    to.sources = [from];
    to.sourceslots = [fromslot];
  } else {
    to.sources.push(from);
    to.sourceslots!.push(fromslot);
  }
}

function logDataRead(data: DataNode) {
  if (data.log === null) data.log = new Log();
  logRead(data.log);
}

function logComputationRead(node: ComputationNode) {
  if (node.log === null) node.log = new Log();
  logRead(node.log);
}
```

**Bipartite subscription wiring** — same pattern as Solid'овский subscribe (Часть 2).

### `logRead(from)` — main subscription

- `from` = Log instance (data's or computation's).
- `to` = Listener (subscriber).

**Compute toslot** — where `from` will land in `to`'s sources tracking:
- If to has no source1 → -1 (means "this is source1 itself").
- Else if no sources array → 0 (first additional).
- Else → length (append).

**Compute fromslot** — where `to` will land in from's nodes tracking:
- If from has no node1 → -1.
- Else if no nodes array → 0.
- Else → length.

**Wire both sides**:
- `from.node1` / `from.nodes` (subscribers of from).
- `to.source1` / `to.sources` (sources of to).
- Plus `fromslot`/`toslot` для O(1) cleanup.

### Lazy alloc

`logDataRead` и `logComputationRead`: create Log instance only on first read с Listener. Untouched signals → no Log allocated.

Solid'овский equivalent: `state.observers = null` initially, allocated on first subscribe. Same idea.

### Single source/subscriber inline opt

Note `source1`/`node1` direct fields vs `sources`/`nodes` arrays. **Vast majority** of subscriptions are **single** → no array allocation. Solid'овская equivalent: always `sources = [...]` array even с single element.

Memory: ~80 bytes per Log (with single subscriber) vs Solid'овских ~150 bytes (with allocated empty arrays).

---

## 31.13. `event()` (S:672-683)

```ts
function event() {
  // b/c we might be under a top level S.root(), have to preserve current root
  var owner = Owner;
  RootClock.updates.reset();
  RootClock.time++;
  try {
    run(RootClock);
  } finally {
    RunningClock = Listener = null;
    Owner = owner;
  }
}
```

**Triggered by**:
- `freeze()` after fn returns (если changes were made).
- `DataNode.next()` outside batch — immediate flush.

**Sets up flush**:
- Reset updates queue.
- Bump time.
- Call run(RootClock).

**Restores** Owner, clears RunningClock + Listener.

---

## 31.14. `run(clock)` (S:685-714) — главный drain loop

```ts
function run(clock: Clock) {
  var running = RunningClock,
    count = 0;

  RunningClock = clock;

  clock.disposes.reset();

  // for each batch ...
  while (
    clock.changes.count !== 0 ||
    clock.updates.count !== 0 ||
    clock.disposes.count !== 0
  ) {
    if (count > 0)
      // don't tick on first run, or else we expire already scheduled updates
      clock.time++;

    clock.changes.run(applyDataChange);
    clock.updates.run(updateNode);
    clock.disposes.run(dispose);

    // if there are still changes after excessive batches, assume runaway
    if (count++ > 1e5) {
      throw new Error("Runaway clock detected");
    }
  }

  RunningClock = running;
}
```

### Algorithm

Drain loop:
1. Reset disposes queue.
2. While **any** queue non-empty:
   - **After first iteration**: bump time (но первый раз — нет, чтобы не expire'ить уже-scheduled updates).
   - Run **changes**: `applyDataChange` for each.
   - Run **updates**: `updateNode` for each.
   - Run **disposes**: `dispose` for each.
   - **Runaway protection**: count > 1e5 → throw.

Three-phase per batch:
- **Apply pending values** to DataNodes, mark downstream.
- **Update marked computations**.
- **Cleanup disposed**.

Updates may trigger more changes (effect writes signal) → loop iterates again.

### `count > 0` time-bump trick

```ts
if (count > 0)
  clock.time++;
```

**First iteration: NO time bump**. Why?

Computations get marked STALE based on current time. If we bumped time before first iteration → STALE marker would be from "old" time, immediately seen as not-needing-update.

**Subsequent iterations**: bump time → fresh marks for cascading effects.

This is **subtle but important**. Без него каскады wouldn't propagate correctly.

### Compare с Solid

Solid'овский `completeUpdates` (Часть 4):
- Runs **Updates** queue.
- Then **Effects** queue через nested `runUpdates`.
- May recurse.

S.js'овский simpler:
- Just 3 queues, drain in fixed order, loop.
- No nested runUpdates.
- No bipartite split (pure vs user).

**Trade-off**: S.js simpler but doesn't separate "render-effect" vs "user-effect" timing. All updates handled same way.

---

## 31.15. `applyDataChange` (S:716-720)

```ts
function applyDataChange(data: DataNode) {
  data.value = data.pending;
  data.pending = NOTPENDING;
  if (data.log) markComputationsStale(data.log);
}
```

3-step:
1. Commit pending value to actual value.
2. Reset pending sentinel.
3. If has subscribers → mark all stale.

Equivalent of Solid'овский writeSignal'овский observer-marking loop.

---

## 31.16. `markComputationsStale` + `markNodeStale` + `markOwnedNodesForDisposal` (S:722-753)

```ts
function markComputationsStale(log: Log) {
  var node1 = log.node1,
    nodes = log.nodes;

  if (node1 !== null) markNodeStale(node1);
  if (nodes !== null) {
    for (var i = 0, len = nodes.length; i < len; i++) {
      markNodeStale(nodes[i]);
    }
  }
}

function markNodeStale(node: ComputationNode) {
  var time = RootClock.time;
  if (node.age < time) {
    node.age = time;
    node.state = STALE;
    RootClock.updates.add(node);
    if (node.owned !== null) markOwnedNodesForDisposal(node.owned);
    if (node.log !== null) markComputationsStale(node.log);
  }
}

function markOwnedNodesForDisposal(owned: ComputationNode[]) {
  for (var i = 0; i < owned.length; i++) {
    var child = owned[i];
    child.age = RootClock.time;
    child.state = CURRENT;
    if (child.owned !== null) markOwnedNodesForDisposal(child.owned);
  }
}
```

### `markComputationsStale(log)` — walk log

Walks node1 + nodes, calls markNodeStale на каждом.

### `markNodeStale(node)`

**Key check**: `if (node.age < time)` — if already marked this tick → skip.

If new marking:
- Set age = time, state = STALE.
- Add to updates queue.
- **Mark owned children for disposal** (computation re-running → its children dispose).
- **Recursively mark downstream** (cascading).

This is the **push-mark phase** like Solid'овский markDownstream (Часть 5). Different but related.

### `markOwnedNodesForDisposal(owned)`

For each owned child:
- Set age = time (mark "seen").
- Set state = CURRENT (not stale — different semantic!).
- Recurse into grand-children.

This is **pre-dispose marking**. Children of stale computation will be disposed when parent runs. Setting their state = CURRENT prevents them from running unnecessarily.

Solid'овский equivalent: `cleanNode` (Часть 6) called during updateComputation. Eager dispose of children before re-run.

### Key difference from Solid

**S.js doesn't have PENDING state**. Just CURRENT и STALE. So no lazy validation through pull-upstream. **Always eager re-run**.

This means **diamond pattern** в S.js:
```
A → B → D
A → C → D
```
When A changes: B + C + D all marked STALE → all re-run. **No matter** if B/C produced same value as before.

Solid с PENDING saves: B re-runs, if value unchanged → D's PENDING resolves to CLEAN → D doesn't re-run.

S.js's model **simpler** but **less efficient** on equality-stable derivations.

---

## 31.17. `updateNode` (S:755-770)

```ts
function updateNode(node: ComputationNode) {
  if (node.state === STALE) {
    var owner = Owner,
      listener = Listener;

    Owner = Listener = node;

    node.state = RUNNING;
    cleanup(node, false);
    node.value = node.fn!(node.value);
    node.state = CURRENT;

    Owner = owner;
    Listener = listener;
  }
}
```

Same pattern as Solid'овский runComputation (Часть 3):

1. **`state === STALE` check**: skip if not stale (already updated this tick).
2. Swap Owner = Listener = node.
3. **Set state = RUNNING** (for circular detection).
4. **`cleanup(node, false)`** — detach old sources/owned/cleanups. Note `false` = not final.
5. **Run fn** — `node.value = fn(prevValue)`.
6. Set state = CURRENT.
7. Restore globals.

**No try/finally** for Owner/Listener restore! If fn throws → globals stay corrupted.

This is **a bug-prone aspect**. Solid wraps в try/finally (Часть 3, S:1415-1418). S.js doesn't — assumes fn won't throw mid-execution.

**No error handling at all** в S.js. Throws propagate uncaught.

---

## 31.18. `cleanup` (S:772-804)

```ts
function cleanup(node: ComputationNode, final: boolean) {
  var source1 = node.source1,
    sources = node.sources,
    sourceslots = node.sourceslots,
    cleanups = node.cleanups,
    owned = node.owned,
    i: number,
    len: number;

  if (cleanups !== null) {
    for (i = 0; i < cleanups.length; i++) {
      cleanups[i](final);
    }
    node.cleanups = null;
  }

  if (owned !== null) {
    for (i = 0; i < owned.length; i++) {
      dispose(owned[i]);
    }
    node.owned = null;
  }

  if (source1 !== null) {
    cleanupSource(source1, node.source1slot);
    node.source1 = null;
  }
  if (sources !== null) {
    for (i = 0, len = sources.length; i < len; i++) {
      cleanupSource(sources.pop()!, sourceslots!.pop()!);
    }
  }
}
```

**Detach computation from graph** + dispose children + run cleanups.

### Phases

1. **Run cleanups** (in order — NOT reversed как Solid). `final` flag passed.
2. **Dispose owned children** — recursive cleanup cascade.
3. **Detach from source1**: cleanupSource removes us from source1's subscribers.
4. **Detach from sources[]**: pop loop, cleanupSource each.

**Note**: pop loop — `sources.pop()` mutates array. After loop sources is empty. **Doesn't null sources/sourceslots arrays** — could be reused.

### `final` flag passed to cleanups

`cleanups[i](final)` — cleanup callback receives `final: boolean`. Allows different behavior на permanent vs intermediate dispose.

Solid'овский onCleanup не имеет этой возможности (Часть 6). S.js advantage.

### Compare к Solid'овский cleanNode

Solid cleans в **reverse order** (LIFO). S.js does **forward order** (cleanups). Different stack semantics — reverse for "last init, first cleanup" pattern.

Hmm — actually for **cleanups**, both should be reverse (stack semantics — destructor reverse of constructor). S.js doing forward is potentially incorrect for some use cases (cleanup depends on earlier cleanup having run).

**Solid безопаснее here**.

---

## 31.19. `cleanupSource` (S:806-826)

```ts
function cleanupSource(source: Log, slot: number) {
  var nodes = source.nodes!,
    nodeslots = source.nodeslots!,
    last: ComputationNode,
    lastslot: number;
  if (slot === -1) {
    source.node1 = null;
  } else {
    last = nodes.pop()!;
    lastslot = nodeslots.pop()!;
    if (slot !== nodes.length) {
      nodes[slot] = last;
      nodeslots[slot] = lastslot;
      if (lastslot === -1) {
        last.source1slot = slot;
      } else {
        last.sourceslots![lastslot] = slot;
      }
    }
  }
}
```

**Remove subscriber from source's tracking**.

`slot === -1` — we are `source.node1`. Just null it.

`slot >= 0` — we're in `source.nodes[slot]`:
- Pop last из nodes/nodeslots.
- If we weren't last → place popped into our slot.
- **Patch back-pointer**: popped node's source slot tracking gets updated.
  - `lastslot === -1` → it's source1 of someone → update their source1slot.
  - Else → update their sourceslots[lastslot].

**Swap-with-last**. Same pattern Solid uses (Часть 6).

---

## 31.20. `dispose` (S:828-832)

```ts
function dispose(node: ComputationNode) {
  node.fn = null;
  node.log = null;
  cleanup(node, true);
}
```

3 lines:
- Null fn (no more updates).
- Null log (drop any subscribers — wait, this loses references! actually it just frees the Log object, subscribers were already detached during cleanup).
- Call cleanup с `final = true`.

**Solid'овский cleanNode не nullifies fn** by default (Часть 6) — node can be re-used after cleanNode. We added это в Flint as hard-kill.

S.js нullifies fn — **terminal dispose**. Can't reuse.

---

## 31.21. Полный сценарий: setX(5) с derived

```ts
S.root(() => {
  const x = S.data(1);
  const doubled = S(() => x() * 2);
  
  console.log(doubled());  // 2
  x(5);
  console.log(doubled());  // 10
});
```

Pasal по шагам:

**Setup**:
- S.root creates Owner = root.
- S.data creates DataNode (x.value=1, log=null).
- S(...) creates ComputationNode (doubled):
  - getCandidateNode → fresh (LastNode = null).
  - makeComputationNode:
    - toplevel = true (RunningClock = null), RunningClock = RootClock.
    - Owner = node, Listener = node.
    - Run fn: `x() * 2`:
      - x() → DataNode.current → logDataRead(x) → x.log = new Log() → logRead(x.log) → wires up x.log.node1 = doubled, doubled.source1 = x.log.
      - return x.value=1.
    - 1 * 2 = 2.
    - Restore Owner / Listener.
    - recycleOrClaimNode: doubled.source1 !== null → can't recycle. Set fn/value/age. Attach to root.
    - finishToplevelComputation: no changes/updates → noop.
  - Returns wrapped accessor `() => node.current()`.

**Read doubled()**:
- node.current():
  - Listener = null (мы не в reactive scope) → skip log/refresh.
- Return value = 2.

**x(5)**:
- DataNode.next(5):
  - RunningClock = null (вне batch).
  - x.log !== null → x.pending = 5, RootClock.changes.add(x), event().
  - event():
    - Snapshot owner.
    - RootClock.updates.reset(), time++ (was 0, now 1).
    - run(RootClock):
      - First iteration (count=0): NO time bump.
      - changes.run(applyDataChange):
        - applyDataChange(x): x.value = 5, x.pending = NOTPENDING, markComputationsStale(x.log):
          - markNodeStale(doubled): age was 0, time is 1, 0 < 1 → set age=1, state=STALE, add to updates. doubled.owned null. doubled.log null.
      - updates.run(updateNode):
        - updateNode(doubled):
          - state === STALE → proceed.
          - Swap Owner/Listener = doubled.
          - state = RUNNING.
          - cleanup(doubled, false): detach from x.log. cleanupSource: doubled was x.log.node1 → x.log.node1 = null.
          - Run fn: `x() * 2`:
            - x() → logDataRead → wire up again. x.log.node1 = doubled, doubled.source1 = x.log.
            - x.value = 5, return 5.
          - doubled.value = 10. state = CURRENT.
          - Restore Owner/Listener.
      - disposes.run: empty.
      - count = 1.
      - Loop: changes/updates/disposes all empty → exit while.

**Read doubled()** again:
- node.current(): return 10.

Output: `2`, `10`. ✓

---

## 31.22. Сравнение S.js vs Solid internals

| Aspect | S.js | Solid |
|---|---|---|
| State machine | CURRENT/STALE/RUNNING | CLEAN/STALE/PENDING |
| Lazy validation | нет | yes (через PENDING + lookUpstream) |
| Diamond opt | нет | yes (skip if upstream stable) |
| source1 inline | yes (memory opt) | нет (always arrays) |
| Recycling | yes (LastNode + recycleOrClaim) | нет |
| `final` flag в cleanup | yes | нет |
| Conflict detection (S.value) | yes throws | нет |
| Circular detection | yes (RUNNING state в current()) | sort of (через own running flag в Flint) |
| Error handling | нет try/finally | yes |
| Catch/error boundary | нет | yes (catchError) |
| Suspense | нет | yes |
| Transitions | нет | yes |
| Owner tree | yes | yes |
| Update queue separation | single (updates) | bipartite (Updates/Effects) |
| Time tracking | RootClock.time | ExecCount |
| Runaway protection | yes (count > 1e5) | yes (Updates.length > 10e5) |

**Solid's main additions over S.js**:
- PENDING + lookUpstream (diamond opt).
- Catch/error boundary.
- Bipartite queue (effects vs updates).
- Suspense/Transition.
- try/finally restore.

**S.js'овские edges over Solid**:
- source1 inline (memory).
- Recycling (memory).
- `final` flag в cleanup (semantic).
- Conflict detection (correctness).

---

## 31.23. Архитектурные insights для Flint

После полного analysis S.js + Solid + dom-expressions + babel-plugin, можно увидеть **lineage**:

```
S.js (2017) — minimal kernel, prove the model
  ↓
Solid (2018+) — add lazy validation, error boundaries, transitions
  ↓
dom-expressions — DOM runtime layer
  ↓
babel-plugin-jsx-dom-expressions — compiler
  ↓
Our Flint — built on Solid'овский architecture
```

**Things S.js had that Solid lost**:
- `source1` memory opt — Solid always allocates arrays.
- Computation recycling — Solid always creates nodes.
- `final` flag — Solid simplified cleanup signature.
- Strict conflict detection — Solid went silent-last-wins.

**Things Solid added that S.js lacked**:
- PENDING state (huge perf win on diamond patterns).
- Error boundaries.
- Transitions.
- Bipartite queue.
- DevHooks.

**For Flint**, useful borrowings from S.js:
1. **`final` flag в onCleanup** — простой semantic improvement (~5 LOC). Useful для resources с different teardown patterns.
2. **`source1` inline opt** — memory saving (~30 LOC refactor в ComputationNode). Big-list scenarios.
3. **Computation recycling** — memory saving for static-computation-heavy apps (~80 LOC). Optional opt.
4. **Strict conflict detection** — opt-in via `signal(v, { strict: true })`. Catches non-deterministic write bugs.

These are **incremental wins** worth considering.

---

## Что нужно запомнить из Части 31

1. **S.js kernel — 5 классов + 5 globals + ~470 LOC functions**. Highly distilled.

2. **`Clock` — global state container** с 3 queues (changes/updates/disposes).

3. **`DataNode` — source signal**. `pending` field stages writes. `NOTPENDING` sentinel marks empty. Conflict detection если writes в same tick conflict.

4. **`ComputationNode` — derived/effect**. 10 fields. `source1` inline + `sources` array — memory opt vs Solid'овских always-arrays.

5. **`Log` — bipartite subscription record**. `node1` inline + `nodes` array. Same memory opt.

6. **`Queue<T>` — custom array-based** с `count` separate from `items.length`. Item nullification после processing для GC.

7. **Constants**: NOTPENDING (object sentinel), CURRENT=0, STALE=1, RUNNING=2 (state), UNOWNED (singleton).

8. **Globals**: RootClock, RunningClock, Listener, Owner, **LastNode** (recycled node cache — unique to S.js).

9. **`makeComputationNode` reuses result object** — module-level mutable. Zero alloc per call return.

10. **Recycling logic**: if computation had no sources → fold into parent (owned/cleanups transferred). LastNode = node. Static computations don't pay alloc cost.

11. **`source1` inline optimization** — first source stored directly, rest в array. Most computations have 1 source → no array.

12. **`run(clock)` main loop**: 3-phase per iteration (changes/updates/disposes). `count > 0` time-bump trick (first iter no bump).

13. **NO lazy validation** — S.js doesn't have PENDING state. All STALE computations re-run. Diamond inefficiency vs Solid.

14. **NO error handling** в S.js — fn throws propagate uncaught. No try/finally restore.

15. **`updateNode` simplest** — STALE check, swap globals, cleanup, fn, state=CURRENT, restore.

16. **`cleanup(node, final)` forward order** (vs Solid's reverse). Potentially incorrect for some patterns.

17. **`cleanupSource` swap-with-last** — same algorithm as Solid. S.js пионер pattern'а.

18. **`dispose` nullifies fn** — terminal. Cannot reuse. Solid не nullifies (we added в Flint as hard-kill).

19. **Architecture lineage**: S.js → Solid → dom-expressions → babel-plugin → Flint.

20. **Borrowings для Flint candidates**: `final` flag (cleanup), source1 inline (memory), recycling (memory), conflict detection (strict mode).
