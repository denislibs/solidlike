# Часть 32. S.js withsubclocks — Иерархическое время через подчасы (Subclocks)

Файл: `references/S/src/withsubclocks.ts` (825 строк).

Это **альтернативная версия S.js**, в которой добавлена концепция **подчасов (subclocks)** — иерархическое время с независимыми batch'ами. Концепции **нет в Solid**, **нет в Flint**. Это уникальная фишка S.js, которая показывает направление, в которое Adam Haile экспериментировал, но Solid не пошёл.

---

## 32.1. Mental model — что такое subclocks

В обычном S.js (и Solid'е) **один Clock** на всё приложение. Все signal writes идут в общий queue, все updates batch'атся вместе.

В withsubclocks **множественные Clock'и** организованы **в дерево**. Каждый node (DataNode / ComputationNode) принадлежит конкретному clock'у. Reads/writes между clock'ами требуют **синхронизации**.

```ts
// Regular S.js
S.root(() => {
  const x = S.data(1);
  S(() => console.log(x()));
  x(5);  // → одна волна обновлений, все эффекты по миру
});

// withsubclocks variant
S.root(() => {
  const x = S.data(1);      // ← belongs to RootClock
  S(() => console.log(x()));
  
  S.subclock(() => {
    const y = S.data(10);   // ← belongs to subclock
    S(() => console.log(y()));
    y(20);                   // ← only affects subclock's nodes
  });
  
  x(5);  // ← only affects RootClock's nodes
});
```

**Use cases**:
- **Isolated subsystems**: physics engine running at 60fps independently of UI updates.
- **Multiple stores с different cadences**: state store updates batched separately from form input store.
- **Background tasks**: data fetching на own clock, not blocking UI clock.
- **Per-test isolation**: testing framework gives each test own clock.

**Чего нет в Solid**: всё на одном clock'е. Нельзя изолировать subsystems по batching boundary. Если хочешь — делаешь сам через manual sequencing.

---

## 32.2. Diff с S.ts — что изменилось

```bash
diff -u S.ts withsubclocks.ts
# 1079 lines of diff
```

**Removed**:
- `S.effect` (fold into S()).
- `S.compile`, `S.$` (convenience helpers).
- `SignalOrType`, `SignalOrTypeArray` types.
- Experimental low-level API (`makeDataNode`, `makeComputationNode`, `disposeNode`, `isFrozen`, `isListening`).
- `SYM` symbol.
- `unsafeAsyncRoot`.
- `LastNode` recycling pattern.
- `getCandidateNode` / `recycleOrClaimNode` (computation recycling).

**Added**:
- `S.subclock(fn)` and `S.subclock()` (returning a runner).
- `Clock.parent`, `depth`, `age`, `state`, `subtime`, `preclocks`, `subclocks` queue.
- `NodePreClockLog`, `ClockPreClockLog` classes.
- `logNodePreClock`, `logClockPreClock` functions.
- `markClockStale`, `updateClock`.
- `RunningNode` global (separate from `Listener` in S.ts).
- Each DataNode/ComputationNode has `clock: Clock` field.

**Trade-off**: withsubclocks **drops optimizations** (recycling) to add **flexibility** (subclocks). Adam'а experimental branch, не основной.

---

## 32.3. `Clock` class (S:368-399)

```ts
class Clock {
  static count = 0;

  id = Clock.count++;
  depth: number;
  age: number;
  state = CURRENT;
  subtime = 0;

  preclocks = null as ClockPreClockLog | null;
  changes = new Queue<DataNode>();
  subclocks = new Queue<Clock>();
  updates = new Queue<ComputationNode>();
  disposes = new Queue<ComputationNode>();

  constructor(public parent: Clock | null) {
    if (parent !== null) {
      this.age = parent.time();
      this.depth = parent.depth + 1;
    } else {
      this.age = 0;
      this.depth = 0;
    }
  }

  time() {
    var time = this.subtime,
      p = this as Clock;
    while ((p = p.parent!) !== null) time += p.subtime;
    return time;
  }
}
```

### Fields

- **`id`** — auto-incrementing unique ID (`Clock.count++`). Used для preclocks logging keys.
- **`parent`** — parent Clock in hierarchy. null for RootClock.
- **`depth`** — distance from RootClock. RootClock.depth=0.
- **`age`** — last sync time с parent's time. Used by markClockStale.
- **`state`** — CURRENT/STALE/RUNNING (same as ComputationNode).
- **`subtime`** — local time counter. Incremented on each batch.

### Queues (4!)

- **`changes`** — pending DataNode writes (same as S.js).
- **`subclocks`** — pending **child clocks** that need updating (NEW).
- **`updates`** — pending ComputationNode updates.
- **`disposes`** — pending disposes.

Plus **`preclocks: ClockPreClockLog`** — cross-clock subscription tracking.

### `time()` — composite time

```ts
time() {
  var time = this.subtime,
    p = this as Clock;
  while ((p = p.parent!) !== null) time += p.subtime;
  return time;
}
```

**Сложение `subtime` всех ancestors**. Каждый Clock имеет local `subtime`. `time()` returns aggregate.

Если RootClock.subtime=5, child.subtime=2 → child.time()=7.

**Why aggregate**? Для **age comparisons across clocks**. `node.age < node.clock.time()` отвечает "node нуждается в update?" — но only relative to a global perspective. Subclock children compare ages against subclock's time, которое включает parent's time.

This is **the elegance of subclocks** — time monotonically increases across all clocks, but **each clock can advance independently** through its subtime increments.

---

## 32.4. Modified `DataNode` (S:401-409)

```ts
class DataNode {
  pending = NOTPENDING as any;
  log = null as Log | null;

  constructor(
    public clock: Clock,
    public value: any,
  ) {}
}
```

**Same as S.js** plus added `clock: Clock` field.

Each DataNode belongs to a specific clock — typically `RunningClock` at creation time. Writes affect that clock's queues.

**Methods removed**: `current()`, `next()`, `clock()` — replaced by inline logic в `S.data` factory. More flexibility but less encapsulation.

---

## 32.5. Modified `ComputationNode` (S:411-430)

```ts
class ComputationNode {
  age: number;
  state = CURRENT;
  source1 = null as null | Log;
  source1slot = 0;
  sources = null as null | Log[];
  sourceslots = null as null | number[];
  log = null as Log | null;
  preclocks = null as NodePreClockLog | null;
  owned = null as ComputationNode[] | null;
  cleanups = null as ((final: boolean) => void)[] | null;

  constructor(
    public clock: Clock,
    public fn: ((v: any) => any) | null,
    public value: any,
  ) {
    this.age = this.clock.time();
  }
}
```

**Added fields vs S.js**:
- **`clock: Clock`** — owning clock.
- **`preclocks: NodePreClockLog | null`** — pre-clocks this node depends on.

`age` initialized to `clock.time()` at construction. NOT -1 anymore — node "born с возраста его clock'а".

---

## 32.6. New classes: `NodePreClockLog` and `ClockPreClockLog` (S:439-453)

```ts
class NodePreClockLog {
  count = 0;
  clocks = [] as Clock[]; // [clock], where clock.parent === node.clock
  ages = [] as number[]; // clock.id -> node.age
  ucount = 0; // number of ancestor clocks with preclocks from this node
  uclocks = [] as Clock[];
  uclockids = [] as number[];
}

class ClockPreClockLog {
  count = 0;
  clockcounts = [] as number[]; // clock.id -> ref count
  clocks = [] as (Clock | null)[]; // clock.id -> clock
  ids = [] as number[]; // [clock.id]
}
```

**Two-tier tracking** для cross-clock dependencies.

### `NodePreClockLog` (per-node)

A computation node может **read signals from other clocks**. Need to track which other clocks it depends on.

Two arrays:
- **Direct child clocks** (`clocks`/`count`) — these are clocks WHERE we read a signal directly subscribed.
- **Ancestor clocks** (`uclocks`/`uclockids`/`ucount`) — these are clocks higher up that hold reference counts.

Why two? Because cross-clock subscription needs **bi-directional tracking** для clean disposal.

### `ClockPreClockLog` (per-clock)

A clock might **be a preclock for multiple nodes**. Tracks:
- **`clockcounts`** — for each preclock ID, how many nodes reference it.
- **`clocks`** — лookup table (id → Clock).
- **`ids`** — list of active preclock IDs.

`clockcounts[id]++` when a node adds dependency, `--` when node disposes. When count = 0 → free reference.

**This is reference-counted cross-clock subscription**. Complex but necessary для correct disposal.

---

## 32.7. The main `S()` factory с cross-clock reads (S:39-119)

This is **the biggest change** vs S.ts. The wrapper function returned by `S(...)` now contains **cross-clock synchronization logic**.

```ts
return function computation() {
  if (RunningNode !== null) {
    var rclock = RunningClock!,
      sclock = node.clock;

    while (rclock.depth > sclock.depth + 1) rclock = rclock.parent!;

    if (rclock === sclock || rclock.parent === sclock) {
      // SAME CLOCK or PARENT CLOCK
      if (node.preclocks !== null) {
        for (var i = 0; i < node.preclocks.count; i++) {
          var preclock = node.preclocks.clocks[i];
          updateClock(preclock);
        }
      }

      if (node.age === node.clock.time()) {
        if (node.state === RUNNING)
          throw new Error("circular dependency");
        else updateNode(node);
      }

      if (node.preclocks !== null) {
        for (var i = 0; i < node.preclocks.count; i++) {
          var preclock = node.preclocks.clocks[i];
          if (rclock === sclock)
            logNodePreClock(preclock, RunningNode);
          else logClockPreClock(preclock, rclock, RunningNode);
        }
      }
    } else {
      // DIFFERENT CLOCK BRANCHES
      if (rclock.depth > sclock.depth) rclock = rclock.parent!;
      while (sclock.depth > rclock.depth + 1) sclock = sclock.parent!;

      if (sclock.parent === rclock) {
        logNodePreClock(sclock, RunningNode);
      } else {
        if (sclock.depth > rclock.depth) sclock = sclock.parent!;
        while (rclock.parent !== sclock.parent)
          ((rclock = rclock.parent!), (sclock = sclock.parent!));
        logClockPreClock(sclock, rclock, RunningNode);
      }

      updateClock(sclock);
    }

    logComputationRead(node, RunningNode);
  }

  return node.value;
};
```

### Branch logic

**`rclock`** = running (current reader's) clock.
**`sclock`** = source (читаемого узла's) clock.

**Walk-up step**: `while (rclock.depth > sclock.depth + 1) rclock = rclock.parent!`. Climbing rclock up until it's at most 1 level deeper than sclock.

**Case A: SAME CLOCK or PARENT CLOCK** (S:75-96)

If `rclock === sclock` (same clock) OR `rclock.parent === sclock` (reading from parent):

- **If node has preclocks** → update them all first (cascading).
- **If node is stale** (`age === current clock time`):
  - Если state RUNNING → throw circular dependency.
  - Else updateNode.
- **Log preclocks**: if same clock → simple log. Different (parent) → cross-clock log.

**Case B: DIFFERENT BRANCHES** (S:97-112)

Reading across **sibling branches** of clock tree. Complex walking:

- Adjust rclock and sclock until they share a parent or are in direct line.
- Log appropriate preclock link.
- **`updateClock(sclock)`** — force source's clock to update before reading.

This is **the core mechanism**: reading from another clock **forces that clock to flush updates first**. Guarantees stale values aren't returned.

`logComputationRead(node, RunningNode)` — standard subscription log (same as S.js).

---

## 32.8. Modified `S.data` для cross-clock writes (S:199-264)

```ts
return function data(value?: T): T {
  var rclock = RunningClock!,
    sclock = node.clock;

  if (RunningClock !== null) {
    while (rclock.depth > sclock.depth) rclock = rclock.parent!;
    while (sclock.depth > rclock.depth && sclock.parent !== rclock)
      sclock = sclock.parent!;
    if (sclock.parent !== rclock)
      while (rclock.parent !== sclock.parent)
        ((rclock = rclock.parent!), (sclock = sclock.parent!));

    if (rclock !== sclock) {
      updateClock(sclock);
    }
  }

  var cclock = rclock === sclock ? sclock! : sclock.parent!;

  if (arguments.length > 0) {
    if (RunningClock !== null) {
      if (node.pending !== NOTPENDING) {
        if (value !== node.pending) {
          throw new Error("conflicting changes: ...");
        }
      } else {
        markClockStale(cclock);
        node.pending = value;
        cclock.changes.add(node);
      }
    } else {
      // not batching, same as S.js
      if (node.log !== null) {
        node.pending = value;
        RootClock.changes.add(node);
        event();
      } else {
        node.value = value;
      }
    }
    return value!;
  } else {
    // READ
    if (RunningNode !== null) {
      logDataRead(node, RunningNode);
      if (sclock.parent === rclock)
        logNodePreClock(sclock, RunningNode);
      else if (sclock !== rclock)
        logClockPreClock(sclock, rclock, RunningNode);
    }
    return node.value;
  }
};
```

### Clock alignment dance

Same pattern as read logic в `S()` — walk rclock/sclock up to common context.

### Write (with arg)

**Inside batch**:
- Check conflict (same as S.js).
- **`markClockStale(cclock)`** — mark the appropriate clock stale (where the write should be processed).
- Push to cclock's changes queue.

**`cclock` choice**: если `rclock === sclock` → write to sclock. Else (reading from sibling) → write to sclock.parent. **Direct parent of source** processes the change.

### Read (no args)

- Standard `logDataRead`.
- Plus cross-clock preclock log if clocks differ.

---

## 32.9. `S.subclock(fn)` API (S:342-363)

```ts
S.subclock = function subclock<T>(fn?: () => T) {
  var clock = new Clock(RunningClock || RootClock);

  return fn === undefined ? subclock : subclock(fn);

  function subclock<T>(fn: () => T) {
    var result: T = null!,
      running = RunningClock;
    RunningClock = clock;
    clock.state = STALE;
    try {
      result = fn();
      clock.subtime++;
      run(clock);
    } finally {
      RunningClock = running;
    }
    if (RunningClock === null) event();
    return result;
  }
};
```

### Two forms

```ts
// 1. Inline: run fn в new subclock
S.subclock(() => {
  // ... reactive code on own clock
});

// 2. Reusable runner: get runner, call multiple times
const runInSub = S.subclock();
runInSub(() => { /* code 1 */ });
runInSub(() => { /* code 2 */ });
```

Form (1): create clock, call once.
Form (2): create clock, return runner for later use.

### Implementation

1. Create new Clock с parent = `RunningClock || RootClock`.
2. Inner `subclock(fn)` function:
   - Swap RunningClock = clock.
   - Set clock.state = STALE.
   - Run fn.
   - Bump clock.subtime.
   - `run(clock)` — flush this clock's queues.
   - Restore RunningClock.
   - **If we were at top level** → `event()` to flush any RootClock changes that happened.

This gives **isolated batch boundary** для fn — its writes/computations process within clock, not bubbling до RootClock.

---

## 32.10. `event()` updated (S:576-588)

```ts
function event() {
  var owner = Owner;
  RootClock.subclocks.reset();
  RootClock.updates.reset();
  RootClock.subtime++;
  try {
    run(RootClock);
  } finally {
    RunningClock = RunningNode = null;
    Owner = owner;
  }
}
```

Same as S.js plus:
- Reset `subclocks` queue too.
- Bump **subtime** (instead of `time` directly).

---

## 32.11. `run(clock)` updated (S:612-643)

```ts
function run(clock: Clock) {
  var running = RunningClock,
    count = 0;

  RunningClock = clock;

  clock.disposes.reset();

  // for each batch ...
  while (
    clock.changes.count !== 0 ||
    clock.subclocks.count !== 0 ||
    clock.updates.count !== 0 ||
    clock.disposes.count !== 0
  ) {
    if (count > 0)
      clock.subtime++;

    clock.changes.run(applyDataChange);
    clock.subclocks.run(updateClock);
    clock.updates.run(updateNode);
    clock.disposes.run(dispose);

    if (count++ > 1e5) {
      throw new Error("Runaway clock detected");
    }
  }

  RunningClock = running;
}
```

**Added: `subclocks` queue processed each iteration**. Order:
1. Apply data changes.
2. **Run subclocks** (recursively process пёd subclocks).
3. Update computations.
4. Run disposes.

Bumps `subtime` (not `time`). Same `count > 0` trick (no bump on first iteration).

**`runaway 1e5`** check same as S.js.

---

## 32.12. `markClockStale` (S:685-701)

```ts
function markClockStale(clock: Clock) {
  var time = 0;
  if (
    (clock.parent !== null && clock.age < (time = clock.parent!.time())) ||
    clock.state === CURRENT
  ) {
    if (clock.parent !== null) {
      clock.age = time;
      markClockStale(clock.parent);
      clock.parent.subclocks.add(clock);
    }
    clock.changes.reset();
    clock.subclocks.reset();
    clock.updates.reset();
    clock.state = STALE;
  }
}
```

**Cascading clock invalidation**.

When a write happens, mark the clock STALE. Propagate up to parent (recursive). Each ancestor's subclocks queue receives this clock.

`clock.age = time` updates to parent's current time (marks "I'm now in sync с parent up to this point").

`changes/subclocks/updates.reset()` — drop any pending work for this clock. They'll be regenerated during run.

This ensures **bottom-up dirtying** — when a leaf clock is dirty, all ancestors know they have dirty subclocks.

---

## 32.13. `updateClock(clock)` (S:703-723)

```ts
function updateClock(clock: Clock) {
  var time = clock.parent!.time();
  if (clock.age < time || clock.state === STALE) {
    if (clock.age < time) clock.state = CURRENT;
    if (clock.preclocks !== null) {
      for (var i = 0; i < clock.preclocks.ids.length; i++) {
        var preclock = clock.preclocks.clocks[clock.preclocks.ids[i]];
        if (preclock) updateClock(preclock);
      }
    }
    clock.age = time;
  }

  if (clock.state === RUNNING) {
    throw new Error("clock circular reference");
  } else if (clock.state === STALE) {
    clock.state = RUNNING;
    run(clock);
    clock.state = CURRENT;
  }
}
```

**Force a clock to flush and reach CURRENT state**.

1. **Sync с parent time**: if `age < parent.time()` → there's been parent work since last sync.
   - If state was CURRENT (we're up-to-date) but parent moved → still need to refresh preclock'и and sync age.
2. **Update preclocks**: recursively updateClock на all preclocks. This is **the cross-clock dependency cascade**.
3. **Run if STALE**: state = RUNNING → call run(clock) → state = CURRENT.
4. **Circular reference detection**: if already RUNNING → throw.

Called from:
- `S()` factory's read function (when reading from different clock).
- `S.data`'s read function (same).
- `run(clock)`'s subclocks.run(updateClock).

---

## 32.14. `updateNode` (S:725-743)

```ts
function updateNode(node: ComputationNode) {
  if (node.state === STALE) {
    var owner = Owner,
      running = RunningNode,
      clock = RunningClock;

    Owner = RunningNode = node;
    RunningClock = node.clock;

    node.state = RUNNING;
    cleanup(node, false);
    node.value = node.fn!(node.value);
    node.state = CURRENT;

    Owner = owner;
    RunningNode = running;
    RunningClock = clock;
  }
}
```

Same as S.js plus:
- Save/restore **`RunningClock`** in addition to Owner и RunningNode.
- Set RunningClock = node.clock when entering update.

This means **node's fn runs в context of its own clock**. Any reads/writes inside the fn use node's clock as the running context.

Critical for correct cross-clock behavior.

---

## 32.15. `cleanup` with preclocks (S:745-794)

```ts
function cleanup(node: ComputationNode, final: boolean) {
  var source1 = node.source1,
    sources = node.sources,
    sourceslots = node.sourceslots,
    cleanups = node.cleanups,
    owned = node.owned,
    preclocks = node.preclocks,
    i: number,
    len: number;

  if (cleanups !== null) { /* run cleanups */ }
  if (owned !== null) { /* dispose owned */ }
  if (source1 !== null) { /* cleanup source1 */ }
  if (sources !== null) { /* cleanup sources */ }

  if (preclocks !== null) {
    for (i = 0; i < preclocks.count; i++) {
      preclocks.clocks[i] = null!;
    }
    preclocks.count = 0;

    for (i = 0; i < preclocks.ucount; i++) {
      var upreclocks = preclocks.uclocks[i].preclocks!,
        uclockid = preclocks.uclockids[i];
      if (--upreclocks.clockcounts[uclockid] === 0) {
        upreclocks.clocks[uclockid] = null;
      }
    }
    preclocks.ucount = 0;
  }
}
```

**Same as S.js plus preclock cleanup** (S:779-793).

For each direct preclock → null out reference.
For each ancestor preclock → decrement `clockcounts[id]`. If reaches 0 → null out clock ref (no nodes depend on it anymore).

This is **reference-counted preclock disposal**. Cross-clock subscriptions properly disposed when node disposes.

---

## 32.16. `dispose` updated (S:818-825)

```ts
function dispose(node: ComputationNode) {
  node.clock = null!;
  node.fn = null;
  node.log = null;
  node.preclocks = null;

  cleanup(node, true);
}
```

Same as S.js plus:
- Null `clock` reference.
- Null `preclocks` reference.

Terminal disposal cleans all clock-related state.

---

## 32.17. Worked example: cross-clock interaction

```ts
S.root(() => {
  const x = S.data(1);           // RootClock
  
  let yClock;
  S.subclock(() => {
    yClock = RunningClock;
    const y = S.data(10);        // subClock
    
    S(() => {
      console.log("inner:", x() + y());  // reads BOTH clocks
    });
  });
  
  x(5);
  // → "inner: 15" (reading x triggered subclock recompute)
});
```

Flow when `x(5)`:

1. `S.data(x)` write:
   - RunningClock = null → не batched.
   - x.log exists → mark pending, RootClock.changes.add, `event()`.
   - **`event()`** sets RunningClock = RootClock, calls run(RootClock).

2. **run(RootClock)** iteration:
   - changes.run(applyDataChange) → x.value=5, markComputationsStale(x.log):
     - markNodeStale on inner-S — but inner-S is in subClock!
     - **`markClockStale(subClock)`** — marks subClock STALE, adds to RootClock.subclocks.
   - subclocks.run(updateClock) → updateClock(subClock):
     - State STALE → state = RUNNING → run(subClock) → state = CURRENT.
     - Inside run(subClock):
       - updates.run(updateNode) → updateNode(inner-S):
         - state=RUNNING, cleanup, fn() → reads x (from RootClock) and y (from subClock):
           - x() reading: rclock=subClock, sclock=RootClock. **Different branches**. logClockPreClock + updateClock(RootClock).
           - But RootClock is already running... this gets complex.
         - Returns. state = CURRENT.

The cascade is **carefully orchestrated** через preclocks tracking to avoid infinite loops + ensure correctness.

---

## 32.18. Could we use subclocks in Flint?

### Potential use cases для Flint

1. **Web Worker integration** — worker has own clock, main thread has own. Bridge через explicit preclock dependencies.

2. **Per-store isolated batching** — multiple Solid-style stores, each on own clock. UI updates don't trigger DB writes' batches.

3. **Test isolation** — each test has own clock. Cleanup на test end doesn't bleed.

4. **Routing transitions** — page transitions get own clock. Old page's updates don't conflict с new page's.

5. **Background tasks** — fetch/poll loops в own clock. Don't interfere с UI updates.

### Cost

**Significant**:
- Add Clock class с hierarchy (~50 LOC).
- Add `preclocks` machinery (NodePreClockLog + ClockPreClockLog + 2 log functions, ~80 LOC).
- Rewrite `S()` factory с clock-walking logic (~80 LOC vs ~20 LOC сейчас).
- Rewrite `S.data` writer similarly (~50 LOC additions).
- Add markClockStale + updateClock (~30 LOC).
- Modify run() loop для subclocks queue (~10 LOC).
- Each node carries clock reference (memory cost ~8 bytes per node × N nodes).

**Total**: ~300 LOC additions + memory cost. Plus complexity makes everything harder to reason about.

### Verdict для Flint

**Not worth it.** Subclocks решают **niche problems**. Real production frameworks (React, Vue, Solid, Svelte) **не имеют** этого — solved differently:
- React Server Components → separate execution context.
- Vue isolated reactivity scope (`effectScope`).
- Solid: `createRoot` для scope, manual sequencing for batching boundaries.

Подобные fishки usually implementable **at higher layer** without core complexity.

**Если когда-нибудь захочется** — port pattern из withsubclocks.ts. But not until concrete need.

---

## 32.19. What we LEARN от subclocks

1. **Time as first-class concept** — Adam'а design exposes time directly via Clock. Solid keeps it implicit (ExecCount).

2. **Hierarchy enables batching boundaries** — natural way to partition reactive system.

3. **Cross-system dependencies require explicit tracking** — preclocks pattern. Same idea as React-Vue interop tools but at framework level.

4. **Reference counting for graph edges** — clockcounts pattern. Prevents leaks across boundaries.

5. **Pull-on-read forcing** — `updateClock(sclock)` before returning value. Guarantees freshness.

6. **State machine complexity grows fast** — adding **one** concept (subclock) doubled the code (~300 LOC additions).

Subclocks experiment **didn't make it into mainstream S.js**. Adam'а maintained both versions but production users stayed на regular. Probably because:
- Mental model harder.
- Performance overhead per-read (walking).
- Debugging cascades hard.
- Use cases relatively rare.

Solid went different direction — **Transitions** (Часть 11). Solid'овский Transition имеет similar goal (isolated batching) но different implementation (shadow graph, not separate clock). Both attempts at "scope work into independent units".

---

## 32.20. Сравнение S.js vs withsubclocks vs Solid

| Concept | S.js | withsubclocks | Solid |
|---|---|---|---|
| Clocks | 1 (RootClock) | N (hierarchy) | 1 (implicit ExecCount) |
| Batch boundaries | freeze() | per-clock natural | batch() + Transitions |
| Cross-batch tracking | N/A | preclocks (ref-counted) | shadow graph (tValue/tState) |
| Read overhead | minimal | clock-walking + updateClock | minimal (+ transition checks) |
| Code size | 832 LOC | 825 LOC (different distribution) | 1829 LOC |
| Use cases | typical reactivity | isolated subsystems | typical + concurrent rendering |

---

## Что нужно запомнить из Части 32

1. **withsubclocks = experimental S.js variant** с hierarchical clocks. Не основной branch — Adam'а experiment.

2. **Clock hierarchy** — RootClock has children, each has own queues + subtime. `time()` is sum of all ancestors' subtimes.

3. **Subclock motivation**: isolated batching for subsystems (physics, UI, background, tests, transitions).

4. **Each node owns Clock reference** — DataNode и ComputationNode carry `clock: Clock`. Writes go to that clock's queues.

5. **`preclocks` track cross-clock dependencies**. Two-tier: NodePreClockLog (per-node) + ClockPreClockLog (per-clock с ref counts).

6. **Read from другой clock** triggers `updateClock(sclock)` — force source clock to flush before returning value. Pull-on-read.

7. **`markClockStale` propagates up** — clock invalidation cascades to ancestors через parent.subclocks queue.

8. **`updateClock` recursive**: updates preclocks, then runs self. State CURRENT/STALE/RUNNING (with RUNNING for circular detection).

9. **`run(clock)` now processes subclocks queue** в addition to changes/updates/disposes. 4-phase per iteration.

10. **`S.subclock()` two forms**: inline (`S.subclock(fn)`) or runner (`const run = S.subclock(); run(fn)`).

11. **NO recycling, NO LastNode** в withsubclocks — drops optimization for flexibility.

12. **Removed APIs**: S.effect, S.compile, S.$, low-level node API, unsafeAsyncRoot, SYM. Cleaner surface.

13. **Solid'овский Transitions** addresses similar goal (isolated batching) but через shadow graph instead of separate clocks. Different design choice.

14. **Cost для Flint**: ~300 LOC additions + memory + complexity. **Не стоит** для production. Niche problems.

15. **Learnings**: time as first-class concept, ref-counted cross-system edges, pull-on-read forcing, state machine complexity grows fast.
