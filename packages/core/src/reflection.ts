import { isSignal, camelToKebab } from './utils.js';
import { CTX_SIGNAL, INPUT, type Signal, type TypeHint } from './types.js';

export interface ReflectedField {
  prop: string;
  attr: string;
  type: TypeHint;
}

const REFLECTED = Symbol.for('flint.reflected');
const probing = new Set<Function>();
let _probeCounter = 0;

function isBeingProbed(Cls: Function): boolean {
  let c: Function | null = Cls;
  while (c !== null && c !== Function.prototype) {
    if (probing.has(c)) return true;
    c = Object.getPrototypeOf(c) as Function | null;
  }
  return false;
}

export function discoverReflected(Cls: typeof HTMLElement): ReflectedField[] {
  const cached = Object.prototype.hasOwnProperty.call(Cls, REFLECTED)
    ? (Cls as unknown as Record<symbol, unknown>)[REFLECTED] as ReflectedField[]
    : undefined;
  if (cached) return cached;
  // Break the cycle: when the Component constructor calls discoverReflected on
  // the probe subclass, its ancestor (the original Cls) is already in probing.
  if (isBeingProbed(Cls)) return [];

  probing.add(Cls);
  try {
    // Use a subclass + temp tag to probe via document.createElement (avoids
    // the "no owner document" error from bare `new Cls()` in happy-dom).
    class ProbeClass extends (Cls as unknown as typeof HTMLElement) {}
    const tempTag = `x-flint-probe-${_probeCounter++}`;
    customElements.define(tempTag, ProbeClass as unknown as CustomElementConstructor);
    const probe = document.createElement(tempTag) as unknown as Record<string, unknown>;

    const result: ReflectedField[] = [];
    for (const key of Object.keys(probe)) {
      const value = probe[key];
      if (!isSignal(value)) continue;
      if ((value as unknown as Record<symbol, unknown>)[CTX_SIGNAL] === true) continue;
      if ((value as unknown as Record<symbol, unknown>)[INPUT] !== true) continue;
      const initial = (value as Signal<unknown>).peek();
      const hint = (value as { _typeHint?: TypeHint })._typeHint;
      const type = inferType(initial, hint);
      result.push({ prop: key, attr: camelToKebab(key), type });
    }
    (Cls as unknown as Record<symbol, unknown>)[REFLECTED] = result;
    return result;
  } finally {
    probing.delete(Cls);
  }
}

export function inferType(initial: unknown, hint?: TypeHint): TypeHint {
  if (hint) return hint;
  if (typeof initial === 'number') return Number;
  if (typeof initial === 'boolean') return Boolean;
  if (typeof initial === 'string') return String;
  if (typeof initial === 'object' && initial !== null) return Object;
  throw new Error('Flint: cannot infer attribute type from null/undefined; pass { type } in input options');
}

export function parseAttr(value: string | null, type: TypeHint): unknown {
  if (value === null) return null;
  if (type === Number)  return Number(value);
  if (type === Boolean) return value !== null;
  if (type === String)  return value;
  if (type === Object)  { try { return JSON.parse(value); } catch { return value; } }
  return value;
}

export function serializeAttr(value: unknown, type: TypeHint): string | null {
  if (value == null) return null;
  if (type === Boolean) return value ? '' : null;
  if (type === Object)  return JSON.stringify(value);
  return String(value);
}
