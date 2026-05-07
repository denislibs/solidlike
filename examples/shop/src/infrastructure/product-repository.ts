import type { Product, Category } from '../domain/product.js';
import productsJson from '../data/products.json' with { type: 'json' };

export class ProductRepository {
  #all: Product[] = (productsJson as Product[]).slice();

  list(): Product[] { return this.#all; }

  byId(id: string): Product | undefined {
    return this.#all.find(p => p.id === id);
  }

  byCategory(category: Category): Product[] {
    return this.#all.filter(p => p.category === category);
  }
}
