import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const cartRouter = Router();

cartRouter.use(requireAuth);

const listItems = db.prepare(`
  SELECT
    c.product_id AS productId,
    c.quantity,
    c.added_at AS addedAt,
    p.name,
    p.price,
    p.images,
    p.in_stock AS inStock,
    p.brand
  FROM cart_items c
  JOIN products p ON p.id = c.product_id
  WHERE c.user_id = ?
  ORDER BY c.added_at DESC
`);

interface CartRow { productId: string; quantity: number; addedAt: string; name: string; price: number; images: string; inStock: number; brand: string }
const upsertItem = db.prepare(`
  INSERT INTO cart_items (user_id, product_id, quantity)
  VALUES (?, ?, ?)
  ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = excluded.quantity
`);
const updateQty = db.prepare(`
  UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ?
`);
const removeItem = db.prepare(`DELETE FROM cart_items WHERE user_id = ? AND product_id = ?`);
const clearItems = db.prepare(`DELETE FROM cart_items WHERE user_id = ?`);
const productExists = db.prepare(`SELECT 1 FROM products WHERE id = ?`);

cartRouter.get('/', (req, res) => {
  const rows = listItems.all(req.session.userId) as CartRow[];
  const items = rows.map(r => ({
    productId: r.productId,
    quantity: r.quantity,
    addedAt: r.addedAt,
    name: r.name,
    brand: r.brand,
    price: r.price,
    image: (JSON.parse(r.images) as string[])[0] ?? '',
    inStock: r.inStock === 1,
  }));
  res.json({ items });
});

cartRouter.post('/items', (req, res) => {
  const { productId, quantity } = req.body ?? {};
  if (typeof productId !== 'string' || !productExists.get(productId)) {
    res.status(400).json({ error: 'Invalid product' });
    return;
  }
  const qty = Math.max(1, Math.min(99, parseInt(quantity ?? 1, 10) || 1));
  upsertItem.run(req.session.userId, productId, qty);
  res.json({ ok: true });
});

cartRouter.patch('/items/:productId', (req, res) => {
  const { quantity } = req.body ?? {};
  const qty = Math.max(1, Math.min(99, parseInt(quantity, 10) || 1));
  updateQty.run(qty, req.session.userId, req.params.productId);
  res.json({ ok: true });
});

cartRouter.delete('/items/:productId', (req, res) => {
  removeItem.run(req.session.userId, req.params.productId);
  res.json({ ok: true });
});

cartRouter.delete('/', (req, res) => {
  clearItems.run(req.session.userId);
  res.json({ ok: true });
});
