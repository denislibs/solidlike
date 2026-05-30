import { signal, derived, inject } from '@flint/core';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import type { User } from '~/features/auth/domain.js';
import { isSeller } from '~/features/auth/domain.js';

export class AuthService {
  #http = inject(HttpService);

  #user = signal<User | null>(null);
  #status = signal<'idle' | 'loading' | 'ready'>('idle');

  user = derived(() => this.#user.value);
  isAuthenticated = derived(() => this.#user.value !== null);
  isSeller = derived(() => isSeller(this.#user.value));
  isReady = derived(() => this.#status.value === 'ready');

  constructor() {
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (this.#status.peek() !== 'ready') this.#status.value = 'loading';
    try {
      const { user } = await this.#http.getJson<{ user: User | null }>('/api/auth/me');
      this.#user.value = user;
    } finally {
      this.#status.value = 'ready';
    }
  }

  async login(email: string, password: string): Promise<User> {
    const { user } = await this.#http.post<{ user: User }>('/api/auth/login', { email, password });
    this.#user.value = user;
    return user;
  }

  async register(input: { email: string; password: string; name: string; role?: 'buyer' | 'seller' }): Promise<User> {
    const { user } = await this.#http.post<{ user: User }>('/api/auth/register', input);
    this.#user.value = user;
    return user;
  }

  async logout(): Promise<void> {
    await this.#http.post('/api/auth/logout');
    this.#user.value = null;
    this.#http.invalidateCsrf();
  }

  async becomeSeller(): Promise<User> {
    const { user } = await this.#http.post<{ user: User }>('/api/auth/become-seller');
    this.#user.value = user;
    return user;
  }
}
