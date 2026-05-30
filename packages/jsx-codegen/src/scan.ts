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
  /** Class identifiers listed in `@Component({ imports: [...] })`. Used by
   *  the JSX static validator to check that every dashed tag used in this
   *  component's render() resolves to a registered selector. */
  imports: string[];
  /** Custom-element-named tags (containing a dash) referenced by JSX
   *  literals in this class's render-related methods. Static lookup of
   *  `JsxElement`/`JsxSelfClosingElement` opening identifiers with a
   *  hyphen. Dynamic / computed tag names aren't tracked.
   *
   *  Tagged-template (`html\`...\``) usage is validated at runtime via the
   *  existing template walker — this field only covers JSX. */
  jsxTagsUsed: string[];
}

export interface JsxTagUse {
  /** The tag name as it appears in source (e.g. `'my-button'`). */
  tag: string;
  /** Line number (1-indexed) in the source file where the tag opens. */
  line: number;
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
          const decoratorInfo = readComponentDecorator(dec);
          if (decoratorInfo !== null) {
            const exported = hasExportModifier(node);
            const jsxTagsUsed = collectJsxTags(node);
            decls.push({
              selector: decoratorInfo.selector,
              className,
              filePath,
              exported,
              imports: decoratorInfo.imports,
              jsxTagsUsed,
            });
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

interface DecoratorInfo {
  selector: string;
  imports: string[];
}

/** If `decorator` is a `@Component({ selector: '...', imports?: [...] })` call,
 *  return its statically-readable selector + imports class identifiers.
 *  Otherwise return null. */
function readComponentDecorator(dec: ts.Decorator): DecoratorInfo | null {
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

  let selector: string | null = null;
  const imports: string[] = [];

  for (const prop of arg.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = prop.name;
    const keyText = ts.isIdentifier(key) ? key.text
                  : ts.isStringLiteral(key) ? key.text
                  : null;
    if (keyText === 'selector') {
      const init = prop.initializer;
      if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
        selector = init.text;
      }
      // Non-literal selector (variable, expression) — can't statically resolve.
    } else if (keyText === 'imports') {
      const init = prop.initializer;
      if (ts.isArrayLiteralExpression(init)) {
        for (const el of init.elements) {
          // Each entry should be an identifier (`MyButton`). Spread elements
          // and computed expressions can't be resolved statically — skip.
          if (ts.isIdentifier(el)) imports.push(el.text);
        }
      }
    }
  }

  if (selector === null) return null;
  return { selector, imports };
}

/** Walk every JSX literal in a class body (across all methods, including
 *  arrow functions and nested expressions) and collect tag names that
 *  contain a hyphen — i.e. Custom Element / Web Component tags. Standard
 *  HTML / SVG tags are skipped: they aren't subject to import validation.
 *
 *  Only static tag names are tracked. Dynamic JSX like
 *  `const T = mode === 'a' ? A : B; <T />` is ignored — there's no
 *  resolvable identifier.
 */
function collectJsxTags(classNode: ts.ClassDeclaration): string[] {
  const tags = new Set<string>();
  function visit(node: ts.Node): void {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tagName = node.tagName;
      // tagName can be an Identifier (uppercase = component in React land,
      // lowercase = intrinsic), PropertyAccessExpression (`Foo.Bar`), or
      // ThisExpression. We only care about lowercase identifiers with `-`.
      if (ts.isIdentifier(tagName)) {
        const t = tagName.text;
        if (t.includes('-')) tags.add(t);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(classNode);
  return [...tags];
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
