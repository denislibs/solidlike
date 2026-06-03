/**
 * Per-listener event attachment. NOT delegated — we deliberately don't replicate
 * Solid's event delegation (`document._$DX_DELEGATE`). Shadow-DOM + portals
 * make delegation a footgun in our target environment.
 */
export function _$on(
  el: Element,
  name: string,
  handler: EventListenerOrEventListenerObject,
  options?: AddEventListenerOptions,
): void {
  el.addEventListener(name, handler, options);
}
