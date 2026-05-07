import { describe, it, expect } from 'vitest';
import * as v from 'valibot';
import { createForm, control, group, array } from '../src/index.js';

describe('integration: nested form', () => {
  it('handles nested groups', () => {
    const form = createForm({
      customer: group({
        name: control('', v.pipe(v.string(), v.nonEmpty('required'))),
        email: control('', v.pipe(v.string(), v.email('bad'))),
      }),
    });
    expect(form.valid.value).toBe(false);
    (form.controls.customer as { controls: { name: { setValue(v: string): void } } }).controls.name.setValue('Alice');
    (form.controls.customer as { controls: { email: { setValue(v: string): void } } }).controls.email.setValue('alice@example.com');
    expect(form.valid.value).toBe(true);
  });

  it('cross-field validator distributes errors to children', () => {
    const form = createForm({
      password: control(''),
      confirmPassword: control(''),
    }, {
      validators: [
        (v: { password: string; confirmPassword: string }) =>
          v.password === v.confirmPassword ? null : { confirmPassword: 'Пароли не совпадают' },
      ],
    });
    (form.controls.password as { setValue(v: string): void }).setValue('abc');
    (form.controls.confirmPassword as { setValue(v: string): void; error: { value: string | null } }).setValue('xyz');
    expect((form.controls.confirmPassword as { error: { value: string | null } }).error.value).toBe('Пароли не совпадают');
  });

  it('FormArray push/remove', () => {
    const form = createForm({
      tags: array(() => control(''), ['a', 'b']),
    });
    const tagsArr = form.controls.tags as { value: { value: readonly string[] }; push(v: string): void; removeAt(i: number): void };
    expect(tagsArr.value.value).toEqual(['a', 'b']);
    tagsArr.push('c');
    expect(tagsArr.value.value).toEqual(['a', 'b', 'c']);
    tagsArr.removeAt(0);
    expect(tagsArr.value.value).toEqual(['b', 'c']);
  });
});
