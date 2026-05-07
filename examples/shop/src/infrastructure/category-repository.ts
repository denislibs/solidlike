import { signal, derived, inject } from '@flint/core';
import type { Category } from '../domain/category.js';
import { HttpService } from './http.service.js';

export class CategoryRepository {
  #http = inject(HttpService);
  #items = signal<Category[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  #error = signal<string | null>(null);

  isLoading = derived(() => this.#status.value === 'loading' || this.#status.value === 'idle');
  isReady = derived(() => this.#status.value === 'ready');
  error = derived(() => this.#error.value);

  constructor() { void this.load(); }

  list(): Category[] { return this.#items.value; }
  bySlug(slug: string): Category | undefined { return this.#items.value.find(c => c.slug === slug); }
  byId(id: string): Category | undefined { return this.#items.value.find(c => c.id === id); }

  async load(): Promise<void> {
    if (this.#status.peek() === 'loading' || this.#status.peek() === 'ready') return;
    this.#status.value = 'loading';
    try {
      this.#items.value = await this.#http.getJson<Category[]>('/api/categories');
      this.#status.value = 'ready';
    } catch (e) {
      this.#error.value = e instanceof Error ? e.message : String(e);
      this.#status.value = 'error';
    }
  }
}
