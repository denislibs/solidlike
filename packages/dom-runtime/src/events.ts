/**
 * Event delegation — Solid-style.
 *
 * For "hot" event types (`click`, `input`, `keydown`, …) the compiler emits
 * `_$on(el, 'click', fn, true)` which stores `el.$$click = fn` instead of
 * calling `addEventListener`. Once per module, the compiler also emits
 * `_$delegateEvents(['click', 'input', ...])` which registers ONE
 * document-level listener per event type. That listener walks up from
 * `e.target` and invokes any `$$<event>` handler it finds along the
 * way — simulating per-element listeners with O(1) cost regardless of
 * how many handlers exist across the page.
 *
 * Wins: lists with N item-level handlers go from N listeners to 1.
 * Particularly noticeable on virtualised tables, big todo lists, etc.
 *
 * Non-delegated path: pass `delegate=false` (or omit) and we fall back to
 * `addEventListener` — used for events that don't bubble (`focus`, `blur`,
 * `scroll` on non-window targets) or that need capture phase.
 *
 * **[handler, data] tuple form**: `_$on(el, 'click', [fn, data], true)`
 * stores `el.$$click = fn` AND `el.$$clickData = data`. The dispatcher
 * passes data as the first arg: `fn.call(el, data, event)`. Saves an
 * allocation per row when handlers in lists need to close over per-item
 * state — instead of `() => onSelect(item.id)` (new arrow per render),
 * you pass `[onSelect, item.id]` (stable array, no closure).
 *
 * Adapted from dom-expressions/client.js (MIT — Ryan Carniato).
 */

/** Set of event names currently registered with delegation on the document. */
const DELEGATED = '__$flintDelegated';
type DocWithRegistry = Document & { [DELEGATED]?: Set<string> };

function eventHandler(this: Document, e: Event): void {
  const type = e.type;
  const key = `$$${type}`;
  const dataKey = `${key}Data`;
  let node: (Node & { [k: string]: unknown }) | null = e.target as Node & {
    [k: string]: unknown;
  };
  // Re-target so handlers see e.currentTarget as the node they were attached to.
  const origCurrent = Object.getOwnPropertyDescriptor(e, 'currentTarget');
  Object.defineProperty(e, 'currentTarget', {
    configurable: true,
    get() { return node || document; },
  });

  while (node) {
    const handler = node[key];
    if (handler && !(node as { disabled?: boolean }).disabled) {
      try {
        // [handler, data] tuple form: handler.call(el, data, event).
        // Plain function form: handler.call(el, event).
        const data = node[dataKey];
        if (data !== undefined) {
          (handler as (data: unknown, ev: Event) => void).call(node, data, e);
        } else {
          (handler as (ev: Event) => void).call(node, e);
        }
      } catch (err) {
        // Don't let one bad handler stop the bubble — log and continue.
        if (typeof console !== 'undefined') console.error(err);
      }
      if (e.cancelBubble) break;
    }
    node = node.parentNode as (Node & { [k: string]: unknown }) | null;
  }

  // Restore original currentTarget descriptor (if any) so reuses of `e`
  // outside our delegation don't carry our retarget.
  if (origCurrent) Object.defineProperty(e, 'currentTarget', origCurrent);
}

/**
 * Register document-level listeners for each event name. Idempotent — names
 * already registered are skipped, so the compiler can safely call this
 * once per module (or even once per template) without worrying about
 * accumulating duplicates.
 */
export function _$delegateEvents(eventNames: string[]): void {
  const doc = document as DocWithRegistry;
  const registry = doc[DELEGATED] ?? (doc[DELEGATED] = new Set());
  for (const name of eventNames) {
    if (registry.has(name)) continue;
    registry.add(name);
    doc.addEventListener(name, eventHandler);
  }
}

/**
 * Attach an event handler. With `delegate=true`, stores it on the element
 * as `el.$$<name>` so the document-level dispatcher (set up by
 * `_$delegateEvents`) routes events of that type into it. Without
 * delegation (the default), falls through to `addEventListener` — used for
 * non-bubbling events (`focus`, `blur`) or capture-phase listeners.
 */
export function _$on(
  el: Element,
  name: string,
  handler: EventListenerOrEventListenerObject | [(data: unknown, ev: Event) => void, unknown],
  delegateOrOptions?: boolean | AddEventListenerOptions,
): void {
  if (delegateOrOptions === true) {
    const slot = el as Element & Record<string, unknown>;
    if (Array.isArray(handler)) {
      slot[`$$${name}`] = handler[0];
      slot[`$$${name}Data`] = handler[1];
    } else {
      slot[`$$${name}`] = handler;
      // Clear any stale Data slot from a previous tuple binding on the same el.
      delete slot[`$$${name}Data`];
    }
    return;
  }
  // Non-delegated: addEventListener can't natively pass extra data, so we
  // synthesise a wrapper for the tuple form. Stable enough — fn identity
  // mostly matters for delegation (slot replacement); listeners are
  // tracked by reference for removal which the wrapper interferes with
  // anyway. Document tuple-form is delegated-only if removal matters.
  const fn = Array.isArray(handler)
    ? ((ev: Event) => (handler[0] as (d: unknown, e: Event) => void).call(el, handler[1], ev)) as EventListener
    : (handler as EventListenerOrEventListenerObject);
  el.addEventListener(name, fn, delegateOrOptions);
}
