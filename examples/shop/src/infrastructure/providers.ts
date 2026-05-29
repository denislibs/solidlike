import type { Provider } from '@flint/core';
import { Storage } from './storage.js';
import { HttpService } from './http.service.js';
import { ProductRepository } from './product-repository.js';
import { CategoryRepository } from './category-repository.js';
import { StoreRepository } from './store-repository.js';
import { ReviewRepository } from './review-repository.js';
import { PickupPointRepository } from './pickup-point-repository.js';

/**
 * Infrastructure layer: storage, transport, and read-side caches.
 * Override individual entries (e.g. mock HttpService in tests) by re-providing
 * after this list:
 *
 *   providers: [...INFRASTRUCTURE, { provide: HttpService, useClass: MockHttp }]
 */
export const INFRASTRUCTURE: Provider[] = [
  Storage,
  HttpService,
  ProductRepository,
  CategoryRepository,
  StoreRepository,
  ReviewRepository,
  PickupPointRepository,
];
