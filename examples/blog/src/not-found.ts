import { Component, html, css, define } from '@flint/core';

export class NotFoundPage extends Component {
  static override tagName = 'not-found-page';
  static override styles = css`:host { display: block; padding: 16px; }`;
  protected override render() {
    return html`<h1>404</h1><p>Not found.</p>`;
  }
}
define(NotFoundPage);
export default NotFoundPage;
