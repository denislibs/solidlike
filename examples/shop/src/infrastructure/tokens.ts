import { InjectionToken } from '@flint/core';

/**
 * Runtime configuration is wired through DI tokens, not module-level constants.
 * Each token has a sensible default via `providedIn: 'root'` factory; tests or
 * alternate environments override by re-providing in AppRoot:
 *
 *   providers: [{ provide: API_BASE_URL, useValue: 'https://staging.flint.shop' }]
 */

export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () =>
    (typeof window !== 'undefined' &&
      (window as unknown as { __API_BASE?: string }).__API_BASE) ||
    'http://localhost:5180',
});

export const SEARCH_DEBOUNCE_MS = new InjectionToken<number>('SEARCH_DEBOUNCE_MS', {
  providedIn: 'root',
  factory: () => 300,
});

export const PICKUP_POINTS_URL = new InjectionToken<string>('PICKUP_POINTS_URL', {
  providedIn: 'root',
  factory: () => '/src/data/pickup-points.json',
});

export const PICKUP_POINTS_DEMO_DELAY_MS = new InjectionToken<number>(
  'PICKUP_POINTS_DEMO_DELAY_MS',
  { providedIn: 'root', factory: () => 600 },
);
