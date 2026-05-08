/** Generic <meta> tag descriptor. Either `name` OR `property` (per HTML spec for OG). */
export interface MetaTag {
  name?: string;
  property?: string;
  content: string;
}

/** Generic <link> tag descriptor. */
export interface LinkTag {
  rel: string;
  href: string;
  type?: string;
  sizes?: string;
  hreflang?: string;
  crossorigin?: '' | 'anonymous' | 'use-credentials';
}

/** OpenGraph subset — extend `meta` for anything missing. */
export interface OpenGraph {
  title?: string;
  description?: string;
  image?: string;
  type?: string;        // default 'website'
  url?: string;
  siteName?: string;
  locale?: string;
}

/** Twitter Cards subset. */
export interface TwitterCard {
  card?: 'summary' | 'summary_large_image' | 'app' | 'player';
  site?: string;        // @handle
  creator?: string;     // @handle
  title?: string;
  description?: string;
  image?: string;
}

/** Single snapshot of head contributions from one component. */
export interface HeadConfig {
  title?: string;
  /** Pattern like `'%s | MyShop'`. Applied to whatever `title` resolves to. */
  titleTemplate?: string;
  description?: string;
  canonical?: string;
  robots?: string;
  og?: OpenGraph;
  twitter?: TwitterCard;
  /** One JSON-LD object or an array of them. Each becomes a separate <script>. */
  jsonLd?: object | object[];
  /** Extra <meta> tags for anything not covered above. */
  meta?: MetaTag[];
  /** Extra <link> tags. */
  link?: LinkTag[];
}
