import { Component, FlintElement, html, signal } from '@flint/core';
import '@flint/head';

@Component({ selector: 'demo-head', shadow: 'none' })
export class DemoHead extends FlintElement {
  productName = signal('Sapphire Pendant');
  price = signal(199);

  render() {
    return html`
      <div class="space-y-3">
        <flint-head
          .pageTitle=${() => this.productName.value}
          .titleTemplate=${'%s · Demo Shop'}
          .description=${() => `Buy a ${this.productName.value} for $${this.price.value}.`}
          .canonical=${'https://example.com/products/sapphire'}
          .og=${() => ({
            type: 'product',
            title: this.productName.value,
            description: `Buy a ${this.productName.value}`,
            image: 'https://example.com/img/sapphire.jpg',
          })}
          .jsonLd=${() => ({
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: this.productName.value,
            offers: { '@type': 'Offer', price: this.price.value, priceCurrency: 'USD' },
          })}
        ></flint-head>

        <div class="space-y-2">
          <label class="block text-sm">
            <span class="text-slate-400">Product name</span>
            <input
              class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
              .value=${this.productName}
              @input=${(e: Event) => { this.productName.value = (e.target as HTMLInputElement).value; }}
            />
          </label>
          <label class="block text-sm">
            <span class="text-slate-400">Price (USD)</span>
            <input
              type="number"
              class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
              .value=${() => String(this.price.value)}
              @input=${(e: Event) => { this.price.value = Number((e.target as HTMLInputElement).value) || 0; }}
            />
          </label>
        </div>

        <div class="text-xs text-slate-500 leading-5">
          Watch the browser tab title and DevTools → Elements → <code>&lt;head&gt;</code>.
          The <code>&lt;title&gt;</code>, <code>&lt;meta name="description"&gt;</code>,
          OG tags, canonical, and JSON-LD update live as you type.
        </div>

        <div class="text-xs font-mono p-2 rounded bg-slate-900 text-orange-300">
          document.title = "${() => `${this.productName.value} · Demo Shop`}"
        </div>
      </div>
    `;
  }
}
