import { Component, FlintElement, html, signal } from '@flint/core';
import { derivedAsync } from '@flint/store';

const FAKE_USERS: Record<string, { name: string; role: string }> = {
  alice:    { name: 'Alice Wong',    role: 'Admin' },
  bob:      { name: 'Bob Schneider', role: 'Editor' },
  carol:    { name: 'Carol Davies',  role: 'Reader' },
};

@Component({ selector: 'demo-derived-async', shadow: 'none' })
export class DemoDerivedAsync extends FlintElement {
  username = signal<keyof typeof FAKE_USERS>('alice');

  user = derivedAsync(async () => {
    const u = this.username.value;
    // Fake network latency
    await new Promise(r => setTimeout(r, 400));
    return FAKE_USERS[u];
  });

  render() {
    return html`
      <div class="space-y-3">
        <div class="flex gap-2">
          ${(['alice', 'bob', 'carol'] as const).map(name => html`
            <button
              class=${() => this.username.value === name
                ? 'px-3 py-1 rounded bg-orange-500 text-white text-sm'
                : 'px-3 py-1 rounded bg-slate-700 text-white text-sm'}
              @click=${() => { this.username.value = name; }}
            >${name}</button>
          `)}
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm ml-auto"
            @click=${() => this.user.refetch()}
          >refetch</button>
        </div>

        <div class="p-3 rounded bg-slate-900 min-h-[3rem]">
          ${() => this.user.loading.value
            ? html`<span class="text-slate-500">Loading…</span>`
            : this.user.value.value
            ? html`
                <div class="text-orange-300 font-medium">${this.user.value.value!.name}</div>
                <div class="text-xs text-slate-400">${this.user.value.value!.role}</div>
              `
            : html`<span class="text-slate-500">No data</span>`}
        </div>
      </div>
    `;
  }
}
