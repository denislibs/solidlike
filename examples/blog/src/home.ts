import { Component, html, css, define } from '@flint/core';

export class HomePage extends Component {
  static override tagName = 'home-page';
  static override styles = css`
    :host { display: block; padding: 16px; }
    ul { list-style: none; padding: 0; }
    li { margin: 8px 0; }
  `;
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
define(HomePage);
export default HomePage;
