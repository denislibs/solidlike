import { describe, it, expect } from 'vitest';
import { classifyProp } from '../src/jsx-prop-routing.js';

describe('classifyProp', () => {
  it('ref → ref kind', () => {
    expect(classifyProp('ref', 'div')).toEqual({ kind: 'ref', name: 'ref' });
  });

  it('key and children are ignored at the prop layer', () => {
    expect(classifyProp('key', 'div').kind).toBe('ignored');
    expect(classifyProp('children', 'div').kind).toBe('ignored');
  });

  it('onXxx → native DOM event uses all-lowercase name', () => {
    expect(classifyProp('onClick', 'button')).toEqual({ kind: 'event', name: 'click' });
    expect(classifyProp('onMouseDown', 'div')).toEqual({ kind: 'event', name: 'mousedown' });
    expect(classifyProp('onKeyDown', 'input')).toEqual({ kind: 'event', name: 'keydown' });
    expect(classifyProp('onDblClick', 'div')).toEqual({ kind: 'event', name: 'dblclick' });
    expect(classifyProp('onPointerDown', 'div')).toEqual({ kind: 'event', name: 'pointerdown' });
    expect(classifyProp('onAnimationEnd', 'div')).toEqual({ kind: 'event', name: 'animationend' });
    expect(classifyProp('onmousedown', 'div')).toEqual({ kind: 'event', name: 'mousedown' });
  });

  it('onXxx → custom-event name preserves field-name casing', () => {
    // From output() fields — emit() dispatches the field name verbatim.
    expect(classifyProp('onItemAdded',   'my-card')).toEqual({ kind: 'event', name: 'itemAdded' });
    expect(classifyProp('onFilterChanged', 'my-list')).toEqual({ kind: 'event', name: 'filterChanged' });
    expect(classifyProp('onAdd',        'todo-input')).toEqual({ kind: 'event', name: 'add' });
  });

  it('attr: / prop: escape hatches override classification', () => {
    expect(classifyProp('attr:value', 'input')).toEqual({ kind: 'attribute', name: 'value' });
    expect(classifyProp('prop:foo',   'div')).toEqual({ kind: 'property',  name: 'foo' });
  });

  it('bind: → two-way binding kind', () => {
    expect(classifyProp('bind:value',   'input')).toEqual({ kind: 'bind', name: 'value' });
    expect(classifyProp('bind:checked', 'input')).toEqual({ kind: 'bind', name: 'checked' });
  });

  it('style: → CSS variable / property kind, name preserved verbatim', () => {
    expect(classifyProp('style:--hue', 'div')).toEqual({ kind: 'style-var', name: '--hue' });
    expect(classifyProp('style:color', 'div')).toEqual({ kind: 'style-var', name: 'color' });
  });

  it('custom element (tag has dash) → property by default', () => {
    expect(classifyProp('product',     'my-card')).toEqual({ kind: 'property', name: 'product' });
    expect(classifyProp('arbitraryX',  'x-y'    )).toEqual({ kind: 'property', name: 'arbitraryX' });
  });

  it('standard HTML + boolean attr name → boolean kind', () => {
    expect(classifyProp('disabled', 'button').kind).toBe('boolean');
    expect(classifyProp('hidden',   'div'   ).kind).toBe('boolean');
    expect(classifyProp('checked',  'input' ).kind).toBe('property'); // PROPERTY_ONLY wins for checked
  });

  it('standard HTML + property-only name → property kind', () => {
    expect(classifyProp('value', 'input').kind).toBe('property');
    expect(classifyProp('innerHTML', 'div').kind).toBe('property');
  });

  it('standard HTML, unknown name → attribute', () => {
    expect(classifyProp('class', 'div')).toEqual({ kind: 'attribute', name: 'class' });
    expect(classifyProp('aria-label', 'div')).toEqual({ kind: 'attribute', name: 'aria-label' });
  });
});
