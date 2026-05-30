import { describe, it, expect } from 'vitest';
import { containsComponentDecorator } from '../src/detect-component.js';

describe('containsComponentDecorator', () => {
  it('finds @Component with no args', () => {
    expect(containsComponentDecorator('@Component()')).toBe(true);
  });

  it('finds @Component with object options', () => {
    expect(containsComponentDecorator(`
      @Component({ selector: 'my-card', shadow: 'none' })
      export class MyCard {}
    `)).toBe(true);
  });

  it('finds @Component when prefixed with whitespace on its line', () => {
    expect(containsComponentDecorator(
      '    @Component({ selector: "x" })\n    export class X {}',
    )).toBe(true);
  });

  it('returns false for files importing Component but not using the decorator', () => {
    expect(containsComponentDecorator(
      `import { Component, signal } from '@flint/core';
       export const s = signal(0);`,
    )).toBe(false);
  });

  it('returns false for unrelated source', () => {
    expect(containsComponentDecorator(
      `export class HttpService { #base = '/api'; }`,
    )).toBe(false);
  });

  it('does NOT trigger on @Component in a JS expression position (no `@` prefix)', () => {
    expect(containsComponentDecorator(
      `if (name === 'Component') doStuff();`,
    )).toBe(false);
  });
});
