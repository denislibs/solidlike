import type { Money } from './money.js';

export type Category = 'audio' | 'wearables' | 'photo' | 'home' | 'gaming' | 'accessories';

export interface Product {
  id: string;
  name: string;
  description: string;
  price: Money;
  category: Category;
  image: string;
  popularity: number;     // 0..100
  inStock: boolean;
  createdAt: string;      // ISO date
}

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'audio',       label: 'Аудио' },
  { id: 'wearables',   label: 'Гаджеты' },
  { id: 'photo',       label: 'Фото' },
  { id: 'home',        label: 'Дом' },
  { id: 'gaming',      label: 'Игры' },
  { id: 'accessories', label: 'Аксессуары' },
];
