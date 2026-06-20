# Часть 36. Surplus CodeGen — `codeGen.ts` (357 строк)

Файл: `references/surplus/src/compiler/codeGen.ts` (357 строк).

**Самая важная часть compiler'а** — превращает transformed AST в actual JS code. Strings-based code generation (не AST→AST).

После 32 частей по Solid + 5 уже по Surplus — это **точка пересечения**. Здесь мы видим **HOW Adam Haile generated the code** что потом Ryan Carniato adapted для Solid'овской Babel plugin.

---

## 36.1. Архитектурная картина

`codeGen` — **string-building visitor**. Each node type compiled to JS code string. Recursive descent через AST.

**Output style**: IIFEs wrapping JSX expressions. Each `<div>...</div>` becomes `(function() { var __ = ...; return __; })()`.

**No template hoisting** (vs Solid's later innovation). Each element via `Surplus.createElement(tag, className, parent)`.

**S.js computations** embedded in output для reactive parts:
```js
Surplus.S.effect(function () { __.className = name(); });
```

---

## 36.2. Imports + regexes (S:1-36)

```ts
const rx = {
    backslashes : /\\/g,
    newlines    : /\r?\n/g,
    hasParen    : /\(/,
    loneFunction: /^function |^\(\w*\) =>|^\w+ =>/,
    endsInParen : /\)\s*$/,
    nonIdChars  : /[^a-zA-Z0-9]/g,
    doubleQuotes: /"/g,
    indent      : /\n(?=[^\n]+$)([ \t]*)/
};
```

- **`backslashes`, `newlines`, `doubleQuotes`** — string escaping helpers (used by `codeStr`).
- **`hasParen`** — does code contain `(`? Quick check for potential function calls.
- **`loneFunction`** — starts с function declaration или arrow without immediate call.
- **`endsInParen`** — ends с function call.
- **`nonIdChars`** — для generating valid identifier names from arbitrary strings.
- **`indent`** — detects last line's indentation.

**`noApparentSignals(code)`** (S:320-321):
```ts
noApparentSignals = (code : string) =>
    !rx.hasParen.test(code) || (rx.loneFunction.test(code) && !rx.endsInParen.test(code))
```

**Heuristic**: code is "static" если:
- No parentheses (no function calls), OR
- Lone function declaration without immediate call.

Used для distinguishing reactive (`x()`) vs static expressions. Если код has function call → assume reactive → wrap в S.effect.

This is **the static detection heuristic** Adam used. Solid'овская equivalent более sophisticated (`isDynamic` walks AST checking call/member/spread expressions).

---

## 36.3. Helper classes (S:38-64)

```ts
class DOMExpression {
    constructor(
        public readonly ids          : string[],
        public readonly statements   : string[],
        public readonly computations : Computation[]
    ) { }
}

class Computation {
    constructor(
        public readonly statements : string[],
        public readonly loc : LOC,
        public readonly stateVar : string | null,
        public readonly seed : string | null,
    ) { }
}

class SubComponent {
    constructor(
        public readonly name : string,
        public readonly refs : string[],
        public readonly fns : string[],
        public readonly properties : (string | { [ name : string ] : string })[],
        public readonly children : string[],
        public readonly loc : LOC
    ) { }
}
```

Three intermediate representations:

**`DOMExpression`** — JSX HTML element compilation accumulator:
- `ids` — variable names для each element/text node.
- `statements` — sync DOM ops (createElement, setProperty, appendChild).
- `computations` — reactive S.effect wrappers.

**`Computation`** — single S.effect block:
- `statements` — body of effect function.
- `loc` — source location.
- `stateVar` — name of state variable parameter (for `S.effect((state) => ...)`).
- `seed` — initial state value.

**`SubComponent`** — JSX component element compilation accumulator:
- `name` — component name.
- `refs` — list of ref assignments.
- `fns` — list of fn computations.
- `properties` — array of objects/spreads (для mergeProps-like).
- `children` — compiled children expressions.

---

## 36.4. `codeGen(ctl, opts)` — entry (S:66+)

```ts
const codeGen = (ctl : Program, opts : Params) => {
    const compileSegments = (node : Program | EmbeddedCode) => {
            return node.segments.reduce((res, s) => res + compileSegment(s, res), "");
        },
        compileSegment = (node : CodeSegment, previousCode : string) => 
            node.type === CodeText ? compileCodeText(node) : compileJSXElement(node, indent(previousCode)),
        compileCodeText = (node : CodeText) =>
            markBlockLocs(node.text, node.loc, opts),
        // ... many more nested functions
        
    return compileSegments(ctl);
};
```

**One large function** — все compilation logic inside one closure. Common Surplus pattern (also в parse.ts).

`compileSegments` reducer: walks segments, accumulates result string, threading previousCode для indentation calc.

`compileSegment` dispatches: text → pass through (with sourcemap marks). JSX element → compile.

`compileCodeText` — just inline the text (with optional sourcemap location marker).

---

## 36.5. `compileJSXElement(node, indent)` (S:74-80)

```ts
compileJSXElement = (node : JSXElement, indent : Indents) : string => {
    const code = 
        node.kind === JSXElementKind.SubComponent 
        ? compileSubComponent(node, indent) 
        : compileHtmlElement(node, indent);
    return markLoc(code, node.loc, opts);
},
```

Dispatch on kind. SubComponent → component compilation. HTML/SVG → element compilation.

`markLoc` adds source location marker.

---

## 36.6. `compileHtmlElement(node, indent)` (S:84-100)

```ts
compileHtmlElement = (node : JSXElement, indent : Indents) : string => {
    const svg = node.kind === JSXElementKind.SVG;
    return (
        // optimization: don't need IIFE for simple single nodes
        (node.fields.length === 0 && node.functions.length === 0 && node.content.length === 0) ?
            node.references.map(r => compileSegments(r.code) + ' = ').join('')
            + `Surplus.create${svg ? 'Svg' : ''}Element('${node.tag}', null, null)` :
        // optimization: don't need IIFE for simple single nodes with a single class attribute
        (node.fields.length === 1 
            && isStaticClassField(node.fields[0], svg)
            && node.functions.length === 0
            && node.content.length === 0) ?
            node.references.map(r => compileSegments(r.code) + ' = ').join('')
            + `Surplus.create${svg ? 'Svg' : ''}Element(${codeStr(node.tag)}, ${(node.fields[0] as JSXStaticField).value}, null)` :
        emitDOMExpression(buildDOMExpression(node), indent)
    );
},
```

### Two fast-path optimizations

**Fast path 1**: empty element. `<div/>` or `<svg/>`:
```js
Surplus.createElement('div', null, null)
```

**Fast path 2**: element с single static class field. `<div class="card"/>`:
```js
Surplus.createSvgElement("circle", "shape", null)
```

`Surplus.createElement(tag, className, parent)` — runtime helper. Takes optional className shortcut и parent. Saves IIFE wrapping для trivial cases.

**Default path**: complex element → `emitDOMExpression(buildDOMExpression(node), indent)`.

Two-stage:
1. **`buildDOMExpression(node)`** — recursively builds DOMExpression (ids, statements, computations).
2. **`emitDOMExpression(code, indent)`** — formats into IIFE string.

---

## 36.7. `buildDOMExpression(top)` (S:186-292)

**Largest function** — 100 строк. Recursive walker building DOMExpression.

```ts
buildDOMExpression = (top : JSXElement) => {
    const ids = [] as string[],
        statements = [] as string[],
        computations = [] as Computation[];

    const buildHtmlElement = (node, parent, n) => {
        const { tag, fields, references, functions, content, loc } = node;
        if (node.kind === JSXElementKind.SubComponent) {
            buildInsertedSubComponent(node, parent, n);
        } else {
            const
                id            = addId(parent, tag, n),
                svg           = node.kind === JSXElementKind.SVG,
                fieldExprs    = fields.map(p => p.type === JSXStaticField ? '' : compileSegments(p.code)), 
                spreads       = fields.filter(p => p.type === JSXSpread || p.type === JSXStyleProperty),
                classField    = spreads.length === 0 && fields.filter(p => isStaticClassField(p, svg))[0] as JSXStaticField || null,
                fieldsDynamic = fieldExprs.some(e => !noApparentSignals(e)),
                fieldStmts    = fields.map((f, i) => 
                    f === classField            ? '' :
                    f.type === JSXStaticField   ? buildField(id, f, f.value, node) :
                    f.type === JSXDynamicField  ? buildField(id, f, fieldExprs[i], node) :
                    f.type === JSXStyleProperty ? buildStyle(f, id, fieldExprs[i], fieldsDynamic, spreads) :
                    buildSpread(id, fieldExprs[i], svg)
                ).filter(s => s !== ''),
                refStmts     = references.map(r => compileSegments(r.code) + ' = ').join('');

            addStatement(`${id} = ${refStmts}Surplus.create${svg ? 'Svg' : ''}Element(${codeStr(tag)}, ${classField && classField.value}, ${parent || null});`);
            
            if (!fieldsDynamic) {
                fieldStmts.forEach(addStatement);
            }
            
            if (content.length === 1 && content[0].type === JSXInsert) {
                buildJSXContent(content[0] as JSXInsert, id);
            } else {
                content.forEach((c, i) => buildChild(c, id, i));
            }

            if (fieldsDynamic) {
                addComputation(fieldStmts, null, null, loc);
            }

            functions.forEach(f => buildNodeFn(f, id));
        }
    };
    // ... more nested builders ...

    buildHtmlElement(top, '', 0);

    return new DOMExpression(ids, statements, computations);
};
```

### Steps для каждого HTML element

1. **`addId(parent, tag, n)`** — generate variable name (`__`, `__div2`, `__div2_span1`, etc.).

2. **Compile field expressions** — для dynamic fields, get their code strings.

3. **`fieldsDynamic`** — check если any field has signals (через `noApparentSignals`).

4. **Build field statements** — convert each field to setter code string:
   - `JSXStaticField` → `buildField(id, f, f.value, node)` (set с static value).
   - `JSXDynamicField` → `buildField(id, f, fieldExprs[i], node)` (set с reactive expression).
   - `JSXStyleProperty` → `buildStyle(f, id, fieldExprs[i], fieldsDynamic, spreads)`.
   - `JSXSpread` → `buildSpread(id, fieldExprs[i], svg)`.

5. **`refStmts`** — reference assignments (`myRef = `).

6. **Add createElement statement**:
   ```js
   __div2 = myRef = Surplus.createElement("div", classFieldValue, __parent);
   ```

7. **If NOT dynamic**: add field statements inline.

8. **Process content children**:
   - Single JSXInsert → `buildJSXContent` (special case).
   - Otherwise → walk children via `buildChild`.

9. **If dynamic**: wrap field statements в Computation (single S.effect for all dynamic fields combined).

10. **Process functions** (deferred fn attrs) → each becomes its own Computation.

---

## 36.8. `buildField`, `buildProperty`, `buildAttribute`, `buildSpread` (S:231-246)

```ts
buildField = (id : string, field : JSXStaticField | JSXDynamicField, expr : string, parent : JSXElement) => {
    const [ name, namespace, flags ] = getFieldData(field.name, parent.kind === JSXElementKind.SVG),
        type = flags & FieldFlags.Type;
    return (
        type === FieldFlags.Property ? buildProperty(id, name, namespace, expr) :
        type === FieldFlags.Attribute ? buildAttribute(id, name, namespace, expr) : 
        ''
    );
},
buildProperty = (id : string, name : string, namespace : string | null, expr : string) =>
    namespace ? `${id}.${namespace}.${name} = ${expr};` : `${id}.${name} = ${expr};`,
buildAttribute = (id : string, name : string, namespace : string | null, expr : string) =>
    namespace ? `Surplus.setAttributeNS(${id}, ${codeStr(namespace)}, ${codeStr(name)}, ${expr});` :
    `Surplus.setAttribute(${id}, ${codeStr(name)}, ${expr});`,
buildSpread = (id : string, expr : string, svg : boolean) =>
    `Surplus.spread(${id}, ${expr}, ${svg});`,
```

**`buildField`** dispatches на `getFieldData(name, svg)` (Часть 35). Returns:
- **Property** → `__el.foo = expr;` (or `__el.style.color = expr;` для deep).
- **Attribute** → `Surplus.setAttribute(__el, "name", expr);` (or `setAttributeNS` для namespaced).
- **Ignore** → empty string.

**`buildSpread`** → `Surplus.spread(__el, expr, isSVG);` runtime call.

**`buildStyle`** (S:251-252):
```ts
buildStyle = (node : JSXStyleProperty, id : string, expr : string, dynamic : boolean, spreads : JSXField[]) =>
    `Surplus.assign(${id}.style, ${expr});`,
```

Simple — `Surplus.assign(__el.style, styleObject)`. Object.assign'ишь styles.

---

## 36.9. `buildChild`, `buildJSXText`, `buildJSXInsert`, `buildJSXContent` (S:253-276)

```ts
buildChild = (node : JSXContent, parent : string, n : number) =>
    node.type === JSXElement ? buildHtmlElement(node, parent, n) :
    node.type === JSXComment ? buildHtmlComment(node, parent) :
    node.type === JSXText    ? buildJSXText(node, parent, n) :
    buildJSXInsert(node, parent, n),

buildInsertedSubComponent = (node : JSXElement, parent : string, n : number) => 
    buildJSXInsert({ type: JSXInsert, code: { type: EmbeddedCode, segments: [node] }, loc: node.loc }, parent, n),

buildHtmlComment = (node : JSXComment, parent : string) =>
    addStatement(`Surplus.createComment(${codeStr(node.text)}, ${parent})`),

buildJSXText = (node : JSXText, parent : string, n : number) =>
    addStatement(`Surplus.createTextNode(${codeStr(node.text)}, ${parent})`),

buildJSXInsert = (node : JSXInsert, parent : string, n : number) => {
    const id = addId(parent, 'insert', n),
        ins = compileSegments(node.code),
        range = `{ start: ${id}, end: ${id} }`;
    addStatement(`${id} = Surplus.createTextNode('', ${parent})`);
    addComputation([`Surplus.insert(__range, ${ins});`], "__range", range, node.loc);
},

buildJSXContent = (node : JSXInsert, parent : string) => {
    const content = compileSegments(node.code),
        dynamic = !noApparentSignals(content);
    if (dynamic) addComputation([`Surplus.content(${parent}, ${content}, __current);`], '__current', "''", node.loc);
    else addStatement(`Surplus.content(${parent}, ${content}, "");`);
},
```

### Content compilation

**`buildHtmlComment`** → `Surplus.createComment("text", __parent)`.
**`buildJSXText`** → `Surplus.createTextNode("text", __parent)`.

**`buildJSXInsert`**: dynamic content `{expr}`. Creates anchor text node + S.effect that runs `Surplus.insert(__range, expr)`:
```js
__insert1 = Surplus.createTextNode('', __parent);
Surplus.S.effect(function (__range) {
    Surplus.insert(__range, expr);
}, { start: __insert1, end: __insert1 });
```

`__range` — passed as state variable, refers to text node anchor. `Surplus.insert` updates DOM nodes between range.

This is **insert с range marker** pattern. Surplus precursor of Solid'овский insert/cleanChildren mechanism.

**`buildJSXContent`** — special case when **single child = JSXInsert**. Optimization:
- If content **dynamic** → wrap в S.effect.
- If **static** → just inline.

`Surplus.content(__parent, value, prevValue)` — runtime helper. Manages content of parent (replacing previous).

`__current` state variable carries previous value for diff. Initial seed `""`.

---

## 36.10. `addId(parent, tag, n)` (S:277-282)

```ts
addId = (parent : string, tag : string, n : number) => {
    tag = tag.replace(rx.nonIdChars, '_');
    const id = parent === '' ? '__' : parent + (parent[parent.length - 1] === '_' ? '' : '_') + tag + (n + 1);
    ids.push(id);
    return id;
},
```

**Generate variable names** like `__`, `__div2`, `__div2_span1`.

- Root → `__`.
- Children → `parent_tag(n+1)`.

`rx.nonIdChars` strips non-alphanumeric (e.g., for `<my-tag>` → `my_tag`).

**Hierarchical naming** — children embed parent name. Makes generated code readable: `__div2_p3_span1` clearly shows nesting.

---

## 36.11. `emitDOMExpression(code, indent)` (S:293-302)

```ts
emitDOMExpression = (code : DOMExpression, indent : Indents) => {
    const { nl, nli, nlii } = indent;
    return '(function () {' + nli
        + 'var ' + code.ids.join(', ') + ';' + nli
        + code.statements.join(nli) + nli
        + code.computations.map(comp => emitComputation(comp, indent))
            .join(nli) + (code.computations.length === 0 ? '' : nli)
        + 'return __;' + nl
        +  '})()';
};
```

**Formats DOMExpression → IIFE string**:

```js
(function () {
    var __, __div1, __span1, __insert1;
    __ = Surplus.createElement("div", null, null);
    __div1 = Surplus.createElement("h3", null, __);
    Surplus.createTextNode("Hello", __div1);
    __span1 = Surplus.createElement("span", null, __);
    __insert1 = Surplus.createTextNode('', __span1);
    Surplus.S.effect(function (__range) { Surplus.insert(__range, name()); }, { start: __insert1, end: __insert1 });
    return __;
})();
```

Pattern:
1. IIFE opening.
2. `var` declaration listing all ids.
3. Sync statements (createElement, createTextNode, etc.).
4. Computations (S.effect wrappers).
5. `return __` (return root).
6. IIFE closing.

`nl/nli/nlii` — newlines с different indentation (для readable output).

---

## 36.12. `emitComputation(comp, indent)` (S:303-312)

```ts
emitComputation = (comp : Computation, { nli, nlii } : Indents) => {
    const { statements, loc, stateVar, seed } = comp;

    if (stateVar) statements[statements.length - 1] = 'return ' + statements[statements.length - 1];

    const body = statements.length === 1 ? (' ' + statements[0] + ' ') : (nlii + statements.join(nlii) + nli),
        code = `Surplus.S.effect(function (${stateVar || ''}) {${body}}${seed !== null ? `, ${seed}` : ''});`;

    return markLoc(code, loc, opts);
};
```

Emit S.effect wrapper:
```js
Surplus.S.effect(function (stateVar) {
    statement1;
    statement2;
    return lastStatement;  // if stateVar present
}, seedValue);
```

`stateVar` — variable name for previous-state parameter (S.js's `S(fn, seed)` returns this).
`seed` — initial state value (for first run).

If multiple statements → format multi-line. If single → inline.

If `stateVar` → last statement made `return` (state value).

---

## 36.13. `compileSubComponent(node, indent)` + builders (S:81-185)

For `<MyComp prop={x}>...</MyComp>`:

**`buildSubComponent(node)`** (S:101-132):
- Gather refs (each compileSegments).
- Gather fns.
- **Group fields into property objects**, splitting на spreads:
  ```
  a="1" b={foo} {...spread} c="3"
  → [{a: "1", b: foo}, spread, {c: "3"}]
  ```
- Compile children (each).

**`emitSubComponent(sub, indent)`** (S:133-185):
- **Children**: single child as-is, multiple as array.
- **Properties**: merge children into last object property OR add new.
- **Initial object**: если first is spread → prepend `{}` for safe Object.assign.
- **Property expressions**: each object → object literal, spread → as-is.
- **Properties expression**: single object → use directly. Multiple → `Object.assign(...)`.
- **Main call**: `Comp(properties)`.
- **Refs**: `ref1 = ref2 = Comp(...)`.
- **Fns**: wrap в IIFE с computations:
  ```js
  (function (__) {
      var __ = Comp(props);
      Surplus.S.effect(function (__state) { return fn1(__, __state); });
      return __;
  })()
  ```

This is **complex but elegant**. Final output: `Surplus`-style component call with merged props.

---

## 36.14. Helpers (S:317-336)

```ts
const
    isStaticClassField = (p : JSXField, svg : boolean) =>
        p.type === JSXStaticField && getFieldData(p.name, svg)[0] === (svg ? 'class' : 'className'),
    noApparentSignals = (code : string) =>
        !rx.hasParen.test(code) || (rx.loneFunction.test(code) && !rx.endsInParen.test(code)),
    indent = (previousCode : string) : Indents => {
        // ... match regex against previousCode, extract indent padding
        const pad = /* matched indent or '' */,
            nl   = "\r\n" + pad,
            nli  = nl   + '    ',
            nlii = nli  + '    ';
        return { nl, nli, nlii };
    },
    codeStr = (str : string) =>
        '"' + 
        str.replace(rx.backslashes, "\\\\")
           .replace(rx.doubleQuotes, "\\\"")
           .replace(rx.newlines, "\\n") +
        '"';
```

**`isStaticClassField(p, svg)`** — detect static class attribute. Used для createElement shortcut.

**`noApparentSignals(code)`** — already discussed. Heuristic для static-vs-reactive.

**`indent(previousCode)`** — detect indentation of last line. Generate three indent levels (nl, nli, nlii) для consistent formatting.

**`codeStr(str)`** — string literal generator. Escape backslashes, quotes, newlines. Always wraps в double quotes.

---

## 36.15. Source map marks (S:340-357)

```ts
const 
    markLoc = (str : string, loc : LOC, opts : Params) =>
        opts.sourcemap ? locationMark(loc) + str : str,
    markBlockLocs = (str : string, loc : LOC, opts : Params) => {
        if (!opts.sourcemap) return str;

        let lines = str.split('\n'),
            offset = 0;

        for (let i = 1; i < lines.length; i++) {
            let line = lines[i];
            offset += line.length;
            let lineloc = { line: loc.line + i, col: 0, pos: loc.pos + offset + i };
            lines[i] = locationMark(lineloc) + line;
        }

        return locationMark(loc) + lines.join('\n');
    };
```

**`markLoc`** — prepend source location marker если sourcemap enabled.

**`markBlockLocs`** — для multi-line CodeText. Adds marker for **each line** (not just first). Better source map fidelity.

Markers — NUL-byte-delimited strings (Часть 33). Stripped + converted to VLQ later by sourcemap.ts.

---

## 36.16. Полный пример

```jsx
const view = <div class="card">{name()}</div>;
```

After parse + transform:
```ts
JSXElement {
  tag: "div",
  fields: [JSXStaticField { name: "class", value: '"card"' }],
  content: [JSXInsert { code: EmbeddedCode { segments: [CodeText("name()")] } }],
  kind: HTML
}
```

codeGen output:
```js
const view = (function () {
    var __, __insert1;
    __ = Surplus.createElement("div", "card", null);
    __insert1 = Surplus.createTextNode('', __);
    Surplus.S.effect(function (__range) { Surplus.insert(__range, name()); }, { start: __insert1, end: __insert1 });
    return __;
})();
```

Notice:
- IIFE wrapping (always).
- `var __, __insert1` declaration (hoisted).
- `Surplus.createElement` with class shortcut.
- Text node anchor для insert.
- `Surplus.S.effect` wrapping reactive `name()` call.

---

## 36.17. Сравнение с Solid'овской Babel plugin codegen

| Aspect | Surplus codeGen | Solid dom/template.js + element.js |
|---|---|---|
| Output style | IIFE per JSX | IIFE per JSX |
| Element creation | `Surplus.createElement(tag, class, parent)` | `_tmpl$()` (cloned template) |
| Template hoisting | **NO** | YES (huge perf win) |
| Single optimization | Inline createElement, skip IIFE | Skip IIFE с single declaration |
| Static class shortcut | YES (in createElement arg) | inlined в template HTML |
| Dynamic field batching | Single S.effect для multi-field | Single effect с `_p$` accumulator |
| Helper classes | DOMExpression / Computation / SubComponent | wrapDynamics functions |
| String building | Plain concatenation | Babel AST builders |
| Source maps | Inline NUL markers | Babel-provided |
| LOC | 357 | ~1500+ (element + template combined) |

**Solid's evolution**:
1. **Template hoisting** — biggest perf win. Avoids N createElement calls для same JSX shape.
2. **Babel AST output** — more robust, integrates с other tools.
3. **More sophisticated isDynamic** — analyzes AST, не regex on string.
4. **More optimizations** — Solid дal детектирует static text, hoists, deduplicates templates.

Surplus's codeGen — **proof of concept**. Working но не fully optimized.

---

## 36.18. Lessons из Surplus codeGen

1. **Recursive descent через nested functions** в single closure — simple, no class hierarchy.

2. **Helper accumulator classes** (DOMExpression/Computation/SubComponent) — clean intermediate representations.

3. **String concatenation для output** — simpler than AST manipulation. Trade-off: less robust для downstream tooling.

4. **Two-stage compilation** (build → emit) — separates "what to do" from "how to format".

5. **Hierarchical variable naming** (`__div2_span1`) — auto-readable generated code.

6. **`Object.assign` для component props** — predates Solid's `mergeProps`. Same idea.

7. **Range markers для inserts** (`{ start: id, end: id }`) — predates Solid's marker comments.

8. **Single S.effect per element для multiple dynamic fields** — predates Solid's `wrapDynamics`.

9. **Static class shortcut** (passed to createElement) — saves separate setter statement.

10. **Source map markers as NUL strings** — clever inline approach. Extracted/converted later.

11. **`noApparentSignals` regex heuristic** — fast but coarse. Solid's `isDynamic` walks AST для accuracy.

12. **No template hoisting** — biggest lesson. Solid's evolution shows this matters for perf.

---

## 36.19. Сравнение Surplus → Solid evolution path

```
Surplus.createElement(tag, className, parent)
    ↓ (Adam Haile, ~2016)
[fork by Ryan Carniato]
    ↓ (~2018)
dom-expressions/createTemplate + insert
    ↓ (template hoisting innovation)
const _tmpl$ = template(`<div class="x"></div>`); _tmpl$()
```

Solid'овский **template** function вместо `createElement` — biggest single perf win. ~5-10x faster для static-heavy templates.

Adam Haile's Surplus laid foundation. Ryan Carniato evolved it. Both built on S.js reactivity.

---

## Что нужно запомнить из Части 36

1. **codeGen — string-based code generation**. Не AST→AST. Output: JS code strings.

2. **Two-stage**: `build*` functions build intermediate DOMExpression, `emit*` formats to string.

3. **`compileHtmlElement` has 3 paths**: empty (fast), single-static-class (fast), default (full IIFE).

4. **`buildDOMExpression`** recursive walker. Accumulates ids/statements/computations.

5. **`fieldsDynamic`** check — если any reactive → wrap fields в single S.effect. Else inline statements.

6. **Hierarchical variable naming**: `__`, `__div2`, `__div2_span1`. Auto-readable code.

7. **`noApparentSignals(code)`** heuristic — regex-based static-vs-reactive. Less accurate than Solid's AST-based isDynamic.

8. **Range markers для inserts**: `{ start: anchor, end: anchor }`. Predates Solid's comment markers.

9. **Single effect для multiple dynamic fields** — `addComputation(fieldStmts, null, null, loc)`. Predates `wrapDynamics`.

10. **SubComponent compilation**: group fields into property objects, merge с children, `Object.assign` if multiple.

11. **Fns get IIFE wrap** для refs assignment + computations.

12. **`Surplus.createElement(tag, className, parent)`** — runtime helper. Takes inline className + parent. Saves separate statements.

13. **`codeStr(str)`** — string literal generator. Escapes backslashes/quotes/newlines.

14. **`indent(prev)`** — extract indentation from previous code. Generate 3 indent levels.

15. **No template hoisting** — biggest gap vs Solid. Solid's template() + cloneNode = 5-10x faster initial render.

16. **Source map markers** — NUL-byte strings embedded в output. Stripped + converted by sourcemap.ts later.

17. **Heritage**: Surplus.createElement → dom-expressions.template (Ryan's innovation). Adam laid foundation, Ryan evolved.
