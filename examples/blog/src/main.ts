import { createRouter } from '@flint/router';
import { App } from './app.js';
import { routes } from './routes.js';

const router = createRouter(routes);
App.setRouter(router);
