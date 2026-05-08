import { Component, FlintElement, html, signal, inject } from '@flint/core';
import { AuthService } from '../../application/auth.service.js';
import { RouterService, RouterLink } from '@flint/router';

@Component({ selector: 'register-page', shadow: 'none',
  imports: [RouterLink],
})
export class RegisterPage extends FlintElement {
  #auth = inject(AuthService);
  #router = inject(RouterService);

  #name = signal<string>('');
  #email = signal<string>('');
  #password = signal<string>('');
  #role = signal<'buyer' | 'seller'>('buyer');
  #error = signal<string | null>(null);
  #submitting = signal<boolean>(false);

  #onSubmit = async (e: Event) => {
    e.preventDefault();
    this.#error.value = null;
    this.#submitting.value = true;
    try {
      await this.#auth.register({
        name: this.#name.peek().trim(),
        email: this.#email.peek().trim(),
        password: this.#password.peek(),
        role: this.#role.peek(),
      });
      void this.#router.push(this.#role.peek() === 'seller' ? '/seller' : '/');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('409')) this.#error.value = 'Email уже зарегистрирован';
      else if (msg.includes('400')) this.#error.value = 'Проверьте данные: email, пароль (от 6 символов), имя';
      else this.#error.value = 'Не удалось зарегистрироваться';
    } finally {
      this.#submitting.value = false;
    }
  };

  render() {
    const inputCls = 'w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
    return html`
      <div class="max-w-md mx-auto px-4 py-12">
        <div class="bg-white rounded-2xl shadow-sm p-8">
          <h1 class="text-2xl font-bold text-slate-900 mb-2">Регистрация</h1>
          <p class="text-sm text-slate-500 mb-6">Создайте аккаунт за 30 секунд.</p>

          <form @submit=${this.#onSubmit} class="space-y-4">
            <div>
              <label for="rp-name" class="block text-sm font-medium text-slate-700 mb-1.5">Имя</label>
              <input id="rp-name" type="text" required minlength="2"
                .value=${this.#name}
                @input=${(e: Event) => { this.#name.value = (e.target as HTMLInputElement).value; }}
                class=${inputCls}>
            </div>

            <div>
              <label for="rp-email" class="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
              <input id="rp-email" type="email" required autocomplete="email"
                .value=${this.#email}
                @input=${(e: Event) => { this.#email.value = (e.target as HTMLInputElement).value; }}
                class=${inputCls}>
            </div>

            <div>
              <label for="rp-password" class="block text-sm font-medium text-slate-700 mb-1.5">Пароль</label>
              <input id="rp-password" type="password" required minlength="6" autocomplete="new-password"
                .value=${this.#password}
                @input=${(e: Event) => { this.#password.value = (e.target as HTMLInputElement).value; }}
                class=${inputCls}>
              <p class="text-xs text-slate-500 mt-1">Минимум 6 символов</p>
            </div>

            <div>
              <div class="block text-sm font-medium text-slate-700 mb-2">Я хочу</div>
              <div class="grid grid-cols-2 gap-3">
                <label class=${() => `flex items-start gap-3 p-3 border rounded-lg cursor-pointer transition ${this.#role.value === 'buyer' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                  <input type="radio" name="role" value="buyer"
                    .checked=${() => this.#role.value === 'buyer'}
                    @change=${() => { this.#role.value = 'buyer'; }}
                    class="mt-0.5 text-brand-600">
                  <div>
                    <div class="font-medium text-slate-900 text-sm">Покупать</div>
                    <div class="text-xs text-slate-500 mt-0.5">Заказы, корзина, избранное</div>
                  </div>
                </label>
                <label class=${() => `flex items-start gap-3 p-3 border rounded-lg cursor-pointer transition ${this.#role.value === 'seller' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                  <input type="radio" name="role" value="seller"
                    .checked=${() => this.#role.value === 'seller'}
                    @change=${() => { this.#role.value = 'seller'; }}
                    class="mt-0.5 text-brand-600">
                  <div>
                    <div class="font-medium text-slate-900 text-sm">Продавать</div>
                    <div class="text-xs text-slate-500 mt-0.5">Создавать магазин и товары</div>
                  </div>
                </label>
              </div>
            </div>

            ${() => this.#error.value ? html`
              <div class="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">${this.#error.value}</div>
            ` : null}

            <button type="submit"
              .disabled=${() => this.#submitting.value}
              class=${() => `w-full px-4 py-3 font-medium rounded-lg transition ${this.#submitting.value ? 'bg-slate-300 text-slate-500' : 'bg-brand-600 text-white hover:bg-brand-700'}`}>
              ${() => this.#submitting.value ? 'Создаём…' : 'Создать аккаунт'}
            </button>
          </form>

          <p class="text-sm text-slate-600 mt-6 text-center">
            Уже есть аккаунт? <router-link to="/login" class="text-brand-600 hover:underline font-medium">Войти</router-link>
          </p>
        </div>
      </div>
    `;
  }
}
export default RegisterPage;
