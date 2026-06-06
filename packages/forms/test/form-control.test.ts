import { describe, it, expect, vi } from 'vitest';
import * as v from 'valibot';
import { FormControl } from '../src/form-control.js';
import { valibotToValidator } from '../src/valibot-adapter.js';

describe('FormControl', () => {
  describe('value', () => {
    it('initializes with given value', () => {
      const c = new FormControl<string>('hello');
      expect(c.value.value).toBe('hello');
    });
    it('setValue updates value', () => {
      const c = new FormControl<string>('');
      c.setValue('new');
      expect(c.value.value).toBe('new');
    });
    it('reset returns to initial value', () => {
      const c = new FormControl<string>('initial');
      c.setValue('changed');
      c.reset();
      expect(c.value.value).toBe('initial');
    });
    it('reset(value) resets to provided value', () => {
      const c = new FormControl<string>('initial');
      c.reset('other');
      expect(c.value.value).toBe('other');
    });
  });

  describe('reset(value) baseline shift', () => {
    it('reset(value) shifts baseline so dirty stays false', () => {
      const c = new FormControl<string>('initial');
      c.setValue('changed');
      expect(c.dirty.value).toBe(true);
      c.reset('newBaseline');
      expect(c.value.value).toBe('newBaseline');
      expect(c.dirty.value).toBe(false);  // ← key assertion
    });
  });

  describe('dirty/pristine', () => {
    it('starts pristine', () => {
      const c = new FormControl<string>('a');
      expect(c.dirty.value).toBe(false);
      expect(c.pristine.value).toBe(true);
    });
    it('becomes dirty on setValue change', () => {
      const c = new FormControl<string>('a');
      c.setValue('b');
      expect(c.dirty.value).toBe(true);
      expect(c.pristine.value).toBe(false);
    });
    it('reset returns to pristine', () => {
      const c = new FormControl<string>('a');
      c.setValue('b');
      c.reset();
      expect(c.dirty.value).toBe(false);
    });
  });

  describe('touched/untouched', () => {
    it('starts untouched', () => {
      const c = new FormControl<string>('');
      expect(c.touched.value).toBe(false);
      expect(c.untouched.value).toBe(true);
    });
    it('markTouched sets touched=true', () => {
      const c = new FormControl<string>('');
      c.markTouched();
      expect(c.touched.value).toBe(true);
      expect(c.untouched.value).toBe(false);
    });
    it('markUntouched resets', () => {
      const c = new FormControl<string>('');
      c.markTouched();
      c.markUntouched();
      expect(c.touched.value).toBe(false);
    });
  });

  describe('disabled/enabled', () => {
    it('starts enabled', () => {
      const c = new FormControl<string>('');
      expect(c.enabled.value).toBe(true);
      expect(c.disabled.value).toBe(false);
    });
    it('disable/enable toggles', () => {
      const c = new FormControl<string>('');
      c.disable();
      expect(c.disabled.value).toBe(true);
      c.enable();
      expect(c.disabled.value).toBe(false);
    });
    it('disabled controls have no errors', () => {
      const c = new FormControl<string>('', undefined, {
        validators: [() => 'always invalid'],
      });
      expect(c.errors.value.length).toBe(1);
      c.disable();
      expect(c.errors.value.length).toBe(0);
      expect(c.valid.value).toBe(true);
    });
    it('respects options.disabled=true', () => {
      const c = new FormControl<string>('', undefined, { disabled: true });
      expect(c.disabled.value).toBe(true);
      expect(c.enabled.value).toBe(false);
    });
  });

  describe('sync validation', () => {
    it('reports no errors for valid value (no validators)', () => {
      const c = new FormControl<string>('any');
      expect(c.errors.value).toEqual([]);
      expect(c.valid.value).toBe(true);
      expect(c.invalid.value).toBe(false);
      expect(c.error.value).toBeNull();
    });
    it('runs custom validator', () => {
      const c = new FormControl<string>('', undefined, {
        validators: [val => val.length === 0 ? 'required' : null],
      });
      expect(c.error.value).toBe('required');
      c.setValue('a');
      expect(c.error.value).toBeNull();
    });
    it('runs Valibot schema via adapter', () => {
      const c = new FormControl<string>('', undefined, {
        validators: [valibotToValidator(v.pipe(v.string(), v.email('bad email')))],
      });
      expect(c.error.value).toBe('bad email');
      c.setValue('test@example.com');
      expect(c.error.value).toBeNull();
    });
    it('combines schema + custom validators', () => {
      const c = new FormControl<string>('', undefined, {
        validators: [
          valibotToValidator(v.pipe(v.string(), v.email('bad'))),
          val => val.startsWith('admin') ? 'no admin allowed' : null,
        ],
      });
      // Initially '' fails the email check.
      expect(c.errors.value.length).toBe(1);
      c.setValue('admin@x.com');
      expect(c.errors.value).toContain('no admin allowed');
    });
  });

  describe('async validation', () => {
    it('runs async validator after debounce', async () => {
      const fetcher = vi.fn().mockResolvedValue('async error');
      const c = new FormControl<string>('', undefined, {
        asyncValidators: [fetcher],
        asyncDebounce: 0,
      });
      c.setValue('triggered');
      // 50ms tolerates concurrent CPU load when the full workspace test
      // suite runs in parallel; 5ms was flaky under contention.
      await new Promise(r => setTimeout(r, 50));
      expect(fetcher).toHaveBeenCalled();
      expect(c.error.value).toBe('async error');
    });
    it('pending=true during async validation', async () => {
      let resolve!: (msg: string | null) => void;
      const fetcher = vi.fn(() => new Promise<string | null>(r => { resolve = r; }));
      const c = new FormControl<string>('', undefined, {
        asyncValidators: [fetcher],
        asyncDebounce: 0,
      });
      c.setValue('go');
      await new Promise(r => setTimeout(r, 5));
      expect(c.pending.value).toBe(true);
      resolve(null);
      await new Promise(r => setTimeout(r, 5));
      expect(c.pending.value).toBe(false);
    });
    it('cancels in-flight when value changes again', async () => {
      const fetcher = (val: string) => new Promise<string | null>(r => {
        setTimeout(() => { r(val === 'a' ? 'a-error' : null); }, 30);
      });
      const c = new FormControl<string>('', undefined, {
        asyncValidators: [fetcher],
        asyncDebounce: 0,
      });
      c.setValue('a');
      await new Promise(r => setTimeout(r, 5));
      c.setValue('b');
      await new Promise(r => setTimeout(r, 60));
      // First fetch's result must be discarded — only 'b' is reflected.
      expect(c.value.value).toBe('b');
      expect(c.error.value).toBeNull();
    });
    it('valid=false while pending even with no errors', async () => {
      let resolve!: (msg: string | null) => void;
      const fetcher = vi.fn(() => new Promise<string | null>(r => { resolve = r; }));
      const c = new FormControl<string>('', undefined, {
        asyncValidators: [fetcher],
        asyncDebounce: 0,
      });
      c.setValue('go');
      await new Promise(r => setTimeout(r, 5));
      expect(c.pending.value).toBe(true);
      expect(c.valid.value).toBe(false);
      resolve(null);
      await new Promise(r => setTimeout(r, 5));
      expect(c.valid.value).toBe(true);
    });
  });

  describe('setError / clearErrors (server-side errors)', () => {
    it('setError surfaces a custom error', () => {
      const c = new FormControl<string>('test');
      c.setError('Server says no');
      expect(c.error.value).toBe('Server says no');
    });
    it('clearErrors removes server errors', () => {
      const c = new FormControl<string>('test');
      c.setError('Server says no');
      c.clearErrors();
      expect(c.error.value).toBeNull();
    });
    it('value change clears previously-set server error', () => {
      const c = new FormControl<string>('test');
      c.setError('Server says no');
      c.setValue('updated');
      expect(c.error.value).toBeNull();
    });
  });

  describe('group-level errors hook (@internal)', () => {
    it('__addGroupError adds error and __clearGroupErrors clears', () => {
      const c = new FormControl<string>('x') as FormControl<string> & {
        __addGroupError: (m: string) => void;
        __clearGroupErrors: () => void;
      };
      c.__addGroupError('group-level');
      expect(c.error.value).toBe('group-level');
      c.__clearGroupErrors();
      expect(c.error.value).toBeNull();
    });
  });
});
