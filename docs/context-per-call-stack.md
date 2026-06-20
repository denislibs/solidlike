# Context per call stack — простыми словами

Этот паттерн используется во всех signal-based фреймворках (Solid, Vue 3, Preact Signals, Flint). Без него реактивность не работает. Тут объясню для самых маленьких.

---

## Проблема

Вот сигнал и функция-эффект:

```ts
const count = signal(0);

effect(() => {
  console.log('count =', count.value);
});

count.value = 5;  // эффект должен сам перезапуститься
```

Эффект «знает» что зависит от `count`. Когда `count` меняется, эффект перезапускается. Но **как именно он это узнал?** Ты нигде не написал `effect(count, () => ...)` со списком зависимостей. Ты просто прочитал `count.value` внутри функции.

Значит:

> Когда внутри `count.value` срабатывает getter — этот getter должен как-то узнать, **«кто меня сейчас читает»**. Иначе он не сможет запомнить читателя и уведомить его потом.

Это и есть **проблема контекста**. У вызывающей стороны (getter сигнала) нет ссылки на effect. Effect глубоко выше по стеку.

---

## Решение в одну переменную

Все signal-фреймворки делают одно и то же. Заводят **одну** глобальную переменную:

```
        ┌──────────────────────────────┐
        │  activeTracker: Tracker|null │   ← глобальная переменная модуля
        └──────────────────────────────┘
```

Это «доска на стене». На неё пишет тот, кто сейчас исполняется. А `count.value` смотрит на доску и узнаёт «кто читает».

В Flint код выглядит так (`packages/core/src/signal.ts`):

```ts
let activeTracker: Tracker | null = null;

export function runInTracker<T>(tracker: Tracker, fn: () => T): T {
  for (const dep of tracker.deps) dep['trackers'].delete(tracker);  // (a)
  tracker.deps.clear();                                              // (b)
  const prev = activeTracker;                                        // (c)
  activeTracker = tracker;                                           // (d)
  try {
    return fn();                                                     // (e)
  } finally {
    activeTracker = prev;                                            // (f)
  }
}
```

### Что делает `runInTracker` — построчно

Эта функция — **«запусти эту работу так, чтобы записывались её зависимости»**. Зовётся два раза:

- когда впервые создаётся `effect(fn)` или `derived(fn)` — нужен **первый прогон**, чтобы понять от каких сигналов зависим;
- когда один из сигналов-зависимостей **изменился** — нужен **повторный прогон**, чтобы обновить ответ derived'а или перерасчитать effect.

Разберём каждую строку. По буквам выше.

---

**(a) `for (const dep of tracker.deps) dep.trackers.delete(tracker);`**

«Отпиши меня от всех сигналов, на которые я был подписан раньше.»

Зачем — представь:

```ts
const showError = signal(false);
const errorMsg  = signal('');

effect(() => {
  if (showError.value) {
    console.log(errorMsg.value);     // читаем errorMsg только когда showError = true
  }
});
```

Первый прогон при `showError = false` → effect прочитал **только** `showError`. Подписки:
```
showError.trackers = [effect]
errorMsg.trackers  = []
```

Теперь делаем `showError.value = true` → effect перезапускается. Внутри прочитал и `showError`, и `errorMsg`. Подписки:
```
showError.trackers = [effect]
errorMsg.trackers  = [effect]
```

Теперь делаем `showError.value = false` → effect перезапускается. Внутри прочитал **только** `showError` (else-ветка). Если **не отписать** effect от старого `errorMsg` — он останется в `errorMsg.trackers`, и при будущей записи `errorMsg.value = 'X'` effect снова запустится. **Лишний прогон, потенциально баг.**

Поэтому **перед каждым прогоном — обнуляем подписки и собираем заново**. Это называется «automatic dependency tracking» — в отличие от React `useEffect(fn, [deps])`, где ты сам пишешь массив зависимостей.

```
ДО (a):
   tracker.deps:  Set{ showError, errorMsg }
   showError.trackers:  Set{ tracker }
   errorMsg.trackers:   Set{ tracker }

ПОСЛЕ (a) — прошли по deps, удалили себя из каждого сигнала:
   tracker.deps:  Set{ showError, errorMsg }   (← пока не очистили)
   showError.trackers:  Set{ }
   errorMsg.trackers:   Set{ }
```

**(b) `tracker.deps.clear();`**

«Теперь и у меня в карточке зависимостей пусто.»

После (a) сигналы про tracker «забыли». Но сам tracker всё ещё помнит про них. Чистим симметрично. Это всего одна строка, но без неё `deps` будет расти каждым прогоном вечно (memory leak).

```
ПОСЛЕ (b):
   tracker.deps:        Set{ }
   showError.trackers:  Set{ }
   errorMsg.trackers:   Set{ }
   ── чистый лист, готовы заново собрать подписки ──
```

**(c) `const prev = activeTracker;`**

«Запомни, кто был активным до меня — после меня надо будет вернуть его обратно.»

`prev` — это **обычная локальная переменная**, она живёт только пока работает текущий вызов `runInTracker`. Если уровней вложенности 5 — в памяти будет 5 экземпляров `prev`, каждый в своём stack frame. Это и есть наш «стек» — js-движок ведёт его за нас бесплатно через стек вызовов.

Картинка:

```
runInTracker(A)
   prev_A = null            ← (стек js)
   ...
   runInTracker(B)
      prev_B = A             ← (стек js, кадр глубже)
      ...
      runInTracker(C)
         prev_C = B          ← (стек js, ещё глубже)
         ...
         ← возврат: activeTracker = prev_C = B
      ← возврат: activeTracker = prev_B = A
   ← возврат: activeTracker = prev_A = null
```

Без `prev` мы бы при выходе писали `activeTracker = null` всегда — и вложенные tracker'ы ломали бы родительских. С `prev` каждый возвращает того, кто был **именно до него**.

**(d) `activeTracker = tracker;`**

«Теперь я — активный читатель. Если в следующие N миллисекунд что-нибудь прочитает `signal.value`, getter увидит меня.»

Это и есть **публикация контекста на доску**. С этого момента и до восстановления в (f) — любой `.value` сигнала внутри `fn` будет регистрироваться в `tracker.deps`.

```
До (d):  activeTracker = null
После (d):
                   ┌──────────────────────┐
                   │  activeTracker = ME  │   ← доска
                   └──────────────────────┘
                              ↑
                              │ getter любого signal
                              │ сейчас увидит «ME»
```

**(e) `return fn();`**

«Запусти пользовательский код. Это и есть тело effect'а / derived'а.»

`fn` — твоя стрелочная функция:
```ts
effect(() => {              // ← вот эта функция
  console.log(count.value);
});
```

Внутри неё getter `count.value` сработает, посмотрит на доску, увидит «ME» (наш tracker), и запишет подписку. Так формируется новый список deps.

Для **derived** возвращаемое значение — это вычисленное значение производного сигнала. Поэтому `return fn()`, а не просто `fn()`. Для effect возвращаемое значение игнорируется (а если это функция — она запоминается как cleanup, но это другая тема).

Если `fn` бросит — мы попадаем в `finally`.

**(f) `activeTracker = prev;`** (внутри `finally`)

«Стираю себя с доски, возвращаю предыдущего активного.»

`finally` гарантирует выполнение **даже если `fn` бросил исключение**. Это критично — иначе одно случайное исключение в эффекте «залочит» доску на упавший tracker, и **вся реактивность приложения сломается**: следующие сигналы за пределами effect будут подписывать упавший effect, который больше не работает.

Это не вежливость — это **инвариант** библиотеки.

---

### Картинка целиком: что лежит в памяти на каждой строке

Возьмём `effect(() => console.log(a.value, b.value))`, второй прогон.

```
До вызова runInTracker:
   tracker.deps = { a, b }          (от прошлого прогона)
   a.trackers   = { tracker }
   b.trackers   = { tracker }
   activeTracker = null

Строка (a)  — отписываемся от старых
   tracker.deps = { a, b }
   a.trackers   = {}                ← удалили tracker
   b.trackers   = {}                ← удалили tracker
   activeTracker = null

Строка (b)  — чистим свои deps
   tracker.deps = {}                ← пусто
   a.trackers   = {}
   b.trackers   = {}
   activeTracker = null

Строка (c)  — запоминаем предыдущего активного
   prev = null   (локально в стеке)
   activeTracker = null

Строка (d)  — пишем себя на доску
   activeTracker = tracker          ← !

Строка (e)  — fn() начал работать
   activeTracker = tracker
   ...
   a.value:                    ← getter сработал
     activeTracker != null      → подписываемся
     a.trackers = { tracker }
     tracker.deps = { a }
   ...
   b.value:                    ← getter сработал
     b.trackers = { tracker }
     tracker.deps = { a, b }

Строка (f)  — finally, восстановили доску
   activeTracker = prev = null
   (и при этом tracker.deps / signal.trackers остались с накопленным состоянием)
```

После выхода из `runInTracker`:

```
   tracker.deps = { a, b }          ← готов к следующему прогону
   a.trackers   = { tracker }       ← снова подписан
   b.trackers   = { tracker }
   activeTracker = null             ← доска свободна
```

Самая важная вещь, которую ты должен унести из этого раздела:

> `runInTracker` — это **scoped publish**: на время одного синхронного запуска `fn` глобальная переменная указывает на нас. Всё остальное в этой функции — **аккуратная гигиена**: отписаться от старого, восстановить предыдущего активного, не сломаться на исключениях.

### И getter сигнала — вторая половина пары

```ts
get value() {
  if (activeTracker) {
    this.trackers.add(activeTracker);  // сигнал запомнил читателя
    activeTracker.deps.add(this);      // читатель запомнил сигнал
  }
  return this.current;
}
```

Всё. Это вся магия.

---

## Что происходит шаг за шагом

```ts
const count = signal(0);

effect(() => {
  console.log(count.value);
});
```

Раскадровка:

```
Шаг 1.  effect() создаёт объект-tracker
─────────────────────────────────────────
   activeTracker = null              (доска пустая)
   ┌──────────┐
   │ EFFECT_A │  только что создан
   └──────────┘


Шаг 2.  effect вызывает runInTracker(EFFECT_A, fn)
                          ↓
              activeTracker = EFFECT_A   (← на доске теперь EFFECT_A)
─────────────────────────────────────────
   activeTracker = EFFECT_A           ← всю эту фазу
   stack:
     runInTracker
       fn()                            ← наша () => console.log(count.value)
         count.value                   ← вот тут начинается чтение


Шаг 3.  count.value сработал, getter смотрит на доску
─────────────────────────────────────────
   if (activeTracker) {                ← EFFECT_A != null, входим
     count.trackers.add(EFFECT_A)      ← сигнал: «меня читает EFFECT_A»
     EFFECT_A.deps.add(count)          ← effect: «я зависю от count»
   }

   ┌────────┐                    ┌──────────┐
   │ count  │ trackers ◀──────── │ EFFECT_A │
   │        │ ────────deps────▶  │          │
   └────────┘                    └──────────┘
   подписка установлена в обе стороны


Шаг 4.  fn() вернулся, finally стирает доску
─────────────────────────────────────────
   activeTracker = null  (восстановлено prev = null)


Шаг 5.  Потом — count.value = 5
─────────────────────────────────────────
   set value(next) {
     this.current = next
     for (const t of this.trackers) t.rerun()
                          ↓
                       EFFECT_A.rerun()
                          ↓
                    снова runInTracker(EFFECT_A, fn) → шаг 2
   }
```

Ключевое: **доска `activeTracker` была занята только пока выполнялся `fn`**. Снаружи — `null`. То есть когда ты пишешь `count.value = 5` из обработчика клика, getter других сигналов в коде клика **ничего не запишут в подписки** — клик не tracker.

---

## А если effect вложенный?

```ts
effect(() => {           // EFFECT_OUTER
  a.value;               // зависит от a

  effect(() => {         // EFFECT_INNER создаётся прямо в теле outer
    b.value;             // должен зависеть от b, не от outer
  });
});
```

Вложенный effect должен подписаться на **b**, не подменив подписку outer. Тут спасает строка `const prev = activeTracker` и `finally`. Это превращает «одну глобальную доску» в **стек**:

```
До запуска outer:
   activeTracker = null
   stack: []

Зашли в outer:
   activeTracker = OUTER
   stack: [OUTER]

Внутри outer прочитали a:
   a.trackers += OUTER             ← правильно

Внутри outer создаётся INNER effect, runInTracker(INNER, fn):
   prev = OUTER                    ← запомнили
   activeTracker = INNER
   stack: [OUTER, INNER]

   Внутри INNER прочитали b:
   b.trackers += INNER             ← правильно, не OUTER

   INNER fn() закончился, finally:
   activeTracker = prev = OUTER   ← вернулись к OUTER
   stack: [OUTER]

OUTER fn() закончился, finally:
   activeTracker = null
   stack: []
```

Вот эта вложенность и значит **context per call stack** — у каждого фрейма стека вызовов свой контекст, и при возврате он восстанавливается.

```
   ┌─────────────────────────────────┐
   │  callstack глубже ▼             │
   │                                 │
   │  effect(OUTER) ─── activeTracker = OUTER
   │     │                           │
   │     ├── a.value (подписался на OUTER)
   │     │                           │
   │     └── effect(INNER) ─── activeTracker = INNER  ← push
   │            │                    │
   │            ├── b.value (подписался на INNER)
   │            │                    │
   │            └── return ─── activeTracker = OUTER  ← pop (finally)
   │                                 │
   │     ── return ─── activeTracker = null  ← pop (finally)
   └─────────────────────────────────┘
```

Это **тот же паттерн что у React `useState`-«какой компонент сейчас рендерится»**, у Vue `currentInstance`, у Solid `currentOwner`. Везде одна и та же штука.

---

## Аналогия для совсем маленьких

Представь библиотеку. В библиотеке есть **журнал на стене**: «кто сейчас читает».

```
┌──────────────────────────────────────┐
│  Кто сейчас читает: __________       │  ← журнал на стене (activeTracker)
└──────────────────────────────────────┘
```

Правила:

1. **Прежде чем сесть читать книгу — ты вписываешь своё имя в журнал.**
2. **Когда уходишь — стираешь.**
3. Если хочешь дать «почитать» свою книгу кому-то ещё (вложенный effect), ты **записываешь его имя поверх** (предыдущего запоминаешь). Когда он закончил — стираешь его и возвращаешь старое.

А книги? Книги (signal'ы) ведут свой собственный список **«кто меня читал»**. Когда в книгу вписывают изменение — она шлёт письмо всем, кто в её списке.

```
БИБЛИОТЕКА:
                          журнал на стене
                      ┌──────────────────────┐
                      │ сейчас читает: Аня   │
                      └──────────────────────┘
                                  ↓
                                  ↓ (Аня открывает book A)
                                  ↓
   book A: ────────────────────────────────────────────
            страница 1: «Hello»
            страница 2: «World»
            ──────────────────
            КТО МЕНЯ ЧИТАЛ: [Аня]   ← добавилось при открытии
   ────────────────────────────────────────────────────

   Аня дочитала, ушла → стерла журнал.
   Журнал на стене: пуст.

   Потом редактор меняет page 1 → «Bye» в book A.
   Book A посылает уведомление: «Аня! У меня изменения!»
   Аня прибегает, снова вписывает имя в журнал, перечитывает.
```

Это вся реактивность. Журнал — `activeTracker`. Имя — `Tracker` (effect или derived). Список «кто меня читал» — `signal.trackers`. Список «какие книги я брал» — `tracker.deps`.

---

## Почему именно глобальная переменная?

Кажется хрупким — глобальная переменная всегда выглядит как «технический долг». Но тут это правильное решение по двум причинам:

1. **Бесплатное распространение по стеку.** Каждой функции, которую вызывает effect, и любой вложенной функции, бесплатно доступна одна и та же переменная. Не нужно протягивать `context` параметром через 10 слоёв.

2. **Однопоточность JavaScript.** В JS нет параллельных корутин внутри одной vm-таски. Пока выполняется одна синхронная функция, другая не выполняется. Значит «активный читатель» однозначно определён в каждый момент. Никаких race condition.

В многопоточном языке (Rust, Go) тот же приём делается через thread-local storage. Принцип тот же — одна переменная на «текущий контекст».

---

## Что делает `try/finally` такой важной?

```ts
activeTracker = tracker;
try {
  return fn();
} finally {
  activeTracker = prev;
}
```

Если `fn()` **бросит исключение** — без `finally` доска осталась бы залочена на упавшем tracker'е. Следующий чтения сигнала где-то ниже по коду подписали бы на «мёртвый» effect.

Поэтому **всегда `try/finally`**. Это не вежливость — это инвариант. Если хоть один путь забывает восстановить `activeTracker`, вся реактивность ломается.

Аналогия: если человек ушёл из библиотеки не стерев имя из журнала — book A продолжит слать ему уведомления вечно, а его уже нет.

---

## Где ещё ты увидишь этот паттерн

В Flint context-per-call-stack живёт **не только в сигналах**. Его используют:

| Контекст | Глобальная переменная | Файл |
|---|---|---|
| Сигналы | `activeTracker` | `signal.ts` |
| DI (текущий injector) | `currentInjector` | `injector.ts` |
| Активный effect-cleanup | `currentCleanup` (внутри EffectImpl) | `signal.ts` |
| Component context для `inject()` | через injector stack | `inject.ts` |

В React то же самое:

| | |
|---|---|
| `useState` | «текущий рендерящийся компонент» |
| `useContext` | стек провайдеров |
| concurrent mode | «текущий fiber» |

В Solid — `currentOwner`. В Vue — `currentInstance` + `activeEffect`.

Везде одно: **«пока мы в этом scope — глобальная переменная указывает на нас, при выходе восстанавливаем»**.

---

## TL;DR в 4 строки

1. Заведи **одну** глобальную переменную «кто сейчас активен».
2. Перед запуском функции — запиши себя туда. После — восстанови предыдущее значение через `try/finally`.
3. Любой код, исполняющийся **внутри**, видит «активного» бесплатно — не надо протягивать параметры.
4. Это работает потому что JS однопоточен, и `finally` гарантирует, что переменная всегда восстановится.

Всё. Это и есть **context per call stack**. На этом построены **все** реактивные фреймворки последних 10 лет.
