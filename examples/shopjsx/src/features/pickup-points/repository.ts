import { signal, derived, inject, resource } from '@flint/core';
import type { PickupPoint } from '~/features/pickup-points/domain.js';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { PICKUP_POINTS_URL, PICKUP_POINTS_DEMO_DELAY_MS } from '~/shared/infrastructure/tokens.js';

/**
 * Pickup points are only needed on checkout / seller-order pages, so the
 * fetch is gated by `#enabled`. Callers flip the gate with `load()` (which
 * is idempotent — the resource won't refetch if it already has data).
 */
export class PickupPointRepository {
  #http = inject(HttpService);
  #url = inject(PICKUP_POINTS_URL);
  #delay = inject(PICKUP_POINTS_DEMO_DELAY_MS);

  #enabled = signal(false);

  #res = resource<PickupPoint[]>(
    (signal) => {
      if (!this.#enabled.value) return Promise.resolve([] as PickupPoint[]);
      return this.#http.getJson<PickupPoint[]>(this.#url, { delayMs: this.#delay, signal });
    },
    { initialValue: [] },
  );

  isLoading = derived(() => this.#enabled.value && this.#res.loading.value);
  isReady = derived(() =>
    this.#enabled.value && !this.#res.loading.value && this.#res.error.value === null
  );
  error = derived<string | null>(() => {
    const e = this.#res.error.value;
    if (!e) return null;
    return e instanceof Error ? e.message : String(e);
  });

  list(): PickupPoint[] { return this.#res.data.value ?? []; }
  byId(id: string): PickupPoint | undefined { return this.list().find(p => p.id === id); }
  byCity(city: string): PickupPoint[] { return this.list().filter(p => p.city === city); }
  cities(): string[] { return Array.from(new Set(this.list().map(p => p.city))); }

  /** Idempotent — first call triggers a fetch, subsequent calls are no-ops. */
  load(): void {
    if (this.#enabled.peek()) return;
    this.#enabled.value = true;
  }
}
