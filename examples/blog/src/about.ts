import { html, css } from '@flint/core';
import { Component, FlintElement } from '@flint/element';

@Component({
  selector: 'about-page',
  styles: css`:host { display: block; padding: 16px; }`,
})
export class AboutPage extends FlintElement {
  protected override render() {
    return html`<h1>About</h1><p>Demo of Flint Router.</p>`;
  }
}
export default AboutPage;
