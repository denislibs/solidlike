# Часть 22. JSX Compiler: Entry, Config, Pre/Postprocess

Файлы:
- `babel-plugin-jsx-dom-expressions/src/index.ts` (24 строки)
- `babel-plugin-jsx-dom-expressions/src/config.ts` (20 строк)
- `babel-plugin-jsx-dom-expressions/src/external.d.ts` (9 строк)
- `babel-plugin-jsx-dom-expressions/src/VoidElements.ts` (17 строк)
- `babel-plugin-jsx-dom-expressions/src/shared/preprocess.js` (22 строки)
- `babel-plugin-jsx-dom-expressions/src/shared/postprocess.js` (45 строк)
- `babel-plugin-jsx-dom-expressions/src/shared/fragment.js` (19 строк)

**Это входной слой компилятора**. Маленький по строкам (~150 LOC), но определяет всю архитектуру: как plugin регистрируется в Babel, какие опции принимает, что делает до/после walking AST, как handle fragments.

---

## 22.1. Что вообще делает плагин

**Babel plugin** — преобразует JSX AST в обычный JS код. Solid'овский plugin отличается от React'овского:

```tsx
// Source JSX
<div class="card">
  Hello, {name()}!
</div>

// React-style compile output (создаёт VDOM)
React.createElement("div", { className: "card" }, "Hello, ", name(), "!");

// Solid-style compile output (создаёт реальный DOM)
const _tmpl$ = template(`<div class="card">Hello, </div>`);

(() => {
  const _el$ = _tmpl$();
  insert(_el$, () => name(), null);
  return _el$;
})();
```

**Главные отличия от React**:
1. **Один template** на JSX-tree — пре-парсенный HTML, который cloneNode'ится.
2. **Точечные `insert()`** — только в реактивные слоты, не на весь tree.
3. **Direct DOM nodes** — не VDOM, не diff.

Это даёт ~5-10x ускорение на static-heavy templates.

---

## 22.2. `index.ts` — entry point (24 строки)

```ts
import SyntaxJSX from "@babel/plugin-syntax-jsx";
import { transformJSX } from "./shared/transform";
import postprocess from "./shared/postprocess";
import preprocess from "./shared/preprocess";
import type { Visitor } from "@babel/core";

export default (): {
  name: string;
  inherits: any;
  visitor: Visitor<{ opts: any }>;
} => {
  return {
    name: "JSX DOM Expressions",
    inherits: SyntaxJSX.default,
    visitor: {
      JSXElement: transformJSX,
      JSXFragment: transformJSX,
      Program: {
        enter: preprocess,
        exit: postprocess
      }
    }
  };
};
```

### Что здесь интересного

**`inherits: SyntaxJSX.default`** — расширяет `@babel/plugin-syntax-jsx`. Это **другой** plugin (только syntax), который **разрешает** parser'у читать JSX. Без него `<div>` была бы syntax error.

`inherits` Babel'овский механизм для plugin composition — наследует config от parent plugin.

**`visitor` объект** — Babel'овская конвенция. Содержит handlers для AST node types:
- **`JSXElement: transformJSX`** — для `<div>...</div>`.
- **`JSXFragment: transformJSX`** — для `<>...</>`.
- **`Program: { enter, exit }`** — выполнить функцию при входе/выходе из root AST node.

`Program.enter = preprocess` — **до** walking AST. Setup work.
`Program.exit = postprocess` — **после** walking. Cleanup, append generated artifacts.

Единственные два visitor entries для JSX. Babel сам walks tree и вызывает handler для каждого JSXElement/JSXFragment encountered.

---

## 22.3. `config.ts` — default options (20 строк)

```ts
export default {
  moduleName: "dom",
  generate: "dom",
  hydratable: false,
  delegateEvents: true,
  delegatedEvents: [],
  builtIns: [],
  requireImportSource: false,
  wrapConditionals: true,
  omitNestedClosingTags: false,
  omitLastClosingTag: true,
  omitQuotes: true,
  omitAttributeSpacing: true,
  contextToCustomElements: false,
  staticMarker: "@once",
  effectWrapper: "effect",
  memoWrapper: "memo",
  validate: true,
  inlineStyles: true
};
```

20 опций. Каждая контролирует поведение compiler'а.

### Категории

**Module / target**:
- **`moduleName: "dom"`** — import source. JSX runtime functions will be imported from this module. Default `"dom"` — but Solid overrides to `"solid-js/web"` через config.
- **`generate: "dom"`** — target type. Possible: `"dom"`, `"ssr"`, `"universal"`. Determines which renderer used (which of three impl directories).

**Hydration / SSR**:
- **`hydratable: false`** — emit hydration-aware code. Adds `data-hk` attributes, uses `getNextElement` etc.
- **`requireImportSource: false`** — if true, only transform JSX в files с `// @jsxImportSource <lib>` comment.

**Event handling**:
- **`delegateEvents: true`** — auto-delegate events from DelegatedEvents list (Часть 21).
- **`delegatedEvents: []`** — additional events to delegate (extends default list).

**Custom**:
- **`builtIns: []`** — custom built-in components to treat specially.
- **`contextToCustomElements: false`** — bridge Solid context API to Custom Elements.

**Optimization flags**:
- **`wrapConditionals: true`** — wrap `&&`/`||` in memos for proper reactivity.
- **`omitNestedClosingTags: false`** — strip closing tags for nested elements в template HTML (e.g., `<li>foo` вместо `<li>foo</li>`).
- **`omitLastClosingTag: true`** — strip last closing tag.
- **`omitQuotes: true`** — strip attribute value quotes when valid.
- **`omitAttributeSpacing: true`** — compact attribute spacing.
- **`inlineStyles: true`** — emit inline style strings вместо style objects.

**Markers**:
- **`staticMarker: "@once"`** — comment hint. `{/* @once */ expr}` tells compiler "не реактивно, инлайн как static".

**Reactive wrappers**:
- **`effectWrapper: "effect"`** — function name для wrapping reactive code. Default "effect" — solid-js/web exports `effect` (which is `createRenderEffect` aliased в Часть 14).
- **`memoWrapper: "memo"`** — function name для memoization.

**Validation**:
- **`validate: true`** — runtime validation of generated HTML (catches malformed templates).

### Override

`preprocess.js` merges user options поверх config defaults:
```js
const merged = (path.hub.file.metadata.config = Object.assign({}, config, state.opts));
```

`state.opts` — options passed by babel config (например в `.babelrc`). Stored на `path.hub.file.metadata.config` — accessible throughout transformation.

---

## 22.4. `external.d.ts` — type declarations (9 строк)

```ts
declare module "@babel/plugin-syntax-jsx" {
  function jsx(): {
    manipulateOptions(opts: any, parserOpts: { plugins: string[] }): void;
  };
  const module: {
    default: typeof jsx;
  };
  export default module;
}
```

Простая type stub для `@babel/plugin-syntax-jsx` (которая не имеет proper types). Stub описывает что есть `default` export, который returns function с `manipulateOptions`.

Нужно потому что TypeScript строгий о module typings.

---

## 22.5. `VoidElements.ts` — void HTML elements (17 строк)

```ts
export default [
  'area', 'base', 'br', 'col', 'embed', 'hr',
  'img', 'input', 'keygen', 'link', 'menuitem',
  'meta', 'param', 'source', 'track', 'wbr'
]
```

16 self-closing HTML elements per HTML spec — they cannot have children и **не имеют closing tag**.

Usage: compiler не emits closing tag для этих в template HTML:
- `<br>` correct.
- `<br></br>` wrong (browser auto-closes silently, но это malformed).

`<br />` (XHTML self-closing) also valid но `<br>` shorter (config `omitLastClosingTag` related).

---

## 22.6. `preprocess.js` — pre-walk setup (22 строки)

```js
import config from "../config";

export default (path, state) => {
  const merged = (path.hub.file.metadata.config = Object.assign({}, config, state.opts));
  const lib = merged.requireImportSource;
  if (lib) {
    const comments = path.hub.file.ast.comments;
    let process = false;
    for (let i = 0; i < comments.length; i++) {
      const comment = comments[i];
      const pieces = comment.value.split("@jsxImportSource");
      if (pieces.length === 2 && pieces[1].trim() === lib) {
        process = true;
        break;
      }
    }
    if (!process) {
      state.skip = true;
      return;
    }
  }
};
```

Two responsibilities:

### 1. Merge config (S:4)

```js
const merged = (path.hub.file.metadata.config = Object.assign({}, config, state.opts));
```

- `path.hub.file.metadata.config` — Babel'овская **per-file metadata storage**.
- `Object.assign({}, config, state.opts)` — merge defaults + user options.
- Stored as `merged` (для local use) AND on file metadata (для downstream visitor handlers).

Effectively makes config global для current file's transformation.

### 2. `requireImportSource` filter (S:5-21)

If config has `requireImportSource: "solid-js"` (e.g.), check file для **`// @jsxImportSource solid-js`** pragma comment.

Scans `path.hub.file.ast.comments` (all comments в file):
- Split на "@jsxImportSource". If 2 parts → second part should be lib name.

Если comment не найден → `state.skip = true; return`.

`state.skip` checked в postprocess (если skip — пропустить). И likely в transformJSX (skip element visits).

**Use case**: multi-renderer codebases. Files marked для разных JSX runtimes (React vs Solid vs Vue). This plugin transforms только files с matching pragma.

---

## 22.7. `postprocess.js` — post-walk cleanup (45 строк)

```js
export default (path, state) => {
  if (state.skip) return;

  if (path.scope.data.events) {
    path.node.body.push(
      t.expressionStatement(
        t.callExpression(
          registerImportMethod(path, "delegateEvents", getRendererConfig(path, "dom").moduleName),
          [t.arrayExpression(Array.from(path.scope.data.events).map(e => t.stringLiteral(e)))]
        )
      )
    );
  }
  if (path.scope.data.templates?.length) {
    if (path.hub.file.metadata.config.validate) {
      for (const template of path.scope.data.templates) {
        const html = template.templateWithClosingTags;
        if (typeof html === "string") {
          const result = isInvalidMarkup(html);
          if (result) {
            console.warn(message, ...);
          }
        }
      }
    }
    let domTemplates = path.scope.data.templates.filter(temp => temp.renderer === "dom");
    let ssrTemplates = path.scope.data.templates.filter(temp => temp.renderer === "ssr");
    domTemplates.length > 0 && appendTemplatesDOM(path, domTemplates);
    ssrTemplates.length > 0 && appendTemplatesSSR(path, ssrTemplates);
  }
};
```

Two responsibilities:

### 1. Append `delegateEvents([...])` call (S:11-20)

Если в файле есть delegated events (collected в `path.scope.data.events` Set during transformJSX):

```js
path.node.body.push(
  t.expressionStatement(
    t.callExpression(
      registerImportMethod(path, "delegateEvents", "dom"),
      [t.arrayExpression(Array.from(events).map(e => t.stringLiteral(e)))]
    )
  )
);
```

Generates:
```js
import { delegateEvents } from "solid-js/web";
// ... все user code ...
delegateEvents(["click", "input"]);  // ← at bottom of file
```

**Module-level call**. After all JSX transformed, registers document-level listeners once per file.

`registerImportMethod` — utility (см. Часть 23) which adds import to top of file AND returns identifier для use.

### 2. Validate + append templates (S:21-44)

`path.scope.data.templates` — array of templates collected during transformJSX (см. Часть 25).

**Validation** (if config.validate=true): for each template, parse HTML in mock environment, compare result. If browser-rendered HTML differs from source HTML → `console.warn` (malformed markup like `<div><p></div></p>`).

**Append templates** to file body:
- `appendTemplatesDOM` (для DOM target): adds top-level `const _tmpl$ = template("<html>...</html>")` declarations.
- `appendTemplatesSSR` (для SSR target): adds equivalent for SSR.

Generates:
```js
import { template } from "solid-js/web";
const _tmpl$ = template(`<div class="card"><span></span></div>`);
const _tmpl$2 = template(`<button></button>`);
// ... rest of file ...
```

**Templates are hoisted to module top** — created once on module load, reused on every clone.

---

## 22.8. `shared/fragment.js` (19 строк)

```js
import { transformChildren } from "./component.js";

export default function transformFragmentChildren(path, results) {
  // remove comments
  const filteredChildren = path.node.children.filter(
    child => child.type !== "JSXExpressionContainer" || child.expression.type !== "JSXEmptyExpression"
  );
  if (filteredChildren.length === 1 && filteredChildren[0].type === "JSXExpressionContainer") {
    results.exprs.push(filteredChildren[0].expression);
  } else {
    results.exprs.push(...transformChildren(path));
  }
}
```

19 строк. Handles `<>...</>` fragments.

### Logic

1. **Filter empty comment expressions**: `{/* */}` becomes JSXExpressionContainer with JSXEmptyExpression. Remove them.

2. **If single expression child** (`<>{stuff}</>`): unwrap, use directly.

3. **Else**: transform children через `transformChildren` (см. Часть 24).

`results.exprs` — accumulator array passed by caller. Compiled expressions push'аются туда.

Fragments **не имеют** wrapping element. They just emit `[expr1, expr2, ...]` array (which insertExpression handles специально).

---

## 22.9. Pipeline overview

Когда Babel transforms file:

```
1. Parse JSX → AST
2. Babel visitor enters Program
3. preprocess(Program):
   - Merge config defaults + user opts.
   - Check requireImportSource. If mismatch → skip.
4. Babel walks AST:
   - For each JSXElement / JSXFragment encountered:
     - transformJSX(path, state) called.
     - Heavy transformation (DOM template + assign cascade).
     - Replaces JSX node с compiled JS.
5. Babel exits Program → postprocess(Program):
   - Validate templates (if enabled).
   - Append generated artifacts: 
     - delegateEvents([...]) call.
     - Template constants (const _tmpl$ = ...).
6. Babel outputs final code.
```

Key state collected during step 4:
- `path.scope.data.events` — Set of event names used (для delegateEvents).
- `path.scope.data.templates` — Array of templates created (для hoisting).
- `path.scope.data.imports` — Imports added (для top-of-file imports).

---

## 22.10. Сравнение с Flint

Flint имеет `@flint/jsx-compiler` package. Архитектурно похоже:
- Babel plugin (или SWC equivalent).
- visitor over JSXElement/JSXFragment.
- Outputs DOM-creating code.

Но есть отличия:
- Flint compiler tightly coupled к Flint runtime — нет `generate: "dom" | "ssr" | "universal"` mode.
- Flint компилятор использует SWC, не Babel — другой AST library.
- Flint не имеет `requireImportSource` filter pattern.
- Flint не имеет separate `delegateEvents` collection pattern (мы не делаем delegation).

**Что можно взять из dom-expressions подхода**:
- Multi-target design (`generate` option) — useful когда добавим SSR.
- `staticMarker: "@once"` comment hint — escape hatch для performance-critical code.
- `wrapConditionals` toggle — для opt-in/opt-out.
- Validation step через mock browser — catches malformed templates.

---

## Что нужно запомнить из Части 22

1. **Babel plugin = entry + visitor + config**. inherits `@babel/plugin-syntax-jsx` (parser support). Visits `JSXElement`, `JSXFragment`, and `Program.{enter,exit}`.

2. **`generate: "dom" | "ssr" | "universal"`** — three targets. Different output. Same source JSX.

3. **`moduleName`** = import source. JSX runtime functions (`template`, `insert`, `effect`) imported from there.

4. **Per-file config merge** в preprocess: `Object.assign({}, defaults, state.opts)`. Stored на `path.hub.file.metadata.config` для access из других visitors.

5. **`requireImportSource: "lib"`** + file pragma `// @jsxImportSource lib` — opt-in mechanism для multi-renderer codebases.

6. **`state.skip`** flag — preprocess может пропустить файл. postprocess respects.

7. **`path.scope.data`** — Babel'овский per-file scope storage. Collects events, templates, imports during walk.

8. **postprocess appends to file body**:
   - `delegateEvents([...])` call (если events used).
   - Template constants `const _tmpl$ = template(...)` (hoisted).

9. **Validation step** — mock browser parses HTML, compares. Warns about malformed markup. Catches `<div><p></div></p>` type bugs.

10. **VoidElements** — 16 self-closing HTML elements (br, img, input, etc.). Compiler не emits closing tag для них.

11. **Fragments emit `[exprs]` array**. No wrapping element. insertExpression handles array case.

12. **Pipeline**: parse → preprocess → walk + transform → postprocess (append) → output.

13. **Key markers**: `@once` (skip reactivity), `@jsxImportSource lib` (file pragma).

14. **Flint gap**: no multi-target generate mode, no @once marker, no markup validation, no requireImportSource pragma.
