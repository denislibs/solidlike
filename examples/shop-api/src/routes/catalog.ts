import { Router } from 'express';
import { db } from '../db.js';
import { categoryFromRow, storeFromRow, productFromRow, reviewFromRow } from '../mappers.js';

export const catalogRouter = Router();

const allCategories = db.prepare('SELECT * FROM categories ORDER BY name');
const allStores = db.prepare('SELECT * FROM stores ORDER BY name');
const storeBySlug = db.prepare('SELECT * FROM stores WHERE slug = ?');
const storeById = db.prepare('SELECT * FROM stores WHERE id = ?');
const productById = db.prepare('SELECT * FROM products WHERE id = ?');
const reviewsByProduct = db.prepare('SELECT * FROM reviews WHERE product_id = ? ORDER BY created_at DESC');

catalogRouter.get('/categories', (_req, res) => {
  const rows = allCategories.all() as Parameters<typeof categoryFromRow>[0][];
  res.json(rows.map(categoryFromRow));
});

catalogRouter.get('/stores', (_req, res) => {
  const rows = allStores.all() as Parameters<typeof storeFromRow>[0][];
  res.json(rows.map(storeFromRow));
});

catalogRouter.get('/stores/:slug', (req, res) => {
  const row = storeBySlug.get(req.params.slug) as Parameters<typeof storeFromRow>[0] | undefined;
  if (!row) { res.status(404).json({ error: 'Store not found' }); return; }
  res.json(storeFromRow(row));
});

catalogRouter.get('/products', (req, res) => {
  const { categoryId, storeId, q, sort, inStock, limit, offset } = req.query;
  const filters: string[] = [];
  const args: unknown[] = [];

  if (typeof categoryId === 'string') {
    filters.push('category_id = ?');
    args.push(categoryId);
  }
  if (typeof storeId === 'string') {
    filters.push('store_id = ?');
    args.push(storeId);
  }
  if (typeof q === 'string' && q.trim()) {
    filters.push('(LOWER(name) LIKE ? OR LOWER(brand) LIKE ? OR LOWER(short_description) LIKE ?)');
    const like = `%${q.toLowerCase()}%`;
    args.push(like, like, like);
  }
  if (inStock === 'true') {
    filters.push('in_stock = 1');
  }

  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  let orderBy = 'popularity DESC';
  switch (sort) {
    case 'price-asc': orderBy = 'price ASC'; break;
    case 'price-desc': orderBy = 'price DESC'; break;
    case 'name': orderBy = 'name ASC'; break;
    case 'newest': orderBy = 'created_at DESC'; break;
    case 'rating': orderBy = 'rating DESC, review_count DESC'; break;
  }

  const lim = Math.min(parseInt(typeof limit === 'string' ? limit : '60', 10) || 60, 200);
  const off = parseInt(typeof offset === 'string' ? offset : '0', 10) || 0;

  const sql = `SELECT * FROM products ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
  const rows = db.prepare(sql).all(...args, lim, off) as Parameters<typeof productFromRow>[0][];

  const countSql = `SELECT COUNT(*) as c FROM products ${where}`;
  const totalRow = db.prepare(countSql).get(...args) as { c: number };

  res.json({
    items: rows.map(productFromRow),
    total: totalRow.c,
    limit: lim,
    offset: off,
  });
});

catalogRouter.get('/products/:id', (req, res) => {
  const row = productById.get(req.params.id) as Parameters<typeof productFromRow>[0] | undefined;
  if (!row) { res.status(404).json({ error: 'Product not found' }); return; }
  res.json(productFromRow(row));
});

catalogRouter.get('/reviews', (req, res) => {
  const { productId } = req.query;
  if (typeof productId !== 'string') {
    res.status(400).json({ error: 'productId is required' });
    return;
  }
  const rows = reviewsByProduct.all(productId) as Parameters<typeof reviewFromRow>[0][];
  res.json(rows.map(reviewFromRow));
});

catalogRouter.get('/products-by-category-summary', (_req, res) => {
  const sql = `
    SELECT category_id, COUNT(*) as count
    FROM products
    GROUP BY category_id
  `;
  const rows = db.prepare(sql).all() as Array<{ category_id: string; count: number }>;
  res.json(rows.map(r => ({ categoryId: r.category_id, count: r.count })));
});

void storeById;
