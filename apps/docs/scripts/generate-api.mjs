#!/usr/bin/env node
// Run TypeDoc once, then mirror the markdown output into both locale
// content trees (en + ru). API symbol names are not translated, but each
// locale needs its own copy because Starlight scopes autogenerate per locale.
import { rmSync, mkdirSync, readdirSync, readFileSync, statSync, copyFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const typedocOut = join(root, '.typedoc-out');
const enOut = join(root, 'src/content/docs/en/api/generated');
const ruOut = join(root, 'src/content/docs/ru/api/generated');

console.log('▶ Running TypeDoc…');
rmSync(typedocOut, { recursive: true, force: true });
try {
  // execFileSync — no shell, no injection risk; arguments are a fixed array.
  execFileSync('pnpm', ['exec', 'typedoc'], { cwd: root, stdio: 'inherit' });
} catch {
  console.warn('TypeDoc finished with warnings. Continuing…');
}

if (!existsSync(typedocOut)) {
  console.error('✖ TypeDoc produced no output. Skipping copy.');
  process.exit(0);
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

// Inject Starlight frontmatter — TypeDoc-plugin-markdown emits raw markdown
// without a frontmatter block, but Starlight needs at least a title.
function withFrontmatter(content, relPath) {
  const firstHeading = content.match(/^#\s+(.+)$/m);
  const title = firstHeading ? firstHeading[1].trim() : relPath.replace(/\.md$/, '');
  return `---
title: ${JSON.stringify(title)}
editUrl: false
---

${content}`;
}

function copyTree(srcDir, dstDir) {
  rmSync(dstDir, { recursive: true, force: true });
  mkdirSync(dstDir, { recursive: true });
  for (const entry of walk(srcDir)) {
    const rel = relative(srcDir, entry);
    const dst = join(dstDir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    if (entry.endsWith('.md')) {
      writeFileSync(dst, withFrontmatter(readFileSync(entry, 'utf8'), rel));
    } else {
      copyFileSync(entry, dst);
    }
  }
}

console.log('▶ Mirroring to en/api/generated …');
copyTree(typedocOut, enOut);
console.log('▶ Mirroring to ru/api/generated …');
copyTree(typedocOut, ruOut);
console.log('✔ API docs generated.');
