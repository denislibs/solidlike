// Multiple Component classes in one file.
import { Component } from '@flint/element';

@Component({ selector: 'app-header' })
export class Header {}

@Component({ selector: 'app-footer', shadow: 'none' })
export class Footer {}

// Not exported — should still be detected, but emitter skips non-exported.
@Component({ selector: 'app-internal' })
class Internal {}

void Internal;

// Not a Component decorator — must be ignored.
function SomethingElse(): void {}
@SomethingElse
class Bare {}

void Bare;
