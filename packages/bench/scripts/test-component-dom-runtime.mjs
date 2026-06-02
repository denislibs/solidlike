import { Window } from 'happy-dom';
const w = new Window({ url: 'http://localhost/' });
globalThis.document = w.document;
globalThis.window = w;
globalThis.Node = w.Node;
globalThis.Element = w.Element;
globalThis.HTMLElement = w.HTMLElement;
globalThis.MutationObserver = w.MutationObserver;
globalThis.customElements = w.customElements;
globalThis.CSSStyleSheet = w.CSSStyleSheet;

const core = await import(
  '/Users/denisurevic/Documents/framework-frontend/packages/core/dist/index.js'
);
const rt = await import('/Users/denisurevic/Documents/framework-frontend/packages/dom-runtime/dist/index.js');

const { signal, FlintElement, bootstrap, ensureRegistered, getComponentConfig } = core;
const Component = core.Component;

const _tmpl = rt._$template('<div><button>+</button><span><!></span></div>');

class MyCounter extends FlintElement {
  count = signal(0);
  render() {
    const _el = _tmpl();
    const _el1 = _el.firstChild;             // <button>
    const _el2 = _el.firstChild.nextSibling; // <span>
    const _el3 = _el2.firstChild;             // marker comment in span
    rt._$on(_el1, 'click', () => { this.count.value++; });
    rt._$insert(_el2, this.count, _el3);
    return _el;
  }
}
// Manually apply decorator (decorators not supported in plain node)
const decorated = Component({ selector: 'my-counter', shadow: 'none' });
decorated(MyCounter, {kind: 'class', name: 'MyCounter', addInitializer: () => {}, metadata: null});

const host = document.createElement('div');
document.body.appendChild(host);
bootstrap(MyCounter, host);

await Promise.resolve(); await Promise.resolve();
console.log('mount:', host.innerHTML);

const el = document.querySelector('my-counter');
const btn = el.querySelector('button');

btn.click(); btn.click(); btn.click();
await Promise.resolve(); await Promise.resolve();
console.log('after 3 clicks:', host.innerHTML);
