# Часть 29. JSX Compiler: SSR Target — `ssr/element.js` + `ssr/template.js`

Файлы:
- `babel-plugin-jsx-dom-expressions/src/ssr/element.js` (630 строк)
- `babel-plugin-jsx-dom-expressions/src/ssr/template.js` (74 строки)

**SSR target** — генерирует код для server-side rendering. Вместо DOM operations — производит **HTML strings**. Output функции вызываются на сервере, возвращают строку для отправки клиенту.

Это финальная часть разбора JSX compiler'а. После этого мы прошлись по всем 3 backends (DOM Часть 26-27, Universal Часть 28, SSR этот файл).

---

## 29.1. Mental model: HTML strings вместо DOM ops

**DOM target output**:
```js
var _tmpl$ = template(`<div class="x">hello</div>`);
const result = _tmpl$();  // Returns Element
```

**SSR target output**:
```js
var _tmpl$ = ["<div class=\"x\">hello</div>"];
const result = _$ssr(_tmpl$);  // Returns { t: "<div...>hello</div>" } object
```

Каждый JSX компилируется в `ssr(templateArray, ...dynamicValues)` call. Returns object with `.t` (template) property — concatenated HTML.

**При rendering on server**:
1. Call user component function.
2. Receive `{ t: "<html>..." }`.
3. Send `.t` as HTTP response.

Без DOM, без events (Solid'овский DOM activation happens via hydration on client).

---

## 29.2. `appendToTemplate(template, value)` helper (S:27-34)

```js
function appendToTemplate(template, value) {
  let array;
  if (Array.isArray(value)) {
    [value, ...array] = value;
  }
  template[template.length - 1] += value;
  if (array && array.length) template.push.apply(template, array);
}
```

Helper для building template array. Template is `string[]` где adjacent strings concatenate. Used extensively to build up HTML string.

Если value array — append first item к last template string, push rest.

Why array? Because dynamic values create gaps — `["<div>", DYNAMIC_VALUE, "</div>"]`. Strings around hold static parts.

---

## 29.3. `transformElement(path, info)` (S:36-98)

```js
export function transformElement(path, info) {
  path.get("openingElement").get("attributes").forEach(attr => {
    evaluateAndInline(attr.node.value, attr.get("value"));
  });

  const config = getConfig(path);
  const tagName = getTagName(path.node);
  if (tagName === "script" || tagName === "style") path.doNotEscape = true;

  // contains spread attributes
  if (path.node.openingElement.attributes.some(a => t.isJSXSpreadAttribute(a)))
    return createElement(path, { ...info, ...config });

  const voidTag = VoidElements.indexOf(tagName) > -1,
    results = {
      template: [`<${tagName}`],
      templateValues: [],
      declarations: [],
      exprs: [],
      dynamics: [],
      tagName,
      wontEscape: path.node.wontEscape,
      renderer: "ssr"
    };

  if (info.topLevel && config.hydratable) {
    if (tagName === "head") {
      // wrap in NoHydration
      // ...
    }
    results.template.push("");
    results.templateValues.push(t.callExpression(registerImportMethod(path, "ssrHydrationKey"), []));
  }
  transformAttributes(path, results, { ...config, ...info });
  appendToTemplate(results.template, ">");
  if (!voidTag) {
    transformChildren(path, results, { ...config, ...info });
    appendToTemplate(results.template, `</${tagName}>`);
  }
  return results;
}
```

### Setup (S:37-46)

- Pre-evaluate static.
- **`script`/`style` tags** → `path.doNotEscape = true`. Content inside script/style shouldn't be HTML-escaped (its код или CSS).

### Spread shortcut (S:48-50)

```js
if (path.node.openingElement.attributes.some(a => t.isJSXSpreadAttribute(a)))
  return createElement(path, { ...info, ...config });
```

**If spread present → delegate к `createElement` function** (different from transformElement, separate code path для SSR spread handling). SSR spreads complex — special handler.

### Results object (S:52-62)

```js
results = {
  template: [`<${tagName}`],
  templateValues: [],
  declarations: [],
  exprs: [],
  dynamics: [],
  tagName,
  wontEscape: path.node.wontEscape,
  renderer: "ssr"
};
```

Key differences from DOM:
- **`template` is array of strings**, not single string. Gaps между strings filled by `templateValues`.
- **`templateValues`** — array of expressions corresponding to gaps.
- **`wontEscape`** — flag inherited from parent. If true, content шит template strings without escaping.

Example template: `["<div class=\"", "\">", "Hello ", "</div>"]` с values `[classValue, "", nameValue, ""]`. Final HTML: `<div class="card">Hello John</div>`.

### Hydration key (S:64-90)

```js
if (info.topLevel && config.hydratable) {
  if (tagName === "head") {
    // special head wrapping in NoHydration
    return results;
  }
  results.template.push("");
  results.templateValues.push(t.callExpression(registerImportMethod(path, "ssrHydrationKey"), []));
}
```

**If top-level + hydratable**:
- **`<head>`** specially wrapped в `<NoHydration>` (server) — its contents don't need client hydration.
- **Other elements** — push empty template gap + `ssrHydrationKey()` call.

`ssrHydrationKey()` returns string like ` data-hk="0a1b"`. Inserted into opening tag — gives client hydration key для matching.

### Build tag (S:91-96)

```js
transformAttributes(path, results, { ...config, ...info });
appendToTemplate(results.template, ">");
if (!voidTag) {
  transformChildren(path, results, { ...config, ...info });
  appendToTemplate(results.template, `</${tagName}>`);
}
```

- Process attributes (S:223-450 area).
- Close opening tag.
- Process children (recursive transformNode).
- Close tag (unless void).

---

## 29.4. `setAttr(attribute, results, name, value, isSVG)` (S:106-127)

```js
function setAttr(attribute, results, name, value, isSVG) {
  let parts, namespace;
  if ((parts = name.split(":")) && parts[1] && reservedNameSpaces.has(parts[0])) {
    name = parts[1];
    namespace = parts[0];
  }
  name = toAttribute(name, isSVG);
  const attr = t.callExpression(registerImportMethod(attribute, "ssrAttribute"), [
    t.stringLiteral(name),
    value,
    t.booleanLiteral(false)
  ]);
  if (results.template[results.template.length - 1].length) {
    results.template.push("");
    results.templateValues.push(attr);
  } else {
    const last = results.templateValues.length - 1;
    results.templateValues[last] = t.binaryExpression("+", results.templateValues[last], attr);
  }
}
```

**Generates `ssrAttribute(name, value, false)` call**. Returns runtime string `" name=\"value\""`.

Push as template gap OR concatenate с existing gap.

`ssrAttribute(name, value, false)` (from solid-js/web/server) — handles escaping, omitting if value falsy, etc.

`reservedNameSpaces` stripped (style:/class:/etc. on server become regular attributes).

---

## 29.5. `escapeExpression(path, expression, attr, escapeLiterals)` (S:129-191)

**Sophisticated escape function** — recursively walks expression, decides whether each leaf needs HTML escape wrap.

```js
function escapeExpression(path, expression, attr, escapeLiterals) {
  if (t.isStringLiteral(expression) || t.isNumericLiteral(expression) || ...) {
    if (escapeLiterals) {
      // Inline escape static string
      return t.stringLiteral(escapeHTML(expression.value, attr));
    }
    return expression;
  } else if (t.isFunction(expression)) {
    // Walk function body, escape return statements
  } else if (t.isTemplateLiteral(expression)) {
    // Escape each expression inside template
  } else if (t.isUnaryExpression(expression)) {
    return expression;  // !x, -x — safe
  } else if (t.isBinaryExpression(expression)) {
    // Walk both sides
  } else if (t.isConditionalExpression(expression)) {
    // Walk consequent + alternate
  } else if (t.isLogicalExpression(expression)) {
    if (expression.operator === "&&") {
      expression.right = escapeExpression(...);  // only escape right side of &&
      return expression;
    }
  } else if (t.isCallExpression(expression) && t.isFunction(expression.callee)) {
    // IIFE — walk callee body
  } else if (t.isJSXElement(expression) && !isComponent(getTagName(expression))) {
    expression.wontEscape = true;  // JSX produces HTML, don't escape
    return expression;
  }
  
  // Default: wrap в escape() runtime call
  return t.callExpression(registerImportMethod(path, "escape"), [expression, ...attr ? [t.booleanLiteral(true)] : []]);
}
```

**Smart recursion**:
- **Literals** — inline-escape (compile-time).
- **Functions / IIFEs** — walk bodies.
- **TemplateLiterals** — escape each ${expr}.
- **Unary expressions** (`!x`, `-x`) — safe, no wrap.
- **Binary/Conditional/Logical** — walk operands.
- **`&&` operator special** — only right side escaped (left is condition).
- **JSX element non-component** — `wontEscape = true` (its output is already HTML).
- **Default** — wrap в runtime `escape(expr)` call.

`escape` runtime function HTML-escapes string at render time.

`attr` flag — escape для attribute context (also escape quotes).

This level of compile-time escaping reduces runtime calls. Most static strings escaped at compile, no overhead.

---

## 29.6. `transformToObject(attrName, attributes, selectedAttributes)` (S:193-225)

```js
function transformToObject(attrName, attributes, selectedAttributes) {
  const properties = [];
  const existingAttribute = attributes.find(a => a.node.name.name === attrName);
  for (let i = 0; i < selectedAttributes.length; i++) {
    const attr = selectedAttributes[i].node;
    const computed = !t.isValidIdentifier(attr.name.name.name);
    if (!computed) attr.name.name.type = "Identifier";
    properties.push(t.objectProperty(
      computed ? t.stringLiteral(attr.name.name.name) : attr.name.name,
      t.isJSXExpressionContainer(attr.value) ? attr.value.expression : attr.value
    ));
    (existingAttribute || i) && attributes.splice(selectedAttributes[i].key, 1);
  }
  // ... assemble into existing or new attribute
}
```

Combines multiple namespaced attributes (`style:color`, `style:background`) into single object form (`style={{ color, background }}`).

Used for compatibility — SSR backend handles object form, namespaced individuals are split first then re-combined.

---

## 29.7. `transformAttributes` for SSR (S:227-450 area)

(File too long to fully cover in this part, but the structure similar to DOM/Universal with SSR-specific differences.)

Key differences from DOM:
- **No event handlers** — `onClick={fn}` skipped (no DOM events on server).
- **No `ref={...}`** — refs only client-side.
- **No DelegatedEvents** — irrelevant.
- **Styles combined to single `style="..."` attribute** через transformToObject.
- **classList → space-separated class string**.
- **Dynamic attrs → template gaps** с `ssrAttribute(name, valueExpr, false)` calls.

---

## 29.8. SSR transformChildren

Children compiled as:
- **Static text** → inline в template string (HTML-escaped via escapeHTML).
- **Dynamic `{expr}`** → template gap + `escape(expr)` call.
- **JSX child elements** → recursively compiled, concatenated into template arrays.

Adjacent template strings concatenated. Sequential gaps merge value expressions.

---

## 29.9. `ssr/template.js` — `createTemplate` (S:4-67)

```js
export function createTemplate(path, result) {
  if (!result.template) {
    return result.exprs[0];
  }

  let template, id;

  if (!Array.isArray(result.template)) {
    template = t.stringLiteral(result.template);
  } else if (result.template.length === 1) {
    template = t.stringLiteral(result.template[0]);
  } else {
    const strings = result.template.map(tmpl => t.stringLiteral(tmpl));
    template = t.arrayExpression(strings);
  }

  const templates = path.scope.getProgramParent().data.templates || (path.scope.getProgramParent().data.templates = []);
  const found = templates.find(tmp => {
    if (t.isArrayExpression(tmp.template) && t.isArrayExpression(template)) {
      return tmp.template.elements.every((el, i) => template.elements[i] && el.value === template.elements[i].value);
    }
    return tmp.template.value === template.value;
  });
  if (!found) {
    id = path.scope.generateUidIdentifier("tmpl$");
    templates.push({ id, template, templateWithClosingTags: template, renderer: "ssr" });
  } else id = found.id;

  if (result.wontEscape) {
    if (!Array.isArray(result.template) || result.template.length === 1) return id;
    else if (
      Array.isArray(result.template) && result.template.length === 2 &&
      result.templateValues[0].type === "CallExpression" &&
      result.templateValues[0].callee.name === "_$ssrHydrationKey"
    ) {
      // remove unnecessary ssr call when only hydration key is used
      return t.binaryExpression("+",
        t.binaryExpression("+",
          t.memberExpression(id, t.numericLiteral(0), true),
          result.templateValues[0]),
        t.memberExpression(id, t.numericLiteral(1), true)
      );
    }
  }
  return t.callExpression(
    registerImportMethod(path, "ssr"),
    Array.isArray(result.template) && result.template.length > 1
      ? [id, ...result.templateValues]
      : [id]
  );
}
```

### Build template AST

- **Not array** OR **single string** → simple stringLiteral.
- **Array** → arrayExpression of stringLiterals.

### Dedup (S:23-30)

```js
const found = templates.find(tmp => {
  if (t.isArrayExpression(tmp.template) && t.isArrayExpression(template)) {
    return tmp.template.elements.every((el, i) => template.elements[i] && el.value === template.elements[i].value);
  }
  return tmp.template.value === template.value;
});
```

Search global templates list. **Compare arrays element-by-element** OR string equality. If found → reuse existing id.

### Optimization for `wontEscape` (S:41-60)

If template content is **not escaped** (raw HTML output):
- **Single template** → return id directly (no ssr() call needed).
- **2-element template + just ssrHydrationKey**:
  ```js
  // Instead of: ssr(_tmpl$, _$ssrHydrationKey())
  // Just: _tmpl$[0] + _$ssrHydrationKey() + _tmpl$[1]
  ```
  
  Avoid function call overhead.

### Default (S:61-66)

```js
return t.callExpression(
  registerImportMethod(path, "ssr"),
  Array.isArray(result.template) && result.template.length > 1
    ? [id, ...result.templateValues]
    : [id]
);
```

`ssr(templateArray, ...values)` runtime call. Returns `{ t: concatenatedHTML }` object.

---

## 29.10. `appendTemplates` for SSR (S:69-74)

```js
export function appendTemplates(path, templates) {
  const declarators = templates.map(template => {
    return t.variableDeclarator(template.id, template.template);
  });
  path.node.body.unshift(t.variableDeclaration("var", declarators));
}
```

Same pattern as DOM (Часть 25). Unshift templates to file top.

Output:
```js
var _tmpl$ = ["<div>", "</div>"],
    _tmpl$2 = ["<span class=\"", "\">Hello</span>"];
```

Templates are plain arrays in SSR mode. Runtime `ssr()` function concatenates с dynamic values.

---

## 29.11. Полный пример: SSR compile

```tsx
function Card(props) {
  return (
    <div class="card">
      <h3>{props.title}</h3>
      <p>{props.text}</p>
    </div>
  );
}
```

SSR-compiled output:

```js
import { ssr as _$ssr, escape as _$escape, ssrHydrationKey as _$ssrHydrationKey } from "solid-js/web";

var _tmpl$ = ["<div class=\"card\"", "><h3>", "</h3><p>", "</p></div>"];

function Card(props) {
  return _$ssr(_tmpl$,
    _$ssrHydrationKey(),
    _$escape(props.title),
    _$escape(props.text)
  );
}
```

When called server-side:
```js
const result = Card({ title: "Hello", text: "World" });
// result = { t: '<div class="card" data-hk="0a1b"><h3>Hello</h3><p>World</p></div>' }

response.write(result.t);
```

Static parts inlined в template array. Dynamic values escaped (or `wontEscape`-marked). Single concatenation at runtime.

---

## 29.12. SSR vs DOM compile output comparison

Same source:
```tsx
<div class="card"><span>{name()}</span></div>
```

**DOM output**:
```js
var _tmpl$ = template(`<div class="card"><span></span></div>`);
(() => {
  var _el$ = _tmpl$(), _el$2 = _el$.firstChild;
  insert(_el$2, () => name());
  return _el$;
})();
```

**SSR output**:
```js
var _tmpl$ = ["<div class=\"card\"><span>", "</span></div>"];
ssr(_tmpl$, escape(name()));
```

**Differences**:
- DOM: template cloned, walk, insert (reactive).
- SSR: template + interpolation, escape, single string.

Both extremely fast for their context.

---

## 29.13. SSR + hydration cycle

```
1. Server:
   - User request hits server.
   - Component called: Card({ title: "X", text: "Y" }).
   - Returns { t: "<div data-hk=\"0a1b\"...>" }.
   - Send HTML response.

2. Client receives HTML:
   - Browser parses, displays static content immediately.
   - Solid client bundle loads.
   - hydrate(() => <App />, document.body) called.
   
3. Hydration:
   - sharedConfig.context set.
   - JSX runs again on client.
   - getNextElement finds existing DOM by data-hk.
   - Reuses existing elements (no new creation).
   - Wires up event handlers (assignment to elem.$$click etc.).
   - Effects start running, reactivity active.
   
4. App now interactive.
```

Without SSR: blank page until JS loads. With SSR: instant first paint.

---

## 29.14. Сравнение с Flint

Flint **не имеет** SSR target. Compiler outputs только DOM code.

**Чтобы добавить SSR target в Flint**:
1. New backend `ssr/` directory (~700 LOC порт ssr/element.js + ssr/template.js).
2. Server-side runtime: `ssr()`, `escape()`, `ssrAttribute()`, `ssrHydrationKey()` functions (~150 LOC).
3. Hydration infrastructure (Часть 13) — sharedConfig.
4. Compiler config `generate: "dom" | "ssr"` switch.

Total: ~1000-1500 LOC + integration. Significant work, but well-understood territory.

**Bonus**: streaming SSR via renderToStream — additional ~200 LOC, requires async Suspense (Часть 17). Big architectural commitment.

---

## 29.15. Полная картина компилятора (Части 22-29)

```
22. Entry: index.ts, config.ts — plugin registration, options
23. shared/transform.js + utils.js — main dispatcher, isDynamic, transformCondition
24. shared/component.js — <Comp> → createComponent()
25. dom/template.js + dom/constants.js — final IIFE assembly for DOM
26. dom/element.js Part 1 — transformElement, setAttr, transformAttributes (688 LOC)
27. dom/element.js Part 2 — transformChildren, processSpreads
28. universal/element.js + universal/template.js — abstract renderer backend
29. ssr/element.js + ssr/template.js — server-side string rendering backend
```

**Total LOC analyzed**: ~4194 lines compiler source → ~6000+ lines documentation.

---

## Что нужно запомнить из Части 29

1. **SSR target generates HTML strings**, not DOM operations. Templates are `string[]` arrays joined с dynamic values.

2. **`ssr(template, ...values)` runtime function** concatenates. Returns `{ t: HTMLString }` object.

3. **`templateValues` array** holds dynamic expressions, interleaved with template strings (`["<div>", expr1, "</div>"]`).

4. **`escape(value, attr?)` runtime function** HTML-escapes at render time. Used for unsafe dynamic values.

5. **`escapeExpression` compile-time logic** — recursively analyzes expressions, escapes literals at compile time, wraps unknowns в runtime escape().

6. **`script`/`style` tags** → `doNotEscape = true`. Content not HTML-escaped (it's код/CSS).

7. **`ssrHydrationKey()` inserts `data-hk="..."`** into opening tag. Client uses for matching during hydration.

8. **`<head>` wrapped в NoHydration** в hydratable mode. Head content not hydratable.

9. **No event handlers / refs / DelegatedEvents** — server-side has no DOM events.

10. **Style/classList merged to single attributes**. Object form через transformToObject.

11. **Spread attributes** → fallback to `createElement` function (separate code path).

12. **Templates dedup'd** like DOM — same content → same `_tmpl$` constant.

13. **`wontEscape` optimization**: single-template + no escape needed → return template id directly. Skip ssr() call.

14. **Special case**: 2-template + only ssrHydrationKey → inline concatenation. Avoids ssr() function call overhead.

15. **SSR templates are plain arrays**, не template() factory calls. Lighter weight (just strings, no DOM parsing).

16. **SSR + hydration cycle**: server-rendered HTML → client hydrate finds via data-hk → wires reactivity. Fast first paint.

17. **Flint gap**: no SSR target. ~1000-1500 LOC additional если будем делать. Plus hydration infrastructure.
