import type { HeadConfig, MetaTag, LinkTag } from './types.js';

const isBrowser = typeof document !== 'undefined';

/**
 * Owns all `<flint-head>` contributions and writes them into `document.head`.
 *
 * Each `<flint-head>` registers a `HeadConfig` snapshot via `set(id, config)`.
 * Whenever any snapshot changes (or one is removed), the merged head is
 * recomputed and applied to the document.
 *
 * Merging rules:
 * - **scalar** (`title`, `description`, `canonical`, `robots`): the most
 *   recently registered snapshot that defines the key wins. This naturally
 *   gives nested route components priority over their parents.
 * - **`titleTemplate`**: applied to the resolved title before writing.
 * - **`og`, `twitter`**: shallow-merged in registration order.
 * - **`jsonLd`**: collected from all snapshots (can have multiple blocks).
 * - **`meta`, `link`**: union of all snapshots' arrays.
 *
 * SSR-safe: methods are no-ops when `document` is undefined.
 */
export class HeadService {
  /** Map preserves insertion order in modern engines, which we use as priority. */
  readonly #entries = new Map<symbol, HeadConfig>();
  /** Currently-mounted meta and link nodes that we own (so we can update / remove). */
  readonly #ownedMeta = new Set<HTMLMetaElement>();
  readonly #ownedLink = new Set<HTMLLinkElement>();
  readonly #ownedJsonLd = new Set<HTMLScriptElement>();
  /** Ensures we only schedule one apply pass per microtask burst. */
  #scheduled = false;

  /** Add or replace the snapshot for the given id. Triggers a microtask apply. */
  set(id: symbol, config: HeadConfig): void {
    this.#entries.set(id, config);
    this.#schedule();
  }

  /** Remove the snapshot for the given id. */
  remove(id: symbol): void {
    if (this.#entries.delete(id)) this.#schedule();
  }

  /** Force a synchronous apply (used in tests). */
  flush(): void {
    this.#scheduled = false;
    this.#apply();
  }

  #schedule(): void {
    if (!isBrowser || this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      this.#apply();
    });
  }

  #merge(): HeadConfig {
    const out: HeadConfig = { meta: [], link: [], jsonLd: [] };
    let titleTemplate: string | undefined;
    const og: Record<string, string> = {};
    const twitter: Record<string, string> = {};
    const allMeta: MetaTag[] = [];
    const allLink: LinkTag[] = [];
    const allJsonLd: object[] = [];

    for (const cfg of this.#entries.values()) {
      if (cfg.title !== undefined) out.title = cfg.title;
      if (cfg.titleTemplate !== undefined) titleTemplate = cfg.titleTemplate;
      if (cfg.description !== undefined) out.description = cfg.description;
      if (cfg.canonical !== undefined) out.canonical = cfg.canonical;
      if (cfg.robots !== undefined) out.robots = cfg.robots;

      if (cfg.og) for (const [k, v] of Object.entries(cfg.og)) {
        if (v !== undefined) og[k] = String(v);
      }
      if (cfg.twitter) for (const [k, v] of Object.entries(cfg.twitter)) {
        if (v !== undefined) twitter[k] = String(v);
      }

      if (cfg.meta) allMeta.push(...cfg.meta);
      if (cfg.link) allLink.push(...cfg.link);
      if (cfg.jsonLd) {
        if (Array.isArray(cfg.jsonLd)) allJsonLd.push(...cfg.jsonLd);
        else allJsonLd.push(cfg.jsonLd);
      }
    }

    if (titleTemplate && out.title !== undefined) {
      out.title = titleTemplate.replace('%s', out.title);
    }

    if (Object.keys(og).length > 0) out.og = og;
    if (Object.keys(twitter).length > 0) out.twitter = twitter;
    out.meta = allMeta;
    out.link = allLink;
    out.jsonLd = allJsonLd;

    return out;
  }

  #apply(): void {
    if (!isBrowser) return;
    const head = document.head;
    const merged = this.#merge();

    // Title
    if (merged.title !== undefined && document.title !== merged.title) {
      document.title = merged.title;
    }

    // Synchronise scalar metas / links by upserting our own elements.
    // We tag everything we own with `data-flint-head` so we can remove cleanly.
    const desiredMeta = collectDesiredMeta(merged);
    const desiredLink = collectDesiredLink(merged);

    syncTags(head, this.#ownedMeta, desiredMeta, 'meta');
    syncTags(head, this.#ownedLink, desiredLink, 'link');
    syncJsonLd(head, this.#ownedJsonLd, (merged.jsonLd as object[] | undefined) ?? []);
  }
}

interface DesiredMeta {
  /** Either `name=...` or `property=...`. */
  identifier: { kind: 'name' | 'property'; value: string };
  content: string;
}

interface DesiredLink {
  rel: string;
  href: string;
  attrs: Record<string, string>;
}

function collectDesiredMeta(cfg: HeadConfig): DesiredMeta[] {
  const out: DesiredMeta[] = [];
  if (cfg.description !== undefined) {
    out.push({ identifier: { kind: 'name', value: 'description' }, content: cfg.description });
  }
  if (cfg.robots !== undefined) {
    out.push({ identifier: { kind: 'name', value: 'robots' }, content: cfg.robots });
  }
  if (cfg.og) for (const [k, v] of Object.entries(cfg.og)) {
    out.push({ identifier: { kind: 'property', value: `og:${ogKey(k)}` }, content: v });
  }
  if (cfg.twitter) for (const [k, v] of Object.entries(cfg.twitter)) {
    out.push({ identifier: { kind: 'name', value: `twitter:${twitterKey(k)}` }, content: v });
  }
  if (cfg.meta) for (const tag of cfg.meta) {
    if (tag.name) out.push({ identifier: { kind: 'name', value: tag.name }, content: tag.content });
    else if (tag.property) out.push({ identifier: { kind: 'property', value: tag.property }, content: tag.content });
  }
  return out;
}

function collectDesiredLink(cfg: HeadConfig): DesiredLink[] {
  const out: DesiredLink[] = [];
  if (cfg.canonical !== undefined) {
    out.push({ rel: 'canonical', href: cfg.canonical, attrs: {} });
  }
  if (cfg.link) for (const tag of cfg.link) {
    const { rel, href, ...rest } = tag;
    out.push({ rel, href, attrs: stringifyRecord(rest as Record<string, unknown>) });
  }
  return out;
}

function ogKey(k: string): string {
  // Convert camelCase to OG-style snake/colon: `siteName` → `site_name`
  if (k === 'siteName') return 'site_name';
  return k.toLowerCase();
}

function twitterKey(k: string): string {
  return k.toLowerCase();
}

function stringifyRecord(rec: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (v !== undefined && v !== null && v !== '') out[k] = String(v);
  }
  return out;
}

function syncTags(
  head: HTMLHeadElement,
  owned: Set<HTMLMetaElement> | Set<HTMLLinkElement>,
  desired: DesiredMeta[] | DesiredLink[],
  kind: 'meta' | 'link',
): void {
  // Strategy: remove owned tags that aren't in desired, then upsert the rest.
  const stillNeeded = new Set<HTMLElement>();

  if (kind === 'meta') {
    const desiredMeta = desired as DesiredMeta[];
    for (const d of desiredMeta) {
      const existing = findOwnedMeta(owned as Set<HTMLMetaElement>, d.identifier);
      if (existing) {
        if (existing.getAttribute('content') !== d.content) {
          existing.setAttribute('content', d.content);
        }
        stillNeeded.add(existing);
      } else {
        const el = document.createElement('meta');
        el.setAttribute(d.identifier.kind, d.identifier.value);
        el.setAttribute('content', d.content);
        el.dataset.flintHead = '';
        head.appendChild(el);
        (owned as Set<HTMLMetaElement>).add(el);
        stillNeeded.add(el);
      }
    }
  } else {
    const desiredLink = desired as DesiredLink[];
    for (const d of desiredLink) {
      const existing = findOwnedLink(owned as Set<HTMLLinkElement>, d.rel, d.href);
      if (existing) {
        for (const [k, v] of Object.entries(d.attrs)) {
          if (existing.getAttribute(k) !== v) existing.setAttribute(k, v);
        }
        stillNeeded.add(existing);
      } else {
        const el = document.createElement('link');
        el.setAttribute('rel', d.rel);
        el.setAttribute('href', d.href);
        for (const [k, v] of Object.entries(d.attrs)) el.setAttribute(k, v);
        el.dataset.flintHead = '';
        head.appendChild(el);
        (owned as Set<HTMLLinkElement>).add(el);
        stillNeeded.add(el);
      }
    }
  }

  for (const el of [...owned] as HTMLElement[]) {
    if (!stillNeeded.has(el)) {
      el.remove();
      (owned as Set<HTMLElement>).delete(el);
    }
  }
}

function findOwnedMeta(
  owned: Set<HTMLMetaElement>,
  id: DesiredMeta['identifier'],
): HTMLMetaElement | undefined {
  for (const el of owned) {
    if (el.getAttribute(id.kind) === id.value) return el;
  }
  return undefined;
}

function findOwnedLink(
  owned: Set<HTMLLinkElement>,
  rel: string,
  href: string,
): HTMLLinkElement | undefined {
  for (const el of owned) {
    if (el.rel === rel && el.href === new URL(href, document.baseURI).href) return el;
  }
  // Also match by rel alone for canonical (single per page)
  if (rel === 'canonical') {
    for (const el of owned) if (el.rel === rel) return el;
  }
  return undefined;
}

function syncJsonLd(
  head: HTMLHeadElement,
  owned: Set<HTMLScriptElement>,
  blocks: object[],
): void {
  // JSON-LD is identity-less — just rebuild every time. Cheap and avoids stale data.
  for (const el of owned) el.remove();
  owned.clear();
  for (const block of blocks) {
    const el = document.createElement('script');
    el.type = 'application/ld+json';
    el.dataset.flintHead = '';
    try { el.textContent = JSON.stringify(block); }
    catch { continue; }
    head.appendChild(el);
    owned.add(el);
  }
}
