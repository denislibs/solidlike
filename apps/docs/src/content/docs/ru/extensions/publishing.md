---
title: Публикация компонентов
content: Пакуем Flint-компоненты для npm с правильными exports и типами.
---

Когда ваш компонент стал переиспользуемым — публикуйте. Здесь — раскладка пакета, exports, типы, нюансы бандлинга.

## Структура пакета

```
my-flint-component/
├── src/
│   ├── index.ts              # публичный API
│   └── my-component.ts       # сам компонент
├── dist/                     # собранное (gitignore, npmignore — разные)
├── package.json
├── tsconfig.json
└── README.md
```

## `package.json`

```json
{
  "name": "@you/my-flint-component",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  },
  "files": ["dist", "src"],
  "sideEffects": false,
  "peerDependencies": {
    "@flint/core": "^0.1.0"
  }
}
```

Ключевое:

- **`type: "module"`** — только ESM
- **`peerDependencies`** на `@flint/core`, чтобы потребитель контролировал версию
- **`sideEffects: false`** — но **только если** их действительно нет. **Компоненты с side-effect декораторами `@Component` имеют side-эффекты** — выставляйте `["./src/**/*.ts", "./dist/**/*.js"]`.
- **`files`** — что попадёт в npm-tarball, держит его маленьким

## Side-эффекты и tree-shaking

Декоратор `@Component({ selector: 'my-thing' })` **регистрирует custom-элемент при импорте**. Это побочный эффект.

Если бездумно выставить `sideEffects: false`, бандлеры могут tree-shake-нуть компонент, когда потребитель пишет `import { MyThing } from '@you/my-flint-component'`, но прямо на него не ссылается (а реальная регистрация — в side-эффекте).

Два варианта:

**A) Пометить модуль компонента как side-effecting:**

```json
{
  "sideEffects": ["./dist/my-component.js", "./src/my-component.ts"]
}
```

**B) Сделать отдельный «register» entrypoint**, который потребитель явно импортит:

```json
{
  "exports": {
    ".": "./dist/index.js",                    // чистые экспорты, без эффектов
    "./register": "./dist/register.js"         // регистрирует элемент
  },
  "sideEffects": ["./dist/register.js"]
}
```

```ts
// dist/register.js
import './my-component.js';                    // импорт ради side-эффекта
```

Потребитель либо `import '@you/my-flint-component/register'`, либо импортирует класс напрямую.

## Типы

Собирайте через `tsc --emitDeclarationOnly` или ваш сборщик. Убедитесь:

- **Публичные типы экспортированы из `index.ts`**, чтобы потребитель мог писать `Props<MyComponent>`
- **Аугментация custom-элементов** — если хотите автодополнение в `html`-шаблонах:

```ts
declare global {
  interface HTMLElementTagNameMap {
    'my-thing': MyThing;
  }
}
```

## CSS

Если ваш компонент использует Shadow DOM с constructable styles — готово, стили инкапсулированы.

Если `shadow: 'none'` — задокументируйте требования к CSS:

> «Компонент использует Tailwind-классы — убедитесь, что ваш билд их включает, или принесите стили».

Или поставляйте CSS-файл `./dist/style.css` и скажите потребителю импортить.

## README — минимум

1. **Install** — `pnpm add @you/my-flint-component @flint/core`
2. **Import** — точные строки, включая `/register` если применимо
3. **Use** — минимально жизнеспособный пример
4. **Props** — таблица `input`'ов и `output`'ов с типами
5. **Slots** — какие слоты, что принимают
6. **Events** — какие события испускает
7. **Theming/styling** — CSS custom properties, parts, классы

## Версионирование

semver. Для Flint-компонентов конкретно:

- **Major** — изменение публичного DOM-контракта (имена событий, слотов, пропов)
- **Minor** — новые опциональные пропы/события/слоты, внутренний рефакторинг
- **Patch** — багфиксы, перф, доки

Компоненты — часть HTML потребителя — поломать имя слота это так же плохо, как поломать сигнатуру функции.
