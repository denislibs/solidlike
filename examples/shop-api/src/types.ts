export interface Category {
  id: string;
  slug: string;
  name: string;
  icon: string;
  description: string | null;
}

export interface Store {
  id: string;
  slug: string;
  name: string;
  subtitle: string;
  logo: string;
  banner: string;
  rating: number;
  reviewCount: number;
  description: string;
  city: string;
  yearFounded: number;
  shippingDays: { min: number; max: number };
  favoriteCount: number;
  orderCount: number;
  isFavorited?: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
  storeId: string;
  name: string;
  brand: string;
  sku: string;
  shortDescription: string;
  description: string;
  price: number;
  oldPrice: number | null;
  images: string[];
  specs: Record<string, string>;
  popularity: number;
  rating: number;
  reviewCount: number;
  inStock: boolean;
  createdAt: string;
}

export interface Review {
  id: string;
  productId: string;
  author: string;
  rating: number;
  text: string;
  pros: string | null;
  cons: string | null;
  verified: boolean;
  createdAt: string;
}

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: 'buyer' | 'seller' | 'both';
}
