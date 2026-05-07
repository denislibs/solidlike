import { Component, FlintElement, html } from '@flint/core';
import { Storage } from './infrastructure/storage.js';
import { HttpService } from './infrastructure/http.service.js';
import { ProductRepository } from './infrastructure/product-repository.js';
import { CatalogService } from './application/catalog.service.js';
import { CartService } from './application/cart.service.js';
import { FavoritesService } from './application/favorites.service.js';
import { OrderService } from './application/order.service.js';
import './ui/layout/header.js';
import './ui/layout/footer.js';

@Component({
  selector: 'app-root',
  shadow: 'none',
  // All app-wide services live here. Subtree-override via providers in
  // individual components if you ever need it. inject(Service) anywhere
  // resolves through this injector.
  providers: [
    Storage,
    HttpService,
    ProductRepository,
    CatalogService,
    CartService,
    FavoritesService,
    OrderService,
  ],
})
export class AppRoot extends FlintElement {
  protected render() {
    return html`
      <div class="flex flex-col min-h-screen">
        <app-header></app-header>
        <main class="flex-1">
          <router-outlet></router-outlet>
        </main>
        <app-footer></app-footer>
      </div>
    `;
  }
}
