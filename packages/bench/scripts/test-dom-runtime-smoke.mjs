import { Window } from 'happy-dom';
const w = new Window({ url: 'http://localhost/' });
globalThis.document = w.document;
globalThis.window = w;
globalThis.Node = w.Node;
globalThis.Element = w.Element;
globalThis.HTMLElement = w.HTMLElement;
globalThis.MutationObserver = w.MutationObserver;
globalThis.customElements = w.customElements;

const rt = await import('/Users/denisurevic/Documents/framework-frontend/packages/dom-runtime/dist/index.js');
const { signal } = await import('/Users/denisurevic/Documents/framework-frontend/packages/core/dist/index.js');

// Compiled equivalent of: <div class={cls}>{count}</div>
const _tmpl = rt._$template('<div><!></div>');
const count = signal(0);
const cls = signal('a');

const el = (() => {
  const _el = _tmpl();
  const _el1 = _el.firstChild;
  rt._$effect(() => rt._$className(_el, cls));
  rt._$insert(_el, count, _el1);
  return _el;
})();

document.body.appendChild(el);

await Promise.resolve(); await Promise.resolve();
console.log('mount:           ', el.outerHTML);

count.value = 5;
await Promise.resolve(); await Promise.resolve();
console.log('after count=5:   ', el.outerHTML);

cls.value = 'highlighted';
await Promise.resolve(); await Promise.resolve();
console.log('after cls change:', el.outerHTML);

// Identity check: same node
const sameEl = document.body.firstChild;
console.log('still same node: ', sameEl === el);
