export interface Customer {
  name: string;
  email: string;
  phone: string;
}

export interface Address {
  city: string;
  street: string;
  house: string;
  apartment?: string;
  postalCode: string;
}

export type DeliveryMethod = 'courier' | 'pickup';
