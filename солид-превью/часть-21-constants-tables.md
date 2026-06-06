# Часть 21. `dom-expressions/constants.js` — таблицы, метаданные DOM

Файл: `references/dom-expressions/packages/dom-expressions/src/constants.js` (606 строк, **в основном data**).

Это **reference data file** — таблицы (Set/object) which client.js использует для decision-making. Не содержит логики, только known DOM semantics.

Хотя файл огромный, **повторяющихся patterns мало** — мы пройдёмся по каждой таблице, объясним назначение и use case в client.js.

---

## 21.1. Обзор экспортов

```js
export {
  BooleanAttributes,
  Properties,
  ChildProperties,
  getPropAlias,
  Aliases,
  DelegatedEvents,
  SVGElements,
  SVGNamespace,
  DOMElements
};
```

9 экспортов. Все используются в `assignProp` (Часть 19) для proper handling каждого prop.

---

## 21.2. `booleans` array + `BooleanAttributes` Set (S:2-47)

```js
const booleans = [
  "allowfullscreen", "async", "alpha", "autofocus", "autoplay",
  "checked", "controls", "default", "disabled", "formnovalidate",
  "hidden", "indeterminate", "inert", "ismap", "loop",
  "multiple", "muted", "nomodule", "novalidate", "open",
  "playsinline", "readonly", "required", "reversed", "seamless",
  "selected",
  "adauctionheaders", "browsingtopics", "credentialless",
  "defaultchecked", "defaultmuted", "defaultselected",
  "defer", "disablepictureinpicture", "disableremoteplayback",
  "preservespitch", "shadowrootclonable", "shadowrootcustomelementregistry",
  "shadowrootdelegatesfocus", "shadowrootserializable", "sharedstoragewritable"
];

const BooleanAttributes = new Set(booleans);
```

**Boolean HTML attributes**. По HTML spec, эти attributes don't have value — their presence/absence determines state.

Examples: `<input disabled>` (no value, vs `disabled="true"` which is incorrect).

`booleans` — lowercase **attribute** names (HTML).
`BooleanAttributes` — Set version для O(1) lookup.

Used by `setBoolAttribute` (Часть 19): when prop matches, set as `""` (presence) или remove (absence).

---

## 21.3. `Properties` Set (S:49-78)

```js
const Properties = new Set([
  // locked to properties
  "className",
  "value",

  // booleans with camelCase
  "readOnly", "noValidate", "formNoValidate", "isMap", "noModule", "playsInline",

  "adAuctionHeaders", "allowFullscreen", "browsingTopics", "defaultChecked",
  "defaultMuted", "defaultSelected", "disablePictureInPicture",
  "disableRemotePlayback", "preservesPitch", "shadowRootClonable",
  "shadowRootCustomElementRegistry", "shadowRootDelegatesFocus",
  "shadowRootSerializable", "sharedStorageWritable",

  ...booleans
]);
```

**Props, которые должны быть SET as JS properties**, not HTML attributes.

Two main reasons:
1. **Reactive properties**: `value`, `checked`, `selected` — DOM ones syncs differently when set via attribute vs property.
2. **camelCase JS properties**: `readOnly` (note: HTML attribute это lowercase `readonly`).

Также includes все `booleans` (lowercase) — fall through to camelCase mapping via PropAliases.

Used by `assignProp` (Часть 19, S:374-387) — если prop в Properties → assigned as `node[prop] = value`.

---

## 21.4. `ChildProperties` Set (S:80-85)

```js
const ChildProperties = new Set([
  "innerHTML",
  "textContent",
  "innerText",
  "children"
]);
```

**Props that affect element's children** (content). Special category — these are tricky because changing them can mess with reactive insertions.

Used by `assignProp` (Часть 19) для отдельного handling. When прил set — overrides reactive children logic.

`innerHTML` — HTML-setter, safe только если value trusted (compile-time string из JSX). User-supplied content should never go through this path.

---

## 21.5. `Aliases` object (S:88-91)

```js
const Aliases = Object.assign(Object.create(null), {
  className: "class",
  htmlFor: "for"
});
```

**Attribute aliases**. React'оподобная convention — JSX uses `className` (because `class` is reserved in JS), но HTML attribute это `class`. Translation map.

`Object.create(null)` — no prototype, fast lookups, no `__proto__` collision.

Used в `setAttribute` fallback path в `assignProp`.

---

## 21.6. `PropAliases` object (S:93-181)

Сложный mapping для **case-sensitive properties** that vary by tag.

Format:
- `{ "novalidate": { $: "noValidate", FORM: 1 } }` — для FORM tag, `novalidate` attribute maps to `noValidate` property.
- `{ "class": "className" }` — простой alias, не tag-specific.

Examples:
```js
novalidate: { $: "noValidate", FORM: 1 },
formnovalidate: { $: "formNoValidate", BUTTON: 1, INPUT: 1 },
ismap: { $: "isMap", IMG: 1 },
nomodule: { $: "noModule", SCRIPT: 1 },
playsinline: { $: "playsInline", VIDEO: 1 },
readonly: { $: "readOnly", INPUT: 1, TEXTAREA: 1 },
```

**Why tag-specific?** Same attribute может exist на multiple tags but property name differs only on **specific tags**. `novalidate` is only a property on `<form>`. On other elements — it's just an attribute.

Используется через **`getPropAlias`** function.

---

## 21.7. `getPropAlias(prop, tagName)` function (S:183-186)

```js
function getPropAlias(prop, tagName) {
  const a = PropAliases[prop];
  return typeof a === "object" ? (a[tagName] ? a["$"] : undefined) : a;
}
```

4 строки. Lookup logic:

1. Get `PropAliases[prop]`.
2. If undefined → return undefined (no alias).
3. If string → return as is (universal alias like `class` → `className`).
4. If object → check `a[tagName]` (e.g., `a.FORM` for `<form>`).
   - If truthy (tag matches) → return `a.$` (the property name).
   - Else → undefined (no alias for this tag).

Used в `assignProp` (Часть 19, S:378): determines property name when assigning.

---

## 21.8. `DelegatedEvents` Set (S:189-212)

```js
const DelegatedEvents = new Set([
  "beforeinput", "click", "dblclick", "contextmenu",
  "focusin", "focusout", "input", "keydown", "keyup",
  "mousedown", "mousemove", "mouseout", "mouseover", "mouseup",
  "pointerdown", "pointermove", "pointerout", "pointerover", "pointerup",
  "touchend", "touchmove", "touchstart"
]);
```

**~22 event names** that are eligible for delegation.

Used в `assignProp` (Часть 19, S:361): `const delegate = DelegatedEvents.has(name)`. If true → use delegation mechanism. Else → direct `addEventListener` на node.

**Why these specific events?**
- **All bubble** — required для delegation to work.
- **Common UI events** — frequently used, benefit from optimization.

**NOT delegated** (notable absentees):
- `focus`/`blur` — don't bubble (focusin/focusout are bubbling versions).
- `load`/`error` — fire on specific elements (img, script). Don't bubble.
- `scroll`/`resize` — don't bubble naturally.
- Form events (`submit`, `change`, `reset`) — bubble но have specific semantics. Custom logic preferred.

---

## 21.9. `SVGElements` Set (S:214-296)

```js
const SVGElements = new Set([
  "altGlyph", "altGlyphDef", "altGlyphItem",
  "animate", "animateColor", "animateMotion", "animateTransform",
  "circle", "clipPath", "color-profile", "cursor",
  "defs", "desc", "ellipse",
  // ... feBlend, feColorMatrix, и т.д. — все filter primitives
  "filter", "font", "font-face", "font-face-format",
  "foreignObject", "g", "glyph", "glyphRef", "hkern",
  "image", "line", "linearGradient",
  "marker", "mask", "metadata", "missing-glyph", "mpath",
  "path", "pattern", "polygon", "polyline",
  "radialGradient", "rect", "set", "stop",
  "svg", "switch", "symbol",
  "text", "textPath", "tref", "tspan", "use", "view", "vkern"
]);
```

~80 SVG element names.

**Note комментарии**:
- `// "a"` — anchor exists в обоих HTML и SVG, default to HTML.
- `// "script"` — same.
- `// "style"` — same.
- `// "title"` — same.

These are commented out — defaults to HTML element creation. `createElement('a')` creates `<a>`, not `<svg:a>`. JSX needs `<svg><a>...</a></svg>` для SVG anchor.

Used в `template()` (Часть 18, S:80): detects SVG context, uses `createElementNS`. And в `Dynamic` (Часть 14, S:144): checks if string tag is SVG для proper element creation.

---

## 21.10. `SVGNamespace` object (S:298-301)

```js
const SVGNamespace = {
  xlink: "http://www.w3.org/1999/xlink",
  xml: "http://www.w3.org/XML/1998/namespace"
};
```

**Namespace URIs for SVG attribute namespaces**.

Used в `assignProp` (Часть 19, S:389): `const ns = isSVG && prop.indexOf(":") > -1 && SVGNamespace[prop.split(":")[0]]`. Например, `xlink:href` → namespace = xlink URI → `setAttributeNS(ns, prop, value)`.

Только two NS supported — что Solid actually handles. Modern SVG mostly uses no namespace (just `href`), so это для legacy compat.

---

## 21.11. `DOMElements` Set (S:303-594)

```js
const DOMElements = new Set([
  "html", "base", "head", "link", "meta", "style", "title",
  "body", "address", "article", "aside", "footer", "header",
  "h1", "h2", "h3", "h4", "h5", "h6", "hgroup",
  "main", "nav", "section",
  "blockquote", "dd", "div", "dl", "dt", "figcaption", "figure",
  "hr", "li", "menu", "ol", "p", "pre", "ul",
  // ... ~290 элементов total
  "webview",
  // deprecated:
  "isindex", "listing", "multicol", "nextid", "noindex", "search"
]);
```

**Все HTML elements**. ~290 entries.

Includes:
- Standard HTML5 (article, section, header, etc.).
- Form elements (input, select, textarea, button, etc.).
- Media (audio, video, source, track, picture).
- Tables (table, tr, td, th, thead, etc.).
- Embedded (iframe, object, embed).
- Custom/special (webview, slot).
- **Deprecated** (isindex, listing, multicol) — оставлены для legacy compat.

Used by JSX type definitions (`jsx.d.ts`) и потенциально по some bundlers для tree-shaking.

В `client.js` напрямую не используется — но **exported для других consumers** (компилеры, type generators).

---

## 21.12. `/*#__PURE__*/` annotations

Заметь, что многие `Set`/`Object.assign` имеют `/*#__PURE__*/` comment:

```js
const BooleanAttributes = /*#__PURE__*/ new Set(booleans);
const Properties = /*#__PURE__*/ new Set([...]);
const Aliases = /*#__PURE__*/ Object.assign(Object.create(null), {...});
```

**`/*#__PURE__*/` annotation** — hint к bundler (terser, esbuild, rollup), что эта expression has no side-effects. **Tree-shaking** then can remove unused constants.

Если приложение никогда не использует `SVGElements` — bundler удалит the Set creation + 80 string literals from final bundle.

Без annotation bundler conservative — keeps everything (Set constructor might have side-effects in theory).

---

## 21.13. Use cases в client.js

Полная таблица где каждая constant используется:

| Constant | Used by | Purpose |
|---|---|---|
| `BooleanAttributes` | `setBoolAttribute` | Determine boolean attribute semantics |
| `Properties` | `assignProp` | Switch to property assignment vs attribute |
| `ChildProperties` | `assignProp` | Special handling для children-affecting props |
| `Aliases` | `assignProp` fallback | Map JSX names (className) to HTML names (class) |
| `getPropAlias` | `assignProp` | Tag-specific property name resolution |
| `DelegatedEvents` | `assignProp` event branch | Decide delegation vs direct listener |
| `SVGElements` | `template`, `Dynamic` | Detect SVG creation context |
| `SVGNamespace` | `assignProp` attribute fallback | Namespace lookup для `xlink:`/`xml:` prefixes |
| `DOMElements` | External (type generators) | Reference list for code generation |

---

## 21.14. Сравнение с Flint

Flint имеет частичные tables в `@flint/template/constants.ts` или similar. Меньше coverage:
- Booleans — partial list.
- SVG — yes (similar Set).
- DelegatedEvents — **нет** (мы не делаем delegation).
- PropAliases — несколько hardcoded в compiler.

**Потенциальный win**: portировать dom-expressions/constants — мощная foundation. ~100 LOC data, no logic. Drop-in полезно.

---

## 21.15. Файл — pure reference data

Этот файл — **read-only data**. Никакой runtime logic кроме `getPropAlias` (3 строки). Это значит:
- Easy to maintain — добавить новый element/property = добавить строку.
- Zero runtime cost — все Sets/objects pre-built на module load.
- Tree-shakeable благодаря `/*#__PURE__*/`.

Тысячи DOM elements/attributes encapsulated в structured way. Это что **позволяет** dom-expressions handle arbitrary HTML/SVG correctly.

---

## Что нужно запомнить из Части 21

1. **`constants.js` = pure reference data**. Один маленький function (`getPropAlias`), всё остальное — Sets/objects.

2. **`booleans` / `BooleanAttributes`** — HTML boolean attributes. `disabled`, `checked`, etc. Set via `setBoolAttribute`: presence (`""`) or absence.

3. **`Properties` Set** — props that should be assigned as JS properties, not HTML attributes. Includes `value`, `className`, и all camelCase versions of booleans.

4. **`ChildProperties` Set** — `innerHTML`, `textContent`, `innerText`, `children`. Special — they affect element's content, separate handling.

5. **`Aliases`** — universal map `className → class`, `htmlFor → for`. JSX naming conventions to HTML.

6. **`PropAliases` + `getPropAlias`** — **tag-specific property naming**. `novalidate` is property only on `<form>`. Conditional via `a[tagName]` check, returns `a.$` (property name) или undefined.

7. **`DelegatedEvents` Set** — ~22 events eligible для delegation. Click, input, focusin, key/mouse/pointer/touch events. All bubble naturally.

8. **NOT delegated**: focus/blur (don't bubble), load/error/scroll (don't bubble), form events (specific semantics).

9. **`SVGElements` Set** — ~80 SVG-specific element names. Excludes `a`, `script`, `style`, `title` (default to HTML). Used для SVG creation namespace detection.

10. **`SVGNamespace`** — only `xlink` и `xml`. Modern SVG mostly namespace-free.

11. **`DOMElements`** — ~290 HTML elements. Reference list. Used by JSX type generators, not used directly в client.js.

12. **`/*#__PURE__*/`** annotations enable tree-shaking. Unused tables eliminated from bundle.

13. **Object.create(null)** для Aliases/PropAliases — no prototype, no `__proto__` confusion, marginally faster lookups.

14. **Flint gap**: partial tables, no delegation. Portировать dom-expressions/constants = easy win (~100 LOC data, no logic).
