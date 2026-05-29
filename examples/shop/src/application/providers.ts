import type { Provider } from '@flint/core';
import { AuthService } from './auth.service.js';
import { CatalogService } from './catalog.service.js';
import { CategoryService } from './category.service.js';
import { StoreService } from './store.service.js';
import { ReviewService } from './review.service.js';
import { CartService } from './cart.service.js';
import { FavoritesService } from './favorites.service.js';
import { OrderService } from './order.service.js';
import { SellerService } from './seller.service.js';
import { RecentService } from './recent.service.js';

/**
 * Application layer: business orchestration on top of infrastructure caches.
 * AuthService comes first — several services subscribe to it eagerly in their
 * constructors, so it must resolve before they do.
 */
export const APPLICATION_SERVICES: Provider[] = [
  AuthService,
  CatalogService,
  CategoryService,
  StoreService,
  ReviewService,
  CartService,
  FavoritesService,
  OrderService,
  SellerService,
  RecentService,
];
