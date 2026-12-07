#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 3001;
const REPO_ROOT = path.resolve(__dirname, '..');
const POSTS_DIR = path.join(REPO_ROOT, '_posts');
const ASSETS_DIR = path.join(REPO_ROOT, 'assets');
const EDITOR_HTML = path.join(__dirname, 'blog-editor.html');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function isValidPostFilename(filename) {
  if (typeof filename !== 'string') return false;
  if (!filename.endsWith('.md')) return false;
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) return false;
  return /^[a-zA-Z0-9._-]+\.md$/.test(filename);
}

function runGit(args) {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function commitAndPushPosts(commitMessage) {
  const gitLog = [];
  let deployed = false;
  let gitError = null;

  try {
    runGit(['add', '--', '_posts']);
    gitLog.push('$ git add -- _posts');

    // Check if there are staged changes before committing
    let hasChanges = true;
    try {
      runGit(['diff', '--cached', '--quiet']);
      hasChanges = false;
    } catch (_) {
      hasChanges = true;
    }

    if (!hasChanges) {
      gitLog.push('No changes to commit.');
      return { deployed: false, noChanges: true, gitLog: gitLog.join('\n'), gitError: null };
    }

    const commitOut = runGit(['commit', '-m', commitMessage]);
    gitLog.push(`$ git commit -m "${commitMessage}"\n${commitOut.trim()}`);

    try {
      const pushOut = runGit(['push']);
      gitLog.push(`$ git push\n${(pushOut || 'Pushed to remote origin.').trim()}`);
    } catch (_) {
      // If remote has newer commits, rebase automatically and retry push
      runGit(['pull', '--rebase']);
      const retryOut = runGit(['push']);
      gitLog.push(`$ git pull --rebase && git push\n${(retryOut || 'Pushed to remote origin.').trim()}`);
    }

    deployed = true;
  } catch (err) {
    gitError = (err.stderr || err.message || 'Git operation failed').toString().trim();
    gitLog.push(`Error: ${gitError}`);
  }

  return { deployed, noChanges: false, gitLog: gitLog.join('\n'), gitError };
}

function serveStaticAsset(reqPath, res) {
  const relPath = decodeURIComponent(reqPath.replace(/^\/assets\//, ''));
  const resolved = path.resolve(ASSETS_DIR, relPath);
  if (!resolved.startsWith(ASSETS_DIR + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(resolved).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = url.pathname;

  try {
    // Serve editor UI
    if (req.method === 'GET' && (pathname === '/' || pathname === '/blog-editor.html')) {
      const html = fs.readFileSync(EDITOR_HTML, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // Serve local repo assets for live preview
    if (req.method === 'GET' && pathname.startsWith('/assets/')) {
      serveStaticAsset(pathname, res);
      return;
    }

    // Health check so blog-editor.html knows it's running via the local server
    if (req.method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, { ok: true, mode: 'local-server' });
      return;
    }

    // List all markdown posts in _posts/
    if (req.method === 'GET' && pathname === '/api/posts') {
      if (!fs.existsSync(POSTS_DIR)) {
        fs.mkdirSync(POSTS_DIR, { recursive: true });
      }
      const files = fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith('.md'));
      const posts = files.map((filename) => ({
        filename,
        content: fs.readFileSync(path.join(POSTS_DIR, filename), 'utf8')
      }));
      sendJson(res, 200, { ok: true, posts });
      return;
    }

    // Save a post to _posts/ and optionally commit & push to GitHub
    if (req.method === 'POST' && pathname === '/api/posts') {
      const body = await readJsonBody(req);
      const { filename, previousFilename, content, title, autoDeploy = true } = body;

      if (!isValidPostFilename(filename)) {
        sendJson(res, 400, { ok: false, error: 'Invalid post filename.' });
        return;
      }
      if (typeof content !== 'string') {
        sendJson(res, 400, { ok: false, error: 'Missing post content.' });
        return;
      }

      if (!fs.existsSync(POSTS_DIR)) {
        fs.mkdirSync(POSTS_DIR, { recursive: true });
      }

      const targetPath = path.join(POSTS_DIR, filename);
      const isEdit = fs.existsSync(targetPath) || (previousFilename && isValidPostFilename(previousFilename));

      // Remove old file if the post's date or slug changed
      if (previousFilename && previousFilename !== filename && isValidPostFilename(previousFilename)) {
        const prevPath = path.join(POSTS_DIR, previousFilename);
        if (fs.existsSync(prevPath)) {
          fs.unlinkSync(prevPath);
        }
      }

      fs.writeFileSync(targetPath, content, 'utf8');

      let gitResult = { deployed: false, noChanges: false, gitLog: '', gitError: null };
      if (autoDeploy !== false) {
        const cleanTitle = (title || filename.replace(/\.md$/, '')).replace(/[\r\n]+/g, ' ').trim();
        const verb = isEdit ? 'Update' : 'Publish';
        gitResult = commitAndPushPosts(`${verb} post: ${cleanTitle}`);
      }

      sendJson(res, 200, {
        ok: true,
        filename,
        ...gitResult
      });
      return;
    }

    // Delete a post from _posts/ and optionally commit & push
    if (req.method === 'DELETE' && pathname.startsWith('/api/posts/')) {
      const filename = decodeURIComponent(pathname.slice('/api/posts/'.length));
      if (!isValidPostFilename(filename)) {
        sendJson(res, 400, { ok: false, error: 'Invalid post filename.' });
        return;
      }

      const targetPath = path.join(POSTS_DIR, filename);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }

      const autoDeploy = url.searchParams.get('autoDeploy') !== 'false';
      let gitResult = { deployed: false, noChanges: false, gitLog: '', gitError: null };
      if (autoDeploy) {
        gitResult = commitAndPushPosts(`Delete post: ${filename.replace(/\.md$/, '')}`);
      }

      sendJson(res, 200, {
        ok: true,
        filename,
        ...gitResult
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Karen Chau Designs Blog Editor running at http://${HOST}:${PORT}`);
  console.log('Bound to localhost only (127.0.0.1). Press Ctrl+C to stop.');
});
