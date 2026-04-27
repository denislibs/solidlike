# Flint

Lightweight frontend framework. Class-based components over Web Components, fine-grained reactivity on signals, no build step required.

## Hello world

```html
<!doctype html>
<script type="module">
  import { Component, signal, html, define } from 'https://esm.sh/@flint/core';

  class Counter extends Component {
    static tagName = 'my-counter';
    count = signal(0);
    render() {
      return html`<button @click=${() => this.count.value++}>${this.count}</button>`;
    }
  }
  define(Counter);
</script>

<my-counter></my-counter>
```

## Status

Stage 1 (Core) — implementation complete. 69 unit tests + Playwright e2e all passing. Bundle ~3.8 KB min+gzip.

See `docs/superpowers/specs/2026-04-26-stage-1-core-design.md` for design and `docs/superpowers/plans/2026-04-26-stage-1-core-plan.md` for implementation plan.

Subsequent stages (stdlib, router, SSR, streaming, devtools) — see `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md`.
