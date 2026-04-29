import { Component, html, css, define } from '@flint/core';

export class BlogLayout extends Component {
  static override tagName = 'blog-layout';
  static override styles = css`
    :host { display: block; max-width: 720px; margin: 0 auto; font-family: system-ui, sans-serif; }
    nav { display: flex; gap: 16px; padding: 16px; border-bottom: 1px solid #ddd; }
    nav router-link::part(link), nav a { text-decoration: none; color: #06c; }
    footer { padding: 16px; color: #888; border-top: 1px solid #eee; }
  `;
  protected override render() {
    return html`
      <nav>
        <router-link to="/" exact active-class="active">Home</router-link>
        <router-link to="/about" active-class="active">About</router-link>
      </nav>
      <main>
        <router-outlet></router-outlet>
      </main>
      <footer>Built with Flint.</footer>
    `;
  }
}
define(BlogLayout);
export default BlogLayout;
