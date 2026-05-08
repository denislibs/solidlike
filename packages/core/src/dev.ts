/**
 * Dev-mode utilities. Default ON in development; production builds (or apps
 * that minify away console output) can call `setDevMode(false)` once at
 * startup. Each warning is deduplicated by key so logs stay quiet under
 * repeated re-renders.
 */

let devMode = true;

/** Toggle dev-mode warnings globally. */
export function setDevMode(enabled: boolean): void {
  devMode = enabled;
}

/** Whether dev-mode is currently active. */
export function isDevMode(): boolean {
  return devMode;
}

const warned = new Set<string>();

export function warnOnce(key: string, message: string, ...args: unknown[]): void {
  if (!devMode) return;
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

/**
 * Walk a host's rendered subtree, log a warning for every custom-element-named
 * tag (contains a dash) that hasn't been registered yet. This catches the
 * "forgot to add to imports" mistake at first paint, with one warning per
 * unique tag name.
 */
export function validateRegisteredTags(host: Element | ShadowRoot, ownerSelector: string): void {
  if (!devMode) return;
  if (typeof customElements === 'undefined') return;
  const all = host.querySelectorAll('*');
  for (const el of all) {
    const tag = el.tagName.toLowerCase();
    if (!tag.includes('-')) continue;
    if (customElements.get(tag) != null) continue;
    warnOnce(
      `unknown:${tag}:${ownerSelector}`,
      `<${tag}> is not registered. <${ownerSelector}> uses it but didn't list it in imports: [...]. Add the class to imports, or import the module that defines it.`,
    );
  }
}
