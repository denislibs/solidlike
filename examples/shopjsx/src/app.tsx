import { Show, derived } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { onlineStatus } from '@flint/utils';
import { RouterOutlet } from '@flint/router';
import { INFRASTRUCTURE } from '~/shared/infrastructure/providers.js';
import { APPLICATION_SERVICES } from '~/shared/application/providers.js';
import { AppHeader } from '~/shared/layout/header.js';
import { AppFooter } from '~/shared/layout/footer.js';

@Component({
  selector: 'app-root',
  shadow: 'none',
  providers: [...INFRASTRUCTURE, ...APPLICATION_SERVICES],
  imports: [AppHeader, AppFooter, RouterOutlet],
})
export class AppRoot extends FlintElement {
  #online = onlineStatus();
  #offline = derived(() => !this.#online.value);

  render() {
    return (
      <div class="flex flex-col min-h-screen">
        <Show when={this.#offline}>
          <div
            class="bg-amber-50 border-b border-amber-200 text-amber-900 text-sm px-4 py-2 text-center"
            role="status"
          >
            📡 Нет соединения — изменения сохранятся локально и синхронизируются, когда сеть вернётся.
          </div>
        </Show>
        <app-header />
        <main class="flex-1">
          <router-outlet />
        </main>
        <app-footer />
      </div>
    );
  }
}
