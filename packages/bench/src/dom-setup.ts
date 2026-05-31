// Wire happy-dom globals BEFORE importing @flint/core so the framework's
// internal Custom-Element / Document references resolve to the dom polyfill.
import { Window } from 'happy-dom';

const window = new Window({
  url: 'http://localhost/',
  settings: { disableJavaScriptEvaluation: false },
});

(globalThis as any).window = window;
(globalThis as any).document = window.document;
(globalThis as any).HTMLElement = window.HTMLElement;
(globalThis as any).customElements = window.customElements;
(globalThis as any).Node = window.Node;
(globalThis as any).Element = window.Element;
(globalThis as any).MutationObserver = window.MutationObserver;
(globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) =>
  setTimeout(() => cb(performance.now()), 16) as unknown as number;
(globalThis as any).cancelAnimationFrame = (id: number) => clearTimeout(id);
(globalThis as any).CSSStyleSheet = (window as any).CSSStyleSheet;

export function freshHost(): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return host;
}

export function cleanup(): void {
  document.body.replaceChildren();
}
