import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { BankStore } from './store.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const store = new BankStore(process.env.DATA_DIR || path.join(root, 'data'));
const port = Number(process.env.PORT || 3000);
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
  try {
    if (!['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) return reply(403, { error: '仅支持本机访问' });
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      const data = store.read();
      return reply(200, { encrypted: data.encrypted, legacyEncrypted: data.encrypted && !data.encryption, accounts: data.accounts || [], transactions: data.transactions || [] });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      if (req.headers.origin && !['http://localhost:' + port, 'http://127.0.0.1:' + port].includes(req.headers.origin)) return reply(403, { error: '不允许跨站请求' });
      if (req.headers['content-type'] !== 'application/json') return reply(415, { error: '需要 JSON 请求' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 8192) return reply(413, { error: '请求过大' }); }
      const input = JSON.parse(body || '{}');
      switch (url.pathname) {
        case '/api/transfer': store.transfer(input); break;
        case '/api/encrypt': store.encrypt(input.password); break;
        case '/api/decrypt': store.decrypt(input.password); break;
        case '/api/reset': if (input.confirm !== 'RESET') throw new Error('请确认重置'); store.reset(); break;
        default: return reply(404, { error: '接口不存在' });
      }
      return reply(200, { ok: true });
    }
    const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/style.css': ['style.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'] };
    if (req.method !== 'GET' || !files[url.pathname]) return reply(404, { error: '页面不存在' });
    const [file, type] = files[url.pathname];
    res.writeHead(200, { 'Content-Type': type }); res.end(readFileSync(path.join(root, 'public', file)));
  } catch (error) { reply(400, { error: error.message }); }
});
server.listen(port, '127.0.0.1', () => console.log(`Bank demo: http://localhost:${port}`));
