import { context } from '@flint/core';

export type Theme = { theme: 'light' | 'dark' };

export const ThemeContext = context<Theme>('theme', { theme: 'light' });
