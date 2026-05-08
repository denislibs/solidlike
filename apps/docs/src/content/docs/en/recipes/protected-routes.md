---
title: 'Recipe: Protected routes'
description: Guards with redirect to /login and an after-login bounce-back.
---

Block routes for unauthenticated users and redirect them to `/login`. After login, send them back to where they came from.

## The auth service

```ts
// auth.service.ts
import { signal, derived } from '@flint/core';

export class AuthService {
  user = signal<User | null>(null);
  isLoggedIn = derived(() => this.user.value !== null);

  async login(email: string, password: string) {
    const user = await api.login(email, password);
    this.user.value = user;
  }

  logout() { this.user.value = null; }
}
```

## The guard

```ts
// guards.ts
import type { NavigationGuard } from '@flint/router';
import { AuthService } from './auth.service.js';

export const requireAuth: NavigationGuard = (to, from, ctx) => {
  const auth = ctx.inject(AuthService);
  if (auth.isLoggedIn.value) return;   // allow

  // store intended destination so we can bounce back
  return { redirect: `/login?next=${encodeURIComponent(to.fullPath)}` };
};
```

## Wire it into routes

```ts
import { createRouter } from '@flint/router';

const router = createRouter({
  routes: [
    { path: '/',           component: () => import('./pages/home.js') },
    { path: '/login',      component: () => import('./pages/login.js') },
    { path: '/account',    component: () => import('./pages/account.js'), guard: requireAuth },
    { path: '/orders',     component: () => import('./pages/orders.js'), guard: requireAuth },
  ],
});
```

## The login page bounces back

```ts
@Component({ selector: 'login-page', shadow: 'none' })
export class LoginPage extends FlintElement {
  #auth = inject(AuthService);
  #router = inject(RouterService);

  email = signal('');
  password = signal('');

  #onSubmit = async (e: Event) => {
    e.preventDefault();
    await this.#auth.login(this.email.value, this.password.value);
    const next = this.#router.query.value.get('next') ?? '/';
    this.#router.replace(next);
  };

  render() { /* … */ }
}
```

## Multiple guards on a route

Guards compose by chaining — a `guard` can call others manually, or you can wrap them:

```ts
const requireRole = (role: string): NavigationGuard => (to, from, ctx) => {
  const auth = ctx.inject(AuthService);
  if (!auth.isLoggedIn.value) return { redirect: '/login' };
  if (auth.user.value!.role !== role) return { redirect: '/forbidden' };
};
```
