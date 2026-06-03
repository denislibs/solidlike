import { ensureRegistered } from '@flint/core';
import { bootstrap } from '@flint/element';
import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import { App } from './app.js';
import { BlogLayout } from './layout.js';
import { HomePage } from './home.js';
import { PostPage } from './post.js';
import { AboutPage } from './about.js';
import { NotFoundPage } from './not-found.js';

// Register lazy/route-target components (they're loaded via dynamic import,
// not via parent's `imports`). For app-root we use bootstrap().
ensureRegistered(BlogLayout);
ensureRegistered(HomePage);
ensureRegistered(PostPage);
ensureRegistered(AboutPage);
ensureRegistered(NotFoundPage);

createRouter(routes);
bootstrap(App);
