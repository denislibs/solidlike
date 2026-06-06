# Часть 33. Surplus Overview + compile.ts + tokenize.ts + AST.ts + sourcemap.ts

Файлы:
- `references/surplus/README.md` (overview)
- `references/surplus/src/compiler/compile.ts` (36 строк) — orchestrator
- `references/surplus/src/compiler/tokenize.ts` (40 строк) — tokenizer
- `references/surplus/src/compiler/AST.ts` (109 строк) — AST node types
- `references/surplus/src/compiler/sourcemap.ts` (110 строк) — source maps

**Surplus** — это **JSX framework by Adam Haile** (того же, кто создал S.js). **Прямой предок Solid'а**. До того как Ryan Carniato сделал Solid, был Surplus — Adam'а собственный framework для JSX + S.js.

Surplus → Solid lineage:
- **Surplus.compiler** → babel-plugin-jsx-dom-expressions (Части 22-29).
- **Surplus.runtime** → dom-expressions/client.js (Части 18-19).
- **S.js reactivity** → перенесена в Solid (Часть 1-12).

Изучая Surplus, мы видим **исходную форму** того, что Ryan Carniato потом эволюционировал в Solid.

---

## 33.1. Архитектура Surplus

```
Surplus
├── compiler (1900 LOC)
│   ├── tokenize.ts (40)   — regex-based tokenizer
│   ├── parse.ts (423)     — recursive descent parser
│   ├── AST.ts (109)       — AST node types
│   ├── transform.ts (175) — JSX → DOM transformations
│   ├── codeGen.ts (357)   — code generation
│   ├── domRef.ts (489)    — DOM element/attribute metadata
│   ├── fieldData.ts (156) — field categorization
│   ├── sourcemap.ts (110) — source map generation
│   └── compile.ts (36)    — orchestrator
└── runtime (800 LOC)
    ├── content.ts (415)   — DOM content insertion
    ├── insert.ts (152)    — content/text insertion logic
    ├── fieldData.ts (156) — runtime field metadata
    ├── spread.ts (35)     — spread attribute handler
    ├── dom.ts (37)        — DOM creation helpers
    └── index.ts (5)       — barrel export
```

**Total: 2695 LOC**. Compact compared to Babel plugin (4194 LOC) + dom-expressions (1241 LOC) = 5435 LOC for Solid's equivalent.

**Почему Surplus меньше**:
- Single-target (DOM only). No SSR, no Universal renderer.
- No hydration.
- No event delegation system (uses direct `addEventListener`).
- Custom parser (not Babel).
- Minimal API surface.

---

## 33.2. Surplus mental model — README key insight

From README:

> Surplus treats JSX like a macro language for native DOM instructions.

Pure transformation: JSX → DOM operations. No virtual DOM, no diff, no reconciler. Direct.

Example:
```jsx
const div = <div className={className()}/>;
// compiles to:
const div = (() => {
    var __ = document.createElement("div");
    S(() => {
        __.className = className();
    });
    return __;
})();
```

**Notice**:
- IIFE wrapper для each JSX expression.
- `__` — single placeholder name (always reused per IIFE).
- `S(() => ...)` — S.js computation для reactive prop.
- No template hoisting! Each element via `createElement`.

This is **closer to Solid'овский universal target** (Часть 28) than DOM target. Surplus does NOT have template cloning optimization.

Wait — let me check. Reading more of README:

```jsx
const input = <input type="text"/>;
// compiles to:
const input = (() => {
    var __ = document.createElement("input");
    __.type = "text";
    return __;
})();
```

Confirmed: **direct createElement calls** для каждого element. Surplus pre-dates Solid'овский template-cloning optimization.

**Solid'а innovation #1** over Surplus: **template hoisting + cloneNode**. ~5-10× faster for static-heavy templates (Часть 18, 25).

---

## 33.3. `compile.ts` — orchestrator (36 строк)

```ts
import { tokenize } from './tokenize';
import { parse } from './parse';
import { transform } from './transform';
import { codeGen } from './codeGen';
import * as sourcemap from './sourcemap';

export interface Options {
    sourcemap?  : 'extract' | 'append' | null,
    sourcefile? : string,
    targetfile? : string
}

export interface Params {
    sourcemap  : 'extract' | 'append' | null,
    sourcefile : string,
    targetfile : string
}

export function compile(str : string, opts? : Options) {
    opts = opts || {};
    const params = {
        sourcemap:  opts.sourcemap || null,
        sourcefile: opts.sourcefile || 'in.js',
        targetfile: opts.targetfile || 'out.js'
    } as Params;

    const toks = tokenize(str, params),
        ast = parse(toks, params),
        ast2 = transform(ast, params),
        code = codeGen(ast2, params),
        out = params.sourcemap === 'extract' ? sourcemap.extractMap(code, str, params) :
              params.sourcemap === 'append'  ? sourcemap.appendMap(code, str, params) :
              code;

    return out;
}
```

**Pipeline в одной функции**:
1. **tokenize** — string → tokens.
2. **parse** — tokens → AST.
3. **transform** — AST → transformed AST.
4. **codeGen** — transformed AST → JS code string.
5. **sourcemap** (optional) — extract или append map.

**Linear pipeline. No visitor pattern.** Vs Babel plugin (visitor-based, multi-pass).

`Options` vs `Params` — public optional vs internal required. Defaults filled before passing down.

### Key difference vs Babel plugin

- **Babel**: hooks into Babel AST через visitor. JSX nodes already parsed by Babel.
- **Surplus**: **owns the entire pipeline**. Reads source string, tokenizes itself, parses JSX-aware.

**Pro**: zero Babel dependency. Smaller, faster startup.
**Con**: ничего else parsed correctly. `await`, modern syntax may break. Limited to JSX-on-top-of-old-JS.

---

## 33.4. `tokenize.ts` — regex tokenizer (40 строк)

```ts
import { Params } from './compile';

const tokensRx = /<\/?(?=\w)|\/?>|<!--|-->|=|\{\.\.\.|\)|\(|\[|\]|\{|\}|"|'|`|\$|\/\/|\n|\/\*|\*\/|(?:[^<>=\/()[\]{}"'`$\n*-]|(?!-->)-|\/(?![>/*])|\*(?!\/)|(?!<\/?\w|<!--)<\/?)+/g;

export function tokenize(str : string, opts : Params) {
    var toks = str.match(tokensRx);
    return toks || [];
}
```

**Только 3 строки логики.** Один regex captures **все tokens**:
- `<\/?(?=\w)` — `<` or `</` followed by word char (JSX tag opener).
- `\/?>` — `>` or `/>` (JSX tag closer).
- `<!--` / `-->` — JSX comments.
- `=` — attribute assignment.
- `\{\.\.\.` — spread attribute opener `{...`.
- `(` `)` `[` `]` `{` `}` — bracket pairs.
- `"` `'` `` ` `` — string delimiters.
- `$` — для template literal interpolation.
- `//` `\n` — line comment.
- `/*` `*/` — block comment.
- **Miscellaneous fallback** — captures any non-token characters until next token boundary.

`g` flag — global match. `str.match(regex)` returns array of all matches.

### Approach

**Doesn't lex completely** — keeps strings, numbers, identifiers все merged as "misc" tokens. Just splits на potential JSX boundaries + grammar punctuation. Parser handles meaning.

**Single-pass, regex-only**. Compare to Babel'овский comprehensive lexer/parser (50k+ LOC). Surplus's deliberately minimal — only knows what it needs для JSX detection.

**Limitation**: cannot handle code that doesn't fit the regex. For example, regex literals confuse `/` patterns. Template literals confuse `${`. Surplus has caveats about supported syntax.

This is **the price of standalone parsing** — no Babel infrastructure to lean on.

---

## 33.5. `AST.ts` — AST node types (109 строк)

```ts
import { LOC } from './parse';

// ESTree compliant

export const Program = 'Program' as 'Program';
export interface Program {
    type : typeof Program;
    segments : CodeSegment[];
}

export type CodeSegment = CodeText | JSXElement;

export const CodeText = 'CodeText' as 'CodeText';
export interface CodeText { 
    type : typeof CodeText;
    text : string; 
    loc : LOC;
}

export const EmbeddedCode = 'EmbeddedCode' as 'EmbeddedCode';
export interface EmbeddedCode {
    type : typeof EmbeddedCode;
    segments : CodeSegment[];
}

export type JSXField = JSXStaticField | JSXDynamicField | JSXStyleProperty | JSXSpread;
export type JSXContent = JSXElement | JSXComment | JSXText | JSXInsert;

export enum JSXElementKind {
    HTML,
    SVG,
    SubComponent
}

export const JSXElement = 'JSXElement' as 'JSXElement';
export interface JSXElement {
    type : typeof JSXElement;
    tag : string;
    fields : JSXField[];
    references : JSXReference[];
    functions : JSXFunction[];
    content : JSXContent[];
    kind : JSXElementKind;
    loc : LOC;
}
```

### Top-level types

- **`Program`** — root AST. Array of `CodeSegment`.
- **`CodeSegment`** = `CodeText | JSXElement` — either JS code (text) or JSX element.

**Key insight**: Surplus AST не attempts полный JS parsing. It just identifies **CodeText** chunks (everything that isn't JSX) and **JSXElement** chunks (the JSX bits). CodeText passed through unchanged.

This is **minimal-intervention parsing** — only what's needed for JSX transformation.

### JSX nodes

- **`JSXElement`** — `<tag>...</tag>`. Has tag, fields, content, kind (HTML/SVG/SubComponent).
- **`JSXText`** — plain text between tags.
- **`JSXComment`** — `<!-- ... -->`.
- **`JSXInsert`** — `{expr}` content insertion.

### JSXField types

```ts
export type JSXField = JSXStaticField | JSXDynamicField | JSXStyleProperty | JSXSpread;
```

- **`JSXStaticField`** — `name="value"`. Static string value.
- **`JSXDynamicField`** — `name={expr}`. Reactive value.
- **`JSXStyleProperty`** — `style:foo={expr}` или similar style namespacing.
- **`JSXSpread`** — `{...obj}`.

### Mixed-type fields

```ts
export interface JSXElement {
    fields : JSXField[];
    references : JSXReference[];
    functions : JSXFunction[];
    content : JSXContent[];
    // ...
}
```

**Three separate arrays** for different attribute kinds:
- **`fields`** — regular attrs (static/dynamic/style/spread).
- **`references`** — `ref={fn}` attributes. Separated because they have special compilation logic (element references).
- **`functions`** — `fn={...}` function attributes (deferred until DOM exists).

This pre-categorization simplifies later compilation.

### `EmbeddedCode`

```ts
export const EmbeddedCode = 'EmbeddedCode' as 'EmbeddedCode';
export interface EmbeddedCode {
    type : typeof EmbeddedCode;
    segments : CodeSegment[];
}
```

Used for **expressions inside JSX** (`{...}`). It's a list of segments — which can themselves contain nested JSX elements! 

Recursive structure: `<div>{cond ? <span/> : null}</div>` →
```
JSXElement(div) {
  content: [
    JSXInsert {
      code: EmbeddedCode {
        segments: [
          CodeText("cond ? "),
          JSXElement(span) { ... },
          CodeText(" : null")
        ]
      }
    }
  ]
}
```

JSX nodes can be nested inside expressions inside JSX. **Recursive descent**.

### LOC

```ts
import { LOC } from './parse';
```

Source location info. Used for sourcemap generation. Every AST node has `loc: LOC` for position tracking.

### ESTree compliant comment (S:3)

```ts
// ESTree compliant
```

Surplus AST follows ESTree (JavaScript AST standard). Each node has `type: 'NodeName'` field. Compatible с standard tooling.

Uses **string singletons** (`'JSXElement' as 'JSXElement'`) — same string instance reused, both runtime check (`if (node.type === JSXElement)`) and TypeScript discriminator работают.

---

## 33.6. `sourcemap.ts` — source map generation (110 строк)

**Generates Source Map v3 format** для debugging.

### `locationMark(loc)` (S:10-12)

```ts
export function locationMark(loc : LOC) {
    return " " + loc.line + "," + loc.col + " ";
}
```

Generates **NULL-byte-delimited marker** like `\0LINE,COL\0`. Inserted into generated code между tokens — позже extracted, removed, и converted to actual source map entries.

` ` (NUL byte) chosen because it never appears in valid JS source. Safe delimiter.

### `extractMappings(embedded)` (S:14-61)

Walks code, finds NUL-marked positions, builds VLQ-encoded mapping strings.

For each newline OR marker:
- Newline → push current line array, reset state.
- Marker → compute relative offsets (generated col delta, source line delta, source col delta), VLQ-encode them, push.

After walking: join по `;` (line separator), arrays joined по `,` (segment separator).

This produces the `mappings` field of source map v3.

### `vlq(num)` (S:93-110)

VLQ (Variable Length Quantity) encoding. Two-step:

1. **Sign bit handling**: negative numbers → `(-num << 1) + 1`, positive → `num << 1`. LSB carries sign.

2. **Base32 encoding**: split number into 5-bit digits (base 32). All digits except last use `vlqContinuationDigits` ("g-z0-9+/"). Last digit uses `vlqFinalDigits` ("A-Z_$").

Result: short string. `0` → "A". `1` → "C". `-1` → "D". etc.

This is **standard source map encoding** algorithm. Surplus implements it inline (no library dependency).

### `extractMap` / `appendMap` (S:63-91)

Two modes:
- **`extractMap`**: return `{ src, map }` separate — caller writes map file separately.
- **`appendMap`**: inline data URL `//# sourceMappingURL=data:application/json,...` appended to src.

Source map v3 object format:
```ts
{
    version: 3,
    file: 'out.js',
    sources: ['in.js'],
    sourcesContent: [/* original code */],
    names: [],
    mappings: '...' /* VLQ-encoded */
}
```

### Why custom implementation

Saves dependency on `source-map` npm package (~50 KB). Surplus is **dependency-free**. Self-contained ~3000 LOC.

---

## 33.7. Pipeline overview

```
Input string (e.g., "const x = <div>{name()}</div>;")
    ↓
tokenize → array of tokens
    ["const x = ", "<", "div", ">", "{", "name", "(", ")", "}", "<", "/", "div", ">", ";"]
    ↓
parse → AST
    Program {
      segments: [
        CodeText { text: "const x = " },
        JSXElement {
          tag: "div",
          content: [
            JSXInsert {
              code: EmbeddedCode {
                segments: [CodeText { text: "name()" }]
              }
            }
          ]
        },
        CodeText { text: ";" }
      ]
    }
    ↓
transform → modified AST с DOM-aware semantics
    ↓
codeGen → JS code string
    const x = (() => {
      var __ = document.createElement("div");
      var __2 = document.createTextNode("");
      __.appendChild(__2);
      S(() => __2.data = name());
      return __;
    })();
    ↓
(optional) sourcemap → add map
```

Linear, no visitor pattern. **Each stage transforms input → output**.

---

## 33.8. Surplus vs Solid compiler comparison

| Aspect | Surplus | Solid (Babel) |
|---|---|---|
| Parser | Custom (tokenize + parse) | Babel + JSX plugin |
| Dependencies | None | Babel + plugins |
| Lines of code | 1900 (compiler) | 4194 (compiler) |
| Multi-target | No (DOM only) | Yes (DOM/SSR/Universal) |
| Template hoisting | **NO** | Yes (~5-10× perf win) |
| Event delegation | No | Yes |
| Hydration | No | Yes |
| Source maps | Custom inline | Babel-provided |
| Static analysis | Limited (no `isDynamic`-like) | Sophisticated |
| AST style | Simple, custom | ESTree (Babel) |

**Surplus is the simpler, earlier version**. Solid'овский Babel plugin is the production-grade evolution.

Adam Haile created Surplus, then later Ryan Carniato:
1. **Forked Surplus' runtime** → dom-expressions.
2. **Forked Surplus' compiler** → babel-plugin-jsx-dom-expressions.
3. **Adopted Babel** as parser → can leverage modern JS syntax.
4. **Added template hoisting** → 5-10× faster initial render.
5. **Added event delegation** → fewer listeners.
6. **Added hydration** → SSR support.
7. **Added multi-target** → universal renderer для non-DOM.

Each addition was incremental evolution от Surplus's foundation.

---

## 33.9. Что Surplus нам показывает

1. **JSX compilation doesn't need Babel** — possible to write standalone (~2700 LOC including runtime). Trade-off: limited JS syntax support.

2. **Direct createElement output** valid base — works но slower than template cloning. Solid выиграл от добавления templates.

3. **AST can be minimal** — Surplus only models what it needs. Standard ESTree compliance not required for narrow domain.

4. **Separate categories of attributes** (fields/references/functions) at AST level upfront — simplifies later compilation. Babel plugin does this differently (string-prefix dispatching в transformAttributes).

5. **Custom source map generation** — VLQ encoding ~110 LOC. Worth knowing for dependency-free tools.

6. **Single-file compile orchestrator** — линейный pipeline, ясный flow. Vs Babel'овский visitor pattern.

---

## 33.10. Should we look at Surplus closer?

**Useful learnings для Flint**:
- Если когда-либо захочется **standalone JSX compiler** (no SWC/Babel dependency) → Surplus model.
- **Simpler AST design** — useful reference if we want to make our compiler's intermediate representation cleaner.
- **Custom tokenizer pattern** — fast, regex-only.

**Not so useful**:
- Direct createElement output — мы уже имеем template hoisting через Solid'овский pattern.
- Lack of event delegation — мы тоже не используем delegation (мы дadirect listeners), но возможно подход Solid'а лучше.

**Conclusion**: Surplus interesting as **historical artifact** showing reactive-JSX evolution. Production-relevant learnings minimal — Solid's evolution captured all of them already в современной form.

---

## Что нужно запомнить из Части 33

1. **Surplus = JSX framework by Adam Haile, predecessor of Solid**. Built on S.js. Forked by Ryan Carniato → Solid + dom-expressions + babel-plugin-jsx-dom-expressions.

2. **2695 LOC total** (compiler 1900 + runtime 800). Much smaller than Solid's equivalent (~5400 LOC).

3. **Pipeline**: tokenize → parse → transform → codeGen → optional sourcemap. Linear, no visitors.

4. **Standalone parser** — no Babel dependency. Trade-off: limited JS syntax support.

5. **`tokenize` is 3 lines** — single regex captures всё. Doesn't fully lex, just splits на JSX boundaries.

6. **AST minimal** — `CodeText | JSXElement`. CodeText pass-through, JSX nodes detailed.

7. **`JSXElement` has 4 categorized field arrays**: `fields`, `references`, `functions`, `content`. Pre-sorted at parse-time.

8. **No template hoisting** — Surplus emits `createElement` directly. Solid's later innovation (~5-10× faster).

9. **No event delegation** — direct addEventListener calls. Solid added delegation system.

10. **No hydration** — DOM-only client framework. Solid added SSR + hydration later.

11. **`sourcemap.ts` implements VLQ encoding inline** — no `source-map` dependency. Dependency-free design.

12. **`locationMark(loc)`** = NUL-byte-delimited inline marker. Extracted later by sourcemap to build VLQ mappings.

13. **`EmbeddedCode`** type recursive — segments can contain nested JSXElement. JSX nested in expressions nested in JSX works.

14. **Adam Haile → Surplus** (early). **Ryan Carniato → Solid** (evolution). Same family tree.

15. **Surplus is historical reference**. Production-relevant learnings already captured by Solid's evolution. Don't port directly, just understand the lineage.
