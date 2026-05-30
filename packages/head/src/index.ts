// `export { FlintHead }` below already triggers module load — the @Component
// decorator registers the element. No separate side-effect import needed.
export { HeadService } from './head-service.js';
export { FlintHead } from './flint-head.js';
export type { HeadConfig, MetaTag, LinkTag, OpenGraph, TwitterCard } from './types.js';

import type {} from '@flint/core/jsx-runtime';
import type { FlintHead as _FlintHead } from './flint-head.js';
declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'flint-head': _FlintHead;
  }
}
