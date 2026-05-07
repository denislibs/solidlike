import { describe, it, expect } from 'vitest';
import { FormControl } from '../src/form-control.js';
import { FormGroup } from '../src/form-group.js';

describe('FormGroup', () => {
  describe('value aggregation', () => {
    it('value reads from children', () => {
      const g = new FormGroup<{ a: string; b: number }>({
        a: new FormControl<string>('hello'),
        b: new FormControl<number>(42),
      });
      expect(g.value.value).toEqual({ a: 'hello', b: 42 });
    });
    it('value updates when child changes', () => {
      const g = new FormGroup<{ a: string }>({
        a: new FormControl<string>('x'),
      });
      (g.controls.a as FormControl<string>).setValue('y');
      expect(g.value.value).toEqual({ a: 'y' });
    });
  });

  describe('valid aggregation', () => {
    it('valid=true when all children valid', () => {
      const g = new FormGroup<{ a: string; b: number }>({
        a: new FormControl<string>('x'),
        b: new FormControl<number>(0),
      });
      expect(g.valid.value).toBe(true);
      expect(g.invalid.value).toBe(false);
    });
    it('valid=false when any child invalid', () => {
      const g = new FormGroup<{ a: string }>({
        a: new FormControl<string>('', undefined, {
          validators: [v => v.length === 0 ? 'req' : null],
        }),
      });
      expect(g.valid.value).toBe(false);
      expect(g.invalid.value).toBe(true);
      (g.controls.a as FormControl<string>).setValue('x');
      expect(g.valid.value).toBe(true);
    });
  });

  describe('dirty/touched aggregation', () => {
    it('dirty=true if any child dirty', () => {
      const g = new FormGroup<{ a: string }>({ a: new FormControl<string>('x') });
      expect(g.dirty.value).toBe(false);
      (g.controls.a as FormControl<string>).setValue('y');
      expect(g.dirty.value).toBe(true);
    });
    it('touched=true if any child touched', () => {
      const g = new FormGroup<{ a: string }>({ a: new FormControl<string>('x') });
      expect(g.touched.value).toBe(false);
      (g.controls.a as FormControl<string>).markTouched();
      expect(g.touched.value).toBe(true);
    });
  });

  describe('cross-field validators', () => {
    it('distributes errors to specific children', () => {
      const g = new FormGroup<{ a: string; b: string }>({
        a: new FormControl<string>('x'),
        b: new FormControl<string>('y'),
      }, {
        validators: [
          v => v.a === v.b ? null : { b: 'must equal a' },
        ],
      });
      expect(g.controls.b.error.value).toBe('must equal a');
      (g.controls.b as FormControl<string>).setValue('x');
      expect(g.controls.b.error.value).toBeNull();
    });
    it('clears stale group-distributed errors when validator no longer reports them', () => {
      const g = new FormGroup<{ a: string; b: string }>({
        a: new FormControl<string>('x'),
        b: new FormControl<string>('y'),
      }, {
        validators: [
          v => v.a === v.b ? null : { b: 'must equal a' },
        ],
      });
      expect(g.controls.b.error.value).toBe('must equal a');
      (g.controls.a as FormControl<string>).setValue('y');
      expect(g.controls.b.error.value).toBeNull();
    });
    it('does not run validators when there are none', () => {
      const g = new FormGroup<{ a: string }>({
        a: new FormControl<string>('x'),
      });
      expect(g.controls.a.error.value).toBeNull();
      expect(g.valid.value).toBe(true);
    });
  });

  describe('addControl/removeControl/contains', () => {
    it('addControl adds field', () => {
      const g = new FormGroup<{ a: string; b: number }>({
        a: new FormControl<string>('x'),
      } as never);
      g.addControl('b', new FormControl<number>(0));
      expect(g.controls.b).toBeDefined();
      expect(g.value.value).toEqual({ a: 'x', b: 0 });
      expect(g.contains('b')).toBe(true);
    });
    it('removeControl removes field', () => {
      const g = new FormGroup<{ a: string; b: number }>({
        a: new FormControl<string>('x'),
        b: new FormControl<number>(0),
      });
      g.removeControl('b');
      expect(g.contains('b')).toBe(false);
      expect(g.value.value).toEqual({ a: 'x' });
    });
    it('contains reports false for unknown keys', () => {
      const g = new FormGroup<{ a: string }>({
        a: new FormControl<string>('x'),
      });
      expect(g.contains('a')).toBe(true);
      expect(g.contains('z' as keyof { a: string })).toBe(false);
    });
  });

  describe('reset cascades', () => {
    it('reset resets all children', () => {
      const g = new FormGroup<{ a: string; b: string }>({
        a: new FormControl<string>('a-init'),
        b: new FormControl<string>('b-init'),
      });
      (g.controls.a as FormControl<string>).setValue('changed');
      (g.controls.b as FormControl<string>).setValue('changed');
      g.reset();
      expect(g.value.value).toEqual({ a: 'a-init', b: 'b-init' });
      expect(g.dirty.value).toBe(false);
    });
  });

  describe('markAllTouched', () => {
    it('marks all children touched', () => {
      const g = new FormGroup<{ a: string; b: string }>({
        a: new FormControl<string>('x'),
        b: new FormControl<string>('y'),
      });
      g.markAllTouched();
      expect(g.controls.a.touched.value).toBe(true);
      expect(g.controls.b.touched.value).toBe(true);
      expect(g.touched.value).toBe(true);
    });
  });

  describe('group-level errors (own errors)', () => {
    it('setError adds a group-level error visible via errors/error', () => {
      const g = new FormGroup<{ a: string }>({
        a: new FormControl<string>('x'),
      });
      g.setError('group bad');
      expect(g.error.value).toBe('group bad');
      expect(g.errors.value).toEqual(['group bad']);
    });
    it('clearErrors clears group-level errors', () => {
      const g = new FormGroup<{ a: string }>({
        a: new FormControl<string>('x'),
      });
      g.setError('group bad');
      g.clearErrors();
      expect(g.error.value).toBeNull();
      expect(g.errors.value).toEqual([]);
    });
  });

  describe('disabled/enabled aggregation', () => {
    it('disabled=true only when all children are disabled', () => {
      const a = new FormControl<string>('x');
      const b = new FormControl<string>('y');
      const g = new FormGroup<{ a: string; b: string }>({ a, b });
      expect(g.disabled.value).toBe(false);
      expect(g.enabled.value).toBe(true);
      a.disable();
      expect(g.disabled.value).toBe(false);
      b.disable();
      expect(g.disabled.value).toBe(true);
      expect(g.enabled.value).toBe(false);
    });
  });
});
