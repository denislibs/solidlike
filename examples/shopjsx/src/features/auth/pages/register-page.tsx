import { signal, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { RouterService, RouterLink } from "@flint/router";
import { control, group, FormField, valibotToValidator } from "@flint/forms";
import { FlintHead } from "@flint/head";
import { pipe, string, nonEmpty, email, minLength, picklist } from "valibot";
import { AuthService } from "~/features/auth/auth.service.js";

type Role = "buyer" | "seller";

interface RegisterValues {
  name: string;
  email: string;
  password: string;
  role: Role;
}

@Component({
  selector: "register-page",
  shadow: "none",
  imports: [RouterLink, FormField, FlintHead],
})
export class RegisterPage extends FlintElement {
  #auth = inject(AuthService);
  #router = inject(RouterService);

  #form = group<RegisterValues>({
    name: control("", undefined, {
      validators: [
        valibotToValidator(
          pipe(string(), nonEmpty("Введите имя"), minLength(2, "Минимум 2 символа")),
        ),
      ],
    }),
    email: control("", undefined, {
      validators: [
        valibotToValidator(
          pipe(string(), nonEmpty("Введите email"), email("Некорректный email")),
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
    role: control<Role>("buyer", undefined, {
      validators: [valibotToValidator(picklist(["buyer", "seller"]))],
    }),
  });

  #serverError = signal<string | null>(null);

  #onSubmit = this.#form.handleSubmit(async (values) => {
    this.#serverError.value = null;
    try {
      await this.#auth.register({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
        role: values.role,
      });
      void this.#router.push(values.role === "seller" ? "/seller" : "/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("409")) this.#serverError.value = "Email уже зарегистрирован";
      else if (msg.includes("400"))
        this.#serverError.value = "Проверьте данные: email, пароль (от 6 символов), имя";
      else this.#serverError.value = "Не удалось зарегистрироваться";
    }
  });

  #setRole = (r: Role) => () => {
    this.#form.controls.role.setValue(r);
  };

  render() {
    const inputCls =
      "w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";
    const role = this.#form.controls.role.value;
    return (
      <>
        <flint-head
          pageTitle={"Регистрация"}
          titleTemplate={"%s · Flint Shop"}
          robots={"noindex, nofollow"}
        ></flint-head>

        <div class="max-w-md mx-auto px-4 py-12">
          <div class="bg-white rounded-2xl shadow-sm p-8">
            <h1 class="text-2xl font-bold text-slate-900 mb-2">Регистрация</h1>
            <p class="text-sm text-slate-500 mb-6">
              Создайте аккаунт за 30 секунд.
            </p>

            <form onSubmit={this.#onSubmit} novalidate class="space-y-4">
              <form-field control={this.#form.controls.name} label={"Имя"}>
                <input type="text" autocomplete="name" class={inputCls} />
              </form-field>

              <form-field control={this.#form.controls.email} label={"Email"}>
                <input type="email" autocomplete="email" class={inputCls} />
              </form-field>

              <form-field
                control={this.#form.controls.password}
                label={"Пароль"}
                hint={"Минимум 6 символов"}
              >
                <input
                  type="password"
                  autocomplete="new-password"
                  class={inputCls}
                />
              </form-field>

              <div>
                <div class="block text-sm font-medium text-slate-700 mb-2">
                  Я хочу
                </div>
                <div class="grid grid-cols-2 gap-3">
                  <label
                    class={() =>
                      `flex items-start gap-3 p-3 border rounded-lg cursor-pointer transition ${role.value === "buyer" ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:border-slate-300"}`}
                  >
                    <input
                      type="radio"
                      name="role"
                      value="buyer"
                      checked={() => role.value === "buyer"}
                      onChange={this.#setRole("buyer")}
                      class="mt-0.5 text-brand-600"
                    />
                    <div>
                      <div class="font-medium text-slate-900 text-sm">
                        Покупать
                      </div>
                      <div class="text-xs text-slate-500 mt-0.5">
                        Заказы, корзина, избранное
                      </div>
                    </div>
                  </label>
                  <label
                    class={() =>
                      `flex items-start gap-3 p-3 border rounded-lg cursor-pointer transition ${role.value === "seller" ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:border-slate-300"}`}
                  >
                    <input
                      type="radio"
                      name="role"
                      value="seller"
                      checked={() => role.value === "seller"}
                      onChange={this.#setRole("seller")}
                      class="mt-0.5 text-brand-600"
                    />
                    <div>
                      <div class="font-medium text-slate-900 text-sm">
                        Продавать
                      </div>
                      <div class="text-xs text-slate-500 mt-0.5">
                        Создавать магазин и товары
                      </div>
                    </div>
                  </label>
                </div>
              </div>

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
                {() =>
                  this.#form.submitting.value ? "Создаём…" : "Создать аккаунт"}
              </button>
            </form>

            <p class="text-sm text-slate-600 mt-6 text-center">
              Уже есть аккаунт?
              <router-link
                to="/login"
                class="text-brand-600 hover:underline font-medium"
                >Войти</router-link
              >
            </p>
          </div>
        </div>
      </>
    );
  }
}
export default RegisterPage;
