import { html, css } from '@flint/core';
import { Component, FlintElement } from '@flint/element';

@Component({
  selector: 'not-found-page',
  styles: css`:host { display: block; padding: 16px; }`,
})
export class NotFoundPage extends FlintElement {
  protected override render() {
    return html`<h1>404</h1><p>Not found.</p>`;
  }
}
export default NotFoundPage;
