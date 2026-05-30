import express from 'express';
import session from 'express-session';
import cookieParser from 'cookie-parser';
import { doubleCsrf } from 'csrf-csrf';
import connectSqlite3 from 'connect-sqlite3';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import './db.js';
import { authRouter } from './routes/auth.js';
import { catalogRouter } from './routes/catalog.js';
import { cartRouter } from './routes/cart.js';
import { favoritesRouter } from './routes/favorites.js';
import { ordersRouter } from './routes/orders.js';
import { sellerRouter } from './routes/seller.js';
import { uploadRouter } from './routes/upload.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT ?? '5180', 10);
const SESSION_SECRET = process.env.SESSION_SECRET ?? 'dev-secret-change-in-production-please';
const CSRF_SECRET = process.env.CSRF_SECRET ?? 'csrf-dev-secret-change-in-production';
// Dev: reflect any origin. Credentialed CORS needs an explicit origin (not '*'),
// so we echo back whatever the client sent. For prod, set FRONTEND_ORIGIN to a
// CSV of allowed origins.
const FRONTEND_ORIGINS = process.env.FRONTEND_ORIGIN
  ? process.env.FRONTEND_ORIGIN.split(',').map(s => s.trim())
  : null;

const SQLiteStore = connectSqlite3(session);

const app = express();

app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowed = origin && (FRONTEND_ORIGINS === null || FRONTEND_ORIGINS.includes(origin));
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-csrf-token');
    res.setHeader('Access-Control-Expose-Headers', 'x-csrf-token');
  }
  if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser(SESSION_SECRET));

app.use(session({
  store: new SQLiteStore({ db: 'sessions.db', dir: resolve(__dirname, '../data') }) as session.Store,
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: true,
  name: 'shop.sid',
  cookie: {
    httpOnly: true,
    secure: false,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  },
}));

const { generateToken, doubleCsrfProtection } = doubleCsrf({
  getSecret: () => CSRF_SECRET,
  getSessionIdentifier: (req) => req.session?.id ?? '',
  cookieName: 'shop.csrf',
  cookieOptions: { httpOnly: true, sameSite: 'lax', secure: false },
  size: 32,
  ignoredMethods: ['GET', 'HEAD', 'OPTIONS'],
  getCsrfTokenFromRequest: (req) => req.headers['x-csrf-token'] as string,
});

app.get('/api/csrf-token', (req, res) => {
  // overwrite=true: always issue a fresh token; otherwise a stale cookie
  // from a previous server run / wiped session triggers 403 on reuse.
  const token = generateToken(req, res, true);
  res.json({ token });
});

app.use('/uploads', express.static(resolve(__dirname, '../uploads'), {
  maxAge: '7d',
  setHeaders: (res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  },
}));

app.use('/api', doubleCsrfProtection);

app.use('/api/auth', authRouter);
app.use('/api', catalogRouter);
app.use('/api/cart', cartRouter);
app.use('/api/favorites', favoritesRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/seller', sellerRouter);
app.use('/api/upload', uploadRouter);

app.use((err: Error & { code?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err.code === 'EBADCSRFTOKEN') {
    res.status(403).json({ error: 'Invalid CSRF token' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: err.message ?? 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Shop API listening on http://localhost:${PORT}`);
});
