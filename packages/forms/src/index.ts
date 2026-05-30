export { FormControl } from './form-control.js';
export { FormGroup } from './form-group.js';
export { FormArray } from './form-array.js';
export { control, group, array, createForm } from './factories.js';
export { FormField } from './form-field.js';
export type {
  SyncValidator,
  AsyncValidator,
  GroupValidator,
  AsyncGroupValidator,
  UpdateOn,
  ControlOptions,
  GroupOptions,
  ArrayOptions,
} from './types.js';
export { valibotToValidator } from './valibot-adapter.js';

import type {} from '@flint/core/jsx-runtime';
import type { FormField as _FormField } from './form-field.js';
declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'form-field': _FormField;
  }
}
