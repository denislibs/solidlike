import { html, css, inject, derived } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { RouterService } from '@flint/router';

const POSTS: Record<string, { title: string; body: string }> = {
  '1': { title: 'First post', body: 'Hello world.' },
  '2': { title: 'Second post', body: 'Routing works!' },
  '3': { title: 'Third post', body: 'Nested + lazy + transitions.' }
};

@Component({
  selector: 'post-page',
  styles: css`:host { display: block; padding: 16px; }`,
})
export class PostPage extends FlintElement {
  #router = inject(RouterService);
  id = derived(() => this.#router.route.value?.params['id'] ?? '');

  protected override render() {
    return html`
      ${() => {
        const id = this.id.value;
        const post = POSTS[id];
        if (!post) return html`<p>Post not found.</p>`;
        return html`
          <h1>${post.title}</h1>
          <p>${post.body}</p>
          <button @click=${() => this.#router.push({ name: 'home' })}>Back home</button>
        `;
      }}
    `;
  }
}
export default PostPage;
