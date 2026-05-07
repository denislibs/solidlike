export interface Store {
  id: string;
  slug: string;
  name: string;
  logo: string;            // url
  banner: string;          // url
  rating: number;          // 0..5
  reviewCount: number;
  description: string;
  city: string;
  yearFounded: number;
  shippingDays: { min: number; max: number };
}
