/**
 * `cn(...)` — concise CSS class composition, in the same vein as the popular
 * `classnames` / `clsx` libraries.
 *
 * Accepts strings, numbers, arrays (recursively), and objects where
 * `{ key: truthy }` adds `key` to the result. Falsy values (`null`,
 * `undefined`, `false`, empty strings) are skipped — making `&&` and
 * ternaries natural to use.
 *
 * @example
 *   cn('btn', 'primary')                     // 'btn primary'
 *   cn('btn', condition && 'active')         // 'btn active' | 'btn'
 *   cn('btn', { primary: true, large: big }) // 'btn primary' (+ 'large' if big)
 *   cn(['btn', isHero && 'hero'])            // 'btn hero' | 'btn'
 *   cn(null, undefined, false)               // ''
 *
 * Inside a Flint component this pairs naturally with `derived()`:
 *
 *   #className = derived(() => cn(
 *     styles.btn,
 *     this.variant.value !== 'primary' && styles[this.variant.value],
 *     { [styles.disabled]: this.disabled.value },
 *   ));
 */

export type ClassValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | ClassRecord
  | ClassValue[];

export interface ClassRecord {
  readonly [key: string]: unknown;
}

export function cn(...args: ClassValue[]): string {
  let out = '';
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    const part = resolve(arg);
    if (part) out = out ? `${out} ${part}` : part;
  }
  return out;
}

function resolve(value: ClassValue): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return value ? String(value) : '';
  if (Array.isArray(value)) return cn(...value);
  if (typeof value === 'object' && value !== null) {
    let out = '';
    for (const k in value) {
      if ((value as ClassRecord)[k]) out = out ? `${out} ${k}` : k;
    }
    return out;
  }
  return '';
}
