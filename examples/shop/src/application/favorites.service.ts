import { signal, derived, effect, inject } from '@flint/core';
import { Storage } from '../infrastructure/storage.js';

const KEY = 'flint:shop:favorites';

export class FavoritesService {
  #storage = inject(Storage);

  ids = signal<string[]>(this.#storage.read<string[]>(KEY) ?? []);

  count = derived(() => this.ids.value.length);

  constructor() {
    effect(() => {
      this.#storage.write(KEY, this.ids.value);
    });
  }

  has(productId: string): boolean {
    return this.ids.value.includes(productId);
  }

  toggle(productId: string): void {
    const cur = this.ids.value;
    this.ids.value = cur.includes(productId)
      ? cur.filter(id => id !== productId)
      : [...cur, productId];
  }

  add(productId: string): void {
    if (!this.has(productId)) this.ids.value = [...this.ids.value, productId];
  }

  remove(productId: string): void {
    this.ids.value = this.ids.value.filter(id => id !== productId);
  }

  clear(): void {
    this.ids.value = [];
  }
}
