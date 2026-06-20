# Часть 27. JSX Compiler: `dom/element.js` Part 2 — `transformChildren`, `processSpreads`, `findLastElement`

Файл: `babel-plugin-jsx-dom-expressions/src/dom/element.js` (1371 строка). Часть 2 covers:
- `findLastElement` (S:1021-1037) — last-element detection для tag closing optimization.
- `transformChildren` (S:1039-1174) — recursive child compilation.
- `createPlaceholder` (S:1176-1204) — comment markers для slots.
- `nextChild`, `detectExpressions` (S:1206-1257) — helpers.
- `contextToCustomElement` (S:1259-1272) — context API bridging.
- `processSpreads` (S:1274-1370) — spread attribute compilation.

---

## 27.1. `findLastElement(children, hydratable)` (S:1021-1037)

```js
function findLastElement(children, hydratable) {
  let lastElement = -1, tagName;
  for (let i = children.length - 1; i >= 0; i--) {
    const node = children[i].node;
    if (
      hydratable ||
      t.isJSXText(node) ||
      getStaticExpression(children[i]) !== false ||
      (t.isJSXElement(node) && (tagName = getTagName(node)) && !isComponent(tagName))
    ) {
      lastElement = i;
      break;
    }
  }
  return lastElement;
}
```

Walks children **в reverse** looking for **last DOM-rendered element**:
- Hydratable mode — any node counts.
- JSXText — counts.
- Static expression — counts.
- Plain JSX element (non-component) — counts.

**Skips**: components (different render path), dynamic expressions.

Result `lastElement` index used by transformChildren:
- For children at this index → set `info.lastElement = true`.
- transformElement uses этот flag to **omit closing tag** if `omitLastClosingTag: true`.

Это micro-optimization для smaller templates.

---

## 27.2. `transformChildren(path, results, config)` (S:1039-1174)

**Самая важная function в Part 2** — recursive children processing. 135 строк.

### Setup (S:1040-1066)

```js
let tempPath = results.id && results.id.name,
  tagName = getTagName(path.node),
  nextPlaceholder,
  childPostExprs = [],
  i = 0;
const filteredChildren = filterChildren(path.get("children")),
  lastElement = findLastElement(filteredChildren, config.hydratable),
  childNodes = filteredChildren.reduce((memo, child, index) => {
    if (child.isJSXFragment()) {
      throw new Error(`Fragments can only be used top level in JSX. Not used under a <${tagName}>.`);
    }
    const transformed = transformNode(child, {
      toBeClosed: results.toBeClosed,
      lastElement: index === lastElement,
      skipId: !results.id || !detectExpressions(filteredChildren, index, config)
    });
    if (!transformed) return memo;
    const i = memo.length;
    if (transformed.text && i && memo[i - 1].text) {
      memo[i - 1].template += transformed.template;
      memo[i - 1].templateWithClosingTags +=
        transformed.templateWithClosingTags || transformed.template;
    } else memo.push(transformed);
    return memo;
  }, []);
```

**`tempPath`** — current "walk pointer". Starts as root element id. Updated as we walk firstChild → nextSibling.

**Reduce phase**:
- For each child: call `transformNode` recursively (back to Часть 23).
- **Fragment check**: nested fragments error (can only top-level).
- **`skipId` optimization**: if no expressions among siblings → don't generate id для этого ребёнка (don't need to reference it). `detectExpressions` (см. ниже) decides.
- **Text consolidation**: adjacent text nodes merged into one. Cleaner template HTML.

After reduce: `childNodes` = array of transformed child results.

### Walk loop (S:1068-1172)

```js
childNodes.forEach((child, index) => {
  if (!child) return;
  if (child.tagName && child.renderer !== "dom") {
    throw new Error(`<${child.tagName}> is not supported in <${tagName}>. ...`);
  }

  results.template += child.template;
  results.templateWithClosingTags += child.templateWithClosingTags || child.template;
  results.isImportNode = results.isImportNode || child.isImportNode;

  if (child.id) {
    // ELEMENT CHILD
  } else if (child.exprs.length) {
    // EXPRESSION CHILD
  } else nextPlaceholder = null;
});
```

For each transformed child:

#### Append template (S:1075-1077)

Child's HTML appended to parent's template. `templateWithClosingTags` separately tracked для validation.

#### Branch 1: Element child (with id) (S:1079-1130)

Child is DOM element (has `_el$X` identifier).

**`head` special case in hydratable mode**:
```js
if (child.tagName === "head") {
  if (config.hydratable) {
    // wrap in NoHydration component
    results.exprs.push(t.expressionStatement(t.callExpression(createComponent, [NoHydration, ...])));
  }
  return;
}
```

Head in hydratable mode — wrap rendering в `<NoHydration>`. Server-rendered head usually static.

**Normal element child**:
```js
const walk = t.memberExpression(
  t.identifier(tempPath),
  t.identifier(i === 0 ? "firstChild" : "nextSibling")
);
results.declarations.push(t.variableDeclarator(
  child.id,
  config.hydratable && tagName === "html"
    ? t.callExpression(getNextMatch, [walk, t.stringLiteral(child.tagName)])
    : walk
));
```

Generate declaration: `var _el$2 = _el$.firstChild` (first) или `var _el$3 = _el$2.nextSibling` (subsequent).

**No querySelector!** — Solid uses **explicit walk** through firstChild/nextSibling chain. Fastest possible DOM access.

For `<html>` parent в hydratable mode — use `getNextMatch` (Часть 18) to handle hydration where DOM may not match exactly.

Then merge child's data into parent:
```js
results.declarations.push(...child.declarations);
results.exprs.push(...child.exprs);
results.dynamics.push(...child.dynamics);
childPostExprs.push(...child.postExprs);
results.hasHydratableEvent ||= child.hasHydratableEvent;
results.hasCustomElement ||= child.hasCustomElement;
results.isImportNode ||= child.isImportNode;
tempPath = child.id.name;  // advance pointer
nextPlaceholder = null;
i++;
```

**`tempPath` advances** to child.id.name. Next iteration uses `_el$2.firstChild` или `_el$2.nextSibling`. Linear walk through children.

#### Branch 2: Expression child (S:1131-1170)

Child is `{expression}` — needs insert().

```js
let insert = registerImportMethod(path, "insert", ...);
const multi = checkLength(filteredChildren),
  markers = config.hydratable && multi;
// boxed by textNodes
if (markers || wrappedByText(childNodes, index)) {
  // CASE A: needs placeholder markers
} else if (multi) {
  // CASE B: multi-child, use sibling as marker
} else {
  // CASE C: single child, simple insert
}
```

**`multi`** — есть multiple children. `markers` — hydratable mode + multi.

**Case A**: needs comment markers (Часть 18).
- **Hydratable multi**: create `<!$>` start marker + `<!/>` end marker. Use getNextMarker (Часть 18) для finding слот.
- **Wrapped by text**: previous sibling is text node — нужен marker to distinguish.

`createPlaceholder` returns `[exprId, contentId?]` — placeholder element id + optional content array id (for hydratable).

```js
results.exprs.push(t.expressionStatement(t.callExpression(insert,
  contentId ? [results.id, child.exprs[0], exprId, contentId] : [results.id, child.exprs[0], exprId]
)));
```

`insert(parent, expression, marker, initial)`.

**Case B: multi-child, no boxing**
```js
results.exprs.push(t.expressionStatement(t.callExpression(insert, [
  results.id,
  child.exprs[0],
  nextChild(childNodes, index) || t.nullLiteral()
])));
```

Use **next sibling's id** as marker. If no next sibling → null marker (append).

**Case C: single child** — simplest:
```js
results.exprs.push(t.expressionStatement(t.callExpression(insert, [results.id, child.exprs[0]])));
```

`insert(parent, expression)` — no marker needed (we're the only child).

#### Branch 3: empty child (S:1171)

```js
} else nextPlaceholder = null;
```

Reset placeholder cache. Adjacent placeholders may merge (optimization in Case A).

### Final (S:1173)

```js
results.postExprs.unshift(...childPostExprs);
```

Add collected childPostExprs to front of parent's postExprs (preserves order).

---

## 27.3. `createPlaceholder(path, results, tempPath, i, char)` (S:1176-1204)

```js
function createPlaceholder(path, results, tempPath, i, char) {
  const exprId = path.scope.generateUidIdentifier("el$"),
    config = getConfig(path);
  let contentId;
  results.template += `<!${char}>`;
  results.templateWithClosingTags += `<!${char}>`;
  if (config.hydratable && char === "/") {
    contentId = path.scope.generateUidIdentifier("co$");
    results.declarations.push(t.variableDeclarator(
      t.arrayPattern([exprId, contentId]),
      t.callExpression(registerImportMethod(path, "getNextMarker", ...),
        [t.memberExpression(t.identifier(tempPath), t.identifier("nextSibling"))])
    ));
  } else
    results.declarations.push(t.variableDeclarator(
      exprId,
      t.memberExpression(t.identifier(tempPath), t.identifier(i === 0 ? "firstChild" : "nextSibling"))
    ));
  return [exprId, contentId];
}
```

Adds comment placeholder `<!char>` to template HTML, generates id for runtime reference.

**Hydratable + closing marker** (`char === "/"`):
- Use `getNextMarker` (Часть 18) — returns `[endNode, contentArray]` for range bracketed by start/end markers.
- Array destructuring: `var [_el$, _co$] = getNextMarker(_el$.nextSibling);`.

**Non-hydratable** OR opening marker:
- Simple firstChild/nextSibling walk.

Comment markers used as **insertion points** — `insert()` (Часть 18) puts content before marker.

---

## 27.4. `nextChild(children, index)` (S:1206-1208)

```js
function nextChild(children, index) {
  return children[index + 1] && (children[index + 1].id || nextChild(children, index + 1));
}
```

Returns id of next child after `index` that has id (i.e., DOM element). Recurses through children without id.

Used as **end marker** для insert call:
- `insert(parent, expr, nextChildId)` → inserts before that sibling.
- Если no next с id → null → append at end.

---

## 27.5. `detectExpressions(children, index, config)` (S:1211-1257)

**Optimization helper**. Determines if **any** of siblings (including before и after index) has expression/dynamic.

If **none** has expressions → don't need ids для plain children (skipId optimization in transformChildren).

Detects:
- Previous sibling is `{expr}` with non-static value.
- Previous sibling is component.
- **Any subsequent sibling** is:
  - `{expr}` non-static.
  - Component.
  - Element with `slot` / Custom Element / `is` attribute (if contextToCustomElements).
  - Element с spread, textContent/innerHTML, use:, prop: attributes.
  - Element с dynamic attribute.
  - Element с descendant with expressions (recursive call).

If yes → all siblings need ids (for sibling traversal).

**Why optimization matters**: each id costs `var _el$X = ...;` declaration + memory reference. На large static-only trees — significant savings.

---

## 27.6. `contextToCustomElement(path, results)` (S:1259-1272)

```js
function contextToCustomElement(path, results) {
  results.exprs.push(t.expressionStatement(t.assignmentExpression(
    "=",
    t.memberExpression(results.id, t.identifier("_$owner")),
    t.callExpression(registerImportMethod(path, "getOwner", ...), [])
  )));
}
```

3 lines. For slots and custom elements (if config enabled):

```js
_el$._$owner = getOwner();
```

Custom element receives reference to Solid Owner — can use внутри для inject context API.

Bridges Solid'овский reactive context to non-Solid Custom Elements (rare advanced use case).

---

## 27.7. `processSpreads(path, attributes, opts)` (S:1274-1370)

97 строк. Handles `{...spreadObj}` attributes.

### Setup (S:1276-1281)

```js
const filteredAttributes = [];
const spreadArgs = [];
let runningObject = [];
let dynamicSpread = false;
let firstSpread = false;
```

- **`filteredAttributes`** — attributes that **stay** in original form (after spread, will be handled by main loop).
- **`spreadArgs`** — combined props passed to mergeProps.
- **`runningObject`** — accumulating regular attrs as object properties.
- **`firstSpread`** — flag: once spread encountered, subsequent dynamic attrs also go through spread (avoid race).
- **`dynamicSpread`** — flag for dynamic spread (needs mergeProps).

### Walk attributes (S:1282-1351)

```js
attributes.forEach(attribute => {
  const node = attribute.node;
  const key = !t.isJSXSpreadAttribute(node) && (... extract key string);
  
  if (t.isJSXSpreadAttribute(node)) {
    // SPREAD HANDLING
  } else if (
    (firstSpread || (isExpression && isDynamic(...)) ) &&
    canNativeSpread(key, { checkNameSpaces: true })
  ) {
    // PUSH TO runningObject (becomes spread arg)
  } else {
    // KEEP in filteredAttributes
  }
});
```

#### Spread attribute (S:1289-1313)

```js
if (t.isJSXSpreadAttribute(node)) {
  const isStatic = node.innerComments && node.innerComments[0] && 
    node.innerComments[0].value.trim() === config.staticMarker;
  firstSpread = true;
  if (runningObject.length) {
    spreadArgs.push(t.objectExpression(runningObject));
    runningObject = [];
  }
  const s = isDynamic(attribute.get("argument"), { checkMember: true }) && (dynamicSpread = true)
    ? t.isCallExpression(node.argument) && !node.argument.arguments.length && ...
      ? node.argument.callee
      : t.arrowFunctionExpression([], node.argument)
    : node.argument;
  spreadArgs.push(isStatic ? t.objectExpression([t.spreadElement(s)]) : s);
}
```

**Flush runningObject**: push as objectExpression, reset.

**Wrap in arrow** if dynamic — accessor для mergeProps reactive behavior. Unless `@once` marker — then wrap в `{ ...staticValue }` (preserves identity).

#### Regular attribute (after spread OR dynamic) (S:1314-1349)

If we're past a spread OR this attribute is dynamic, AND can be spread natively:

**Dynamic value** — push as **getter** в runningObject:
```js
runningObject.push(t.objectMethod("get", id, [], 
  t.blockStatement([t.returnStatement(expr.body)]),
  !t.isValidIdentifier(key)
));
```

Каждое чтение этой prop'ы → call function → reactive subscribe.

`!t.isValidIdentifier(key)` — computed key (for kebab-case names).

`wrapConditionals + logical/conditional` — wrap via transformCondition.

**Static value** — regular property:
```js
runningObject.push(t.objectProperty(t.stringLiteral(key),
  isContainer ? node.value.expression : node.value || (Properties.has(key) ? t.booleanLiteral(true) : t.stringLiteral(""))
));
```

Empty value → `true` if Properties (like `disabled`), else `""`.

#### Regular attribute (no spread context, static)

Else (regular attr, no spread before) → push to filteredAttributes — main attribute walk processes them.

### Final assembly (S:1353-1370)

```js
if (runningObject.length) {
  spreadArgs.push(t.objectExpression(runningObject));
}

const props = spreadArgs.length === 1 && !dynamicSpread
  ? spreadArgs[0]
  : t.callExpression(registerImportMethod(path, "mergeProps"), spreadArgs);

return [
  filteredAttributes,
  t.expressionStatement(t.callExpression(
    registerImportMethod(path, "spread", ...),
    [elem, props, t.booleanLiteral(isSVG), t.booleanLiteral(hasChildren)]
  ))
];
```

- Flush remaining runningObject.
- **Single static spread** → use directly. **Multiple or dynamic** → mergeProps.
- Build final: `spread(_el$, props, isSVG, hasChildren)`.

Return `[filteredAttributes, spreadExpr]` to caller (transformAttributes).

**Behavior**:
- Attributes **before** first spread — left alone (processed normally).
- Attributes **after** first spread — folded into spread (so spread doesn't overwrite them).

This handles ordering correctly: `<div class="a" {...spread} id="b" />`:
- `class` set first (via template).
- spread merged (may include class).
- `id` then explicitly applied (overrides spread's id if any).

---

## 27.8. Полный пример: complex JSX

```tsx
<ul class="list">
  <li>Header</li>
  {items().map(item => <li key={item.id}>{item.name}</li>)}
  <li>Footer</li>
</ul>
```

Compiled:

```js
var _tmpl$ = _$template(`<ul class="list"><li>Header</li><li>Footer</li></ul>`);

(() => {
  var _el$ = _tmpl$(),
      _el$2 = _el$.firstChild,    // <li>Header</li>
      _el$3 = _el$2.nextSibling;  // <li>Footer</li>
  
  // expression child between Header and Footer
  _$insert(_el$, () => items().map(item => /* ... */), _el$3);
  
  return _el$;
})();
```

Notice:
- Static `<li>Header</li>` and `<li>Footer</li>` inlined в template.
- Expression child gets `insert(parent, expr, _el$3)` — `_el$3` used as marker.
- No comment placeholder needed — siblings act as anchors.

---

## 27.9. Сравнение с Flint

Flint compiler:
- Similar firstChild/nextSibling walk pattern.
- `detectExpressions`-like skipId optimization — partial.
- `findLastElement` для tag closing — нет (always emit closing).
- `processSpreads` — да (similar split logic).
- Sibling-as-marker для inserts — да.
- Comment markers — да в hydratable mode.

**Wins для Flint**:
- `findLastElement` + omit last closing tag — measurable bundle size reduction.
- `detectExpressions` skipId optimization — fewer var declarations.
- Adjacent text consolidation — smaller templates.

---

## 27.10. Полная картина: JSX compiler pipeline overview

После 6 частей (22-27) можем суммировать full pipeline:

```
1. preprocess (Часть 22): merge config + check requireImportSource.

2. Babel walks JSX:
   - transformJSX (Часть 23) для каждого top-level JSX node.

3. transformJSX:
   - transformThis (collect this refs).
   - transformNode dispatches:
     - JSXElement → transformElement (Часть 23) → DOM/SSR/Universal.
     - JSXFragment → transformFragmentChildren.
     - JSXText → text result.
     - JSXExpressionContainer → conditional/dynamic wrap.
   - getCreateTemplate picks backend.
   - Build final expression.

4. For DOM target (Часть 26+27):
   - transformElement: setup results + transformAttributes + transformChildren.
   - transformAttributes: dispatch each attr (event/dynamic/static/spread).
   - transformChildren: recursive transformNode, build sibling chain.

5. createTemplate (Часть 25): wrap into IIFE с declarations + exprs + dynamics + postExprs.

6. postprocess (Часть 22): append delegateEvents + template hoists.
```

**Output для simple `<div>{x()}</div>`**:
```js
import { template, insert, delegateEvents } from "solid-js/web";

var _tmpl$ = template(`<div></div>`);

const result = (() => {
  var _el$ = _tmpl$();
  insert(_el$, () => x());
  return _el$;
})();
```

---

## Что нужно запомнить из Части 27 (Part 2)

1. **`transformChildren` builds sibling chain** через firstChild/nextSibling. No querySelector — fastest possible.

2. **`tempPath`** advances через children. Each new id refs from previous's nextSibling.

3. **`skipId` optimization**: don't generate id для plain children if no siblings have expressions. `detectExpressions` decides.

4. **Adjacent text consolidation**: text children merged into one template chunk.

5. **`findLastElement`** — last DOM-rendered child. Used для `omitLastClosingTag` optimization.

6. **Three insert cases**:
   - **Case A: markers** — comment placeholders `<!$>` + `<!/>` для hydration или text-bracketed slots.
   - **Case B: multi-child** — use next sibling id as marker.
   - **Case C: single child** — no marker, just insert.

7. **`createPlaceholder`** adds `<!char>` to template, generates id. Hydratable + closing → getNextMarker для range.

8. **`nextChild` recursive** — finds next sibling with id (skips text/dynamic without id).

9. **`detectExpressions` recursive** — walks siblings + descendants, detects any expression/component/dynamic. Determines need для ids.

10. **`processSpreads` rewrite phase**:
    - Pre-spread attrs → stay in filteredAttributes (processed normally).
    - Post-spread or dynamic attrs → folded into mergeProps args.
    - **Order preserved**: late sources win in merge.

11. **`spread(elem, props, isSVG, hasChildren)`** call generated. Wraps entire prop handling.

12. **Dynamic props в spread → getters**. Same pattern as components (Часть 24). Fine-grained reactivity.

13. **`@once` static marker for spreads** — uses `{ ...staticValue }` instead of arrow (no wrap).

14. **`contextToCustomElement`** — assigns `_el$._$owner = getOwner()`. Bridges Solid context to CE.

15. **Components inside elements throw** — `<Comp>` must be top-level or inside another component, not inside JSX element.
