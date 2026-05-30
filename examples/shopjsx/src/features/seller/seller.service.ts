import { signal, derived, inject } from '@flint/core';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { StoreRepository } from '~/features/stores/repository.js';
import { ProductRepository } from '~/features/products/repository.js';
import { AuthService } from '~/features/auth/auth.service.js';
import type { Store } from '~/features/stores/domain.js';
import type { Product } from '~/features/products/domain.js';
import type { OrderStatus } from '~/features/orders/domain.js';

export interface SellerOrderItem {
  productId: string;
  quantity: number;
  price: number;
  name: string;
  image: string;
  isMine: boolean;
  storeName: string;
}

export interface SellerOrder {
  id: string;
  status: OrderStatus;
  deliveryMethod: 'courier' | 'pickup';
  deliveryAddress: string | null;
  pickupPointId: string | null;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  paymentMethod: string;
  subtotal: number;
  shipping: number;
  total: number;
  createdAt: string;
  paidAt: string | null;
  assembledAt: string | null;
  packedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  items: SellerOrderItem[];
  myItemsCount: number;
  myItemsTotal: number;
}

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
  #storeRepo = inject(StoreRepository);
  #productRepo = inject(ProductRepository);

  stores = signal<Store[]>([]);
  products = signal<Product[]>([]);
  orders = signal<SellerOrder[]>([]);
  #status = signal<'idle' | 'loading' | 'ready'>('idle');

  isReady = derived(() => this.#status.value === 'ready');

  constructor() {
    const handle = (u: { role: string } | null) => {
      if (u && (u.role === 'seller' || u.role === 'both')) void this.refresh();
      else { this.stores.value = []; this.products.value = []; this.#status.value = 'idle'; }
    };
    this.#auth.user.subscribe(handle, { immediate: true });
  }

  async refresh(): Promise<void> {
    this.#status.value = 'loading';
    try {
      const [stores, products, orders] = await Promise.all([
        this.#http.getJson<Store[]>('/api/seller/stores'),
        this.#http.getJson<Product[]>('/api/seller/products'),
        this.#http.getJson<SellerOrder[]>('/api/seller/orders'),
      ]);
      this.stores.value = stores;
      this.products.value = products;
      this.orders.value = orders;
      this.#status.value = 'ready';
    } catch {
      this.#status.value = 'idle';
    }
  }

  async refreshOrders(): Promise<void> {
    this.orders.value = await this.#http.getJson<SellerOrder[]>('/api/seller/orders');
  }

  /** Fetch a single seller order; also patches the cached list if present.
   *  Accepts an optional AbortSignal so a stale fetch can be cancelled. */
  async getOrder(id: string, signal?: AbortSignal): Promise<SellerOrder> {
    const order = await this.#http.getJson<SellerOrder>(
      `/api/seller/orders/${encodeURIComponent(id)}`,
      { signal },
    );
    this.#patchOrder(id, order);
    return order;
  }

  async advanceOrder(id: string): Promise<SellerOrder> {
    const updated = await this.#http.post<SellerOrder>(`/api/seller/orders/${encodeURIComponent(id)}/advance`);
    this.#patchOrder(id, updated);
    return updated;
  }

  async cancelOrder(id: string): Promise<SellerOrder> {
    const updated = await this.#http.post<SellerOrder>(`/api/seller/orders/${encodeURIComponent(id)}/cancel`);
    this.#patchOrder(id, updated);
    return updated;
  }

  #patchOrder(id: string, updated: SellerOrder): void {
    const list = this.orders.peek();
    const idx = list.findIndex(o => o.id === id);
    this.orders.value = idx === -1
      ? [updated, ...list]
      : list.map(o => o.id === id ? updated : o);
  }

  async createStore(input: CreateStoreInput): Promise<Store> {
    const store = await this.#http.post<Store>('/api/seller/stores', input);
    this.stores.value = [store, ...this.stores.peek()];
    void this.#storeRepo.refresh();
    return store;
  }

  async updateStore(id: string, input: Partial<CreateStoreInput>): Promise<Store> {
    const store = await this.#http.patch<Store>(`/api/seller/stores/${encodeURIComponent(id)}`, input);
    this.stores.value = this.stores.peek().map(s => s.id === id ? store : s);
    this.#storeRepo.patch(id, store);
    return store;
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    const product = await this.#http.post<Product>('/api/seller/products', input);
    this.products.value = [product, ...this.products.peek()];
    this.#productRepo.upsert(product);
    return product;
  }

  async updateProduct(id: string, input: Partial<CreateProductInput>): Promise<Product> {
    const product = await this.#http.patch<Product>(`/api/seller/products/${encodeURIComponent(id)}`, input);
    this.products.value = this.products.peek().map(p => p.id === id ? product : p);
    this.#productRepo.upsert(product);
    return product;
  }

  async deleteProduct(id: string): Promise<void> {
    await this.#http.delete(`/api/seller/products/${encodeURIComponent(id)}`);
    this.products.value = this.products.peek().filter(p => p.id !== id);
    this.#productRepo.removeFromCache(id);
  }

  async uploadImage(file: File): Promise<string> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await this.#http.post<{ url: string }>('/api/upload/image', fd);
    return this.#http.uploadUrl(res.url);
  }
}
