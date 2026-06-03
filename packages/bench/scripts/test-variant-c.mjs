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

const { signal, FlintElement, bootstrap, input, Component } = core;

// User class with @Component
class GreetCard extends FlintElement {
  name = input('World');
  render() {
    return rt._$template('<p>Hello, <!></p>')();  // simplified: just static for test
  }
}
Component({ selector: 'greet-card', shadow: 'none' })(GreetCard, {
  kind: 'class', name: 'GreetCard', addInitializer: () => {}, metadata: null,
});

// Now use it via PascalCase JSX path: simulate compiled output for <GreetCard name="Alice"/>
const el = rt._$createComponent(GreetCard, { name: 'Alice' });

console.log('Created element type:', el.tagName);
console.log('Element instance of class:', el instanceof GreetCard);
console.log('Element name input value:', el.name.peek());

document.body.appendChild(el);
await Promise.resolve(); await Promise.resolve();
console.log('After mount:', document.body.innerHTML);

// Now reactive prop test: pass a signal
const dynName = signal('Bob');
const el2 = rt._$createComponent(GreetCard, { name: dynName });
document.body.appendChild(el2);
await Promise.resolve(); await Promise.resolve();
console.log('Second instance initial name:', el2.name.peek());

dynName.value = 'Charlie';
await Promise.resolve(); await Promise.resolve();
console.log('After signal update, second instance name:', el2.name.peek());

// Function-component path (control-flow):
const Show = (props) => props.when ? props.children : null;
const result = rt._$createComponent(Show, { when: true, children: 'visible' });
console.log('Function component result:', result);

const hidden = rt._$createComponent(Show, { when: false, children: 'never' });
console.log('Hidden (when=false):', hidden);
