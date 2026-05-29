---
title: '@flint/vite'
description: Vite-плагин для Flint — auto-config JSX, codegen на сохранение, full reload при изменении @Component.
---

`@flint/vite` — рекомендуемый dev-стек для Flint-проектов. Один вызов плагина настраивает всё:

- **JSX runtime** автоматически (`jsxImportSource: '@flint/core'` — никакого ручного tsconfig)
- **SWC** заменяет встроенный esbuild для `.ts`/`.tsx` — esbuild не поддерживает TC39 Stage-3 декораторы которые использует Flint
- **`@flint/jsx-codegen`** работает сам: на `vite build` (один раз) и на `vite dev` (watch)
- **TypeScript type-check** в фоне через `vite-plugin-checker` — ошибки появляются в browser overlay И в терминале по мере набора
- **Full-page reload** при изменении файлов с `@Component` (Tier-1 HMR — см. ниже)
- **Стандартный Vite HMR** для всего остального (сервисы, signals, utils, stores)
- Error overlay, source maps, быстрый cold start — всё из Vite

```bash
pnpm add -D @flint/vite vite
```

## Настройка

`vite.config.ts`:

```ts
import { defineConfig } from 'vite';
import { flint } from '@flint/vite';

export default defineConfig({
  plugins: [flint()],
});
```

`package.json`:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  }
}
```

Всё. `pnpm dev` открывает dev server с HMR + codegen watch. `pnpm build` собирает production bundle в `dist/`.

## Что делает плагин

### 1. JSX runtime auto-config

Добавляет `esbuild.jsx = 'automatic'` и `esbuild.jsxImportSource = '@flint/core'` в ваш Vite config. Встроенный esbuild Vite это подхватывает — не нужна отдельная tsconfig-настройка (ваш `tsconfig.json` нужен только для редактора).

Если пишете tsx — этого достаточно. Tagged templates (`html\`...\``) работают без extra-настройки.

### 2. Codegen типов для Custom Elements

`@flint/jsx-codegen` сканирует `src/` на `@Component({ selector: 'x-y' })` декораторы и пишет `src/flint-jsx.d.ts` регистрируя каждый класс в JSX `CustomElements` registry. Результат: `<my-card price={5} />` проверяется против `input`/`output` полей `MyCard`.

Плагин запускает codegen в двух местах:
- **`vite build`** — один раз, на config-resolution, перед бандлингом.
- **`vite dev`** — один раз на старте сервера, затем watch'ит `src/` и регенерирует (debounce 120ms) при изменении `.ts`/`.tsx`.

### 3. Стратегия reload

Тут Web Components встречают HMR — см. [Почему full reload](#почему-full-reload).

**Файлы с `@Component`:** плагин шлёт `{ type: 'full-reload' }` через WS Vite — страница перезагружается. State теряется.

**Файлы без `@Component`** (сервисы, signals, stores): стандартный Vite HMR. Модуль hot-swap'ится, signal-подписки переживают замену (signals — runtime-объекты, не identity класса), state живёт.

Это значит: если держите бизнес-логику (signals, сервисы, derived) **снаружи** компонентов, получите настоящий preserved-state HMR для неё. Изменения компонентов триггерят reload, но это обычно мелкие visual-правки.

## Опции

```ts
flint({
  jsxCodegen: true,                                  // по умолчанию
  // jsxCodegen: false,                              // отключить codegen
  // jsxCodegen: {
  //   src: 'src',                                   // dir для сканирования
  //   out: 'src/flint-jsx.d.ts',                    // output файл
  //   module: '@flint/core/jsx-runtime',            // module для augment
  // },

  reloadOnComponentChange: true,                     // default — Tier-1 HMR
  // reloadOnComponentChange: false,                 // отдать Vite default HMR
                                                     // (упадёт на already-defined
                                                     // custom elements — для дебага)

  typecheck: true,                                   // default — tsc --noEmit в фоне
  // typecheck: false,                               // отключить browser overlay (IDE всё равно показывает)
  // typecheck: {
  //   tsconfigPath: 'tsconfig.app.json',            // альтернативный tsconfig
  //   overlay: false,                               // только в терминале
  // },
});
```

### Цикл обратной связи type-check

`vite-plugin-checker` запускает `tsc --noEmit` в worker. Cold start добавляет ~1-2с
к `vite dev`. Дальше каждое сохранение триггерит incremental re-check (обычно <500ms)
и любая ошибка появляется как:

- Красный overlay в браузере (clickable, открывает файл в редакторе)
- Красный diagnostic в Vite-терминале

Это ловит проблемы которые SWC transform намеренно пропускает — отсутствие
required `input.required<T>()` props, неправильные типы, неизвестные intrinsic
теги. **Видишь ошибку до того как переключишься в браузер.**

Отключить через `typecheck: false` если предпочитаешь полагаться только на
TypeScript-интеграцию IDE (SWC transform не делает type-check; только strip типов).

## Почему full reload?

Custom Elements registry — singleton: `customElements.define('my-card', X)` срабатывает ровно один раз. Повторный `define` того же тега бросает `NotSupportedError`. Браузер намеренно фиксирует tag→class mapping на весь lifetime документа.

Из-за этого «настоящий» HMR для `@Component` сложен:
- Нельзя redefine класс не нарушая spec.
- Нельзя безопасно мутировать prototype — Flint-компоненты используют private fields (`#count = signal(0)`) которые per-instance, не per-class.
- Нельзя заменять existing DOM-узлы без потери parent state и event listeners.

Три обходных пути существуют (tag versioning, scoped registries, wrapper-компоненты) — все добавляют framework-сложность. **Tier 1 — full page reload — честно и работает сегодня**. Обычно <500ms с Vite pre-bundled deps.

Будущие релизы могут добавить Tier-2 через [Scoped Custom Element Registries](https://github.com/WICG/webcomponents/blob/main/proposals/Scoped-Custom-Element-Registries.md) polyfill для частичного HMR (новые instances получают new class, старые остаются со старым). Не в immediate roadmap.

## Пример

`examples/jsx-counter/` в репозитории фреймворка — минимальный работающий setup:

```
examples/jsx-counter/
├── package.json       # vite + @flint/vite + @flint/core
├── vite.config.ts     # один вызов плагина
├── index.html         # стандартный Vite entry
└── src/
    ├── counter.tsx    # @Component MyCounter
    ├── app.tsx        # @Component JsxCounterApp композирует counter'ы
    ├── main.tsx       # bootstrap(JsxCounterApp)
    └── flint-jsx.d.ts # сгенерирован плагином — не редактировать
```

`pnpm dev` из этой папки откроет http://localhost:5180. Правьте `counter.tsx` — браузер автоматически перезагружается.
