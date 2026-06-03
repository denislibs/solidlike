import { Component, FlintElement, input } from '@flint/element';
import type { OnMount, OnUnmount } from '@flint/element';
import { html, inject, effect } from '@flint/core';
import { HeadService } from './head-service.js';
import type { OpenGraph, TwitterCard, MetaTag, LinkTag } from './types.js';

/**
 * `<flint-head>` — declares head contributions for the current page.
 *
 * Multiple instances merge — see `HeadService` for the rules. Reactive props
 * (signals or `${() => ...}` thunks) re-apply when their source changes.
 *
 * The element renders nothing visible; it's purely a side-effect Web Component.
 */
@Component({ selector: 'flint-head', shadow: 'none' })
export class FlintHead extends FlintElement implements OnMount, OnUnmount {
  /**
   * Page `<title>`. Named `pageTitle` (not `title`) because `HTMLElement.title`
   * already exists as the tooltip string, which would clash.
   */
  pageTitle     = input<string>('');
  /** Pattern with `%s` placeholder, e.g. `'%s | MyShop'`. */
  titleTemplate = input<string>('');
  description   = input<string>('');
  canonical     = input<string>('');
  robots        = input<string>('');

  og      = input<OpenGraph | null>(null,    { type: Object });
  twitter = input<TwitterCard | null>(null,  { type: Object });
  jsonLd  = input<object | object[] | null>(null, { type: Object });

  meta = input<MetaTag[]>([], { type: Object });
  link = input<LinkTag[]>([], { type: Object });

  readonly #service = inject(HeadService);
  readonly #id = Symbol('flint-head');

  onMount(): void {
    // One effect re-runs whenever any of our reactive inputs changes.
    // We emit a fresh snapshot to the service each time.
    effect(() => {
      this.#service.set(this.#id, {
        ...(this.pageTitle.value     ? { title: this.pageTitle.value }             : {}),
        ...(this.titleTemplate.value ? { titleTemplate: this.titleTemplate.value } : {}),
        ...(this.description.value   ? { description: this.description.value }    : {}),
        ...(this.canonical.value     ? { canonical: this.canonical.value }        : {}),
        ...(this.robots.value        ? { robots: this.robots.value }              : {}),
        ...(this.og.value            ? { og: this.og.value }                       : {}),
        ...(this.twitter.value       ? { twitter: this.twitter.value }            : {}),
        ...(this.jsonLd.value        ? { jsonLd: this.jsonLd.value }              : {}),
        ...(this.meta.value.length   ? { meta: this.meta.value }                   : {}),
        ...(this.link.value.length   ? { link: this.link.value }                   : {}),
      });
    });
  }

  onUnmount(): void {
    this.#service.remove(this.#id);
  }

  render() { return html``; }
}
