# Часть 23. JSX Compiler: Shared Infrastructure — `transform.js`, `utils.js`, `validate.js`

Файлы:
- `babel-plugin-jsx-dom-expressions/src/shared/transform.js` (239 строк) — main entry point для JSX trans
- `babel-plugin-jsx-dom-expressions/src/shared/utils.js` (481 строка) — utility функции (изученные тут селективно)
- `babel-plugin-jsx-dom-expressions/src/shared/validate.js` (96 строк) — HTML validation

Это **общая инфраструктура compilation pipeline**, разделяемая между DOM/SSR/Universal targets. Самая важная часть **компилятора** — здесь decision-making "что это за JSX node" и dispatching to target-specific transformers.

---

## 23.1. `transform.js` — main entry для JSX node (239 строк)

### `transformJSX(path, state)` (S:21-52)

```js
export function transformJSX(path, state) {
  if (state.skip) return;
  const config = getConfig(path);
  const replace = transformThis(path);
  const result = transformNode(
    path,
    t.isJSXFragment(path.node) ? {} : { topLevel: true, lastElement: true }
  );
  const template = getCreateTemplate(config, path, result);
  path.replaceWith(replace(template(path, result, false)));
  path.traverse({
    enter(path) {
      if (path.node.leadingComments && path.node.leadingComments[0] && path.node.leadingComments[0].value.trim() === config.staticMarker) {
        path.node.leadingComments.shift();
      }
    }
  });
}
```

**Это то, что Babel вызывает для каждого JSXElement и JSXFragment** (зарегистрировано в index.ts visitor).

### Step by step

1. **`state.skip`** check — выходит если preprocess решил пропустить файл.
2. **`getConfig(path)`** — get merged config from file metadata.
3. **`transformThis(path)`** — handle `this` references в JSX (см. ниже). Returns a `replace` function.
4. **`transformNode(path, info)`** — main transformation. Returns `result` object с template/exprs/declarations/dynamics.
5. **`getCreateTemplate(config, path, result)`** — pick target-specific template builder (DOM/SSR/Universal).
6. **`template(path, result, false)`** — build final code expression.
7. **`replace(...)`** — wrap with this-binding if needed.
8. **`path.replaceWith(...)`** — substitute compiled code за JSX node.
9. **Final pass**: remove leading `@once` comments из child nodes (they served their purpose during isDynamic check).

### Key insight

`transformJSX` сам по себе **не делает heavy lifting**. Он dispatcher:
- `transformNode` recursively builds intermediate `result` (template string + exprs).
- `getCreateTemplate` picks the right backend.
- Final `template()` call from backend turns intermediate в actual JS code.

---

## 23.2. `transformNode(path, info)` (S:118-203)

**Recursive entry point для каждой ноды JSX tree**. Dispatches based on node type.

### Branches

```js
if (t.isJSXElement(node)) {
  return transformElement(config, path, info);
}
```

**`<div>...</div>`** → `transformElement`. Then dispatches to target-specific DOM/SSR/Universal transformer.

```js
else if (t.isJSXFragment(node)) {
  let results = { template: "", declarations: [], exprs: [], dynamics: [] };
  transformFragmentChildren(path.get("children"), results, config);
  return results;
}
```

**`<>...</>`** → fragment. Initialize empty results. transformChildren fills it (Часть 24).

```js
else if (t.isJSXText(node) || (staticValue = getStaticExpression(path)) !== false) {
  const text = staticValue !== undefined
    ? info.doNotEscape ? staticValue.toString() : escapeHTML(staticValue.toString())
    : trimWhitespace(node.extra.raw);
  if (!text.length) return null;
  const results = { template: text, declarations: [], exprs: [], dynamics: [], postExprs: [], text: true };
  if (!info.skipId && config.generate !== "ssr")
    results.id = path.scope.generateUidIdentifier("el$");
  return results;
}
```

**`Hello`** (JSXText) **или** `{"static"}` (statically evaluatable expression) → text node:
- Get text content (escaped if HTML target).
- Return result с `template: text, text: true`.
- Generate unique id (`_el$1`, `_el$2`, etc.) if не SSR mode — for text node reference в compiled code.

`escapeHTML` handles `<`, `>`, `&`, `"` escapes для HTML attribute/text contexts.

```js
else if (t.isJSXExpressionContainer(node)) {
  if (t.isJSXEmptyExpression(node.expression)) return null;
  if (!isDynamic(path.get("expression"), { checkMember: true, checkTags: !!info.componentChild, native: !info.componentChild })) {
    return { exprs: [node.expression], template: "" };
  }
  // ... wrap dynamic в arrow function
}
```

**`{expression}`** in JSX:
- Empty (`{}`) → null.
- **Not dynamic** (static expression): use inline.
- **Dynamic**: wrap в arrow function. Special handling:
  - `wrapConditionals + conditional`: wrap via `transformCondition` (см. ниже).
  - `call expression()` (zero-arg call): use callee identity (skip extra wrapper).
  - Else: `() => expression` (default).

This is **the heart of static-vs-reactive detection**. Static expressions inlined; dynamic wrapped в getter so `effect()` can call them.

### `isDynamic` function (S:91-187)

Сложная heuristic. Walks expression AST, determines if "something reactive" can happen.

Considered dynamic if:
- **Call expression** `foo()` — might be reactive accessor.
- **Member access** `obj.prop` (если `checkMember`) — могут быть getters, reactive properties.
- **Spread** `...x` — opaque.
- **`in` operator** — opaque.
- **JSX element/fragment** (если `checkTags`) — nested JSX may be reactive.

NOT dynamic if:
- **Function literal** `() => {}` — handed off as callback, не reactive itself.
- Leading `@once` comment — explicit static override.

This determines whether expression needs wrapping в effect/arrow или может быть inlined directly.

```js
else if (t.isJSXSpreadChild(node)) {
  // <>{...arr}</> spread child
}
```

**`{...arr}`** spread в JSX children. Wrap in arrow function (always dynamic), unless `isDynamic` says no.

---

## 23.3. `transformThis(path)` (S:62-116)

Handles `this` references inside JSX. Solid components are functions, not classes — so `this` would be confusing. But class methods can call JSX with `this`.

### Setup phase (S:62-90)

Walks JSX tree, finds:
- **`this`** references → replace with `_self$` identifier.
- **`<this.Comp>`** → replace с `<_self$.Comp>`.

`getTargetFunctionParent` ensures мы only rewrite this references at correct nesting level (skip nested arrow functions which have own this scope).

### Wrap phase (S:91-115)

Returns function which wraps the compiled JSX node:

```js
return node => {
  if (thisId) {
    if (!parent || parent.block.type === "ClassMethod") {
      const decl = t.variableDeclaration("const", [t.variableDeclarator(thisId, t.thisExpression())]);
      if (parent) {
        const stmt = path.getStatementParent();
        stmt.insertBefore(decl);
      } else {
        return t.callExpression(t.arrowFunctionExpression([], t.blockStatement([decl, t.returnStatement(node)])), []);
      }
    } else {
      parent.push({ id: thisId, init: t.thisExpression(), kind: "const" });
    }
  }
  return node;
};
```

If thisId was needed:
- **ClassMethod parent**: `const _self$ = this;` inserted before statement OR wrapped в IIFE.
- **Other function parent**: push as block-scoped const.

This preserves `this` binding through subsequent reactive callbacks (which lose `this` context).

---

## 23.4. `getCreateTemplate(config, path, result)` (S:205-215)

```js
export function getCreateTemplate(config, path, result) {
  if ((result.tagName && result.renderer === "dom") || config.generate === "dom") {
    return createTemplateDOM;
  }
  if (result.renderer === "ssr" || config.generate === "ssr") {
    return createTemplateSSR;
  }
  return createTemplateUniversal;
}
```

3-way dispatch based on config.

`result.renderer` может override config (для **mixed-target** apps — некоторые tags rendered different way). Если result говорит "dom" → DOM. Else config decides.

Default fallback → Universal renderer.

---

## 23.5. `transformElement` (S:217-239)

```js
export function transformElement(config, path, info = {}) {
  const node = path.node;
  let tagName = getTagName(node);
  if (isComponent(tagName)) return transformComponent(path);
  const tagRenderer = (config.renderers ?? []).find(renderer => renderer.elements.includes(tagName));
  if (tagRenderer?.name === "dom" || getConfig(path).generate === "dom") {
    return transformElementDOM(path, info);
  }
  if (getConfig(path).generate === "ssr") {
    return transformElementSSR(path, info);
  }
  return transformElementUniversal(path, info);
}
```

For JSXElement:
1. Get tagName.
2. **If component** (capital letter) → `transformComponent` (Часть 24).
3. **Per-tag renderer override** — `config.renderers` may specify "use DOM renderer для these tags".
4. Else dispatch by config.

This allows libraries to mix renderers (e.g., HTML tags via DOM, custom tags via Universal).

---

## 23.6. `utils.js` — selected functions

481 строка. Большинство utility helpers. Покрою critical functions.

### Reserved namespaces (S:4-15)

```js
export const reservedNameSpaces = new Set(["class", "on", "oncapture", "style", "use", "prop", "attr", "bool"]);
export const nonSpreadNameSpaces = new Set(["class", "style", "use", "prop", "attr", "bool"]);
```

Two Sets:
- **`reservedNameSpaces`** — prefixes that have special handling (e.g., `on:click`, `prop:value`).
- **`nonSpreadNameSpaces`** — can't be applied through spread (must be explicit). Excludes `on:` and `oncapture:` (those CAN be spread).

### `registerImportMethod(path, name, moduleName)` (S:26-44)

```js
export function registerImportMethod(path, name, moduleName) {
  const imports = path.scope.getProgramParent().data.imports || (path.scope.getProgramParent().data.imports = new Map());
  moduleName = moduleName || getConfig(path).moduleName;
  if (!imports.has(`${moduleName}:${name}`)) {
    let id = addNamed(path, name, moduleName, { nameHint: `_$${name}` });
    imports.set(`${moduleName}:${name}`, id);
    return id;
  } else {
    let iden = imports.get(`${moduleName}:${name}`);
    return t.cloneNode(iden);
  }
}
```

**Adds named import to top of file**, returns the local identifier для use.

- Deduplicates: каждое `${moduleName}:${name}` combo imported once.
- `addNamed` (from @babel/helper-module-imports) — adds `import { name as _$name } from "moduleName"`.
- `nameHint: "_$name"` — prefix `_$` для clarity (compiled vs user identifiers).
- **Returns cloned identifier** because babel-preset-env transforms imports in-place and same identifier can cause issues.

### `getTagName(tag)` (S:67-70)

```js
export function getTagName(tag) {
  const jsxName = tag.openingElement.name;
  return jsxElementNameToString(jsxName);
}
```

Returns tag name as string. Handles plain (`div`), member (`MyLib.Comp`), namespaced (`svg:circle`).

### `isComponent(tagName)` (S:72-78)

```js
export function isComponent(tagName) {
  return (
    (tagName[0] && tagName[0].toLowerCase() !== tagName[0]) ||
    tagName.includes(".") ||
    /[^a-zA-Z]/.test(tagName[0])
  );
}
```

**Decision rule для component vs element**:
- **First char uppercase** → component (`MyComp`).
- **Contains `.`** → component (`MyLib.Comp`).
- **First char non-alphabetic** → component (`$Special`, `_internal`).

Else → HTML element.

This is the **JSX convention** since React. Lowercase = element, uppercase = component.

### `escapeHTML(s, attr)` (S:345-388)

Replaces `<` (or `"` для attribute context) and `&` with HTML entities.

Optimized: scan once, build output only if escape needed.

### `transformCondition(path, inline, deep)` (S:270-343)

**`wrapConditionals` magic**. Wraps conditional/logical expressions для proper reactive behavior.

Example:
```tsx
{show() ? <A /> : <B />}
```

Naive output: `() => show() ? <A /> : <B />` — re-renders both A and B every time show() changes (since both reactive expressions tracked).

`transformCondition` output:
```js
(() => {
  var _c$ = memo(() => !!show());
  return () => _c$() ? <A /> : <B />;
})()
```

Now memo'ed boolean test — A only rebuilt if show truthiness changes, not on every show() update.

Used in `transformNode` для conditional JSXExpressionContainer.

### `canNativeSpread(key, opts)` (S:409-415)

```js
export function canNativeSpread(key, { checkNameSpaces } = {}) {
  if (checkNameSpaces && key.includes(":") && nonSpreadNameSpaces.has(key.split(":")[0]))
    return false;
  if (key === "ref") return false;
  return true;
}
```

Determines if prop can be spread natively. **`ref`** never spreadable (it's callback, not actual prop). Namespaced things like `class:`, `style:` not spreadable.

### `getNumberedId(num)` (S:417-431)

```js
const chars = "etaoinshrdlucwmfygpbTAOISWCBvkxjqzPHFMDRELNGUKVYJQZX_$";
const base = chars.length;

export function getNumberedId(num) {
  let out = "";
  do {
    const digit = num % base;
    num = Math.floor(num / base);
    out = chars[digit] + out;
  } while (num !== 0);
  return out;
}
```

Generates short, valid JS identifier from number. Uses letter-frequency-sorted alphabet ("etaoin..." — most common English letters first). Base 53 (52 chars + `_` + `$`).

Examples:
- 0 → "e"
- 1 → "t"
- 52 → "te"

Used для template IDs (`_tmpl$e`, `_tmpl$t`, etc.). Most-common letters give shortest names — micro-bundle-size optimization.

### `evaluateAndInline(value, valueNode)` (S:451-480)

Recursively evaluates static expressions and replaces в AST. For example, `{1 + 2}` → `{3}`. Reduces runtime evaluation overhead.

Used selectively where pre-computation safe.

---

## 23.7. `validate.js` — HTML validation (96 строк)

Uses `parse5` library to **simulate browser HTML parsing** and detect malformed templates.

### Setup (S:5-8)

```js
const bodyElement = parse5.parse(`<!DOCTYPE html><html><head></head><body></body></html>`).childNodes[1].childNodes[1];
```

Mock `<body>` context. Templates parsed within this context (matches what browser does для html setter on body).

### `innerHTML(htmlFragment)` helper (S:10-16)

Wrapper: parses fragment в body context (using parse5's `parseFragment`), serializes back via `parse5.serialize`. If browser-rendering would change the HTML — output differs from input.

This is a parse-and-reserialize roundtrip in a sandboxed parse5 environment — никакой actual DOM access не происходит.

### `isInvalidMarkup(html)` (S:27-96)

Main validator. Steps:

1. **Normalize Solid-specific comments** (`<!>`, `<!$>`, `<!/>`) to standard HTML (`<!---->`, etc.).
2. **Replace text nodes с `#text`** — text comparison unreliable (encoding differences `doesn't` vs `doesn&#39;t`).
3. **Edge cases**: wrap `<td>`, `<tr>`, `<col>`, `<thead>` в proper parent context (these can't be top-level в body).
4. **Skip empty table components** — known valid.
5. **Compare**: parse + serialize through parse5. If differs from input → malformed.

**Common bugs caught**:
- `<div><p></div></p>` — browser auto-fixes to `<div><p></p></div>`.
- `<table><div></div></table>` — div ejected to before table.
- Unclosed quotes в attributes.

Used in **postprocess** (Часть 22) для warn on suspicious templates. Output goes to console.warn, not throw — templates still generated even if malformed.

---

## 23.8. Pipeline overview

Когда `transformJSX(path, state)` вызывается для top-level `<div>...</div>`:

```
1. transformJSX:
   - skip check
   - getConfig
   - transformThis (collect 'this' refs, prepare wrapping fn)
   - transformNode(path, { topLevel: true, lastElement: true })

2. transformNode dispatches:
   - JSXElement → transformElement(config, path, info)

3. transformElement:
   - getTagName → "div"
   - isComponent("div") → false
   - generate === "dom" → transformElementDOM(path, info)

4. transformElementDOM (Часть 26):
   - Walks children recursively (calls transformNode again).
   - Builds intermediate `result` { template, exprs, declarations, dynamics }.
   - Returns result.

5. Back в transformJSX:
   - getCreateTemplate → createTemplateDOM (Часть 25).
   - createTemplateDOM builds final JS expression.
   - replace(node) wraps with 'this' binding if needed.
   - path.replaceWith(...) substitutes JSX в AST.
```

Recursion depth depends на JSX tree depth. Each child element triggers nested transformElement → transformElementDOM call.

---

## 23.9. Сравнение с Flint

Flint compiler:
- Uses **SWC**, не Babel (different AST library).
- Single-target — нет dom/ssr/universal dispatch.
- Has `isDynamic`-like logic для static-vs-reactive detection.
- Has `transformCondition`-like logic для memoizing conditionals (`wrapConditionals` analog).
- No `validate` step (мы не проверяем malformed templates).
- No `@once` marker.
- No `escapeHTML` (handled differently).

**Что взять**:
- `validate` step — useful catch bugs early.
- `@once` marker — escape hatch для performance.
- `getNumberedId` letter-frequency naming — micro-optimization для bundle size.

---

## Что нужно запомнить из Части 23

1. **`transformJSX` — entry для каждой JSX node**. Не делает heavy work — dispatcher.

2. **`transformNode` recursive**: JSXElement → transformElement, JSXFragment → transformFragmentChildren, JSXText → text result, JSXExpressionContainer → conditional/dynamic logic.

3. **`transformElement` dispatches**: component (capital letter) → transformComponent. Element (lowercase) → DOM/SSR/Universal based on config.

4. **`transformThis` rewrites `this` references** в JSX. Inserts `const _self$ = this;` so reactive callbacks preserve binding.

5. **`getCreateTemplate` picks backend**: DOM/SSR/Universal. Based on result tag renderer hint OR config.

6. **`isComponent(tagName)`**: starts uppercase OR contains `.` OR starts non-alpha. JSX convention.

7. **`isDynamic(path, opts)`**: heuristic для static-vs-reactive. Checks call expressions, member access, JSX tags, spread, `in` operator. `@once` comment forces static.

8. **`transformCondition` memoizes conditional tests**. `{a() ? B : C}` becomes `var _c = memo(() => !!a()); () => _c() ? B : C`. A/C only rebuilt if truthiness changes.

9. **`registerImportMethod` deduplicates imports**. `${moduleName}:${name}` keyed Map. Returns cloned identifier (babel-preset-env compat).

10. **`reservedNameSpaces` vs `nonSpreadNameSpaces`** — 8 prefixes have special handling. 6 of them не spread-friendly (must be explicit).

11. **`getNumberedId` uses letter-frequency alphabet** ("etaoin..."). Shortest names для most-common indices. Micro-optimization.

12. **`escapeHTML` is single-pass scan**. Builds output только if escapes needed. Fast common case (most strings have no `<`/`&`).

13. **`validate.js` uses parse5** для mock browser parsing. Compare parsed-serialized vs source. Detects malformed templates.

14. **Mixed-target apps** supported through `config.renderers` array — different tags can use different backends.

15. **Flint gap**: no validate step, no @once, no multi-target. Все возможные additions.
