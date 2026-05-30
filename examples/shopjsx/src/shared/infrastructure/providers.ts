import type { Provider } from '@flint/core';
import { Storage } from '~/shared/infrastructure/storage.js';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { ProductRepository } from '~/features/products/repository.js';
import { CategoryRepository } from '~/features/categories/repository.js';
import { StoreRepository } from '~/features/stores/repository.js';
import { ReviewRepository } from '~/features/reviews/repository.js';
import { PickupPointRepository } from '~/features/pickup-points/repository.js';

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
