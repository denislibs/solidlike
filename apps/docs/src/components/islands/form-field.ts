import { Component, FlintElement, html } from '@flint/core';
import { control, FormField as _FormField } from '@flint/forms';

// Side-effect import: ensures <form-field> is registered when this island loads.
void _FormField;

@Component({ selector: 'demo-form-field', shadow: 'none' })
export class DemoFormField extends FlintElement {
  username = control('', undefined, {
    validators: [
      (v: string) => v.length < 3 ? 'Must be at least 3 chars' : null,
      (v: string) => /^[a-z0-9_]+$/.test(v) ? null : 'Only lowercase, digits, underscore',
    ],
  });

  email = control('', undefined, {
    validators: [(v: string) => v.includes('@') ? null : 'Invalid email'],
  });

  render() {
    return html`
      <div class="space-y-3">
        <form-field .control=${this.username} label="Username" showErrorOn="touched">
          <input
            class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
            placeholder="e.g. ada_lovelace"
          />
        </form-field>

        <form-field .control=${this.email} label="Email" showErrorOn="always">
          <input
            type="email"
            class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
            placeholder="me@example.com"
          />
        </form-field>

        <div class="text-xs text-slate-500">
          ↑ The <code>&lt;form-field&gt;</code> auto-binds the slotted <code>&lt;input&gt;</code> to its
          control. Errors render below per <code>showErrorOn</code>.
        </div>
      </div>
    `;
  }
}
