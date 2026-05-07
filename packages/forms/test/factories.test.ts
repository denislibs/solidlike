import { describe, it, expect } from 'vitest';
import * as v from 'valibot';
import { control, group, array, createForm } from '../src/factories.js';
import { FormControl } from '../src/form-control.js';
import { FormGroup } from '../src/form-group.js';
import { FormArray } from '../src/form-array.js';

describe('factories', () => {
  describe('control', () => {
    it('creates FormControl with initial value', () => {
      const c = control('hello');
      expect(c).toBeInstanceOf(FormControl);
      expect(c.value.value).toBe('hello');
    });
    it('accepts Valibot schema as 2nd arg', () => {
      const c = control('', v.pipe(v.string(), v.email('bad')));
      expect(c.error.value).toBe('bad');
    });
    it('accepts options without schema', () => {
      const c = control('', undefined, { validators: [val => val ? null : 'req'] });
      expect(c.error.value).toBe('req');
    });
  });

  describe('group', () => {
    it('creates FormGroup', () => {
      const g = group({ a: control('x'), b: control(0) });
      expect(g).toBeInstanceOf(FormGroup);
      expect(g.value.value).toEqual({ a: 'x', b: 0 });
    });
  });

  describe('array', () => {
    it('creates FormArray', () => {
      const a = array(() => control(''), ['x', 'y']);
      expect(a).toBeInstanceOf(FormArray);
      expect(a.value.value).toEqual(['x', 'y']);
    });
  });

  describe('createForm', () => {
    it('returns root FormGroup', () => {
      const form = createForm({ email: control(''), age: control(0) });
      expect(form).toBeInstanceOf(FormGroup);
      expect(form.value.value).toEqual({ email: '', age: 0 });
    });
  });
});
