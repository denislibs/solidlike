/**
 * Compile-time emitted templates are hoisted to module top via `_$template`.
 * Lazily builds a `<template>` element on first call, then clones on every
 * subsequent call. Mirrors Solid's `template()` (dom-expressions/client.js:67)
 * with its key property: unused templates cost zero startup.
 *
 * The HTML string passed here originates from the compiler's static analysis
 * of JSX — it is never user-input, so the standard `<template>.innerHTML`
 * parse path is appropriate and safe.
 */
export function _$template(htmlSource: string, isSVG?: boolean): () => Element {
  let node: Element | null = null;
  return function clone(): Element {
    if (!node) {
      const tpl = document.createElement('template');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (tpl as any).innerHTML = htmlSource;
      node = (isSVG
        ? (tpl.content.firstChild as Element).firstChild
        : tpl.content.firstChild) as Element;
    }
    return node.cloneNode(true) as Element;
  };
}
