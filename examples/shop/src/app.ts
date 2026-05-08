import { Component, FlintElement, html } from "@flint/core";
import { Storage } from "./infrastructure/storage.js";
import { HttpService } from "./infrastructure/http.service.js";
import { ProductRepository } from "./infrastructure/product-repository.js";
import { CategoryRepository } from "./infrastructure/category-repository.js";
import { StoreRepository } from "./infrastructure/store-repository.js";
import { ReviewRepository } from "./infrastructure/review-repository.js";
import { PickupPointRepository } from "./infrastructure/pickup-point-repository.js";
import { CatalogService } from "./application/catalog.service.js";
import { CategoryService } from "./application/category.service.js";
import { StoreService } from "./application/store.service.js";
import { ReviewService } from "./application/review.service.js";
import { CartService } from "./application/cart.service.js";
import { FavoritesService } from "./application/favorites.service.js";
import { OrderService } from "./application/order.service.js";
import { AuthService } from "./application/auth.service.js";
import { SellerService } from "./application/seller.service.js";
import { AppHeader } from "./ui/layout/header.js";
import { AppFooter } from "./ui/layout/footer.js";
import { RouterOutlet } from "@flint/router";

@Component({
  selector: "app-root",
  shadow: "none",
  providers: [
    Storage,
    HttpService,
    AuthService,
    ProductRepository,
    CategoryRepository,
    StoreRepository,
    ReviewRepository,
    PickupPointRepository,
    CatalogService,
    CategoryService,
    StoreService,
    ReviewService,
    CartService,
    FavoritesService,
    OrderService,
    SellerService,
  ],
  imports: [AppHeader, AppFooter, RouterOutlet],
})
export class AppRoot extends FlintElement {
  render() {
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
