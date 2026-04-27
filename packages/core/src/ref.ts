export interface RefObject<T> { current: T | null; }
export type Ref<T> = RefObject<T> | ((el: T | null) => void);

export function ref<T = Element>(): RefObject<T> {
  return { current: null };
}
