---
title: Roadmap — лёгкий фронтенд-фреймворк
date: 2026-04-26
status: approved (high-level vision); per-stage specs to follow
---

# Roadmap: фреймворк Flint

**Имя проекта:** Flint. Кремень, высекающий искру — метафора для фреймворка, в ядре которого сигналы как реактивный примитив. npm scope: `@flint/*`.

Высокоуровневое видение проекта. Каждый этап получает собственный детальный спек перед стартом реализации.

## Мотивация и цель

Существующие лёгкие фреймворки (Solid, VanJS, Preact, Lit) уже хорошо покрывают нишу «маленький бандл». Свободная ниша — **простота ментальной модели**: минимум концепций, всё прозрачно, ничего не нужно помнить про deps arrays, refs vs state, lifecycle hooks, memoization.

Целевой пользователь — разработчик, для которого «лёгкий» означает не столько килобайты, сколько небольшое количество абстракций, которые надо держать в голове.

## Архитектура и позиционирование

**Lit-вдохновлённая архитектура с тремя осознанными отличиями.** Внешне фреймворк выглядит как Lit (класс-компонент над Web Components, Shadow DOM, теговые литералы), что даёт быстрый онбординг для разработчиков из этой экосистемы. Уникальность — в трёх местах:

- **#1. Сигналы как реактивная модель первого класса.** Не отдельный пакет (как `@lit-labs/signals`), а ядро. Шаблоны мелкозернисто реактивны, никаких ручных `requestUpdate()`.
- ~~**#2. Без декораторов.**~~ **Stage-3 decorators для component shell, без декораторов на поля.** `@Component({selector, ...})` декорирует класс, регистрируя Custom Element. Поля при этом — обычные свойства, инициализированные `signal()`/`input()`/`output()`/`inject()`. Этот differentiator переопределён в Stage 4 (2026-05-05) в пользу Angular-style DX. См. `docs/superpowers/specs/2026-05-05-stage-4-angular-syntax-design.md`. Без `experimentalDecorators` — используем нативные Stage-3 decorators (TypeScript ≥ 5.0).
- **#4. Автоматический reflection без ручной конфигурации.** Public-поле = атрибут, private (`#`) = внутренний стейт. Имя property ↔ имя атрибута выводится по конвенции (camelCase ↔ kebab-case). Тип — из начального значения сигнала.

Дополнительно (в более поздних этапах): встроенный `resource()` (Этап 5) и store-pattern (Этап 2) — без внешних пакетов.

## Сквозные принципы (фиксируются для всего проекта)

- **Один реактивный примитив — `signal`.** `derived` и эффекты выводятся из него. Никаких `ref` vs `reactive`, deps arrays, lifecycle hooks как отдельных API.
- **Класс-компонент над Web Components.** Каждый компонент — Custom Element. Shadow DOM по умолчанию.
- **Tagged templates вместо JSX.** `` html`...` `` — валидный ES-литерал, без компилятора, без JSX-трансформации.
- **Минимальный публичный lifecycle.** `render()`, `onMount()`, `onUnmount()`, плюс `this.effect()` — и всё. Никаких `firstUpdated`, `willUpdate`, `shouldUpdate` и т. п.
- **Cleanup неявный.** Подписки и эффекты привязаны к жизни компонента / DOM-узла, который их породил. Удаление → автоматическая отписка.
- **TypeScript-first, без декораторов.** Типы ведут пользователя; типичный код пишется без `as any` и без `@property`-подобных конструкций.
- **ESM-only, современные браузеры.** Никакого транспила в ES5. Целевая база — последние 2 версии Chrome/Firefox/Safari/Edge.
- **Каждый этап независимо полезен.** Core работает без stdlib, stdlib без роутера и т. д. Никаких циклических зависимостей.
- **Каждый этап завершается рабочим примером приложения.** Без работающего примера этап считается незавершённым.
- **Бюджет размера** проверяется в CI на каждом этапе.

## Этап 1: Core ← старт

**Цель:** минимально жизнеспособный реактивный рантайм на классах-Custom Elements, на котором можно собрать TodoMVC прямо в браузере без сборщика.

**В составе (поверхность API):**
- `signal(initial)` — реактивная ячейка с `.value` для чтения/записи.
- `derived(fn)` — производное значение, авто-отслеживание зависимостей.
- `` html`...` `` — теговый литерал, возвращающий DOM-узлы. Auto-detect: сигнал → подписка, функция → реактивный thunk, примитив → статика.
- `` css`...` `` — теговый литерал стилей, шарится через `adoptedStyleSheets`.
- Базовый класс `Component extends HTMLElement` с публичным lifecycle: `render()`, `onMount()`, `onUnmount()`.
- `this.effect(fn)` — реактивный эффект, привязанный к жизни компонента.
- Конвенция property/атрибут: public-поле `count = signal(0)` → reflected атрибут `count`; private `#x = signal(...)` → не reflected.
- Префиксы шаблона: `attr=`, `?bool=`, `.prop=`, `@event=`.
- Списки через `.map()` + магический атрибут `key=`; keyed-реконсилиация.
- Условия через JS-выражения: `${() => cond ? html\`...\` : null}`.
- `define(Class)` + `static tagName` для регистрации Custom Element.

**Бюджет:** ≤ 7 КБ min+gzip (увеличено относительно первоначальных 5 КБ из-за базы Web Components: Shadow DOM init, `adoptedStyleSheets`, attribute observation, наследование от `HTMLElement`).
**Distribution:** монорепо, npm-пакет `@flint/core`, ESM CDN (`<script type="module">` работает напрямую).
**Не входит:** refs, context, явный батчинг, store, async/resource, роутинг, SSR, `<For>`/`<Show>` хелперы.
**Пример приложения:** TodoMVC в одном HTML-файле, без сборки, использующий минимум ≥ 5 компонентов и keyed-список.
**Критерий готовности:** пример проходит набор тестов реактивности и реконсилиации; бандл укладывается в бюджет; работает в свежих Chrome/Firefox/Safari без полифилов.

## Этап 2: Standard library

**Цель:** убрать необходимость писать руками типовые паттерны, которые иначе каждый юзер изобретёт сам.

**В составе:**
- `<For>` — keyed list helper с эффективной реконсилиацией.
- `<Show>` — условный рендер с lazy-инициализацией.
- `ref()` — реактивная ссылка на DOM-узел.
- `context()` / `provide()` — DI без prop drilling.
- `batch(fn)` — явный батчинг для случаев, где автоматического недостаточно.
- `untrack(fn)` — чтение без подписки.
- `store(obj)` — реактивный объект с глубокой реактивностью (поверх сигналов).

**Бюджет:** +3 КБ (итого ≤ 8 КБ для core+stdlib).
**Пример приложения:** небольшой dashboard, использующий `<For>`, `<Show>`, контекст, store.
**Критерий готовности:** типовое SPA не требует написания пользовательских реактивных хелперов.

**Статус:** ✅ Завершён 2026-04-27. См. `docs/superpowers/specs/2026-04-27-stage-2-design.md`. **Не вошли (отложены с обоснованием):** `<For>` (Stage 5 для async-данных), `<Show>` (тернарник в JS покрывает кейс), `store()` (нарушает «прозрачность сигналов»), `batch()` (auto-batching через microtask + Set уже даёт N→1 для эффектов).

## Этап 3: Router

**Цель:** клиентский роутинг с тем же духом простоты.

**В составе:**
- Конфигурационный API (не file-based — это потребовало бы билда).
- Вложенные роуты.
- Реактивные параметры пути и query.
- Lazy-роуты через dynamic `import()`.
- History-based navigation (`pushState`, `popstate`).

**Бюджет:** +3 КБ.
**Пример приложения:** многостраничное SPA (например, мини-блог с index, post, about) с deep linking и lazy-загрузкой страниц.
**Открытый вопрос (решаем в спеке этапа):** нужен ли API навигационных гардов в v1 (предположительно нет — выводится из эффектов).
**Критерий готовности:** пример корректно обрабатывает back/forward, deep linking, lazy-загрузку.

**Статус:** ✅ Завершён 2026-04-27. См. `docs/superpowers/specs/2026-04-27-stage-3-router-design.md`. Бюджет обновлён с +3 КБ на ≤ 4 КБ для покрытия полного набора (view transitions, scroll restoration, guards, `<router-link>`, 404). Фактический размер: **2.71 КБ**.

## Этап 4: Angular-style component syntax

**Цель:** привести внешний API компонента к Angular-19 по ощущению, сохранив реактивный движок Stage 1+2.

**В составе:**
- `@Component({ selector, styles, shadow })` — class decorator (Stage-3 native).
- `input<T>()` / `input.required<T>()` — read-only сигналы для входящих props.
- `output<T>()` — типизированные эмиттеры событий.
- `inject<T>(token)` + `provideRoot()` — root-level DI.
- `OnMount` / `OnUnmount` — interface-driven lifecycle.
- Базовый класс `FlintElement` (был `Component` — переименован, чтобы `Component` стал именем декоратора).
- `RouterService` через `inject()` вместо контекстных токенов.

**Бюджет:** `@flint/core` ≤ 6.5 КБ (был 5.5 КБ из Stage 2); `@flint/router` ≤ 4 КБ (без изменений).
**Фактически:** `@flint/core` 5.82 КБ, `@flint/router` 3.80 КБ.

**Архитектурное замечание.** Этап **отменяет differentiator «без декораторов»** (см. выше). Сознательный компромисс в пользу Angular-style DX. Оставшиеся differentiator-ы:
- Сигналы как реактивная модель первого класса (без отдельного пакета).
- Автоматический reflection без ручной конфигурации (на основе `input()` декларации).

**Пример приложения:** TodoMVC и Blog мигрированы на новый синтаксис.
**Статус:** ✅ Завершён 2026-05-06. См. `docs/superpowers/specs/2026-05-05-stage-4-angular-syntax-design.md`.

## Этап 5: Hierarchical DI (Angular 17+ style)

**Цель:** заменить flat `inject()` на иерархический injector tree; убрать `context()/provide()/useContext()` в пользу единого механизма DI.

**В составе:**
- `@Component({ providers: [...] })` — provider override на уровне компонента/субдерева.
- `inject<T>(token, options?)` — резолвит вверх по injector chain; поддерживает `optional`, `skipSelf`.
- `InjectionToken<T>(name, { providedIn:'root', factory })` — root-default-factory токен.
- Provider configs: shorthand `Class`, `useClass`, `useValue`, `useFactory`, `useExisting`.
- Класс `Injector` (parent ref + cache + cycle detection); глобальный `currentInjector` стек.

**Удалено:**
- `context()`, `useContext()`, `provide()` — единый механизм DI.
- `CTX_SIGNAL` symbol, `ContextToken` тип, файл `context.ts`.

**Бюджет:** `@flint/core` ≤ 8 КБ (фактически 5.72 КБ — Stage 5 даже уменьшил размер за счёт удаления context-broadcast).

**Не входит в v1:** multi-providers (`multi: true`), viewProviders, `forwardRef`, `@Inject` decorator, route-level providers. Все механически возможны позже при необходимости.

**Пример приложения:** TodoMVC (`ThemeContext` → `ThemeService` через `providers: [ThemeService]`); Blog (router `OutletDepthContext` → `OutletDepth` класс через `useFactory` + `skipSelf`).
**Статус:** ✅ Завершён 2026-05-07. См. `docs/superpowers/specs/2026-05-06-stage-5-hierarchical-di-design.md`.

## Этап 6: Forms (`@flint/forms`)

**Цель:** библиотека для форм уровня сложности `<checkout>` приложения — Angular-style FormControl/FormGroup/FormArray поверх Flint-сигналов с Valibot для валидации.

**В составе:**
- `FormControl<T>`, `FormGroup<T>`, `FormArray<T>` — иерархия классов с реактивным состоянием (value/error/touched/dirty/valid/pending).
- Factories `createForm`, `control`, `group`, `array` — TS-friendly декларация.
- Cross-field валидаторы на уровне группы (распределяют ошибки по child-контролам).
- Async-валидаторы с debounce + token-cancellation для stale results.
- `form.handleSubmit(handler)` — markAllTouched + await pending + run handler. `submitting` signal.
- Опциональный `<form-field>` хелпер компонент: автоматический binding slotted `<input>` к `FormControl` через MutationObserver.
- Valibot integration через `valibotToValidator(schema)` (Valibot — peer dep, не bundled).

**Бюджет:** `@flint/forms` ≤ 6 КБ gzip. Фактически: **3.57 КБ**.

**Не входит в v1:** `updateOn: 'blur'/'submit'` (только `'change'`), file-upload helpers, server-side ARIA wiring, async cross-field validators между FormGroup'ами.

**Пример приложения:** `examples/shop/checkout-page.ts` мигрирован — 9 ручных signals + ручной `#validate` regex-метод стали одной декларацией `createForm({ customer: group({...}), delivery: group({...}) })` с per-field Valibot pipes. Pickup vs courier flow реализован через conditional `disable()`/`enable()` адресных контролов.

**Статус:** ✅ Завершён 2026-05-07. См. `docs/superpowers/specs/2026-05-07-stage-6-forms-design.md`.

## Этап 7: Persistence + extra signal helpers (`@flint/store`)

**Цель:** убрать из приложения boilerplate вокруг локального хранения состояния и async-данных, не требующих полноценного `resource()`.

**В составе (предварительно — финальный объём в спеке этапа):**
- `persisted(signal, { storage: 'local' | 'session', key, version?, serialize?, deserialize? })` — обёртка, синхронизирующая сигнал с `localStorage`/`sessionStorage`. Версионирование на случай миграции схемы.
- `derivedAsync(fetcher)` — облегчённая версия `resource()` для дешёвых случаев: только `value` + `loading`, без `error` и `AbortSignal`. Полезен, когда не нужны все три сигнала.
- `history(signal, { limit? })` — undo/redo стек поверх произвольного сигнала: `.canUndo`, `.canRedo`, `.undo()`, `.redo()`.
- (опционально) Многотабовая синхронизация persisted сигналов через `BroadcastChannel`. Решение в спеке этапа.

**Бюджет:** `@flint/store` ≤ 2 КБ gzip.

**Не входит:** мигратор/нормализатор для глубоких структур (это уже Redux-like, не нужно), серверная синхронизация (это `resource`), schema-validation (для этого есть Valibot).

**Пример приложения:** в `examples/shop` корзина и недавние просмотры переезжают на `persisted()`, текущий ad-hoc кэш через сервисы упрощается. История фильтров каталога — `history()` для кнопок «Назад/Вперёд по фильтрам».

**Зависит от:** Этапа 1 (Core).

## Этап 8: Testing utilities (`@flint/testing`)

**Цель:** сократить boilerplate в unit-тестах компонентов и сервисов; сделать тесты framework-проектов читаемыми и быстрыми.

**В составе (предварительно):**
- `mount(Component, { props?, providers? })` → handle с `el`, `unmount()`, `update(props)`. Под капотом — happy-dom-friendly customElements register + connect/disconnect.
- `flushEffects()` — детерминированно драйнит микротаски-очередь сигналов и `resource`-промисов, чтобы тесты не использовали свои `await tick(); await tick(); ...`.
- `mockSignal<T>(initial)` → сигнал с дополнительными `.spy()` для подсчёта подписок и записей.
- `provideMock(token, instance)` — DI-удобство в тестах без бойлерплейта вокруг `Injector`.
- (опционально) Snapshot-хелпер для `TemplateResult` — но без замаха на полноценный jest-snapshot.

**Бюджет:** `@flint/testing` ≤ 3 КБ (dev-only, в production-бандл не идёт — только peer-dep).

**Не входит:** e2e-driver (это `playwright`), визуальное regression-тестирование, моки сети (использовать `msw` или `vitest`-моки).

**Пример приложения:** перевод нескольких текущих core/forms/router тестов на `mount()`/`flushEffects()` с разрешением читаемости. Внешний пример — мини-репо с шаблонным проектом и готовыми тестами для shop-компонентов.

**Зависит от:** Этапа 1 (Core); полезно сочетается с Этапом 5 (Hierarchical DI) для `provideMock`.

## Этап 9: Animations + transitions (`@flint/animations`)

**Цель:** дать декларативные примитивы поверх Web Animations API + автоматический FLIP для списков, не теряя «без сборки».

**В составе (предварительно):**
- `animate(el, keyframes, options?)` — обёртка вокруг `Element.animate()`. `options` принимает либо число (как `duration` мс), либо полный `KeyframeAnimationOptions`.
- `<flint-transition>` — компонент с `.show=${bool}` входом. Запускает `.enter` keyframes при появлении и `.leave` keyframes перед удалением; контент остаётся в DOM до окончания leave-анимации.
- `flipList(container, list: Signal<T[]>, keyFn, options?)` — автоматический FLIP при изменении сигнала-списка. Снимает позиции синхронно перед реконсиле, через RAF применяет инверсные transform'ы и анимирует к identity.

**Бюджет:** `@flint/animations` ≤ 3 КБ gzip.

**Не входит:** spring-физика, gesture-driven interactions, scroll-linked animations, presets-библиотека (fadeIn/slideUp etc — пользователь пишет свои keyframes).

**Пример приложения:** в `examples/shop` сетка каталога анимирует переупорядочивание при смене фильтра/сортировки через `flipList`. `<flint-transition>` обрамляет cart-drawer и feedback-уведомления.

**Зависит от:** Этапа 1 (Core); параллелен 7 и 8.

## Этап 10: SSR + гидрация

**Цель:** серверный рендеринг и mount на готовый HTML.

**Компромисс по «без сборки»:** ограничение ослабевает для серверной части. Браузерный код по-прежнему может работать без билда; для production-сборки клиент скорее всего пройдёт через esbuild/rolldown — финальное решение в спеке этапа.

**В составе:**
- `renderToString(component)` — синхронный SSR.
- `hydrate(root, component)` — mount на существующий DOM без перерендера.
- Сериализация стейта сервер→клиент.
- Single source of truth: тот же код компонента работает на обеих сторонах.

**Открытые вопросы (решаем в спеке этапа):**
- Полная гидрация vs селективная (islands) vs resumability (Qwik-like)?
- Как переживают сигналы переход от сервера к клиенту?

**Пример приложения:** SSR-блог с гидрацией интерактивных элементов (поиск, лайки).
**Критерий готовности:** SSR-страница становится интерактивной без визуального flicker и без двойного рендера.

## Этап 11: Streaming + async data layer

**Цель:** прогрессивный рендеринг и работа с асинхронными данными как с реактивными значениями.

**В составе:**
- `resource(fetcher)` — асинхронный сигнал со встроенными состояниями `loading` / `error` / `data`.
- `renderToStream(component)` — потоковый SSR с поддержкой Suspense-границ.
- Suspense-аналог — точка остановки, ниже которой стримится плейсхолдер.

**Зависит от:** Этапа 10 (SSR). `resource()` уже реализован в Core частично; на этапе 11 он расширяется Suspense-границами и интеграцией с потоковым SSR.
**Пример приложения:** товарная страница с медленным API: шапка моментально, список рекомендаций по мере готовности.
**Критерий готовности:** пример отдаётся пользователю как корректный HTTP-стрим, без race-conditions при гидрации поздних чанков.

## Этап 12: Dev tooling

**Цель:** отладка не должна быть болезненнее, чем в зрелых фреймворках.

**В составе:**
- DevTools-расширение для браузера: дерево компонентов, граф сигналов, time-travel изменений.
- HMR — только если на этом этапе уже есть dev-сервер (зависит от решений на этапе 10).
- Расширенные dev-only варнинги и трассировки.

**Пример приложения:** показательное приложение с намеренно нетривиальным реактивным графом, на котором демонстрируется работа devtools.
**Критерий готовности:** реактивный баг диагностируется за минуты, а не часы; demo фиксирует базовый сценарий отладки.

## Зависимости между этапами

```
1 (Core) ──► 2 (stdlib) ──► 3 (Router) ──► 4 (Angular-syntax) ──► 5 (Hierarchical DI) ──► 6 (Forms)
              │
              ├──► 7 (Store)         (parallelizable; depends only on Core)
              ├──► 8 (Testing)        (parallelizable; depends only on Core)
              ├──► 9 (Animations)    (parallelizable; depends only on Core)
              └──► 10 (SSR) ──► 11 (Streaming)
                        │
                        └──► 12 (DevTools)
```

Этапы 3, 7, 8, 9 и 10 параллелизуемы после Этапа 2. Этап 4 переписывает component-facing API из 1+2+3. Этап 5 заменяет context-механизм из этапа 2 на hierarchical DI. Этапы 6–9 — отдельные stdlib-style пакеты (`@flint/forms`, `@flint/store`, `@flint/testing`, `@flint/animations`), ни один не блокирует SSR.

## Открытые вопросы на уровне всего проекта

- **Лицензия.** MIT по умолчанию, если явно не возражаем.
- **Структура репозитория** — монорепо (зафиксировано в спеке Этапа 1).
- **Целевая среда тестов и CI** — зафиксировано в спеке Этапа 1.

## Что дальше

Этот roadmap фиксирует видение. Дальнейшая работа идёт по циклам:
1. Brainstorm детального спека текущего этапа.
2. Спек коммитится в `docs/superpowers/specs/`.
3. Пишется план реализации (`docs/superpowers/plans/`).
4. План исполняется.
5. Этап завершён → переходим к следующему.

Этап 1 (Core) находится в фазе «спек» — см. `docs/superpowers/specs/2026-04-26-stage-1-core-design.md`.
