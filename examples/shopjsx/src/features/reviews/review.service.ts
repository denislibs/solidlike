import { inject } from '@flint/core';
import { ReviewRepository } from '~/features/reviews/repository.js';
import type { Review } from '~/features/reviews/domain.js';

export class ReviewService {
  #repo = inject(ReviewRepository);

  isLoading = this.#repo.isLoading;

  byProductId(productId: string): Review[] {
    return this.#repo.byProductId(productId);
  }

  loadForProduct(productId: string): Promise<Review[]> {
    return this.#repo.loadForProduct(productId);
  }
}
