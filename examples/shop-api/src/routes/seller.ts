import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { db } from '../db.js';
import { requireSeller } from '../middleware/auth.js';
import { storeFromRow, productFromRow } from '../mappers.js';

export const sellerRouter = Router();

sellerRouter.use(requireSeller);

const myStores = db.prepare(`SELECT * FROM stores WHERE owner_id = ? ORDER BY created_at DESC`);
const storeBySlug = db.prepare(`SELECT * FROM stores WHERE slug = ?`);
const storeByIdOwned = db.prepare(`SELECT * FROM stores WHERE id = ? AND owner_id = ?`);
const insertStore = db.prepare(`
  INSERT INTO stores (id, owner_id, slug, name, logo, banner, description, city, year_founded, shipping_min, shipping_max)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const updateStore = db.prepare(`
  UPDATE stores SET name = ?, logo = ?, banner = ?, description = ?, city = ?, shipping_min = ?, shipping_max = ?
  WHERE id = ? AND owner_id = ?
`);
const myProducts = db.prepare(`
  SELECT p.* FROM products p
  JOIN stores s ON s.id = p.store_id
  WHERE s.owner_id = ?
  ORDER BY p.created_at DESC
`);
const insertProduct = db.prepare(`
  INSERT INTO products (id, category_id, store_id, name, brand, sku, short_description, description, price, old_price, images, specs, popularity, rating, review_count, in_stock)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 50, 5.0, 0, ?)
`);
const updateProduct = db.prepare(`
  UPDATE products SET name = ?, brand = ?, sku = ?, short_description = ?, description = ?, price = ?, old_price = ?, images = ?, specs = ?, in_stock = ?, category_id = ?
  WHERE id = ? AND store_id IN (SELECT id FROM stores WHERE owner_id = ?)
`);
const deleteProductSql = db.prepare(`
  DELETE FROM products WHERE id = ? AND store_id IN (SELECT id FROM stores WHERE owner_id = ?)
`);
const productOwned = db.prepare(`
  SELECT p.* FROM products p JOIN stores s ON s.id = p.store_id
  WHERE p.id = ? AND s.owner_id = ?
`);
const categoryExists = db.prepare(`SELECT 1 FROM categories WHERE id = ?`);

function slugify(s: string): string {
  return s.toLowerCase().trim()
    .replace(/[^a-zа-яё0-9\s-]/gi, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 50);
}

sellerRouter.get('/stores', (req, res) => {
  const rows = myStores.all(req.session.userId) as Parameters<typeof storeFromRow>[0][];
  res.json(rows.map(storeFromRow));
});

sellerRouter.post('/stores', (req, res) => {
  const { name, logo, banner, description, city, yearFounded, shippingMin, shippingMax } = req.body ?? {};
  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Name required' });
    return;
  }
  let slug = slugify(name);
  if (!slug) slug = randomUUID().slice(0, 8);
  if (storeBySlug.get(slug)) {
    slug = `${slug}-${randomUUID().slice(0, 4)}`;
  }
  const id = `store-${randomUUID().slice(0, 8)}`;
  insertStore.run(
    id, req.session.userId!, slug, name.trim(),
    typeof logo === 'string' && logo ? logo : `https://picsum.photos/seed/${slug}-logo/200/200`,
    typeof banner === 'string' && banner ? banner : `https://picsum.photos/seed/${slug}-banner/1600/400`,
    typeof description === 'string' ? description : '',
    typeof city === 'string' ? city : 'Москва',
    parseInt(yearFounded, 10) || new Date().getFullYear(),
    parseInt(shippingMin, 10) || 1,
    parseInt(shippingMax, 10) || 7,
  );
  const row = storeByIdOwned.get(id, req.session.userId) as Parameters<typeof storeFromRow>[0];
  res.status(201).json(storeFromRow(row));
});

sellerRouter.patch('/stores/:id', (req, res) => {
  const row = storeByIdOwned.get(req.params.id, req.session.userId) as { id: string; name: string; logo: string; banner: string; description: string; city: string; shipping_min: number; shipping_max: number } | undefined;
  if (!row) { res.status(404).json({ error: 'Store not found' }); return; }
  const { name, logo, banner, description, city, shippingMin, shippingMax } = req.body ?? {};
  updateStore.run(
    typeof name === 'string' ? name : row.name,
    typeof logo === 'string' ? logo : row.logo,
    typeof banner === 'string' ? banner : row.banner,
    typeof description === 'string' ? description : row.description,
    typeof city === 'string' ? city : row.city,
    parseInt(shippingMin, 10) || row.shipping_min,
    parseInt(shippingMax, 10) || row.shipping_max,
    req.params.id, req.session.userId,
  );
  const updated = storeByIdOwned.get(req.params.id, req.session.userId) as Parameters<typeof storeFromRow>[0];
  res.json(storeFromRow(updated));
});

sellerRouter.get('/products', (req, res) => {
  const rows = myProducts.all(req.session.userId) as Parameters<typeof productFromRow>[0][];
  res.json(rows.map(productFromRow));
});

sellerRouter.post('/products', (req, res) => {
  const { storeId, categoryId, name, brand, sku, shortDescription, description, price, oldPrice, images, specs, inStock } = req.body ?? {};
  if (typeof storeId !== 'string' || !storeByIdOwned.get(storeId, req.session.userId)) {
    res.status(400).json({ error: 'Invalid store' });
    return;
  }
  if (typeof categoryId !== 'string' || !categoryExists.get(categoryId)) {
    res.status(400).json({ error: 'Invalid category' });
    return;
  }
  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Name required' });
    return;
  }
  const priceNum = parseInt(price, 10);
  if (!Number.isFinite(priceNum) || priceNum <= 0) {
    res.status(400).json({ error: 'Valid price required' });
    return;
  }
  const id = `p-${randomUUID().slice(0, 10)}`;
  const imgs = Array.isArray(images) && images.length ? images : [`https://picsum.photos/seed/${id}/800/800`];
  insertProduct.run(
    id, categoryId, storeId, name.trim(),
    typeof brand === 'string' ? brand : 'Generic',
    typeof sku === 'string' && sku ? sku : `SKU-${id.toUpperCase()}`,
    typeof shortDescription === 'string' ? shortDescription : name.trim(),
    typeof description === 'string' ? description : name.trim(),
    priceNum,
    parseInt(oldPrice, 10) || null,
    JSON.stringify(imgs),
    JSON.stringify(typeof specs === 'object' && specs ? specs : {}),
    inStock === false ? 0 : 1,
  );
  const row = productOwned.get(id, req.session.userId) as Parameters<typeof productFromRow>[0];
  res.status(201).json(productFromRow(row));
});

sellerRouter.patch('/products/:id', (req, res) => {
  const row = productOwned.get(req.params.id, req.session.userId) as Parameters<typeof productFromRow>[0] & { in_stock: number; category_id: string } | undefined;
  if (!row) { res.status(404).json({ error: 'Product not found' }); return; }
  const { name, brand, sku, shortDescription, description, price, oldPrice, images, specs, inStock, categoryId } = req.body ?? {};
  if (categoryId && !categoryExists.get(categoryId)) {
    res.status(400).json({ error: 'Invalid category' });
    return;
  }
  updateProduct.run(
    typeof name === 'string' ? name : row.name,
    typeof brand === 'string' ? brand : row.brand,
    typeof sku === 'string' ? sku : row.sku,
    typeof shortDescription === 'string' ? shortDescription : row.shortDescription,
    typeof description === 'string' ? description : row.description,
    parseInt(price, 10) || row.price,
    oldPrice === null ? null : (parseInt(oldPrice, 10) || row.oldPrice),
    JSON.stringify(Array.isArray(images) ? images : row.images),
    JSON.stringify(typeof specs === 'object' && specs ? specs : row.specs),
    inStock === false ? 0 : (inStock === true ? 1 : row.in_stock),
    typeof categoryId === 'string' ? categoryId : row.category_id,
    req.params.id, req.session.userId,
  );
  const updated = productOwned.get(req.params.id, req.session.userId) as Parameters<typeof productFromRow>[0];
  res.json(productFromRow(updated));
});

sellerRouter.delete('/products/:id', (req, res) => {
  deleteProductSql.run(req.params.id, req.session.userId);
  res.json({ ok: true });
});
