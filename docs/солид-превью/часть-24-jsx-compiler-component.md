# Часть 24. JSX Compiler: `shared/component.js` — компонентный transform

Файл: `babel-plugin-jsx-dom-expressions/src/shared/component.js` (325 строк).

Это **componentnyy compiler** — handles transformation `<MyComponent prop={x} ref={r}>{children}</MyComponent>` в `createComponent(MyComponent, {...})` calls.

Сложнее чем element transform, потому что:
- Props passed as object — нужно build properly с reactive getters.
- Spread attributes (`{...props}`) могут быть multiple, mixing с regular.
- `ref` имеет specific semantics (always function-as-method).
- Children transform по-разному based on number.

---

## 24.1. Mental model

```tsx
<MyComp 
  count={count()} 
  static="hello"
  {...spreadProps}
  ref={r => myRef = r}
>
  <ChildA />
  <ChildB />
</MyComp>
```

Compiles to roughly:
```js
createComponent(MyComp, mergeProps({
  static: "hello",
  get count() { return count(); },          // ← reactive getter
  ref(r$) { myRef = r$; }                    // ← method form
}, spreadProps, {
  get children() {
    return [createComponent(ChildA, {}), createComponent(ChildB, {})];
  }
}));
```

Key transformations:
- Dynamic props → **getters**, не values (для reactivity).
- Spread props → separate object passed to `mergeProps`.
- `ref` → method form с special function-vs-assignment handling.
- Children → property of single props object.

---

## 24.2. `convertComponentIdentifier(node)` (S:14-26)

```js
function convertComponentIdentifier(node) {
  if (t.isJSXIdentifier(node)) {
    if (node.name === "this") return t.thisExpression();
    if (t.isValidIdentifier(node.name)) node.type = "Identifier";
    else return t.stringLiteral(node.name);
  } else if (t.isJSXMemberExpression(node)) {
    const prop = convertComponentIdentifier(node.property);
    const computed = t.isStringLiteral(prop);
    return t.memberExpression(convertComponentIdentifier(node.object), prop, computed);
  }
  return node;
}
```

Convert JSX tag name AST к JS identifier AST.

3 cases:
- **`<this.Comp>`** → `this.Comp` (thisExpression + member access).
- **`<MyComp>`** → just rename node type from JSXIdentifier to Identifier.
- **`<my-comp>`** (invalid JS identifier) → stringLiteral `"my-comp"`.
- **`<MyLib.Comp>`** (JSXMemberExpression) → recursively convert.

Note: JSX uses different node types (JSXIdentifier, JSXMemberExpression) vs JS (Identifier, MemberExpression). This function bridges.

---

## 24.3. `transformComponent(path)` — main function (S:28-269)

Длинный (240 строк). Структурно:

1. Setup: identify component, init accumulators.
2. Built-ins check.
3. Walk attributes: spread, ref, regular dynamic, regular static.
4. Transform children.
5. Combine all props.
6. Build `createComponent(...)` call.

### Setup (S:29-35)

```js
let exprs = [],
  config = getConfig(path),
  tagId = convertComponentIdentifier(path.node.openingElement.name),
  props = [],
  runningObject = [],
  dynamicSpread = false,
  hasChildren = path.node.children.length > 0;
```

- **`exprs`** — final expressions array (always 1 element for components — the createComponent call).
- **`tagId`** — converted component identifier.
- **`props`** — array of objects/spreads, eventually merged.
- **`runningObject`** — current accumulating object expression (resets at each spread).
- **`dynamicSpread`** — flag whether spread is reactive.
- **`hasChildren`** — children present.

### Built-ins (S:37-40)

```js
if (config.builtIns.indexOf(tagId.name) > -1 && !path.scope.hasBinding(tagId.name)) {
  const newTagId = registerImportMethod(path, tagId.name);
  tagId.name = newTagId.name;
}
```

If `tagId.name` listed в `config.builtIns` AND not user-imported → auto-import.

Example: `config.builtIns: ["Show", "For"]` → using `<Show>` без explicit import → auto-injected.

Used by Solid's preset where flow components auto-imported.

---

## 24.4. Attribute walking (S:42-229)

```js
path.get("openingElement").get("attributes").forEach(attribute => {
  const node = attribute.node;
  if (t.isJSXSpreadAttribute(node)) {
    // SPREAD
  } else {
    // REGULAR
  }
});
```

Two main branches.

### Spread branch (S:47-63)

```js
if (t.isJSXSpreadAttribute(node)) {
  if (runningObject.length) {
    props.push(t.objectExpression(runningObject));
    runningObject = [];
  }
  props.push(
    isDynamic(attribute.get("argument"), { checkMember: true }) && (dynamicSpread = true)
      ? t.isCallExpression(node.argument) && !node.argument.arguments.length
        ? node.argument.callee
        : t.arrowFunctionExpression([], node.argument)
      : node.argument
  );
}
```

`{...spread}` handling:

1. **Flush runningObject**: push accumulated regular props as objectExpression, then reset. This preserves **order** — spread between regular props splits them.

2. **Push spread**:
   - **If dynamic** (call expression, member access): wrap в arrow.
     - **If `obj()` zero-arg call**: use **callee** identity (skip extra wrapper — caller can invoke directly).
     - **Else**: `() => spreadValue`.
   - **If static**: use as-is.

Flag `dynamicSpread = true` — needed below for mergeProps decision.

### Regular attribute branch (S:64-228)

```js
const value =
    (t.isStringLiteral(node.value) ? t.stringLiteral(node.value.value) : node.value) ||
    t.booleanLiteral(true),
  id = convertJSXIdentifier(node.name),
  key = id.name;
if (hasChildren && key === "children") return;
```

Setup:
- Get value (default to `true` if no value: `<MyComp disabled>`).
- Convert key.
- Skip `children` attribute if `hasChildren` (children handled below).

The defensive `t.stringLiteral(node.value.value)` rewrap handles Babel bug with HTML entities в string literals.

### Regular: JSXExpressionContainer value

If value is `{expression}`:

#### Ref handling (S:73-180)

```js
if (key === "ref") {
  if (config.generate === "ssr") return;
  // Normalize TS wrappers
  while (t.isTSNonNullExpression(value.expression) || t.isTSAsExpression(value.expression) || t.isTSSatisfiesExpression(value.expression)) {
    value.expression = value.expression.expression;
  }
  // ... various ref forms
}
```

**`ref` props are special**:
- SSR mode skips entirely (refs don't exist server-side).
- Unwrap TypeScript wrappers (`.expression!`, `expr as Type`, `expr satisfies Type`).
- Determine ref form: `let r`, `obj.foo`, `{ ref: fn }`, etc.

**4 sub-cases**:

**1. `ref={r}` (assignable identifier or member, non-const)** (S:88-112):
```js
runningObject.push(
  t.objectMethod("method", t.identifier("ref"), [t.identifier("r$")], t.blockStatement([
    t.variableDeclaration("var", [t.variableDeclarator(refIdentifier, value.expression)]),
    t.expressionStatement(
      t.conditionalExpression(
        t.binaryExpression("===", t.unaryExpression("typeof", refIdentifier), t.stringLiteral("function")),
        t.callExpression(refIdentifier, [t.identifier("r$")]),
        t.assignmentExpression("=", value.expression, t.identifier("r$"))
      )
    )
  ]))
);
```

Generates:
```js
{
  ref(r$) {
    var _ref$ = r;                        // snapshot
    typeof _ref$ === "function" ? _ref$(r$) : r = r$;
  }
}
```

**Why?** `ref` may be assigned function OR variable to receive value. typeof check decides. snapshot prevents race conditions.

**2. `ref={obj?.foo}` (optional member)** (S:113-152):
Same pattern but with `&&` check that `obj.object` exists.

**3. `ref={constIdentifier}` or `ref={() => {}}` (S:153-154)**:
```js
runningObject.push(t.objectProperty(t.identifier("ref"), value.expression));
```
Simple assignment — value used directly as ref callback.

**4. `ref={callExpression()}` (S:155-180)**:
```js
{
  ref(r$) {
    var _ref$ = callExpression();
    typeof _ref$ === "function" && _ref$(r$);
  }
}
```

Snapshot result of call, then call result if function.

#### Dynamic value (S:181-225)

Если expression dynamic AND not ref:

**`wrapConditionals + conditional/logical`** (S:187-203):
```js
const expr = transformCondition(attribute.get("value").get("expression"), true);
runningObject.push(
  t.objectMethod("get", id, [], t.blockStatement([t.returnStatement(expr.body)]), !t.isValidIdentifier(key))
);
```

Conditional wrapped в memo via transformCondition. Then expose as getter.

**`(() => stuff)()` zero-arg IIFE call** (S:204-214):
```js
const callee = value.expression.callee;
const body = t.isBlockStatement(callee.body) ? callee.body : t.blockStatement([t.returnStatement(callee.body)]);
runningObject.push(t.objectMethod("get", id, [], body, !t.isValidIdentifier(key)));
```

Unwrap the IIFE — use its body directly как getter body.

**Otherwise** (S:215-225):
```js
runningObject.push(
  t.objectMethod("get", id, [], t.blockStatement([t.returnStatement(value.expression)]), !t.isValidIdentifier(key))
);
```

Standard reactive prop: object method `get { return expr; }`.

This creates **`Object.defineProperty(props, key, { get: ... })`**-style accessor. Каждый read calls fn → subscribes to реактивные deps. Это и есть **fine-grained reactivity для component props**.

Static value branch (S:226):
```js
} else runningObject.push(t.objectProperty(id, value.expression));
```

Just regular property.

### Static (string) value (S:227)

```js
else runningObject.push(t.objectProperty(id, value));
```

`prop="static"` или `prop` (true). Plain object property.

---

## 24.5. Children transform (S:231-249)

```js
const childResult = transformComponentChildren(path.get("children"), config);
if (childResult && childResult[0]) {
  if (childResult[1]) {
    const body = t.isCallExpression(childResult[0]) && t.isFunction(childResult[0].arguments[0])
      ? childResult[0].arguments[0].body
      : childResult[0].body ? childResult[0].body : childResult[0];
    runningObject.push(
      t.objectMethod("get", t.identifier("children"), [], 
        t.isExpression(body) ? t.blockStatement([t.returnStatement(body)]) : body
      )
    );
  } else runningObject.push(t.objectProperty(t.identifier("children"), childResult[0]));
}
```

`transformComponentChildren` returns `[expr, isDynamic]` tuple.

- **If dynamic**: wrap as getter. Special unwrap для arrow function with body — extract body inline (cleaner output).
- **If static**: regular property.

This is **why children appear lazy** в Solid components. Reading `props.children` triggers the getter → constructs JSX expressions. Они не вычисляются если component не reads children.

---

## 24.6. Combine props (S:250-256)

```js
if (runningObject.length || !props.length) props.push(t.objectExpression(runningObject));

if (props.length > 1 || dynamicSpread) {
  props = [t.callExpression(registerImportMethod(path, "mergeProps"), props)];
}
const componentArgs = [tagId, props[0]];
exprs.push(t.callExpression(registerImportMethod(path, "createComponent"), componentArgs));
```

Steps:

1. **Flush remaining runningObject** as final objectExpression.
2. **Multiple sources or dynamic spread** → wrap в `mergeProps(...)` call.
   - Single static object → use directly.
3. **Build `createComponent(tagId, props[0])`** call.

Final form:
```js
createComponent(MyComp, mergeProps({ static: "x" }, spreadProps, { get count() { return count(); } }))
```

OR (single object, no spread):
```js
createComponent(MyComp, { static: "x", get count() { return count(); } })
```

---

## 24.7. Hoisting conditionals (S:258-267)

```js
if (exprs.length > 1) {
  const ret = exprs.pop();
  exprs = [
    t.callExpression(
      t.arrowFunctionExpression([], t.blockStatement([...exprs, t.returnStatement(ret)])),
      []
    )
  ];
}
```

Если набралось несколько exprs (rare — обычно один createComponent call) → wrap в IIFE с return statement. Все except last become statements, last becomes return.

This handles edge case where some pre-statements emitted (например, hoisted memo declarations).

---

## 24.8. `transformComponentChildren(children, config)` (S:271-325)

```js
function transformComponentChildren(children, config) {
  const filteredChildren = filterChildren(children);
  if (!filteredChildren.length) return;
  let dynamic = false;
  let pathNodes = [];

  let transformedChildren = filteredChildren.reduce((memo, path) => {
    if (t.isJSXText(path.node)) {
      const v = decode(trimWhitespace(path.node.extra.raw));
      if (v.length) {
        pathNodes.push(path.node);
        memo.push(t.stringLiteral(v));
      }
    } else {
      const child = transformNode(path, { topLevel: true, componentChild: true, lastElement: true });
      dynamic = dynamic || child.dynamic;
      if (config.generate === "ssr" && filteredChildren.length > 1 && child.dynamic && t.isFunction(child.exprs[0])) {
        child.exprs[0] = child.exprs[0].body;
      }
      pathNodes.push(path.node);
      memo.push(getCreateTemplate(config, path, child)(path, child, filteredChildren.length > 1));
    }
    return memo;
  }, []);

  if (transformedChildren.length === 1) {
    transformedChildren = transformedChildren[0];
    if (!t.isJSXExpressionContainer(pathNodes[0]) && !t.isJSXSpreadChild(pathNodes[0]) && !t.isJSXText(pathNodes[0])) {
      transformedChildren = t.isCallExpression(transformedChildren) && !transformedChildren.arguments.length && !t.isIdentifier(transformedChildren.callee)
        ? transformedChildren.callee
        : t.arrowFunctionExpression([], transformedChildren);
      dynamic = true;
    }
  } else {
    transformedChildren = t.arrowFunctionExpression([], t.arrayExpression(transformedChildren));
    dynamic = true;
  }
  return [transformedChildren, dynamic];
}
```

### Logic

1. **Filter empty whitespace/comments**.
2. If no children → return undefined.
3. **Walk children**: each becomes either stringLiteral (text) or compiled expression.
4. **Decide return form**:
   - **1 child + plain JSX element** → wrap в arrow function. Marks dynamic.
   - **1 child + `{expr}` or text** → use as-is.
   - **Multiple children** → wrap в `() => [a, b, c]` array.

`decode` (from html-entities lib) — converts entities `&amp;` → `&` в text content (browser semantics).

`componentChild: true` info hint passed to transformNode — affects how nested JSX handled (treated as values, not template parts).

---

## 24.9. Полный пример

```tsx
<MyComp 
  static="hello"
  count={count()}
  {...spreadProps}
  ref={myRef}
>
  <span>{name()}</span>
  text
</MyComp>
```

Compiles to:

```js
import { createComponent as _$createComponent, mergeProps as _$mergeProps } from "solid-js/web";

_$createComponent(MyComp, _$mergeProps(
  {
    static: "hello",
    get count() { return count(); },
    ref(r$) {
      var _ref$ = myRef;
      typeof _ref$ === "function" ? _ref$(r$) : myRef = r$;
    }
  },
  spreadProps,
  {
    get children() {
      return [
        (() => {
          const _el$ = _tmpl$();
          _$insert(_el$, () => name());
          return _el$;
        })(),
        "text"
      ];
    }
  }
));
```

Notice:
- `static` plain prop.
- `count` getter (reactive).
- `ref` method с typeof-function-vs-assignment logic.
- spread between regular → causes runningObject flush.
- children — getter returning array.

---

## 24.10. Сравнение с Flint

Flint compiler:
- Тоже compiles components в `createComponent(...)` calls.
- Similar mergeProps if spread present.
- Reactive props через getters.
- Children as getter property.

Differences:
- Flint compiler **simpler** — less ref-form variations (we have one canonical pattern).
- No `config.builtIns` auto-import — users explicit imports always.
- TypeScript wrapper unwrap (TSNonNullExpression etc.) — у нас тоже.

---

## Что нужно запомнить из Части 24

1. **`transformComponent` converts JSX component to `createComponent(Comp, props)` call**.

2. **Component identifier** через `convertComponentIdentifier`: 3 forms (this, plain, member, invalid-as-string).

3. **`config.builtIns`** auto-imports — list of names auto-injected if used + not user-imported.

4. **Attribute walking**: alternates between spread (flushes runningObject) and regular (accumulates).

5. **`ref` 4 sub-cases**:
   - Assignable identifier/member non-const → typeof-function-vs-assignment method.
   - Optional member → same + null check.
   - Const identifier/function → direct property.
   - Call expression → snapshot + invoke if function.

6. **Dynamic props → object methods (getters)**, not properties. Each read calls function → fine-grained reactivity.

7. **`wrapConditionals` для props** — conditional values wrapped в memo (через transformCondition).

8. **`(() => expr)()` IIFE detection** — unwrap inline, не add extra wrapper.

9. **`(() => x)` zero-arg call detection** — use callee identity instead of `() => x()`.

10. **`mergeProps` only when multiple sources или dynamic spread**. Single static object passed directly.

11. **`children` property handling** через `transformComponentChildren`:
    - 1 element JSX → wrap arrow.
    - 1 text/expr → use as-is.
    - Multiple → `() => [...]`.

12. **`decode` from html-entities** для text children — `&amp;` → `&`.

13. **runningObject reset paradigm**: regular props accumulate в runningObject. Spread flushes it as objectExpression to props array. Preserves order.

14. **Hoisting conditionals** edge case: multiple expressions → wrap в IIFE.

15. **Flint parity good** — similar architecture. Minor differences в ref forms и builtIns.
