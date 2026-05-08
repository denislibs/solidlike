import type { Category, Store, Product, Review } from './types.js';

interface CategoryRow { id: string; slug: string; name: string; icon: string; description: string | null }
interface StoreRow { id: string; slug: string; name: string; subtitle: string; logo: string; banner: string; rating: number; review_count: number; description: string; city: string; year_founded: number; shipping_min: number; shipping_max: number; favorite_count: number; order_count: number; is_favorited?: number }
interface ProductRow { id: string; category_id: string; store_id: string; name: string; brand: string; sku: string; short_description: string; description: string; price: number; old_price: number | null; images: string; specs: string; popularity: number; rating: number; review_count: number; in_stock: number; created_at: string }
interface ReviewRow { id: string; product_id: string; author: string; rating: number; text: string; pros: string | null; cons: string | null; verified: number; created_at: string }

export function categoryFromRow(row: CategoryRow): Category {
  return { id: row.id, slug: row.slug, name: row.name, icon: row.icon, description: row.description };
}

export function storeFromRow(row: StoreRow): Store {
  return {
    id: row.id, slug: row.slug, name: row.name,
    subtitle: row.subtitle ?? 'Официальная витрина бренда',
    logo: row.logo, banner: row.banner,
    rating: row.rating, reviewCount: row.review_count,
    description: row.description, city: row.city,
    yearFounded: row.year_founded,
    shippingDays: { min: row.shipping_min, max: row.shipping_max },
    favoriteCount: row.favorite_count ?? 0,
    orderCount: row.order_count ?? 0,
    ...(row.is_favorited !== undefined ? { isFavorited: row.is_favorited === 1 } : {}),
  };
}

export function productFromRow(row: ProductRow): Product {
  return {
    id: row.id, categoryId: row.category_id, storeId: row.store_id,
    name: row.name, brand: row.brand, sku: row.sku,
    shortDescription: row.short_description, description: row.description,
    price: row.price, oldPrice: row.old_price,
    images: JSON.parse(row.images), specs: JSON.parse(row.specs),
    popularity: row.popularity, rating: row.rating, reviewCount: row.review_count,
    inStock: row.in_stock === 1, createdAt: row.created_at,
  };
}

export function reviewFromRow(row: ReviewRow): Review {
  return {
    id: row.id, productId: row.product_id, author: row.author,
    rating: row.rating, text: row.text, pros: row.pros, cons: row.cons,
    verified: row.verified === 1, createdAt: row.created_at,
  };
}
