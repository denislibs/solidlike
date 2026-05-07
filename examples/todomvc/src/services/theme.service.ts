import { signal } from '@flint/core';

export class ThemeService {
  theme = signal<'light' | 'dark'>('light');

  toggle(): void {
    this.theme.value = this.theme.value === 'light' ? 'dark' : 'light';
  }
}
