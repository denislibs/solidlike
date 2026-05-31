# Benchmark sprint — conclusions

Date: 2026-05-31  ·  Branch: `feat/benchmarks`  ·  Suite at: `packages/bench/`

The goal of this sprint was to establish a hard performance baseline before any optimisation work, then verify it against Solid in a real browser. We did three rounds.

---

## Round 1 — happy-dom micro-benchmarks (`pnpm bench`)

Three suites with tinybench:

- **signal-layer** (`signal.bench.ts`) — read/write/recompute/diamond/dispose
- **mount** (`mount.bench.ts`) — template mount + vanilla baseline
- **keyed** (`keyed.bench.ts`) — create/replace/swap/reverse/append/clear on N=1000

### Signal layer numbers

| Op | ops/sec | per-cycle |
|---|---|---|
| signal: read `.value` | 458k | **2.2 ns** |
| signal: write (0 subs) | 59k/1000 | 17 ns |
| signal: write × 100 → 10 effects (batched) | 73k | 14 ns/write |
| derived: recompute (1 dep) | 6.9k | **145 ns/cycle** |
| derived: 3-deep chain | 2.5k | 401 ns/cycle (~130 ns per layer) |
| **derived: diamond a→b,c→d** | 2.3k | **436 ns/cycle** (single recompute!) |
| effect: create + dispose | 4.7k | 215 ns |

**Observation**: lazy-derived diamond costs essentially the same as a 3-deep chain — proof that diamond glitch-free comes for free from the lazy design (no extra logic, no topological sort).

### happy-dom keyed numbers (TURNED OUT MISLEADING)

| Op | happy-dom |
|---|---|
| create 1000 keyed | 41.9 ms |
| swap rows 1 ↔ 998 | 41.8 ms |
| reverse 1000 | 43.7 ms |
| clear 1000 | 0.49 ms |

Looked alarming — swap and reverse are basically the same as full create. **We suspected a reconciler bug.** Round 2 disproved that.

---

## Round 2 — Real Chrome via Playwright (`pnpm bench:browser`)

Same scenarios, real Chromium headless, `performance.now()` medians over 30 iterations.

| Op | happy-dom | **Chrome** | Difference |
|---|---|---|---|
| create 1000 | 41.93 ms | **1.60 ms** | **26×** |
| swap rows 1 ↔ 998 | 41.79 ms | **1.50 ms** | **28×** |
| reverse 1000 | 43.70 ms | **1.50 ms** | **29×** |
| append 100 to 1000 | 49.88 ms | **1.60 ms** | **31×** |
| clear 1000 | 0.49 ms | 0.10 ms | 5× |

**Key finding**: happy-dom's DOM ops run in JS (not C++ engine) and are 26-31× slower than Chrome. **All "alarming" keyed numbers from Round 1 were happy-dom artefact.**

Verdict for the suite:
- `pnpm bench:signal` — valid (no DOM)
- `pnpm bench:mount` / `pnpm bench:keyed` — useful **only for relative before/after comparisons**, not for absolute claims
- `pnpm bench:browser` — the only source of truth for DOM ops

Reconciler is healthy. `moveBefore` optimisation is working.

---

## Round 3 — Head-to-head vs Solid in Chrome

Same harness, same N, same iteration count. Solid via `vite-plugin-solid` (real babel-jsx-dom-expressions output).

| Op | Flint | Solid | ratio |
|---|---|---|---|
| create 1000 rows | 1.60 ms | 0.60 ms | **2.67×** |
| replace 1000 (new ids) | 1.60 ms | 0.80 ms | **2.00×** |
| **swap rows 1 ↔ 998** | **1.50 ms** | **0.10 ms** | **15×** ⚠ |
| reverse 1000 rows | 1.50 ms | 0.30 ms | **5×** |
| **append 100 to 1000** | **1.50 ms** | **0.10 ms** | **15×** ⚠ |
| clear 1000 rows | 0.10 ms | 0.20 ms | **0.5×** ✓ |

### What this tells us

**Where Flint already wins**: `clear` — our bulk-remove fast path beats Solid. We don't iterate parts disposes individually for empty array case.

**Where Flint is close** (2-3× gap): full mount / replace. This is the classic "babel-compiled vs runtime-parsed template" gap. Solid's babel plugin generates inline DOM-construction code; we go through a runtime `parseTemplate` + `commitFromValues` pipeline. Closeable via plan item **#1 — compile-time prop classification**.

**Where Flint is far behind** (5-15× gap): small in-place mutations. swap of 2 elements out of 1000, append of 100 to a 1000-list. This is the painful spot.

### Why swap is 15× slower

Solid's `swap` (per babel-plugin-jsx-dom-expressions output):
1. Signal change.
2. Reconcile detects "no shape change, just reorder", finds the 2 misplaced elements.
3. `parent.moveBefore(elA, elB.nextSibling)` × 2.
4. **Done. ~100 µs total.**

Flint's `swap`:
1. Signal change.
2. ChildPart gets a new `Renderable[]`. Calls `reconcileKeyed`.
3. Allocates fresh `MountedItem[]` snapshot.
4. Builds `Map<key, MountedItem>` from `prev` (O(N) — 1000 keys).
5. Walks new array — for each item, `Map.get(key)`, then `sameShape` dispatch, then `updateItem`.
6. Each `updateItem` for template path: iterates parts of that item, calls `commitFromValues` even though values are identical.
7. Compares position to cursor; if mismatched, `moveBefore`.
8. Cleans up tail of Map (nothing here, since all keys reused).
9. **~1.5 ms total** — work proportional to **N**, not to changed items.

The core issue: **we pay O(N) per mutation even when only O(1) items changed.** Solid generates code that knows the shape is invariant for a given `<For>` and can skip steps 4-6 entirely.

---

## Re-prioritised optimisation order

Originally in `performance-optimization-plan.md`:

1. ~~#1 compile-time prop classification~~ — for mount win
2. ~~#2 inline keyed reconciler~~ — for list ops

After the bench data:

1. **#2 inline keyed reconciler FIRST** — closes the 15× gap. Most painful in real apps (drag-drop, sort, filter, infinite scroll).
2. **#1 compile-time prop classification SECOND** — closes the 2× mount gap.
3. **#5 bulk dispose** can be skipped — we already win at `clear`.

Estimated impact:
- After **#2**: swap/append should drop from 1.5 ms to ~0.2 ms (close to Solid's 0.1 ms).
- After **#1**: create/replace should drop from 1.6 ms to ~1.0 ms (close to Solid's 0.6-0.8 ms).

Combined target: be within 1.5× of Solid on **every** keyed operation. That's competitive enough for any real workload.

---

## What `@flint/bench` gives us now

The suite is a permanent guard rail. Re-run after every optimisation lands:

```bash
pnpm bench           # all happy-dom suites (fast, relative)
pnpm bench:browser   # real Chrome + Solid head-to-head (slow, absolute)
```

Add a row to the table in this file after each landed perf PR. Numbers should monotonically improve, and if they regress — we'll see it on the next run.

---

## What we did NOT bench (yet)

- **mount path in real Chrome** — happy-dom mount numbers (~5-40 µs) are roughly directional but not authoritative. A Playwright mount bench would close that loop.
- **Memory** — no heap snapshots. Worth doing alongside optimisations to make sure they don't trade speed for GC churn.
- **Realistic apps** — synthetic numbers ≠ real UX. Eventually need a full app benchmark (something like a 100-component dashboard re-render).
- **Bundle size** — `@flint/core` is ~6 KB; size-limit already tracks this, separate from perf.

These can wait until after #1 and #2 land — first priority is closing the visible perf gaps that the data already exposed.
