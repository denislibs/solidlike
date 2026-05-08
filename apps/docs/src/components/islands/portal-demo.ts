import { Component, FlintElement, html, signal } from '@flint/core';
import { portal, type PortalHandle } from '@flint/portal';
import { FlintTransition } from '@flint/animations';
import type { OnMount, OnUnmount } from '@flint/core';

// Side-effect: ensure <flint-transition> is registered when this island loads.
void FlintTransition;

@Component({ selector: 'demo-portal', shadow: 'none' })
export class DemoPortal extends FlintElement implements OnMount, OnUnmount {
  open = signal(false);
  message = signal('Hello from a portal!');
  #handle: PortalHandle | null = null;
  #onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.open.value) this.open.value = false;
  };

  onMount(): void {
    // Mount the portal ONCE — let <flint-transition> handle show/hide via animation.
    // Disposing on close would tear down the DOM before the leave animation could play.
    this.#handle = portal(this.#renderModal());
    window.addEventListener('keydown', this.#onKeydown);
  }

  onUnmount(): void {
    window.removeEventListener('keydown', this.#onKeydown);
    this.#handle?.dispose();
    this.#handle = null;
  }

  #close = () => { this.open.value = false; };

  #renderModal() {
    return html`
      <flint-transition
        .show=${this.open}
        .enter=${{ opacity: [0, 1] }}
        .leave=${{ opacity: [1, 0] }}
        .duration=${220}
        style="
          position: fixed; inset: 0; z-index: 9999;
          display: flex; align-items: center; justify-content: center;
          padding: 1.5rem;
          background: rgba(2, 6, 23, 0.65);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
        "
      >
        <div
          @click=${this.#close}
          style="position: absolute; inset: 0;"
        ></div>

        <flint-transition
          .show=${this.open}
          .enter=${{
            opacity: [0, 1],
            transform: ['translateY(12px) scale(0.96)', 'translateY(0) scale(1)'],
          }}
          .leave=${{
            opacity: [1, 0],
            transform: ['translateY(0) scale(1)', 'translateY(8px) scale(0.96)'],
          }}
          .duration=${220}
          .easing=${'cubic-bezier(.2,.8,.2,1)'}
          @click=${(e: Event) => e.stopPropagation()}
          style="
            position: relative;
            width: 100%; max-width: 24rem;
            background: linear-gradient(180deg, #1e293b 0%, #1a2332 100%);
            color: #e2e8f0;
            border: 1px solid rgba(148, 163, 184, 0.2);
            border-radius: 1rem;
            box-shadow:
              0 25px 50px -12px rgba(0, 0, 0, 0.6),
              0 0 0 1px rgba(255, 122, 69, 0.15);
            overflow: hidden;
          "
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-portal-title"
        >
          <!-- Accent bar -->
          <div style="
            height: 4px;
            background: linear-gradient(90deg, #ff7a45 0%, #d65a1f 100%);
          "></div>

          <!-- Header -->
          <div style="display: flex; align-items: flex-start; gap: 0.75rem; padding: 1.25rem 1.25rem 0.75rem;">
            <div style="
              flex-shrink: 0;
              width: 2.5rem; height: 2.5rem;
              border-radius: 0.625rem;
              display: flex; align-items: center; justify-content: center;
              background: rgba(255, 122, 69, 0.15);
              color: #ff7a45;
              font-size: 1.25rem;
            ">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M13 2 L4 14 H11 L7 22 L20 10 H13 L17 2 Z" />
              </svg>
            </div>
            <div style="flex: 1; min-width: 0;">
              <h3 id="demo-portal-title" style="
                margin: 0 0 0.125rem;
                font-size: 1rem; font-weight: 600;
                color: #f1f5f9; line-height: 1.4;
              ">Portal demo</h3>
              <p style="
                margin: 0;
                font-size: 0.75rem; color: #94a3b8;
              ">Rendered at the top of <code style="font-size: inherit; padding: 0 0.25rem; background: rgba(148,163,184,0.15); border-radius: 0.25rem;">document.body</code></p>
            </div>
            <button
              @click=${this.#close}
              aria-label="Close"
              style="
                flex-shrink: 0;
                width: 1.75rem; height: 1.75rem;
                display: flex; align-items: center; justify-content: center;
                background: transparent; border: 0;
                color: #94a3b8;
                border-radius: 0.375rem;
                cursor: pointer;
                transition: background 120ms, color 120ms;
              "
              onmouseover="this.style.background='rgba(148,163,184,0.15)';this.style.color='#f1f5f9'"
              onmouseout="this.style.background='transparent';this.style.color='#94a3b8'"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                <path d="M18 6 6 18 M6 6 18 18" />
              </svg>
            </button>
          </div>

          <!-- Body -->
          <div style="padding: 0 1.25rem 1rem;">
            <div style="
              padding: 0.875rem 1rem;
              background: rgba(15, 23, 42, 0.6);
              border: 1px solid rgba(148, 163, 184, 0.12);
              border-radius: 0.625rem;
              font-size: 0.875rem; color: #cbd5e1;
              line-height: 1.5;
            ">${this.message}</div>

            <div style="
              margin-top: 0.75rem;
              font-size: 0.75rem; color: #94a3b8;
              line-height: 1.6;
            ">
              The dashed-bordered container has <code style="padding: 0 0.25rem; background: rgba(148,163,184,0.15); border-radius: 0.25rem;">overflow:hidden</code>
              and <code style="padding: 0 0.25rem; background: rgba(148,163,184,0.15); border-radius: 0.25rem;">transform:translateZ(0)</code>.
              A normal child would be clipped and stacked below — this modal escapes both.
            </div>
          </div>

          <!-- Footer -->
          <div style="
            display: flex; gap: 0.5rem; justify-content: flex-end;
            padding: 0.875rem 1.25rem;
            border-top: 1px solid rgba(148, 163, 184, 0.1);
            background: rgba(2, 6, 23, 0.4);
          ">
            <button
              @click=${this.#close}
              style="
                padding: 0.4375rem 0.875rem;
                background: transparent;
                color: #cbd5e1;
                border: 1px solid rgba(148, 163, 184, 0.25);
                border-radius: 0.5rem;
                font-size: 0.8125rem; font-weight: 500;
                cursor: pointer;
                transition: background 120ms, border-color 120ms;
              "
              onmouseover="this.style.background='rgba(148,163,184,0.1)';this.style.borderColor='rgba(148,163,184,0.4)'"
              onmouseout="this.style.background='transparent';this.style.borderColor='rgba(148,163,184,0.25)'"
            >Cancel</button>
            <button
              @click=${this.#close}
              style="
                padding: 0.4375rem 0.875rem;
                background: linear-gradient(180deg, #ff7a45 0%, #ea6730 100%);
                color: white;
                border: 0;
                border-radius: 0.5rem;
                font-size: 0.8125rem; font-weight: 600;
                cursor: pointer;
                box-shadow: 0 1px 0 rgba(255,255,255,0.2) inset, 0 4px 12px rgba(255, 122, 69, 0.3);
                transition: filter 120ms, transform 80ms;
              "
              onmouseover="this.style.filter='brightness(1.08)'"
              onmouseout="this.style.filter='brightness(1)'"
              onmousedown="this.style.transform='translateY(1px)'"
              onmouseup="this.style.transform='translateY(0)'"
            >Got it</button>
          </div>
        </flint-transition>
      </flint-transition>
    `;
  }

  render() {
    return html`
      <div
        style="
          position: relative;
          padding: 1.5rem;
          border: 2px dashed #475569;
          border-radius: 0.5rem;
          overflow: hidden;
          transform: translateZ(0);
        "
      >
        <div class="text-xs text-slate-500 mb-3">
          ↓ This dashed box has <code>overflow:hidden</code> and a stacking context.
          A normal modal child would be clipped — but a portal escapes.
        </div>

        <input
          class="block w-full mb-3 px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
          .value=${this.message}
          @input=${(e: Event) => { this.message.value = (e.target as HTMLInputElement).value; }}
          placeholder="Modal message"
        />

        <div class="flex items-center gap-3">
          <button
            class="px-3 py-1 rounded bg-orange-500 text-white text-sm"
            @click=${() => { this.open.value = true; }}
          >Open modal</button>
          <span class="text-xs text-slate-500">Press <kbd style="padding: 0.0625rem 0.375rem; border: 1px solid #475569; border-radius: 0.25rem; background: #1e293b; font-size: 0.6875rem;">Esc</kbd> to close</span>
        </div>
      </div>
    `;
  }
}
