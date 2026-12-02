const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const PORT = 8000, PUB = __dirname;
const BOT_DIR = path.join(process.env.HOME || '/data/data/com.termux/files/home', 'lupirio-search-bot');
const BOT_DB = path.join(BOT_DIR, 'lupirio_index.json'), BOT_ENV = path.join(BOT_DIR, '.env');
const LOC_DB = path.join(PUB, 'data', 'lupirio_index.json');
let TOKEN = '', GID = '1577052196804104342', OWNER_ID = '1577033380384608318';
try {
  const e = fs.readFileSync(BOT_ENV, 'utf8');
  TOKEN = (e.match(/DISCORD_TOKEN\s*=\s*([^\s"']+)/) || [])[1] || '';
} catch(e) {}
const OTP = new Map();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Private-Network': 'true' };
const norm = s => String(s || '').normalize('NFKD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

function readDB() {
  for (const p of [BOT_DB, LOC_DB]) { try { if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')); } catch(e) {} }
  return { indexed_content: [], guild_config: {} };
}
function dReq(method, ep, body) {
  return new Promise(r => {
    const b = body ? JSON.stringify(body) : null;
    const req = https.request({ hostname: 'discord.com', path: '/api/v10' + ep, method, headers: { Authorization: 'Bot ' + TOKEN, 'User-Agent': 'Lupirio/2.0', 'Content-Type': 'application/json', ...(b ? { 'Content-Length': Buffer.byteLength(b) } : {}) }, timeout: 7000 }, res => {
      let d = ''; res.on('data', c => d += c);
      res.on('end', () => { try { r(JSON.parse(d || '{}')); } catch(e) { r({}); } });
    });
    req.on('error', e => r({ _err: e.message }));
    req.on('timeout', () => { req.destroy(); r({ _err: 'Timeout' }); });
    if (b) req.write(b); req.end();
  });
}
function json(res, sc, obj) { res.writeHead(sc, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS }); res.end(JSON.stringify(obj)); }

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (u.pathname === '/api/v1/status') {
    const db = readDB();
    const [g, b] = await Promise.all([dReq('GET', '/guilds/' + GID + '?with_counts=true'), dReq('GET', '/users/@me')]);
    return json(res, 200, { ok: true, botOnline: !!(b && b.id), botName: b.username || 'Lupirio Bot', guildName: g.name || 'Lupirio.dev', members: g.approximate_member_count || 0, online: g.approximate_presence_count || 0, totalScripts: Object.keys(db.indexed_content || {}).length, indexed_content: db.indexed_content || {}, live_telemetry: db.live_telemetry || {}, lastSync: new Date().toISOString() });
  }
  if (u.pathname === '/api/v1/auth/request-code' || u.pathname === '/api/v1/auth/request-otp') {
    let body = ''; req.on('data', c => body += c);
    return req.on('end', async () => {
      const parsed = body ? JSON.parse(body) : {}; const q = String(u.searchParams.get('identifier') || u.searchParams.get('query') || parsed.query || parsed.identifier || '').trim().replace(/^@/, '');
      if (!q) return json(res, 400, { ok: false, error: 'Digite seu @username ou ID.' });
      let targetUser = null;
      if (norm(q).includes('lupirio') || q === OWNER_ID) {
        targetUser = await dReq('GET', '/users/' + OWNER_ID);
      } else if (/^\d{16,21}$/.test(q)) {
        targetUser = await dReq('GET', '/users/' + q);
      } else {
        const s = await dReq('GET', '/guilds/' + GID + '/members/search?query=' + encodeURIComponent(q) + '&limit=25');
        const humans = Array.isArray(s) ? s.filter(x => x.user && !x.user.bot) : [];
        if (humans[0]) targetUser = humans[0].user;
      }
      if (!targetUser || !targetUser.id) return json(res, 404, { ok: false, error: 'Usuário não encontrado. Digite seu @username ou ID do Discord.' });
      const dm = await dReq('POST', '/users/@me/channels', { recipient_id: targetUser.id });
      if (!dm || !dm.id) return json(res, 400, { ok: false, error: 'Não foi possível abrir sua DM.' });
      const code = String(Math.floor(100000 + Math.random() * 900000));
      OTP.set(targetUser.id, { code, exp: Date.now() + 300000, user: targetUser });
      const msg = await dReq('POST', '/channels/' + dm.id + '/messages', { content: '⛩️ **[LUPIRIO.DEV // VERIFICAÇÃO 2FA SHINOBI]**\nSeu código individual de 6 dígitos é: `' + code + '`' });
      if (!msg || !msg.id) return json(res, 400, { ok: false, error: 'DM fechada no Discord.' });
      const uname = targetUser.global_name || targetUser.username; return json(res, 200, { ok: true, challengeId: targetUser.id, userId: targetUser.id, username: uname, targetUser: { id: targetUser.id, username: uname } });
    });
  }
  if (u.pathname === '/api/v1/auth/verify-code' || u.pathname === '/api/v1/auth/verify-otp') {
    let body = ''; req.on('data', c => body += c);
    return req.on('end', () => {
      const parsed = body ? JSON.parse(body) : {}; const userId = u.searchParams.get('userId') || parsed.userId; const challengeId = u.searchParams.get('challengeId') || parsed.challengeId; const code = u.searchParams.get('code') || parsed.code;
      const uid = String(challengeId || userId || OWNER_ID);
      const e = OTP.get(uid);
      if (!e || Date.now() > e.exp || e.code !== String(code || '').trim()) return json(res, 401, { ok: false, error: 'Código inválido ou expirado.' });
      OTP.delete(uid);
      const usr = e.user;
      const prof = { id: usr.id, username: usr.username, displayName: usr.global_name || usr.username, avatar: usr.avatar ? 'https://cdn.discordapp.com/avatars/' + usr.id + '/' + usr.avatar + '.png' : '', favorites: [], joinedAt: new Date().toISOString() };
      return json(res, 200, { ok: true, sessionToken: 'tok_' + usr.id, user: prof, profile: prof });
    });
  }
  if (u.pathname === '/api/v1/studio/publish') {
    let body = ''; req.on('data', c => body += c);
    return req.on('end', () => {
      try {
        const item = JSON.parse(body || '{}');
        const db = readDB();
        if (!db.indexed_content || Array.isArray(db.indexed_content)) db.indexed_content = {};
        const id = item.id || ('ST' + Date.now());
        db.indexed_content[id] = item;
        try { fs.writeFileSync(LOC_DB, JSON.stringify(db, null, 2), 'utf8'); } catch(e) {}
        try { if (fs.existsSync(BOT_DB)) fs.writeFileSync(BOT_DB, JSON.stringify(db, null, 2), 'utf8'); } catch(e) {}
        return json(res, 200, { ok: true, id });
      } catch(e) { return json(res, 500, { ok: false, error: e.message }); }
    });
  }
  if (u.pathname === '/data/lupirio_index.json') return json(res, 200, readDB());
  let fp = path.join(PUB, u.pathname === '/' ? 'index.html' : u.pathname);
  fs.readFile(fp, (err, c) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    const ext = path.extname(fp), mt = { '.html':'text/html;charset=utf-8', '.css':'text/css', '.js':'application/javascript', '.json':'application/json' };
    res.writeHead(200, { 'Content-Type': mt[ext] || 'text/plain', 'Cache-Control': 'no-store', ...CORS }); res.end(c);
  });
}).listen(PORT, '0.0.0.0');