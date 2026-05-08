---
title: Error boundaries
description: Catching errors in render() and reactive thunks.
---

Errors in UI code are inevitable: malformed data, network failures, unexpected `null`. Flint catches them at two boundaries — `render()` and reactive thunks — so a single broken component doesn't take down the whole page.

## Errors in `render()`

If `render()` throws, Flint shows a built-in error fallback (red banner with the error message) and logs the original error to the console.

To customize, implement `OnRenderError`:

```ts
import { Component, FlintElement, html, type OnRenderError } from '@flint/core';

@Component({ selector: 'product-card', shadow: 'none' })
export class ProductCard extends FlintElement implements OnRenderError {
  // …

  onRenderError(err: unknown) {
    console.error('product-card failed', err);
    return html`
      <div class="bg-rose-50 p-4 rounded text-rose-900">
        Couldn't display this product.
      </div>
    `;
  }

  render() {
    // throw if data is missing — boundary catches it
    if (!this.product.value) throw new Error('product is required');
    // …
  }
}
```

## Errors in reactive thunks

A thunk inside `${() => …}` is a small render in its own right. If it throws:

- The thunk's slot in the DOM is replaced with an inline error message
- The rest of the parent template **keeps working**
- Other thunks in the same template are **unaffected**

```ts
html`
  <header>${title}</header>          <!-- safe -->
  ${() => riskyDerivation()}         <!-- if this throws, only this slot is replaced -->
  <footer>${count}</footer>          <!-- safe -->
`
```

This means a single buggy reactive expression won't unmount surrounding UI.

## Errors in effects

`effect(() => …)` doesn't have a "fallback render" — there's nothing to render. If an effect throws:

- The error is logged
- The effect stops running
- The component otherwise stays alive

If you need recovery logic, do it in the effect:

```ts
effect(() => {
  try {
    riskyWork();
  } catch (err) {
    this.error.value = err;
  }
});
```

## Errors in resources

`resource()` catches promise rejections automatically and exposes them via `.error.value`. Your render code can check that signal:

```ts
${() => this.#productRes.error.value
  ? html`<error-banner .err=${this.#productRes.error}></error-banner>`
  : null}
```

This is the **preferred pattern** for fetch errors — don't let them throw out of `render()`.

## Recovery

After `onRenderError`, the next signal change re-runs `render()` from scratch. If the underlying issue is fixed, the component recovers automatically.

To add a manual "Retry" button:

```ts
@Component({ selector: 'flaky-card', shadow: 'none' })
export class FlakyCard extends FlintElement implements OnRenderError {
  retryCounter = signal(0);

  onRenderError(err: unknown) {
    return html`
      <div>
        <p>Failed: ${(err as Error).message}</p>
        <button @click=${() => this.retryCounter.value++}>Retry</button>
      </div>
    `;
  }

  render() {
    // depend on retryCounter so retry forces re-render
    void this.retryCounter.value;
    return /* the risky thing */;
  }
}
```

## Best practices

- **Use `resource` for fetches.** It captures rejections cleanly.
- **Throw early in `render()` for missing required data** (better than `?.` chains everywhere). The error boundary handles it.
- **Don't swallow errors in `effect()`.** Set them on a signal and let the template react.
- **Don't write app-wide try/catch.** That's what boundaries are for.
