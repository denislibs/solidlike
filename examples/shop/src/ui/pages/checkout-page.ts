import { Component, FlintElement, html, signal, derived, inject } from '@flint/core';
import { CartService } from '../../application/cart.service.js';
import { OrderService } from '../../application/order.service.js';
import { RouterService } from '@flint/router';
import { formatMoney, addMoney } from '../../domain/money.js';
import type { DeliveryMethod } from '../../domain/customer.js';
import '../components/price-tag.js';

@Component({ selector: 'checkout-page', shadow: 'none' })
export class CheckoutPage extends FlintElement {
  #cart = inject(CartService);
  #orders = inject(OrderService);
  #router = inject(RouterService);

  // Form state
  name      = signal('');
  email     = signal('');
  phone     = signal('');
  city      = signal('');
  street    = signal('');
  house     = signal('');
  apartment = signal('');
  postalCode = signal('');
  deliveryMethod = signal<DeliveryMethod>('courier');

  errors = signal<Record<string, string>>({});

  shippingCost = derived(() => {
    if (this.deliveryMethod.value === 'pickup') return 0;
    return this.#cart.subtotal.value >= 5_000_000 ? 0 : 50_000;
  });

  total = derived(() => addMoney(this.#cart.subtotal.value, this.shippingCost.value));

  #validate(): boolean {
    const e: Record<string, string> = {};
    if (!this.name.value.trim()) e.name = 'Укажите имя';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.value)) e.email = 'Некорректный email';
    if (!/^[\d+\-\s()]{7,}$/.test(this.phone.value)) e.phone = 'Некорректный телефон';
    if (this.deliveryMethod.value === 'courier') {
      if (!this.city.value.trim()) e.city = 'Укажите город';
      if (!this.street.value.trim()) e.street = 'Укажите улицу';
      if (!this.house.value.trim()) e.house = 'Укажите дом';
      if (!/^\d{6}$/.test(this.postalCode.value)) e.postalCode = 'Индекс — 6 цифр';
    }
    this.errors.value = e;
    return Object.keys(e).length === 0;
  }

  #onSubmit = (e: Event) => {
    e.preventDefault();
    if (this.#cart.isEmpty.value) {
      void this.#router.push('/cart');
      return;
    }
    if (!this.#validate()) return;

    const order = this.#orders.placeOrder({
      customer: {
        name: this.name.value.trim(),
        email: this.email.value.trim(),
        phone: this.phone.value.trim(),
      },
      deliveryAddress: {
        city: this.city.value.trim(),
        street: this.street.value.trim(),
        house: this.house.value.trim(),
        apartment: this.apartment.value.trim() || undefined,
        postalCode: this.postalCode.value.trim(),
      },
      deliveryMethod: this.deliveryMethod.value,
    });

    void this.#router.push(`/order/${order.id}`);
  };

  protected render() {
    const inputCls = (errKey: string) => () => {
      const base = 'w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-2';
      const err = this.errors.value[errKey];
      return err
        ? `${base} border-rose-400 focus:border-rose-500 focus:ring-rose-500/20`
        : `${base} border-slate-300 focus:border-brand-500 focus:ring-brand-500/20`;
    };
    const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';
    const errCls = 'text-xs text-rose-600 mt-1';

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
              <section class="bg-white rounded-xl shadow-sm p-6">
                <h3 class="font-semibold text-slate-900 mb-4">Контактные данные</h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label class=${labelCls} for="ck-name">Имя и фамилия</label>
                    <input id="ck-name" type="text" .value=${this.name} @input=${(e: Event) => this.name.value = (e.target as HTMLInputElement).value} class=${inputCls('name')}>
                    ${() => this.errors.value['name'] ? html`<div class=${errCls}>${this.errors.value['name']}</div>` : null}
                  </div>
                  <div>
                    <label class=${labelCls} for="ck-phone">Телефон</label>
                    <input id="ck-phone" type="tel" placeholder="+7 999 123-45-67" .value=${this.phone} @input=${(e: Event) => this.phone.value = (e.target as HTMLInputElement).value} class=${inputCls('phone')}>
                    ${() => this.errors.value['phone'] ? html`<div class=${errCls}>${this.errors.value['phone']}</div>` : null}
                  </div>
                  <div class="md:col-span-2">
                    <label class=${labelCls} for="ck-email">Email</label>
                    <input id="ck-email" type="email" .value=${this.email} @input=${(e: Event) => this.email.value = (e.target as HTMLInputElement).value} class=${inputCls('email')}>
                    ${() => this.errors.value['email'] ? html`<div class=${errCls}>${this.errors.value['email']}</div>` : null}
                  </div>
                </div>
              </section>

              <section class="bg-white rounded-xl shadow-sm p-6">
                <h3 class="font-semibold text-slate-900 mb-4">Способ доставки</h3>
                <div class="grid grid-cols-2 gap-3">
                  <label class=${() => `flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition ${this.deliveryMethod.value === 'courier' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="delivery" value="courier" .checked=${() => this.deliveryMethod.value === 'courier'} @change=${() => this.deliveryMethod.value = 'courier'} class="text-brand-600">
                    <div>
                      <div class="font-medium text-slate-900 text-sm">Курьером</div>
                      <div class="text-xs text-slate-500">${formatMoney(50000)}, бесплатно от ${formatMoney(5_000_000)}</div>
                    </div>
                  </label>
                  <label class=${() => `flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition ${this.deliveryMethod.value === 'pickup' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="delivery" value="pickup" .checked=${() => this.deliveryMethod.value === 'pickup'} @change=${() => this.deliveryMethod.value = 'pickup'} class="text-brand-600">
                    <div>
                      <div class="font-medium text-slate-900 text-sm">Самовывоз</div>
                      <div class="text-xs text-slate-500">Бесплатно</div>
                    </div>
                  </label>
                </div>
              </section>

              ${() => this.deliveryMethod.value === 'courier' ? html`
                <section class="bg-white rounded-xl shadow-sm p-6">
                  <h3 class="font-semibold text-slate-900 mb-4">Адрес доставки</h3>
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div class="md:col-span-2">
                      <label class=${labelCls} for="ck-city">Город</label>
                      <input id="ck-city" type="text" .value=${this.city} @input=${(e: Event) => this.city.value = (e.target as HTMLInputElement).value} class=${inputCls('city')}>
                      ${() => this.errors.value['city'] ? html`<div class=${errCls}>${this.errors.value['city']}</div>` : null}
                    </div>
                    <div class="md:col-span-2">
                      <label class=${labelCls} for="ck-street">Улица</label>
                      <input id="ck-street" type="text" .value=${this.street} @input=${(e: Event) => this.street.value = (e.target as HTMLInputElement).value} class=${inputCls('street')}>
                      ${() => this.errors.value['street'] ? html`<div class=${errCls}>${this.errors.value['street']}</div>` : null}
                    </div>
                    <div>
                      <label class=${labelCls} for="ck-house">Дом</label>
                      <input id="ck-house" type="text" .value=${this.house} @input=${(e: Event) => this.house.value = (e.target as HTMLInputElement).value} class=${inputCls('house')}>
                      ${() => this.errors.value['house'] ? html`<div class=${errCls}>${this.errors.value['house']}</div>` : null}
                    </div>
                    <div>
                      <label class=${labelCls} for="ck-apt">Квартира (необязательно)</label>
                      <input id="ck-apt" type="text" .value=${this.apartment} @input=${(e: Event) => this.apartment.value = (e.target as HTMLInputElement).value} class=${inputCls('apartment')}>
                    </div>
                    <div>
                      <label class=${labelCls} for="ck-zip">Почтовый индекс</label>
                      <input id="ck-zip" type="text" inputmode="numeric" maxlength="6" placeholder="123456" .value=${this.postalCode} @input=${(e: Event) => this.postalCode.value = (e.target as HTMLInputElement).value} class=${inputCls('postalCode')}>
                      ${() => this.errors.value['postalCode'] ? html`<div class=${errCls}>${this.errors.value['postalCode']}</div>` : null}
                    </div>
                  </div>
                </section>
              ` : null}
            </div>

            <aside class="bg-white rounded-xl shadow-sm p-5 h-fit space-y-4 sticky top-20">
              <h3 class="font-semibold text-slate-900">Ваш заказ</h3>

              <div class="space-y-2 text-sm">
                <div class="flex justify-between">
                  <span class="text-slate-600">Товары (${this.#cart.count})</span>
                  <span class="text-slate-900">${() => formatMoney(this.#cart.subtotal.value)}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-slate-600">Доставка</span>
                  <span class="text-slate-900">${() => this.shippingCost.value === 0 ? 'Бесплатно' : formatMoney(this.shippingCost.value)}</span>
                </div>
              </div>

              <div class="pt-3 border-t border-slate-100 flex justify-between">
                <span class="font-semibold text-slate-900">К оплате</span>
                <price-tag .amount=${this.total.value} size="md"></price-tag>
              </div>

              <button type="submit" class="w-full px-4 py-3 bg-brand-600 text-white font-medium rounded-lg hover:bg-brand-700 transition">
                Подтвердить заказ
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
