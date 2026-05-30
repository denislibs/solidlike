import { bootstrap } from '@flint/core';
import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import { AppRoot } from './app.js';

createRouter(routes);
bootstrap(AppRoot);
