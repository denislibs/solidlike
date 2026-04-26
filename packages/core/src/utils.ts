import { SIGNAL, type Signal } from './types.js';

export function isSignal(value: unknown): value is Signal<unknown> {
  return typeof value === 'object'
    && value !== null
    && (value as Record<symbol, unknown>)[SIGNAL] === true;
}

export function camelToKebab(name: string): string {
  return name.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
}
