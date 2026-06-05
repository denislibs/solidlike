import { mount } from 'svelte';
// @ts-expect-error — svelte plugin resolves the .svelte file at build time.
import App from './krausest-svelte-app.svelte';

mount(App, { target: document.getElementById('host')! });
