// Component with a non-literal selector (variable) — should be skipped
// with no error, since the codegen can't resolve it statically.
import { Component } from '@flint/element';

const sel = 'dynamic-tag';

@Component({ selector: sel })
export class DynamicSel {}
