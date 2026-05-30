import { signal, derived, inject } from '@flint/core';
import type { Store } from '~/features/stores/domain.js';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { AuthService } from '~/features/auth/auth.service.js';

export class StoreRepository {
  #http = inject(HttpService);
  #auth = inject(AuthService);
  #items = signal<Store[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  #error = signal<string | null>(null);

  isLoading = derived(() => this.#status.value === 'loading' || this.#status.value === 'idle');
  isReady = derived(() => this.#status.value === 'ready');
  error = derived(() => this.#error.value);

  constructor() {
    // Initial load + reload on auth changes so isFavorited gets populated/reset.
    let lastUserId: string | null | undefined;
    this.#auth.user.subscribe((u) => {
      const id = u?.id ?? null;
      if (id === lastUserId) return;
      lastUserId = id;
      void this.refresh();
    }, { immediate: true });
  }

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

  /** Patch a single store in cache (for optimistic favorite toggle). */
  patch(id: string, updates: Partial<Store>): void {
    this.#items.value = this.#items.peek().map(s => s.id === id ? { ...s, ...updates } : s);
  }

  /** Ad-hoc text search; does not affect the main `#items` cache. */
  async search(q: string, signal?: AbortSignal): Promise<Store[]> {
    if (!q.trim()) return [];
    return this.#http.getJson<Store[]>('/api/stores', { query: { q }, signal });
  }
}
