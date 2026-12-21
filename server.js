const express = require('express');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const path = require('path');
const Database = require('better-sqlite3');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'gossip-secret-123';

// Initialize Database
const db = new Database('gossip.db');
db.pragma('journal_mode = WAL');

// Create Tables
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE,
    password TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_seen TEXT
  );

  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    content TEXT,
    category TEXT DEFAULT 'all',
    created_at TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS likes (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    post_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, post_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(post_id) REFERENCES posts(id)
  );

  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    post_id TEXT,
    user_id TEXT,
    content TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(post_id) REFERENCES posts(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

app.use(express.json());
app.use(express.static('public'));

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// Auth Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Auth required' });
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid token' });

    // Check if user exists in DB (handling Render free tier ephemeral disk wipes)
    const dbUser = db.prepare('SELECT 1 FROM users WHERE id = ?').get(user.id);
    if (!dbUser) {
      try {
        db.prepare('INSERT OR IGNORE INTO users (id, username, password) VALUES (?, ?, ?)')
          .run(user.id, user.username, 'restored_session');
      } catch (e) {
        console.error('Failed to auto-restore user:', e);
      }
    }
    // Update active status
    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(new Date().toISOString(), user.id);


    req.user = user;
    next();
  });
}

// Routes
app.post('/api/register', (req, res) => {
  const { username, password } = req.body;
  if (!username || username.length < 3 || !password || password.length < 6) {
    return res.status(400).json({ error: 'Invalid username/password' });
  }
  try {
    const userId = uuidv4();
    const hash = bcrypt.hashSync(password, 10);
    db.prepare('INSERT INTO users (id, username, password) VALUES (?, ?, ?)').run(userId, username, hash);
    const token = jwt.sign({ id: userId, username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ id: userId, username, token });
  } catch (e) {
    res.status(400).json({ error: 'Username taken' });
  }
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (user && bcrypt.compareSync(password, user.password)) {
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ id: user.id, username: user.username, token });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

app.get('/api/verify', authenticateToken, (req, res) => {
  res.json({ valid: true, user: req.user });
});

app.get('/api/posts', (req, res) => {
  const posts = db.prepare(`
    SELECT p.*, u.username,
    (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as likeCount,
    (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as commentCount
    FROM posts p
    JOIN users u ON p.user_id = u.id
    WHERE p.created_at >= DATETIME('now', '-24 hours', 'localtime')
    ORDER BY p.created_at DESC
  `).all();
  res.json(posts);
});

app.post('/api/posts', authenticateToken, (req, res) => {
  try {
    const { content, category } = req.body;
    const id = uuidv4();
    const createdAt = new Date().toISOString();
    db.prepare('INSERT INTO posts (id, user_id, content, category, created_at) VALUES (?, ?, ?, ?, ?)').run(id, req.user.id, content, category || 'all', createdAt);
    res.json({ id });
  } catch (e) {
    console.error('Post creation error:', e);
    res.status(500).json({ error: 'Failed to create post: ' + e.message });
  }
});

app.post('/api/posts/:postId/like', authenticateToken, (req, res) => {
  try {
    const exists = db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?').get(req.user.id, req.params.postId);
    if (exists) {
      db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.user.id, req.params.postId);
    } else {
      db.prepare('INSERT INTO likes (id, user_id, post_id) VALUES (?, ?, ?)').run(uuidv4(), req.user.id, req.params.postId);
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: 'Error' }); }
});

app.get('/api/posts/:postId/comments', (req, res) => {
  const comments = db.prepare(`
    SELECT c.*, u.username
    FROM comments c
    JOIN users u ON c.user_id = u.id
    WHERE c.post_id = ?
    ORDER BY c.created_at ASC
  `).all(req.params.postId);
  res.json(comments);
});

app.post('/api/posts/:postId/comments', authenticateToken, (req, res) => {
  const id = uuidv4();
  db.prepare('INSERT INTO comments (id, post_id, user_id, content) VALUES (?, ?, ?, ?)').run(id, req.params.postId, req.user.id, req.body.content);
  res.json({ id });
});

app.get('/api/stats', (req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  const totalPosts = db.prepare('SELECT COUNT(*) as count FROM posts').get().count;
  const totalComments = db.prepare('SELECT COUNT(*) as count FROM comments').get().count;

  const threeMinutesAgo = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  const activeUsers = db.prepare('SELECT COUNT(*) as count FROM users WHERE last_seen >= ?').get(threeMinutesAgo).count;

  res.json({ totalUsers, totalPosts, totalComments, activeUsers: Math.max(1, activeUsers) });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Production Gossip App running on port ${PORT}`);
});
