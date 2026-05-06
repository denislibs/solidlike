import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import './app.js';
import './layout.js';
import './home.js';
import './post.js';
import './about.js';
import './not-found.js';

createRouter(routes);
