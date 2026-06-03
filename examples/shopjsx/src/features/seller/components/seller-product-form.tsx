import { signal, inject, effect } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';
import type { OnMount } from '@flint/element';
import { SellerService } from '~/features/seller/seller.service.js';
import type { Store } from '~/features/stores/domain.js';
import type { Category } from '~/features/categories/domain.js';
import type { Product } from '~/features/products/domain.js';

@Component({ selector: 'seller-product-form', shadow: 'none' })
export class SellerProductForm extends FlintElement implements OnMount {
  #seller = inject(SellerService);

  stores = input<Store[]>([], { type: Array });
  categories = input<Category[]>([], { type: Array });
  /** When set, the store dropdown is hidden and the form posts to this store. */
  lockedStoreId = input<string>('');
  /** When set, form switches to edit mode. */
  product = input<Product | null>(null, { type: Object });
  created = output<void>();
  saved = output<void>();
  cancel = output<void>();

  #storeId = signal('');
  #categoryId = signal('');
  #name = signal('');
  #brand = signal('');
  #sku = signal('');
  #shortDescription = signal('');
  #description = signal('');
  #priceRubles = signal('');
  #oldPriceRubles = signal('');
  #images = signal<string[]>([]);
  #specsText = signal('');
  #inStock = signal(true);
  #uploading = signal(false);
  #error = signal<string | null>(null);
  #submitting = signal(false);

  onMount() {
    // Pre-fill form fields from product when in edit mode.
    effect(() => {
      const p = this.product.value;
      if (!p) return;
      this.#storeId.value = p.storeId;
      this.#categoryId.value = p.categoryId;
      this.#name.value = p.name;
      this.#brand.value = p.brand;
      this.#sku.value = p.sku;
      this.#shortDescription.value = p.shortDescription;
      this.#description.value = p.description;
      this.#priceRubles.value = (p.price / 100).toString();
      this.#oldPriceRubles.value = p.oldPrice ? (p.oldPrice / 100).toString() : '';
      this.#images.value = p.images.slice();
      this.#specsText.value = Object.entries(p.specs).map(([k, v]) => `${k}: ${v}`).join('\n');
      this.#inStock.value = p.inStock;
    });
  }

  #parseSpecs(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const line of this.#specsText.peek().split('\n')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim();
      if (k && v) out[k] = v;
    }
    return out;
  }

  #onSubmit = async (e: Event) => {
    e.preventDefault();
    this.#error.value = null;
    this.#submitting.value = true;
    try {
      const priceR = parseFloat(this.#priceRubles.peek());
      const oldR = parseFloat(this.#oldPriceRubles.peek());
      if (!Number.isFinite(priceR) || priceR <= 0) throw new Error('Укажите цену');
      const images = this.#images.peek().length > 0
        ? this.#images.peek()
        : [`https://picsum.photos/seed/${encodeURIComponent(this.#name.peek() || 'new')}/800/800`];
      const payload = {
        storeId: this.#storeId.peek(),
        categoryId: this.#categoryId.peek(),
        name: this.#name.peek().trim(),
        brand: this.#brand.peek().trim() || 'Generic',
        sku: this.#sku.peek().trim(),
        shortDescription: this.#shortDescription.peek().trim(),
        description: this.#description.peek().trim(),
        price: Math.round(priceR * 100),
        oldPrice: Number.isFinite(oldR) && oldR > priceR ? Math.round(oldR * 100) : null,
        images,
        specs: this.#parseSpecs(),
        inStock: this.#inStock.peek(),
      };
      const editing = this.product.peek();
      if (editing) {
        await this.#seller.updateProduct(editing.id, payload);
        this.saved.emit();
      } else {
        await this.#seller.createProduct(payload);
        this.#name.value = '';
        this.#brand.value = '';
        this.#sku.value = '';
        this.#shortDescription.value = '';
        this.#description.value = '';
        this.#priceRubles.value = '';
        this.#oldPriceRubles.value = '';
        this.#images.value = [];
        this.#specsText.value = '';
        this.created.emit();
      }
    } catch (err) {
      this.#error.value = err instanceof Error ? err.message : String(err);
    } finally {
      this.#submitting.value = false;
    }
  };

  #onImageUpload = async (e: Event) => {
    const files = Array.from((e.target as HTMLInputElement).files ?? []);
    if (files.length === 0) return;
    this.#uploading.value = true;
    try {
      const urls = await Promise.all(files.map(f => this.#seller.uploadImage(f)));
      this.#images.value = [...this.#images.peek(), ...urls];
      (e.target as HTMLInputElement).value = '';
    } catch (err) {
      this.#error.value = err instanceof Error ? err.message : String(err);
    } finally {
      this.#uploading.value = false;
    }
  };

  #removeImage = (idx: number) => () => {
    this.#images.value = this.#images.peek().filter((_, i) => i !== idx);
  };

  render() {
    const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
    const labelCls = 'block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5';

    return (
      <>{() => {
        const stores = this.stores.value;
        const categories = this.categories.value;
        const locked = this.lockedStoreId.value;

        // Default selections
        if (locked) this.#storeId.value = locked;
        else if (!this.#storeId.peek() && stores.length > 0) this.#storeId.value = stores[0]!.id;
        if (!this.#categoryId.peek() && categories.length > 0) this.#categoryId.value = categories[0]!.id;

        return (
          <form onSubmit={this.#onSubmit} class="bg-slate-50 rounded-xl p-5 space-y-4">
            <div class={locked ? '' : 'grid grid-cols-1 md:grid-cols-2 gap-3'}>
              {locked ? null : (
                <div>
                  <label class={labelCls}>Магазин *</label>
                  <select
                    value={this.#storeId}
                    onChange={(e: Event) => { this.#storeId.value = (e.target as HTMLSelectElement).value; }}
                    class={inputCls}>
                    {stores.map(s => <option value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label class={labelCls}>Категория *</label>
                <select
                  value={this.#categoryId}
                  onChange={(e: Event) => { this.#categoryId.value = (e.target as HTMLSelectElement).value; }}
                  class={inputCls}>
                  {categories.map(c => <option value={c.id}>{c.icon} {c.name}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label class={labelCls}>Название *</label>
              <input type="text" required minlength="2"
                value={this.#name}
                onInput={(e: Event) => { this.#name.value = (e.target as HTMLInputElement).value; }}
                class={inputCls} />
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label class={labelCls}>Бренд</label>
                <input type="text"
                  value={this.#brand}
                  onInput={(e: Event) => { this.#brand.value = (e.target as HTMLInputElement).value; }}
                  class={inputCls} />
              </div>
              <div>
                <label class={labelCls}>Артикул (SKU)</label>
                <input type="text"
                  value={this.#sku}
                  onInput={(e: Event) => { this.#sku.value = (e.target as HTMLInputElement).value; }}
                  class={inputCls} />
              </div>
            </div>

            <div>
              <label class={labelCls}>Краткое описание</label>
              <input type="text"
                value={this.#shortDescription}
                onInput={(e: Event) => { this.#shortDescription.value = (e.target as HTMLInputElement).value; }}
                class={inputCls} />
            </div>

            <div>
              <label class={labelCls}>Полное описание</label>
              <textarea rows="3"
                value={this.#description}
                onInput={(e: Event) => { this.#description.value = (e.target as HTMLTextAreaElement).value; }}
                class={inputCls}></textarea>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label class={labelCls}>Цена (₽) *</label>
                <input type="number" required min="1" step="0.01"
                  value={this.#priceRubles}
                  onInput={(e: Event) => { this.#priceRubles.value = (e.target as HTMLInputElement).value; }}
                  class={inputCls} />
              </div>
              <div>
                <label class={labelCls}>Старая цена (₽, для скидки)</label>
                <input type="number" min="1" step="0.01"
                  value={this.#oldPriceRubles}
                  onInput={(e: Event) => { this.#oldPriceRubles.value = (e.target as HTMLInputElement).value; }}
                  class={inputCls} />
              </div>
            </div>

            <div>
              <label class={labelCls}>Картинки (можно несколько)</label>
              <input type="file" accept="image/*" multiple onChange={this.#onImageUpload} class="text-xs" />
              {() => this.#uploading.value ? <div class="text-xs text-slate-500 mt-1">Загружаем…</div> : null}
              {() => this.#images.value.length > 0 ? (
                <div class="flex flex-wrap gap-2 mt-2">
                  {this.#images.value.map((url, i) => (
                    <div key={i} class="relative group">
                      <img src={url} alt="" class="w-16 h-16 rounded-lg object-cover bg-slate-100" />
                      <button type="button" onClick={this.#removeImage(i)}
                        class="absolute -top-1 -right-1 w-5 h-5 bg-rose-500 text-white text-xs rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div>
              <label class={labelCls}>Характеристики (по строке: «ключ: значение»)</label>
              <textarea rows="3" placeholder="Цвет: чёрный&#10;Размер: M"
                value={this.#specsText}
                onInput={(e: Event) => { this.#specsText.value = (e.target as HTMLTextAreaElement).value; }}
                class={`${inputCls} font-mono text-xs`}></textarea>
            </div>

            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox"
                checked={this.#inStock}
                onChange={(e: Event) => { this.#inStock.value = (e.target as HTMLInputElement).checked; }}
                class="rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
              <span>В наличии</span>
            </label>

            {() => this.#error.value ? (
              <div class="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{this.#error.value}</div>
            ) : null}

            <button type="submit"
              disabled={() => this.#submitting.value || this.#uploading.value}
              class={() => this.#submitting.value || this.#uploading.value
                ? 'w-full px-4 py-2.5 bg-slate-300 text-slate-500 rounded-lg font-medium'
                : 'w-full px-4 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition'}>
              {() => {
                const editing = this.product.value !== null;
                if (this.#submitting.value) return editing ? 'Сохраняем…' : 'Создаём…';
                return editing ? 'Сохранить' : 'Добавить товар';
              }}
            </button>
          </form>
        );
      }}</>
    );
  }
}
