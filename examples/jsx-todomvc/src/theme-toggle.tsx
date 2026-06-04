import { inject } from '@flint/core';
import { ThemeService } from './services/theme.service.js';
import classes from './theme-toggle.module.css';

/**
 * Function component (no @Component, no CE). DI still works — `inject()`
 * resolves through the surrounding scope's injector chain set up by
 * `render(..., { providers })`.
 */
export const ThemeToggle = () => {
  const theme = inject(ThemeService);
  return (
    <button
      type="button"
      class={classes.btn!}
      aria-label="Toggle theme"
      onClick={() => theme.toggle()}
    >
      {() => `${theme.theme.value === 'light' ? '☀' : '☾'} ${theme.theme.value}`}
    </button>
  );
};
