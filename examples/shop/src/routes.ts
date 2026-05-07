import type { RouteRecord } from '@flint/router';
import { CatalogPage } from './ui/pages/catalog-page.js';
import { ProductPage } from './ui/pages/product-page.js';
import { CartPage } from './ui/pages/cart-page.js';
import { FavoritesPage } from './ui/pages/favorites-page.js';

// Lazy-loaded routes for less-common flows (checkout + order details).
// Demonstrates Stage 3 Router lazy() — chunks split via dynamic import.
// Lazy modules are loaded by the router via mod.default; pages must `export default`.
export const routes: RouteRecord[] = [
  { path: '/',                 name: 'catalog',   component: CatalogPage },
  { path: '/product/:id',      name: 'product',   component: ProductPage },
  { path: '/cart',             name: 'cart',      component: CartPage },
  { path: '/favorites',        name: 'favorites', component: FavoritesPage },
  { path: '/checkout',         name: 'checkout',  component: () => import('./ui/pages/checkout-page.js') },
  { path: '/orders',           name: 'orders',    component: () => import('./ui/pages/orders-page.js') },
  { path: '/order/:id',        name: 'order',     component: () => import('./ui/pages/order-page.js') },
];
