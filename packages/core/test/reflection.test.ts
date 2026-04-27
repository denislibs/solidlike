import { describe, it, expect } from 'vitest';
import { inferType, parseAttr, serializeAttr, discoverReflected } from '../src/reflection.js';
import { Component } from '../src/component.js';
import { signal } from '../src/signal.js';
import { html } from '../src/template.js';
import { define } from '../src/define.js';

describe('inferType', () => {
  it('infers Number from numeric initial', () => expect(inferType(0)).toBe(Number));
  it('infers String from string initial', () => expect(inferType('')).toBe(String));
  it('infers Boolean from boolean initial', () => expect(inferType(false)).toBe(Boolean));
  it('infers Object from object/array initial', () => {
    expect(inferType({})).toBe(Object);
    expect(inferType([])).toBe(Object);
  });
  it('honors explicit hint when provided', () => expect(inferType(null, Number)).toBe(Number));
  it('throws on null without hint', () => expect(() => inferType(null)).toThrow(/cannot infer/i));
});

describe('parseAttr', () => {
  it('returns null when value is null', () => expect(parseAttr(null, Number)).toBe(null));
  it('parses Number', () => expect(parseAttr('42', Number)).toBe(42));
  it('coerces Boolean as presence', () => {
    expect(parseAttr('', Boolean)).toBe(true);
    expect(parseAttr('false', Boolean)).toBe(true);
    expect(parseAttr(null, Boolean)).toBe(null);
  });
  it('returns String as-is', () => expect(parseAttr('hello', String)).toBe('hello'));
  it('parses Object via JSON', () => {
    expect(parseAttr('{"a":1}', Object)).toEqual({ a: 1 });
    expect(parseAttr('not-json', Object)).toBe('not-json');
  });
});

describe('serializeAttr', () => {
  it('returns null for null/undefined', () => {
    expect(serializeAttr(null, String)).toBe(null);
    expect(serializeAttr(undefined, String)).toBe(null);
  });
  it('serializes Boolean as empty-or-null', () => {
    expect(serializeAttr(true, Boolean)).toBe('');
    expect(serializeAttr(false, Boolean)).toBe(null);
  });
  it('serializes Object via JSON.stringify', () => {
    expect(serializeAttr({ a: 1 }, Object)).toBe('{"a":1}');
  });
  it('stringifies Number/String', () => {
    expect(serializeAttr(42, Number)).toBe('42');
    expect(serializeAttr('hi', String)).toBe('hi');
  });
});

describe('discoverReflected — subclass cache regression', () => {
  it('does not inherit parent cache: subclass with extra signal field gets full set', () => {
    class Parent extends Component {
      static override tagName = 'flint-parent-cache';
      a = signal(0);
      protected override render() { return html``; }
    }
    define(Parent);
    expect((Parent as unknown as { observedAttributes: string[] }).observedAttributes).toEqual(['a']);

    class Child extends Parent {
      static override tagName = 'flint-child-cache';
      b = signal('');
      protected override render() { return html``; }
    }
    define(Child);
    expect((Child as unknown as { observedAttributes: string[] }).observedAttributes).toEqual(['a', 'b']);
  });
});
