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
 * The HTML string passed here originates from the compiler's static analysis
 * of JSX — never user input, so `<template>.innerHTML` is the right parse path.
 */
export function _$template(htmlSource: string, isSVG?: boolean): () => Element {
  let node: Element | null = null;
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
    return node.cloneNode(true) as Element;
  };
}
