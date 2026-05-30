import { describe, it, expect } from 'vitest';
import { jsx, jsxs, jsxDEV, Fragment, isJSXNode } from '../src/jsx-runtime.js';
import { JSX_NODE } from '../src/jsx-types.js';

describe('jsx() runtime', () => {
  it('returns a tagged JSXNode with type, props, children separated', () => {
    const node = jsx('div', { class: 'box', children: 'hi' });
    expect(node.type).toBe('div');
    expect(node.props).toEqual({ class: 'box' });
    expect(node.children).toBe('hi');
    expect((node as { [JSX_NODE]: true })[JSX_NODE]).toBe(true);
  });

  it('extracts `children` from props into its own field', () => {
    const node = jsx('span', { id: 'x', children: ['a', 'b'] });
    expect(node.props).not.toHaveProperty('children');
    expect(node.children).toEqual(['a', 'b']);
  });

  it('uses null children when none passed', () => {
    const node = jsx('hr', {});
    expect(node.children).toBeNull();
  });

  it('preserves key when provided', () => {
    const node = jsx('li', { children: 'item' }, 'k1');
    expect((node as { key: unknown }).key).toBe('k1');
  });

  it('omits key when undefined', () => {
    const node = jsx('li', { children: 'item' });
    expect('key' in node).toBe(false);
  });

  it('jsxs behaves identically (TS just calls jsxs for static arrays)', () => {
    const a = jsx('div', { children: ['x'] });
    const b = jsxs('div', { children: ['x'] });
    expect(b.type).toBe(a.type);
    expect(b.children).toEqual(a.children);
  });

  it('jsxDEV behaves identically (TS dev runtime entry)', () => {
    const a = jsx('p', { children: 'x' });
    const b = jsxDEV('p', { children: 'x' });
    expect(b.type).toBe(a.type);
    expect(b.children).toEqual(a.children);
  });

  it('Fragment is a unique sentinel', () => {
    const f = jsx(Fragment, { children: ['a', 'b'] });
    expect(f.type).toBe(Fragment);
  });

  it('isJSXNode returns true only for jsx() output', () => {
    expect(isJSXNode(jsx('div', {}))).toBe(true);
    expect(isJSXNode(null)).toBe(false);
    expect(isJSXNode(undefined)).toBe(false);
    expect(isJSXNode('string')).toBe(false);
    expect(isJSXNode(42)).toBe(false);
    expect(isJSXNode({})).toBe(false);
    expect(isJSXNode({ type: 'div', props: {}, children: null })).toBe(false);
  });
});
