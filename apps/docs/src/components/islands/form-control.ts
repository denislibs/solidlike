import { Component, FlintElement, html } from '@flint/core';
import { control } from '@flint/forms';

@Component({ selector: 'demo-form-control', shadow: 'none' })
export class DemoFormControl extends FlintElement {
  email = control('', undefined, {
    validators: [
      (v: string) => v.trim() === '' ? 'Email is required' : null,
      (v: string) => !v.includes('@') ? 'Must contain @' : null,
    ],
  });

  render() {
    return html`
      <div class="space-y-3">
        <label class="block">
          <span class="text-sm text-slate-400">Email</span>
          <input
            type="email"
            class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
            .value=${this.email.value}
            @input=${(e: Event) => this.email.setValue((e.target as HTMLInputElement).value)}
            @blur=${() => this.email.markTouched()}
          />
        </label>

        ${() => this.email.touched.value && this.email.error.value
          ? html`<div class="text-rose-400 text-sm">${this.email.error.value}</div>`
          : null}

        <div class="grid grid-cols-2 gap-2 text-xs font-mono">
          <div class="p-2 rounded bg-slate-900">
            <div class="text-slate-500">value</div>
            <div class="text-orange-300">"${this.email.value}"</div>
          </div>
          <div class="p-2 rounded bg-slate-900">
            <div class="text-slate-500">touched</div>
            <div class=${() => this.email.touched.value ? 'text-emerald-400' : 'text-slate-400'}>
              ${() => String(this.email.touched.value)}
            </div>
          </div>
          <div class="p-2 rounded bg-slate-900">
            <div class="text-slate-500">dirty</div>
            <div class=${() => this.email.dirty.value ? 'text-emerald-400' : 'text-slate-400'}>
              ${() => String(this.email.dirty.value)}
            </div>
          </div>
          <div class="p-2 rounded bg-slate-900">
            <div class="text-slate-500">valid</div>
            <div class=${() => this.email.valid.value ? 'text-emerald-400' : 'text-rose-400'}>
              ${() => String(this.email.valid.value)}
            </div>
          </div>
        </div>

        <div class="flex gap-2">
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm hover:bg-slate-600"
            @click=${() => this.email.reset()}
          >reset</button>
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm hover:bg-slate-600"
            @click=${() => this.email.setValue('me@example.com')}
          >set valid</button>
        </div>
      </div>
    `;
  }
}
