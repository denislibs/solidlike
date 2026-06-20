# Часть 19. `dom-expressions/client.js` Part 2 — Props, Attributes, Events, Styles

Файл: `references/dom-expressions/packages/dom-expressions/src/client.js` (635 строк). Часть 2 покрывает вторую половину — установка properties/attributes, event handling (delegated и direct), classList/style management, `spread` for объединения всего.

В Часть 18 мы видели как DOM создаётся и manipulated. Теперь — как **JSX props превращаются** в actual DOM state.

---

## 19.1. Общая картина

Компилятор JSX `<div class={x()} onClick={handler}>` транслируется в:
```js
const _el = _tmpl$();
effect(() => className(_el, x()));
addEventListener(_el, "click", handler, true);  // delegated
```

dom-expressions предоставляет **много** helper functions:
- **Primitive setters**: `setProperty`, `setAttribute`, `setAttributeNS`, `setBoolAttribute`, `className`, `setStyleProperty`.
- **Event handling**: `addEventListener`, `delegateEvents`, `clearDelegatedEvents`, internal `eventHandler`.
- **Composite**: `classList`, `style`.
- **Spread**: `spread`, `assign`, `assignProp`, `dynamicProperty`.
- **Helper**: `use`.

Компилятор знает какой helper использовать для каждой ситуации (через таблицы `Properties`, `Aliases`, etc — Часть 21).

---

## 19.2. Primitive setters (S:108-134)

### `setProperty(node, name, value)` (S:108-111)

```js
export function setProperty(node, name, value) {
  if (isHydrating(node)) return;
  node[name] = value;
}
```

Direct property assignment. Hydration guard.

Used для **DOM properties** (не attributes) — `node.value`, `node.checked`, `node.selected`, etc.

### `setAttribute(node, name, value)` (S:113-117)

```js
export function setAttribute(node, name, value) {
  if (isHydrating(node)) return;
  if (value == null) node.removeAttribute(name);
  else node.setAttribute(name, value);
}
```

Standard attribute setter. **`value == null`** (null OR undefined) → remove.

### `setAttributeNS(node, namespace, name, value)` (S:119-123)

```js
export function setAttributeNS(node, namespace, name, value) {
  if (isHydrating(node)) return;
  if (value == null) node.removeAttributeNS(namespace, name);
  else node.setAttributeNS(namespace, name, value);
}
```

Namespaced attribute — SVG (`xlink:href`), MathML.

### `setBoolAttribute(node, name, value)` (S:125-128)

```js
export function setBoolAttribute(node, name, value) {
  if (isHydrating(node)) return;
  value ? node.setAttribute(name, "") : node.removeAttribute(name);
}
```

Boolean attribute (HTML semantics):
- truthy → `setAttribute(name, "")` (empty string presence).
- falsy → `removeAttribute(name)`.

Used для `disabled`, `checked`, `hidden`, etc.

### `className(node, value)` (S:130-134)

```js
export function className(node, value) {
  if (isHydrating(node)) return;
  if (value == null) node.removeAttribute("class");
  else node.className = value;
}
```

Special-cased class setter. `null` → remove attribute. Else → set property (`.className`).

Property assignment faster than `setAttribute("class", ...)` для most browsers.

---

## 19.3. `setStyleProperty(node, name, value)` (S:190-192)

```js
export function setStyleProperty(node, name, value) {
  value != null ? node.style.setProperty(name, value) : node.style.removeProperty(name);
}
```

Direct style property setter:
- value present → `style.setProperty` (supports `--custom-properties`).
- null → `style.removeProperty`.

Used by compiler для inline style updates.

---

## 19.4. Composite: `classList(node, value, prev)` (S:148-166)

```js
export function classList(node, value, prev = {}) {
  const classKeys = Object.keys(value || {}),
    prevKeys = Object.keys(prev);
  let i, len;
  for (i = 0, len = prevKeys.length; i < len; i++) {
    const key = prevKeys[i];
    if (!key || key === "undefined" || value[key]) continue;
    toggleClassKey(node, key, false);
    delete prev[key];
  }
  for (i = 0, len = classKeys.length; i < len; i++) {
    const key = classKeys[i],
      classValue = !!value[key];
    if (!key || key === "undefined" || prev[key] === classValue || !classValue) continue;
    toggleClassKey(node, key, true);
    prev[key] = classValue;
  }
  return prev;
}
```

**Reactive class toggling**. Source JSX:
```tsx
<div classList={{ active: isActive(), disabled: isDisabled() }} />
```

Compiler emits `effect(() => prev = classList(_el, { active: isActive(), disabled: isDisabled() }, prev))`.

### Algorithm

`prev` — previous values object (caller maintains). State for diff.

**First loop — remove**: for each previous key:
- Skip empty/undefined keys.
- If new value has it truthy → skip (still wanted).
- Else → `toggleClassKey(node, key, false)` (remove from classList) + `delete prev[key]`.

**Second loop — add/update**: for each new key:
- Skip empty/undefined keys.
- Skip if `prev[key] === classValue` (no change).
- Skip if `!classValue` (was already removed in first loop or never added).
- Else → `toggleClassKey(node, key, true)` (add).

Return `prev` — caller stores for next call.

### `toggleClassKey(node, key, value)` (S:338-342)

```js
function toggleClassKey(node, key, value) {
  const classNames = key.trim().split(/\s+/);
  for (let i = 0, nameLen = classNames.length; i < nameLen; i++)
    node.classList.toggle(classNames[i], value);
}
```

`key` может быть "foo bar baz" — split on whitespace, toggle each. Это позволяет writing `classList={{ "foo bar": true }}`.

`node.classList.toggle(name, force)` — second arg explicit force (add if true, remove if false).

---

## 19.5. Composite: `style(node, value, prev)` (S:168-188)

```js
export function style(node, value, prev) {
  if (!value) return prev ? setAttribute(node, "style") : value;
  const nodeStyle = node.style;
  if (typeof value === "string") return (nodeStyle.cssText = value);
  typeof prev === "string" && (nodeStyle.cssText = prev = undefined);
  prev || (prev = {});
  value || (value = {});
  let v, s;
  for (s in prev) {
    value[s] == null && nodeStyle.removeProperty(s);
    delete prev[s];
  }
  for (s in value) {
    v = value[s];
    if (v !== prev[s]) {
      nodeStyle.setProperty(s, v);
      prev[s] = v;
    }
  }
  return prev;
}
```

**Style management**.

Multiple input modes:
- **Falsy `value`** → если был prev → remove `style` attribute. Return value.
- **String `value`** → `nodeStyle.cssText = value` — set whole inline style.
- **Object `value`**:
  - Если prev was string → reset cssText (clear all old styles).
  - Diff old/new objects:
    - For each prev key: if not in new → removeProperty.
    - For each new key: if differs from prev → setProperty.

Return updated `prev` object.

**Why `cssText` reset когда prev was string**? Because we can't selectively remove individual properties from cssText assignment. Reset, then re-apply object properties.

---

## 19.6. Event handling

### `delegateEvents(eventNames, document)` (S:90-99)

```js
export function delegateEvents(eventNames, document = window.document) {
  const e = document[$$EVENTS] || (document[$$EVENTS] = new Set());
  for (let i = 0, l = eventNames.length; i < l; i++) {
    const name = eventNames[i];
    if (!e.has(name)) {
      e.add(name);
      document.addEventListener(name, eventHandler);
    }
  }
}
```

**Register single document-level listeners** for given event names.

`document[$$EVENTS]` = Set of registered event names.

For each name:
- If not in Set → add to Set + addEventListener to document с **`eventHandler`** (internal dispatcher).

Это **event delegation** — instead of attaching listener to каждый DOM node, attach один listener to document. Events bubble naturally до document, then `eventHandler` dispatches based on `e.target` walk.

### `clearDelegatedEvents(document)` (S:101-106)

```js
export function clearDelegatedEvents(document = window.document) {
  if (document[$$EVENTS]) {
    for (let name of document[$$EVENTS].keys()) document.removeEventListener(name, eventHandler);
    delete document[$$EVENTS];
  }
}
```

Reverse — remove all delegated listeners. Used при teardown.

### `addEventListener(node, name, handler, delegate)` (S:136-146)

```js
export function addEventListener(node, name, handler, delegate) {
  if (delegate) {
    if (Array.isArray(handler)) {
      node[`$$${name}`] = handler[0];
      node[`$$${name}Data`] = handler[1];
    } else node[`$$${name}`] = handler;
  } else if (Array.isArray(handler)) {
    const handlerFn = handler[0];
    node.addEventListener(name, (handler[0] = e => handlerFn.call(node, handler[1], e)));
  } else node.addEventListener(name, handler, typeof handler !== "function" && handler);
}
```

**Three modes**:

1. **Delegated**: attach handler **as property** on node (`node.$$click = handler`). `eventHandler` will lookup this property when event bubbles up.
   - If `handler` is `[fn, data]` array → store fn в `$$click`, data в `$$clickData`.

2. **Non-delegated array form** (`onClick={[handler, data]}` syntax): wrap handler — first call replaces handler[0] с wrapped version that passes data. Subsequent calls use cached wrapped version.

3. **Non-delegated function**: direct `addEventListener`. Third arg `typeof handler !== "function" && handler` — pass options object if handler not function (legacy support).

### `eventHandler(e)` — internal dispatcher (S:396-459)

```js
function eventHandler(e) {
  if (sharedConfig.registry && sharedConfig.events) {
    if (sharedConfig.events.find(([el, ev]) => ev === e)) return;
  }

  let node = e.target;
  const key = `$$${e.type}`;
  const oriTarget = e.target;
  const oriCurrentTarget = e.currentTarget;
  const retarget = value =>
    Object.defineProperty(e, "target", { configurable: true, value });
  const handleNode = () => {
    const handler = node[key];
    if (handler && !node.disabled) {
      const data = node[`${key}Data`];
      data !== undefined ? handler.call(node, data, e) : handler.call(node, e);
      if (e.cancelBubble) return;
    }
    node.host && typeof node.host !== "string" && !node.host._$host && node.contains(e.target) && retarget(node.host);
    return true;
  };
  const walkUpTree = () => {
    while (handleNode() && (node = node._$host || node.parentNode || node.host));
  };

  Object.defineProperty(e, "currentTarget", { configurable: true, get() { return node || document; } });
  
  if (sharedConfig.registry && !sharedConfig.done) sharedConfig.done = _$HY.done = true;

  if (e.composedPath) {
    const path = e.composedPath();
    retarget(path[0]);
    for (let i = 0; i < path.length - 2; i++) {
      node = path[i];
      if (!handleNode()) break;
      if (node._$host) {
        node = node._$host;
        walkUpTree();
        break;
      }
      if (node.parentNode === oriCurrentTarget) {
        break;
      }
    }
  } else walkUpTree();
  
  retarget(oriTarget);
}
```

**Самая сложная функция в client.js**. Реализует custom event bubbling для delegated events. Реальные events bubble naturally, но Solid hijacks для custom semantics (data, portals, shadow DOM).

### Step by step

**Hydration replay guard** (S:397-399): if hydrating and this event already in replay queue — skip (avoid double-handling).

**Setup** (S:401-409):
- `node = e.target` — start node.
- `key = $$${e.type}` — property name to look for (`$$click`).
- `oriTarget`, `oriCurrentTarget` — save originals.
- `retarget(value)` — redefine `e.target` (used когда crossing Portal boundary).

**`handleNode()` closure** (S:410-423):
- Look up `node[key]` handler.
- If handler exists AND node not disabled:
  - Look up `node[key + "Data"]` data.
  - Call handler — с data + event если data present, else just event.
  - **Return early если `e.cancelBubble`** (handler called `stopPropagation`).
- **Shadow DOM retarget**: если node has `host` (shadow root parent) AND not Portal host AND contains target — retarget to host.
- Return true (continue walking).

**`walkUpTree()` closure** (S:424-426):
- Loop: `handleNode()` truthy → next node = `_$host || parentNode || host`.

**`_$host` property** — Portal magic. Portal container sets `_$host = marker.parentNode` (Часть 14). This allows events to bubble "through" portal to logical parent, not DOM parent.

**Currently currentTarget override** (S:429-434):
- `e.currentTarget` getter returns current `node` (walked).
- This simulates React-style currentTarget semantics where it points to handler's element.

**Hydration cancellation** (S:436):
- First event → assume hydration done (user interaction means we're past initial mount).

**Composed path branch** (S:438-454):
- Modern browsers: `e.composedPath()` returns full event path including across shadow boundaries.
- Walk path:
  - At each node — try `handleNode()`.
  - If `node._$host` — Portal! Switch to host, walk up from there. Break composedPath loop.
  - Stop at original currentTarget's parent (don't bubble above delegation root).

**Fallback** (S:456): older browsers — `walkUpTree`.

**Cleanup** (S:458): restore `e.target` to original (Portal/Shadow may have modified it).

---

## 19.7. `runHydrationEvents()` (S:308-327)

```js
export function runHydrationEvents() {
  if (sharedConfig.events && !sharedConfig.events.queued) {
    queueMicrotask(() => {
      const { completed, events } = sharedConfig;
      if (!events) return;
      events.queued = false;
      while (events.length) {
        const [el, e] = events[0];
        if (!completed.has(el)) return;
        events.shift();
        eventHandler(e);
      }
      if (sharedConfig.done) {
        sharedConfig.events = _$HY.events = null;
        sharedConfig.completed = _$HY.completed = null;
      }
    });
    sharedConfig.events.queued = true;
  }
}
```

**Replay events that fired during hydration**.

Server-rendered HTML может get user interaction до того как hydration finishes. Server-side script captures these в `_$HY.events`. After hydration mounts handlers — `runHydrationEvents` replays them.

Logic:
- Microtask scheduled.
- For each queued event `[el, e]`:
  - Check `completed.has(el)` — was this element hydrated yet? Если нет → return (wait, will be called again).
  - Если да → shift from queue + `eventHandler(e)` replay.
- When done — clear references.

**Idempotent через `queued` flag** — multiple calls coalesce to one microtask.

---

## 19.8. `spread(node, props, isSVG, skipChildren)` (S:194-202)

```js
export function spread(node, props = {}, isSVG, skipChildren) {
  const prevProps = {};
  if (!skipChildren) {
    effect(() => (prevProps.children = insertExpression(node, props.children, prevProps.children)));
  }
  effect(() => typeof props.ref === "function" && use(props.ref, node));
  effect(() => assign(node, props, isSVG, true, prevProps, true));
  return prevProps;
}
```

**Mass-attribute setter**. Used by JSX `<div {...spreadProps} />`.

Three effects:
1. **Children effect**: insertExpression children — reactive insertion.
2. **Ref effect**: если `props.ref` is function — call with node (via `use`).
3. **Assign effect**: `assign(node, props, ...)` — set все attributes.

`prevProps` — state object, shared across effect re-runs.

Three separate effects — независимый tracking. Children changes don't re-run assign и vice versa.

---

## 19.9. `assign(node, props, isSVG, skipChildren, prevProps, skipRef)` (S:225-241)

```js
export function assign(node, props, isSVG, skipChildren, prevProps = {}, skipRef = false) {
  props || (props = {});
  for (const prop in prevProps) {
    if (!(prop in props)) {
      if (prop === "children") continue;
      prevProps[prop] = assignProp(node, prop, null, prevProps[prop], isSVG, skipRef, props);
    }
  }
  for (const prop in props) {
    if (prop === "children") {
      if (!skipChildren) insertExpression(node, props.children);
      continue;
    }
    const value = props[prop];
    prevProps[prop] = assignProp(node, prop, value, prevProps[prop], isSVG, skipRef, props);
  }
}
```

Walk both old и new props.

**First loop — remove**: for each old prop not in new → assignProp с `null` value (removes attribute).

**Second loop — set**: for each new prop:
- `children` → insertExpression (if not skipped).
- Else → assignProp with current value.

`prevProps[prop] = ...` — track current value for next diff.

---

## 19.10. `assignProp(node, prop, value, prev, isSVG, skipRef, props)` (S:344-394)

**The big one**. 50 строк logic для всех types of props.

```js
function assignProp(node, prop, value, prev, isSVG, skipRef, props) {
  let isCE, isProp, isChildProp, propAlias, forceProp;
  if (prop === "style") return style(node, value, prev);
  if (prop === "classList") return classList(node, value, prev);
  if (value === prev) return prev;
  if (prop === "ref") {
    if (!skipRef) value(node);
  } else if (prop.slice(0, 3) === "on:") {
    // direct event listener
  } else if (prop.slice(0, 10) === "oncapture:") {
    // capture event listener
  } else if (prop.slice(0, 2) === "on") {
    // delegated event or fallback
  } else if (prop.slice(0, 5) === "attr:") {
    setAttribute(node, prop.slice(5), value);
  } else if (prop.slice(0, 5) === "bool:") {
    setBoolAttribute(node, prop.slice(5), value);
  } else if (
    (forceProp = prop.slice(0, 5) === "prop:") ||
    (isChildProp = ChildProperties.has(prop)) ||
    (!isSVG && ((propAlias = getPropAlias(prop, node.tagName)) || (isProp = Properties.has(prop)))) ||
    (isCE = node.nodeName.includes("-") || "is" in props)
  ) {
    // property assignment
    if (forceProp) {
      prop = prop.slice(5);
      isProp = true;
    } else if (isHydrating(node)) return value;
    if (prop === "class" || prop === "className") className(node, value);
    else if (isCE && !isProp && !isChildProp) node[toPropertyName(prop)] = value;
    else node[propAlias || prop] = value;
  } else {
    // attribute fallback
    const ns = isSVG && prop.indexOf(":") > -1 && SVGNamespace[prop.split(":")[0]];
    if (ns) setAttributeNS(node, ns, prop, value);
    else setAttribute(node, Aliases[prop] || prop, value);
  }
  return value;
}
```

Cascade decision tree:

1. **`style` / `classList`** → composite setters (return prev tracking object).
2. **Identity check** → если value === prev, skip.
3. **`ref`** → call value(node) если not skip.

### Event handling branches

**`on:click`** (S:351-354) — direct event listener (no delegation):
```js
const e = prop.slice(3);
prev && node.removeEventListener(e, prev, ...);
value && node.addEventListener(e, value, ...);
```

**`oncapture:click`** (S:355-358) — capture-phase listener:
```js
const e = prop.slice(10);
prev && node.removeEventListener(e, prev, true);
value && node.addEventListener(e, value, true);
```

**`onClick`** (S:359-369) — auto-delegated если event в `DelegatedEvents` Set:
```js
const name = prop.slice(2).toLowerCase();
const delegate = DelegatedEvents.has(name);
if (!delegate && prev) {
  const h = Array.isArray(prev) ? prev[0] : prev;
  node.removeEventListener(name, h);
}
if (delegate || value) {
  addEventListener(node, name, value, delegate);
  delegate && delegateEvents([name]);
}
```

### Attribute/property override branches

**`attr:foo`** (S:370-371) — force as attribute.
**`bool:foo`** (S:372-373) — force as boolean attribute.

### Property assignment branch (S:374-387)

Complex condition matching:
- **`prop:foo`** → force as property (strip prefix).
- **ChildProperties.has(prop)** → known child property (textContent, innerHTML, etc).
- **getPropAlias(prop, tagName)** → tag-specific alias (e.g., `class` → `className`).
- **Properties.has(prop)** → known DOM property.
- **Custom element** (tag has `-` or `is` in props) → treat unknown props as properties.

If any match:
- `forceProp` → strip prefix.
- Hydration → skip but track.
- `class`/`className` → use `className(node, value)`.
- Custom element + not known property → camelCase'd property assignment.
- Else → direct property assignment using alias или original name.

### Attribute fallback (S:388-391)

Если ничего из выше не matched → attribute:
- SVG namespace check (e.g., `xlink:href` → ns = xlink namespace) → setAttributeNS.
- Иначе → setAttribute (с aliases lookup).

---

## 19.11. `dynamicProperty(props, key)` (S:204-213)

```js
export function dynamicProperty(props, key) {
  const src = props[key];
  Object.defineProperty(props, key, {
    get() {
      return src();
    },
    enumerable: true
  });
  return props;
}
```

**Reactive property wrapper**. Replaces `props[key]` (currently a function) с getter that calls it.

Used когда JSX compiler знает что value reactive — wraps в getter, so any read через `props.key` triggers function call (subscribe to deps).

---

## 19.12. `use(fn, element, arg)` (S:215-217)

```js
export function use(fn, element, arg) {
  return untrack(() => fn(element, arg));
}
```

3 строки. Call `fn(element, arg)` в untrack scope.

Used by `ref` handling и custom directives. Prevents accidental subscriptions during ref callback.

---

## 19.13. Сравнение с Flint

| Feature | Solid (dom-expressions) | Flint (dom-runtime) |
|---|---|---|
| `setProperty` / `setAttribute` etc | yes | yes (similar) |
| `className(node, value)` | yes | yes |
| `style(node, value, prev)` with diff | yes | yes |
| `classList(node, value, prev)` with diff | yes | yes |
| `addEventListener` с delegation | yes | partial — direct listeners |
| `delegateEvents` document-level | yes | **нет** |
| `eventHandler` walker | yes | **нет** |
| `_$host` Portal awareness | yes | **нет** (нет Portal) |
| `spread(node, props)` | yes | yes |
| `assign(node, props, ...)` cascade | yes | similar (smaller) |
| `assignProp` decision tree | yes | yes |
| Property aliases table | yes (Aliases, ChildProperties, Properties) | partial |
| Custom Element handling в assignProp | yes | yes |
| `dynamicProperty` getter wrap | yes | yes |
| `use(fn, el, arg)` | yes | similar |
| `runHydrationEvents` event replay | yes | **нет** |

**Главное отличие**: event delegation system. Solid использует delegated events для всех common events (click, input, change, etc.) — это даёт меньше DOM listeners (один per event type per document). У Flint pattern с direct listeners — это easier но меньше масштабируется.

---

## 19.14. Полный пример: JSX → compiled code

```tsx
function Counter() {
  const [count, setCount] = createSignal(0);
  return (
    <div class="counter" onClick={() => setCount(count() + 1)}>
      Count: {count()}
    </div>
  );
}
```

Compiles to roughly:
```js
const _tmpl$ = template(`<div class="counter">Count: </div>`);

function Counter() {
  const [count, setCount] = createSignal(0);
  const _el$ = _tmpl$();
  const _el$2 = _el$.firstChild;
  
  // event delegation
  _el$.$$click = () => setCount(count() + 1);
  
  // text insertion
  insert(_el$, () => count(), null);  // null = marker after text
  
  // global registration (at module level)
  delegateEvents(["click"]);
  
  return _el$;
}
```

When rendered:
- `_tmpl$()` clones template (cached).
- `_el$.$$click` set property (для delegation).
- `insert(_el$, () => count(), null)` — effect wrapping textContent updates.
- `delegateEvents(["click"])` (module-level) — ensures document has single click listener.

User clicks div:
1. Native click event fires on div, bubbles to document.
2. `eventHandler(e)` called.
3. Walks composedPath. At `_el$` finds `$$click` handler.
4. Calls it: `setCount(count() + 1)`.
5. count signal updates → effect re-runs → insertExpression updates DOM text.

---

## Что нужно запомнить из Части 19 (Part 2)

1. **Three categories setters**: primitive (setProperty, setAttribute, setBoolAttribute), composite (classList, style), spread (assign, assignProp).

2. **`classList(node, value, prev)`** — diff-based class toggling. `prev` объект maintained by caller.

3. **`style(node, value, prev)`** — supports string и object. Object: diff properties via setProperty/removeProperty.

4. **Event delegation = single document-level listener** per event type. `delegateEvents([name])` registers. Handlers stored as `node.$$click` property.

5. **`eventHandler(e)` walks composedPath** для bubbling. Supports Shadow DOM (`node.host`), Portal (`node._$host`), data attached events (`$$clickData`).

6. **`_$host` для Portal events** — bubble events through logical parent (not DOM parent). Critical для modals etc.

7. **`addEventListener(node, name, handler, delegate)` four modes**:
   - Delegate + array → store fn + data.
   - Delegate + fn → store fn.
   - Non-delegate + array → wrap handler.
   - Non-delegate + fn → direct addEventListener.

8. **`spread(node, props)` = 3 effects**: children (insertExpression), ref (use), assign (all props).

9. **`assignProp` cascade**: style/classList → ref → on:/oncapture: → on (delegated) → attr:/bool:/prop: prefixes → ChildProperties/getPropAlias/Properties/CustomElement → property assignment → attribute fallback.

10. **Prefixes summary**:
    - `on:click` = direct listener (no delegation).
    - `oncapture:click` = capture phase.
    - `onClick` = delegated (if in DelegatedEvents).
    - `attr:foo` = force attribute.
    - `bool:foo` = boolean attribute.
    - `prop:foo` = force property.

11. **Custom elements** detected by `nodeName.includes("-") || "is" in props`. Unknown props treated as properties (CE convention).

12. **`runHydrationEvents`** — replay events fired during hydration window. Microtask-batched, waits для elements to be hydrated before dispatching.

13. **Flint gap**: нет event delegation. Каждый JSX listener = direct addEventListener. Менее эффективно при большом числе nodes.
