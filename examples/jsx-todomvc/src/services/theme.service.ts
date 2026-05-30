import { signal, effect } from '@flint/core';
import { lsSignal } from '@flint/utils';

export class ThemeService {
  theme = lsSignal<'light' | 'dark'>('flint-jsx-todomvc:theme', 'light');

  constructor() {
    // Sync theme to <body data-theme="..."> so the page background follows.
    effect(() => {
      document.body.dataset.theme = this.theme.value;
    });
  }

  toggle(): void {
    this.theme.value = this.theme.value === 'light' ? 'dark' : 'light';
  }
}
