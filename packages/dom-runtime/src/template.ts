/**
 * Compile-time emitted templates are hoisted to module top via `_$template`.
 * Lazily builds a `<template>` element on first call, then clones on every
 * subsequent call. Mirrors Solid's `template()` (dom-expressions/client.js:67)
 * with its key property: unused templates cost zero startup.
 *
 * SVG handling: standalone SVG markup (`<circle/>`) parsed via plain template
 * `innerHTML` would land in the HTML namespace (broken). We wrap in `<svg>`
 * before parsing, then drill into `firstChild.firstChild` to extract the
 * real root.
 *
 * Custom Element handling: `<template>.content` lives in a separate inert
 * document where CEs are NOT upgraded. `cloneNode(true)` returns a clone
 * that's also un-upgraded — its constructor fires only on first insertion
 * into the main document. That ordering breaks attribute → field bindings:
 * the compiler emits `_$effect(() => el.text = ...)` which runs *before*
 * insertion, writes to a plain property on the un-upgraded element, and
 * gets clobbered when the CE constructor finally runs and replaces `text`
 * with its input signal.
 *
 * Fix: detect CEs in the template HTML at template-build time and use
 * `document.importNode(node, true)` instead — importNode crosses the
 * document boundary and triggers upgrade *at clone time*, so subsequent
 * prop writes hit the upgraded signal fields directly via
 * `__setFromAttr`. Slight perf cost vs cloneNode but only paid where CEs
 * actually appear.
 *
 * The HTML string passed here originates from the compiler's static analysis
 * of JSX — never user input, so `<template>.innerHTML` is the right parse path.
 */
export function _$template(htmlSource: string, isSVG?: boolean): () => Element {
  let node: Element | null = null;
  // Probe once: does the template HTML contain any dashed (custom) tag?
  // The check is intentionally crude (regex) — false positives only cost a
  // marginally slower clone path; false negatives would re-introduce the
  // upgrade-order bug above. Comment markers `<!>` never match.
  const hasCustomElement = /<[a-z][a-z0-9]*-[a-z0-9-]*/i.test(htmlSource);
  return function clone(): Element {
    if (!node) {
      const tpl = document.createElement('template');
      const text = isSVG ? `<svg>${htmlSource}</svg>` : htmlSource;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (tpl as any).innerHTML = text;
      node = (isSVG
        ? (tpl.content.firstChild as Element).firstChild
        : tpl.content.firstChild) as Element;
    }
    return hasCustomElement
      ? (document.importNode(node, true) as Element)
      : (node.cloneNode(true) as Element);
  };
}
