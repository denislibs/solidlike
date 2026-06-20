---
title: Сравнение
description: Как Flint соотносится с React, Vue, Solid, Svelte, Lit.
---

Короткое и честное сравнение. По нему вы решите — Flint вам подходит или нет.

## TL;DR

| | Flint | React | Vue 3 | Solid | Svelte | Lit |
|---|---|---|---|---|---|---|
| **Реактивность** | сигналы + `store` | hooks + VDOM | сигналы + VDOM | сигналы (компилятор) | реактивные переменные (компилятор) | сигналы (lit-html) |
| **Шаблоны** | **JSX и** tagged literals | JSX | SFC | JSX (компилятор) | SFC (компилятор) | tagged literals |
| **Компоненты** | функции (+ Web Components, opt-in) | функции | SFC | функции | SFC | Web Components |
| **VDOM** | нет | да | да (по умолчанию) | нет | нет | нет |
| **Компилятор обязателен** | нет (нужен только для JSX/декораторов) | нет (рекомендуется) | да (рекомендуется) | да | да | нет |
| **Bundle (ядро)** | ~6 KB | ~45 KB | ~33 KB | ~7 KB | переменно | ~6 KB |
| **DI из коробки** | да | нет | нет | нет | нет | нет |
| **Control-flow JSX** | `<Show>` `<For>` `<Switch>` | — (thunks) | `v-if` `v-for` (template) | `<Show>` `<For>` `<Switch>` | `{#if}` `{#each}` | — (thunks) |
| **Two-way binding** | `bind:value={signal}` | controlled inputs | `v-model` | manual | `bind:value` | manual |
| **Reactive CSS vars** | `style:--var={signal}` | inline style | `:style` | inline style | inline style | manual |
| **Error boundaries** | `<error-boundary>` | `<ErrorBoundary>` (class) | `errorCaptured` | `<ErrorBoundary>` | error в `<svelte:options>` | manual |
| **SSR** | в roadmap'е | да | да | да | да | да (ограниченно) |

## vs React

**Flint понравится, если:**
- Устали от dependency-arrays `useEffect` и ментальной модели ререндеров
- Хотите **JSX + точные сигналы + хорошие типы** без VDOM-tax
- Нужна совместимость с не-React кодом (Web Components универсальны)
- Хотите крошечный bundle, не теряя DI, JSX, router, и forms

**Останетесь на React, если:**
- Нужна большая экосистема компонентов (MUI, AntD, Chakra) сегодня
- Команда уже глубоко в React
- Нужны React Native / Server Components / RSC streaming

## vs Vue 3

**Flint понравится, если:**
- Нужны сигналы без SFC-компилятора
- Хотите Web Components как итоговую единицу — Vue это эмулирует через `defineCustomElement`, Flint выдаёт **естественные** Custom Elements
- Предпочитаете DI Pinia'е для общего состояния
- JSX вместо SFC

**Останетесь на Vue, если:**
- Любите SFC и шаблоны в стиле `v-if` / `v-for`
- Зависите от экосистемы Vue (Nuxt, Pinia, VueUse)

## vs Solid

Философски ближайший родственник — оба на сигналах, без VDOM, точечные, оба с **функциональными компонентами** и `<Show>` / `<For>` / `<Switch>` в JSX.

**Flint отличается:**
- Flint **JSX и tagged templates как равноправные** — Solid только JSX
- У Flint **иерархический DI из коробки** (`inject` / `Injector`) — Solid использует context
- Flint даёт **opt-in слой Custom Elements** (`@flint/element`) для переиспользуемых `<my-tag>`-виджетов — Solid выдаёт только обычный DOM
- Flint **не требует babel-плагина** для JSX — стандартный `react-jsx` транформ плюс runtime signal getters, либо опциональный SWC-компилятор (`@flint/jsx-compiler`) для Solid-grade DOM-таргета

**Solid выигрывает** зрелым компилятором и экосистемой.
**Flint выигрывает** в двойном синтаксисе (JSX + templates), встроенном DI и опциональном выводе в Web Components.

## vs Svelte

**Flint понравится, если:**
- Не хотите завязываться на компилятор магических `$:` реактивностей
- Нужны веб-стандарты (custom elements) на выходе
- Предпочитаете DI Svelte-сторам

**Останетесь на Svelte, если:**
- Нравится SFC + `$:` реактивные декларации
- Хотите fullstack-историю SvelteKit
- Svelte 5 runes вас вполне устраивают

## vs Lit

Ближайший по **механике** — tagged template literals, custom-элементы, прямые DOM-обновления.

**Flint отличается:**
- **Сигналы и `store`** vs `@property` + ручной `requestUpdate()` у Lit
- **JSX как полноценная альтернатива** templates — у Lit только tagged templates
- **Встроенный DI** — Lit требует `@lit/context` отдельно
- **Встроенные router / forms / store / animations** — Lit это только шаблонизатор
- **Control-flow components** (`<Show>` / `<For>` / `<Switch>`), `<error-boundary>`, `bind:`, `style:` — всего этого в Lit нет
- **TypeScript-first** — codegen генерит типы Custom Elements для JSX

Если вам и без того хорошо с Lit и стек не нужен — оставайтесь на Lit. Если нужны сигналы + JSX + DI + стек — Flint.

## Честные слабости

- **Пока нет SSR.** SEO-критичные сайты подождите или используйте Astro для статической оболочки + Flint islands.
- **Меньшее сообщество** чем у React / Vue. Ответов на StackOverflow будет мало.
- **Нет declarative `<Suspense>`** — async UI пишется через `resource()` + thunk pattern, что менее sugary.
- **`moveBefore`-оптимизация работает в Chromium 133+ и Safari TP** — на старых браузерах keyed reorder Custom Elements'ов делает teardown+remount. Безопасно (FLIP-анимация защищена `#hasEntered` guard'ом), но дороже.
