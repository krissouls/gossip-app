// ===== Anonymous Gossip App - Complete Frontend =====
// Bulletproof API base for local port 3000 / IP testing vs Render production
const API_BASE = window.location.hostname === 'localhost' || window.location.hostname.startsWith('192.168')
  ? `http://${window.location.hostname}:3000`
  : window.location.origin;

let currentUser = null;
let posts = [];
let currentModal = null;

// DOM Elements
const authSection = document.getElementById('authSection');
const mainSection = document.getElementById('mainSection');
const loginBtn = document.getElementById('loginBtn');
const logoutBtn = document.getElementById('logoutBtn');
const toggleAuthBtn = document.getElementById('toggleAuthBtn');
const currentUserEl = document.getElementById('currentUser');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const postsContainer = document.getElementById('postsContainer');
const newPostEl = document.getElementById('newPost');
const postBtn = document.getElementById('postBtn');
const postCounter = document.getElementById('postCounter');
const categoryFilter = document.getElementById('categoryFilter');
const errorMsg = document.getElementById('authError');
const darkModeToggle = document.getElementById('darkModeToggle');

// Theme Logic
const THEME_KEY = 'gossip_theme';
function applyTheme(isLight) {
  document.body.classList.toggle('light-mode', isLight);
  localStorage.setItem(THEME_KEY, isLight ? 'light' : 'dark');
  if (darkModeToggle) darkModeToggle.textContent = isLight ? '🌙 Dark Mode' : '☀️ Light Mode';
}
applyTheme(localStorage.getItem(THEME_KEY) === 'light');
if (darkModeToggle) {
  darkModeToggle.onclick = () => applyTheme(!document.body.classList.contains('light-mode'));
}

// Status Indicator for debugging
const statusIndicator = document.createElement('div');
statusIndicator.style = 'position:fixed; top:12px; right:12px; background:rgba(0,0,0,0.7); color:#00ff00; padding:4px 8px; font-size:10px; border-radius:12px; z-index:9999; pointer-events:none; border:1px solid rgba(0,255,0,0.3);';
document.body.appendChild(statusIndicator);
function updateStatus(msg) { statusIndicator.textContent = msg; setTimeout(() => { if(statusIndicator.textContent === msg) statusIndicator.textContent = ''; }, 2000); }

// Helpers
function escapeHtml(unsafe) { return String(unsafe || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'); }
function formatTime(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays > 0) return `${diffDays}d ago`;
  if (diffHours > 0) return `${diffHours}h ago`;
  if (diffMins > 0) return `${diffMins}m ago`;
  return 'just now';
}

function showToast(msg, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type} show`;
  toast.textContent = msg;
  toast.style.position = 'fixed';
  toast.style.top = '20px';
  toast.style.left = '50%';
  toast.style.transform = 'translateX(-50%)';
  toast.style.zIndex = '10000';
  document.body.appendChild(toast);
  setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 500); }, 3000);
}

// App Logic
async function loadStats() {
  try {
    const res = await fetch(`${API_BASE}/api/stats`);
    const data = await res.json();
    const postCountEl = document.getElementById('postCount');
    const userCountEl = document.getElementById('userCount');
    if (postCountEl) postCountEl.textContent = `${data.totalPosts} posts`;
    if (userCountEl) userCountEl.textContent = `${data.activeUsers || 1} active now`;
  } catch (e) {}
}

async function loadPosts() {
  try {
    const res = await fetch(`${API_BASE}/api/posts`);
    posts = await res.json();
    renderPosts();
    loadStats();
    updateStatus('Synced');
  } catch (e) {
    updateStatus('Sync Error');
  }
}

function renderPosts() {
  if (!postsContainer) return;
  postsContainer.innerHTML = posts.length === 0 ? '<div class="empty">No gossip yet!</div>' : '';

  posts.forEach(post => {
    const isAuthor = currentUser && currentUser.id === post.userId;
    const authorName = isAuthor ? currentUser.username : (post.username || 'Anonymous');

    const card = document.createElement('div');
    card.className = 'post-card';
    card.innerHTML = `
      <div class="post-header">
        <span class="post-author ${isAuthor ? 'me' : ''}">${escapeHtml(authorName)}</span>
        <span class="post-time">${formatTime(post.created_at)}</span>
      </div>
      <div class="post-content">${escapeHtml(post.content)}</div>
      <div class="post-actions">
        <button class="like-btn" onclick="toggleLike('${post.id}')">👍 ${post.likeCount || 0}</button>
        <button class="comment-btn" onclick="openComments('${post.id}')">Comment (${post.commentCount || 0})</button>
      </div>
    `;
    postsContainer.appendChild(card);
  });
}

async function postGossip() {
  const content = newPostEl.value.trim();
  if (!content) return showToast('Type something first!', 'error');
  if (!currentUser) return showToast('Please login', 'error');

  try {
    const res = await fetch(`${API_BASE}/api/posts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${currentUser.token}`
      },
      body: JSON.stringify({ content, category: 'all' })
    });

    const text = await res.text();
    if (res.ok) {
      newPostEl.value = '';
      postCounter.textContent = '0/1200';
      showToast('Gossip shared!');
      loadPosts();
    } else {
      console.error('Post failed:', text);
      showToast(`Error: ${res.status} ${text.substring(0, 30)}`, 'error');
    }
  } catch (e) {
    console.error('Post network error:', e);
    showToast('Network error: ' + e.message, 'error');
  }
}

async function toggleLike(postId) {
  if (!currentUser) return showToast('Login to like', 'error');
  try {
    const res = await fetch(`${API_BASE}/api/posts/${postId}/like`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${currentUser.token}` }
    });
    if (res.ok) loadPosts();
  } catch (e) {}
}

async function openComments(postId) {
  if (!currentUser) return showToast('Login to comment', 'error');
  try {
    const res = await fetch(`${API_BASE}/api/posts/${postId}/comments`);
    const comments = await res.json();

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-content" onclick="event.stopPropagation()">
        <h3>Comments</h3>
        <div class="comments-list" style="max-height:300px; overflow-y:auto; margin-bottom:15px;">
          ${comments.length === 0 ? '<p>No comments yet</p>' : comments.map(c => `
            <div class="comment-card" style="margin-bottom:10px; padding:10px; background:var(--surface-2); border-radius:8px;">
              <div style="font-weight:600; color:var(--accent); font-size:12px;">${escapeHtml(c.username)}</div>
              <div style="font-size:14px;">${escapeHtml(c.content)}</div>
            </div>
          `).join('')}
        </div>
        <textarea id="modal-cmt-input" class="comment-input" placeholder="Add a comment..." style="width:100%; margin-bottom:10px;"></textarea>
        <button class="btn" onclick="addComment('${postId}')">Post Comment</button>
        <button class="btn-secondary" onclick="closeModal()" style="margin-top:10px; width:100%;">Close</button>
      </div>
    `;
    modal.onclick = closeModal;
    document.body.appendChild(modal);
    currentModal = modal;
  } catch (e) { showToast('Error loading comments', 'error'); }
}

async function addComment(postId) {
  const input = document.getElementById('modal-cmt-input');
  const content = input.value.trim();
  if (!content) return;

  try {
    const res = await fetch(`${API_BASE}/api/posts/${postId}/comments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${currentUser.token}`
      },
      body: JSON.stringify({ content })
    });
    if (res.ok) {
      closeModal();
      showToast('Comment added!');
      loadPosts();
    }
  } catch (e) {}
}

function closeModal() { if (currentModal) { currentModal.remove(); currentModal = null; } }

// UI Transitions
function showMain() {
  authSection.style.display = 'none';
  mainSection.style.display = 'block';
  currentUserEl.textContent = `User: ${currentUser.username}`;
}

function showAuth() {
  authSection.style.display = 'block';
  mainSection.style.display = 'none';
}

// Event Listeners
loginBtn.onclick = async () => {
  const username = usernameInput.value.trim();
  const password = passwordInput.value.trim();
  const isRegister = toggleAuthBtn.textContent.includes('Create');
  const endpoint = isRegister ? '/api/register' : '/api/login';

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (data.token) {
      currentUser = data;
      localStorage.setItem('gossip_user', JSON.stringify(data));
      showMain();
      loadPosts();
    } else {
      errorMsg.textContent = data.error || 'Auth failed';
      errorMsg.classList.add('visible');
    }
  } catch (e) { showToast('Connection failed', 'error'); }
};

toggleAuthBtn.onclick = () => {
  const isLogin = toggleAuthBtn.textContent.includes('Create');
  toggleAuthBtn.textContent = isLogin ? 'Already have account? Login' : 'New here? Create account';
  loginBtn.textContent = isLogin ? 'Register' : 'Login';
};

logoutBtn.onclick = () => {
  localStorage.removeItem('gossip_user');
  location.reload();
};

postBtn.onclick = postGossip;

newPostEl.oninput = () => {
  const len = newPostEl.value.length;
  postCounter.textContent = `${len}/1200`;
  postCounter.style.color = len > 1100 ? 'var(--error)' : 'var(--muted)';
};

// Global Exposure for onclick handlers
window.toggleLike = toggleLike;
window.openComments = openComments;
window.addComment = addComment;
window.closeModal = closeModal;

// Init
(async () => {
  const saved = localStorage.getItem('gossip_user');
  if (saved) {
    try {
      const user = JSON.parse(saved);
      // Verify stored session with backend
      const res = await fetch(`${API_BASE}/api/verify`, {
        headers: { 'Authorization': `Bearer ${user.token}` }
      });
      if (res.ok) {
        currentUser = user;
        showMain();
      } else {
        localStorage.removeItem('gossip_user');
        showAuth();
      }
    } catch (e) {
      showAuth();
    }
  } else {
    showAuth();
  }
  loadPosts();
  setInterval(loadPosts, 3000); // Live refresh every 3s
})();