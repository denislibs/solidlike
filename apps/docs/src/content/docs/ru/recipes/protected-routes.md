---
title: 'Рецепт: Защищённые маршруты'
description: Guards с редиректом на /login и возвратом после авторизации.
---

Блокируем маршруты для неаутентифицированных пользователей и редиректим на `/login`. После входа возвращаем туда, куда пользователь хотел.

## Auth-сервис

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

## Guard

```ts
// guards.ts
import type { NavigationGuard } from '@flint/router';
import { AuthService } from './auth.service.js';

export const requireAuth: NavigationGuard = (to, from, ctx) => {
  const auth = ctx.inject(AuthService);
  if (auth.isLoggedIn.value) return;   // разрешить

  // запоминаем, куда хотел пользователь
  return { redirect: `/login?next=${encodeURIComponent(to.fullPath)}` };
};
```

## Подключение в маршруты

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

## Login-страница возвращает обратно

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

## Несколько guard'ов на маршрут

Guard'ы композируются цепочкой — внутри `guard`'а можно вызвать другие, или обернуть:

```ts
const requireRole = (role: string): NavigationGuard => (to, from, ctx) => {
  const auth = ctx.inject(AuthService);
  if (!auth.isLoggedIn.value) return { redirect: '/login' };
  if (auth.user.value!.role !== role) return { redirect: '/forbidden' };
};
```
