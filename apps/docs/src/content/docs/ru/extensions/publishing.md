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
- **`sideEffects: false`** — Flint-компоненты **не имеют side-эффектов при загрузке модуля**. Декоратор `@Component` только сохраняет config, не регистрирует элемент. Поэтому `sideEffects: false` — корректное значение, бандлеры могут tree-shake-нуть неиспользуемые экспорты.
- **`files`** — что попадёт в npm-tarball, держит его маленьким

## Tree-shaking и явные импорты

Это намеренное дизайн-решение фреймворка: **импорт класса Flint-компонента сам по себе ничего не делает**. Элемент регистрируется в браузере только когда потребитель:

- перечисляет ваш класс в своём `imports: [...]`, ИЛИ
- вызывает `bootstrap(YourClass)` (если ваш класс — корень приложения), ИЛИ
- вызывает `ensureRegistered(YourClass)` напрямую

Что это значит:

- ✅ `sideEffects: false` безопасно — ваша библиотека дружит с tree-shaking
- ✅ Потребитель может импортить сотню имён классов из пакета, в registry попадут только те, что реально используются
- ✅ Никаких гонок порядка загрузки модулей

Ваша задача как издателя — просто **экспортировать класс как named-экспорт**:

```ts
// my-component.ts
import { Component, FlintElement, html } from '@flint/core';

@Component({ selector: 'my-thing', shadow: 'none' })
export class MyThing extends FlintElement {
  render() { return html`<div>Hi</div>`; }
}

// index.ts
export { MyThing } from './my-component.js';
```

Потребитель пишет:

```ts
import { Component, FlintElement, html } from '@flint/core';
import { MyThing } from '@you/my-flint-component';

@Component({
  selector: 'my-page',
  shadow: 'none',
  imports: [MyThing],   // ← так оно регистрируется
})
export class MyPage extends FlintElement {
  render() { return html`<my-thing></my-thing>`; }
}
```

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
