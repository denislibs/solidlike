import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { productFromRow, storeFromRow } from '../mappers.js';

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

const listStoreFavIds = db.prepare(`SELECT store_id as storeId FROM store_favorites WHERE user_id = ? ORDER BY added_at DESC`);
const listFavStores = db.prepare(`
  SELECT s.* FROM store_favorites f
  JOIN stores s ON s.id = f.store_id
  WHERE f.user_id = ?
  ORDER BY f.added_at DESC
`);
const insertStoreFav = db.prepare(`INSERT OR IGNORE INTO store_favorites (user_id, store_id) VALUES (?, ?)`);
const removeStoreFav = db.prepare(`DELETE FROM store_favorites WHERE user_id = ? AND store_id = ?`);
const incFavCount = db.prepare(`UPDATE stores SET favorite_count = favorite_count + 1 WHERE id = ?`);
const decFavCount = db.prepare(`UPDATE stores SET favorite_count = MAX(favorite_count - 1, 0) WHERE id = ?`);
const storeExists = db.prepare(`SELECT 1 FROM stores WHERE id = ?`);
const isStoreFavd = db.prepare(`SELECT 1 FROM store_favorites WHERE user_id = ? AND store_id = ?`);

favoritesRouter.get('/store-ids', (req, res) => {
  const rows = listStoreFavIds.all(req.session.userId) as Array<{ storeId: string }>;
  res.json({ ids: rows.map(r => r.storeId) });
});

favoritesRouter.get('/stores', (req, res) => {
  const rows = listFavStores.all(req.session.userId) as Parameters<typeof storeFromRow>[0][];
  res.json(rows.map(storeFromRow));
});

favoritesRouter.post('/stores/:storeId/toggle', (req, res) => {
  const storeId = req.params.storeId;
  if (!storeExists.get(storeId)) { res.status(404).json({ error: 'Store not found' }); return; }
  const isFav = isStoreFavd.get(req.session.userId, storeId);
  const txn = db.transaction(() => {
    if (isFav) {
      removeStoreFav.run(req.session.userId, storeId);
      decFavCount.run(storeId);
    } else {
      insertStoreFav.run(req.session.userId, storeId);
      incFavCount.run(storeId);
    }
  });
  txn();
  const result = db.prepare(`SELECT favorite_count FROM stores WHERE id = ?`).get(storeId) as { favorite_count: number };
  res.json({ isFavorited: !isFav, favoriteCount: result.favorite_count });
});
