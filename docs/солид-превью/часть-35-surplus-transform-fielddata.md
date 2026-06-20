# Часть 35. Surplus Transform + FieldData — `transform.ts` + `fieldData.ts`

Файлы:
- `references/surplus/src/compiler/transform.ts` (175 строк)
- `references/surplus/src/compiler/fieldData.ts` (156 строк)

После parsing AST идёт через **transform stage** — series of small mutations preparing AST для codeGen. Plus `fieldData.ts` определяет **как каждый attribute должен быть set** (property vs attribute vs special handling).

---

## 35.1. Архитектурная идея — composable transforms

```ts
const tf = [
    determineElementRole,
    trimTextNodes,
    collapseExtraWhitespaceInTextNodes,
    removeEmptyTextNodes,
    translateHTMLEntitiesToUnicodeInTextNodes,
    promoteTextOnlyContentsToTextContentProperties
].reverse().reduce((tf, fn) => fn(tf), Copy);
```

**Functional composition**. Each transform is a **decorator** taking a Copy object, returning extended Copy.

Chain composed from `Copy` (identity transform) wrapping outwards.

`.reverse()` because reduce applies left-to-right but composition wraps right-to-left. First in array = outermost wrap = applied **last** during walk.

Wait, let me re-check. `[A, B, C].reverse() = [C, B, A]`. Then `reduce((tf, fn) => fn(tf), Copy)`:
- Iteration 1: tf = C(Copy)
- Iteration 2: tf = B(C(Copy))
- Iteration 3: tf = A(B(C(Copy)))

So final tf = `A(B(C(Copy)))`. When we call `tf.JSXElement(node)`:
- Calls A's JSXElement first (outermost).
- A calls `tx.JSXElement` where tx = B(C(Copy)).
- B calls C's JSXElement.
- C calls Copy's JSXElement.

So **first transform in array runs first**. Order semantically correct.

This is **algebraic transform composition** — clean functional pattern.

---

## 35.2. Regex patterns (S:9-14)

```ts
const rx = {
    trimmableWS     : /^\s*?\n\s*|\s*?\n\s*$/g,
    extraWs         : /\s\s+/g,
    htmlEntity      : /(?:&#(\d+);|&#x([\da-fA-F]+);|&(\w+);)/g,
    subcomponent    : /(^[A-Z])|\./
};
```

- **`trimmableWS`** — whitespace before/after newline.
- **`extraWs`** — multiple whitespace chars.
- **`htmlEntity`** — three forms: `&#123;` (decimal), `&#xAB;` (hex), `&amp;` (named).
- **`subcomponent`** — starts с uppercase OR contains dot. Same convention as Solid (Часть 23).

---

## 35.3. `Copy` — identity transform (S:17-72)

```ts
const Copy = {
    Program(node : AST.Program) {
        return { type: AST.Program, segments: this.CodeSegments(node.segments) };
    },
    CodeSegments(segments : AST.CodeSegment[]) {
        return segments.map(node => 
            node.type === AST.CodeText ? this.CodeText(node) : 
            this.JSXElement(node, null));
    },
    EmbeddedCode(node : AST.EmbeddedCode) {
        return { type: AST.EmbeddedCode, segments: this.CodeSegments(node.segments) };
    },
    JSXElement(node : AST.JSXElement, parent : AST.JSXElement | null) : AST.JSXElement {
        return { 
            ...node,
            fields: node.fields.map(p => this.JSXField(p, node)),
            references: node.references.map(r => this.JSXReference(r)),
            functions: node.functions.map(f => this.JSXFunction(f)),
            content: node.content.map(c => this.JSXContent(c, node))
        };
    },
    // ... type dispatchers и leaf methods
};
```

### Pattern: Visitor through `this`

Each method **uses `this`** to call sub-visitors:
- `Program` calls `this.CodeSegments`.
- `CodeSegments` calls `this.CodeText` or `this.JSXElement`.
- `JSXElement` calls `this.JSXField`, `this.JSXReference`, etc.

When a decorator overrides one method (say `JSXElement`), и в it calls `tx.JSXElement.call(this, node, parent)`:
- `tx.JSXElement` is original (Copy's).
- `.call(this, ...)` — passes **current `this`** (outer decorated object) so sub-calls use overridden methods.

This is **classic Visitor pattern through prototypal `this`**. Allows decorator to override one method, other methods continue working.

### Recursive shallow copies

`{ ...node, fields: node.fields.map(...) }` — spread node, override fields с mapped version. Recurse into children.

Every visit returns **new objects**. Immutable transformation.

---

## 35.4. `determineElementRole(tx)` (S:88-100)

```ts
function determineElementRole(tx : Copy) : Copy {
    return {
        ...tx,
        JSXElement(node, parent) {
            const kind = 
                rx.subcomponent.test(node.tag) ? AST.JSXElementKind.SubComponent :
                svgOnlyTagRx.test(node.tag)    ? AST.JSXElementKind.SVG :
                parent && parent.kind === AST.JSXElementKind.SVG && parent.tag !== svgForeignTag ? AST.JSXElementKind.SVG :
                AST.JSXElementKind.HTML;
            return tx.JSXElement.call(this, { ...node, kind }, parent);
        }
    }
}
```

**Determines `kind`** (HTML / SVG / SubComponent) для каждого element.

Decision tree:
1. **Subcomponent** if name uppercase или dotted (`MyComp`, `Mod.Sub`).
2. **SVG** if name in `svgOnlyTagRx` (predefined list).
3. **SVG inherited** if parent SVG AND parent не `svgForeignTag` (`<foreignObject>` switches back to HTML).
4. **HTML** default.

`svgOnlyTagRx`, `svgForeignTag` — from `domRef.ts`.

After determining → call original JSXElement with updated kind, **passing parent для child SVG inheritance**.

---

## 35.5. `trimTextNodes(tx)` (S:102-116)

```ts
function trimTextNodes(tx : Copy) : Copy {
    return { 
        ...tx, 
        JSXElement(node, parent) { 
            if (node.tag !== 'pre') {
                const content = node.content.map(c =>
                    c.type === AST.JSXText ? { ...c, text: c.text.replace(rx.trimmableWS, '') } : c
                );
                node = { ...node, content };
            }
            return tx.JSXElement.call(this, node, parent);
        }
    };
}
```

For non-`<pre>` elements: trim whitespace **around newlines** in text children.

Input HTML с multi-line content:
```html
<div>
  Hello
</div>
```

After trim:
```html
<div>Hello</div>
```

`rx.trimmableWS` matches whitespace+newline at start OR end.

`<pre>` excluded — preserves formatting.

---

## 35.6. `collapseExtraWhitespaceInTextNodes(tx)` (S:118-133)

For non-`<pre>` elements: collapse multiple whitespace chars into single space.

```html
<span>foo    bar</span>
```

Becomes:
```html
<span>foo bar</span>
```

---

## 35.7. `removeEmptyTextNodes(tx)` (S:135-144)

```ts
function removeEmptyTextNodes(tx : Copy) : Copy {
    return {
        ...tx,
        JSXElement(node, parent) {
            let content = node.content.filter(c => c.type !== AST.JSXText || c.text !== '');
            node = { ...node, content };
            return tx.JSXElement.call(this, node, parent);
        }
    }
}
```

After trim + collapse, some text nodes become empty string. Filter them out.

Result: cleaner AST. Less work для codeGen.

---

## 35.8. `translateHTMLEntitiesToUnicodeInTextNodes(tx)` (S:146-160)

```ts
function translateHTMLEntitiesToUnicodeInTextNodes(tx : Copy) : Copy {
    return {
        ...tx,
        JSXText(node) {
            const text = node.text.replace(rx.htmlEntity, (entity, dec, hex, named) =>
                dec ? String.fromCharCode(parseInt(dec, 10)) :
                hex ? String.fromCharCode(parseInt(hex, 16)) :
                htmlEntites[named] ||
                entity
            );
            if (text !== node.text) node = { ...node, text };
            return tx.JSXText.call(this, node);
        }
    }
}
```

Resolves HTML entities:
- `&#123;` (decimal) → char code 123.
- `&#xAB;` (hex) → char code 0xAB.
- `&amp;` (named) → lookup в `htmlEntites` table (from domRef.ts) → "&".
- **Unknown named** → keep as-is.

Это compile-time entity resolution. Runtime DOM не нужно делать entity decoding для known names. Smaller output.

---

## 35.9. `promoteTextOnlyContentsToTextContentProperties(tx)` (S:162-175)

```ts
function promoteTextOnlyContentsToTextContentProperties(tx : Copy) : Copy {
    return {
        ...tx,
        JSXElement(node, parent) {
            const content0 = node.content[0];
            if (node.kind === AST.JSXElementKind.HTML && node.content.length === 1 && content0.type === AST.JSXText) {
                var text = this.JSXText(content0),
                    textContent = { type: AST.JSXStaticField, name: "textContent", attr: false, namespace: null, value: codeStr(text.text) };
                node = { ...node, fields: [ ...node.fields, textContent ], content: [] };
            }
            return tx.JSXElement.call(this, node, parent);
        }
    };
}
```

**Optimization**: если HTML element имеет **exactly one text child**, convert that text to **`textContent` property**.

Before:
```ts
JSXElement {
  tag: "div",
  content: [JSXText { text: "Hello" }]
}
```

After:
```ts
JSXElement {
  tag: "div",
  fields: [JSXStaticField { name: "textContent", value: '"Hello"' }],
  content: []
}
```

Why? codeGen can emit `_el.textContent = "Hello"` vs creating text node + appendChild. Single property assignment **faster**.

`codeStr(text)` — utility (in codeGen) wraps text в JS string literal с proper escaping.

---

## 35.10. `transform(node, opt)` — entry (S:86)

```ts
export const transform = (node : AST.Program, opt : Params) => tf.Program(node);
```

One-liner. Apply composed transform to Program node.

---

## 35.11. `fieldData.ts` — attribute classification (156 строк)

Determines **HOW to set каждый attribute** (property assignment vs setAttribute vs special handling).

### `FieldFlags` enum (S:3-10)

```ts
export const enum FieldFlags {
    Type      = 3,        // bottom 2 bits encode field type
    Property  = 0,
    Attribute = 1,
    Ignore    = 2,
    Assign    = 3
}
```

**Bit encoding** — bottom 2 bits = type:
- **`Property`** (0) — set via `node[name] = value`.
- **`Attribute`** (1) — set via `node.setAttribute(name, value)`.
- **`Ignore`** (2) — special handling (ref, fn — already processed separately).
- **`Assign`** (3) — assign value of object to multiple sub-properties (style).

`Type = 3` mask for extracting.

### `FieldData` type (S:12)

```ts
export type FieldData = [ string, string | null, FieldFlags ];
```

Tuple: `[name, namespace, flags]`.
- `name` — final attribute/property name (may be aliased).
- `namespace` — для namespaced attrs (xlink, xml).
- `flags` — FieldFlags.

---

## 35.12. Pre-seeded caches (S:14-110)

```ts
const htmlFieldCache = {
    style           : [ 'style'          , null, FieldFlags.Assign    ],
    ref             : [ 'ref'            , null, FieldFlags.Ignore    ],
    fn              : [ 'fn'             , null, FieldFlags.Ignore    ],
    // attr compat
    class           : [ 'className'      , null, FieldFlags.Property  ],
    for             : [ 'htmlFor'        , null, FieldFlags.Property  ],
    "accept-charset": [ 'acceptCharset'  , null, FieldFlags.Property  ],
    "http-equiv"    : [ 'httpEquiv'      , null, FieldFlags.Property  ],
    // React oddities
    onDoubleClick   : [ 'ondblclick'     , null, FieldFlags.Property  ],
    spellCheck      : [ 'spellcheck'     , null, FieldFlags.Property  ],
    // ...
}
```

**HTML cache**: ~13 special cases:
- **`style`** → Assign (multi-property handling).
- **`ref` / `fn`** → Ignore (handled separately at compile).
- **`class` → `className`**, **`for` → `htmlFor`**, etc. — JSX attribute to DOM property name mapping.
- **React-compat oddities**: `onDoubleClick` → `ondblclick`, etc.

```ts
svgFieldCache = {
    style        : [ 'style'      , null, FieldFlags.Assign    ],
    ref          : [ 'ref'        , null, FieldFlags.Ignore    ],
    fn           : [ 'fn'         , null, FieldFlags.Ignore    ],
    className    : [ 'class'      , null, FieldFlags.Attribute ],
    htmlFor      : [ 'for'        , null, FieldFlags.Attribute ],
    tabIndex     : [ 'tabindex'   , null, FieldFlags.Attribute ],
    // ~60 SVG attrs с eccentric casing
    allowReorder : [ 'allowReorder', null, FieldFlags.Attribute ],
    // ...
}
```

**SVG cache**: ~70 entries. Mostly camelCase SVG attribute names that must be **preserved as-is** (browser cares about case для SVG attrs unlike HTML).

`className`/`htmlFor`/`tabIndex` mapped to attribute form (SVG uses `class`/`for`/`tabindex` attributes, not properties).

---

## 35.13. Detection regexes (S:112-117)

```ts
const
    attributeOnlyRx = /-/,
    deepAttrRx = /^style-/,
    isAttrOnlyField = (field : string) => attributeOnlyRx.test(field) && !deepAttrRx.test(field),
    propOnlyRx      = /^(on|style)/,
    isPropOnlyField = (field : string) => propOnlyRx.test(field),
    propPartRx      = /[a-z][A-Z]/g,
    getAttrName     = (field : string) => field.replace(propPartRx, m => m[0] + '-' + m[1]).toLowerCase(),
    jsxEventPropRx  = /^on[A-Z]/,
    attrPartRx      = /\-(?:[a-z]|$)/g,
    getPropName     = (field : string) => {
        var prop = field.replace(attrPartRx, m => m.length === 1 ? '' : m[1].toUpperCase());
        return jsxEventPropRx.test(prop) ? prop.toLowerCase() : prop;
    };
```

### Field type detection

**`isAttrOnlyField(field)`**: contains dash, NOT starting с `style-`.
- `data-foo` → true (attribute).
- `style-color` → false (special — deep prop).

**`isPropOnlyField(field)`**: starts с `on` или `style`.
- `onClick` → true (event prop).
- `style` → true (object assign).
- `styleColor` → true.

### Naming conversions

**`getAttrName(field)`**: convert camelCase to kebab-case.
- `dataFoo` → `data-foo`.
- `clipPathUnits` → `clip-path-units`.

**`getPropName(field)`**: convert kebab-case to camelCase. Special-case events to lowercase.
- `data-foo` → `dataFoo`.
- `on-click` → `onClick` → then lowercased to `onclick` (events are always lowercase в DOM).
- `class-list` → `classList`.

---

## 35.14. Builders (S:127-139)

```ts
deepPropRx      = /^(style)([A-Z])/,
buildPropData   = (prop : string) : FieldData => { 
    var m = deepPropRx.test(prop) ? deepPropRx.exec(prop) : null; 
    return m ? [ m[2].toLowerCase() + prop.substr(m[0].length), m[1], FieldFlags.Property ] : [ prop, null, FieldFlags.Property ]; 
};
```

(Logic: `buildPropData(prop)` — builds FieldData for property assignment.)

If matches `^(style)([A-Z])` (e.g., `styleColor`):
- Splits into `style` + `Color`.
- Returns `["color", "style", Property]`.
- Means: assign to `node.style.color`.

This is **deep property assignment** — `styleColor={red}` → `node.style.color = red`.

Else: regular property — `[name, null, Property]`.

```ts
attrNamespaces  = {
    xlink: "http://www.w3.org/1999/xlink",
    xml:   "http://www.w3.org/XML/1998/namespace",
} as { [ name : string ] : string },
attrNamespaceRx = new RegExp(`^(${Object.keys(attrNamespaces).join('|')})-(.*)`),
```

(Logic: `buildAttrData(attr)` — builds FieldData для attribute setting.)

Check `^(xlink|xml)-(.*)`:
- If matches `xlink-href` → `["href", "xlink-namespace-uri", Attribute]`.
- Means: use `node.setAttributeNS(xlinkNS, "href", value)`.

Else: regular attribute.

---

## 35.15. `getFieldData(field, svg)` (S:142-157)

```ts
export const 
    getFieldData = (field : string, svg : boolean) : FieldData => {
        let cache  = svg ? svgFieldCache : htmlFieldCache,
            cached = cache[field];

        if (cached) return cached;

        let attr =  svg && !isPropOnlyField(field)
                || !svg && isAttrOnlyField(field),
            name = attr ? getAttrName(field) : getPropName(field);

        if (name !== field && (cached = cache[name])) return cached;

        let data = attr ? buildAttrData(name) : buildPropData(name);

        return cache[field] = data;
    }
```

**Main entry**. Given field name + SVG flag → returns FieldData tuple.

### Logic

1. **Cache lookup direct** — if exists, return.
2. **Determine attribute vs property**:
   - SVG default: **attribute** (SVG uses attribs mostly), unless prop-only field (events, style).
   - HTML default: **property** (DOM properties for performance), unless attr-only field (has dash like `data-*`).
3. **Convert name** to canonical form (camelCase для props, kebab-case для attrs).
4. **Cache lookup canonical** — maybe pre-seeded under canonical form.
5. **Build new FieldData** через `buildAttrData` or `buildPropData`.
6. **Cache** under original field name for future lookups.

### Caching strategy

**Two-level cache**:
- Original field name (`classList`).
- Canonical form (`class-list` если first converted).

Both map to same FieldData. Avoids recomputing для repeated lookups.

---

## 35.16. Polный transform pipeline

**Input AST** (after parse):
```ts
JSXElement {
  tag: "div",
  content: [
    JSXText { text: "  \n  " },
    JSXText { text: "Hello   World" },
    JSXText { text: "\n  " }
  ],
  kind: HTML,
  ...
}
```

**After `determineElementRole`**: kind stays HTML.

**After `trimTextNodes`**: empty leading + trailing text nodes.

**After `collapseExtraWhitespaceInTextNodes`**: "Hello World" (single space).

**After `removeEmptyTextNodes`**: only "Hello World" text remains.

**After `translateHTMLEntitiesToUnicodeInTextNodes`**: no entities → unchanged.

**After `promoteTextOnlyContentsToTextContentProperties`**:
```ts
JSXElement {
  tag: "div",
  fields: [JSXStaticField { name: "textContent", value: '"Hello World"' }],
  content: [],
  kind: HTML,
  ...
}
```

Final form — single text child promoted to property. codeGen can emit `_el.textContent = "Hello World"` instead of textNode creation.

---

## 35.17. Сравнение с Solid (Babel plugin)

Babel plugin has equivalent transforms scattered across `transformAttributes` и `transformChildren`:

| Surplus transform | Solid equivalent |
|---|---|
| `determineElementRole` | Implicit (через `isComponent`, `SVGElements.has`) |
| `trimTextNodes` + `collapseExtraWhitespaceInTextNodes` | Не делается at compile (whitespace preserved) |
| `removeEmptyTextNodes` | `filterChildren` (similar) |
| `translateHTMLEntitiesToUnicodeInTextNodes` | Не делается at compile (browser handles) |
| `promoteTextOnlyContentsToTextContentProperties` | Не явно — text inlined в template HTML |

**Surplus does more compile-time work** на text content. Solid relies on browser parsing of template HTML — text там already efficient.

**For Surplus** (which uses createElement, not template) — text optimizations matter. textContent property setting **faster** than createTextNode + appendChild.

---

## 35.18. Сравнение `fieldData.ts` vs `dom-expressions/constants.js`

Surplus `fieldData.ts`:
- ~80 hardcoded entries (HTML + SVG).
- Caching with derivation.
- Encodes property vs attribute decision + namespace.

dom-expressions `constants.js` (Часть 21):
- Sets/objects: `Properties`, `ChildProperties`, `Aliases`, `PropAliases`, `DelegatedEvents`, `SVGElements`, `DOMElements`, etc.
- More comprehensive (~290 HTML elements).
- Separate concerns (properties Set, aliases dictionary, events Set).

**Surplus's approach more compact** — single tuple type encodes everything. Solid's more granular — separate Sets для different categories.

**Trade-off**: Surplus's encoding more efficient runtime lookup. Solid's more flexible — easier to query subsets.

---

## 35.19. Lessons from Surplus transforms

1. **Composable transforms** через `[A, B, C].reverse().reduce(...)` — functional pattern. Each transform decorates the previous.

2. **Visitor through `this`** — `tx.JSXElement.call(this, node, parent)` ensures sub-visitors use outer overrides.

3. **Identity Copy as base** — provides full traversal, decorators override specific methods.

4. **Small, focused transforms** — each does ONE thing. Easy to add/remove/reorder.

5. **Compile-time text processing**: trim whitespace, collapse spaces, decode entities, promote textContent. Все done at compile, не runtime.

6. **`textContent` promotion** — single text child becomes property assignment. Faster runtime.

7. **`<pre>` excluded from whitespace processing** — preserves formatting.

8. **Two-level cache в getFieldData**: direct + canonical. Avoids redundant lookups.

9. **Bit-packed flags**: 2 bits для type. Allows future extension с upper bits.

10. **Field naming dual conversions**: camelCase ↔ kebab-case. Different для props vs attrs.

11. **Deep property pattern**: `styleColor` → `node.style.color`. Allows fine-grained style updates.

12. **Namespaced attribute pattern**: `xlink-href` → `setAttributeNS(xlinkNS, "href", ...)`.

---

## 35.20. Borrowings для Flint?

1. **Composable transform pattern** — для нашего jsx-compiler, если будем добавлять multiple passes. Currently monolithic в одной функции.

2. **`textContent` promotion** — easy win, ~20 LOC, runtime perf gain.

3. **Compile-time entity decoding** — fewer runtime entity tables needed.

4. **Whitespace normalization at compile** — smaller bundles, fewer runtime text nodes.

5. **`getFieldData`-style centralized field metadata** — clean encoding. У нас разбросано по compiler/runtime.

All are **incremental improvements** if we want to optimize compiler output further.

---

## Что нужно запомнить из Части 35

1. **transform.ts = 6 composable transforms** chained via reduce. Functional decorator pattern.

2. **`Copy` is identity visitor** — `this`-based dispatch. Decorators override specific methods.

3. **`determineElementRole`** sets kind: HTML/SVG/SubComponent. Inheritance through parent. `<foreignObject>` switches back.

4. **`trimTextNodes`** + **`collapseExtraWhitespaceInTextNodes`** — clean up source whitespace. `<pre>` excluded.

5. **`removeEmptyTextNodes`** — filter out empty text после trim.

6. **`translateHTMLEntitiesToUnicodeInTextNodes`** — resolve `&amp;`/`&#123;` at compile. Runtime saves.

7. **`promoteTextOnlyContentsToTextContentProperties`** — text-only children become `textContent` property. Faster setter than createTextNode.

8. **`fieldData.ts` classifies attributes** — Property/Attribute/Ignore/Assign. Bit-packed flags.

9. **`FieldData = [name, namespace, flags]`** tuple. Single encoding для name, NS, classification.

10. **Pre-seeded caches** (HTML + SVG) — ~80 entries combined.

11. **`getFieldData(field, svg)` cascading lookup**: direct cache → canonical form cache → build new.

12. **Field naming conversions**: camelCase ↔ kebab-case. `propPartRx` + `attrPartRx`.

13. **Deep property pattern**: `styleColor` → `style.color`. Allows fine-grained без object syntax.

14. **Namespaced attributes**: `xlink-href` → `setAttributeNS`. XML/xlink namespaces.

15. **Visitor через `this`-binding** — `tx.JSXElement.call(this, ...)` allows decorators to override.

16. **Surplus does more compile-time text processing** vs Solid (которое relies on browser template parsing).
