import { describe, it, expect } from 'vitest';
import { css } from '../src/styles.js';

describe('css`` tag', () => {
  it('returns a CSSStyleSheet', () => {
    const sheet = css`:host { color: red; }`;
    expect(sheet).toBeInstanceOf(globalThis.CSSStyleSheet);
  });

  it('interpolates strings/numbers verbatim', () => {
    const color = 'blue';
    const sheet = css`:host { color: ${color}; padding: ${4}px; }`;
    const text = [...sheet.cssRules].map(r => r.cssText).join('');
    expect(text).toContain('color: blue');
    expect(text).toContain('padding: 4px');
  });
});
