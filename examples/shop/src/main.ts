import { bootstrap } from '@flint/element';
import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import { AppRoot } from './app.js';

createRouter(routes);
bootstrap(AppRoot);
