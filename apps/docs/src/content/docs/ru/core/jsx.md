---
title: JSX (опционально)
description: Используйте TSX вместо тегированных шаблонов — тот же реактивный движок, opt-in через tsconfig.
---

Flint поддерживает два взаимозаменяемых синтаксиса шаблонов:

```ts
// Tagged template — по умолчанию, работает без сборки
render() { return html`<button @click=${this.inc}>${this.count}</button>`; }

// JSX — opt-in через tsconfig
render() { return <button onClick={this.inc}>{this.count}</button>; }
```

Оба идут через **один и тот же** реактивный рантайм: сигналы в выражениях, parts связанные с DOM-узлами, те же `imports: [...]`, тот же lifecycle. JSX — это стилистический выбор, не отдельный фреймворк.

## Когда выбирать JSX

| | Tagged template | JSX |
|---|---|---|
| Нужна сборка | Нет — работает в чистом `.ts` | Да — TS compiler (без extra plugin) |
| Type-check пропсов элементов | Нет (`html\`<x .price=${5}>\`` непрозрачен для TS) | Полный — `<x price={5} />` проверяет типы |
| Mental load для нового разработчика | "Это template literal, читается легко" | "Это JSX, как в React/Solid" |
| Одинаковый синтаксис для компонентов и элементов | Да | Да |

Если команда из React/Solid/Preact — JSX даёт максимальный TypeScript signal-to-noise: неправильные имена пропсов и типы ловятся на компиляции (после запуска codegen, см. ниже).

## Настройка

**1. tsconfig.json:**

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@flint/core"
  }
}
```

TypeScript переписывает `<div onClick={fn}>x</div>` в `jsx('div', { onClick: fn, children: 'x' })` и импортирует runtime из `@flint/core/jsx-runtime`.

**2. Bundler:** esbuild/Vite сами читают `jsx: "react-jsx"` из tsconfig. Для raw esbuild CLI:

```bash
esbuild src/main.tsx --bundle --jsx=automatic --jsx-import-source=@flint/core --outfile=dist/main.js
```

**3. (Рекомендуется) Запустить codegen для типизации Custom Elements:**

```bash
pnpm add -D @flint/jsx-codegen
pnpm flint-jsx-codegen --src ./src --out ./src/flint-jsx.d.ts
```

Codegen сканирует код, находит `@Component({ selector })` декораторы и эмитит `.d.ts` который регистрирует их в JSX intrinsic registry. После запуска `<my-card price={5} />` будет типизирован против поля `price` класса `MyCard`. Добавьте `--watch` для авто-обновления в dev.

## Шпаргалка синтаксиса

```tsx
import { Component, FlintElement, signal, input, output } from '@flint/core';

@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start   = input<number>(0);
  changed = output<number>();
  #count  = signal(0);

  #inc = () => { this.#count.value++; this.changed.emit(this.#count.peek()); };

  render() {
    return (
      <div class="row">
        <button onClick={this.#inc}>+</button>
        <span>{this.#count}</span>
        {() => this.#count.value > 10 && <em>(high)</em>}
      </div>
    );
  }
}
```

### Отличия от tagged templates

| Концепт | Template | JSX |
|---|---|---|
| Статический текст | `<span>hi</span>` | `<span>hi</span>` |
| Реактивный текст (signal) | `${signal}` | `{signal}` |
| Реактивный thunk | `${() => expr}` | `{() => expr}` |
| Атрибут | `attr="${x}"` или `attr=${x}` | `attr={x}` |
| Boolean атрибут | `?disabled=${x}` | `disabled={x}` (boolean) |
| JS свойство | `.value=${x}` | `value={x}` (авто-роутинг для известных имён) |
| Force атрибут | (по умолчанию) | `attr:foo={x}` |
| Force свойство | `.foo=${x}` | `prop:foo={x}` |
| Native event | `@click=${fn}` | `onClick={fn}` (lowerFirst → `'click'`) |
| Custom event (`output()`) | `@itemAdded=${fn}` | `onItemAdded={fn}` (lowerFirst → `'itemAdded'`) |
| Ref | `${ref(myRef)}` / `ref=${fn}` | `ref={myRef}` / `ref={fn}` |
| Список | `${items.map(it => html\`...\`)}` | `{items.map(it => <li>...</li>)}` |

### Правило именования событий

`on<Name>` → DOM event с именем `<name>` с lowercase первой буквой.

- `onClick` → `'click'`
- `onMouseDown` → `'mouseDown'` (native — `'mousedown'` lowercase; для multi-word нативных пишите `onmousedown` напрямую)
- `onItemAdded` → `'itemAdded'` — совпадает с именем поля `output()` (с v0.x kebab-конверсии нет, см. [`output()`](/ru/core/components/#outputs))

### Smart routing пропсов

В JSX нет отдельных `attr:` / `.prop:` префиксов как в tagged templates. Flint роутит каждый prop по таблице:

1. `ref` — ref handler.
2. `onXxx` — event listener.
3. `attr:foo` / `prop:foo` — escape hatches, override всего остального.
4. Custom Element (тег с дефисом) — по умолчанию **property** (Web Components ожидают rich values через properties).
5. Стандартный HTML:
   - `value`, `checked`, `selected`, `innerHTML` и т.д. → **property** (источник правды для live state)
   - `disabled`, `hidden`, `readonly` и т.д. → **boolean attribute** (`el.toggleAttribute`)
   - всё остальное → **attribute** (`setAttribute`)

Когда эвристика не подходит — используйте `attr:foo={x}` или `prop:foo={x}` явно.

## Смешивание JSX и tagged templates

Оба формы взаимозаменяемы в одном проекте, даже в одном компоненте:

```tsx
@Component({ selector: 'mixed-example', shadow: 'none' })
class Mixed extends FlintElement {
  render() {
    return (
      <section>
        {/* JSX-узел содержащий tagged template */}
        {html`<header>${this.title}</header>`}
        <my-card />
      </section>
    );
  }
}
```

Внутри tagged templates JSX-выражения в `${}` слотах рендерятся через тот же materializer:

```ts
html`<div>${jsx('strong', { children: 'JSX внутри template' })}</div>`
```

## Ограничения текущей MVP

- **Нет keyed list reconciliation для JSX-массивов** — `items.map(it => <li>{it.name}</li>)` работает, но при reorder'ах DOM-узлы пересоздаются. Используйте tagged template с `key=${it.id}` если порядок важен для анимаций или сохранения фокуса.
- **Dev-валидация против `imports: [...]`** работает только для tagged templates — JSX-children статически не анализируются против списка `imports`. Опечатки в имени тега всё равно упадут в runtime (Custom Element не upgrade'нется).
- **TypeScript excess-property проверки ослаблены** index signatures (`data-*` / `attr:*` / `prop:*`) на `HTMLAttributes`. Неправильные имена props на intrinsic элементах могут проскользнуть мимо компилятора. Позже ужесточим.
- **Нет SVG/MathML типов из коробки.** Зарегистрируйте вручную в своём `.d.ts` если нужно:
  ```ts
  declare module '@flint/core/jsx-runtime' {
    interface CustomElements {
      'svg': SVGSVGElement;
      'path': SVGPathElement;
    }
  }
  ```

## Пример приложения

Минимальный рабочий JSX-пример лежит в `examples/jsx-counter/` в репозитории фреймворка:
- `src/counter.tsx` — JSX-компонент с `input()`, `output()`, signal и обработчиками
- `src/app.tsx` — композирует два counter'а
- `package.json` показывает build-команду + вызов codegen
