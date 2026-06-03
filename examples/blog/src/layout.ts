import { html, css } from '@flint/core';
import { Component, FlintElement } from '@flint/element';

import { RouterLink, RouterOutlet } from '@flint/router';
@Component({
  selector: 'blog-layout',
  styles: css`
    :host { display: block; max-width: 720px; margin: 0 auto; font-family: system-ui, sans-serif; }
    nav { display: flex; gap: 16px; padding: 16px; border-bottom: 1px solid #ddd; }
    nav router-link::part(link), nav a { text-decoration: none; color: #06c; }
    footer { padding: 16px; color: #888; border-top: 1px solid #eee; }
  `,
  imports: [RouterLink, RouterOutlet],
})
export class BlogLayout extends FlintElement {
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
export default BlogLayout;
