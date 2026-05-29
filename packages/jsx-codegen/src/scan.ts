import ts from 'typescript';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface ComponentDecl {
  /** Tag name (`@Component({ selector: 'my-card' })`). */
  selector: string;
  /** Exported class identifier. */
  className: string;
  /** Absolute path of the source file containing the class. */
  filePath: string;
  /** True if the class is exported (only exported classes can be imported
   *  into the generated .d.ts). */
  exported: boolean;
}

const TS_EXTENSIONS: ReadonlySet<string> = new Set(['.ts', '.tsx']);

/** Walk a directory, returning all .ts / .tsx files (skips node_modules,
 *  dist, hidden dirs). */
function listSourceFiles(root: string): string[] {
  const out: string[] = [];
  function walk(dir: string): void {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith('.') || entry === 'node_modules' || entry === 'dist') continue;
      const full = join(dir, entry);
      const s = statSync(full);
      if (s.isDirectory()) { walk(full); continue; }
      const ext = full.slice(full.lastIndexOf('.'));
      if (TS_EXTENSIONS.has(ext)) out.push(full);
    }
  }
  walk(root);
  return out;
}

/** Extract `@Component({ selector })` declarations from a single source file. */
export function scanFile(filePath: string, source?: string): ComponentDecl[] {
  const text = source ?? readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const decls: ComponentDecl[] = [];

  function visit(node: ts.Node): void {
    if (ts.isClassDeclaration(node) && node.name) {
      const className = node.name.text;
      const decoratorList = ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined;
      if (decoratorList) {
        for (const dec of decoratorList) {
          const sel = readSelector(dec);
          if (sel !== null) {
            const exported = hasExportModifier(node);
            decls.push({ selector: sel, className, filePath, exported });
            break; // one Component decorator per class
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return decls;
}

function hasExportModifier(node: ts.ClassDeclaration): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  if (!mods) return false;
  return mods.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
}

/** If `decorator` is a `@Component({ selector: '...' })` call, return the
 *  selector string. Otherwise return null. */
function readSelector(dec: ts.Decorator): string | null {
  const expr = dec.expression;
  if (!ts.isCallExpression(expr)) return null;
  // Decorator name: identifier check supports both `@Component(...)` and
  // some re-export aliases when used as `name`. Strict: require identifier
  // `Component`.
  const callee = expr.expression;
  const name = ts.isIdentifier(callee) ? callee.text : null;
  if (name !== 'Component') return null;
  const [arg] = expr.arguments;
  if (!arg || !ts.isObjectLiteralExpression(arg)) return null;
  for (const prop of arg.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = prop.name;
    const keyText = ts.isIdentifier(key) ? key.text
                  : ts.isStringLiteral(key) ? key.text
                  : null;
    if (keyText !== 'selector') continue;
    const init = prop.initializer;
    if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
      return init.text;
    }
    // Non-literal selector (variable, expression) — can't statically resolve;
    // emit a warning at the caller, skip this class.
    return null;
  }
  return null;
}

/** Scan a directory tree for all `@Component({ selector })` declarations. */
export function scanDirectory(root: string): ComponentDecl[] {
  const files = listSourceFiles(root);
  const all: ComponentDecl[] = [];
  for (const f of files) {
    all.push(...scanFile(f));
  }
  return all;
}

/** Detect duplicate selectors across the scanned set. Returns a map of
 *  selector → list of conflicting declarations. */
export function findConflicts(decls: readonly ComponentDecl[]): Map<string, ComponentDecl[]> {
  const bySelector = new Map<string, ComponentDecl[]>();
  for (const d of decls) {
    const list = bySelector.get(d.selector);
    if (list) list.push(d);
    else bySelector.set(d.selector, [d]);
  }
  const conflicts = new Map<string, ComponentDecl[]>();
  for (const [sel, list] of bySelector) {
    if (list.length > 1) conflicts.set(sel, list);
  }
  return conflicts;
}
