import type { ComponentDecl } from './scan.js';

export interface JsxTagIssue {
  /** The component whose JSX references an unregistered tag. */
  component: ComponentDecl;
  /** The dashed tag name used in JSX. */
  tag: string;
  /** Why we flagged it:
   *  - `not-imported`: tag's owning class is known in this project, but the
   *    component didn't list it in `imports: []`.
   *  - `unknown`: no class in this project declares this selector. Either
   *    it's from an external package (no static info), or genuinely a typo.
   *    We surface this as a soft warning so cross-package tags don't drown
   *    the validator in false positives. */
  reason: 'not-imported' | 'unknown';
  /** When `reason === 'not-imported'`, the class name that owns this tag. */
  owningClass?: string;
}

/**
 * Static validation: for every `@Component` class with JSX, check that every
 * dashed tag used in its `render()` resolves to a class listed in its
 * `imports: [...]`.
 *
 * Pure function over the scanner output — no I/O, no AST work. Run after
 * `scanDirectory()` and surface the issues however you like (Vite plugin
 * warnings, CLI report, CI gate, etc.).
 */
export function validateJsxTags(decls: readonly ComponentDecl[]): JsxTagIssue[] {
  // Build selector → className map across the whole project. The same
  // selector should appear once (duplicates are reported by `findConflicts`
  // separately); if we see duplicates we keep the first.
  const selectorToClass = new Map<string, string>();
  for (const d of decls) {
    if (!selectorToClass.has(d.selector)) selectorToClass.set(d.selector, d.className);
  }
  // Reverse map: className → selector. Used to resolve `imports: [Foo]` →
  // 'foo-tag'.
  const classToSelector = new Map<string, string>();
  for (const d of decls) classToSelector.set(d.className, d.selector);

  const issues: JsxTagIssue[] = [];
  for (const d of decls) {
    // Selectors registered by THIS component via imports.
    const registered = new Set<string>();
    for (const className of d.imports) {
      const sel = classToSelector.get(className);
      if (sel) registered.add(sel);
      // Unknown class identifier in imports — could be from another package.
      // Don't error; the codegen elsewhere may complain about unknown class
      // refs, but this validator stays focused on JSX-tag <-> imports.
    }

    for (const tag of d.jsxTagsUsed) {
      if (registered.has(tag)) continue;            // present in imports ✓
      const owningClass = selectorToClass.get(tag);
      if (owningClass) {
        // Tag is declared somewhere in the project but not imported here.
        issues.push({
          component: d,
          tag,
          reason: 'not-imported',
          owningClass,
        });
      } else {
        // Tag not declared anywhere in this project. Could be external
        // (e.g. <router-link>) or a typo. Mark as soft warning.
        issues.push({ component: d, tag, reason: 'unknown' });
      }
    }
  }
  return issues;
}

/**
 * Format an issue into a one-liner suitable for a Vite log / CLI output.
 * Includes file path so editors with click-to-jump can navigate.
 */
export function formatIssue(issue: JsxTagIssue): string {
  const where = `<${issue.component.selector}> in ${issue.component.filePath}`;
  if (issue.reason === 'not-imported') {
    return (
      `<${issue.tag}> is used in ${where} but not declared in imports: [...]. ` +
      `Add ${issue.owningClass} to imports.`
    );
  }
  return (
    `<${issue.tag}> is used in ${where} but no @Component in the project ` +
    `declares this selector. If it's from another package, this warning ` +
    `is harmless; otherwise check for typos.`
  );
}
