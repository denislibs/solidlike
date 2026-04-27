const warned = new Set<string>();

export function warnOnce(key: string, message: string, ...args: unknown[]): void {
  if (warned.has(key)) return;
  warned.add(key);
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(`[Flint] ${message}`, ...args);
  }
}

// Test-only helper to clear the dedup cache between tests.
export function _resetWarnings(): void {
  warned.clear();
}
