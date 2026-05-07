import { signal, derived, inject } from '@flint/core';
import type { PickupPoint } from '../domain/pickup-point.js';
import { HttpService } from './http.service.js';

const URL = '/src/data/pickup-points.json';
const DEMO_DELAY_MS = 600;

export class PickupPointRepository {
  #http = inject(HttpService);

  #points = signal<PickupPoint[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  #error = signal<string | null>(null);

  isLoading = derived(() => this.#status.value === 'loading' || this.#status.value === 'idle');
  isReady = derived(() => this.#status.value === 'ready');
  error = derived(() => this.#error.value);

  list(): PickupPoint[] { return this.#points.value; }

  byId(id: string): PickupPoint | undefined {
    return this.#points.value.find(p => p.id === id);
  }

  byCity(city: string): PickupPoint[] {
    return this.#points.value.filter(p => p.city === city);
  }

  cities(): string[] {
    return Array.from(new Set(this.#points.value.map(p => p.city)));
  }

  async load(): Promise<void> {
    if (this.#status.peek() === 'loading' || this.#status.peek() === 'ready') return;
    this.#status.value = 'loading';
    this.#error.value = null;
    try {
      const list = await this.#http.getJson<PickupPoint[]>(URL, { delayMs: DEMO_DELAY_MS });
      this.#points.value = list;
      this.#status.value = 'ready';
    } catch (e) {
      this.#error.value = e instanceof Error ? e.message : String(e);
      this.#status.value = 'error';
    }
  }
}
