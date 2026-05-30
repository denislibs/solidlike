---
title: Зачем нужен Flint
description: Какие задачи решает Flint и кому он подходит.
---

Flint — это фронтенд-фреймворк построенный на трёх ставках:

1. **Web Components — правильный примитив.** Custom Elements стабильны, быстры, есть в каждом современном браузере. Фреймворк, выдающий нативные элементы, интероперабелен с чем угодно — vanilla-страницами, Astro / Next / Rails, другими фреймворками и вашими же приложениями через три года.
2. **Сигналы лучше виртуального DOM.** Точечная реактивность (`signal` → `derived` → `effect`) обновляет именно тот DOM, который изменился. Без diffing'а, без эвристик планировщика, без раскопок `useMemo`.
3. **JSX или tagged templates — равноправный выбор.** JSX с типизированными prop'ами и автодополнением — для команд из React / Solid / Preact. Tagged templates (`html\`\``) — для прототипов и zero-build страниц. **Один и тот же reactive runtime под обоими**.

## Что включено в коробке

Core (`@flint/core`) — ~6 KB min+gzip — содержит:

- `signal`, `derived`, `effect`, `untrack`, `store` (deep reactive Proxy)
- Hierarchical DI (`inject`, `provideRoot`, `InjectionToken`, `forwardRef`)
- Lifecycle (`onMount`, `onUnmount`) + `effect()` с cleanup-return
- `@Component` декоратор (Stage-3), классы `FlintElement`
- Typed inputs (`input`, `input.required`), typed outputs (`output`)
- JSX runtime + tagged templates (`html\`\``, `css\`\``)
- Control-flow: `<Show>`, `<For>`, `<Switch>` / `<Match>` / `<Otherwise>`
- `<error-boundary>` для composable error containment
- `resource()` с AbortController и race-safety
- `ref()` для DOM-доступа (поддерживает Signal-обёртки)
- Reconciler с `moveBefore` (Custom Elements не teardown'ятся на reorder)
- Полная типизация HTML + SVG (~50 SVG элементов с namespace propagation)
- JSX prop prefixes: `bind:value={signal}` (two-way), `style:--var={signal}` (reactive CSS)
- Dev warnings: missing keys, mixed keys, unregistered tags, cycle detection

Сопутствующие пакеты:

- `@flint/router`, `@flint/forms`, `@flint/store`, `@flint/animations` (FLIP, tween, View Transitions), `@flint/portal`, `@flint/head`, `@flint/utils`, `@flint/testing`
- `@flint/vite` — Vite-плагин: SWC для декораторов, codegen для типов Custom Elements, TypeScript overlay в браузере, full reload на изменение `@Component`
- `@flint/jsx-codegen` — генератор типов + static-time валидация JSX-тэгов против `imports: [...]`

## Кому подходит

- Командам, которым нужна **предсказуемая производительность** без оверхеда виртуального DOM
- Командам из React / Solid / Preact, которые хотят **JSX + сигналы + типы** без всего React-ского барахла
- Приложениям, которые должны **сосуществовать с не-фреймворковым кодом** — админки, плагины, встраиваемые виджеты, микрофронтенды
- Разработчикам, ценящим **маленькую surface area** — ядро ~6 KB, и каждая публичная функция читается за вечер
- Тем, кто **уходит с тяжёлых фреймворков** и хочет мягкого приземления в стандарты

## Кому **пока не подходит**

- Командам, которым **server-side rendering нужен сегодня** — SSR на roadmap'е, но ещё не выпущен
- Проектам, опирающимся на **огромные экосистемы компонентов** вроде MUI / AntD — их можно использовать, но они не Flint-native
- Тем, кто хочет **функциональные компоненты** в React-стиле — Flint компоненты это классы (Custom Elements). Function-style контрол-флоу (`<Show>` / `<For>`) есть, но обычные компоненты — классы

## В чём Flint категоричен

- **Один реактивный примитив** (`signal`) вместо трёх (`useState` + `useReducer` + `useRef`). Плюс `store` для глубокой mutation-стиля.
- **Компоненты — классы, а не функции**, потому что lifecycle, поля и DI лучше работают именно так
- **Dependency injection через иерархический `Injector`** — без глобальных store'ов по умолчанию
- **Регистрация компонентов явная** — `imports: [...]` в декораторе, никаких side-effect импортов

## Дальше

- **[Быстрый старт](/ru/introduction/quickstart/)** — первый компонент за 5 минут
- **[Философия](/ru/introduction/philosophy/)** — принципы дизайна на одной странице
- **[Сравнение](/ru/introduction/comparison/)** — vs React, Vue, Solid, Lit
