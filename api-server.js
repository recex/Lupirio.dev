const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const PORT = 8000, PUB = __dirname;
const BOT_DIR = path.join(process.env.HOME || '/data/data/com.termux/files/home', 'lupirio-search-bot');
const BOT_DB = path.join(BOT_DIR, 'lupirio_index.json'), BOT_ENV = path.join(BOT_DIR, '.env');
const LOC_DB = path.join(PUB, 'data', 'lupirio_index.json'), USR_DB = path.join(PUB, 'data', 'users.json');
let TOKEN = '', GID = '';
try {
  const e = fs.readFileSync(BOT_ENV, 'utf8');
  TOKEN = (e.match(/DISCORD_TOKEN\s*=\s*([^\s"']+)/) || [])[1] || '';
  GID = (e.match(/GUILD_ID\s*=\s*([^\s"']+)/) || [])[1] || '';
} catch(e) {}
const OTP = new Map();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Private-Network': 'true' };
function readDB() {
  for (const p of [BOT_DB, LOC_DB]) { try { if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')); } catch(e) {} }
  return { indexed_content: [], guild_config: {} };
}
function dReq(method, ep, body) {
  return new Promise(r => {
    if (!TOKEN) return r({ _err: 'Sem DISCORD_TOKEN no .env' });
    const b = body ? JSON.stringify(body) : null;
    const req = https.request({ hostname: 'discord.com', path: '/api/v10' + ep, method, headers: { Authorization: 'Bot ' + TOKEN, 'User-Agent': 'Lupirio/2.0', 'Content-Type': 'application/json', ...(b ? { 'Content-Length': Buffer.byteLength(b) } : {}) }, timeout: 7000 }, res => {
      let d = ''; res.on('data', c => d += c);
      res.on('end', () => { try { r(JSON.parse(d || '{}')); } catch(e) { r({}); } });
    });
    req.on('error', e => r({ _err: e.message }));
    req.on('timeout', () => { req.destroy(); r({ _err: 'Timeout Discord' }); });
    if (b) req.write(b); req.end();
  });
}
async function getGid(db) {
  if (GID) return GID;
  const k = Object.keys(db.guild_config || {});
  if (k.length) return (GID = k[0]);
  if (db.live_telemetry && db.live_telemetry.guildId) return (GID = db.live_telemetry.guildId);
  const g = await dReq('GET', '/users/@me/guilds');
  if (Array.isArray(g) && g[0]) return (GID = g[0].id);
  return '';
}
function json(res, sc, obj) { res.writeHead(sc, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS }); res.end(JSON.stringify(obj)); }
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (u.pathname === '/api/v1/status') {
    const db = readDB(), gid = await getGid(db);
    const [g, b] = gid ? await Promise.all([dReq('GET', '/guilds/' + gid + '?with_counts=true'), dReq('GET', '/users/@me')]) : [{}, {}];
    return json(res, 200, { ok: true, botOnline: !!(b && b.id), botName: b.username || 'Lupirio Bot', guildName: g.name || 'Lupirio.dev', members: g.approximate_member_count || 0, online: g.approximate_presence_count || 0, totalScripts: (db.indexed_content || []).length, lastSync: new Date().toISOString() });
  }
  if (u.pathname === '/api/v1/auth/request-code' && req.method === 'POST') {
    let body = ''; req.on('data', c => body += c);
    return req.on('end', async () => {
      const q = String((JSON.parse(body || '{}').query) || '').trim().replace(/^@/, '');
      if (!q) return json(res, 400, { ok: false, error: 'Digite seu @username ou ID.' });
      const gid = await getGid(readDB());
      if (!gid) return json(res, 500, { ok: false, error: 'Servidor não encontrado pelo Bot.' });
      let m = /^\d{16,21}$/.test(q) ? await dReq('GET', '/guilds/' + gid + '/members/' + q) : null;
      if (!m || !m.user || m.user.bot) {
        const s = await dReq('GET', '/guilds/' + gid + '/members/search?query=' + encodeURIComponent(q) + '&limit=25');
        const humans = Array.isArray(s) ? s.filter(x => x.user && !x.user.bot) : [];
        m = humans[0] || null;
      }
      if ((!m || !m.user) && q.toLowerCase().includes('lupirio')) {
        const g = await dReq('GET', '/guilds/' + gid);
        if (g && g.owner_id) m = await dReq('GET', '/guilds/' + gid + '/members/' + g.owner_id);
      }
      if (!m || !m.user) return json(res, 404, { ok: false, error: 'Membro "' + q + '" não achado. Digite seu @username exato do Discord.' });
      const dm = await dReq('POST', '/users/@me/channels', { recipient_id: m.user.id });
      if (!dm || !dm.id) return json(res, 400, { ok: false, error: 'Não foi possível abrir sua DM no Discord.' });
      const code = String(Math.floor(100000 + Math.random() * 900000));
      OTP.set(m.user.id, { code, exp: Date.now() + 300000, m });
      const msg = await dReq('POST', '/channels/' + dm.id + '/messages', { content: '**[LUPIRIO.DEV // 2FA SHINOBI]**\nSeu código individual de verificação é: `' + code + '`' });
      if (!msg || !msg.id) return json(res, 400, { ok: false, error: 'Sua DM está fechada para o Bot no Discord.' });
      return json(res, 200, { ok: true, userId: m.user.id, username: m.user.username });
    });
  }
  if (u.pathname === '/api/v1/auth/verify-code' && req.method === 'POST') {
    let body = ''; req.on('data', c => body += c);
    return req.on('end', () => {
      const { userId, code } = JSON.parse(body || '{}');
      const e = OTP.get(String(userId));
      if (!e || Date.now() > e.exp || e.code !== String(code || '').trim()) return json(res, 401, { ok: false, error: 'Código inválido ou expirado.' });
      OTP.delete(String(userId));
      const u = e.m.user, prof = { id: u.id, username: u.username, displayName: e.m.nick || u.global_name || u.username, joinedAt: e.m.joined_at || new Date().toISOString() };
      return json(res, 200, { ok: true, profile: prof });
    });
  }
  if (u.pathname === '/data/lupirio_index.json') return json(res, 200, readDB());
  let fp = path.join(PUB, u.pathname === '/' ? 'index.html' : u.pathname);
  fs.readFile(fp, (err, c) => {
    if (err) return res.writeHead(404) && res.end('404');
    const ext = path.extname(fp), mt = { '.html':'text/html;charset=utf-8', '.css':'text/css', '.js':'application/javascript', '.json':'application/json' };
    res.writeHead(200, { 'Content-Type': mt[ext] || 'text/plain', 'Cache-Control': 'no-store', ...CORS }); res.end(c);
  });
}).listen(PORT, '0.0.0.0');