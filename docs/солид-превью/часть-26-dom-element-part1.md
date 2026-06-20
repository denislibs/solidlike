# Часть 26. JSX Compiler: `dom/element.js` Part 1 — `transformElement` + `setAttr` + `transformAttributes`

Файл: `babel-plugin-jsx-dom-expressions/src/dom/element.js` (1371 строка).

**Самый большой файл компилятора**. Splits на 2 части. Часть 1 covers:
- `transformElement` (S:62-205) — main DOM element transformer.
- `setAttr` (S:207-316) — attribute assignment dispatch.
- `transformAttributes` (S:332-1019) — main attribute walking (688 строк).
- `detectResolvableEventHandler` (S:318-330) — event handler analysis.

Часть 2 (следующая) — `transformChildren`, `processSpreads`, `findLastElement`, `createPlaceholder`, `detectExpressions`, `contextToCustomElement`.

---

## 26.1. Imports + `alwaysClose` list (S:1-60)

```js
const alwaysClose = [
  "title", "style", "a", "strong", "small", "b", "u", "i", "em", "s",
  "code", "object", "table", "button", "textarea", "select", "iframe",
  "script", "noscript", "template", "fieldset"
];
```

20 элементов которые **должны иметь explicit closing tag** (even when `omitNestedClosingTags` enabled). Most of these — inline elements where omitting closing tag can confuse browser parser в edge cases.

---

## 26.2. `transformElement(path, info)` — main DOM transformer (S:62-205)

```js
export function transformElement(path, info) {
  path.get("openingElement").get("attributes").forEach(attr => {
    evaluateAndInline(attr.node.value, attr.get("value"));
  });

  let tagName = getTagName(path.node),
    config = getConfig(path),
    wrapSVG = info.topLevel && tagName != "svg" && SVGElements.has(tagName),
    voidTag = VoidElements.indexOf(tagName) > -1,
    isCustomElement = tagName.indexOf("-") > -1 ||
      path.get("openingElement").get("attributes")
        .some(a => a.node?.name?.name === "is" || a.name?.name === "is"),
    isImportNode = (tagName === "img" || tagName === "iframe") &&
      path.get("openingElement").get("attributes")
        .some(a => a.node.name?.name === "loading"),
    results = {
      template: `<${tagName}`,
      templateWithClosingTags: `<${tagName}`,
      declarations: [],
      exprs: [],
      dynamics: [],
      postExprs: [],
      isSVG: wrapSVG,
      hasCustomElement: isCustomElement,
      isImportNode,
      tagName,
      renderer: "dom",
      skipTemplate: false
    };
  // ... main logic ...
}
```

### Setup (S:62-99)

**Pre-evaluate** all attribute values: try to inline static computations (`{1+2}` → `{3}`). Reduces runtime.

**Flags**:
- **`wrapSVG`**: top-level SVG element (e.g., direct `<circle>` без `<svg>` wrapper) — нужно обернуть в `<svg>` для proper parsing.
- **`voidTag`**: self-closing tag (br, img, etc., см. Часть 22).
- **`isCustomElement`**: tag includes `-` OR has `is` attribute.
- **`isImportNode`**: img/iframe with `loading` attribute (lazy loading) — needs importNode mode для proper hydration.

**`results` object** — central accumulator. Returned to caller, eventually consumed by createTemplate (Часть 25).
- `template` — HTML string being built (`<div`).
- `templateWithClosingTags` — for validation (always with closing tags).
- `declarations` — `var ...` declarators.
- `exprs` — expressions to evaluate.
- `dynamics` — reactive attribute updates.
- `postExprs` — final expressions (e.g., runHydrationEvents).

### Inline styles handling (S:101-120)

```js
if (!config.inlineStyles) {
  path.get("openingElement").get("attributes").forEach(a => {
    if (a.node.name?.name === "style") {
      let value = a.node.value.expression ? a.node.value.expression : a.node.value;
      if (t.isStringLiteral(value)) {
        value = t.templateLiteral([t.templateElement({ raw: value.value, cooked: value.value })], []);
      }
      a.get("value").replaceWith(t.jSXExpressionContainer(t.callExpression(t.arrowFunctionExpression([], value), [])));
    }
  });
}
```

If `inlineStyles: false` (rare opt-out): convert string styles to template literal wrapped в IIFE. Forces runtime evaluation.

Used когда CSS-in-JS framework wants dynamic style без compile-time evaluation.

### `data-hk` warning (S:122-142)

Detects accidental `data-hk` attribute (Solid'овский hydration key) в user templates. Warns + removes. Catches "copy-pasted SSR output" anti-pattern.

### HTML/HEAD/BODY hydratable special case (S:143-163)

```js
if (config.hydratable && (tagName === "html" || tagName === "head" || tagName === "body")) {
  results.skipTemplate = true;
  if (tagName === "head" && info.topLevel) {
    // wrap head in NoHydration
    results.exprs.push(...);
    return results;
  }
}
```

Top-level html/head/body — can't be cloned (singleton in document). `skipTemplate = true`.

`<head>` specifically wrapped в `<NoHydration>` (Часть 18) — head content typically doesn't need hydration, just static.

### SVG wrap (S:164-167)

```js
if (wrapSVG) {
  results.template = "<svg>" + results.template;
  results.templateWithClosingTags = "<svg>" + results.templateWithClosingTags;
}
```

Wrap with `<svg>` для correct HTML parsing. Removed in template() runtime (Часть 18: `t.content.firstChild.firstChild`).

### Id + transformAttributes (S:168-171)

```js
if (!info.skipId) {
  results.id = path.scope.generateUidIdentifier("el$");
}
transformAttributes(path, results);
```

Generate `_el$X` identifier для root element. `transformAttributes` walks attributes, fills results.

### Context-to-custom-elements (S:172-174)

```js
if (config.contextToCustomElements && (tagName === "slot" || isCustomElement)) {
  contextToCustomElement(path, results);
}
```

Optional feature: bridge Solid context API to Custom Elements properties (advanced use).

### Close tag + children (S:175-191)

```js
results.template += ">";
results.templateWithClosingTags += ">";
if (!voidTag) {
  const toBeClosed =
    !info.lastElement ||
    !config.omitLastClosingTag ||
    (info.toBeClosed && (!config.omitNestedClosingTags || info.toBeClosed.has(tagName)));
  if (toBeClosed) {
    results.toBeClosed = new Set(info.toBeClosed || alwaysClose);
    results.toBeClosed.add(tagName);
    if (InlineElements.includes(tagName)) BlockElements.forEach(i => results.toBeClosed.add(i));
  } else results.toBeClosed = info.toBeClosed;
  if (tagName !== "noscript") transformChildren(path, results, config);
  if (toBeClosed) results.template += `</${tagName}>`;
  results.templateWithClosingTags += `</${tagName}>`;
}
```

**Close opening tag** (`>`). For non-void tags:

**`toBeClosed` decision** — should we emit closing tag in template?
- Если **not last element** → yes (need explicit close).
- Если `omitLastClosingTag: false` → yes.
- Если parent tag is "always close" (one of `alwaysClose` list или within nesting) → yes.

**`InlineElements` → all `BlockElements`**: если current tag is inline, block elements внутри must be explicitly closed (HTML parsing edge case where inline can't contain blocks).

**transformChildren** — recursive call для children.

**`noscript` skip**: `<noscript>` contents not transformed (escaped HTML).

### Hydration events postExpr (S:192-199)

```js
if (info.topLevel && config.hydratable && results.hasHydratableEvent) {
  let runHydrationEvents = registerImportMethod(...);
  results.postExprs.push(t.expressionStatement(t.callExpression(runHydrationEvents, [])));
}
```

Если top-level + hydratable + has events → append `runHydrationEvents()` call (Часть 19) — replays events fired during hydration.

### SVG close (S:200-203)

```js
if (wrapSVG) {
  results.template += "</svg>";
  results.templateWithClosingTags += "</svg>";
}
```

Mirror SVG wrap open.

---

## 26.3. `setAttr(path, elem, name, value, opts)` — attribute assignment dispatch (S:207-316)

**Returns expression** (not statement) that sets attribute. Caller wraps в expressionStatement или uses inside effect.

### Namespace extraction (S:209-214)

```js
let parts, namespace;
if ((parts = name.split(":")) && parts[1] && reservedNameSpaces.has(parts[0])) {
  name = parts[1];
  namespace = parts[0];
}
```

`style:foo` → `name = "foo"`, `namespace = "style"`.

### Dispatch cascade

Cascade на основе namespace + name + flags:

#### `style:property` (S:216-228)

```js
if (namespace === "style") {
  return t.callExpression(setStyleProperty, [elem, t.stringLiteral(name), value]);
}
```

`<div style:color={x}>` → `setStyleProperty(_el$, "color", x)`.

#### `class:foo` (S:230-241)

```js
if (namespace === "class") {
  return t.callExpression(
    t.memberExpression(t.memberExpression(elem, t.identifier("classList")), t.identifier("toggle")),
    [t.stringLiteral(name), dynamic ? value : t.unaryExpression("!", t.unaryExpression("!", value))]
  );
}
```

`<div class:active={x}>` → `_el$.classList.toggle("active", !!x)`.

Boolean coerce только если non-dynamic (для dynamics — handled в wrapDynamics).

#### `style={...}` (S:243-248)

```js
if (name === "style") {
  return t.callExpression(registerImportMethod(path, "style"),
    prevId ? [elem, value, prevId] : [elem, value]);
}
```

Whole-style assignment. `prevId` for diff state в effects.

#### `class={...}` non-SVG (S:250-255)

```js
if (!isSVG && name === "class") {
  return t.callExpression(registerImportMethod(path, "className"), [elem, value]);
}
```

Use `className()` runtime function. SVG `class` uses different path (attribute).

#### `classList={...}` (S:257-262)

```js
if (name === "classList") {
  return t.callExpression(registerImportMethod(path, "classList"),
    prevId ? [elem, value, prevId] : [elem, value]);
}
```

Use `classList()` runtime function. `prevId` для diff.

#### Dynamic `textContent` (S:264-273)

```js
if (dynamic && name === "textContent") {
  if (config.hydratable) {
    return t.callExpression(registerImportMethod(path, "setProperty"), [elem, t.stringLiteral("data"), value]);
  }
  return t.assignmentExpression("=", t.memberExpression(elem, t.identifier("data")), value);
}
```

**`_el$.data = value`** — direct assignment to text node `.data` property. Faster than `.textContent = value`.

Hydratable: through `setProperty` (runtime hydration guard).

#### `bool:foo` (S:275-280)

```js
if (namespace === "bool") {
  return t.callExpression(registerImportMethod(path, "setBoolAttribute"),
    [elem, t.stringLiteral(name), value]);
}
```

Force boolean attribute (Часть 19).

#### Property vs Attribute (S:282-299)

```js
const isChildProp = ChildProperties.has(name);
const isProp = Properties.has(name);
const alias = getPropAlias(name, tagName.toUpperCase());
if (namespace !== "attr" && (isChildProp || (!isSVG && isProp) || isCE || namespace === "prop")) {
  if (isCE && !isChildProp && !isProp && namespace !== "prop") name = toPropertyName(name);
  if (config.hydratable && namespace !== "prop") {
    return t.callExpression(registerImportMethod(path, "setProperty"), [elem, t.stringLiteral(alias || name), value]);
  }
  return t.assignmentExpression("=", t.memberExpression(elem, t.identifier(alias || name)), value);
}
```

**Decision tree** for property-vs-attribute:
- **`namespace !== "attr"`** — not forced to attribute.
- AND one of:
  - **`ChildProperties.has(name)`** — innerHTML, textContent.
  - **`!isSVG && Properties.has(name)`** — `value`, `checked`, className, etc.
  - **`isCE`** — custom element (unknown props treated as properties).
  - **`namespace === "prop"`** — forced property.

If yes → **property assignment**:
- Custom element kebab-case → camelCase via toPropertyName.
- Hydratable → through setProperty.
- Else → direct `_el$.prop = value`.

Use `alias || name` — PropAliases (Часть 21) may give camelCase name.

#### Attribute fallback (S:301-315)

```js
let isNameSpaced = name.indexOf(":") > -1;
name = Aliases[name] || name;
!isSVG && (name = name.toLowerCase());
const ns = isNameSpaced && SVGNamespace[name.split(":")[0]];
if (ns) {
  return t.callExpression(registerImportMethod(path, "setAttributeNS"),
    [elem, t.stringLiteral(ns), t.stringLiteral(name), value]);
} else {
  return t.callExpression(registerImportMethod(path, "setAttribute"),
    [elem, t.stringLiteral(name), value]);
}
```

Final fallback:
- Apply Aliases (className → class).
- Lowercase для HTML (preserves case для SVG).
- Namespaced → setAttributeNS.
- Else → setAttribute.

---

## 26.4. `transformAttributes(path, results)` — the giant (S:332-1019)

**688 строк**. Самая большая function. Walks all attributes, decides what to do с каждой.

### Setup (S:333-342)

```js
let elem = results.id,
  hasHydratableEvent = false,
  children,
  spreadExpr,
  attributes = path.get("openingElement").get("attributes");
const tagName = getTagName(path.node),
  isSVG = SVGElements.has(tagName),
  isCE = tagName.includes("-") || attributes.some(a => a.node.name?.name === "is"),
  hasChildren = path.node.children.length > 0,
  config = getConfig(path);
```

### Spread preprocessing (S:344-358)

```js
if (attributes.some(attribute => t.isJSXSpreadAttribute(attribute.node))) {
  [attributes, spreadExpr] = processSpreads(path, attributes, {
    elem, isSVG, hasChildren, wrapConditionals: config.wrapConditionals
  });
  // ... rewrite attributes
  hasHydratableEvent = true;  // ← assume spread may add events
}
```

If `{...spread}` present → delegate к `processSpreads` (Часть 27). Returns rewritten attributes + spread expression.

### Inline styles preprocessing (S:360-441)

Сложная logic для inlining static style values into template HTML.

Example transformation:
```tsx
// Input
<div style={{ color: "red", background: x() }} />

// After preprocess:
<div style="color:red" style:background={x()} />
```

For each style attribute:
- **String** → append to inlinedStyle string. Remove attribute.
- **Object expression**:
  - Walk properties.
  - **Static string/number value** → append `key:value;`. Remove from object.
  - **`undefined`/`null` value** → remove from object.
  - **Statically evaluatable** (через `propertiesNode[i].get("value").evaluate()`) → inline.
  - **Computed key with static value** → try evaluate, inline if confident.
- **If object becomes empty** → remove attribute.
- **Final inlinedStyle** → push as new `style="..."` attribute.

This is **big optimization**. Static `{ color: "red" }` becomes part of template HTML, no runtime work.

### Style object → `style:` attrs (S:443-479)

```js
const styleAttribute = ... // find {style: {...}}
if (styleAttribute) {
  // For each property in object, splice in jsxAttribute style:key={value}
  styleAttribute.node.value.expression.properties.slice().forEach((p, index) => {
    if (!p.computed) {
      path.get("openingElement").node.attributes.splice(
        styleAttribute.key + ++i,
        0,
        t.jsxAttribute(
          t.jsxNamespacedName(t.jsxIdentifier("style"), t.jsxIdentifier(...)),
          t.jsxExpressionContainer(p.value)
        )
      );
      styleAttribute.node.value.expression.properties.splice(index - i - 1, 1);
    }
  });
}
```

Remaining `style={{...}}` object properties → split into individual `style:key={value}` attrs. Better fine-grained reactivity.

### `classList` object → `class:` attrs (S:481-534)

Similar для `classList`. Static values → `class="name"`. Reactive → `class:name={value}`. Empty object → remove.

### Combine multiple `class` attributes (S:536-563)

Если `<div class="a" class={b()} class="c">` (rare случай, e.g., через library wrapping):
- Combine все в один using template literal:
  ```
  class={`a ${b() || ""} c`}
  ```

### Main attribute walk (S:626-1012)

**400+ строк**. For each attribute, dispatch на основе name/type.

#### Pre-evaluate dynamic to static (S:637-647)

If `{expr}` evaluates statically → replace с stringLiteral/numericLiteral. Allows inline в template.

#### Reserved namespace wrap (S:649-655)

`<div style:color="red">` (without `{}`) → normalize to JSXExpressionContainer.

#### Dynamic attribute branches

**Главные cases** (S:656-994):

**1. `ref={expr}` (S:661-721)** — 4 sub-cases, similar to component ref (Часть 24): direct identifier, optional member, const/function, call expression. Wraps в `use()` or assignment.

**2. `use:directive={value}` (S:722-741)** — custom directive. Compiles to:
```js
use(directive, _el$, () => value)
```

`use` runtime function (Часть 19, S:215) calls directive(element, accessor).

**3. `children={...}`** (S:742-743) — sets `children` variable (used после loop).

**4. `onClick={fn}` event handlers (S:744-872)** — complex! 4 cases:

**4a. `on:click={fn}`** — non-delegated:
```js
addEventListener(_el$, "click", fn)
```

**4b. `oncapture:click={fn}`** — capture phase:
```js
_el$.addEventListener("click", fn, true)
```

**4c. `onClick={fn}` + delegated event** (in DelegatedEvents set OR config.delegatedEvents):
- Mark `hasHydratableEvent = true`.
- Add to `attribute.scope.getProgramParent().data.events` Set — collected for `delegateEvents([...])` postprocess call (Часть 22).
- **Array handler `[fn, data]`**:
  ```js
  _el$.$$clickData = data;
  _el$.$$click = fn;
  ```
- **Function handler**:
  ```js
  _el$.$$click = fn;
  ```
- **Non-resolvable expression** (might be variable):
  ```js
  addEventListener(_el$, "click", handler, true)
  ```
  (runtime decides delegation).

**4d. `onUnknown={fn}` (not in DelegatedEvents)**:
- Function → `_el$.addEventListener("event", fn)`.
- Array → wrap, addEventListener.
- Else → runtime addEventListener.

`detectResolvableEventHandler` (S:318-330) — walks identifier bindings to determine if handler is statically known to be function. Allows direct property assignment vs runtime addEventListener call.

**5. Dynamic non-event attribute (S:873-928)** — needs effect wrap:
```js
results.dynamics.push({ elem, key, value, isSVG, isCE, tagName });
```

Push to dynamics array. `wrapDynamics` (Часть 25) wraps all dynamics в single effect later.

**Special case `value`/`checked`** — push to **postExprs** instead of dynamics. They need to be set AFTER all other DOM state (because form value depends on options/etc.).

**`textContent` dynamic** — create explicit text node child, push dynamic that updates it.

**6. `attr:foo={value}` (S:929-940)** — force attribute. If static literal → inline в template. If dynamic → push exprs.

**7. `bool:foo={value}` (S:941-987)** — boolean attribute. Try to inline в template if statically known. Else push to exprs.

**8. Default dynamic case (S:988-994)** — push expression:
```js
results.exprs.push(t.expressionStatement(setAttr(...)));
```

### Static attribute branch (S:995-1011)

```js
if (config.hydratable && key === "$ServerOnly") {
  results.skipTemplate = true;
  return;
}
if (t.isJSXExpressionContainer(value)) value = value.expression;

key = Aliases[key] || key;
if (value && ChildProperties.has(key)) {
  results.exprs.push(t.expressionStatement(setAttr(...)));
} else {
  inlineAttributeOnTemplate(isSVG, key, results, value);
}
```

- **`$ServerOnly`** marker → skip template (server-only attribute).
- **ChildProperties** (innerHTML, textContent) — even static needs to go through setAttr (special handling).
- **Else** → **`inlineAttributeOnTemplate`** — embed directly в template HTML string.

### `inlineAttributeOnTemplate` (S:572-624)

Build `key="value"` strings, append to template. Handle:
- **Quoting**: skip quotes if value has no special chars (`omitQuotes: true`).
- **Attribute spacing**: `omitAttributeSpacing` — no space между attrs.
- **escape HTML** entities (`&` → `&amp;`).

Output examples:
- `class="card"` (quoted).
- `class=card` (omitQuotes, no special chars).
- `class=cardname=value` (omitAttributeSpacing, no space).

### Post-walk (S:1013-1018)

```js
if (!hasChildren && children) {
  path.node.children.push(children);
}
if (spreadExpr) results.exprs.push(spreadExpr);
results.hasHydratableEvent = results.hasHydratableEvent || hasHydratableEvent;
```

- **Push artificial children** (from textContent dynamic) если no children было.
- **Append spread expression** (from processSpreads).
- **Mark hasHydratableEvent**.

---

## 26.5. `detectResolvableEventHandler(attribute, handler)` (S:318-330)

```js
function detectResolvableEventHandler(attribute, handler) {
  while (t.isIdentifier(handler)) {
    const lookup = attribute.scope.getBinding(handler.name);
    if (lookup) {
      if (t.isVariableDeclarator(lookup.path.node)) {
        handler = lookup.path.node.init;
      } else if (t.isFunctionDeclaration(lookup.path.node)) {
        return true;
      } else return false;
    } else return false;
  }
  return t.isFunction(handler);
}
```

**Tracks identifier bindings** to determine if handler is statically resolvable to a function.

Examples:
- `onClick={() => x}` → directly function → true.
- `onClick={handler}` where `function handler() {}` → resolvable → true.
- `onClick={handler}` where `const handler = () => x` → resolvable through var declarator → true.
- `onClick={obj.method}` → identifier becomes member → false.
- `onClick={dynamicHandler}` where dynamicHandler imported → unresolvable → false.

Used for delegation decision: if resolvable, assign as property directly. If not, use addEventListener (runtime determines).

---

## 26.6. Полный пример с attributes

```tsx
<input 
  type="text"
  value={text()}
  class="input"
  classList={{ error: hasError() }}
  style={{ width: "100%", color: textColor() }}
  onClick={handleClick}
  data-id={id}
  ref={inputRef}
/>
```

После preprocess (style/classList split):
```tsx
<input
  type="text"
  value={text()}
  class="input"
  class:error={hasError()}
  style="width:100%"
  style:color={textColor()}
  onClick={handleClick}
  data-id={id}
  ref={inputRef}
/>
```

Template HTML: `<input type=text class=input style="width:100%">`.

Compiled JS:
```js
var _el$ = _tmpl$();
inputRef(_el$);  // ref call
_el$.$$click = handleClick;  // delegated event
_$effect(_p$ => {
  var _v$ = text(), _v$2 = hasError(), _v$3 = textColor(), _v$4 = id;
  _v$ !== _p$.e && (_el$.value = _p$.e = _v$);
  _v$2 !== _p$.t && (_el$.classList.toggle("error", _p$.t = !!_v$2));
  _v$3 !== _p$.a && _$setStyleProperty(_el$, "color", _p$.a = _v$3);
  _v$4 !== _p$.o && _$setAttribute(_el$, "data-id", _p$.o = _v$4);
  return _p$;
}, { e: undefined, t: undefined, a: undefined, o: undefined });
return _el$;
```

Notice:
- Static type, class, width inlined в template.
- Dynamic value, classList, style:color, data-id batched в single effect.
- Ref called directly (sync).
- onClick assigned as `$$click` property (delegated).

---

## 26.7. Сравнение с Flint

Flint compiler:
- Has similar setAttr dispatch.
- Inline styles optimization — partial.
- classList object → class:foo split — not sure (less optimized).
- Style object → style:foo split — да.
- Multiple class merge — нет (less common).
- detectResolvableEventHandler analog — нет (assume runtime).
- attr:/bool:/prop: prefixes — да.

**Wins для Flint**:
- Inline styles optimization — measurable bundle reduction.
- Style/classList split into namespaced attrs — better fine-grained reactivity.
- detectResolvableEventHandler — direct property assignment когда possible (avoids runtime check).

---

## Что нужно запомнить из Части 26 (Part 1)

1. **`transformElement`** — main DOM transformer. Returns `results` accumulator.

2. **`results` object**: template, declarations, exprs, dynamics, postExprs. Built up через transformAttributes + transformChildren.

3. **SVG top-level wrap** — `<svg>...</svg>` для proper HTML parsing. Removed by template() runtime.

4. **Void tags** — no closing tag (br, img, input).

5. **`toBeClosed` decision** — when to omit closing tag. Based on lastElement, omitLastClosingTag, alwaysClose list.

6. **`html/head/body` skipTemplate** — hydratable mode treats them specially (singletons in document).

7. **`setAttr` dispatch** — 8 cases: style:, class:, style, class, classList, textContent dynamic, bool:, property/attribute decision.

8. **Property vs attribute decision**: ChildProperties OR Properties OR isCE OR prop: namespace → property. Else → attribute.

9. **Inline styles optimization**: static `{ color: "red" }` → `style="color:red"` в template. No runtime work.

10. **Style/classList split**: object → individual `style:foo`/`class:foo` namespaced attrs. Fine-grained reactivity.

11. **Multiple class merge**: combine into template literal `class={`...`}`.

12. **Event handler delegation**: `addEventListener` calls split:
    - Delegated event + resolvable function → `_el$.$$event = fn` direct assignment.
    - Delegated + non-resolvable → runtime `addEventListener(_, _, _, true)`.
    - Non-delegated → direct DOM `addEventListener`.

13. **`detectResolvableEventHandler`** — walks identifier bindings. Determines if function staticly known. Affects delegation strategy.

14. **dynamics push** — accumulates dynamic attribute updates. Later wrapped в single effect by `wrapDynamics` (Часть 25).

15. **`value`/`checked` postExpr** — set AFTER everything else (form semantics).

16. **`inlineAttributeOnTemplate`** — embed static attrs в template HTML. Handles quoting, escaping, spacing rules.
