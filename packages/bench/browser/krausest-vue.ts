import { createApp } from 'vue';
// @ts-expect-error — vite-plugin-vue resolves the .vue file at build time.
import App from './krausest-vue-app.vue';

createApp(App).mount('#host');
