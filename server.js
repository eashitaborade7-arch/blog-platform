const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const db = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------
const wrap = (fn) => (req, res, next) => {
  try { fn(req, res, next); } catch (e) { next(e); }
};

const isStr = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

const signToken = (u) =>
  jwt.sign({ id: u.id, username: u.username }, JWT_SECRET, { expiresIn: '7d' });

// ---------- auth ----------
app.post('/api/auth/register', wrap((req, res) => {
  const { username, email, password } = req.body || {};
  if (!isStr(username, 3, 30)) return res.status(400).json({ error: 'Username must be 3-30 characters' });
  if (!isStr(email, 5, 100) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return res.status(400).json({ error: 'A valid email is required' });
  if (typeof password !== 'string' || password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const exists = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?')
    .get(username.trim(), email.trim().toLowerCase());
  if (exists) return res.status(409).json({ error: 'Username or email already in use' });

  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)')
    .run(username.trim(), email.trim().toLowerCase(), hash);
  const user = { id: info.lastInsertRowid, username: username.trim() };
  res.status(201).json({ token: signToken(user), user });
}));

app.post('/api/auth/login', wrap((req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
  if (!row || !bcrypt.compareSync(String(password), row.password_hash))
    return res.status(401).json({ error: 'Invalid email or password' });
  const user = { id: row.id, username: row.username };
  res.json({ token: signToken(user), user });
}));

app.get('/api/auth/me', auth, wrap((req, res) => {
  const row = db.prepare('SELECT id, username, email, created_at FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'User not found' });
  res.json(row);
}));

// ---------- posts ----------
const POST_SELECT = `
  SELECT p.id, p.title, p.content, p.created_at, p.updated_at,
         p.user_id, u.username AS author,
         (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
  FROM posts p JOIN users u ON u.id = p.user_id`;

app.get('/api/posts', wrap((req, res) => {
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);
  const total = db.prepare('SELECT COUNT(*) AS n FROM posts').get().n;
  const posts = db.prepare(`${POST_SELECT} ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`)
    .all(limit, (page - 1) * limit);
  res.json({ posts, page, limit, total, pages: Math.ceil(total / limit) });
}));

app.get('/api/posts/:id', wrap((req, res) => {
  const post = db.prepare(`${POST_SELECT} WHERE p.id = ?`).get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  res.json(post);
}));

app.post('/api/posts', auth, wrap((req, res) => {
  const { title, content } = req.body || {};
  if (!isStr(title, 1, 200)) return res.status(400).json({ error: 'Title is required (max 200 chars)' });
  if (!isStr(content, 1, 20000)) return res.status(400).json({ error: 'Content is required (max 20000 chars)' });
  const info = db.prepare('INSERT INTO posts (user_id, title, content) VALUES (?, ?, ?)')
    .run(req.user.id, title.trim(), content.trim());
  res.status(201).json(db.prepare(`${POST_SELECT} WHERE p.id = ?`).get(info.lastInsertRowid));
}));

app.put('/api/posts/:id', auth, wrap((req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'You can only edit your own posts' });
  const { title, content } = req.body || {};
  if (!isStr(title, 1, 200)) return res.status(400).json({ error: 'Title is required (max 200 chars)' });
  if (!isStr(content, 1, 20000)) return res.status(400).json({ error: 'Content is required (max 20000 chars)' });
  db.prepare('UPDATE posts SET title = ?, content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(title.trim(), content.trim(), post.id);
  res.json(db.prepare(`${POST_SELECT} WHERE p.id = ?`).get(post.id));
}));

app.delete('/api/posts/:id', auth, wrap((req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own posts' });
  db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
  res.status(204).end();
}));

// ---------- comments ----------
app.get('/api/posts/:id/comments', wrap((req, res) => {
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const comments = db.prepare(`
    SELECT c.id, c.post_id, c.content, c.created_at, c.user_id, u.username AS author
    FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ? ORDER BY c.created_at ASC, c.id ASC`).all(post.id);
  res.json(comments);
}));

app.post('/api/posts/:id/comments', auth, wrap((req, res) => {
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const { content } = req.body || {};
  if (!isStr(content, 1, 2000)) return res.status(400).json({ error: 'Comment is required (max 2000 chars)' });
  const info = db.prepare('INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)')
    .run(post.id, req.user.id, content.trim());
  res.status(201).json(db.prepare(`
    SELECT c.id, c.post_id, c.content, c.created_at, c.user_id, u.username AS author
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(info.lastInsertRowid));
}));

app.delete('/api/comments/:id', auth, wrap((req, res) => {
  const c = db.prepare(`
    SELECT c.*, p.user_id AS post_owner FROM comments c
    JOIN posts p ON p.id = c.post_id WHERE c.id = ?`).get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Comment not found' });
  if (c.user_id !== req.user.id && c.post_owner !== req.user.id)
    return res.status(403).json({ error: 'Not allowed to delete this comment' });
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  res.status(204).end();
}));

// ---------- fallbacks ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Blog platform running at http://localhost:${PORT}`));
}

module.exports = app;
