import { Component, html, css, define } from '@flint/core';
import { RouteContext, RouterContext } from '@flint/router';

const POSTS: Record<string, { title: string; body: string }> = {
  '1': { title: 'First post', body: 'Hello world.' },
  '2': { title: 'Second post', body: 'Routing works!' },
  '3': { title: 'Third post', body: 'Nested + lazy + transitions.' }
};

export class PostPage extends Component {
  static override tagName = 'post-page';
  static override styles = css`:host { display: block; padding: 16px; }`;
  route = this.useContext(RouteContext);
  router = this.useContext(RouterContext);

  protected override render() {
    return html`
      ${() => {
        const id = this.route.value?.params.id ?? '';
        const post = POSTS[id];
        if (!post) return html`<p>Post not found.</p>`;
        return html`
          <h1>${post.title}</h1>
          <p>${post.body}</p>
          <button @click=${() => this.router.value?.push({ name: 'home' })}>Back home</button>
        `;
      }}
    `;
  }
}
define(PostPage);
export default PostPage;
