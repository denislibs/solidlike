import { describe, it, expect } from 'vitest';
import * as Forms from '../src/index.js';

describe('@flint/forms public API', () => {
  it('exports class constructors', () => {
    expect(typeof Forms.FormControl).toBe('function');
    expect(typeof Forms.FormGroup).toBe('function');
    expect(typeof Forms.FormArray).toBe('function');
  });
  it('exports factory functions', () => {
    expect(typeof Forms.control).toBe('function');
    expect(typeof Forms.group).toBe('function');
    expect(typeof Forms.array).toBe('function');
    expect(typeof Forms.createForm).toBe('function');
  });
  it('exports valibot adapter', () => {
    expect(typeof Forms.valibotToValidator).toBe('function');
  });
  it('exports Field render-prop component', () => {
    expect(typeof Forms.Field).toBe('function');
  });
});
