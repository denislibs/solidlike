import type { Money } from '~/shared/domain/money.js';

// Product catalog entry — marketplace-style: multiple images, specs, brand, store, rating.
export interface Product {
  id: string;
  name: string;
  brand: string;
  sku: string;
  shortDescription: string;
  description: string;
  price: Money;
  oldPrice?: Money;             // for discount display; undefined = no discount
  categoryId: string;           // slug from Category
  storeId: string;              // id from Store
  images: string[];             // first is primary; cards use [0]
  specs: Record<string, string>;
  popularity: number;           // 0..100
  rating: number;               // 0..5
  reviewCount: number;
  inStock: boolean;
  createdAt: string;            // ISO date
}

export function discountPercent(p: Product): number {
  if (!p.oldPrice || p.oldPrice <= p.price) return 0;
  return Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100);
}
