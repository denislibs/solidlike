# Часть 25. JSX Compiler: `dom/template.js` + `dom/constants.js` — Template Builder

Файлы:
- `babel-plugin-jsx-dom-expressions/src/dom/template.js` (228 строк) — DOM template generation
- `babel-plugin-jsx-dom-expressions/src/dom/constants.js` (92 строки) — element categorization tables

Это **финальный stage** транформации одного JSX tree. После того как `transformElementDOM` (Часть 26) собрал intermediate result (template string + exprs + dynamics + declarations), **createTemplate** превращает его в final JS expression.

---

## 25.1. `createTemplate(path, result, wrap)` (S:11-41)

```js
export function createTemplate(path, result, wrap) {
  const config = getConfig(path);
  if (result.id) {
    registerTemplate(path, result);
    if (
      !(result.exprs.length || result.dynamics.length || result.postExprs.length) &&
      result.decl.declarations.length === 1
    ) {
      return result.decl.declarations[0].init;
    } else {
      return t.callExpression(
        t.arrowFunctionExpression([], t.blockStatement([
          result.decl,
          ...result.exprs.concat(
            wrapDynamics(path, result.dynamics) || [],
            result.postExprs || []
          ),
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

### Branch 1: Element with id (S:13-36)

`result.id` — это identifier для root element (`_el$`). Means it's an actual DOM element tree.

**registerTemplate** (см. ниже) — adds template to global list для later hoisting + builds clone declaration.

**Optimization: single expression** (S:15-19):
```js
if (!(result.exprs.length || result.dynamics.length || result.postExprs.length) && result.decl.declarations.length === 1) {
  return result.decl.declarations[0].init;
}
```

If no expressions to evaluate + only one declaration → **inline the declaration's init** напрямую. Skip the IIFE wrapper.

Example для `<div>static</div>`:
```js
// Instead of:
(() => {
  var _el$ = _tmpl$();
  return _el$;
})()

// Just:
_tmpl$()
```

**Default: IIFE wrap** (S:21-34):
```js
(() => {
  var _el$ = _tmpl$(), _el$2 = _el$.firstChild;
  _$insert(_el$2, () => count());
  // ... dynamics, postExprs
  return _el$;
})()
```

Block contains:
1. **Declarations** — `var _el$ = tmpl(), _el$2 = _el$.firstChild, ...`.
2. **`exprs`** — runtime expressions (effects, inserts).
3. **`wrapDynamics(dynamics)`** — dynamic attribute updates (wrapped в effect).
4. **`postExprs`** — final expressions (event delegation registration, etc.).
5. **Return root id**.

### Branch 2: No id, wrap + dynamic + memoWrapper (S:37-39)

```js
if (wrap && result.dynamic && config.memoWrapper) {
  return t.callExpression(registerImportMethod(path, config.memoWrapper), [result.exprs[0]]);
}
```

Wrap single dynamic expression в memo. Used when:
- Multiple children (caller requested wrap).
- Result is dynamic (function).
- Config defines memoWrapper.

Output: `memo(() => expr)`.

### Branch 3: No id (S:40)

```js
return result.exprs[0];
```

Just return the single expression. Used for expressions, fragments без template.

---

## 25.2. `appendTemplates(path, templates)` (S:43-77)

```js
export function appendTemplates(path, templates) {
  const declarators = templates.map(template => {
    const tmpl = {
      cooked: template.template,
      raw: escapeStringForTemplate(template.template)
    };

    const shouldUseImportNode = template.isCE || template.isImportNode;
    const isMathML = /^<(math|annotation|...)(\s|>)/.test(template.template);

    return t.variableDeclarator(
      template.id,
      t.addComment(
        t.callExpression(
          registerImportMethod(path, "template", getRendererConfig(path, "dom").moduleName),
          [t.templateLiteral([t.templateElement(tmpl, true)], [])].concat(
            template.isSVG || shouldUseImportNode || isMathML
              ? [t.booleanLiteral(!!shouldUseImportNode), t.booleanLiteral(template.isSVG), t.booleanLiteral(isMathML)]
              : []
          )
        ),
        "leading",
        "#__PURE__"
      )
    );
  });
  path.node.body.unshift(t.variableDeclaration("var", declarators));
}
```

Called from **postprocess** (Часть 22).

### Steps

1. Map templates → variableDeclarators.
2. **Each template**:
   - `tmpl = { cooked, raw }` — TemplateLiteral element data. `cooked` = original, `raw` = escaped для безопасного template literal embedding (escapeStringForTemplate handles backticks, newlines, etc.).
   - **MathML detection** — regex test for MathML root elements.
   - **Custom Element / ImportNode flag**.
   - Build: `template(\`<html>\` [, isImportNode, isSVG, isMathML])`.
   - Add `/*#__PURE__*/` comment annotation — для tree-shaking (см. Часть 21).

3. **Unshift to file body** — templates appear at top of file (after imports).

### Output

```js
import { template as _$template } from "solid-js/web";

var _tmpl$ = /*#__PURE__*/_$template(`<div class="card"><span></span></div>`),
    _tmpl$2 = /*#__PURE__*/_$template(`<button></button>`);

// ... rest of file ...
```

**`#__PURE__`** crucial — без него bundlers conservative и keep all templates. С — unused templates eliminated.

---

## 25.3. `registerTemplate(path, results)` (S:79-115)

```js
function registerTemplate(path, results) {
  const { hydratable } = getConfig(path);
  let decl;
  if (results.template.length) {
    let templateDef, templateId;
    if (!results.skipTemplate) {
      const templates =
        path.scope.getProgramParent().data.templates ||
        (path.scope.getProgramParent().data.templates = []);
      if ((templateDef = templates.find(t => t.template === results.template))) {
        templateId = templateDef.id;
      } else {
        templateId = path.scope.generateUidIdentifier("tmpl$");
        templates.push({
          id: templateId,
          template: results.template,
          templateWithClosingTags: results.templateWithClosingTags,
          isSVG: results.isSVG,
          isCE: results.hasCustomElement,
          isImportNode: results.isImportNode,
          renderer: "dom"
        });
      }
    }
    decl = t.variableDeclarator(
      results.id,
      hydratable
        ? t.callExpression(
            registerImportMethod(path, "getNextElement", getRendererConfig(path, "dom").moduleName),
            templateId ? [templateId] : []
          )
        : t.callExpression(templateId, [])
    );
  }
  results.declarations.unshift(decl);
  results.decl = t.variableDeclaration("var", results.declarations);
}
```

### Steps

1. Get hydratable flag.
2. **If template has content** (non-empty string):
   - **Dedupe template**: search global templates array. If same HTML already exists → reuse its id. Else → generate new uid (`_tmpl$X`) и push to array.
   - **Build root declaration**:
     - **Hydratable**: `_el$ = getNextElement(_tmpl$)` — runtime decides hydrate-or-create.
     - **Non-hydratable**: `_el$ = _tmpl$()` — straight clone.

3. **Prepend declaration** to results.declarations.
4. **Build `var ...` declaration** — variableDeclaration wrapping all declarators.

### Dedup

```js
if ((templateDef = templates.find(t => t.template === results.template))) {
  templateId = templateDef.id;
}
```

**Same HTML → same template id**. Multiple JSX elements `<div class="card"></div>` produce единый `_tmpl$` constant. Reused across file.

---

## 25.4. `wrapDynamics(path, dynamics)` (S:117-228)

**Самая сложная функция в файле**. Wraps dynamic attribute updates в effects.

### Setup

```js
function wrapDynamics(path, dynamics) {
  if (!dynamics.length) return;
  const config = getConfig(path);
  const effectWrapperId = registerImportMethod(path, config.effectWrapper);
  // ...
}
```

`dynamics` array of `{ elem, key, value, isSVG, isCE, tagName }` — accumulated by transformElementDOM (Часть 26).

### Single dynamic (S:123-155)

```js
if (dynamics.length === 1) {
  let dynamicStyle;
  const prevValue =
    dynamics[0].key === "classList" ||
    dynamics[0].key === "style" ||
    (dynamicStyle = dynamics[0].key.startsWith("style:"))
      ? t.identifier("_$p")
      : undefined;
  if (dynamicStyle) {
    dynamics[0].value = t.assignmentExpression("=", prevValue, dynamics[0].value);
  } else if (
    dynamics[0].key.startsWith("class:") &&
    !t.isBooleanLiteral(dynamics[0].value) &&
    !t.isUnaryExpression(dynamics[0].value)
  ) {
    dynamics[0].value = t.unaryExpression("!", t.unaryExpression("!", dynamics[0].value));
  }

  return t.expressionStatement(
    t.callExpression(effectWrapperId, [
      t.arrowFunctionExpression(
        prevValue ? [prevValue] : [],
        setAttr(path, dynamics[0].elem, dynamics[0].key, dynamics[0].value, {...})
      )
    ])
  );
}
```

If just one dynamic prop → simpler output.

**prevValue setup**: для `classList`/`style`/`style:` — effect signature is `(prev) => ...` (effect passes previous return).

**`class:foo` boolean coercion**: `!!value` (boolean toggle for class).

Output для `<div class={x()}>`:
```js
_$effect(() => _$className(_el$, x()))
```

Output для `<div classList={obj()}>`:
```js
_$effect(_$p => _$classList(_el$, obj(), _$p))
```

`_$p` carries previous classList state для diff.

### Multiple dynamics (S:157-227)

```js
const prevId = t.identifier("_p$");
const declarations = [];
const statements = [];
const properties = [];

dynamics.forEach(({ elem, key, value, isSVG, isCE, tagName }, index) => {
  const varIdent = path.scope.generateUidIdentifier("v$");
  const propIdent = t.identifier(getNumberedId(index));
  const propMember = t.memberExpression(prevId, propIdent);

  if (key.startsWith("class:") && !t.isBooleanLiteral(value) && !t.isUnaryExpression(value)) {
    value = t.unaryExpression("!", t.unaryExpression("!", value));
  }

  properties.push(propIdent);
  declarations.push(t.variableDeclarator(varIdent, value));

  if (key === "classList" || key === "style") {
    statements.push(t.expressionStatement(
      t.assignmentExpression("=", propMember,
        setAttr(path, elem, key, varIdent, { isSVG, isCE, tagName, dynamic: true, prevId: propMember })
      )
    ));
  } else {
    const prev = key.startsWith("style:") ? varIdent : undefined;
    statements.push(t.expressionStatement(
      t.logicalExpression("&&",
        t.binaryExpression("!==", varIdent, propMember),
        setAttr(path, elem, key, t.assignmentExpression("=", propMember, varIdent), {...})
      )
    ));
  }
});

return t.expressionStatement(
  t.callExpression(effectWrapperId, [
    t.arrowFunctionExpression([prevId], t.blockStatement([
      t.variableDeclaration("var", declarations),
      ...statements,
      t.returnStatement(prevId)
    ])),
    t.objectExpression(properties.map(id => t.objectProperty(id, t.identifier("undefined"))))
  ])
);
```

**Multi-dynamic case** — single effect, всех dynamic props.

For each dynamic prop:
1. Generate uniq var (`_v$1`, `_v$2`, etc.).
2. Generate **short property identifier** через `getNumberedId(index)` (`e`, `t`, `a`, etc.).
3. Boolean-coerce `class:` values.
4. Build value computation: `_v$1 = ...`.
5. **Conditional update**: only update DOM if value changed (`_v$1 !== _p$.e`).

Output:
```js
_$effect(_p$ => {
  var _v$ = count(), _v$2 = name(), _v$3 = active();
  _v$ !== _p$.e && (_p$.e = _v$, _el$.setAttribute("data-count", _v$));
  _v$2 !== _p$.t && (_p$.t = _v$2, _el$.title = _v$2);
  _v$3 !== _p$.a && (_p$.a = _v$3, _el$.className = _v$3 ? "active" : "");
  return _p$;
}, { e: undefined, t: undefined, a: undefined });
```

Initial second argument `{ e: undefined, ... }` — initial prev value.

`_p$` accumulator carries state across effect re-runs. Single effect, multiple diffed properties. **Critical optimization** — без этого было бы N separate effects, N separate scheduling, N closures.

### Generated identifier shortening

`getNumberedId(index)` от Часть 23 — генерирует `e`, `t`, `a`, etc. **Most-common letters first**. Это даёт shortest property names — measurable bundle size reduction для large templates с many dynamics.

---

## 25.5. `dom/constants.js` — element categorization (92 строки)

```js
export const InlineElements = [
  "a", "abbr", "acronym", "b", "bdi", "bdo", "big", "br", "button",
  "canvas", "cite", "code", "data", "datalist", "del", "dfn", "em",
  "embed", "i", "iframe", "img", "input", "ins", "kbd", "label",
  "map", "mark", "meter", "noscript", "object", "output", "picture",
  "progress", "q", "ruby", "s", "samp", "script", "select", "slot",
  "small", "span", "strong", "sub", "sup", "svg", "template",
  "textarea", "time", "u", "tt", "var", "video"
];

export const BlockElements = [
  "address", "article", "aside", "blockquote", "dd", "details",
  "dialog", "div", "dl", "dt", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header",
  "hgroup", "hr", "li", "main", "menu", "nav", "ol", "p", "pre",
  "section", "table", "ul"
];
```

Two arrays.

**`InlineElements`** — HTML inline-display elements.
**`BlockElements`** — HTML block-display elements.

**Used для whitespace normalization**: between block elements можно strip whitespace без affecting layout. Between inline elements — нельзя (preserved space matters).

```html
<!-- Block elements: whitespace strippable -->
<div>
  <p>...</p>
</div>

<!-- Inline elements: whitespace matters -->
<span>hello</span> <span>world</span>
```

Compiler decides based on these lists.

---

## 25.6. Полный пример: complete JSX compilation

```tsx
function Card(props) {
  return (
    <div class="card" classList={{ active: props.active() }} data-id={props.id}>
      <h3>{props.title}</h3>
      <p>{props.text()}</p>
    </div>
  );
}
```

Compiles to:

```js
import { template as _$template } from "solid-js/web";
import { insert as _$insert } from "solid-js/web";
import { effect as _$effect } from "solid-js/web";
import { className as _$className } from "solid-js/web";
import { classList as _$classList } from "solid-js/web";
import { setAttribute as _$setAttribute } from "solid-js/web";

var _tmpl$ = /*#__PURE__*/_$template(`<div class="card"><h3></h3><p></p></div>`);

function Card(props) {
  return (() => {
    var _el$ = _tmpl$(),
        _el$2 = _el$.firstChild,
        _el$3 = _el$2.nextSibling;
    
    _$insert(_el$2, () => props.title);
    _$insert(_el$3, () => props.text());
    
    _$effect(_p$ => {
      var _v$ = props.active(),
          _v$2 = props.id;
      _v$ !== _p$.e && _$classList(_el$, { active: _v$ }, _p$.e);
      _p$.e = _v$;
      _v$2 !== _p$.t && _$setAttribute(_el$, "data-id", _p$.t = _v$2);
      return _p$;
    }, { e: undefined, t: undefined });
    
    return _el$;
  })();
}
```

Notice:
- Single template hoisted.
- Element references via firstChild/nextSibling chain (no querySelector).
- `props.title` → static-looking but goes through insert (reactive accessor).
- `props.text()` → reactive call wrapped in insert.
- Two dynamic attrs combined в single effect with `_p$` state diff.

---

## 25.7. Сравнение с Flint

Flint compiler:
- Template hoisting — да (similar pattern).
- Element refs via firstChild/nextSibling — да.
- Single effect for multiple dynamics — не уверен (possibly less optimized).
- `getNumberedId` short property names — нет (use full names).
- `#__PURE__` annotations — частично.
- MathML detection — нет.
- Custom element flag для template() — да.

**Wins для Flint**:
- Adopt `getNumberedId` short letter naming для bundle size.
- Combine multiple dynamics в single effect with `_p$` accumulator — measurable perf win on attribute-heavy templates.
- `#__PURE__` annotations consistently.

---

## Что нужно запомнить из Части 25

1. **`createTemplate` — final stage**. Превращает intermediate result в JS expression.

2. **Optimization: single declaration → no IIFE**. Inline declaration init.

3. **Default IIFE form**: `(() => { decls; exprs; dynamics; postExprs; return rootId; })()`.

4. **`registerTemplate` dedupes**. Same HTML → same `_tmpl$X` constant. Multiple `<div class="card">` в файле produce one template.

5. **Hydratable mode**: `_el$ = getNextElement(_tmpl$)` instead of `_el$ = _tmpl$()`. Runtime decides hydrate-or-create.

6. **`appendTemplates`** unshifts `var _tmpl$ = template(...)` declarations to file body.

7. **`#__PURE__` annotation** crucial для tree-shaking. Без него bundlers conservative.

8. **MathML detection** — regex test для math/annotation/m* root elements.

9. **`wrapDynamics` single case** — direct effect wrap.

10. **`wrapDynamics` multi case** — single effect, **multiple props diffed individually**. `_p$` accumulator with short letter property names (`e`, `t`, `a`).

11. **`getNumberedId` letter-frequency naming** — minimizes property names. Bundle size opt.

12. **classList/style use prev value** — effect signature `(prev) => ...`. Diff-based updates.

13. **`class:foo` boolean coerce** — `!!value` для clean true/false toggle.

14. **`!==` guard for non-style/classList**: only DOM update if value actually changed.

15. **`InlineElements` / `BlockElements`** — categorize для whitespace normalization decisions.
