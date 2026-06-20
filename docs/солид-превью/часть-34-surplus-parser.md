# Часть 34. Surplus Parser — `parse.ts` (423 строки)

Файл: `references/surplus/src/compiler/parse.ts` (423 строки).

Это **главный файл compiler'а Surplus**. Recursive descent parser для JSX + JavaScript. Один из лучших примеров **простого ручного парсера** — никаких parser generators, никаких dependencies, просто loop + recursive functions.

---

## 34.1. Архитектурная картина

**Recursive descent** parser. Mutual recursive functions:
- `program()` — top-level (entry).
- `jsxElement()` — `<tag>...</tag>`.
- `jsxText()` — plain text between tags.
- `jsxComment()` — `<!-- ... -->`.
- `jsxInsertOrComment()` — `{expr}` inside JSX.
- `jsxField()` — `name="value"` или `name={expr}`.
- `jsxSpreadProperty()` — `{...obj}`.
- `embeddedCode()` — `{...}` expression body.
- `balancedParens()` — handles ()/[]/{} nesting.
- `templateLiteral()` — backtick string с interpolation.
- `quotedString()` — `"..."` или `'...'`.
- `codeSingleLineComment()` — line comment.
- `codeMultiLineComment()` — block comment.

Plus **state machine functions** (NEXT, IS, NOT, MATCH, SKIPWS, SPLIT, PARENS, LOC, ERR).

**Total: 13 grammar functions + 9 utility functions**. Clean separation.

---

## 34.2. Regex patterns (S:5-14)

```ts
const rx = {
    identifier       : /^[a-zA-Z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*/,
    stringEscapedEnd : /[^\\](\\\\)*\\$/,
    leadingWs        : /^\s+/,
    hasNonWs         : /\S/,
    refProp          : /^ref\d*$/,
    fnProp           : /^fn\d*$/,
    styleProp        : /^style$/,
    badStaticProp    : /^(ref\d*|fn\d*|style)$/
};
```

- **`identifier`** — JSX tag/attribute names. Allows dotted paths (`MyLib.Comp`) и dashes (`my-tag`).
- **`stringEscapedEnd`** — detects trailing backslash escape. Used для template literal `$` handling (don't enter `${` if `$` is escaped).
- **`leadingWs`** — whitespace.
- **`hasNonWs`** — any non-whitespace.
- **`refProp`** — `ref` or `ref0`, `ref1`, etc. Multiple refs allowed.
- **`fnProp`** — `fn` or `fn0`, `fn1`, etc.
- **`styleProp`** — `style` (exact).
- **`badStaticProp`** — names that can't be static (ref/fn/style). Forces dynamic value.

---

## 34.3. `parens` lookup (S:16-21)

```ts
const parens : { [p : string] : string } = {
    "("   : ")",
    "["   : "]",
    "{"   : "}",
    "{...": "}"
};
```

Map opening → closing brackets. `{...` (spread opener) also maps to `}`. Used by `balancedParens` and `PARENS()`.

---

## 34.4. `LOC` interface + `ContentFlags` (S:23-24)

```ts
export interface LOC { line: number, col: number, pos: number };
interface ContentFlags { hasContent : boolean }
```

**LOC** — source location. Used in AST nodes для sourcemap.

**ContentFlags** — mutable flag passed through recursive parsing. Returns "did this expression have actual content vs being whitespace/empty?". Determines if `{   }` becomes JSXInsert or skipped.

---

## 34.5. `parse(TOKS, opts)` — entry point (S:26-34)

```ts
export function parse(TOKS : string[], opts : Params) : AST.Program {
    var i = 0,
        EOF = TOKS.length === 0,
        TOK = EOF ? '' : TOKS[i],
        LINE = 0,
        COL = 0,
        POS = 0;

    return program();
    // ... function definitions ...
}
```

### Closure-captured state

**State variables**:
- `i` — current token index.
- `EOF` — at end of stream.
- `TOK` — current token (string).
- `LINE`, `COL`, `POS` — current source location.

**No formal class** — everything inside one function as closures. ~400 lines of nested functions. Old-school JavaScript style.

This is **simple but not extensible**. Adding new grammar rule requires modifying file directly. No plugin system.

---

## 34.6. `program()` — top-level (S:36-63)

```ts
function program() {
    var segments = [] as AST.CodeSegment[],
        text = "",
        loc = LOC();

    while (!EOF) {
        if (IS('<')) {
            if (text) segments.push({ type: AST.CodeText, text, loc });
            text = "";
            segments.push(jsxElement());
            loc = LOC();
        } else if (IS('"') || IS("'")) {
            text += quotedString();
        } else if (IS('`')) {
            text = templateLiteral(segments, text, loc);
        } else if (IS('//')) {
            text += codeSingleLineComment();
        } else if (IS('/*')) {
            text += codeMultiLineComment();
        } else {
            text += TOK, NEXT();
        }
    }

    if (text) segments.push({ type: AST.CodeText, text, loc });

    return { type: AST.Program, segments };
}
```

### Logic

Walk tokens, accumulating into `text` (CodeText) buffer OR creating JSXElement nodes.

**Dispatch на основе current token**:
- `<` → **flush text as CodeText**, parse jsxElement, push to segments.
- `"` / `'` → quoted string (preserves quotes в text).
- backtick → template literal (may contain JSX inside `${...}`).
- `//` → line comment.
- `/*` → block comment.
- **Else** → append token to text, NEXT.

After loop: flush remaining text.

**Result**: alternating CodeText and JSXElement nodes. JSX automatically isolated.

### Key insight

**Surplus doesn't parse JavaScript**. It just identifies WHERE JSX starts/ends. JavaScript code between JSX → preserved verbatim как text.

This is **brilliant simplicity**. Парсер JS — это huge project (Acorn, Babel). Surplus says "не нужно — just find JSX boundaries".

Cost: limited JS syntax support (regex literals confusing, etc.). But for most code это works.

---

## 34.7. `jsxElement()` (S:65-134)

Самая большая function. ~70 строк.

Парсит `<tag attr="x" {...spread}>...children...</tag>` или self-closing `<tag/>`.

### Phases

1. **Opening `<`** — validate, consume.
2. **Parse tag identifier** — `SPLIT(rx.identifier)` extracts tag name from current token.
3. **`SKIPWS()`** — skip whitespace.
4. **Attribute loop** (until `>` or `/>`):
   - **Identifier match** → `jsxField()` returns regular OR ref OR function. **Categorize при insertion**.
   - **`{...`** → `jsxSpreadProperty()`.
   - **Else** → error.
5. **Determine `hasContent`** — `>` means content follows, `/>` means self-closing.
6. **Consume `>` or `/>`**.
7. **If content**:
   - **Children loop** (until `</`):
     - `<` → recursive jsxElement.
     - `{` → jsxInsert (or comment if no content).
     - `<!--` → jsxComment.
     - Else → jsxText.
   - **Closing tag**: `</`, tag identifier (must match opening), `>`.
8. **Return JSXElement node** с categorized fields/references/functions.

### Categorization при parse time

```ts
field = jsxField();
if (field.type === AST.JSXReference) references.push(field);
else if (field.type === AST.JSXFunction) functions.push(field);
else fields.push(field);
```

Refs и functions get **separate arrays**. **Done at parse**, not later. Cleaner downstream code (transform/codeGen).

Solid'овский Babel plugin doesn't pre-categorize — does it on-the-fly во время transform. Surplus's approach simpler.

### Recursive content

```ts
if (IS('<')) {
    content.push(jsxElement());  // ← recursion
}
```

Mutual recursion: jsxElement → jsxElement. Depth = JSX tree depth.

### Tag matching

```ts
if (tag !== SPLIT(rx.identifier)) ERR("mismatched open and close tags", start);
```

Strict tag matching. `<div>...</span>` throws error. No HTML-style implicit closing.

### `kind: JSXElementKind.HTML`

All elements parsed as HTML (default). Later **transform stage** changes to SVG or SubComponent based on tag name analysis.

---

## 34.8. `jsxText()` (S:136-144)

```ts
function jsxText() : AST.JSXText {
    var text = "";

    while (!EOF && NOT('<') && NOT('<!--') && NOT('{') && NOT('</')) {
        text += TOK, NEXT();
    }

    return { type: AST.JSXText, text };
}
```

Accumulate text until any JSX-boundary token. No location tracking (text is positional within parent).

---

## 34.9. `jsxComment()` (S:146-163)

Standard `<!-- ... -->`. Accumulates между markers.

---

## 34.10. `jsxInsertOrComment()` (S:165-173)

```ts
function jsxInsertOrComment() : AST.JSXInsert | null {
    if (NOT('{')) ERR("not in JSX insert");

    var loc = LOC(),
        flags = { hasContent : false },
        code = embeddedCode(flags);

    return flags.hasContent ? { type: AST.JSXInsert, code, loc } : null;
}
```

Wrapper для `embeddedCode`. **Returns null if no content** (e.g., `{/* comment */}` или `{}`).

Why null? Because `<div>{}</div>` is not a real insert — discard.

`flags.hasContent` mutated by embeddedCode → tells caller "real content found".

---

## 34.11. `jsxField()` (S:175-207)

### Dispatch

Parse identifier (attribute name). Then check for `=`:

**No `=`** → boolean shorthand: `<button disabled>` → `disabled="true"` static field.

**With `=`**:
- **String value** (`"..."` or `'...'`):
  - If name matches `badStaticProp` (ref/fn/style) → error (must be dynamic).
  - Else → JSXStaticField.
- **Expression value** (`{...}`):
  - Call embeddedCode.
  - If empty → error.
  - **Dispatch on name**:
    - `ref` or `ref0`, `ref1`, ... → JSXReference.
    - `fn` or `fn0`, `fn1`, ... → JSXFunction.
    - `style` → JSXStyleProperty.
    - Else → JSXDynamicField.

### Why multiple refs

`ref0`, `ref1`, `ref2` allowed — multiple refs on same element. Each assigned independently. Useful когда multiple consumers нужен reference (e.g., parent + animation system).

`fn0`, `fn1` — multiple deferred functions. Each runs after DOM ready.

This is **Surplus-specific API**. Solid uses different patterns (callback ref, use directive).

---

## 34.12. `jsxSpreadProperty()` (S:209-219)

Standard `{...obj}`. Wrapper around embeddedCode. Empty spread throws error.

---

## 34.13. `embeddedCode(flags)` (S:221-239)

```ts
function embeddedCode(flags : ContentFlags) : AST.EmbeddedCode {
    if (NOT('{') && NOT('{...')) ERR("not at start of JSX embedded code");

    var prefixLength = TOK.length,
        segments = [] as AST.CodeSegment[],
        loc = LOC(),
        last = balancedParens(segments, "", loc, flags);
    
    // remove closing '}'
    last = last.substr(0, last.length - 1);
    segments.push({ type: AST.CodeText, text: last, loc });

    // remove opening '{' or '{...', adjusting code loc accordingly
    var first = segments[0] as AST.CodeText;
    first.loc.col += prefixLength;
    segments[0] = { type: AST.CodeText, text: first.text.substr(prefixLength), loc: first.loc };

    return { type: AST.EmbeddedCode, segments };
}
```

### Logic

Parse content of `{...}` или `{...}` spread.

1. Save **`prefixLength`** (1 для `{`, 4 для `{...`).
2. Call **`balancedParens`** — recursively parses balanced brackets, returns trailing text + populates segments array.
3. **Trim closing `}`** from last text segment.
4. **Trim opening `{` or `{...`** from first text segment + adjust loc.

Why two trims? Because balancedParens **includes** the brackets in text. embeddedCode wants what's **inside**.

### Result

`{ x() + 1 }` → EmbeddedCode { segments: [CodeText("x() + 1")] }.
`{ x() ? <div/> : null }` → EmbeddedCode { segments: [CodeText("x() ? "), JSXElement(div), CodeText(" : null")] }.

Mixed code и JSX. Recursive.

---

## 34.14. `balancedParens(segments, text, loc, flags?)` (S:241-282)

### Logic

Walk tokens within balanced bracket pair. Mutates `segments` array, returns accumulated text.

**Recursive с nested brackets**:
- Inner `(`/`[`/`{` → recursive balancedParens.
- Inner `<` → jsxElement (flush text, push jsxElement, reset loc).
- Inner string → quotedString.
- Inner template literal → templateLiteral (may have nested JSX too).
- Inner comments → skip.
- Else → append to text.

**Flag tracking**: `hasContent = true` если **anything substantive** seen (string, JSX, nested parens, или non-whitespace). Used to detect "empty braces".

### Tricky bit: loc tracking

```ts
} else if (IS("<")) {
    if (text) segments.push({ type: AST.CodeText, text, loc: { line: loc.line, col: loc.col, pos: loc.pos } });
    text = "";
    segments.push(jsxElement());
    loc.line = LINE;
    loc.col = COL;
    loc.pos = POS;
}
```

When encountering JSX inside expression:
1. Flush accumulated text с captured loc.
2. Reset text.
3. Push jsxElement.
4. **Mutate loc to current position** (after jsxElement).

`loc` is passed по reference (object). Mutation visible to caller. **Side-effect-based** state propagation.

---

## 34.15. `templateLiteral(segments, text, loc)` (S:284-307)

Parses backtick template literal.

**`$` handling**:
- Check `stringEscapedEnd` regex — if previous char is escaped → just text.
- Else → check next token. If `{` → enter balancedParens (it's `${...}` interpolation).

This means **`${...}` inside template literal can contain JSX**:
```ts
const html = `Hello ${<span>{name()}</span>}`;
```

(Strange code но parseable.)

---

## 34.16. `quotedString()` (S:309-327)

Standard quoted string. Continues until matching unescaped quote.

**`stringEscapedEnd`** — same escape detection.

Returns **including quotes** — passed through verbatim в text.

---

## 34.17. `codeSingleLineComment()` / `codeMultiLineComment()` (S:329-359)

Simple — accumulate until `\n` or close marker. Include comment markers в output.

Surplus **preserves comments** в generated code. Useful для debug stripping.

---

## 34.18. Utility functions (S:361-423)

### `NEXT()` (S:362-368)

```ts
function NEXT() {
    if (TOK === "\n") LINE++, COL = 0, POS++;
    else if (TOK) COL += TOK.length, POS += TOK.length;

    if (++i >= TOKS.length) EOF = true, TOK = "";
    else TOK = TOKS[i];
}
```

Advance token cursor. Update LINE/COL/POS. Set EOF if exhausted.

### `ERR(msg, loc?)` (S:370-374)

Throws с **source context** — 30 chars от error location. Useful debugging.

### Predicates: IS, NOT, MATCH, MATCHES (S:376-390)

```ts
function IS(t : string) { return TOK === t; }
function NOT(t : string) { return TOK !== t; }
function MATCH(rx : RegExp) { return rx.test(TOK); }
function MATCHES(rx : RegExp) { return rx.exec(TOK); }
```

Simple queries on current token. `MATCHES` returns regex match array (или null) — uses standard regex method which returns first match info.

### `PARENS()` (S:392-394)

```ts
function PARENS() {
    return parens[TOK];
}
```

Returns closing bracket если TOK is opener. Else undefined.

### `SKIPWS()` (S:396-404)

```ts
function SKIPWS() {
    while (true) {
        if (IS('//')) codeSingleLineComment();
        else if (IS('/*')) codeMultiLineComment();
        else if (IS('\n')) NEXT();
        else if (MATCHES(rx.leadingWs)) SPLIT(rx.leadingWs);
        else break;
    }
}
```

Skip whitespace AND comments. Loop because mixed.

### `SPLIT(rx)` (S:406-418)

**Sub-token splitting**. Match regex against current TOK. If matches:
- Trim matched prefix from TOK.
- Advance COL/POS by match length.
- If TOK now empty → NEXT to consume.
- Return matched substring.

Used to extract identifier from token: `SPLIT(rx.identifier)` from token `"div className"` returns `"div"`, leaves `" className"`.

Без этого parser had to demand individual identifiers as separate tokens — tokenizer doesn't split that finely.

### `LOC()` (S:420-422)

```ts
function LOC() : LOC {
    return { line: LINE, col: COL, pos: POS };
}
```

Snapshot current location.

---

## 34.19. Полный пример: parse `<div class="x">{name()}</div>`

Tokenize (approximately):
```
["<", "div ", "class", "=", "\"x\"", ">", "{", "name", "(", ")", "}", "</", "div", ">"]
```

Parse:
1. `program()`: TOK="<" → `jsxElement()`.
2. `jsxElement()`:
   - NEXT, TOK="div ". `SPLIT(rx.identifier)` → "div". TOK=" ".
   - SKIPWS. TOK="class".
   - Attribute loop:
     - MATCH(rx.identifier) → `jsxField()`:
       - name = SPLIT(rx.identifier) = "class".
       - SKIPWS. TOK="=".
       - IS('=') → NEXT. SKIPWS. TOK=`"x"`.
       - IS('"') → quotedString → returns `"x"`. TOK=">".
       - Return JSXStaticField { name: "class", value: '"x"' }.
     - fields = [{ JSXStaticField "class" }].
   - hasContent = IS('>') → true.
   - NEXT. TOK="{".
   - Content loop:
     - IS('{') → jsxInsertOrComment:
       - embeddedCode(flags) returns EmbeddedCode { segments: [CodeText("name()")] }.
       - flags.hasContent = true → return JSXInsert { code, loc }.
     - content = [JSXInsert].
   - TOK="</". Exit content loop.
   - NEXT. TOK="div".
   - SPLIT(rx.identifier) = "div". Matches opening tag.
   - TOK=">". NEXT.
   - Return JSXElement.
3. `program()`:
   - segments = [JSXElement].
   - EOF. Return Program.

**Result AST**:
```ts
Program {
  segments: [
    JSXElement {
      tag: "div",
      fields: [JSXStaticField { name: "class", value: '"x"' }],
      content: [
        JSXInsert {
          code: EmbeddedCode {
            segments: [CodeText { text: "name()" }]
          }
        }
      ],
      kind: HTML,
      ...
    }
  ]
}
```

---

## 34.20. Сравнение с Babel parser

| Aspect | Surplus parse | Babel parser |
|---|---|---|
| Approach | Hand-written recursive descent | Generated, lookahead-based |
| LOC | 423 | 50,000+ |
| Dependencies | None | Many |
| JS syntax support | Limited (no regex literals, no modern syntax) | Full (ES2024+) |
| AST style | Custom minimal | ESTree comprehensive |
| Error messages | Basic с source context | Detailed |
| Source maps | Inline NUL markers | Library integration |
| Plugin extensible | No | Yes |
| Speed | Fast (single pass) | Slower (multi-pass) |

**Surplus's choice**: tiny standalone parser, sufficient для JSX detection. Trade-off: limited modern syntax.

**Babel's choice**: comprehensive, extensible, supports все ES features. Trade-off: bigger, slower, dependency.

---

## 34.21. Lessons из Surplus parser

1. **Recursive descent is approachable** — 13 small functions, no parser generators. Readable.

2. **Closure-based state machine** — TOK, LINE, COL, POS as closure vars. Simple, no class.

3. **Don't parse what you don't need** — Surplus skips most JS parsing. Just finds JSX boundaries.

4. **Pre-categorize at parse time** (fields/references/functions) — simpler downstream.

5. **Mutual recursion для nested grammars** — jsxElement ↔ jsxText ↔ embeddedCode ↔ balancedParens.

6. **Mutable flag pattern** (ContentFlags) для "did this expression have content" — alternative to return tuples.

7. **Side-effect loc tracking** — passing loc object, mutating fields. Avoid copy overhead.

8. **Regex для sub-token splitting** (SPLIT function) — extract identifier from larger token.

9. **Centralized SKIPWS** — handles whitespace + comments uniformly.

---

## Что нужно запомнить из Части 34

1. **Surplus parser = 423 LOC recursive descent**. 13 grammar functions + 9 utility functions.

2. **No JS parsing** — only identifies JSX boundaries. JS code passed verbatim as CodeText.

3. **Closure-captured state**: i, EOF, TOK, LINE, COL, POS. All inside parse() function.

4. **Pre-compiled regex patterns** for identifier, refProp, fnProp, etc. Fast token matching.

5. **`program()` walks tokens** — flush text on JSX boundary, recursive jsxElement otherwise.

6. **`jsxElement()` is biggest** (70 LOC) — parses opening tag, attributes loop, content loop, closing tag with match validation.

7. **Attribute categorization**: jsxField returns JSXReference (for `ref*`), JSXFunction (for `fn*`), JSXStyleProperty (for `style`), or JSXDynamicField. Sorted into separate arrays.

8. **`embeddedCode(flags)`** parses `{...}` — calls balancedParens, trims brackets. Recursive с nested JSX.

9. **`balancedParens`** handles nested ()/[]/{}. Recursive с JSX-aware (encounters `<` → flush text + push jsxElement + reset loc).

10. **`templateLiteral`** parses backtick strings, including `${...}` interpolation. Interpolation can contain JSX.

11. **ContentFlags `{ hasContent: boolean }`** — mutable flag passed by reference. Determines empty-vs-meaningful expressions.

12. **Loc tracking via object mutation** — pass loc по reference, mutate fields в-place.

13. **`SPLIT(regex)`** sub-token extraction — match regex against TOK, trim matched prefix, advance position. Bridges coarse tokenization to fine grammar.

14. **`SKIPWS()` loop** — handles whitespace, line comments, block comments, newlines uniformly.

15. **`ERR(msg, loc)`** — throws with 30-char source context. Basic debugging.

16. **Tag matching strict** — `<div>...</span>` throws. No HTML implicit closing.

17. **No `kind` discrimination at parse** — все начинают как HTML. Transform stage may change к SVG or SubComponent.

18. **Multiple refs/fns** allowed via `ref0`, `ref1`, etc. naming convention.

19. **Lessons**: closure state machines, recursive descent simplicity, don't parse what you don't need, pre-categorize early.
