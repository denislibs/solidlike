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

// Compiled equivalent of: <ul>{items().map(it => <li>{it.label}</li>)}</ul>
// (where items is a signal)
const _tmplUl = rt._$template('<ul></ul>');
const _tmplLi = rt._$template('<li><!></li>');

const items = signal([{id: 1, label: 'one'}, {id: 2, label: 'two'}, {id: 3, label: 'three'}]);

const mapped = rt._$mapArray(
  () => items.value,
  (it) => {
    const _el = _tmplLi();
    const _el1 = _el.firstChild;
    rt._$insert(_el, it.label, _el1);
    return _el;
  },
  (it) => it.id,
);

const root = (() => {
  const _el = _tmplUl();
  rt._$insert(_el, mapped);
  return _el;
})();

document.body.appendChild(root);
await Promise.resolve(); await Promise.resolve();
console.log('mount:');
console.log(root.outerHTML);

// Track identity of first <li>
const li1 = root.children[0];
console.log('\n--- reorder: [2,1,3] ---');
items.value = [items.value[1], items.value[0], items.value[2]];
await Promise.resolve(); await Promise.resolve();
console.log(root.outerHTML);
console.log('1st <li> identity preserved (now 2nd):', root.children[1] === li1);

console.log('\n--- add item 4 ---');
items.value = [...items.value, {id: 4, label: 'four'}];
await Promise.resolve(); await Promise.resolve();
console.log(root.outerHTML);

console.log('\n--- remove item 1 ---');
items.value = items.value.filter(it => it.id !== 1);
await Promise.resolve(); await Promise.resolve();
console.log(root.outerHTML);

console.log('\n--- clear all ---');
items.value = [];
await Promise.resolve(); await Promise.resolve();
console.log(root.outerHTML);
