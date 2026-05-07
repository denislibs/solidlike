import { describe, it, expect } from 'vitest';
import { FormControl } from '../src/form-control.js';
import { FormArray } from '../src/form-array.js';

describe('FormArray', () => {
  it('initializes empty', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''));
    expect(arr.length.value).toBe(0);
    expect(arr.value.value).toEqual([]);
  });

  it('initializes with given values', () => {
    const arr = new FormArray<string>(
      () => new FormControl<string>(''),
      ['a', 'b', 'c']
    );
    expect(arr.length.value).toBe(3);
    expect(arr.value.value).toEqual(['a', 'b', 'c']);
  });

  it('push adds new control', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''));
    arr.push('hello');
    expect(arr.length.value).toBe(1);
    expect(arr.at(0)?.value.value).toBe('hello');
    expect(arr.value.value).toEqual(['hello']);
  });

  it('removeAt removes by index', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b', 'c']);
    arr.removeAt(1);
    expect(arr.value.value).toEqual(['a', 'c']);
  });

  it('insert places at index', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'c']);
    arr.insert(1, 'b');
    expect(arr.value.value).toEqual(['a', 'b', 'c']);
  });

  it('swap exchanges items', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b', 'c']);
    arr.swap(0, 2);
    expect(arr.value.value).toEqual(['c', 'b', 'a']);
  });

  it('clear removes all', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b']);
    arr.clear();
    expect(arr.length.value).toBe(0);
    expect(arr.value.value).toEqual([]);
  });

  it('valid aggregates child validity', () => {
    const arr = new FormArray<string>(
      () => new FormControl<string>('', undefined, { validators: [v => v.length === 0 ? 'req' : null] }),
      ['x', 'y']
    );
    expect(arr.valid.value).toBe(true);
    arr.at(0)!.setValue('');
    expect(arr.valid.value).toBe(false);
  });

  it('dirty=true if any item dirty', () => {
    // Factory initial value must match pushed value so the item starts pristine.
    // FormControl.dirty tracks changes relative to its constructor initial value.
    const arr = new FormArray<string>(() => new FormControl<string>('a'), ['a']);
    expect(arr.dirty.value).toBe(false);
    arr.at(0)!.setValue('b');
    expect(arr.dirty.value).toBe(true);
  });

  it('reset clears items to initial values', () => {
    const arr = new FormArray<string>(() => new FormControl<string>(''), ['a', 'b']);
    arr.push('c');
    arr.reset();
    expect(arr.value.value).toEqual(['a', 'b']);
  });
});
