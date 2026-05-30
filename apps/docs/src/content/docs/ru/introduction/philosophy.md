---
title: Философия
description: Принципы дизайна Flint.
---

Flint строится на шести принципах. Когда возникает выбор — мы предпочитаем вариант, согласующийся с ними.

## 1. Стандарты вместо абстракций

Если платформа уже что-то умеет хорошо — не переизобретаем.

- Компоненты — **подклассы `HTMLElement`**. Lifecycle подключения/отключения — браузерный
- Шаблоны используют **парсинг `<template>`** — быстро и предсказуемо
- Свойства — **обычные поля класса**, без proxy-слоя
- JSX компилируется в стандартные `jsx()` фабрики (как у React) — никакого VDOM, никаких custom runtime'ов
- Декораторы — **Stage-3 TC39**, не Stage-2 legacy
- Роутер обёртка над **History API**, без своего state-machine для URL
- Формы обёртка над **событиями `HTMLFormElement`** — `input`, `change`, `submit` и так хороши
- Reorder в reconciler'е использует **`Node.moveBefore`** (Chromium 133+) — Custom Elements не дёргаются disconnect/connect

Выгода: если вы знаете веб-платформу — 70% Flint вы уже знаете.

## 2. Один реактивный примитив

В других фреймворках 5–10 хуков для управления состоянием:
`useState`, `useReducer`, `useRef`, `useMemo`, `useCallback`, `useDeferredValue`…

В Flint — **один**: `signal`. Остальное строится из него:
- `derived` — это `signal`, значение которого вычисляется (опционально с `equals` для skip-on-no-op)
- `effect` — это функция, перезапускающаяся при изменении сигналов (возвращает cleanup, тоже идиоматично)
- `resource` — это два сигнала (`data`, `error`), завёрнутые в fetcher с AbortController
- `store` — это коллекция сигналов на Proxy для mutation-стиля без potери реактивности

Значит: понимаете `signal` — понимаете реактивную систему целиком.

## 3. Билд опционален

Фреймворк, который можно вставить в `<script type="module">`, — это фреймворк, который можно показать в твите.

Flint работает **без сборщика** через tagged templates (`html\`\`` — это просто JavaScript). Vite добавляйте когда хотите HMR, JSX, или эргономику TypeScript — но не потому, что фреймворк требует.

JSX и templates — **равноправные front-end'ы** одного reactive runtime. Можно смешивать в одном компоненте, в одном файле, в одном проекте.

## 4. Точечно, а не крупно

Когда меняется `count`, обновляется только текстовый узел, отображающий `count`. Не родительский компонент. Не его дети. Не соседи.

Значит:
- **`key` нужен только если рендерите список равных** — иначе reconciler сам разберётся
- **`memo` / `useMemo` не нужны** чтобы пропускать ререндеры — ререндеров нет
- **Custom equality на `derived`** доступна когда упрощённый Object.is пропускает no-op обновления
- Производительность предсказуема: каждое изменение сигнала — O(подписчиков)

## 5. Иерархический DI — это фича

Большинство React-приложений либо прокидывают пропсы через 8 слоёв, либо суют всё в Zustand / Redux. У Flint **dependency injection** из коробки:

- У каждого компонента свой `Injector`
- `inject(Service)` идёт вверх по родителям
- Провайдеры можно скопить на поддерево
- Cleanup происходит автоматически при unmount
- `store()` для shared state без DI — экспортируете модуль, импортируете где надо

Этого хватает для большинства задач «общего состояния» без глобального Redux-store'а.

## 6. Честные типы

Flint написан под строгим TypeScript:
- `verbatimModuleSyntax` — `import type` обязателен для type-импортов
- `exactOptionalPropertyTypes` — `undefined ≠ отсутствие`
- `noUncheckedIndexedAccess` — `arr[i]` это `T | undefined`
- `noImplicitOverride` — обязательное ключевое слово `override`
- `input.required<T>()` — **compile-error** если prop не передан в JSX
- Полная типизация HTML / SVG атрибутов, custom event'ов от `output()`, refs

Итог: типы пессимистичны. Если TypeScript говорит «работает» — значит работает.

## Чего сознательно нет

- ❌ **Virtual DOM** — точечные обновления через сигналы быстрее и предсказуемее
- ❌ **Глобальных store'ов по умолчанию** — есть DI и явный `store()`-export паттерн
- ❌ **Concurrent mode / time slicing** — простой microtask-batching покрывает реальные кейсы
- ❌ **Function components** — компоненты это Custom Elements; контрол-флоу (`<Show>` / `<For>`) допускает функции для специфичной задачи через branded symbol
- ❌ **HoC / render props в классическом смысле** — signals + DI + control-flow components покрывают эти кейсы
- ⏳ **Server Components** — на roadmap'е, но не выпущено
- ⏳ **Suspense** — `resource()` + thunk pattern сейчас, declarative `<Suspense>` потом
