import type { RouteRecord } from '@flint/router';
import { HomePage } from '~/features/home/pages/home-page.js';
import { CatalogPage } from '~/features/catalog/pages/catalog-page.js';
import { CategoryPage } from '~/features/categories/pages/category-page.js';
import { ProductPage } from '~/features/products/pages/product-page.js';
import { CartPage } from '~/features/cart/pages/cart-page.js';
import { FavoritesPage } from '~/features/favorites/pages/favorites-page.js';

export const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: HomePage },
  { path: '/catalog', name: 'catalog', component: CatalogPage },
  { path: '/category/:slug', name: 'category', component: CategoryPage },
  { path: '/product/:id', name: 'product', component: ProductPage },
  {
    path: '/store/:slug',
    name: 'store',
    component: () => import('~/features/stores/pages/store-page.js'),
  },
  { path: '/cart', name: 'cart', component: CartPage },
  { path: '/favorites', name: 'favorites', component: FavoritesPage },
  {
    path: '/checkout',
    name: 'checkout',
    component: () => import('~/features/checkout/pages/checkout-page.js'),
  },
  {
    path: '/orders',
    name: 'orders',
    component: () => import('~/features/orders/pages/orders-page.js'),
  },
  {
    path: '/order/:id',
    name: 'order',
    component: () => import('~/features/orders/pages/order-page.js'),
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('~/features/auth/pages/login-page.js'),
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('~/features/auth/pages/register-page.js'),
  },
  {
    path: '/seller',
    name: 'seller',
    component: () => import('~/features/seller/pages/seller-page.js'),
  },
  {
    path: '/seller/order/:id',
    name: 'seller-order',
    component: () => import('~/features/seller/pages/seller-order-page.js'),
  },
];
