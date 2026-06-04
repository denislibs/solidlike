import { html } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { onlineStatus } from "@flint/utils";
import { INFRASTRUCTURE } from "./infrastructure/providers.js";
import { APPLICATION_SERVICES } from "./application/providers.js";
import { AppHeader } from "./ui/layout/header.js";
import { AppFooter } from "./ui/layout/footer.js";
import { RouterOutlet } from "@flint/router";

@Component({
  selector: "app-root",
  shadow: "none",
  providers: [
    ...INFRASTRUCTURE,
    ...APPLICATION_SERVICES,
  ],
  imports: [AppHeader, AppFooter, RouterOutlet],
})
export class AppRoot extends FlintElement {
  #online = onlineStatus();

  render() {
    return html`
      <div class="flex flex-col min-h-screen">
        ${() =>
          this.#online.value
            ? null
            : html`
                <div
                  class="bg-amber-50 border-b border-amber-200 text-amber-900 text-sm px-4 py-2 text-center"
                  role="status"
                >
                  📡 Нет соединения — изменения сохранятся локально и
                  синхронизируются, когда сеть вернётся.
                </div>
              `}
        <app-header></app-header>
        <main class="flex-1">
          <router-outlet></router-outlet>
        </main>
        <app-footer></app-footer>
      </div>
    `;
  }
}
