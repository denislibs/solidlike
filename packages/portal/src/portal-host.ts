import { Component, FlintElement } from '@flint/element';
import { html, signal } from '@flint/core';
import type { TemplateResult } from '@flint/core';

/**
 * Internal: a custom element used by `portal()` to mount a `TemplateResult`
 * at an arbitrary location in the DOM. Not part of the public API — users
 * call `portal()` instead.
 *
 * The content is set via the `content` property (a writable signal under the
 * hood). Setting it triggers a reactive re-render of the host's rendered
 * template, so updating content from the caller propagates immediately.
 */
@Component({ selector: 'flint-portal-host', shadow: 'none' })
export class FlintPortalHost extends FlintElement {
  readonly contentSignal = signal<TemplateResult | null>(null);

  set content(t: TemplateResult | null) {
    this.contentSignal.value = t;
  }
  get content(): TemplateResult | null {
    return this.contentSignal.value;
  }

  render() {
    return html`${() => this.contentSignal.value}`;
  }
}
