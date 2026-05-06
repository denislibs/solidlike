import { Component, FlintElement, html } from '@flint/core';

@Component({ selector: 'app-root' })
export class App extends FlintElement {
  protected override render() {
    return html`<router-outlet></router-outlet>`;
  }
}
