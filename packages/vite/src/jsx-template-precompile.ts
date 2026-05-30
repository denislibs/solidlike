/**
 * JSX → tagged-template precompile pass.
 *
 * For each JSX subtree whose root is an intrinsic (lowercase / kebab-case)
 * element or a Fragment, we serialise the static skeleton into a tagged
 * template literal `_$html\`<...>${expr}...\``. Dynamic expressions become
 * holes. Subtrees that we can't compile (PascalCase component / spread) are
 * left as JSX and fall through to the existing jsx() runtime via SWC's
 * automatic transform.
 *
 * Net effect: the same code paths that make `html\`\`` fast (cached parsed
 * template, importNode, point-update parts) now apply to JSX.
 */
import ts from 'typescript';

const HTML_IMPORT_LOCAL = '_$html';
const HTML_IMPORT_PATH = '@flint/core';

// Lowercased event names dispatched natively. JSX `onClick` becomes `click`
// when its lowercased rest is in this set; otherwise it stays camelCase
// (matches jsx-prop-routing.ts NATIVE_DOM_EVENTS).
const NATIVE_DOM_EVENTS = new Set([
  'click', 'dblclick', 'mousedown', 'mouseup', 'mousemove', 'mouseenter',
  'mouseleave', 'mouseover', 'mouseout', 'contextmenu', 'wheel',
  'keydown', 'keyup', 'keypress',
  'input', 'change', 'submit', 'reset', 'invalid',
  'focus', 'blur', 'focusin', 'focusout',
  'pointerdown', 'pointerup', 'pointermove', 'pointerenter', 'pointerleave',
  'pointerover', 'pointerout', 'pointercancel', 'gotpointercapture', 'lostpointercapture',
  'touchstart', 'touchend', 'touchmove', 'touchcancel',
  'drag', 'dragstart', 'dragend', 'dragenter', 'dragleave', 'dragover', 'drop',
  'scroll', 'load', 'error', 'abort', 'cancel', 'close',
  'animationstart', 'animationend', 'animationiteration', 'animationcancel',
  'transitionstart', 'transitionend', 'transitionrun', 'transitioncancel',
  'play', 'pause', 'ended', 'volumechange', 'timeupdate', 'loadedmetadata',
  'copy', 'cut', 'paste',
  'beforeinput', 'compositionstart', 'compositionupdate', 'compositionend',
]);

// HTML void elements — must self-close in HTML
const HTML_VOID = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

export interface PrecompileResult {
  code: string;
  transformed: boolean;
}

/**
 * Pre-transform a .tsx source: convert eligible JSX subtrees to `_$html` tagged
 * templates. Subtrees that can't be compiled (PascalCase / spread / etc.) are
 * left intact for SWC's downstream JSX→jsx() transform.
 */
export function precompileJsxToTemplate(source: string, filename: string): PrecompileResult {
  if (!filename.endsWith('.tsx')) return { code: source, transformed: false };
  // Quick reject — if file has no JSX-ish opener, skip the heavyweight AST.
  if (source.indexOf('<') < 0) return { code: source, transformed: false };

  const sf = ts.createSourceFile(
    filename, source, ts.ScriptTarget.ESNext, /*setParents*/ true, ts.ScriptKind.TSX,
  );

  let touched = false;
  const transformer: ts.TransformerFactory<ts.SourceFile> = (ctx) => {
    const visit: ts.Visitor = (node) => {
      // Try to compile JSX root nodes only — once we descend through a
      // converted node we don't visit its children again (they were folded
      // into the template literal). Non-compilable JSX nodes are recursed
      // via ts.visitEachChild so nested compilable subtrees still get caught.
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) {
        const compiled = tryCompileJsx(node, ctx);
        if (compiled) {
          touched = true;
          // Recurse into the substitutions — JSX inside arrow function
          // bodies, map callbacks, conditional branches still needs to be
          // compiled. Safe: substitutions live in expression position, so
          // returning a TaggedTemplateExpression is type-correct.
          return ts.visitEachChild(compiled, visit, ctx);
        }
        // Non-compilable JSX (PascalCase component / spread). Leave it for
        // SWC's jsx() transform. DO NOT recurse into children — descendant
        // compilable JSX nodes would be replaced with TaggedTemplate
        // expressions but the surrounding parent still expects JsxChild,
        // which fails ts.visitEachChild's type check.
        return node;
      }
      return ts.visitEachChild(node, visit, ctx);
    };
    return (sf) => ts.visitNode(sf, visit) as ts.SourceFile;
  };

  const result = ts.transform(sf, [transformer]);
  let out: ts.SourceFile = result.transformed[0]!;

  if (touched) {
    out = ensureHtmlImport(out, ctx_factory());
  }
  const printer = ts.createPrinter({
    removeComments: false,
    newLine: ts.NewLineKind.LineFeed,
  });
  const code = printer.printFile(out);
  result.dispose();
  return { code, transformed: touched };
}

// Convenience — ts.factory is the program-level singleton.
function ctx_factory() { return ts.factory; }

/**
 * Add `import { html as _$html } from '@flint/core';` at the top of the file
 * unless an identical local binding already exists.
 */
function ensureHtmlImport(sf: ts.SourceFile, f: ts.NodeFactory): ts.SourceFile {
  // Quick check — already imported under our local name?
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s)) continue;
    const mod = s.moduleSpecifier;
    if (!ts.isStringLiteral(mod) || mod.text !== HTML_IMPORT_PATH) continue;
    const nb = s.importClause?.namedBindings;
    if (!nb || !ts.isNamedImports(nb)) continue;
    for (const e of nb.elements) {
      if (e.name.text === HTML_IMPORT_LOCAL) return sf;
    }
  }
  const decl = f.createImportDeclaration(
    undefined,
    f.createImportClause(
      false,
      undefined,
      f.createNamedImports([
        f.createImportSpecifier(
          false,
          f.createIdentifier('html'),
          f.createIdentifier(HTML_IMPORT_LOCAL),
        ),
      ]),
    ),
    f.createStringLiteral(HTML_IMPORT_PATH),
  );
  return f.updateSourceFile(
    sf,
    [decl, ...sf.statements],
    sf.isDeclarationFile,
    sf.referencedFiles,
    sf.typeReferenceDirectives,
    sf.hasNoDefaultLib,
    sf.libReferenceDirectives,
  );
}

// ----------------------------------------------------------------------------
// JSX serialisation
// ----------------------------------------------------------------------------

/**
 * Accumulator while we walk a JSX subtree. `parts` holds the string segments
 * that will become template-literal quasis; `exprs` holds the values that go
 * between them. Invariant: parts.length === exprs.length + 1.
 */
interface Acc {
  parts: string[];
  exprs: ts.Expression[];
  appendStr(s: string): void;
  pushExpr(e: ts.Expression): void;
}

function makeAcc(): Acc {
  const parts: string[] = [''];
  const exprs: ts.Expression[] = [];
  return {
    parts,
    exprs,
    appendStr(s) { parts[parts.length - 1] += s; },
    pushExpr(e) { exprs.push(e); parts.push(''); },
  };
}

/**
 * Try to compile a JSX node into a tagged-template expression. Returns null
 * if the subtree contains anything we can't handle — caller leaves the JSX
 * alone for SWC to compile via jsx() runtime.
 */
function tryCompileJsx(
  node: ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment,
  ctx: ts.TransformationContext,
): ts.Expression | null {
  const acc = makeAcc();
  if (!serializeNode(node, acc, ctx)) return null;
  return buildTaggedTemplate(acc, ctx.factory);
}

function buildTaggedTemplate(acc: Acc, f: ts.NodeFactory): ts.Expression {
  const { parts, exprs } = acc;
  // No-substitution path
  if (exprs.length === 0) {
    return f.createTaggedTemplateExpression(
      f.createIdentifier(HTML_IMPORT_LOCAL),
      undefined,
      f.createNoSubstitutionTemplateLiteral(parts[0]!),
    );
  }
  const head = f.createTemplateHead(parts[0]!);
  const spans: ts.TemplateSpan[] = [];
  for (let i = 0; i < exprs.length; i++) {
    const last = i === exprs.length - 1;
    const literal = last
      ? f.createTemplateTail(parts[i + 1]!)
      : f.createTemplateMiddle(parts[i + 1]!);
    spans.push(f.createTemplateSpan(exprs[i]!, literal));
  }
  return f.createTaggedTemplateExpression(
    f.createIdentifier(HTML_IMPORT_LOCAL),
    undefined,
    f.createTemplateExpression(head, spans),
  );
}

/**
 * Recursively walk a JSX node, appending to `acc`. Returns false on
 * unsupported constructs (caller propagates failure up; tryCompileJsx returns
 * null in that case).
 */
function serializeNode(
  node: ts.Node,
  acc: Acc,
  ctx: ts.TransformationContext,
): boolean {
  if (ts.isJsxElement(node)) {
    const open = node.openingElement;
    const tag = getTagName(open.tagName);
    if (!tag) return false;
    acc.appendStr(`<${tag}`);
    if (!serializeAttributes(open.attributes, acc, ctx, tag)) return false;
    acc.appendStr(`>`);
    if (!serializeChildren(node.children, acc, ctx)) return false;
    acc.appendStr(`</${tag}>`);
    return true;
  }
  if (ts.isJsxSelfClosingElement(node)) {
    const tag = getTagName(node.tagName);
    if (!tag) return false;
    acc.appendStr(`<${tag}`);
    if (!serializeAttributes(node.attributes, acc, ctx, tag)) return false;
    if (HTML_VOID.has(tag)) {
      acc.appendStr(`>`);
    } else {
      // Closing form so XML parsers accept it; HTML parser ignores `/`.
      acc.appendStr(`></${tag}>`);
    }
    return true;
  }
  if (ts.isJsxFragment(node)) {
    return serializeChildren(node.children, acc, ctx);
  }
  return false;
}

/**
 * Lowercase-or-dashed identifier ⇒ compilable. PascalCase / qualified
 * (`A.B`) / non-identifier ⇒ leave as JSX.
 */
function getTagName(name: ts.JsxTagNameExpression): string | null {
  if (!ts.isIdentifier(name)) return null;
  const text = name.text;
  if (text.length === 0) return null;
  const first = text.charCodeAt(0);
  // Compilable when first char is lowercase ASCII letter. `kebab-case` ok.
  if (first >= 0x61 /* a */ && first <= 0x7a /* z */) return text;
  return null;
}

function serializeAttributes(
  attrs: ts.JsxAttributes,
  acc: Acc,
  ctx: ts.TransformationContext,
  tag: string,
): boolean {
  const isCustomElement = tag.includes('-');
  for (const a of attrs.properties) {
    if (ts.isJsxSpreadAttribute(a)) return false; // can't statically serialise

    // Property identifier name
    const rawName = a.name && ts.isIdentifier(a.name) ? a.name.text
      : (a.name && ts.isJsxNamespacedName(a.name)
          ? `${a.name.namespace.text}:${a.name.name.text}`
          : null);
    if (!rawName) return false;
    const name = mapAttrName(rawName);

    if (!a.initializer) {
      // Boolean shorthand: `<button disabled />`. Emit raw boolean attr.
      acc.appendStr(` ${name}`);
      continue;
    }
    const init = a.initializer;
    if (ts.isStringLiteral(init)) {
      acc.appendStr(` ${name}="${escapeAttr(init.text)}"`);
      continue;
    }
    if (ts.isJsxExpression(init)) {
      const expr = init.expression;
      if (!expr) {
        // `name={}` — invalid, but defensive: skip the attr
        continue;
      }
      // Inline string / numeric literals — write as static
      if (ts.isStringLiteral(expr) || (ts.isNoSubstitutionTemplateLiteral(expr))) {
        acc.appendStr(` ${name}="${escapeAttr(expr.text)}"`);
        continue;
      }
      if (ts.isNumericLiteral(expr)) {
        acc.appendStr(` ${name}="${expr.text}"`);
        continue;
      }
      // Dynamic value. JSX runtime's smart-routing sends dynamic plain
      // attributes on Custom Elements to the *property* setter; the
      // tagged-template parser doesn't replicate this — it would just
      // setAttribute. To preserve JSX semantics we promote the name to
      // `.prop` form (explicit property binding) when:
      //   - the tag is a Custom Element (contains a dash),
      //   - the attribute is a plain ident (no prefix like `bind:`/`@`/`?`/`.`)
      //   - it isn't a magic ident (key, ref) that the template path treats specially
      const promoteToProperty =
        isCustomElement &&
        !name.includes(':') &&
        !name.startsWith('@') &&
        !name.startsWith('.') &&
        !name.startsWith('?') &&
        name !== 'key' &&
        name !== 'ref' &&
        // Common DOM-only attributes that aren't properties on a custom
        // element either — leave them as attribute so global styling works.
        name !== 'class' &&
        name !== 'id' &&
        name !== 'slot' &&
        name !== 'style' &&
        name !== 'role' &&
        name !== 'part' &&
        !name.startsWith('aria-') &&
        !name.startsWith('data-');
      const writtenName = promoteToProperty ? `.${name}` : name;
      acc.appendStr(` ${writtenName}=`);
      acc.pushExpr(expr);
      continue;
    }
    return false;
  }
  return true;
}

function serializeChildren(
  children: readonly ts.JsxChild[],
  acc: Acc,
  ctx: ts.TransformationContext,
): boolean {
  for (const c of children) {
    if (ts.isJsxText(c)) {
      const text = normaliseJsxText(c.text);
      if (text) acc.appendStr(escapeText(text));
      continue;
    }
    if (ts.isJsxExpression(c)) {
      const expr = c.expression;
      if (!expr) continue; // `{}` — empty
      // Inline literal children
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
        acc.appendStr(escapeText(expr.text));
        continue;
      }
      if (ts.isNumericLiteral(expr)) {
        acc.appendStr(expr.text);
        continue;
      }
      acc.pushExpr(expr);
      continue;
    }
    if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c) || ts.isJsxFragment(c)) {
      // Recurse — if the child is compilable, inline it. If not, fold it
      // into a single expression hole (keep as JSX; SWC will compile later).
      const probe = makeAcc();
      const ok = serializeNode(c, probe, ctx);
      if (ok) {
        // Merge probe into acc
        mergeAcc(acc, probe);
      } else {
        // Fall back: leave the child as JSX. Wrap into a hole.
        // The JSX node itself becomes the expression — SWC react-jsx
        // transform will rewrite it to jsx(...).
        acc.pushExpr(c as ts.Expression);
      }
      continue;
    }
    return false;
  }
  return true;
}

function mergeAcc(dst: Acc, src: Acc): void {
  // dst.parts[last] += src.parts[0]
  // then push remaining src.exprs and src.parts[1..]
  dst.parts[dst.parts.length - 1] += src.parts[0]!;
  for (let i = 0; i < src.exprs.length; i++) {
    dst.exprs.push(src.exprs[i]!);
    dst.parts.push(src.parts[i + 1]!);
  }
}

// ----------------------------------------------------------------------------
// Helpers: name mapping, text normalisation, escaping
// ----------------------------------------------------------------------------

/**
 * Convert a JSX attribute name to the tagged-template equivalent.
 * - `onClick` → `@click` (native event, lowercased)
 * - `onCustomThing` → `@customThing` (custom event, first char lowered)
 * - everything else (class, id, bind:value, style:--var, attr:foo, prop:foo,
 *   ref, key, data-*, aria-*) → unchanged.
 */
function mapAttrName(raw: string): string {
  if (raw.length > 2 && raw.startsWith('on') && raw[2]!.toUpperCase() === raw[2]) {
    const rest = raw.slice(2);
    const lower = rest.toLowerCase();
    if (NATIVE_DOM_EVENTS.has(lower)) return `@${lower}`;
    return `@${rest[0]!.toLowerCase()}${rest.slice(1)}`;
  }
  return raw;
}

/**
 * JSX whitespace rules (simplified to match React/SWC):
 * - lines that are entirely whitespace are dropped
 * - other lines have leading/trailing whitespace collapsed to single space
 * - inter-line newlines become single space if non-whitespace content surrounds
 *
 * This is conservative: for HTML inline flow it's fine to leave a single
 * space; the rendered DOM matches what users expect from JSX literals.
 */
function normaliseJsxText(raw: string): string {
  const lines = raw.split('\n');
  const cleaned: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    // Trim each side EXCEPT for the first/last in single-line content
    if (i > 0) line = line.replace(/^[ \t]+/, '');
    if (i < lines.length - 1) line = line.replace(/[ \t]+$/, '');
    if (line.length > 0) cleaned.push(line);
  }
  return cleaned.join(' ');
}

function escapeAttr(s: string): string {
  // Attribute values are quoted with `"` — only escape that. Don't touch `&`:
  // the HTML parser decodes entities (`&nbsp;` etc.) at innerHTML time.
  return s.replace(/"/g, '&quot;');
}

function escapeText(s: string): string {
  // The output goes into a JS template literal that we hand to the HTML
  // parser via innerHTML. We need to escape:
  //   - backslash, backtick, ${ → would break the TemplateLiteral
  //   - `<` → would open a new HTML tag at innerHTML time
  // We do NOT escape `&`: it must pass through so HTML entities (`&nbsp;`,
  // `&amp;`, `&#x27;`) keep working.
  return s
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${')
    .replace(/</g, '&lt;');
}
