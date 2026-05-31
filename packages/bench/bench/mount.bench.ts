/**
 * Mount benchmarks — compare:
 *   1. tagged template (`html\`\``) — runtime parser + parts metadata cache
 *   2. JSX precompiled (via jsx-template-precompile) — same fast path
 *   3. JSX without precompile (raw jsx() factory) — slowest path
 *
 * To compare honestly we mount the same DOM 1000 times in a fresh container,
 * then measure cleanup separately.
 */
import { freshHost, cleanup } from '../src/dom-setup.js';
import { Bench } from 'tinybench';
import { html, mount, signal } from '@flint/core';
import { printResults } from '../src/format.js';

async function run() {
  const b = new Bench({ time: 1000, iterations: 30 });

  // ─── 1. mount 1000 simple <div> via tagged template ──────────────
  b.add('template: mount 1000 × <div>static</div>', () => {
    const host = freshHost();
    for (let i = 0; i < 1000; i++) {
      mount(host, html`<div>static</div>`);
    }
    cleanup();
  });

  // ─── 2. mount 1000 <div class={sig}>{sig}</div> reactive ─────────
  b.add('template: mount 1000 × reactive div+signal', () => {
    const host = freshHost();
    for (let i = 0; i < 1000; i++) {
      const s = signal(i);
      mount(host, html`<div class=${s}>${s}</div>`);
    }
    cleanup();
  });

  // ─── 3. mount 100 × nested template (5 deep) ─────────────────────
  b.add('template: mount 100 × 5-deep nested', () => {
    const host = freshHost();
    for (let i = 0; i < 100; i++) {
      mount(host, html`
        <div class="a">
          <section class="b">
            <article class="c">
              <header class="d">
                <h1 class="e">item ${i}</h1>
              </header>
            </article>
          </section>
        </div>
      `);
    }
    cleanup();
  });

  // ─── 4. mount 1000 × template with 5 reactive props each ─────────
  b.add('template: mount 1000 × 5-reactive-prop', () => {
    const host = freshHost();
    for (let i = 0; i < 1000; i++) {
      const a = signal('foo'), b1 = signal('bar'), c = signal(i),
            d = signal(i * 2), e = signal('z');
      mount(host, html`<div class=${a} id=${b1} data-x=${c} data-y=${d} data-z=${e}>x</div>`);
    }
    cleanup();
  });

  // ─── 5. raw createElement baseline (for vanilla comparison) ──────
  b.add('vanilla: createElement 1000 × <div>static</div>', () => {
    const host = freshHost();
    for (let i = 0; i < 1000; i++) {
      const el = document.createElement('div');
      el.textContent = 'static';
      host.appendChild(el);
    }
    cleanup();
  });

  await b.run();
  printResults(b, 'Mount benchmarks (template path + vanilla baseline)');
}

run().catch((e) => { console.error(e); process.exit(1); });
