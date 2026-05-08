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
 * Validate that every custom-element-named tag this component's render()
 * statically produced is declared in its `imports: [...]`. Pure set check
 * over template-static analysis — no DOM walking, no descent into children.
 *
 * Why static-only:
 * - Tags written in your template literal are YOUR component's render output,
 *   regardless of where they end up after slot projection. If you put a
 *   `<router-link>` between `<my-card>` opening/closing tags, you're rendering
 *   it — even if `<my-card>` projects it into a slot.
 * - Tags rendered by your child components (their own templates, not what
 *   you passed to their slots) are THEIR responsibility — they're not in
 *   your fragment, they're in the child's fragment.
 * - This is the cleanest attribution: each component is responsible exactly
 *   for the tags written in its own `html\`...\`` literal.
 *
 * Edge case: tags inside nested `${html\`...\`}` parts aren't statically
 * analysed in the outer template — they belong to the inner TemplateResult
 * and get attributed to whichever component's render() spawned them.
 */
export function validateRegisteredTags(
  customTags: ReadonlySet<string>,
  ownerSelector: string,
  allowedSelectors: ReadonlySet<string>,
): void {
  if (!devMode) return;
  for (const tag of customTags) {
    if (allowedSelectors.has(tag)) continue;
    warnOnce(
      `unknown:${tag}:${ownerSelector}`,
      `<${tag}> is used in <${ownerSelector}>'s template but not declared in its imports: [...]. Add the class to imports.`,
    );
  }
}
