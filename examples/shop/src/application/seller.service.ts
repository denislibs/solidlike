import { signal, derived, inject } from '@flint/core';
import { HttpService } from '../infrastructure/http.service.js';
import { AuthService } from './auth.service.js';
import type { Store } from '../domain/store.js';
import type { Product } from '../domain/product.js';

export interface CreateStoreInput {
  name: string;
  description?: string;
  city?: string;
  yearFounded?: number;
  shippingMin?: number;
  shippingMax?: number;
  logo?: string;
  banner?: string;
}

export interface CreateProductInput {
  storeId: string;
  categoryId: string;
  name: string;
  brand: string;
  sku?: string;
  shortDescription?: string;
  description?: string;
  price: number;
  oldPrice?: number | null;
  images: string[];
  specs?: Record<string, string>;
  inStock?: boolean;
}

export class SellerService {
  #http = inject(HttpService);
  #auth = inject(AuthService);

  stores = signal<Store[]>([]);
  products = signal<Product[]>([]);
  #status = signal<'idle' | 'loading' | 'ready'>('idle');

  isReady = derived(() => this.#status.value === 'ready');

  constructor() {
    const handle = (u: { role: string } | null) => {
      if (u && (u.role === 'seller' || u.role === 'both')) void this.refresh();
      else { this.stores.value = []; this.products.value = []; this.#status.value = 'idle'; }
    };
    handle(this.#auth.user.peek());
    this.#auth.user.subscribe(handle);
  }

  async refresh(): Promise<void> {
    this.#status.value = 'loading';
    try {
      const [stores, products] = await Promise.all([
        this.#http.getJson<Store[]>('/api/seller/stores'),
        this.#http.getJson<Product[]>('/api/seller/products'),
      ]);
      this.stores.value = stores;
      this.products.value = products;
      this.#status.value = 'ready';
    } catch {
      this.#status.value = 'idle';
    }
  }

  async createStore(input: CreateStoreInput): Promise<Store> {
    const store = await this.#http.post<Store>('/api/seller/stores', input);
    this.stores.value = [store, ...this.stores.peek()];
    return store;
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    const product = await this.#http.post<Product>('/api/seller/products', input);
    this.products.value = [product, ...this.products.peek()];
    return product;
  }

  async deleteProduct(id: string): Promise<void> {
    await this.#http.delete(`/api/seller/products/${encodeURIComponent(id)}`);
    this.products.value = this.products.peek().filter(p => p.id !== id);
  }

  async uploadImage(file: File): Promise<string> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await this.#http.post<{ url: string }>('/api/upload/image', fd);
    return this.#http.uploadUrl(res.url);
  }
}
