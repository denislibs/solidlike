import type { RouteRecord } from '@flint/router';
import { HomePage } from './ui/pages/home-page.js';
import { CatalogPage } from './ui/pages/catalog-page.js';
import { CategoryPage } from './ui/pages/category-page.js';
import { ProductPage } from './ui/pages/product-page.js';
import { CartPage } from './ui/pages/cart-page.js';
import { FavoritesPage } from './ui/pages/favorites-page.js';

// Lazy-loaded routes for less-common flows.
export const routes: RouteRecord[] = [
  { path: '/',                 name: 'home',     component: HomePage },
  { path: '/catalog',          name: 'catalog',  component: CatalogPage },
  { path: '/category/:slug',   name: 'category', component: CategoryPage },
  { path: '/product/:id',      name: 'product',  component: ProductPage },
  { path: '/store/:slug',      name: 'store',    component: () => import('./ui/pages/store-page.js') },
  { path: '/cart',             name: 'cart',     component: CartPage },
  { path: '/favorites',        name: 'favorites', component: FavoritesPage },
  { path: '/checkout',         name: 'checkout', component: () => import('./ui/pages/checkout-page.js') },
  { path: '/orders',           name: 'orders',   component: () => import('./ui/pages/orders-page.js') },
  { path: '/order/:id',        name: 'order',    component: () => import('./ui/pages/order-page.js') },
  { path: '/login',            name: 'login',    component: () => import('./ui/pages/login-page.js') },
  { path: '/register',         name: 'register', component: () => import('./ui/pages/register-page.js') },
  { path: '/seller',           name: 'seller',   component: () => import('./ui/pages/seller-page.js') },
  { path: '/seller/order/:id', name: 'seller-order', component: () => import('./ui/pages/seller-order-page.js') },
];
