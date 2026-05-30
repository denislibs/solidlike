import type { Provider } from '@flint/core';
import { AuthService } from '~/features/auth/auth.service.js';
import { CatalogService } from '~/features/catalog/catalog.service.js';
import { CategoryService } from '~/features/categories/category.service.js';
import { StoreService } from '~/features/stores/store.service.js';
import { ReviewService } from '~/features/reviews/review.service.js';
import { CartService } from '~/features/cart/cart.service.js';
import { FavoritesService } from '~/features/favorites/favorites.service.js';
import { OrderService } from '~/features/orders/order.service.js';
import { SellerService } from '~/features/seller/seller.service.js';
import { RecentService } from '~/features/products/recent.service.js';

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
