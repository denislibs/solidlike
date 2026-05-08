import { Component, FlintElement, html } from '@flint/core';

import { RouterOutlet } from '@flint/router';
@Component({ selector: 'app-root',
  imports: [RouterOutlet],
})
export class App extends FlintElement {
  protected override render() {
    return html`<router-outlet></router-outlet>`;
  }
}
