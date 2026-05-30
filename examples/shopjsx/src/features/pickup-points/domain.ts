export type PickupPointType = 'postamat' | 'partner-store' | 'flint-store';

export interface PickupPoint {
  id: string;
  name: string;
  type: PickupPointType;
  city: string;
  address: string;
  workingHours: string;
  metro?: string;       // ближайшее метро
  landmark?: string;    // ориентир
  rating: number;       // 0..5
}

export const PICKUP_TYPE_LABELS: Record<PickupPointType, string> = {
  postamat:        'Постамат',
  'partner-store': 'Партнёрский ПВЗ',
  'flint-store':   'Магазин Flint',
};

export const PICKUP_TYPE_BADGE: Record<PickupPointType, string> = {
  postamat:        'bg-amber-100 text-amber-800',
  'partner-store': 'bg-blue-100 text-blue-800',
  'flint-store':   'bg-emerald-100 text-emerald-800',
};
