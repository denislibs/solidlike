import { inject, effect } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { CartService } from '~/features/cart/cart.service.js';
import { OrderService } from '~/features/orders/order.service.js';
import { PickupPointRepository } from '~/features/pickup-points/repository.js';
import { RouterService, RouterLink } from '@flint/router';
import { formatMoney, addMoney } from '~/shared/domain/money.js';
import { createForm, control, group, FormField } from '@flint/forms';
import type { FormControl } from '@flint/forms';
import type { FormGroup } from '@flint/forms';
import { pipe, string, minLength, regex } from 'valibot';
import { PriceTag } from '~/shared/components/price-tag.js';
import { PickupPointSelector } from '~/features/pickup-points/components/pickup-point-selector.js';
void FormField;

// ── Valibot schemas ──────────────────────────────────────────────────────────

const nameSchema = pipe(string(), minLength(1, 'Укажите имя'));
const emailSchema = pipe(string(), regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Некорректный email'));
const phoneSchema = pipe(string(), regex(/^[\d+\-\s()]{7,}$/, 'Некорректный телефон'));
const citySchema = pipe(string(), minLength(1, 'Укажите город'));
const streetSchema = pipe(string(), minLength(1, 'Укажите улицу'));
const houseSchema = pipe(string(), minLength(1, 'Укажите дом'));
const postalSchema = pipe(string(), regex(/^\d{6}$/, 'Индекс — 6 цифр'));
const pickupPointSchema = pipe(string(), minLength(1, 'Выберите пункт выдачи'));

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
  pickupPointId: FormControl<string>;
  address: FormGroup<AddressControls>;
};

// ── Component ────────────────────────────────────────────────────────────────

@Component({ selector: 'checkout-page', shadow: 'none', imports: [PriceTag, PickupPointSelector, RouterLink, FormField] })
export class CheckoutPage extends FlintElement implements OnMount {
  #cart = inject(CartService);
  #orders = inject(OrderService);
  #router = inject(RouterService);
  #pickupRepo = inject(PickupPointRepository);

  // Address controls held separately for easy disable/enable
  readonly #addrCity   = control('', citySchema);
  readonly #addrStreet = control('', streetSchema);
  readonly #addrHouse  = control('', houseSchema);
  readonly #addrApt    = control('');
  readonly #addrPostal = control('', postalSchema);
  readonly #pickupPoint = control('', pickupPointSchema);

  readonly form = createForm({
    customer: group({
      name:  control('', nameSchema),
      email: control('', emailSchema),
      phone: control('', phoneSchema),
    }),
    delivery: group({
      method:  control('courier'),
      pickupPointId: this.#pickupPoint,
      address: group({
        city:       this.#addrCity,
        street:     this.#addrStreet,
        house:      this.#addrHouse,
        apartment:  this.#addrApt,
        postalCode: this.#addrPostal,
      }),
    }),
  });

  get #methodCtrl(): FormControl<string> {
    return (this.form.controls.delivery as FormGroup<DeliveryControls>)
      .controls.method as FormControl<string>;
  }

  get #isPickup(): boolean {
    return this.#methodCtrl.value.value === 'pickup';
  }

  get shippingCost(): number {
    if (this.#isPickup) return 0;
    return this.#cart.subtotal.value >= 5_000_000 ? 0 : 50_000;
  }

  // Conditional disable of irrelevant fields based on selected delivery method.
  // Disabled controls don't contribute to form.valid, so unused branch never blocks.
  onMount(): void {
    effect(() => {
      const isPickup = this.#methodCtrl.value.value === 'pickup';
      const addrControls = [
        this.#addrCity, this.#addrStreet, this.#addrHouse, this.#addrPostal,
      ];
      for (const c of addrControls) {
        if (isPickup) c.disable(); else c.enable();
      }
      if (isPickup) this.#pickupPoint.enable();
      else this.#pickupPoint.disable();
    });

    // Kick off pickup-points fetch on mount so they're ready before user
    // toggles to pickup. (Repository's load() is idempotent.)
    void this.#pickupRepo.load();
  }

  #onPickupSelected = (e: CustomEvent<string>) => {
    this.#pickupPoint.setValue(e.detail);
    this.#pickupPoint.markTouched();
  };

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
    const customer = {
      name:  (customerGroup.controls.name  as FormControl<string>).value.value.trim(),
      email: (customerGroup.controls.email as FormControl<string>).value.value.trim(),
      phone: (customerGroup.controls.phone as FormControl<string>).value.value.trim(),
    };
    const apt = this.#addrApt.value.value.trim();
    const formattedAddress = method === 'courier'
      ? [
          this.#addrCity.value.value.trim(),
          this.#addrStreet.value.value.trim(),
          this.#addrHouse.value.value.trim(),
          apt ? `кв. ${apt}` : '',
          `индекс ${this.#addrPostal.value.value.trim()}`,
        ].filter(Boolean).join(', ')
      : undefined;
    const order = await this.#orders.placeOrder({
      contactName: customer.name,
      contactEmail: customer.email,
      contactPhone: customer.phone,
      deliveryMethod: method,
      deliveryAddress: formattedAddress,
      pickupPointId: method === 'pickup' ? this.#pickupPoint.value.value : undefined,
      paymentMethod: 'card',
    });
    void this.#router.push(`/order/${order.id}`);
  });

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

    const customerGroup = this.form.controls.customer as FormGroup<{
      name: FormControl<string>;
      email: FormControl<string>;
      phone: FormControl<string>;
    }>;
    const nameCtrl  = customerGroup.controls.name  as FormControl<string>;
    const emailCtrl = customerGroup.controls.email as FormControl<string>;
    const phoneCtrl = customerGroup.controls.phone as FormControl<string>;

    return (
      <div class="max-w-5xl mx-auto px-4 py-6">
        <div class="text-sm text-slate-500 mb-4">
          <router-link to="/cart" class="hover:text-brand-600">← Корзина</router-link>
        </div>

        <h1 class="text-2xl font-bold text-slate-900 mb-6">Оформление заказа</h1>

        {() => this.#cart.isEmpty.value ? (
          <div class="bg-white rounded-xl shadow-sm p-8 text-center">
            <p class="text-slate-600 mb-4">Корзина пуста — нечего оформлять</p>
            <router-link to="/" class="text-brand-600 hover:underline">К каталогу →</router-link>
          </div>
        ) : (
          <form onSubmit={this.#onSubmit} class="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
            <div class="space-y-6">

              {/* Контактные данные */}
              <section class="bg-white rounded-xl shadow-sm p-6">
                <h3 class="font-semibold text-slate-900 mb-4">Контактные данные</h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label class={labelCls} for="ck-name">Имя и фамилия</label>
                    <form-field control={nameCtrl}>
                      <input id="ck-name" type="text" class={this.#inputCls(nameCtrl)} />
                    </form-field>
                  </div>
                  <div>
                    <label class={labelCls} for="ck-phone">Телефон</label>
                    <form-field control={phoneCtrl}>
                      <input id="ck-phone" type="tel" placeholder="+7 999 123-45-67" class={this.#inputCls(phoneCtrl)} />
                    </form-field>
                  </div>
                  <div class="md:col-span-2">
                    <label class={labelCls} for="ck-email">Email</label>
                    <form-field control={emailCtrl}>
                      <input id="ck-email" type="email" class={this.#inputCls(emailCtrl)} />
                    </form-field>
                  </div>
                </div>
              </section>

              {/* Способ доставки */}
              <section class="bg-white rounded-xl shadow-sm p-6">
                <h3 class="font-semibold text-slate-900 mb-4">Способ доставки</h3>
                <div class="grid grid-cols-2 gap-3">
                  <label class={() => `flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition ${this.#methodCtrl.value.value === 'courier' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="delivery" value="courier"
                      checked={() => this.#methodCtrl.value.value === 'courier'}
                      onChange={() => this.#methodCtrl.setValue('courier')}
                      class="text-brand-600" />
                    <div>
                      <div class="font-medium text-slate-900 text-sm">Курьером</div>
                      <div class="text-xs text-slate-500">{formatMoney(50000)}, бесплатно от {formatMoney(5_000_000)}</div>
                    </div>
                  </label>
                  <label class={() => `flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition ${this.#methodCtrl.value.value === 'pickup' ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="delivery" value="pickup"
                      checked={() => this.#methodCtrl.value.value === 'pickup'}
                      onChange={() => this.#methodCtrl.setValue('pickup')}
                      class="text-brand-600" />
                    <div>
                      <div class="font-medium text-slate-900 text-sm">Самовывоз</div>
                      <div class="text-xs text-slate-500">Бесплатно, из пункта выдачи</div>
                    </div>
                  </label>
                </div>
              </section>

              {/* Адрес ИЛИ Пункт выдачи в зависимости от метода */}
              {() => this.#methodCtrl.value.value === 'courier' ? (
                <section class="bg-white rounded-xl shadow-sm p-6">
                  <h3 class="font-semibold text-slate-900 mb-4">Адрес доставки</h3>
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div class="md:col-span-2">
                      <label class={labelCls} for="ck-city">Город</label>
                      <form-field control={this.#addrCity}>
                        <input id="ck-city" type="text" class={this.#inputCls(this.#addrCity)} />
                      </form-field>
                    </div>
                    <div class="md:col-span-2">
                      <label class={labelCls} for="ck-street">Улица</label>
                      <form-field control={this.#addrStreet}>
                        <input id="ck-street" type="text" class={this.#inputCls(this.#addrStreet)} />
                      </form-field>
                    </div>
                    <div>
                      <label class={labelCls} for="ck-house">Дом</label>
                      <form-field control={this.#addrHouse}>
                        <input id="ck-house" type="text" class={this.#inputCls(this.#addrHouse)} />
                      </form-field>
                    </div>
                    <div>
                      <label class={labelCls} for="ck-apt">Квартира (необязательно)</label>
                      <form-field control={this.#addrApt}>
                        <input id="ck-apt" type="text" class={this.#inputCls(this.#addrApt)} />
                      </form-field>
                    </div>
                    <div>
                      <label class={labelCls} for="ck-zip">Почтовый индекс</label>
                      <form-field control={this.#addrPostal}>
                        <input id="ck-zip" type="text" inputmode="numeric" maxlength="6" placeholder="123456"
                          class={this.#inputCls(this.#addrPostal)} />
                      </form-field>
                    </div>
                  </div>
                </section>
              ) : (
                <>
                  <pickup-point-selector
                    selectedId={() => this.#pickupPoint.value.value}
                    onPointSelected={this.#onPickupSelected}>
                  </pickup-point-selector>
                  {() => {
                    const showError = this.#pickupPoint.touched.value && this.#pickupPoint.invalid.value;
                    return showError
                      ? <div class="px-1 text-sm text-rose-600">{this.#pickupPoint.error}</div>
                      : null;
                  }}
                </>
              )}

            </div>

            {/* Sidebar: итого + кнопка */}
            <aside class="bg-white rounded-xl shadow-sm p-5 h-fit space-y-4 sticky top-20">
              <h3 class="font-semibold text-slate-900">Ваш заказ</h3>

              <div class="space-y-2 text-sm">
                <div class="flex justify-between">
                  <span class="text-slate-600">Товары ({this.#cart.count})</span>
                  <span class="text-slate-900">{() => formatMoney(this.#cart.subtotal.value)}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-slate-600">Доставка</span>
                  <span class="text-slate-900">{() => this.shippingCost === 0 ? 'Бесплатно' : formatMoney(this.shippingCost)}</span>
                </div>

                {() => {
                  if (this.#methodCtrl.value.value !== 'pickup') return null;
                  const id = this.#pickupPoint.value.value;
                  if (!id) return null;
                  const point = this.#pickupRepo.byId(id);
                  if (!point) return null;
                  return (
                    <div class="pt-2 border-t border-slate-100">
                      <div class="text-xs text-slate-500 mb-1">Получение</div>
                      <div class="text-sm font-medium text-slate-900">{point.name}</div>
                      <div class="text-xs text-slate-600">{point.city}, {point.address}</div>
                    </div>
                  );
                }}
              </div>

              <div class="pt-3 border-t border-slate-100 flex justify-between">
                <span class="font-semibold text-slate-900">К оплате</span>
                <price-tag amount={() => addMoney(this.#cart.subtotal.value, this.shippingCost)} size="md"></price-tag>
              </div>

              <button
                type="submit"
                disabled={() => this.form.invalid.value || this.form.submitting.value}
                class={() => `w-full px-4 py-3 font-medium rounded-lg transition ${this.form.invalid.value || this.form.submitting.value ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : 'bg-brand-600 text-white hover:bg-brand-700'}`}
              >
                {() => this.form.submitting.value ? 'Оформляем…' : 'Подтвердить заказ'}
              </button>

              <p class="text-xs text-slate-500 text-center">
                Это демо. Реальная оплата не происходит — заказ перейдёт в статус «оплачен» через 3 секунды.
              </p>
            </aside>
          </form>
        )}
      </div>
    );
  }
}

export default CheckoutPage;
