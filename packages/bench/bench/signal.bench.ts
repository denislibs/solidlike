/**
 * Signal-layer micro-benchmarks: read/write/notify, derived recompute,
 * effect rerun, diamond pattern. No DOM involved.
 */
import '../src/dom-setup.js';
import { Bench } from 'tinybench';
import { signal, derived, effect } from '@flint/core';
import { printResults } from '../src/format.js';

async function run() {
  const b = new Bench({ time: 500, iterations: 100 });

  // ─── 1. signal read ──────────────────────────────────────────────
  let readSignal = signal(0);
  b.add('signal: read .value (untracked)', () => {
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += readSignal.value;
    if (sum < 0) throw new Error('opt');
  });

  // ─── 2. signal write (no subscribers) ────────────────────────────
  let writeSignal = signal(0);
  b.add('signal: write 1000x (0 subs)', () => {
    for (let i = 0; i < 1000; i++) writeSignal.value = i;
  });

  // ─── 3. signal write with 10 effect subscribers (batched-microtask) ───
  let sub10 = signal(0);
  let acc10 = 0;
  for (let i = 0; i < 10; i++) effect(() => { acc10 += sub10.value; });
  await new Promise((r) => queueMicrotask(() => r(null)));
  b.add('signal: write 100x → 10 effects (batched)', async () => {
    for (let i = 0; i < 100; i++) sub10.value = i;
    // Two microtask flushes — first runs effects, second settles any rerun cascade.
    await Promise.resolve();
    await Promise.resolve();
  });

  // ─── 4. derived recompute ────────────────────────────────────────
  let src = signal(0);
  let der = derived(() => src.value * 2);
  // Force initial materialise
  void der.value;
  b.add('derived: recompute after dirty (1 dep)', () => {
    for (let i = 0; i < 1000; i++) {
      src.value = i;
      // .value triggers recompute because dirty
      if (der.value < 0) throw new Error('opt');
    }
  });

  // ─── 5. derived chain (3 deep) ───────────────────────────────────
  let a = signal(1);
  let b1 = derived(() => a.value + 1);
  let b2 = derived(() => b1.value * 2);
  let b3 = derived(() => b2.value - 3);
  void b3.value;
  b.add('derived: 3-deep chain recompute', () => {
    for (let i = 0; i < 1000; i++) {
      a.value = i;
      if (b3.value < -1e9) throw new Error('opt');
    }
  });

  // ─── 6. diamond ──────────────────────────────────────────────────
  let dA = signal(0);
  let dB = derived(() => dA.value * 2);
  let dC = derived(() => dA.value + 10);
  let dD = derived(() => dB.value + dC.value);
  void dD.value;
  b.add('derived: diamond (a → b,c → d)', () => {
    for (let i = 0; i < 1000; i++) {
      dA.value = i;
      if (dD.value < 0) throw new Error('opt');
    }
  });

  // ─── 7. effect cleanup ───────────────────────────────────────────
  b.add('effect: create + dispose 1000x', () => {
    const s = signal(0);
    for (let i = 0; i < 1000; i++) {
      const dispose = effect(() => void s.value);
      dispose();
    }
  });

  await b.run();
  printResults(b, 'Signal-layer benchmarks');
}

run().catch((e) => { console.error(e); process.exit(1); });
