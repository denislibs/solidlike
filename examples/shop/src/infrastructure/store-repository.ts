import { signal, derived, inject } from '@flint/core';
import type { Store } from '../domain/store.js';
import { HttpService } from './http.service.js';

export class StoreRepository {
  #http = inject(HttpService);
  #items = signal<Store[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  #error = signal<string | null>(null);

  isLoading = derived(() => this.#status.value === 'loading' || this.#status.value === 'idle');
  isReady = derived(() => this.#status.value === 'ready');
  error = derived(() => this.#error.value);

  constructor() { void this.load(); }

  list(): Store[] { return this.#items.value; }
  bySlug(slug: string): Store | undefined { return this.#items.value.find(s => s.slug === slug); }
  byId(id: string): Store | undefined { return this.#items.value.find(s => s.id === id); }

  async load(): Promise<void> {
    if (this.#status.peek() === 'loading' || this.#status.peek() === 'ready') return;
    this.#status.value = 'loading';
    try {
      this.#items.value = await this.#http.getJson<Store[]>('/api/stores');
      this.#status.value = 'ready';
    } catch (e) {
      this.#error.value = e instanceof Error ? e.message : String(e);
      this.#status.value = 'error';
    }
  }

  /** Refresh after seller-side mutations. */
  async refresh(): Promise<void> {
    this.#status.value = 'idle';
    return this.load();
  }
}
