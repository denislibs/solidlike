import { signal, derived, inject } from '@flint/core';
import type { Product, Category } from '../domain/product.js';
import { HttpService } from './http.service.js';

const PRODUCTS_URL = '/src/data/products.json';
// Artificial delay so the skeleton state is clearly visible in the demo.
// In a real app this would be 0 (no artificial delay).
const DEMO_FETCH_DELAY_MS = 1500;

export class ProductRepository {
  #http = inject(HttpService);

  #products = signal<Product[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  #error = signal<string | null>(null);

  isLoading = derived(() => this.#status.value === 'loading' || this.#status.value === 'idle');
  isReady = derived(() => this.#status.value === 'ready');
  error = derived(() => this.#error.value);

  constructor() {
    void this.load();
  }

  list(): Product[] { return this.#products.value; }

  byId(id: string): Product | undefined {
    return this.#products.value.find(p => p.id === id);
  }

  byCategory(category: Category): Product[] {
    return this.#products.value.filter(p => p.category === category);
  }

  async load(): Promise<void> {
    if (this.#status.peek() === 'loading' || this.#status.peek() === 'ready') return;
    this.#status.value = 'loading';
    this.#error.value = null;
    try {
      const list = await this.#http.getJson<Product[]>(PRODUCTS_URL, { delayMs: DEMO_FETCH_DELAY_MS });
      this.#products.value = list;
      this.#status.value = 'ready';
    } catch (e) {
      this.#error.value = e instanceof Error ? e.message : String(e);
      this.#status.value = 'error';
    }
  }
}
