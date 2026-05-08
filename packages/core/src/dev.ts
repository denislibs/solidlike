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
 * tag (contains a dash) that hasn't been registered yet. Catches the
 * "forgot to add to imports" mistake at first paint, with one warning per
 * unique tag name.
 *
 * Scope rules:
 * - Walk descends through native HTML elements, but **stops at custom
 *   elements** (their internal tags are their own component's responsibility).
 *   This makes slot pass-through transparent: when `<my-page>` puts content
 *   inside `<my-card>`, the page's validator visits `<my-card>` and skips
 *   descent — slot-projected children inside the card never blame the page.
 * - Light-DOM children captured before mount (passed via `excludeNodes`)
 *   are also skipped. They came from the parent's render — the parent is
 *   responsible for them. The receiving component never validates slot
 *   content it didn't itself produce.
 */
export function validateRegisteredTags(
  host: Element | ShadowRoot,
  ownerSelector: string,
  excludeNodes?: ReadonlySet<Node>,
): void {
  if (!devMode) return;
  if (typeof customElements === 'undefined') return;

  const visit = (parent: Element | ShadowRoot): void => {
    for (const child of parent.children) {
      if (excludeNodes && excludeNodes.has(child)) continue;
      const tag = child.tagName.toLowerCase();
      const isCustom = tag.includes('-');
      if (isCustom) {
        if (customElements.get(tag) == null) {
          warnOnce(
            `unknown:${tag}:${ownerSelector}`,
            `<${tag}> is not registered. <${ownerSelector}> uses it but didn't list it in imports: [...]. Add the class to imports, or import the module that defines it.`,
          );
        }
        // Don't descend into custom elements — their own connectedCallback
        // validates their template independently.
        continue;
      }
      visit(child);
    }
  };

  visit(host);
}
