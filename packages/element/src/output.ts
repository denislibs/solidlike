import { OUTPUT, type OutputEmitter } from '@flint/core';
export type { OutputEmitter } from '@flint/core';

export class OutputEmitterImpl<T> implements OutputEmitter<T> {
  readonly [OUTPUT] = true as const;
  private host: HTMLElement | null = null;
  private eventName = '';

  __bind(host: HTMLElement, eventName: string): void {
    this.host = host;
    this.eventName = eventName;
  }

  emit(detail?: T): void {
    if (!this.host) {
      throw new Error('Flint: output().emit() called before connectedCallback');
    }
    this.host.dispatchEvent(new CustomEvent(this.eventName, {
      detail: detail as T,
      bubbles: true,
      composed: true,
    }));
  }
}

export function output<T = void>(): OutputEmitter<T> {
  return new OutputEmitterImpl<T>();
}
