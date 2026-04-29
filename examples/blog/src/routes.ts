import type { RouteRecord } from '@flint/router';

export const routes: RouteRecord[] = [
  {
    path: '/',
    component: () => import('./layout.js'),
    children: [
      { path: '', name: 'home', component: () => import('./home.js') },
      { path: 'about', name: 'about', component: () => import('./about.js') },
      { path: 'post/:id', name: 'post', component: () => import('./post.js') }
    ]
  },
  { path: '*', name: '404', component: () => import('./not-found.js') }
];
