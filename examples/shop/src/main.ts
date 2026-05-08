import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import { AppRoot } from './app.js';
createRouter(routes);
document.body.append(document.createElement('app-root'));
