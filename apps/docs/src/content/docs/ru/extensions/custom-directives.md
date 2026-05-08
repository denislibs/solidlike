---
title: Кастомные директивы
description: Создание атрибут-подобных шаблонных хелперов (long-press, tooltip, intersection).
---

В синтаксисе шаблонов Flint есть встроенные директивы: `@event`, `.prop`, `?attr`, `ref`. Но можно писать свои: поведение, которое в шаблоне выглядит как атрибут, но выполняет вашу DOM-логику.

Паттерн: директива — это **callback-ref**, который вешает слушатели и возвращает cleanup. Концептуально похоже на `useEffect` для DOM из React, но естественно композируется с нашим `ref=`.

## Директива long-press

```ts
// directives/long-press.ts
export function longPress(handler: () => void, ms = 600) {
  return (el: Element | null) => {
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const start = () => { timer = setTimeout(handler, ms); };
    const cancel = () => { if (timer) clearTimeout(timer); };

    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('pointerleave', cancel);

    // Cleanup срабатывает при ref(null) (на unmount)
    return () => {
      el.removeEventListener('pointerdown', start);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('pointerleave', cancel);
      if (timer) clearTimeout(timer);
    };
  };
}
```

Использование:

```ts
html`
  <button ref=${longPress(() => deleteItem(id), 800)}>
    Удерживайте для удаления
  </button>
`
```

## Директива tooltip

```ts
// directives/tooltip.ts
export function tooltip(text: string) {
  return (el: Element | null) => {
    if (!el) return;
    const enter = () => showTooltip(el, text);
    const leave = () => hideTooltip();
    el.addEventListener('mouseenter', enter);
    el.addEventListener('mouseleave', leave);
    return () => {
      el.removeEventListener('mouseenter', enter);
      el.removeEventListener('mouseleave', leave);
      hideTooltip();
    };
  };
}

html`<button ref=${tooltip('Сохранить изменения')}>Сохранить</button>`
```

## Реактивная директива

Если директива должна реагировать на сигналы — оберните логику в `effect`:

```ts
import { effect, type Signal } from '@flint/core';

export function intersection(
  isVisible: Signal<boolean>,
  options?: IntersectionObserverInit,
) {
  return (el: Element | null) => {
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { isVisible.value = entry?.isIntersecting ?? false; },
      options,
    );
    obs.observe(el);
    return () => obs.disconnect();
  };
}

// Использование
const visible = signal(false);

html`
  <section ref=${intersection(visible)}>
    Контент…
  </section>
  ${() => visible.value ? html`<analytics-pixel></analytics-pixel>` : null}
`
```

## Соглашение: фабрики директив

По соглашению, директива — **функция, возвращающая callback-ref**. Аргументы — конфигурация. Хорошо композируется:

```ts
html`<button
  ref=${longPress(onDelete)}
  ref=${tooltip('Удалить')}
></button>`
```

(Несколько `ref=` на одном элементе поддерживаются — Flint выстраивает их цепочкой.)

## Почему не специальный синтаксис?

В фреймворках типа Vue директивы `v-foo` зашиты в парсер. Flint сознательно отказался — расширения на уровне парсера привязывают фреймворк к билд-шагу. Подход «callback-ref» даёт 95% эргономики при нулевом участии компилятора.
