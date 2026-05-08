import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

interface ProductRow { id: string; name: string; price: number; images: string }

const productById = db.prepare<[string], ProductRow>(`SELECT id, name, price, images FROM products WHERE id = ?`);
const insertOrder = db.prepare(`
  INSERT INTO orders (id, user_id, status, delivery_method, delivery_address, pickup_point_id,
    contact_name, contact_phone, contact_email, payment_method, subtotal, shipping, total)
  VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertOrderItem = db.prepare(`
  INSERT INTO order_items (order_id, product_id, quantity, price, product_name, product_image)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const clearCart = db.prepare(`DELETE FROM cart_items WHERE user_id = ?`);
const getCart = db.prepare(`SELECT product_id, quantity FROM cart_items WHERE user_id = ?`);

const listOrders = db.prepare(`
  SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC
`);
const getOrderById = db.prepare(`SELECT * FROM orders WHERE id = ? AND user_id = ?`);
const getOrderItems = db.prepare(`SELECT * FROM order_items WHERE order_id = ?`);
const updateStatus = db.prepare(`
  UPDATE orders SET status = ?,
    paid_at = ?, assembled_at = ?, packed_at = ?,
    shipped_at = ?, delivered_at = ?, cancelled_at = ?
  WHERE id = ? AND user_id = ?
`);

interface OrderRow {
  id: string; user_id: string; status: string;
  delivery_method: string; delivery_address: string | null; pickup_point_id: string | null;
  contact_name: string; contact_phone: string; contact_email: string;
  payment_method: string;
  subtotal: number; shipping: number; total: number;
  created_at: string;
  paid_at: string | null; assembled_at: string | null; packed_at: string | null;
  shipped_at: string | null; delivered_at: string | null; cancelled_at: string | null;
}

interface OrderItemRow { order_id: string; product_id: string; quantity: number; price: number; product_name: string; product_image: string }

function shapeOrder(row: OrderRow, items: OrderItemRow[]) {
  return {
    id: row.id, status: row.status,
    deliveryMethod: row.delivery_method,
    deliveryAddress: row.delivery_address,
    pickupPointId: row.pickup_point_id,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    paymentMethod: row.payment_method,
    subtotal: row.subtotal, shipping: row.shipping, total: row.total,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    assembledAt: row.assembled_at,
    packedAt: row.packed_at,
    shippedAt: row.shipped_at,
    deliveredAt: row.delivered_at,
    cancelledAt: row.cancelled_at,
    items: items.map(i => ({ productId: i.product_id, quantity: i.quantity, price: i.price, name: i.product_name, image: i.product_image })),
  };
}

ordersRouter.get('/', (req, res) => {
  const rows = listOrders.all(req.session.userId) as OrderRow[];
  const out = rows.map(r => {
    const items = getOrderItems.all(r.id) as OrderItemRow[];
    return shapeOrder(r, items);
  });
  res.json(out);
});

ordersRouter.get('/:id', (req, res) => {
  const row = getOrderById.get(req.params.id, req.session.userId) as OrderRow | undefined;
  if (!row) { res.status(404).json({ error: 'Order not found' }); return; }
  const items = getOrderItems.all(row.id) as OrderItemRow[];
  res.json(shapeOrder(row, items));
});

ordersRouter.post('/', (req, res) => {
  const { deliveryMethod, deliveryAddress, pickupPointId, contactName, contactPhone, contactEmail, paymentMethod } = req.body ?? {};
  if (deliveryMethod !== 'courier' && deliveryMethod !== 'pickup') {
    res.status(400).json({ error: 'Invalid delivery method' });
    return;
  }
  if (deliveryMethod === 'courier' && (typeof deliveryAddress !== 'string' || !deliveryAddress.trim())) {
    res.status(400).json({ error: 'Delivery address required for courier' });
    return;
  }
  if (deliveryMethod === 'pickup' && (typeof pickupPointId !== 'string' || !pickupPointId.trim())) {
    res.status(400).json({ error: 'Pickup point required' });
    return;
  }
  if (typeof contactName !== 'string' || typeof contactPhone !== 'string' || typeof contactEmail !== 'string') {
    res.status(400).json({ error: 'Contact info required' });
    return;
  }
  const cartItems = getCart.all(req.session.userId) as Array<{ product_id: string; quantity: number }>;
  if (cartItems.length === 0) {
    res.status(400).json({ error: 'Cart is empty' });
    return;
  }

  let subtotal = 0;
  const expanded = cartItems.map(it => {
    const p = productById.get(it.product_id);
    if (!p) throw new Error(`Product not found: ${it.product_id}`);
    const lineTotal = p.price * it.quantity;
    subtotal += lineTotal;
    const imgs = JSON.parse(p.images) as string[];
    return { productId: p.id, quantity: it.quantity, price: p.price, name: p.name, image: imgs[0] ?? '' };
  });
  const shipping = subtotal >= 5_000_000 ? 0 : 50_000;
  const total = subtotal + shipping;
  const orderId = `ORD-${new Date().getFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;

  const txn = db.transaction(() => {
    insertOrder.run(
      orderId, req.session.userId!,
      deliveryMethod,
      deliveryMethod === 'courier' ? deliveryAddress : null,
      deliveryMethod === 'pickup' ? pickupPointId : null,
      contactName, contactPhone, contactEmail,
      paymentMethod ?? 'card',
      subtotal, shipping, total,
    );
    for (const it of expanded) {
      insertOrderItem.run(orderId, it.productId, it.quantity, it.price, it.name, it.image);
    }
    clearCart.run(req.session.userId);
  });
  txn();

  const row = getOrderById.get(orderId, req.session.userId) as OrderRow;
  const items = getOrderItems.all(orderId) as OrderItemRow[];
  res.status(201).json(shapeOrder(row, items));
});

// Buyer-side advance: skips seller-driven stages (assembling, packed) so the demo
// auto-advance flow still moves a fresh order through to delivered.
const BUYER_NEXT_STATUS: Record<string, string> = {
  pending:    'paid',
  paid:       'shipped',
  assembling: 'shipped',
  packed:     'shipped',
  shipped:    'delivered',
};

ordersRouter.post('/:id/advance', (req, res) => {
  const row = getOrderById.get(req.params.id, req.session.userId) as OrderRow | undefined;
  if (!row) { res.status(404).json({ error: 'Order not found' }); return; }
  const nextStatus = BUYER_NEXT_STATUS[row.status];
  if (!nextStatus) { res.status(400).json({ error: 'Cannot advance further' }); return; }
  const now = new Date().toISOString();
  updateStatus.run(
    nextStatus,
    row.paid_at      ?? (nextStatus === 'paid'       ? now : null),
    row.assembled_at,
    row.packed_at,
    row.shipped_at   ?? (nextStatus === 'shipped'    ? now : null),
    row.delivered_at ?? (nextStatus === 'delivered'  ? now : null),
    null,
    row.id, req.session.userId,
  );
  const updated = getOrderById.get(row.id, req.session.userId) as OrderRow;
  const items = getOrderItems.all(row.id) as OrderItemRow[];
  res.json(shapeOrder(updated, items));
});

ordersRouter.post('/:id/cancel', (req, res) => {
  const row = getOrderById.get(req.params.id, req.session.userId) as OrderRow | undefined;
  if (!row) { res.status(404).json({ error: 'Order not found' }); return; }
  if (row.status !== 'pending' && row.status !== 'paid' && row.status !== 'assembling') {
    res.status(400).json({ error: 'Cannot cancel this order' });
    return;
  }
  updateStatus.run(
    'cancelled',
    row.paid_at, row.assembled_at, row.packed_at,
    row.shipped_at, row.delivered_at,
    new Date().toISOString(),
    row.id, req.session.userId,
  );
  const updated = getOrderById.get(row.id, req.session.userId) as OrderRow;
  const items = getOrderItems.all(row.id) as OrderItemRow[];
  res.json(shapeOrder(updated, items));
});
