import { html } from '@flint/core';
import { Component, FlintElement } from '@flint/element';

@Component({ selector: 'app-footer', shadow: 'none' })
export class AppFooter extends FlintElement {
  render() {
    return html`
      <footer class="bg-slate-900 text-slate-300 py-8 mt-12">
        <div class="max-w-7xl mx-auto px-4 text-sm">
          <div class="flex items-center justify-between">
            <div>
              <div class="font-semibold text-white mb-1">⚡ Flint Shop</div>
              <div class="text-slate-400">Демо-приложение на Flint framework</div>
            </div>
            <div class="text-slate-400">© 2026</div>
          </div>
        </div>
      </footer>
    `;
  }
}
