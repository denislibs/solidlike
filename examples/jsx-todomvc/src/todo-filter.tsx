import { derived } from '@flint/core';
import { cn } from '@flint/utils';
import type { Filter } from './types.js';
import classes from './todo-filter.module.css';

const OPTIONS: { value: Filter; label: string }[] = [
  { value: 'all',       label: 'All' },
  { value: 'active',    label: 'Active' },
  { value: 'completed', label: 'Completed' },
];

export interface TodoFilterProps {
  /** Current filter. Pass a getter or read-via-derived for reactivity. */
  current: Filter;
  onFilterChanged: (f: Filter) => void;
}

export const TodoFilter = (props: TodoFilterProps) => {
  return (
    <div class={classes.filter!}>
      {OPTIONS.map(opt => {
        // props.current is a getter — reading inside derived() subscribes the
        // memo to whatever signal the parent's getter touched.
        const isActive = derived(() => props.current === opt.value);
        return (
          <button
            type="button"
            key={opt.value}
            class={derived(() => cn(classes.btn, isActive.value && classes.active))}
            aria-pressed={isActive}
            onClick={() => props.onFilterChanged(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
};
