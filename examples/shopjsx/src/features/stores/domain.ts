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

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  return String(n);
}
