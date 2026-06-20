---
title: Зачем нужен Flint
description: Какие задачи решает Flint и кому он подходит.
---

Flint — это фронтенд-фреймворк построенный на трёх ставках:

1. **Сигналы лучше виртуального DOM.** Точечная реактивность (`signal` → `derived` → `effect`) обновляет именно тот DOM, который изменился. Без diffing'а, без эвристик планировщика, без `useMemo`, без dependency-массивов.
2. **Функциональные компоненты по умолчанию.** Компонент — это обычная функция, которая выполняется один раз и возвращает JSX; монтируется через `render(fn, host)` — без класса, без декоратора, без Custom Element. За слоем Custom Elements (`@flint/element`) идём только когда нужно отгрузить переиспользуемый `<my-tag>`.
3. **JSX или tagged templates — равноправный выбор.** JSX с типизированными prop'ами и автодополнением — для команд из React / Solid / Preact. Tagged templates (`html\`\``) — для прототипов и zero-build страниц. **Один и тот же reactive runtime под обоими**.

## Что включено в коробке

Core (`@flint/core`) — ~6 KB min+gzip — содержит:

- `signal`, `derived`, `effect`, `renderEffect`, `batch`, `untrack`, `createRoot`, `createSelector`
- `store` (deep reactive Proxy) и `resource()` (async с AbortController + race-safety)
- `render(fn, host)` — монтирование функционального компонента, без Custom Element
- Hierarchical DI (`inject`, `provideRoot`, `Injector`, `InjectionToken`, `forwardRef`)
- Lifecycle (`onMount`, `onCleanup`) + `effect()` с cleanup-return
- Control-flow: `<Show>`, `<For>`, `<Index>`, `<Switch>` / `<Match>` / `<Otherwise>`, `<Dynamic>`, `<ErrorBoundary>`
- `ref()` для DOM-доступа (поддерживает Signal-обёртки), `mergeProps` / `splitProps`, `children()`
- Tagged templates (`html\`\``, `css\`\``)
- JSX prop prefixes: `bind:value={signal}` (two-way), `style:--var={signal}` (reactive CSS)
- Полная типизация HTML + SVG (~50 SVG элементов с namespace propagation)
- Reconciler с `moveBefore` (Custom Elements не teardown'ятся на reorder)
- Dev warnings: missing keys, mixed keys, unregistered tags, cycle detection

Сопутствующие пакеты:

- `@flint/element` — opt-in слой Custom Elements: `@Component` (Stage-3 декоратор), класс `FlintElement`, `bootstrap` / `defineElement`, typed inputs (`input`, `input.required`), typed outputs (`output`)
- `@flint/dom-runtime` — хелперы-таргет для скомпилированного JSX; `@flint/jsx-compiler` — SWC-компилятор JSX → DOM
- `@flint/router`, `@flint/forms`, `@flint/store`, `@flint/animations` (FLIP, tween, View Transitions), `@flint/portal`, `@flint/head`, `@flint/utils`, `@flint/testing`
- `@flint/vite` — Vite-плагин: SWC для декораторов, codegen для типов Custom Elements, TypeScript overlay в браузере, full reload на изменение `@Component`
- `@flint/jsx-codegen` — генератор типов + static-time валидация JSX-тэгов против `imports: [...]`

## Кому подходит

- Командам, которым нужна **предсказуемая производительность** без оверхеда виртуального DOM
- Командам из React / Solid / Preact, которые хотят **JSX + сигналы + типы** без всего React-ского барахла
- Приложениям, которые должны **сосуществовать с не-фреймворковым кодом** — админки, плагины, встраиваемые виджеты, микрофронтенды (через Custom Elements в `@flint/element`)
- Разработчикам, ценящим **маленькую surface area** — ядро ~6 KB, и каждая публичная функция читается за вечер
- Тем, кто **уходит с тяжёлых фреймворков** и хочет мягкого приземления в стандарты

## Кому **пока не подходит**

- Командам, которым **server-side rendering нужен сегодня** — SSR на roadmap'е, но ещё не выпущен
- Проектам, опирающимся на **огромные экосистемы компонентов** вроде MUI / AntD — их можно использовать, но они не Flint-native
- Тем, кому нужен **declarative `<Suspense>`** уже сейчас — async UI пока пишется через `resource()` + thunk pattern

## В чём Flint категоричен

- **Один реактивный примитив** (`signal`) вместо трёх (`useState` + `useReducer` + `useRef`). Плюс `store` для глубокого mutation-стиля.
- **Функциональные компоненты по умолчанию** — обычные функции, монтируемые через `render()`. Custom Elements (`@flint/element`) — осознанный opt-in слой для случаев, когда нужен реальный браузерный тег.
- **Dependency injection через иерархический `Injector`** — без глобальных store'ов по умолчанию.
- **Регистрация компонентов явная** — для Custom Elements это `imports: [...]` в декораторе, никаких side-effect импортов.

## Дальше

- **[Быстрый старт](/ru/introduction/quickstart/)** — первый компонент за 5 минут
- **[Философия](/ru/introduction/philosophy/)** — принципы дизайна на одной странице
- **[Сравнение](/ru/introduction/comparison/)** — vs React, Vue, Solid, Lit
