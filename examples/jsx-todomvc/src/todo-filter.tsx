import { Component, FlintElement, derived, input, output } from '@flint/core';
import { cn } from '@flint/utils';
import type { Filter } from './types.js';
import classes from './todo-filter.module.css';

const OPTIONS: { value: Filter; label: string }[] = [
  { value: 'all',       label: 'All' },
  { value: 'active',    label: 'Active' },
  { value: 'completed', label: 'Completed' },
];

@Component({ selector: 'todo-filter', shadow: 'none' })
export class TodoFilter extends FlintElement {
  current = input<Filter>('all');
  filterChanged = output<Filter>();

  render() {
    return (
      <div class={classes.filter!}>
        {OPTIONS.map(opt => {
          const isActive = derived(() => this.current.value === opt.value);
          return (
            <button
              type="button"
              key={opt.value}
              class={derived(() => cn(classes.btn, isActive.value && classes.active))}
              aria-pressed={isActive}
              onClick={() => this.filterChanged.emit(opt.value)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }
}
