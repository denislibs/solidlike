import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { productFromRow } from '../mappers.js';

export const favoritesRouter = Router();

favoritesRouter.use(requireAuth);

const listIds = db.prepare(`
  SELECT product_id as productId FROM favorites WHERE user_id = ? ORDER BY added_at DESC
`);
const listProducts = db.prepare(`
  SELECT p.* FROM favorites f
  JOIN products p ON p.id = f.product_id
  WHERE f.user_id = ?
  ORDER BY f.added_at DESC
`);
const addFav = db.prepare(`
  INSERT OR IGNORE INTO favorites (user_id, product_id) VALUES (?, ?)
`);
const removeFav = db.prepare(`DELETE FROM favorites WHERE user_id = ? AND product_id = ?`);
const productExists = db.prepare(`SELECT 1 FROM products WHERE id = ?`);

favoritesRouter.get('/', (req, res) => {
  const rows = listIds.all(req.session.userId) as Array<{ productId: string }>;
  res.json({ ids: rows.map(r => r.productId) });
});

favoritesRouter.get('/products', (req, res) => {
  const rows = listProducts.all(req.session.userId) as Parameters<typeof productFromRow>[0][];
  res.json(rows.map(productFromRow));
});

favoritesRouter.post('/', (req, res) => {
  const { productId } = req.body ?? {};
  if (typeof productId !== 'string' || !productExists.get(productId)) {
    res.status(400).json({ error: 'Invalid product' });
    return;
  }
  addFav.run(req.session.userId, productId);
  res.json({ ok: true });
});

favoritesRouter.delete('/:productId', (req, res) => {
  removeFav.run(req.session.userId, req.params.productId);
  res.json({ ok: true });
});
