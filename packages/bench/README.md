# @flint/bench

Micro-benchmarks for Flint's signal layer, template mount path, and keyed reconciler. Used to establish a baseline before each round of optimisations and verify the win after.

## Usage

```bash
pnpm bench           # run all suites
pnpm bench:signal    # signal/derived/effect operations
pnpm bench:mount     # template mount path
pnpm bench:keyed     # keyed list reconcile (create/swap/reverse/...)
```

Runs under happy-dom. Numbers are illustrative — real-browser results will differ (usually faster DOM ops, lower jitter). For absolute numbers use a Playwright-backed harness.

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

## Initial observations

- **Diamond is glitch-free** — `derived: diamond` (436 ns) is essentially equal to a 3-deep chain (401 ns). The lazy-derived design avoids the double-recompute that naive push systems suffer.
- **`swap` and `reverse` are both ~42 ms** — `swap` should be ~2 `moveBefore` ops (microseconds). If both take the same time as `reverse`, the reconciler isn't actually moving DOM efficiently or happy-dom can't measure it. **Needs real-browser verification.**
- **`replace` ≈ `create`** — no key reuse path is hit (intentional, all ids are new). Healthy.
- **Mount static `<div>` (4.8 µs) is faster than vanilla `createElement` (5.8 µs)** — `importNode` is genuinely cheap. The `vanilla` baseline isn't perfectly comparable because `templateMount` has its parsed-template cached after first call.

## Caveats

- happy-dom is **not** a real browser — DOM ops are JS code, not C++ engine. Use these numbers for **relative** comparisons (before/after optimisations), not for "Flint is N µs fast" marketing claims.
- High rme (>10%) on a few benches means happy-dom GC pauses are skewing single-iteration timing. Mostly stable on dominant operations.
- All numbers are single-threaded Node 20.9 on M1. Take with usual grain.

## Next steps

The plan is bench-first: see [`/performance-optimization-plan.md`](../../performance-optimization-plan.md). Re-run `pnpm bench` after each landed optimisation and update the baseline table here.
