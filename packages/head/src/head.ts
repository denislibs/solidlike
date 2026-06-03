/**
 * `Head(props)` — function-component head manager.
 *
 * Replaces the CE-based `<flint-head>`. Returns nothing visible; on mount,
 * registers a reactive contribution with `HeadService`, on unmount removes it.
 * Multiple `<Head>` components compose — see `HeadService` for merge rules.
 *
 * ```tsx
 * <Head
 *   pageTitle="Cart"
 *   description="Items in your cart"
 *   canonical="https://shop.example.com/cart"
 * />
 * ```
 *
 * All props are plain values (read inside the component's `effect` →
 * reactive whenever the parent's getter source changes). No `value`-wrapping
 * needed at the call site — the compiler emits getters automatically.
 */
import { inject, effect, onCleanup } from '@flint/core';
import { HeadService } from './head-service.js';
import type { OpenGraph, TwitterCard, MetaTag, LinkTag } from './types.js';

export interface HeadProps {
  /** Page `<title>`. Named `pageTitle` to avoid collision with `HTMLElement.title`. */
  pageTitle?: string;
  /** Pattern with `%s` placeholder, e.g. `'%s | MyShop'`. */
  titleTemplate?: string;
  description?: string;
  canonical?: string;
  robots?: string;
  og?: OpenGraph | null;
  twitter?: TwitterCard | null;
  jsonLd?: object | object[] | null;
  meta?: MetaTag[];
  link?: LinkTag[];
}

export const Head = (props: HeadProps): null => {
  const service = inject(HeadService);
  const id = Symbol('Head');

  // One effect re-runs whenever any reactive prop changes (each `props.x`
  // read inside the body re-subscribes through the parent's getter). The
  // service merges this contribution with siblings; `remove` on cleanup
  // restores the head to a state without our entries.
  effect(() => {
    service.set(id, {
      ...(props.pageTitle     ? { title: props.pageTitle }             : {}),
      ...(props.titleTemplate ? { titleTemplate: props.titleTemplate } : {}),
      ...(props.description   ? { description: props.description }    : {}),
      ...(props.canonical     ? { canonical: props.canonical }        : {}),
      ...(props.robots        ? { robots: props.robots }              : {}),
      ...(props.og            ? { og: props.og }                       : {}),
      ...(props.twitter       ? { twitter: props.twitter }            : {}),
      ...(props.jsonLd        ? { jsonLd: props.jsonLd }              : {}),
      ...(props.meta && props.meta.length ? { meta: props.meta }      : {}),
      ...(props.link && props.link.length ? { link: props.link }      : {}),
    });
  });

  onCleanup(() => service.remove(id));

  // No DOM rendered — the component is a side-effect-only "headless" piece.
  return null;
};
