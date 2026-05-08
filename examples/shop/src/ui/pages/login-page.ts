import { Component, FlintElement, html, signal, inject } from "@flint/core";
import { AuthService } from "../../application/auth.service.js";
import { RouterService, RouterLink } from "@flint/router";

@Component({ selector: "login-page", shadow: "none", imports: [RouterLink] })
export class LoginPage extends FlintElement {
  #auth = inject(AuthService);
  #router = inject(RouterService);

  #email = signal<string>("");
  #password = signal<string>("");
  #error = signal<string | null>(null);
  #submitting = signal<boolean>(false);

  #onSubmit = async (e: Event) => {
    e.preventDefault();
    this.#error.value = null;
    this.#submitting.value = true;
    try {
      await this.#auth.login(this.#email.peek().trim(), this.#password.peek());
      void this.#router.push("/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#error.value = msg.includes("401")
        ? "Неверные email или пароль"
        : "Не удалось войти";
    } finally {
      this.#submitting.value = false;
    }
  };

  #onEmail = (e: Event) => {
    this.#email.value = (e.target as HTMLInputElement).value;
  };
  #onPassword = (e: Event) => {
    this.#password.value = (e.target as HTMLInputElement).value;
  };

  #fillDemo = (role: "buyer" | "seller") => () => {
    this.#email.value =
      role === "buyer" ? "buyer@flint.shop" : "admin@flint.shop";
    this.#password.value = "demo1234";
  };

  render() {
    return html`
      <div class="max-w-md mx-auto px-4 py-12">
        <div class="bg-white rounded-2xl shadow-sm p-8">
          <h1 class="text-2xl font-bold text-slate-900 mb-2">Вход</h1>
          <p class="text-sm text-slate-500 mb-6">
            Войдите в свой аккаунт чтобы покупать или продавать.
          </p>

          <form @submit=${this.#onSubmit} class="space-y-4">
            <div>
              <label
                for="lp-email"
                class="block text-sm font-medium text-slate-700 mb-1.5"
                >Email</label
              >
              <input
                id="lp-email"
                type="email"
                required
                autocomplete="email"
                .value=${this.#email}
                @input=${this.#onEmail}
                class="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            <div>
              <label
                for="lp-password"
                class="block text-sm font-medium text-slate-700 mb-1.5"
                >Пароль</label
              >
              <input
                id="lp-password"
                type="password"
                required
                autocomplete="current-password"
                .value=${this.#password}
                @input=${this.#onPassword}
                class="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            ${() =>
              this.#error.value
                ? html`
                    <div
                      class="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
                    >
                      ${this.#error.value}
                    </div>
                  `
                : null}

            <button
              type="submit"
              .disabled=${() => this.#submitting.value}
              class=${() =>
                `w-full px-4 py-3 font-medium rounded-lg transition ${this.#submitting.value ? "bg-slate-300 text-slate-500" : "bg-brand-600 text-white hover:bg-brand-700"}`}
            >
              ${() => (this.#submitting.value ? "Входим…" : "Войти")}
            </button>
          </form>

          <div class="mt-6 pt-6 border-t border-slate-100 space-y-3">
            <div
              class="text-xs text-slate-500 font-medium uppercase tracking-wide"
            >
              Демо-аккаунты
            </div>
            <button
              @click=${this.#fillDemo("buyer")}
              class="w-full text-left px-3 py-2 rounded-lg border border-slate-200 hover:border-brand-300 hover:bg-slate-50 transition"
            >
              <div class="text-sm font-medium text-slate-900">Покупатель</div>
              <div class="text-xs text-slate-500">
                buyer@flint.shop · demo1234
              </div>
            </button>
            <button
              @click=${this.#fillDemo("seller")}
              class="w-full text-left px-3 py-2 rounded-lg border border-slate-200 hover:border-brand-300 hover:bg-slate-50 transition"
            >
              <div class="text-sm font-medium text-slate-900">Продавец</div>
              <div class="text-xs text-slate-500">
                admin@flint.shop · demo1234
              </div>
            </button>
          </div>

          <p class="text-sm text-slate-600 mt-6 text-center">
            Нет аккаунта?
            <router-link
              to="/register"
              class="text-brand-600 hover:underline font-medium"
              >Зарегистрироваться</router-link
            >
          </p>
        </div>
      </div>
    `;
  }
}
export default LoginPage;
