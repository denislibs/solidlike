import { signal, inject, effect } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';
import type { OnMount } from '@flint/element';
import { SellerService } from '~/features/seller/seller.service.js';
import type { Store } from '~/features/stores/domain.js';

@Component({ selector: 'seller-store-form', shadow: 'none' })
export class SellerStoreForm extends FlintElement implements OnMount {
  #seller = inject(SellerService);

  /** When set, form switches to edit mode for this store. */
  store = input<Store | null>(null, { type: Object });

  created = output<void>();
  saved = output<void>();

  #name = signal('');
  #description = signal('');
  #city = signal('Москва');
  #shippingMin = signal('1');
  #shippingMax = signal('7');
  #logoUrl = signal('');
  #bannerUrl = signal('');
  #uploadingLogo = signal(false);
  #uploadingBanner = signal(false);
  #error = signal<string | null>(null);
  #submitting = signal(false);

  onMount() {
    // Pre-fill form fields when in edit mode.
    effect(() => {
      const s = this.store.value;
      if (!s) return;
      this.#name.value = s.name;
      this.#description.value = s.description;
      this.#city.value = s.city;
      this.#shippingMin.value = String(s.shippingDays.min);
      this.#shippingMax.value = String(s.shippingDays.max);
      this.#logoUrl.value = s.logo;
      this.#bannerUrl.value = s.banner;
    });
  }

  #onSubmit = async (e: Event) => {
    e.preventDefault();
    this.#error.value = null;
    this.#submitting.value = true;
    try {
      const payload = {
        name: this.#name.peek().trim(),
        description: this.#description.peek().trim(),
        city: this.#city.peek().trim(),
        shippingMin: parseInt(this.#shippingMin.peek(), 10),
        shippingMax: parseInt(this.#shippingMax.peek(), 10),
        logo: this.#logoUrl.peek() || undefined,
        banner: this.#bannerUrl.peek() || undefined,
      };
      const editing = this.store.peek();
      if (editing) {
        await this.#seller.updateStore(editing.id, payload);
        this.saved.emit();
      } else {
        await this.#seller.createStore(payload);
        this.#name.value = '';
        this.#description.value = '';
        this.#logoUrl.value = '';
        this.#bannerUrl.value = '';
        this.created.emit();
      }
    } catch (err) {
      this.#error.value = err instanceof Error ? err.message : String(err);
    } finally {
      this.#submitting.value = false;
    }
  };

  #onLogoFile = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.#uploadingLogo.value = true;
    try { this.#logoUrl.value = await this.#seller.uploadImage(file); }
    catch (err) { this.#error.value = err instanceof Error ? err.message : String(err); }
    finally { this.#uploadingLogo.value = false; }
  };

  #onBannerFile = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.#uploadingBanner.value = true;
    try { this.#bannerUrl.value = await this.#seller.uploadImage(file); }
    catch (err) { this.#error.value = err instanceof Error ? err.message : String(err); }
    finally { this.#uploadingBanner.value = false; }
  };

  render() {
    const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
    const labelCls = 'block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5';

    return (
      <>{() => {
        const editing = this.store.value !== null;
        const submitLabel = editing ? 'Сохранить' : 'Создать магазин';
        const submittingLabel = editing ? 'Сохраняем…' : 'Создаём…';
        return (
          <form onSubmit={this.#onSubmit} class="bg-slate-50 rounded-xl p-5 space-y-4">
            <div>
              <label for="ssf-name" class={labelCls}>Название магазина *</label>
              <input id="ssf-name" type="text" required minlength="2"
                value={this.#name}
                onInput={(e: Event) => { this.#name.value = (e.target as HTMLInputElement).value; }}
                class={inputCls} />
            </div>

            <div>
              <label for="ssf-desc" class={labelCls}>Описание</label>
              <textarea id="ssf-desc" rows="2"
                value={this.#description}
                onInput={(e: Event) => { this.#description.value = (e.target as HTMLTextAreaElement).value; }}
                class={inputCls}></textarea>
            </div>

            <div class="grid grid-cols-3 gap-3">
              <div>
                <label class={labelCls}>Город</label>
                <input type="text"
                  value={this.#city}
                  onInput={(e: Event) => { this.#city.value = (e.target as HTMLInputElement).value; }}
                  class={inputCls} />
              </div>
              <div>
                <label class={labelCls}>Доставка от (дн)</label>
                <input type="number" min="1" max="30"
                  value={this.#shippingMin}
                  onInput={(e: Event) => { this.#shippingMin.value = (e.target as HTMLInputElement).value; }}
                  class={inputCls} />
              </div>
              <div>
                <label class={labelCls}>Доставка до (дн)</label>
                <input type="number" min="1" max="30"
                  value={this.#shippingMax}
                  onInput={(e: Event) => { this.#shippingMax.value = (e.target as HTMLInputElement).value; }}
                  class={inputCls} />
              </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class={labelCls}>Логотип</label>
                <input type="file" accept="image/*" onChange={this.#onLogoFile} class="text-xs" />
                {() => this.#uploadingLogo.value ? <div class="text-xs text-slate-500 mt-1">Загружаем…</div> : null}
                {() => this.#logoUrl.value ? <img src={this.#logoUrl.value} alt="" class="mt-2 w-16 h-16 rounded-lg object-cover" /> : null}
              </div>
              <div>
                <label class={labelCls}>Баннер</label>
                <input type="file" accept="image/*" onChange={this.#onBannerFile} class="text-xs" />
                {() => this.#uploadingBanner.value ? <div class="text-xs text-slate-500 mt-1">Загружаем…</div> : null}
                {() => this.#bannerUrl.value ? <img src={this.#bannerUrl.value} alt="" class="mt-2 h-16 rounded-lg object-cover" /> : null}
              </div>
            </div>

            {() => this.#error.value ? (
              <div class="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{this.#error.value}</div>
            ) : null}

            <button type="submit"
              disabled={() => this.#submitting.value}
              class={() => this.#submitting.value
                ? 'w-full px-4 py-2.5 bg-slate-300 text-slate-500 rounded-lg font-medium'
                : 'w-full px-4 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition'}>
              {() => this.#submitting.value ? submittingLabel : submitLabel}
            </button>
          </form>
        );
      }}</>
    );
  }
}
