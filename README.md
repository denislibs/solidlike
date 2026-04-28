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

## Theme switcher with context

```ts
import { Component, signal, html, css, define, context } from '@flint/core';

const ThemeContext = context<{ theme: 'light' | 'dark' }>('theme', { theme: 'light' });

class App extends Component {
  static tagName = 'my-app';
  static styles = css`
    div[data-theme="light"] { background: #fff; color: #222; }
    div[data-theme="dark"]  { background: #222; color: #eee; }
  `;
  theme = signal({ theme: 'light' as const });
  onMount() { this.provide(ThemeContext, this.theme); }
  render() {
    return html`
      <div data-theme=${() => this.theme.value.theme}>
        <theme-toggle></theme-toggle>
      </div>`;
  }
}

class ThemeToggle extends Component {
  static tagName = 'theme-toggle';
  theme = this.useContext(ThemeContext);
  render() {
    return html`
      <button @click=${() => this.theme.value = {
        theme: this.theme.value.theme === 'light' ? 'dark' : 'light'
      }}>
        ${() => `theme: ${this.theme.value.theme}`}
      </button>`;
  }
}

define(App);
define(ThemeToggle);
```

## Status

**Stage 2 complete.** 124 unit tests + 9 cross-browser e2e (Chromium + Firefox + WebKit), bundle 4.86 KB min+gzip.

API surface:
- Reactive: `signal`, `derived`, `effect`, `untrack`
- Templating: `html`, `css`
- Components: `Component`, `define`, `ref`
- DI: `context`, `Component#provide`, `Component#useContext`

See:
- `docs/superpowers/specs/2026-04-26-stage-1-core-design.md` — Stage 1 design
- `docs/superpowers/specs/2026-04-27-stage-2-design.md` — Stage 2 design (ref / untrack / context)
- `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md` — overall roadmap

Stage 3 (router) — next.
