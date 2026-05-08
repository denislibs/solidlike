---
title: Справочник API
description: Автогенерируемая справка по всем публичным символам пакетов @flint/*.
---

Справочник API автоматически генерируется из исходников TypeScript при помощи [TypeDoc](https://typedoc.org).

Запустите `pnpm --filter @flint/docs api`, чтобы (пере)сгенерировать папку `generated/`. Группировка повторяет структуру пакетов:

- **`@flint/core`** — сигналы, компоненты, шаблоны, DI, ресурсы
- **`@flint/router`** — маршруты, ссылки, outlet'ы, навигация
- **`@flint/forms`** — контролы форм, группы, массивы, валидация
- **`@flint/store`** — derived-async, история, persistence
- **`@flint/animations`** — `animate`, `flipList`, `<flint-transition>`
- **`@flint/testing`** — `mount`, `flushEffects`, `mockSignal`

Если раздел **Generated** пуст — выполните `pnpm --filter @flint/docs api`.
