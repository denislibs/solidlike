import { Component, FlintElement, html } from '@flint/core';
import { group, control } from '@flint/forms';

interface SignupShape {
  email: string;
  password: string;
  confirm: string;
}

@Component({ selector: 'demo-form-group', shadow: 'none' })
export class DemoFormGroup extends FlintElement {
  form = group<SignupShape>(
    {
      email: control('', undefined, {
        validators: [(v: string) => v.includes('@') ? null : 'Must be a valid email'],
      }),
      password: control('', undefined, {
        validators: [(v: string) => v.length >= 8 ? null : 'At least 8 characters'],
      }),
      confirm: control(''),
    },
    {
      validators: [
        (v: SignupShape) =>
          v.password !== v.confirm ? { confirm: 'Passwords do not match' } : null,
      ],
    },
  );

  submitted = false;

  #submit = this.form.handleSubmit(async (values) => {
    this.submitted = true;
    await new Promise(r => setTimeout(r, 600));
    console.log('would post', values);
  });

  render() {
    const f = this.form.controls;
    const field = (name: string, label: string, type = 'text') => html`
      <label class="block">
        <span class="text-sm text-slate-400">${label}</span>
        <input
          type=${type}
          class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
          .value=${(f as Record<string, { value: { value: unknown } }>)[name]!.value.value as string}
          @input=${(e: Event) => (f as Record<string, { setValue: (v: string) => void }>)[name]!.setValue((e.target as HTMLInputElement).value)}
          @blur=${() => (f as Record<string, { markTouched: () => void }>)[name]!.markTouched()}
        />
        ${() => {
          const c = (f as Record<string, { touched: { value: boolean }; error: { value: string | null } }>)[name]!;
          return c.touched.value && c.error.value
            ? html`<small class="text-rose-400">${c.error.value}</small>`
            : null;
        }}
      </label>
    `;

    return html`
      <form @submit=${this.#submit} class="space-y-3">
        ${field('email', 'Email', 'email')}
        ${field('password', 'Password', 'password')}
        ${field('confirm', 'Confirm password', 'password')}

        <div class="flex items-center gap-3">
          <button
            type="submit"
            class="px-3 py-1 rounded bg-orange-500 text-white text-sm disabled:bg-slate-600 disabled:text-slate-400"
            ?disabled=${() => this.form.submitting.value}
          >
            ${() => this.form.submitting.value ? 'Submitting…' : 'Sign up'}
          </button>
          <span class="text-sm ${() => this.form.valid.value ? 'text-emerald-400' : 'text-slate-500'}">
            ${() => this.form.valid.value ? 'form valid' : 'form invalid'}
          </span>
        </div>
      </form>
    `;
  }
}
