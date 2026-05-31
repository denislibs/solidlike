# @flint/bench

Micro-benchmarks for Flint's signal layer, template mount path, and keyed reconciler. Used to establish a baseline before each round of optimisations and verify the win after.

## Usage

```bash
pnpm bench           # run all suites under happy-dom
pnpm bench:signal    # signal/derived/effect operations (happy-dom)
pnpm bench:mount     # template mount path (happy-dom)
pnpm bench:keyed     # keyed list reconcile (happy-dom)
pnpm bench:browser   # keyed list — REAL Chrome via Playwright
```

### happy-dom vs real Chrome

happy-dom is **not** a real browser — its DOM ops are JS code and run **20-30× slower** than Chrome's native engine. Verified empirically:

| Operation | happy-dom | Chrome | Ratio |
|---|---|---|---|
| create 1000 keyed | 41.9 ms | 1.60 ms | 26× |
| swap rows 1↔998 | 41.8 ms | 1.50 ms | 28× |
| reverse 1000 | 43.7 ms | 1.50 ms | 29× |

**Use happy-dom benches for signal/derived/effect (no DOM involved) and for relative before/after comparisons of DOM ops.** Use `bench:browser` for absolute keyed-list numbers.

## Baseline — 2026-05-31 (main @ commit a825aec)

Pre-optimisation snapshot. Reference for measuring future wins.

### Signal layer

```
signal: read .value (untracked)               458k ops/sec   2.2 µs/op (×1000 reads)
signal: write 1000x (0 subs)                   59k ops/sec  17.0 ns/op
signal: write 100x → 10 effects (batched)      73k ops/sec  14.0 ns/op
derived: recompute after dirty (1 dep)       6.9k ops/sec   145 ns/cycle
derived: 3-deep chain recompute              2.5k ops/sec   401 ns/cycle
derived: diamond (a → b,c → d)               2.3k ops/sec   436 ns/cycle  ← one recompute, not two
effect: create + dispose 1000x               4.7k ops/sec   215 ns/cycle
```

### Mount

```
template: mount 1000 × <div>static</div>             208 ops/sec   4.8 µs/mount
template: mount 1000 × reactive div+signal            86 ops/sec  11.6 µs/mount (1 attr + 1 child reactive)
template: mount 100 × 5-deep nested                  229 ops/sec  43.6 µs/template (5 nested elems + 1 dyn text)
template: mount 1000 × 5-reactive-prop                25 ops/sec  40.6 µs/mount (5 dynamic attrs)
vanilla: createElement 1000 × <div>static</div>      172 ops/sec   5.8 µs/element (baseline)
```

### Keyed list (N=1000)

```
create 1000 keyed rows           24 ops/sec   41.9 ms       (~42 µs per row)
replace 1000 rows (new ids)      25 ops/sec   40.4 ms       (no reuse → ~42 µs per row)
swap rows 1 ↔ 998                24 ops/sec   41.8 ms       (full re-render — needs investigation)
reverse 1000 rows                23 ops/sec   43.7 ms       (~44 µs per row)
append 100 rows to 1000          20 ops/sec   49.9 ms       (100 creates + 1000 unchanged)
clear 1000 rows                 2.0k ops/sec  492 µs        (just remove all)
```

### Keyed list — Flint vs Solid in REAL Chrome (N=1000, median over 30 runs)

`pnpm bench:browser` boots Vite serving both runners + opens each in headless Chromium:

```
name                              Flint        Solid    ratio
─────────────────────────────────────────────────────────────────
create 1000 rows                 1.60ms       0.60ms   2.67×
replace 1000 rows (new ids)      1.60ms       0.80ms   2.00×
swap rows 1 ↔ 998                1.50ms       0.10ms  15.00×  ⚠
reverse 1000 rows                1.50ms       0.30ms   5.00×
append 100 to 1000               1.50ms       0.10ms  15.00×  ⚠
clear 1000 rows                  0.10ms       0.20ms   0.50×  ✓
```

(ratio = Flint / Solid; <1 = Flint faster)

**Reconciler itself is healthy** (was suspected to be the bug after happy-dom showed 42ms — actually a happy-dom artefact). But the **per-mutation overhead is high**: every list update allocates a fresh `MountedItem[]` snapshot, builds a `Map<key>`, runs `sameShape` dispatch. Solid generates inline reconcile code per-call-site that knows there are no shape changes and just moves 2 nodes for `swap`.

**Priority shift** for the optimisation plan:
1. ~~#1 prop classification first~~ → **#2 inline keyed reconciler first** (15× gap on swap is the worst pain point)
2. Then #1 prop classification for the mount-time gap (2.67×)
3. #5 bulk dispose already wins — Solid actually slower at `clear`

## Initial observations

- **Diamond is glitch-free** — `derived: diamond` (436 ns) is essentially equal to a 3-deep chain (401 ns). The lazy-derived design avoids the double-recompute that naive push systems suffer.
- **All keyed ops in Chrome ~1.5 ms** — suggests work dominated by browser sync DOM update + layout, not reconcile logic. To attribute time correctly between «our code» and «browser cost», will need separate `performance.measure()` marks around the reconcile step alone.
- **`replace` ≈ `create`** — no key reuse path is hit (intentional, all ids are new). Healthy.
- **Mount static `<div>` (4.8 µs in happy-dom) is faster than vanilla `createElement` (5.8 µs)** — `importNode` is genuinely cheap. The `vanilla` baseline isn't perfectly comparable because `templateMount` has its parsed-template cached after first call.

## Caveats

- happy-dom is **not** a real browser — DOM ops are JS code, not C++ engine. Use these numbers for **relative** comparisons (before/after optimisations), not for "Flint is N µs fast" marketing claims.
- High rme (>10%) on a few benches means happy-dom GC pauses are skewing single-iteration timing. Mostly stable on dominant operations.
- All numbers are single-threaded Node 20.9 on M1. Take with usual grain.

## Next steps

The plan is bench-first: see [`/performance-optimization-plan.md`](../../performance-optimization-plan.md). Re-run `pnpm bench` after each landed optimisation and update the baseline table here.
