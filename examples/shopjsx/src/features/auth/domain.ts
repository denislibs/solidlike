export interface User {
  id: string;
  email: string;
  name: string;
  role: 'buyer' | 'seller' | 'both';
}

export function isSeller(user: User | null): boolean {
  return user?.role === 'seller' || user?.role === 'both';
}
