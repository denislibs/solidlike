import { signal } from '@flint/core';
import { persisted } from '@flint/store';

const MAX = 12;

/**
 * Tracks recently viewed product IDs in localStorage. The latest visit moves
 * to the front; duplicates collapse; the list is trimmed to MAX entries.
 *
 * No server roundtrip — this is pure client-side history.
 */
export class RecentService {
  /** IDs in most-recently-viewed order. */
  ids = persisted(signal<string[]>([]), { key: 'shop:recent-ids', version: 1 });

  /** Record a visit. Hoists the id to the front and trims the tail. */
  record(productId: string): void {
    const list = this.ids.peek();
    const next = [productId, ...list.filter(id => id !== productId)].slice(0, MAX);
    this.ids.value = next;
  }

  clear(): void {
    this.ids.value = [];
  }
}
