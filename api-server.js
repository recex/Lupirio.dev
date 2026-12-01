const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');

const PORT = 8000;
const ROOT = __dirname;
const BOT_DIR = path.join(process.env.HOME || '/data/data/com.termux/files/home', 'lupirio-search-bot');
const BOT_INDEX = path.join(BOT_DIR, 'lupirio_index.json');
const USERS_FILE = path.join(ROOT, 'data', 'users.json');
const BOT_ENV = path.join(BOT_DIR, '.env');

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const pendingOtps = new Map();
const sessions = new Map();
let discordCache = { ts: 0, members: 0, online: 0, botOnline: false, botName: 'Lupirio Bot', guildName: 'Lupirio.dev' };

function getEnv() {
    const e = {};
    try {
        fs.readFileSync(BOT_ENV, 'utf8').split('\n').forEach(l => {
            const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
            if (m) e[m[1]] = (m[2] || '').replace(/^['"]|['"]$/g, '').trim();
        });
    } catch (_) {}
    return { token: e.DISCORD_TOKEN || e.BOT_TOKEN || e.TOKEN || '', guildId: e.GUILD_ID || '' };
}

function readDB() {
    try { return JSON.parse(fs.readFileSync(BOT_INDEX, 'utf8')); }
    catch (_) { return { indexed_content: {}, guild_config: {} }; }
}
function writeDB(db) {
    try { fs.writeFileSync(BOT_INDEX, JSON.stringify(db, null, 2), 'utf8'); } catch (_) {}
}
function readUsers() {
    try { return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); } catch (_) { return {}; }
}
function writeUsers(u) {
    try { fs.writeFileSync(USERS_FILE, JSON.stringify(u, null, 2), 'utf8'); } catch (_) {}
}

function discordAPI(ep, token, method = 'GET', body = null) {
    return new Promise((resolve, reject) => {
        const data = body ? JSON.stringify(body) : null;
        const req = https.request({
            hostname: 'discord.com', path: '/api/v10' + ep, method,
            headers: { 'Authorization': 'Bot ' + token, 'User-Agent': 'Lupirio/3.0', 'Content-Type': 'application/json', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) }
        }, res => {
            let raw = ''; res.on('data', c => raw += c);
            res.on('end', () => {
                try { const j = JSON.parse(raw || '{}'); res.statusCode < 300 ? resolve(j) : reject(new Error(j.message || 'HTTP ' + res.statusCode)); }
                catch (e) { reject(e); }
            });
        });
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

async function getLiveTelemetry(db) {
    if (Date.now() - discordCache.ts < 8000) return discordCache;
    const { token, guildId } = getEnv();
    if (!token) return discordCache;
    try {
        const botUser = await discordAPI('/users/@me', token);
        discordCache.botOnline = !!botUser?.id;
        discordCache.botName = botUser?.username || 'Lupirio Bot';

        let gIds = [...new Set([guildId, ...Object.keys(db.guild_config || {})].filter(Boolean))];
        if (!gIds.length) {
            const guilds = await discordAPI('/users/@me/guilds', token);
            if (Array.isArray(guilds)) gIds = guilds.map(g => g.id);
        }

        let totalM = 0, totalO = 0;
        for (const gid of gIds) {
            try {
                const g = await discordAPI(`/guilds/${gid}?with_counts=true`, token);
                totalM += (g.approximate_member_count || 0);
                totalO += (g.approximate_presence_count || 0);
                if (g.name) discordCache.guildName = g.name;
            } catch (_) {}
        }
        if (totalM > 0) discordCache.members = totalM;
        if (totalO > 0) discordCache.online = totalO;
        discordCache.ts = Date.now();
    } catch (_) { discordCache.botOnline = false; }
    return discordCache;
}

function getBody(req) {
    return new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch (_) { r({}); } }); });
}
function send(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
}
function authUser(req) {
    const t = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
    if (!t) return null;
    const users = readUsers();
    const uid = sessions.get(t) || Object.keys(users).find(k => users[k].sessionToken === t);
    return (uid && users[uid]) ? users[uid] : null;
}

http.createServer(async (req, res) => {
    const p = url.parse(req.url).pathname;

    if (p === '/api/v1/status' || p === '/api/v1/scripts' || p === '/api/v1/stats') {
        const db = readDB();
        const list = Object.values(db.indexed_content || {});
        const live = await getLiveTelemetry(db);
        if (p === '/api/v1/scripts') return send(res, 200, { total: list.length, scripts: list });
        if (p === '/api/v1/stats') return send(res, 200, { status: live.botOnline ? 'ONLINE' : 'OFFLINE', bot: live.botName, guild: live.guildName, members: live.members, online: live.online, total_indexed: list.length });
        return send(res, 200, { ...db, live_telemetry: live });
    }

    if (p === '/api/v1/auth/request-otp' && req.method === 'POST') {
        const { identifier } = await getBody(req);
        const q = String(identifier || '').replace(/^@/, '').trim();
        const { token, guildId } = getEnv();
        if (!q || !token) return send(res, 400, { error: 'Informe seu @username ou ID do Discord.' });

        try {
            const db = readDB();
            let gIds = [...new Set([guildId, ...Object.keys(db.guild_config || {})].filter(Boolean))];
            if (!gIds.length) {
                const gs = await discordAPI('/users/@me/guilds', token);
                if (Array.isArray(gs)) gIds = gs.map(x => x.id);
            }
            let u = null, nick = null;
            if (/^\d{16,21}$/.test(q)) {
                for (const g of gIds) { try { const m = await discordAPI(`/guilds/${g}/members/${q}`, token); if (m?.user) { u = m.user; nick = m.nick; break; } } catch (_) {} }
                if (!u) u = await discordAPI(`/users/${q}`, token);
            } else {
                for (const g of gIds) { try { const ms = await discordAPI(`/guilds/${g}/members/search?query=${encodeURIComponent(q)}&limit=3`, token); if (ms?.[0]?.user) { u = ms[0].user; nick = ms[0].nick; break; } } catch (_) {} }
            }
            if (!u?.id) return send(res, 404, { error: 'Membro não encontrado. Tente usar seu ID numérico do Discord.' });

            const code = String(crypto.randomInt(100000, 999999));
            const dm = await discordAPI('/users/@me/channels', token, 'POST', { recipient_id: u.id });
            await discordAPI(`/channels/${dm.id}/messages`, token, 'POST', {
                content: `⚔️ **LUPIRIO.DEV // CÓDIGO 2FA SHINOBI**\nSeu código de acesso: **\`${code}\`**`
            });

            const av = u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=256` : 'https://cdn.discordapp.com/embed/avatars/0.png';
            const cid = crypto.randomBytes(12).toString('hex');
            pendingOtps.set(cid, { code, profile: { id: u.id, username: u.username, displayName: nick || u.global_name || u.username, avatar: av, role: 'SHINOBI // VERIFICADO' } });
            return send(res, 200, { ok: true, challengeId: cid, targetUser: { displayName: nick || u.global_name || u.username, username: u.username, avatar: av } });
        } catch (e) { return send(res, 400, { error: 'Erro ao enviar DM: ' + e.message }); }
    }

    if (p === '/api/v1/auth/verify-otp' && req.method === 'POST') {
        const { challengeId, code } = await getBody(req);
        const ch = pendingOtps.get(String(challengeId));
        if (!ch || ch.code !== String(code).trim()) return send(res, 401, { error: 'Código inválido.' });
        pendingOtps.delete(String(challengeId));

        const tok = crypto.randomBytes(24).toString('hex');
        const users = readUsers();
        const prev = users[ch.profile.id] || { favorites: [], downloads: [] };
        users[ch.profile.id] = { ...prev, ...ch.profile, sessionToken: tok };
        writeUsers(users);
        sessions.set(tok, ch.profile.id);
        return send(res, 200, { ok: true, sessionToken: tok, user: users[ch.profile.id] });
    }

    if (p === '/api/v1/auth/me') {
        const u = authUser(req);
        return u ? send(res, 200, { user: u }) : send(res, 401, { error: 'Não logado' });
    }

    if (p === '/api/v1/auth/sync' && req.method === 'POST') {
        const u = authUser(req);
        if (!u) return send(res, 401, { error: 'Não logado' });
        const b = await getBody(req);
        const users = readUsers();
        if (Array.isArray(b.favorites)) users[u.id].favorites = b.favorites;
        writeUsers(users);
        return send(res, 200, { ok: true, user: users[u.id] });
    }

    if (p === '/api/v1/studio/publish' && req.method === 'POST') {
        const u = authUser(req);
        if (!u) return send(res, 401, { error: 'Faça login na aba CONTA primeiro.' });
        const b = await getBody(req);
        if (!b.title || !b.code) return send(res, 400, { error: 'Preencha título e código.' });

        const db = readDB();
        if (!db.indexed_content) db.indexed_content = {};
        const id = 'LP' + Date.now().toString(36).toUpperCase();
        const item = {
            id, title: b.title, description: b.description || 'Publicado via Lupirio Studio.',
            category: b.category || 'scripts', tags: b.tags || ['script'], code: b.code,
            author_id: u.id, author_tag: u.username, views: 1, downloads: 0, created_at: new Date().toISOString()
        };
        db.indexed_content[id] = item;
        writeDB(db);
        return send(res, 200, { ok: true, id, item });
    }

    const fp = path.join(ROOT, p === '/' ? 'index.html' : p);
    fs.readFile(fp, (err, content) => {
        if (err) { res.writeHead(404); return res.end('404'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'text/plain', 'Cache-Control': 'no-store' });
        res.end(content);
    });
}).listen(PORT, '0.0.0.0', () => console.log('LUPIRIO + TELEMETRIA BOT ONLINE NA PORTA ' + PORT));
