// Demo islands — explicit registration. Each island is a Flint @Component
// class; we import it and call ensureRegistered() to anchor it in the
// custom-elements registry. Astro bundles the imports into the page.
import { ensureRegistered } from '@flint/core';

// core demos
import { DemoCounter } from './counter.js';
import { DemoSignalPlayground } from './signal-playground.js';
import { DemoTodo } from './todo.js';
// forms
import { DemoFormControl } from './form-control.js';
import { DemoFormGroup } from './form-group.js';
import { DemoFormArray } from './form-array.js';
import { DemoFormField } from './form-field.js';
import { FormField } from '@flint/forms';
// store
import { DemoPersisted } from './persisted.js';
import { DemoHistory } from './history.js';
import { DemoDerivedAsync } from './derived-async.js';
// animations
import { DemoFlipList } from './flip-list.js';
import { DemoFlintTransition } from './flint-transition.js';
import { DemoAnimate } from './animate.js';
import { FlintTransition } from '@flint/animations';
// custom signals
import { DemoDebouncedSearch } from './debounced-search.js';
import { DemoOnlineStatus } from './online-status.js';
import { DemoWindowSize } from './window-size.js';
import { DemoCountdown } from './countdown.js';
import { DemoMouseTracker } from './mouse-tracker.js';
import { DemoToggle } from './toggle.js';
// head & portal
import { DemoHead } from './head-demo.js';
import { DemoPortal } from './portal-demo.js';
import { FlintHead } from '@flint/head';
import { FlintPortalHost } from '@flint/portal';

const all = [
  DemoCounter, DemoSignalPlayground, DemoTodo,
  DemoFormControl, DemoFormGroup, DemoFormArray, DemoFormField, FormField,
  DemoPersisted, DemoHistory, DemoDerivedAsync,
  DemoFlipList, DemoFlintTransition, DemoAnimate, FlintTransition,
  DemoDebouncedSearch, DemoOnlineStatus, DemoWindowSize, DemoCountdown,
  DemoMouseTracker, DemoToggle,
  DemoHead, DemoPortal, FlintHead, FlintPortalHost,
] as const;

for (const cls of all) ensureRegistered(cls);
