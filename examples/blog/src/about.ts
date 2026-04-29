import { Component, html, css, define } from '@flint/core';

export class AboutPage extends Component {
  static override tagName = 'about-page';
  static override styles = css`:host { display: block; padding: 16px; }`;
  protected override render() {
    return html`<h1>About</h1><p>Demo of Flint Router.</p>`;
  }
}
define(AboutPage);
export default AboutPage;
