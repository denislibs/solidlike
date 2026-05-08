---
title: Error boundaries
description: Перехват ошибок в render() и реактивных thunk'ах.
---

Ошибки в UI неизбежны: кривые данные, сетевые сбои, неожиданный `null`. Flint ловит их на двух границах — в `render()` и в реактивных thunk'ах, — чтобы одна сломанная штука не клала всю страницу.

## Ошибки в `render()`

Если `render()` бросает — Flint показывает встроенный fallback (красная плашка с сообщением) и логирует оригинальную ошибку в консоль.

Кастомизация через `OnRenderError`:

```ts
import { Component, FlintElement, html, type OnRenderError } from '@flint/core';

@Component({ selector: 'product-card', shadow: 'none' })
export class ProductCard extends FlintElement implements OnRenderError {
  // …

  onRenderError(err: unknown) {
    console.error('product-card упал', err);
    return html`
      <div class="bg-rose-50 p-4 rounded text-rose-900">
        Не удалось показать этот товар.
      </div>
    `;
  }

  render() {
    // бросаем при отсутствии данных — boundary поймает
    if (!this.product.value) throw new Error('product is required');
    // …
  }
}
```

## Ошибки в реактивных thunk'ах

Thunk внутри `${() => …}` — это маленький рендер. Если он бросает:

- Слот thunk'а в DOM заменяется на inline-сообщение об ошибке
- Остальной родительский шаблон **продолжает работать**
- Другие thunk'и в том же шаблоне **не затрагиваются**

```ts
html`
  <header>${title}</header>          <!-- безопасно -->
  ${() => riskyDerivation()}         <!-- если бросит, заменится только этот слот -->
  <footer>${count}</footer>          <!-- безопасно -->
`
```

Значит, одна сломанная реактивная штука не размонтирует окружающий UI.

## Ошибки в эффектах

У `effect(() => …)` нет «fallback render'а» — рендерить нечего. Если эффект бросает:

- Ошибка логируется
- Эффект перестаёт запускаться
- Компонент в остальном жив

Если нужна логика восстановления — делайте её в эффекте:

```ts
effect(() => {
  try {
    riskyWork();
  } catch (err) {
    this.error.value = err;
  }
});
```

## Ошибки в resources

`resource()` ловит rejection'ы промисов автоматически и кладёт в `.error.value`. Render-код проверяет этот сигнал:

```ts
${() => this.#productRes.error.value
  ? html`<error-banner .err=${this.#productRes.error}></error-banner>`
  : null}
```

Это **предпочтительный паттерн** для fetch-ошибок — не давайте им вылетать из `render()`.

## Восстановление

После `onRenderError` следующее изменение сигнала перезапускает `render()` с чистого листа. Если первопричина устранена — компонент восстанавливается автоматически.

Ручная кнопка «Повторить»:

```ts
@Component({ selector: 'flaky-card', shadow: 'none' })
export class FlakyCard extends FlintElement implements OnRenderError {
  retryCounter = signal(0);

  onRenderError(err: unknown) {
    return html`
      <div>
        <p>Ошибка: ${(err as Error).message}</p>
        <button @click=${() => this.retryCounter.value++}>Повторить</button>
      </div>
    `;
  }

  render() {
    // зависим от retryCounter, чтобы клик форсил перерендер
    void this.retryCounter.value;
    return /* рискованная штука */;
  }
}
```

## Best practices

- **Используйте `resource` для fetch'ей.** Он чисто ловит rejection'ы.
- **Бросайте рано в `render()` при отсутствии required-данных** (лучше чем `?.` цепочки везде). Error boundary разрулит.
- **Не глотайте ошибки в `effect()`.** Кладите их в сигнал — шаблон отреагирует.
- **Не пишите app-wide try/catch.** Для этого есть boundaries.
