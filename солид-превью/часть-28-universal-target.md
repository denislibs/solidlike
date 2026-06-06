# Часть 28. JSX Compiler: Universal Target — `universal/element.js` + `universal/template.js`

Файлы:
- `babel-plugin-jsx-dom-expressions/src/universal/element.js` (395 строк)
- `babel-plugin-jsx-dom-expressions/src/universal/template.js` (107 строк)

**Universal target** — для **не-DOM рендереров** (canvas, native, Lit, etc.). Generates code, который вызывает abstract `createElement`/`insertNode`/`setProp` functions instead of native DOM APIs.

Это **simplest backend** — нет templates, нет walking firstChild/nextSibling, нет HTML strings. Каждый element создаётся через factory call.

---

## 28.1. Mental model: разница с DOM target

**DOM target** (Часть 26-27):
```js
var _tmpl$ = template(`<div class="card"><span></span></div>`);

var _el$ = _tmpl$(),
    _el$2 = _el$.firstChild;
insert(_el$, () => count());
```

Template cloning + sibling walk + DOM ops.

**Universal target**:
```js
var _el$ = createElement("div"),
    _el$2 = createElement("span");

insertNode(_el$, _el$2);
setProp(_el$, "class", "card");
insert(_el$, () => count());
```

Каждый element создан **separately**. `insertNode(parent, child)` builds tree.

**Use cases**:
- Solid Native (React Native equivalent for Solid).
- solid-canvas (Canvas rendering).
- hyper-dom-expressions (hyperscript / non-template environments).
- Custom domain-specific renderers.

Cost: больше runtime work (N createElement calls vs 1 clone). Benefit: works in environments without HTML parser.

---

## 28.2. `transformElement(path, info)` (S:18-55)

```js
export function transformElement(path, info) {
  path.get("openingElement").get("attributes").forEach(attr => {
    evaluateAndInline(attr.node.value, attr.get("value"));
  });

  let tagName = getTagName(path.node),
    results = {
      id: path.scope.generateUidIdentifier("el$"),
      declarations: [],
      exprs: [],
      dynamics: [],
      postExprs: [],
      tagName,
      renderer: "universal"
    };

  results.declarations.push(
    t.variableDeclarator(
      results.id,
      t.callExpression(
        registerImportMethod(path, "createElement", getRendererConfig(path, "universal").moduleName),
        [t.stringLiteral(tagName)]
      )
    )
  );

  transformAttributes(path, results);
  transformChildren(path, results);

  return results;
}
```

**Much simpler than DOM transformElement** (~38 строк vs ~144).

### Setup

- Pre-evaluate static expressions.
- `results` object **без `template`**, **без `templateWithClosingTags`**. Universal target doesn't generate template strings.
- `renderer: "universal"` marker.

### Element declaration

```js
var _el$ = createElement("div");
```

Single line per element. No SVG namespace check (target-specific), no void tag handling, no isCustomElement check (universal renderer handles).

Then transformAttributes + transformChildren build up exprs/dynamics.

**No `info` flags used** — universal target простее, не нужны lastElement/toBeClosed/topLevel optimizations.

---

## 28.3. `setAttr(path, elem, name, value, opts)` (S:213-219)

```js
export function setAttr(path, elem, name, value, { prevId } = {}) {
  if (!value) value = t.booleanLiteral(true);
  return t.callExpression(
    registerImportMethod(path, "setProp", getRendererConfig(path, "universal").moduleName),
    prevId ? [elem, t.stringLiteral(name), value, prevId] : [elem, t.stringLiteral(name), value]
  );
}
```

7 строк. **Just calls `setProp`**.

Universal renderer определяет `setProp(node, name, value, prev?)`. Renderer decides what to do (set property, set attribute, special handling).

**No dispatch tree** like DOM setAttr — renderer-side responsibility.

This is **the universal contract**: renderer provides:
- `createElement(tag)` → node.
- `createTextNode(text)` → node.
- `insertNode(parent, child, anchor?)`.
- `setProp(node, name, value, prev?)`.
- `insert(parent, accessor, marker?, initial?)`.
- `use(directive, node, accessor?)`.
- `spread(node, props, hasChildren?)`.

That's the **whole API** universal renderer must implement.

---

## 28.4. `transformAttributes(path, results)` (S:57-211)

154 строки. Much simpler than DOM version (688 строк).

### Setup (S:58-62)

```js
let children, spreadExpr;
let attributes = path.get("openingElement").get("attributes");
const elem = results.id,
  hasChildren = path.node.children.length > 0,
  config = getConfig(path);
```

No `isSVG`, no `isCE`, no `tagName` decisions — universal doesn't care.

### Spread preprocessing (S:64-75)

Same pattern as DOM: detect spreads, `processSpreads` rewrites attributes + returns spread expression.

### Walk attributes (S:77-206)

For each:

**`ref={expr}`** — same 3 patterns as DOM/component: assignable identifier, const/function, call expression. Uses `use(refValue, elem)` for callback invocation.

**`use:directive`** — `use(directive, elem, () => value)`.

**`children`** — saved для transformChildren.

**Dynamic attribute** → push to `results.dynamics`:
```js
results.dynamics.push({ elem, key, value: value.expression });
```

`wrapDynamics` (см. ниже) wraps batch в effect.

**Static attribute** → push expression:
```js
results.exprs.push(t.expressionStatement(setAttr(attribute, elem, key, value.expression)));
```

Calls `setProp(_el$, "key", value)` directly.

### No event handler special path

**Notable absence**: no `onClick` special handling. No `DelegatedEvents`. No `addEventListener` mapping.

Universal renderer's `setProp` must handle event-style names itself if relevant. Some renderers (canvas) have no events.

### Post-walk (S:207-210)

```js
if (spreadExpr) results.exprs.push(spreadExpr);
if (!hasChildren && children) {
  path.node.children.push(children);
}
```

Append spread + handle artificial children.

---

## 28.5. `transformChildren(path, results)` (S:221-302)

82 строки. Builds child tree via explicit `insertNode` calls.

### Setup (S:222-232)

```js
const filteredChildren = filterChildren(path.get("children")),
  multi = checkLength(filteredChildren),
  childNodes = filteredChildren.map(transformNode).reduce((memo, child) => {
    if (!child) return memo;
    const i = memo.length;
    if (child.text && i && memo[i - 1].text) {
      memo[i - 1].template += child.template;
      memo[i - 1].templateWithClosingTags += child.templateWithClosingTags || child.template;
    } else memo.push(child);
    return memo;
  }, []);
```

Filter empty + reduce.

**Text consolidation** — adjacent text children merged. Same pattern as DOM (Часть 27).

### Walk loop (S:234-300)

```js
const appends = [];
childNodes.forEach((child, index) => {
  if (!child) return;
  if (child.tagName && child.renderer !== "universal") {
    throw new Error(`<${child.tagName}> is not supported...`);
  }
  if (child.id) {
    // ELEMENT CHILD
  } else if (child.exprs.length) {
    // EXPRESSION CHILD
  }
});
results.exprs.unshift(...appends);
```

#### Element child (S:241-277)

```js
if (child.id) {
  let insertNode = registerImportMethod(path, "insertNode", ...);
  let insert = child.id;
  if (child.text) {
    let createTextNode = registerImportMethod(path, "createTextNode", ...);
    if (multi) {
      results.declarations.push(t.variableDeclarator(
        child.id,
        t.callExpression(createTextNode, [
          t.templateLiteral([t.templateElement({ raw: escapeStringForTemplate(child.template) })], [])
        ])
      ));
    } else
      insert = t.callExpression(createTextNode, [
        t.templateLiteral([t.templateElement({ raw: escapeStringForTemplate(child.template) })], [])
      ]);
  }
  appends.push(t.expressionStatement(t.callExpression(insertNode, [results.id, insert])));
  results.declarations.push(...child.declarations);
  results.exprs.push(...child.exprs);
  results.dynamics.push(...child.dynamics);
}
```

Element OR text child with id.

**Text child special case**:
- **Multi**: declare `var _el$2 = createTextNode("text")`.
- **Single**: inline в insertNode call — `insertNode(_el$, createTextNode("text"))`.

`appends.push(insertNode(parent, child))` — adds to **separate appends array** (final append phase).

Why separate? Because insertNode calls должны run **AFTER** declarations + dynamic attribute setup. Otherwise we'd insert nodes into parent before configuring their attributes. Cleaner to batch all inserts at end.

#### Expression child (S:278-299)

```js
} else if (child.exprs.length) {
  let insert = registerImportMethod(path, "insert", ...);
  if (multi) {
    results.exprs.push(t.expressionStatement(t.callExpression(insert, [
      results.id,
      child.exprs[0],
      nextChild(childNodes, index) || t.nullLiteral()
    ])));
  } else {
    results.exprs.push(t.expressionStatement(t.callExpression(insert, [results.id, child.exprs[0]])));
  }
}
```

Same pattern as DOM:
- Multi → `insert(parent, expr, nextSibling)`.
- Single → `insert(parent, expr)`.

**No marker/placeholder cases** — universal doesn't have comment placeholders.

### Final assembly (S:301)

```js
results.exprs.unshift(...appends);
```

Prepend appends to exprs. Insertion happens **first** в final IIFE? Wait, unshift adds to beginning of exprs. But declarations come before exprs. So final order:

```js
{
  declarations  // var _el$ = createElement, var _el$2 = createElement
  appends       // insertNode(_el$, _el$2)
  exprs         // setProp(_el$, "class", ...)
  dynamics      // (wrapped in effect)
  postExprs
}
```

Actually rethinking: `results.exprs.unshift(...appends)` puts appends **before existing exprs**. So tree-building happens **before** attribute setup. This is fine because attributes are set on elements (not on parent's child relationships).

---

## 28.6. `processSpreads(path, attributes, opts)` (S:308-395)

87 строк. Almost identical to DOM processSpreads (Часть 27). Differences:
- No SVG flag.
- Final call `spread(elem, props, hasChildren)` — no isSVG arg.
- Static defaults `t.booleanLiteral(true)` (no Properties check — universal renderer decides).

---

## 28.7. `nextChild(children, index)` (S:304-306)

Identical to DOM version. Find next sibling with id.

---

## 28.8. `template.js` — `createTemplate` (S:5-35)

```js
export function createTemplate(path, result, wrap) {
  const config = getConfig(path);
  if (result.id) {
    result.decl = t.variableDeclaration("var", result.declarations);
    if (!(result.exprs.length || result.dynamics.length || result.postExprs.length) && result.decl.declarations.length === 1) {
      return result.decl.declarations[0].init;
    } else {
      return t.callExpression(
        t.arrowFunctionExpression([], t.blockStatement([
          result.decl,
          ...result.exprs.concat(wrapDynamics(path, result.dynamics) || [], result.postExprs || []),
          t.returnStatement(result.id)
        ])),
        []
      );
    }
  }
  if (wrap && result.dynamic && config.memoWrapper) {
    return t.callExpression(registerImportMethod(path, config.memoWrapper), [result.exprs[0]]);
  }
  return result.exprs[0];
}
```

**Almost identical to DOM createTemplate** (Часть 25). Differences:
- No `registerTemplate` call (no template hoisting).
- Each `_el$ = createElement(...)` is independent — no shared template variable.

Optimization: single declaration → inline (no IIFE).

---

## 28.9. `wrapDynamics(path, dynamics)` (S:37-107)

Almost identical to DOM wrapDynamics (Часть 25). Differences:
- Always uses `_$p` previous value identifier (no special-case для classList/style/style:).
- `setAttr(path, dynamics[0].elem, dynamics[0].key, dynamics[0].value, { dynamic: true, prevId: prevValue })` — universal setAttr signature.

Multi-dynamics same pattern: single effect, `_p$` accumulator, short property names через `getNumberedId`.

**Notably**: no `class:` boolean coercion. Universal `setProp` decides semantics.

---

## 28.10. Полный пример: `<div>` для Universal target

```tsx
<div class="card" onClick={handleClick}>
  <span>{name()}</span>
  Static text
</div>
```

Compiled (universal target):

```js
import { createElement as _$createElement, insertNode as _$insertNode, setProp as _$setProp, createTextNode as _$createTextNode, insert as _$insert, effect as _$effect } from "rxcore";

(() => {
  var _el$ = _$createElement("div"),
      _el$2 = _$createElement("span"),
      _el$3 = _$createTextNode("Static text");
  
  _$insertNode(_el$, _el$2);
  _$insertNode(_el$, _el$3);
  
  _$setProp(_el$, "class", "card");
  _$setProp(_el$, "onClick", handleClick);
  _$insert(_el$2, () => name());
  
  return _el$;
})();
```

Notice:
- Each element созданы separately через createElement.
- Text node via createTextNode.
- insertNode builds tree.
- setProp для каждого attribute (including onClick — universal renderer handles).
- insert для reactive children.

---

## 28.11. Comparing all three backends

| Aspect | DOM | SSR | Universal |
|---|---|---|---|
| Output style | Template clone + walk | HTML string | createElement calls |
| Template hoisting | да (template()) | да (string templates) | нет |
| Sibling walk | firstChild/nextSibling | string interpolation | explicit insertNode |
| Element creation | template().cloneNode | string | createElement |
| Event handling | delegation + assign | inline strings | setProp (renderer decides) |
| SVG | wrapSVG flag | flag | renderer decides |
| Hydration | через data-hk | server-side rendering | N/A typically |
| Lines of code | ~1370 | ~630 | ~400 |
| Use case | Browser apps | SSR endpoints | Native / Canvas / etc. |

---

## 28.12. Renderer responsibilities (universal contract)

Universal renderer должен provide functions через `getRendererConfig(path, "universal").moduleName`:

```ts
// Example renderer module
export function createElement(tag: string): Element;
export function createTextNode(text: string): TextNode;
export function insertNode(parent: Element, child: Element, anchor?: Element): void;
export function setProp(node: Element, name: string, value: any, prev?: any): any;
export function insert(parent: Element, accessor: () => any, marker?: Element, initial?: any): void;
export function spread(node: Element, props: any, hasChildren?: boolean): void;
export function use(directive: Function, node: Element, accessor?: () => any): any;
export function effect(fn: (prev?: any) => any, initial?: any): void;
export function memo(fn: () => any): () => any;
```

Solid'овский Universal renderer (для Solid Native) живёт в `solid-js/universal`.

---

## 28.13. Universal vs DOM compile cost

For same `<div class="x">hello</div>`:

**DOM**:
```js
var _tmpl$ = template(`<div class="x">hello</div>`);
const result = _tmpl$();
```
**2 ops total** (load template, clone).

**Universal**:
```js
var _el$ = createElement("div"),
    _el$2 = createTextNode("hello");
insertNode(_el$, _el$2);
setProp(_el$, "class", "x");
```
**4 ops total**.

DOM cheaper at runtime. Universal portable.

For 1000 elements:
- DOM: 1000 clones (single template).
- Universal: 1000 createElement + 1000 createTextNode + 1000 insertNode + 1000 setProp = 4000 ops.

**~2-4x slower** universal vs DOM. But works in non-HTML environments.

---

## 28.14. Сравнение с Flint

Flint compiler:
- Single target — нет universal/dom/ssr split.
- DOM-specific output.

**Universal renderer pattern** = useful если будем targeting Solid Native equivalent или Canvas / other non-HTML environments.

**Easy to add**: ~400 LOC universal-target backend + abstract renderer contract. Then можно multi-target out of one compiler.

---

## Что нужно запомнить из Части 28

1. **Universal target = generic backend**. Для не-DOM рендереров (canvas, native, etc.).

2. **No template hoisting** — каждый element created через `createElement(tag)` call.

3. **Element building**: `createElement` + `insertNode(parent, child)`. Explicit tree construction.

4. **`setProp(node, name, value, prev?)`** — single abstract setter. Renderer dispatches internally.

5. **Universal contract**: createElement, createTextNode, insertNode, setProp, insert, spread, use, effect, memo. ~9 functions.

6. **transformElement simplest** — ~38 строк vs DOM's 144. No SVG/CE/void special cases.

7. **transformAttributes simpler** — no event delegation, no inline attribute optimization. Static attrs → setProp. Dynamic → push to dynamics.

8. **No DelegatedEvents handling**. `onClick={fn}` becomes `setProp(_el$, "onClick", fn)`. Renderer decides.

9. **transformChildren — appends batch**. All `insertNode(parent, child)` calls collected, prepended to exprs.

10. **Text consolidation**: adjacent text children merged. Single createTextNode.

11. **Single-child text inline** в insertNode call. Multi-child text → separate declaration.

12. **No comment placeholders** — universal doesn't use them. Just `insert(parent, expr, sibling)`.

13. **wrapDynamics same pattern**: single effect, `_p$` accumulator, short property names. Universal setAttr signature без isSVG/isCE.

14. **createTemplate почти identical** к DOM version. Just no `registerTemplate` (no hoisting).

15. **~2-4x runtime cost** universal vs DOM. Portability trade-off.

16. **Flint gap**: single target, no universal renderer. Easy add (~400 LOC backend) если нужны не-DOM targets.
