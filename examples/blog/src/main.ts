import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import { App } from './app.js';
import { BlogLayout } from './layout.js';
import { HomePage } from './home.js';
import { PostPage } from './post.js';
import { AboutPage } from './about.js';
import { NotFoundPage } from './not-found.js';
createRouter(routes);
