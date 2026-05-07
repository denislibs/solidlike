import { Component, FlintElement, html, inject } from '@flint/core';
import type { OnMount } from '@flint/core';
import { CartService } from '../../application/cart.service.js';
import { OrderService } from '../../application/order.service.js';
import { RouterService } from '@flint/router';
import { formatMoney, addMoney } from '../../domain/money.js';
import { createForm, control, group, FormField } from '@flint/forms';
import type { FormControl } from '@flint/forms';
import type { FormGroup } from '@flint/forms';
// Named imports tree-shake — esbuild drops unused valibot exports.
import { pipe, string, minLength, regex } from 'valibot';
import '../components/price-tag.js';

// Register form-field custom element
void FormField;

// ── Valibot schemas ──────────────────────────────────────────────────────────

const nameSchema = pipe(
  string(),
  minLength(1, 'Укажите имя'),
);

const emailSchema = pipe(
  string(),
  regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Некорректный email'),
);

const phoneSchema = pipe(
  string(),
  regex(/^[\d+\-\s()]{7,}$/, 'Некорректный телефон'),
);

const citySchema = pipe(string(), minLength(1, 'Укажите город'));
const streetSchema = pipe(string(), minLength(1, 'Укажите улицу'));
const houseSchema = pipe(string(), minLength(1, 'Укажите дом'));
const postalSchema = pipe(string(), regex(/^\d{6}$/, 'Индекс — 6 цифр'));

// ── Types ────────────────────────────────────────────────────────────────────

type AddressControls = {
  city: FormControl<string>;
  street: FormControl<string>;
  house: FormControl<string>;
  apartment: FormControl<string>;
  postalCode: FormControl<string>;
};

type DeliveryControls = {
  method: FormControl<string>;
  address: FormGroup<AddressControls>;
};

type CheckoutControls = {
  customer: FormGroup<{
    name: FormControl<string>;
    email: FormControl<string>;
    phone: FormControl<string>;
  }>;
  delivery: FormGroup<DeliveryControls>;
};

// ── Component ────────────────────────────────────────────────────────────────

@Component({ selector: 'checkout-page', shadow: 'none' })
export class CheckoutPage extends FlintElement implements OnMount {
  #cart = inject(CartService);
  #orders = inject(OrderService);
  #router = inject(RouterService);

  // Address controls held separately for easy disable/enable
  readonly #addrCity    = control('', citySchema);
  readonly #addrStreet  = control('', streetSchema);
  readonly #addrHouse   = control('', houseSchema);
  readonly #addrApt     = control('');
  readonly #addrPostal  = control('', postalSchema);

  readonly form = createForm({
    customer: group({
      name:  control('', nameSchema),
      email: control('', emailSchema),
      phone: control('', phoneSchema),
    }),
    delivery: group({
      method:  control('courier'),
      address: group({
        city:       this.#addrCity,
        street:     this.#addrStreet,
        house:      this.#addrHouse,
        apartment:  this.#addrApt,
        postalCode: this.#addrPostal,
      }),
    }),
  });

  // Typed convenience getters
  get #methodCtrl(): FormControl<string> {
    return (this.form.controls.delivery as FormGroup<DeliveryControls>)
      .controls.method as FormControl<string>;
  }

  get #isPickup(): boolean {
    return this.#methodCtrl.value.value === 'pickup';
  }

  // Shipping cost reactive helper (derived from method signal)
  get shippingCost(): number {
    if (this.#isPickup) return 0;
    return this.#cart.subtotal.value >= 5_000_000 ? 0 : 50_000;
  }

  // Toggle address control validation when method changes.
  // Use this.effect() (from FlintElement) so the effect is auto-disposed
  // when the component unmounts. Hooked via OnMount lifecycle interface
  // — preferred over overriding connectedCallback.
  onMount(): void {
    this.effect(() => {
      const isPickup = this.#methodCtrl.value.value === 'pickup';
      const addrControls: FormControl<string>[] = [
        this.#addrCity,
        this.#addrStreet,
        this.#addrHouse,
        this.#addrPostal,
      ];
      for (const c of addrControls) {
        if (isPickup) c.disable(); else c.enable();
      }
    });
  }

  // Submit handler
  #onSubmit = this.form.handleSubmit(async () => {
    if (this.#cart.isEmpty.value) {
      void this.#router.push('/cart');
      return;
    }
    const method = this.#methodCtrl.value.value as 'courier' | 'pickup';
    const customerGroup = this.form.controls.customer as FormGroup<{
      name: FormControl<string>;
      email: FormControl<string>;
      phone: FormControl<string>;
    }>;
    const order = this.#orders.placeOrder({
      customer: {
        name:  (customerGroup.controls.name  as FormControl<string>).value.value.trim(),
        email: (customerGroup.controls.email as FormControl<string>).value.value.trim(),
        phone: (customerGroup.controls.phone as FormControl<string>).value.value.trim(),
      },
      deliveryAddress: {
        city:       this.#addrCity.value.value.trim(),
        street:     this.#addrStreet.value.value.trim(),
        house:      this.#addrHouse.value.value.trim(),
        apartment:  this.#addrApt.value.value.trim() || undefined,
        postalCode: this.#addrPostal.value.value.trim(),
      },
      deliveryMethod: method,
    });
    void this.#router.push(`/order/${order.id}`);
  });

  // ── Helpers ────────────────────────────────────────────────────────────────

  #inputCls(ctrl: FormControl<string>): () => string {
    return () => {
      const base = 'w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-2';
      const hasError = ctrl.touched.value && ctrl.invalid.value;
      return hasError
        ? `${base} border-rose-400 focus:border-rose-500 focus:ring-rose-500/20`
        : `${base} border-slate-300 focus:border-brand-500 focus:ring-brand-500/20`;
    };
  }

  render() {
    const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';

    // Customer group controls
    const customerGroup = this.form.controls.customer as FormGroup<{
      name: FormControl<string>;
      email: FormControl<string>;
      phone: FormControl<string>;
    }>;
    const nameCtrl  = customerGroup.controls.name  as FormControl<string>;
    const emailCtrl = customerGroup.controls.email as FormControl<string>;
    const phoneCtrl = customerGroup.controls.phone as FormControl<string>;

    return html`
      <div class="max-w-5xl mx-auto px-4 py-6">
        <div class="text-sm text-slate-500 mb-4">
          <router-link to="/cart" class="hover:text-brand-600">← Корзина</router-link>
        </div>

        <h1 class="text-2xl font-bold text-slate-900 mb-6">Оформление заказа</h1>

        ${() => this.#cart.isEmpty.value ? html`
          <div class="bg-white rounded-xl shadow-sm p-8 text-center">
            <p class="text-slate-600 mb-4">Корзина пуста — нечего оформлять</p>
            <router-link to="/" class="text-brand-600 hover:underline">К каталогу →</router-link>
          </div>
        ` : html`
          <form @submit=${this.#onSubmit} class="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
            <div class="space-y-6">

              <!-- Контактные данные -->
              <section class="bg-white rounded-xl shadow-sm p-6">
                <h3 class="font-semibold text-slate-900 mb-4">Контактные данные</h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label class=${labelCls} for="ck-name">Имя и фамилия</label>
                    <form-field .control=${nameCtrl}>
                      <input id="ck-name" type="text" class=${this.#inputCls(nameCtrl)}>
                    </form-field>
                  </div>
                  <div>
                    <label class=${labelCls} for="ck-phone">Телефон</label>
                    <form-field .control=${phoneCtrl}>
                      <input id="ck-phone" type="tel" placeholder="+7 999 123-45-67" class=${this.#inputCls(phoneCtrl)}>
                    </form-field>
                  </div>
                  <div class="md:col-span-2">
                    <label class=${labelCls} for="ck-email">Email</label>
                    <form-field .control=${emailCtrl}>
                      <input id="ck-email" type="email" class=${this.#inputCls(emailCtrl)}>
                    </form-field>
                  </div>
                </div>
              </section>

              <!-- Способ доставки -->
              <section class="bg-white rounded-xl shadow-sm p-6">
                <h3 class="font-semibold text-slate-900 mb-4">Способ доставки</h3>
                <div class="grid grid-cols-2 gap-3">
                  <label class=${() => `flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition ${this.#methodCtrl.value.value === 'courier' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="delivery" value="courier"
                      .checked=${() => this.#methodCtrl.value.value === 'courier'}
                      @change=${() => this.#methodCtrl.setValue('courier')}
                      class="text-brand-600">
                    <div>
                      <div class="font-medium text-slate-900 text-sm">Курьером</div>
                      <div class="text-xs text-slate-500">${formatMoney(50000)}, бесплатно от ${formatMoney(5_000_000)}</div>
                    </div>
                  </label>
                  <label class=${() => `flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition ${this.#methodCtrl.value.value === 'pickup' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="delivery" value="pickup"
                      .checked=${() => this.#methodCtrl.value.value === 'pickup'}
                      @change=${() => this.#methodCtrl.setValue('pickup')}
                      class="text-brand-600">
                    <div>
                      <div class="font-medium text-slate-900 text-sm">Самовывоз</div>
                      <div class="text-xs text-slate-500">Бесплатно</div>
                    </div>
                  </label>
                </div>
              </section>

              <!-- Адрес доставки (только для курьера) -->
              ${() => this.#methodCtrl.value.value === 'courier' ? html`
                <section class="bg-white rounded-xl shadow-sm p-6">
                  <h3 class="font-semibold text-slate-900 mb-4">Адрес доставки</h3>
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div class="md:col-span-2">
                      <label class=${labelCls} for="ck-city">Город</label>
                      <form-field .control=${this.#addrCity}>
                        <input id="ck-city" type="text" class=${this.#inputCls(this.#addrCity)}>
                      </form-field>
                    </div>
                    <div class="md:col-span-2">
                      <label class=${labelCls} for="ck-street">Улица</label>
                      <form-field .control=${this.#addrStreet}>
                        <input id="ck-street" type="text" class=${this.#inputCls(this.#addrStreet)}>
                      </form-field>
                    </div>
                    <div>
                      <label class=${labelCls} for="ck-house">Дом</label>
                      <form-field .control=${this.#addrHouse}>
                        <input id="ck-house" type="text" class=${this.#inputCls(this.#addrHouse)}>
                      </form-field>
                    </div>
                    <div>
                      <label class=${labelCls} for="ck-apt">Квартира (необязательно)</label>
                      <form-field .control=${this.#addrApt}>
                        <input id="ck-apt" type="text" class=${this.#inputCls(this.#addrApt)}>
                      </form-field>
                    </div>
                    <div>
                      <label class=${labelCls} for="ck-zip">Почтовый индекс</label>
                      <form-field .control=${this.#addrPostal}>
                        <input id="ck-zip" type="text" inputmode="numeric" maxlength="6" placeholder="123456"
                          class=${this.#inputCls(this.#addrPostal)}>
                      </form-field>
                    </div>
                  </div>
                </section>
              ` : null}

            </div>

            <!-- Sidebar: итого + кнопка -->
            <aside class="bg-white rounded-xl shadow-sm p-5 h-fit space-y-4 sticky top-20">
              <h3 class="font-semibold text-slate-900">Ваш заказ</h3>

              <div class="space-y-2 text-sm">
                <div class="flex justify-between">
                  <span class="text-slate-600">Товары (${this.#cart.count})</span>
                  <span class="text-slate-900">${() => formatMoney(this.#cart.subtotal.value)}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-slate-600">Доставка</span>
                  <span class="text-slate-900">${() => this.shippingCost === 0 ? 'Бесплатно' : formatMoney(this.shippingCost)}</span>
                </div>
              </div>

              <div class="pt-3 border-t border-slate-100 flex justify-between">
                <span class="font-semibold text-slate-900">К оплате</span>
                <price-tag .amount=${() => addMoney(this.#cart.subtotal.value, this.shippingCost)} size="md"></price-tag>
              </div>

              <button
                type="submit"
                .disabled=${() => this.form.invalid.value || this.form.submitting.value}
                class=${() => `w-full px-4 py-3 font-medium rounded-lg transition ${this.form.invalid.value || this.form.submitting.value ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : 'bg-brand-600 text-white hover:bg-brand-700'}`}
              >
                ${() => this.form.submitting.value ? 'Оформляем…' : 'Подтвердить заказ'}
              </button>

              <p class="text-xs text-slate-500 text-center">
                Это демо. Реальная оплата не происходит — заказ перейдёт в статус &laquo;оплачен&raquo; через 3 секунды.
              </p>
            </aside>
          </form>
        `}
      </div>
    `;
  }
}

export default CheckoutPage;
