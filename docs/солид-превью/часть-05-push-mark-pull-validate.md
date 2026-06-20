# Часть 5. `lookUpstream` / `markDownstream` — push-mark / pull-validate

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

В Частях 2-4 мы видели как срабатывает реактивность: setter пишет → observers помечаются → drain пересчитывает. Но **между** этими шагами есть слой который определяет **корректность** при глубоких или ромбовидных графах. Это две маленькие функции — `lookUpstream` (15 строк) и `markDownstream` (13 строк), которые вместе реализуют **push-mark / pull-validate** модель.

Без них наивная "STALE-only" реактивность вырождается в **диамант-проблему** и **лишние пересчёты**. С ними — Solid (и любой grounded-on-this-design фреймворк) даёт точное число пересчётов "ровно сколько нужно, ни больше ни меньше".

---

## 5.1. Зачем это вообще нужно — diamond problem

Рассмотрим граф:

```
        A (signal)
       / \
      B   C   (memo)
       \ /
        D    (memo / effect)
```

`B = memo(() => A * 2)`, `C = memo(() => A + 1)`, `D = memo(() => B + C)`.

Когда `A = 5`:
- B должен пересчитаться → `5 * 2 = 10`.
- C должен пересчитаться → `5 + 1 = 6`.
- D должен пересчитаться → `10 + 6 = 16`.

**Наивная реализация (STALE-only)**:
1. Write A → A.observers = [B, C]. Помечаем B = STALE, C = STALE.
2. **markDownstream** к downstream B → D становится STALE. Markdownstream от C → D уже STALE, skip.
3. Drain Updates = [B, C]. Запускаем B → пересчитался → B.observers = [D] → markDownstream → D **уже** STALE. OK. Запускаем C → аналогично D уже STALE.
4. Drain D из Effects → пересчитывается **один раз**.

Но! Что если order'ом из Updates D окажется **перед** B и C? Тогда:
1. D запускается → читает B → B.state === STALE → пересчитываем B (5*2=10) → B.value = 10. Читает C → C.state === STALE → пересчитываем C → C.value = 6. D = 10+6 = 16.
2. Потом B запускается из очереди → но мы только что его обновили! `updatedAt === ExecCount` block в runComputation (S:1419) → skip. OK.
3. Аналогично C.

Это работает, но **некрасиво**: D триггерит пересчёт B и C **рекурсивно** через readSignal, **вне** очереди. Очередь становится бессмысленной.

**Подход Solid'а — push PENDING + pull-validate**:

1. Write A → observers = [B, C]:
   - Помечаем B = STALE, добавляем в Updates.
   - markDownstream от B → D.state была CLEAN → ставим **PENDING** (не STALE!), добавляем D в Updates.
   - Аналогично C: помечаем STALE, markDownstream → D **уже PENDING** → skip.

2. Drain Updates = [B, C, D]:
   - **runTop(B)**: state === STALE → updateComputation → B пересчитался → 10. B.observers = [D]. writeSignal(B, 10) → каскад: D **уже** PENDING → skip mark, оставляем PENDING. D.state = STALE (downgrade). 
   
   Wait. Давай перечитаю writeSignal (S:1350-1356):
   ```
   if (TransitionRunning ? !o.tState : !o.state) {  // ← !o.state means CLEAN (state === 0)
     if (o.pure) Updates!.push(o);
     else Effects!.push(o);
     if ((o as Memo<any>).observers) markDownstream(o as Memo<any>);
   }
   if (!TransitionRunning) o.state = STALE;
   else o.tState = STALE;
   ```
   
   Если D.state === PENDING (не 0/CLEAN) → `!o.state` === `!2` === false → не пушим в Updates повторно, не markDownstream. Но затем `o.state = STALE`. Так D переходит из PENDING в STALE.

   - **runTop(C)**: то же. C → 6. D уже STALE.
   - **runTop(D)**: state === STALE → updateComputation → читает B (CLEAN, returns 10) → читает C (CLEAN, returns 6) → 16.

Без дублирующих пересчётов. **Каждый узел пересчитался ровно один раз**. И **порядок очереди не важен** — даже если D пошёл первым, lookUpstream корректно валидировал бы upstream'ы.

Что было бы если D шёл первым?
   - **runTop(D)**: state === STALE → updateComputation:
     - cleanNode(D).
     - runComputation(D): читает B → readSignal:
       - B.sources truthy, B.state === STALE → updateComputation(B) **inline**. B обновился. B.state → 0 (через cleanNode в updateComputation).
       - Subscribe D на B (новая подписка после cleanNode).
       - Return B.value = 10.
     - читает C → аналогично, C обновился inline. Return 6.
     - D = 16.
     - D публикуется через writeSignal(D, 16, true).
   - Потом drain B и C из очереди:
     - runTop(B): state === ??? после updateComputation. cleanNode установил state = 0 (CLEAN). → runTop early exit "if state === 0 return".
     - Аналогично C.

**Никаких дубликатов**. Это и есть **lazy validation** — readSignal в нужный момент инициирует updateComputation сам.

Но это работает только потому что D **был** в Updates как STALE сразу же. А почему? Потому что во время mark'а downstream от B мы поставили D PENDING. Потом C тоже triggered markDownstream → D уже PENDING → mark пропускается. Затем сам writeSignal перевёл D из PENDING в STALE (S:1355).

То есть **PENDING — это маркер "не CLEAN, но и не точно надо пересчитывать"**. Он нужен только чтобы:
1. Дать downstream'у понять "что-то upstream дёрнулось, проверь себя при первом read".
2. Избежать дублирующих push'ов в очередь (S:1350 checks `!o.state` — PENDING это not 0, поэтому не push).

---

## 5.2. `markDownstream` построчно (S:1667-1679)

```ts
function markDownstream(node: Memo<any>) {
  const runningTransition = Transition && Transition.running;
  for (let i = 0; i < node.observers!.length; i += 1) {
    const o = node.observers![i];
    if (runningTransition ? !o.tState : !o.state) {
      if (runningTransition) o.tState = PENDING;
      else o.state = PENDING;
      if (o.pure) Updates!.push(o);
      else Effects!.push(o);
      (o as Memo<any>).observers && markDownstream(o as Memo<any>);
    }
  }
}
```

**Вызывается** из `writeSignal` (S:1353) и `markDownstream` сама себя рекурсивно (S:1676). Только для Memo (у plain signal'а нет downstream-цепочки — её observers это leaves, не promotable to downstream).

### Строка S:1668 — runningTransition snapshot

Кэш для повторного использования.

### Строка S:1669-1670 — цикл по observers

```ts
for (let i = 0; i < node.observers!.length; i += 1) {
  const o = node.observers![i];
```

Идём по всем подписчикам memo. `node.observers!` — `!` потому что markDownstream вызывается только когда мы знаем что observers есть (writeSignal checks `node.observers && node.observers.length` перед entry в runUpdates).

### Строка S:1671 — only-if-clean check

```ts
if (runningTransition ? !o.tState : !o.state) {
```

`!o.state` truthy когда `o.state === 0` (CLEAN). То есть **мы помечаем только clean узлы**. Если узел уже PENDING или STALE — он уже зашедулен или будет проверен, skip.

Это и есть **stop condition рекурсии**. Без этого markDownstream бесконечно ходил бы по графу.

### Строки S:1672-1676 — mark + push + recurse

```ts
if (runningTransition) o.tState = PENDING;
else o.state = PENDING;
if (o.pure) Updates!.push(o);
else Effects!.push(o);
(o as Memo<any>).observers && markDownstream(o as Memo<any>);
```

Три действия:
1. **Mark PENDING** (не STALE!). Это говорит "что-то наверху дёрнулось, при чтении проверь сам".
2. **Push в очередь**: pure → Updates, иначе Effects. Это даёт **гарантированное** включение в drain. Если у узла нет observer'ов, которые его прочитают, всё равно drain дойдёт и обработает.
3. **Recurse** в downstream: если этот узел сам memo с observers → markDownstream по ним.

Тонкость с PENDING vs STALE:
- writeSignal сам ставит **STALE** на свои **direct observers** (S:1355). Потому что direct observer **точно** должен пересчитаться (upstream signal changed).
- markDownstream ставит **PENDING** на indirect downstream. Потому что indirect downstream **возможно** должен пересчитаться, но это зависит от того изменится ли value direct observer'а при пересчёте.

Пример: B = memo(() => A < 0 ? "neg" : "pos"). D = memo(() => B + "!"). A = 5 (было 3).
- A pos → B остаётся "pos". Если B пересчитается — **value не изменится** (если comparator равен true).
- D помечается PENDING. При drain → runTop(D) → lookUpstream → видит B = STALE (от прямого mark'а writeSignal'ом) → runTop(B) → updateComputation(B) → новый value = "pos" === old "pos" → comparator returns true → writeSignal **не делает** mark observers (early exit S:1335 false → пропускаем block).
- D остаётся PENDING. Drain доходит до D → runTop(D) → state === PENDING → lookUpstream(D) → видит B.state === 0 (CLEAN сейчас после успешного update) → ставит D.state = 0. **D не пересчитывается!**

Это и есть **дешёвый exit через PENDING**. Без mark D как PENDING — мы бы не знали что D нужно проверить. С STALE — мы бы forced D к пересчёту даже когда B не изменился.

---

## 5.3. `lookUpstream` построчно (S:1651-1665)

```ts
function lookUpstream(node: Computation<any>, ignore?: Computation<any>) {
  const runningTransition = Transition && Transition.running;
  if (runningTransition) node.tState = 0;
  else node.state = 0;
  for (let i = 0; i < node.sources!.length; i += 1) {
    const source = node.sources![i] as Memo<any>;
    if (source.sources) {
      const state = runningTransition ? source.tState : source.state;
      if (state === STALE) {
        if (source !== ignore && (!source.updatedAt || source.updatedAt < ExecCount))
          runTop(source);
      } else if (state === PENDING) lookUpstream(source, ignore);
    }
  }
}
```

Вызывается из:
- **`readSignal`** (S:1304) — когда memo читается и его state === PENDING.
- **`runTop`** (S:1507) — когда узел из очереди оказался PENDING.
- **`runTop`** (S:1531) — для ancestor'ов которые PENDING.

### Строки S:1653-1654 — eager mark self CLEAN

```ts
if (runningTransition) node.tState = 0;
else node.state = 0;
```

**Важная строка.** Мы устанавливаем `node.state = 0` (CLEAN) **до** того как поведём сверху проверять upstream. Зачем?

Потому что если кто-то из upstream'ов реально окажется STALE и его update пометит **наш** node через каскад writeSignal → markDownstream — это переведёт нас обратно в STALE/PENDING. То есть: оптимистично ставим CLEAN, но любое реальное upstream change нас вернёт в "грязный".

Если же все upstream'ы тоже CLEAN — мы и остаёмся CLEAN. Это "validation passed".

### Строки S:1655-1664 — walk upstream

```ts
for (let i = 0; i < node.sources!.length; i += 1) {
  const source = node.sources![i] as Memo<any>;
  if (source.sources) {
    const state = runningTransition ? source.tState : source.state;
    if (state === STALE) {
      if (source !== ignore && (!source.updatedAt || source.updatedAt < ExecCount))
        runTop(source);
    } else if (state === PENDING) lookUpstream(source, ignore);
  }
}
```

Идём по нашим sources (upstream'ам). Для каждого:

**`if (source.sources)`** — проверяем что source это memo (plain signal не имеет `sources` поля, только `observers`). Если plain signal — skip (он не может быть STALE/PENDING).

Дальше:
- **`state === STALE`** → upstream memo действительно грязный. **Запускаем его** через runTop, но:
  - `source !== ignore` — пропускаем тот узел, который нас сюда позвал (см. ниже про ignore).
  - `!source.updatedAt || source.updatedAt < ExecCount` — пропускаем если уже обновился в этой волне.

- **`state === PENDING`** → upstream memo тоже PENDING (т.е. **его** upstream возможно дёрнулся). **Рекурсивно** lookUpstream → проверяем выше.

- **`state === 0`** → upstream CLEAN. Ничего не делаем.

### Параметр `ignore`

Зачем `ignore`?

Сценарий: A → B (memo) → C (memo). A changes → B = STALE, C = PENDING.

Read C → readSignal видит PENDING → lookUpstream(C) → видит B = STALE → runTop(B):
- ancestors = [B]. Walk up: B.owner = root → exit.
- Reverse, i=0, state === STALE → updateComputation(B). Done. B.value updated. B.state = 0.

OK, без ignore это работает. Где ignore нужен?

Смотрим вызовы lookUpstream:
- **S:1304 (readSignal)**: `lookUpstream(this)` — без ignore.
- **S:1507 (runTop PENDING short-exit)**: `lookUpstream(node)` — без ignore.
- **S:1531 (runTop ancestor PENDING)**: `lookUpstream(node, ancestors[0])` — **с ignore = первый ancestor (он же исходный node)**.

Сценарий: вызов lookUpstream в runTop:1531 — мы обрабатываем ancestor `node`, ignore это исходный узел из очереди. **Зачем игнорировать исходный узел?** Потому что:
- Исходный узел был помечен (например, STALE) и попал в очередь.
- Ancestor walk нашёл его дядюшку (тоже dirty).
- При обработке дядюшки lookUpstream может попытаться поднять кого-то обратно через `runTop(source)` (если source === ancestors[0]) — но мы **уже** обрабатываем `ancestors[0]` в этом же loop'е. Если мы запустим его inline в lookUpstream — это будет рекурсивный inline, нарушающий order.

`ignore` блокирует этот случай — "не запускай меня обратно".

Аналогично с рекурсией lookUpstream → lookUpstream. Передача `ignore` дальше (S:1662) — сохраняет inhibition по всему recursive call.

В Flint мы делаем то же самое (F:482, F:617).

---

## 5.4. Как `readSignal` использует обе

Возвращаемся к Части 2 (S:1293-1330), теперь с пониманием push-mark/pull-validate:

```ts
export function readSignal(this: SignalState<any> | Memo<any>) {
  const runningTransition = Transition && Transition.running;
  if (
    (this as Memo<any>).sources &&
    (runningTransition ? (this as Memo<any>).tState : (this as Memo<any>).state)
  ) {
    if ((runningTransition ? (this as Memo<any>).tState : (this as Memo<any>).state) === STALE)
      updateComputation(this as Memo<any>);
    else {
      const updates = Updates;
      Updates = null;
      runUpdates(() => lookUpstream(this as Memo<any>), false);
      Updates = updates;
    }
  }
  // ... subscribe ...
  return this.value;
}
```

Условие `(this as Memo).sources` означает "this is a memo with subscriptions". Если **тру** И state !== 0 (STALE или PENDING) — нужно validate-or-recompute:

- **STALE** → точно нужно пересчитать → `updateComputation(this)`.
- **PENDING** → может быть пересчитать → `lookUpstream(this)` внутри изолированной runUpdates.

После этого возвращаем value, который теперь **гарантированно** свежий.

**Почему `Updates = null` swap?** Потому что `lookUpstream` может через `runTop(source)` запустить updateComputation, который через runComputation → writeSignal → runUpdates → нужно где-то накапливать work. Если бы мы оставили текущий Updates — он бы засрался работой, которая не нужна caller'у.

В **Flint** мы делаем то же самое (F:386-389):
```ts
const prev = pending;
pending = null;
runUpdates(() => lookUpstream(maybeComp), false);
pending = prev;
```

---

## 5.5. Полный сценарий: ромб с экономией

```ts
createRoot(() => {
  const [a, setA] = createSignal(5);
  const b = createMemo(() => a() > 0 ? "pos" : "neg");   // boolean-like
  const c = createMemo(() => a() % 2 === 0 ? "even" : "odd");
  const d = createMemo(() => `${b()} ${c()}`);
  
  console.log(d());  // → "pos odd"
  setA(7);
  console.log(d());  // → "pos odd"   (без пересчёта d! b и c остались те же)
});
```

После первого `d()` граф:
```
       aState (value=5)
       /       \
      b("pos")  c("odd")
       \       /
        d("pos odd")
```

Связи:
- aState.observers = [b, c]
- b.observers = [d]
- c.observers = [d]
- d.observers = null
- d.sources = [b, c]

Все CLEAN.

### `setA(7)` пошагово

1. `writeSignal(aState, 7)`:
   - aState.value = 7.
   - aState.observers = [b, c], length 2.
   - runUpdates(_, false):
     - Updates = [], Effects = [], ExecCount++.
     - Loop:
       - o = b. b.state === 0 → push Updates. markDownstream(b):
         - b.observers = [d]. o = d. d.state === 0 → ставим d.state = PENDING. d.pure → push Updates. d.observers is null → don't recurse.
       - b.state = STALE.
       - o = c. c.state === 0 → push Updates. markDownstream(c):
         - c.observers = [d]. o = d. **d.state === PENDING**, не CLEAN → skip mark, skip push, skip recurse.
       - c.state = STALE.

After: Updates = [b, d, c]. b.state = STALE, d.state = PENDING (но потом writeSignal перепишет?), wait. Let me re-read.

В writeSignal loop (S:1346-1356):
```
for o of observers:
  if (state === CLEAN) {
    push Updates/Effects
    markDownstream если memo
  }
  state = STALE   ← всегда
```

То есть после mark наших observers (b и c) их state ставится в STALE. **Это перезаписывает PENDING, который markDownstream нам поставил**? Wait, нет — markDownstream вызывалась **для D**, не для b и c. State b и c менялся на STALE напрямую.

State D ставился в PENDING (markDownstream), и **больше не трогался**.

OK значит после writeSignal:
- b.state = STALE
- c.state = STALE
- d.state = PENDING ← важно: PENDING а не STALE.

Updates = [b, d, c].

2. completeUpdates → runQueue(Updates):

   - **runTop(b)**: state === STALE.
     - ancestors = [b]. Walk up: b.owner это root → exit.
     - Reverse, i=0, state === STALE → updateComputation(b):
       - cleanNode(b) — drops sources [aState], state → 0.
       - runComputation(b, "pos", ExecCount):
         - fn runs: `a() > 0 ? "pos" : "neg"`. a() = 7 > 0 → "pos".
         - nextValue = "pos".
         - Publish: `updatedAt != null && "observers" in b` → writeSignal(b, "pos", true):
           - current = "pos". equalFn("pos", "pos") = true → skip everything. Return.
         - updatedAt = current ExecCount.

   **Ключевой момент**: b.value === b.value (same string). comparator returns true. writeSignal не делает mark observers. **D не получает дополнительной mark'и** — d.state остаётся PENDING.

   - **runTop(d)**: state === PENDING!
     - `lookUpstream(d)`:
       - d.state = 0 (eager mark CLEAN).
       - sources = [b, c]:
         - b.sources truthy. b.state === 0 (только что обновили) → skip.
         - c.sources truthy. c.state === STALE → check ignore (undefined) & updatedAt < ExecCount → true → **runTop(c)**:
           - state === STALE.
           - ancestors = [c]. Walk up: root → exit.
           - Reverse, updateComputation(c):
             - cleanNode(c).
             - runComputation(c, "odd", ExecCount):
               - fn: `7 % 2 === 0 ? "even" : "odd"`. 7 % 2 = 1 → "odd".
               - Publish: writeSignal(c, "odd", true) → equalFn("odd", "odd") = true → skip. No observers marked.

   После c update: c.value = "odd" (same), c.state = 0.

   d.state осталось CLEAN (мы поставили в начале lookUpstream и никто не запушил обратно).

   - **runTop(c)**: state === 0 → early exit.

3. completeUpdates → drain Effects → empty → done.

**Итого**: пересчиталась b (вернула same), пересчиталась c (вернула same), **d не пересчиталась** — её value === "pos odd" → console.log даст то же.

**Что мы сэкономили**: один пересчёт d. В наивной (STALE-only) реализации d бы тоже пересчиталась → новая string "pos odd" → но это same value.

На простом ромбе экономия маленькая. На сложных графах (длинные derived-цепочки, где промежуточные memo'ы часто дают same value) — экономия **сильно** растёт. PENDING + lookUpstream даёт **O(changed downstream)** пересчётов вместо **O(total downstream)**.

---

## 5.6. Тонкости и edge cases

### Когда PENDING становится STALE

Сценарий: PENDING d → writeSignal приходит для другого upstream. Помечает d → но d.state не CLEAN (PENDING), so skip mark and push. **`d.state = STALE`** (последняя строка writeSignal цикла).

Это упрощает downstream'у жизнь: при drain runTop увидит STALE → пойдёт по нормальному пути updateComputation, а не lookUpstream. Хотя lookUpstream тоже сработал бы корректно.

### `markDownstream` рекурсия и stack

Рекурсия `markDownstream → markDownstream`. На глубоких графах (100+ уровней) можно поймать stack overflow.

Solid не делает iterative-обход (через explicit stack). Считается что графы не настолько глубокие в практике. У нас в Flint то же самое (F:450-462).

### Что если PENDING сам становится observer'ом

Memo X = PENDING. Кто-то читает X через readSignal. lookUpstream запускается. Внутри lookUpstream — readSignal **другого** memo (если бы это было возможно). Но lookUpstream не читает signals (он лазит по `node.sources` напрямую, не вызывая readSignal). Поэтому recursive PENDING-validation safe — никакого случайного subscribing.

### `source.updatedAt < ExecCount`

В строке S:1660: `!source.updatedAt || source.updatedAt < ExecCount` — пропускаем если уже обновлён в этой волне.

`null < ExecCount` — `null` приводится к 0, 0 < ExecCount если ExecCount > 0. Всегда true для волн после первой. Но второй check `!source.updatedAt` (null falsy) делает то же самое. Двойная защита от double-update.

### lookUpstream и ignore — корректность параллельного walk'а

В runTop (S:1531) lookUpstream(node, ancestors[0]) вызывается для каждого ancestor в реверс-loop'е. ignore = первый элемент (исходный узел из очереди).

Это значит во всех итерациях reverse loop'а ignore тот же. lookUpstream → если найдёт ancestors[0] как source — пропустит. Это разумно: первый ancestor — это node, для которого мы делаем "путь от parent'ов сверху вниз", и кидать его обратно в очередь через runTop не нужно (он уже будет обработан в нужное время).

---

## 5.7. Сравнение с Flint

| Аспект | Solid | Flint |
|---|---|---|
| `markDownstream` рекурсия | да, по `o.observers` | да (F:459) |
| Stop condition | `!o.state` (только CLEAN) | `o.state === CLEAN` (F:455) |
| PENDING vs STALE distinction | да | да |
| `lookUpstream` eager set CLEAN | да (S:1653) | да (F:474) |
| `lookUpstream` recursion на PENDING | да (S:1662) | да (F:486) |
| `ignore` parameter | да (S:1651, 1660) | да (F:473, F:482) |
| Updates swap при readSignal lookUpstream | да (S:1302-1306) | да (F:386-389) |
| Transition shadow state | да (tState) | нет |

**Различий минимум — этот фрагмент почти один в один.** Это самая стабильная часть SolidJS-style реактивности. Все frameworks, которые делают fine-grained, имеют примерно такой `lookUpstream`/`markDownstream` (S.js → Solid → нас).

Единственное наше упрощение — отсутствие `tState` ветки. У нас:
```ts
function lookUpstream(node: Computation, ignore?: Computation): void {
  node.state = CLEAN;
  const sources = node.sources;
  if (!sources) return;
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i] as Memo<unknown>;
    if (source.sources !== undefined) {
      const s = source.state;
      if (s === STALE) {
        if (source !== ignore && source.updatedAt < ExecCount) {
          runTop(source);
        }
      } else if (s === PENDING) {
        lookUpstream(source, ignore);
      }
    }
  }
}
```

Чище — без runningTransition snapshot, без tState. Но семантически — то же.

---

## 5.8. Почему это `O(changed)` а не `O(total)`

Гипотеза: имеем граф из 1000 derived memo'ов, образующих DAG глубиной 5 уровней.

При write одного upstream signal'а:
- **Наивная (STALE only)**: помечаем direct observers как STALE (например, 10). markDownstream рекурсивно по всем downstream (всего 990 узлов) → все STALE → все попадают в Updates → drain пересчитывает **все 1000**.

- **Push-mark/pull-validate**:
  - Direct observers (10) — STALE, push Updates.
  - markDownstream → indirect (990) — PENDING, push Updates.
  - Drain Updates по порядку:
    - Пересчитываем direct observer X. Если value === old value → writeSignal early exit (comparator). Downstream X **не получают** новой mark'и. Они остаются PENDING.
    - Когда дрейн доходит до downstream Y (PENDING) → lookUpstream → проверяет sources Y (включая X) → X.state === 0 (после успешного update). Если **все** sources Y === CLEAN → Y.state = 0 (тоже CLEAN), Y НЕ пересчитывается.
  - Если value direct observer'а изменилось → markDownstream через writeSignal каскадирует STALE → downstream пересчитываются. Но не дальше, чем нужно.

**Реально пересчитываются только узлы, у которых хотя бы один source value реально изменился.** Это и есть **O(changed)**.

Цена: дополнительные push'ы в Updates (PENDING нужно где-то держать). Lookup при readSignal вверх. Дополнительная state-mashining.

Solid считает что эта цена меньше чем O(total) пересчёт. Это и так — для realistic графов, где большинство derivation'ов идемпотентные.

---

## Что нужно запомнить из Части 5

1. **PENDING — это "может быть нужно пересчитать"**. Marker который позволяет downstream отложить решение до первого read или до своей очереди в drain'е.

2. **`markDownstream`** идёт ВНИЗ по графу (от source к observers) и красит **только CLEAN** узлы в PENDING. Останавливается на уже-PENDING/STALE.

3. **`lookUpstream`** идёт ВВЕРХ по графу (от node к sources) и **eagerly** ставит self в CLEAN. Потом для каждого source: если STALE → runTop, если PENDING → recurse, если CLEAN → noop.

4. **STALE vs PENDING**:
   - **STALE**: точно нужно пересчитать.
   - **PENDING**: возможно нужно пересчитать, валидировать через lookUpstream.

5. **Direct observers — STALE** (от writeSignal напрямую, S:1355). **Indirect downstream — PENDING** (от markDownstream, S:1672-1673). После того как direct observers пересчитались — они каскадируют STALE дальше через свой writeSignal только если value реально изменилось.

6. **lookUpstream eager-CLEAN** (S:1653) — оптимистично; если upstream дёрнется через runTop's writeSignal → downstream вернётся в STALE через markDownstream от того runTop'а.

7. **`ignore` parameter** в lookUpstream — защита от случайного runTop по узлу, который мы уже обрабатываем выше по stack'у (runTop в S:1531).

8. **Updates swap при readSignal lookUpstream** (S:1302-1306) — изолирует work, инициированную read'ом, от текущей drain queue.

9. **markDownstream / lookUpstream — это сердце "fine-grained" реактивности**. Без них Solid (и мы) вырождались бы в O(total) пересчёты. С ними — O(changed only).

10. **Эта часть в Flint почти один-в-один**. Это наименее "наше" из всего движка — стандартный SolidJS-style алгоритм, перенят дословно. И правильно — алгоритм хорошо документирован и доказан в production.
