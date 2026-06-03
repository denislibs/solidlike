import { signal, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { RouterService, RouterLink } from "@flint/router";
import { control, group, FormField, valibotToValidator } from "@flint/forms";
import { FlintHead } from "@flint/head";
import { pipe, string, nonEmpty, email, minLength } from "valibot";
import { AuthService } from "~/features/auth/auth.service.js";

interface LoginValues {
  email: string;
  password: string;
}

@Component({
  selector: "login-page",
  shadow: "none",
  imports: [RouterLink, FormField, FlintHead],
})
export class LoginPage extends FlintElement {
  #auth = inject(AuthService);
  #router = inject(RouterService);

  #form = group<LoginValues>({
    email: control("", undefined, {
      validators: [
        valibotToValidator(
          pipe(
            string(),
            nonEmpty("Введите email"),
            email("Некорректный email"),
          ),
        ),
      ],
    }),
    password: control("", undefined, {
      validators: [
        valibotToValidator(
          pipe(string(), minLength(6, "Минимум 6 символов")),
        ),
      ],
    }),
  });

  #serverError = signal<string | null>(null);

  #onSubmit = this.#form.handleSubmit(async (values) => {
    this.#serverError.value = null;
    try {
      await this.#auth.login(values.email.trim(), values.password);
      void this.#router.push("/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#serverError.value = msg.includes("401")
        ? "Неверные email или пароль"
        : "Не удалось войти";
    }
  });

  #fillDemo = (role: "buyer" | "seller") => () => {
    this.#form.controls.email.setValue(
      role === "buyer" ? "buyer@flint.shop" : "admin@flint.shop",
    );
    this.#form.controls.password.setValue("demo1234");
  };

  render() {
    return (
      <>
        <flint-head
          pageTitle={"Вход"}
          titleTemplate={"%s · Flint Shop"}
          robots={"noindex, nofollow"}
        ></flint-head>

        <div class="max-w-md mx-auto px-4 py-12">
          <div class="bg-white rounded-2xl shadow-sm p-8">
            <h1 class="text-2xl font-bold text-slate-900 mb-2">Вход</h1>
            <p class="text-sm text-slate-500 mb-6">
              Войдите в свой аккаунт чтобы покупать или продавать.
            </p>

            <form onSubmit={this.#onSubmit} novalidate class="space-y-4">
              <form-field control={this.#form.controls.email} label={"Email"}>
                <input
                  type="email"
                  autocomplete="email"
                  class="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </form-field>

              <form-field
                control={this.#form.controls.password}
                label={"Пароль"}
              >
                <input
                  type="password"
                  autocomplete="current-password"
                  class="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </form-field>

              {() =>
                this.#serverError.value
                  ? (
                      <div
                        class="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
                      >
                        {this.#serverError.value}
                      </div>
                    )
                  : null}

              <button
                type="submit"
                disabled={() => this.#form.submitting.value}
                class={() =>
                  `w-full px-4 py-3 font-medium rounded-lg transition ${this.#form.submitting.value ? "bg-slate-300 text-slate-500" : "bg-brand-600 text-white hover:bg-brand-700"}`}
              >
                {() => (this.#form.submitting.value ? "Входим…" : "Войти")}
              </button>
            </form>

            <div class="mt-6 pt-6 border-t border-slate-100 space-y-3">
              <div
                class="text-xs text-slate-500 font-medium uppercase tracking-wide"
              >
                Демо-аккаунты
              </div>
              <button
                onClick={this.#fillDemo("buyer")}
                class="w-full text-left px-3 py-2 rounded-lg border border-slate-200 hover:border-brand-300 hover:bg-slate-50 transition"
              >
                <div class="text-sm font-medium text-slate-900">Покупатель</div>
                <div class="text-xs text-slate-500">
                  buyer@flint.shop · demo1234
                </div>
              </button>
              <button
                onClick={this.#fillDemo("seller")}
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
      </>
    );
  }
}
export default LoginPage;
