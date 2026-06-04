import { html, css } from '@flint/core';
import { Component, FlintElement } from '@flint/element';

import { RouterLink } from '@flint/router';
@Component({
  selector: 'home-page',
  styles: css`
    :host { display: block; padding: 16px; }
    ul { list-style: none; padding: 0; }
    li { margin: 8px 0; }
  `,
  imports: [RouterLink],
})
export class HomePage extends FlintElement {
  protected override render() {
    return html`
      <h1>Posts</h1>
      <ul>
        <li><router-link to="/post/1">First post</router-link></li>
        <li><router-link to="/post/2">Second post</router-link></li>
        <li><router-link to="/post/3">Third post</router-link></li>
      </ul>
    `;
  }
}
export default HomePage;
