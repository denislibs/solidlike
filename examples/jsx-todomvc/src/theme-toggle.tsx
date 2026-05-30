import { Component, FlintElement, inject } from '@flint/core';
import { ThemeService } from './services/theme.service.js';
import classes from './theme-toggle.module.css';

@Component({ selector: 'theme-toggle', shadow: 'none' })
export class ThemeToggle extends FlintElement {
  #theme = inject(ThemeService);

  render() {
    return (
      <button
        type="button"
        class={classes.btn!}
        aria-label="Toggle theme"
        onClick={() => this.#theme.toggle()}
      >
        {() => `${this.#theme.theme.value === 'light' ? '☀' : '☾'} ${this.#theme.theme.value}`}
      </button>
    );
  }
}
