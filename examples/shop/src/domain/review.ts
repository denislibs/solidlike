export interface Review {
  id: string;
  productId: string;
  author: string;
  authorAvatar?: string;
  rating: number;          // 1..5
  text: string;
  pros?: string;
  cons?: string;
  createdAt: string;       // ISO
  verified: boolean;       // verified purchase
}
