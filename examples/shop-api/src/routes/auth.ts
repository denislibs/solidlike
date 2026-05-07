import { Router } from 'express';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { db } from '../db.js';
import type { UserPublic } from '../types.js';

export const authRouter = Router();

interface UserRow { id: string; email: string; name: string; password_hash: string; role: string }

const findByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
const findById = db.prepare('SELECT id, email, name, role FROM users WHERE id = ?');
const insertUser = db.prepare(`
  INSERT INTO users (id, email, name, password_hash, role)
  VALUES (?, ?, ?, ?, ?)
`);
const updateRole = db.prepare('UPDATE users SET role = ? WHERE id = ?');

function toPublic(row: { id: string; email: string; name: string; role: string }): UserPublic {
  return { id: row.id, email: row.email, name: row.name, role: row.role as UserPublic['role'] };
}

authRouter.post('/register', async (req, res) => {
  const { email, password, name, role } = req.body ?? {};
  if (typeof email !== 'string' || !email.includes('@')) {
    res.status(400).json({ error: 'Invalid email' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Name is required' });
    return;
  }
  const userRole = role === 'seller' ? 'seller' : 'buyer';
  if (findByEmail.get(email.toLowerCase().trim()) as UserRow | undefined) {
    res.status(409).json({ error: 'Email already registered' });
    return;
  }
  const id = `u-${randomUUID().slice(0, 8)}`;
  const hash = await bcrypt.hash(password, 10);
  insertUser.run(id, email.toLowerCase().trim(), name.trim(), hash, userRole);
  req.session.userId = id;
  req.session.role = userRole;
  res.status(201).json({ user: toPublic({ id, email: email.toLowerCase().trim(), name: name.trim(), role: userRole }) });
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Missing credentials' });
    return;
  }
  const row = findByEmail.get(email.toLowerCase().trim()) as UserRow | undefined;
  if (!row) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }
  const ok = await bcrypt.compare(password, row.password_hash);
  if (!ok) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }
  req.session.userId = row.id;
  req.session.role = row.role;
  res.json({ user: toPublic(row) });
});

authRouter.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('shop.sid');
    res.clearCookie('shop.csrf');
    res.json({ ok: true });
  });
});

authRouter.get('/me', (req, res) => {
  if (!req.session.userId) {
    res.json({ user: null });
    return;
  }
  const row = findById.get(req.session.userId) as { id: string; email: string; name: string; role: string } | undefined;
  if (!row) {
    res.json({ user: null });
    return;
  }
  res.json({ user: toPublic(row) });
});

authRouter.post('/become-seller', (req, res) => {
  if (!req.session.userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const row = findById.get(req.session.userId) as { id: string; role: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const newRole = row.role === 'buyer' ? 'both' : row.role;
  updateRole.run(newRole, row.id);
  req.session.role = newRole;
  const updated = findById.get(req.session.userId) as { id: string; email: string; name: string; role: string };
  res.json({ user: toPublic(updated) });
});
