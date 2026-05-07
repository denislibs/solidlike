import type { BaseSchema, BaseIssue } from 'valibot';
import { FormControl } from './form-control.js';
import { FormGroup } from './form-group.js';
import type { AnyControl } from './form-group.js';
import { FormArray } from './form-array.js';
import type { ControlOptions, GroupOptions } from './types.js';
import { valibotToValidator } from './valibot-adapter.js';

export function control<T>(
  initialValue: T,
  schema?: BaseSchema<T, T, BaseIssue<T>>,
  options: ControlOptions<T> = {},
): FormControl<T> {
  const validators = [
    ...(schema ? [valibotToValidator(schema)] : []),
    ...(options.validators ?? []),
  ];
  return new FormControl<T>(initialValue, undefined, { ...options, validators });
}

export function group<T extends Record<string, unknown>>(
  controls: { [K in keyof T]: AnyControl },
  options: GroupOptions<T> = {},
): FormGroup<T> {
  return new FormGroup<T>(controls as never, options);
}

export function array<T>(
  itemFactory: () => FormControl<T>,
  initial: readonly T[] = [],
): FormArray<T> {
  return new FormArray<T>(itemFactory, initial);
}

export function createForm<T extends Record<string, unknown>>(
  structure: { [K in keyof T]: AnyControl },
  options: GroupOptions<T> = {},
): FormGroup<T> {
  return group<T>(structure, options);
}
