(function () {
    let scripts = [], activeCat = 'all', currentModal = null, logs = [];
    let user = null, token = localStorage.getItem('lup_tok') || '', challengeId = '';
    let files = [
        { name: 'main.js', code: '// 刀 Lupirio Studio — IDE Mobile\nasync function initShinobi() {\n  console.log("侍 Sistema Lupirio.dev Inicializado!");\n}\ninitShinobi();\n' },
        { name: 'loader.lua', code: '-- 刀 Script Lua Oficial\nprint("Lupirio Search Sync")\n' }
    ];
    let curFile = 0, slashTimer = null;

    const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    function addLog(msg) {
        const now = new Date().toLocaleTimeString('pt-BR');
        logs.unshift(`[${now}] ${msg}`);
        if (logs.length > 25) logs.pop();
        const el = document.getElementById('rt-live-log');
        if (el) el.textContent = logs.join('\n');
        const ts = document.getElementById('rt-last-sync');
        if (ts) ts.textContent = now;
    }

    function triggerSlash() {
        const cv = document.getElementById('katana-slash-canvas');
        if (!cv) return;
        cv.width = window.innerWidth; cv.height = window.innerHeight;
        const ctx = cv.getContext('2d');
        cv.style.display = 'block';
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.save();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.shadowColor = '#fff'; ctx.shadowBlur = 16;
        ctx.beginPath(); ctx.moveTo(0, cv.height * 0.78); ctx.lineTo(cv.width, cv.height * 0.22); ctx.stroke();
        ctx.restore();
        clearTimeout(slashTimer);
        slashTimer = setTimeout(() => { ctx.clearRect(0, 0, cv.width, cv.height); cv.style.display = 'none'; }, 170);
    }

    function openTab(id) {
        triggerSlash();
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + id));
        document.querySelectorAll('[data-tab]').forEach(b => {
            if (b.classList.contains('tab-btn') || b.classList.contains('dock-item')) {
                b.classList.toggle('active', b.getAttribute('data-tab') === id);
            }
        });
        window.scrollTo(0, 0);
        if (id === 'conta' && user) drawBadge();
    }

    function initKatana() {
        const box = document.getElementById('katana-3d-stage');
        if (!box || typeof THREE === 'undefined') return;
        const scene = new THREE.Scene();
        const cam = new THREE.PerspectiveCamera(38, box.clientWidth / box.clientHeight, 0.1, 100);
        cam.position.set(0, 0.1, 5.1);
        const ren = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        ren.setSize(box.clientWidth, box.clientHeight);
        box.innerHTML = ''; box.appendChild(ren.domElement);

        const grp = new THREE.Group();
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1.3, -0.05, 0), new THREE.Vector3(0.35, -0.2, 0), new THREE.Vector3(2.2, 0.18, 0));
        grp.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.048, 8, false), new THREE.MeshBasicMaterial({ color: 0xffffff })));
        const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.05, 18), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true }));
        tsuba.rotation.z = Math.PI / 2; tsuba.position.set(-1.3, -0.05, 0); grp.add(tsuba);
        const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.062, 1.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xdcdcdc, wireframe: true }));
        hilt.rotation.z = Math.PI / 2; hilt.position.set(-1.85, -0.04, 0); grp.add(hilt);
        grp.rotation.z = 0.11; scene.add(grp);

        let drag = false, px = 0;
        box.addEventListener('pointerdown', e => { drag = true; px = e.clientX; });
        window.addEventListener('pointerup', () => drag = false);
        window.addEventListener('pointermove', e => { if (drag) { grp.rotation.y += (e.clientX - px) * 0.012; px = e.clientX; } });
        (function loop() { requestAnimationFrame(loop); if (!drag) grp.rotation.y += 0.008; ren.render(scene, cam); })();
    }

    // SINCRONIZAÇÃO REAL COM O BOT + FALLBACK DIRETO PRO LUPIRIO_INDEX.JSON
    async function syncData() {
        const t0 = performance.now();
        let data = null, st = null;
        for (const base of ['', 'http://localhost:8000', 'http://127.0.0.1:8000']) {
            try {
                const r = await fetch(base + '/api/v1/status?t=' + Date.now());
                const txt = await r.text();
                if (txt.trim().startsWith('{')) { st = JSON.parse(txt); break; }
            } catch (_) {}
        }
        try {
            const fb = await fetch('data/lupirio_index.json?t=' + Date.now());
            if (fb.ok) data = await fb.json();
        } catch (_) {}
        if (!data && st) data = st;
        if (!data) return;
        if (st) {
            data.live_telemetry = Object.assign({}, data.live_telemetry || {}, st);
            if (st.indexed_content) data.indexed_content = st.indexed_content;
        }
        // Carrega scripts publicados no navegador (GitHub Pages fallback)
        try {
            const localPubs = JSON.parse(localStorage.getItem('lup_local_scripts') || '[]');
            if (!data.indexed_content) data.indexed_content = {};
            localPubs.forEach(p => { data.indexed_content[p.id] = p; });
        } catch(_) {}

        const ping = Math.max(1, Math.round(performance.now() - t0));
        const lv = data.live_telemetry || {};
        document.getElementById('st-ping').textContent = ping + 'ms';

        // Atualiza Membros e Online (API do Bot ou Convite Discord)
        if (lv.members) document.getElementById('st-members').textContent = lv.members;
        if (lv.online) document.getElementById('st-online').textContent = lv.online;
        const rtM = document.getElementById('rt-members');
        if (rtM && lv.members) rtM.textContent = `${lv.members} / ${lv.online || 0} ON`;
        const rtB = document.getElementById('rt-bot-status');
        if (rtB) rtB.textContent = lv.botOnline !== false ? 'ONLINE [🟢]' : 'SYNC LOCAL';
        const rtG = document.getElementById('rt-guild-lbl');
        if (rtG && lv.guildName) rtG.textContent = `SERVIDOR: ${lv.guildName.toUpperCase()} // BOT: @${(lv.botName || 'lupirio').toUpperCase()}`;

        // Normaliza todos os scripts do lupirio_index.json
        const rawObj = data.indexed_content || {};
        scripts = Object.entries(rawObj).map(([key, val]) => ({
            id: val.id || key,
            title: val.title || val.content?.slice(0, 50) || 'Script #' + key,
            description: val.description || val.content || '',
            code: val.code || val.content || val.description || '',
            category: String(val.category || 'scripts').toLowerCase(),
            tags: Array.isArray(val.tags) ? val.tags : ['script'],
            author_tag: val.author_tag || val.author || 'lupirio.dev',
            created_at: val.created_at || val.timestamp || new Date().toISOString()
        })).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

        document.getElementById('st-scripts').textContent = scripts.length;
        const rtT = document.getElementById('rt-total');
        if (rtT) rtT.textContent = scripts.length;

        addLog(`SYNC OK (${ping}ms) — ${scripts.length} script(s) lidos de lupirio_index.json`);
        renderCards();
    }

    function renderCards() {
        const q = (document.getElementById('search-input')?.value || '').toLowerCase().trim();
        const favs = user?.favorites || [];
        const list = scripts.filter(s => {
            if (activeCat === 'favs' && !favs.includes(String(s.id))) return false;
            if (activeCat !== 'all' && activeCat !== 'favs' && s.category !== activeCat) return false;
            return !q || `${s.title} ${s.description} ${s.code} ${s.author_tag}`.toLowerCase().includes(q);
        });

        const sc = document.getElementById('search-count');
        if (sc) sc.textContent = `${list.length} REGISTRO(S)`;

        const cardHTML = s => `<article class="card card-click" data-id="${esc(s.id)}">
            <div class="card-top"><span class="badge">SYNC // ${esc(s.category.toUpperCase())}</span><span>${favs.includes(String(s.id)) ? '★ SALVO ' : ''}#${esc(String(s.id).slice(-8))}</span></div>
            <h3 class="card-title">${esc(s.title).slice(0, 68)}</h3>
            <p class="desc" style="margin-bottom:6px;word-break:break-all;">${esc(s.description).slice(0, 110)}</p>
            <div class="tag-row">${s.tags.slice(0, 4).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</div>
            <div class="card-foot"><span>POR @${esc(s.author_tag)}</span><span>[ABRIR DOC / STUDIO ↗]</span></div>
        </article>`;

        const emptyHTML = `<div class="card"><p class="desc" style="margin:0;">Nenhum script encontrado para este filtro.</p></div>`;
        const sg = document.getElementById('search-grid');
        if (sg) sg.innerHTML = list.length ? list.map(cardHTML).join('') : emptyHTML;

        const rtGrid = document.getElementById('realtime-feed-grid');
        if (rtGrid) rtGrid.innerHTML = scripts.length ? scripts.map(cardHTML).join('') : emptyHTML;

        const hg = document.getElementById('home-latest-grid');
        if (hg) hg.innerHTML = scripts.slice(0, 4).map(cardHTML).join('');

        document.querySelectorAll('.card-click[data-id]').forEach(el => {
            el.onclick = () => {
                const item = scripts.find(x => String(x.id) === el.getAttribute('data-id'));
                if (!item) return;
                currentModal = item;
                triggerSlash();
                document.getElementById('md-cat').textContent = item.category.toUpperCase() + ' // #' + String(item.id).slice(-8);
                document.getElementById('md-title').textContent = item.title;
                document.getElementById('md-author').textContent = 'AUTOR: @' + item.author_tag;
                document.getElementById('md-code').textContent = item.code;
                document.getElementById('script-modal').classList.add('open');
            };
        });
    }

    function renderStudio() {
        const tabs = document.getElementById('studio-tabs'), ed = document.getElementById('st-editor'), ln = document.getElementById('st-lines');
        if (!tabs || !ed) return;
        tabs.innerHTML = files.map((f, i) => `<button type="button" class="st-file ${i === curFile ? 'active' : ''}" data-idx="${i}">📄 ${esc(f.name)}</button>`).join('');
        tabs.querySelectorAll('.st-file').forEach(b => b.onclick = () => { curFile = Number(b.getAttribute('data-idx')); renderStudio(); });
        ed.value = files[curFile].code;
        ln.innerHTML = Array.from({ length: Math.max(1, ed.value.split('\n').length) }, (_, i) => i + 1).join('<br>');
    }

    function drawBadge() {
        const cv = document.getElementById('badge-canvas');
        if (!cv || !user) return;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 760, 400);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.strokeRect(12, 12, 736, 376);
        ctx.fillStyle = '#fff'; ctx.fillRect(12, 12, 736, 54);
        ctx.fillStyle = '#000'; ctx.font = 'bold 22px "JetBrains Mono", monospace';
        ctx.fillText('刀 LUPIRIO.DEV // IDENTIDADE OFICIAL SHINOBI', 28, 46);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 34px "Chakra Petch", sans-serif';
        ctx.fillText((user.displayName || user.username).toUpperCase(), 34, 130);
        ctx.font = '20px "JetBrains Mono", monospace';
        ctx.fillText('@' + user.username + '  |  ID: ' + user.id, 34, 168);
        ctx.fillText('PATENTE: SAMURAI VERIFICADO [2FA]', 34, 215);
        ctx.fillText('FAVORITOS SALVOS: ' + (user.favorites?.length || 0), 34, 255);
        ctx.font = '900 135px serif'; ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillText('侍', 575, 335);
    }

    function updateAuthUI() {
        document.getElementById('acc-logged-out').style.display = user ? 'none' : 'block';
        document.getElementById('acc-logged-in').style.display = user ? 'block' : 'none';
        document.getElementById('top-acc-lbl').textContent = user ? user.username.toUpperCase() : 'CONTA [侍]';
        if (user) {
            document.getElementById('acc-avatar').src = user.avatar;
            document.getElementById('acc-name').textContent = user.displayName;
            document.getElementById('acc-handle').textContent = '@' + user.username + ' // ID: ' + user.id;
            drawBadge();
        }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); openTab(b.getAttribute('data-tab')); }));
        document.getElementById('btn-force-sync')?.addEventListener('click', syncData);
        initKatana();
        renderStudio();
        syncData();
        setInterval(syncData, 6000);

        document.getElementById('search-input')?.addEventListener('input', renderCards);
        document.querySelectorAll('.chip').forEach(c => c.onclick = () => {
            document.querySelectorAll('.chip').forEach(x => x.classList.remove('active'));
            c.classList.add('active'); activeCat = c.getAttribute('data-cat'); renderCards();
        });

        const ed = document.getElementById('st-editor');
        ed?.addEventListener('input', () => { files[curFile].code = ed.value; renderStudio(); });
        document.querySelectorAll('.key-btn').forEach(k => k.onclick = () => {
            const s = ed.selectionStart, v = k.getAttribute('data-key');
            ed.value = ed.value.slice(0, s) + v + ed.value.slice(ed.selectionEnd);
            files[curFile].code = ed.value; renderStudio(); ed.focus(); ed.selectionStart = ed.selectionEnd = s + v.length;
        });
        document.getElementById('st-btn-copy').onclick = () => navigator.clipboard.writeText(ed.value);
        document.getElementById('st-btn-paste').onclick = async () => { ed.value += await navigator.clipboard.readText(); files[curFile].code = ed.value; renderStudio(); };
        document.getElementById('st-btn-clear').onclick = () => { ed.value = ''; files[curFile].code = ''; renderStudio(); };
        document.getElementById('st-btn-new').onclick = () => { const n = prompt('Nome do arquivo:', 'script.js'); if (n) { files.push({ name: n, code: '' }); curFile = files.length - 1; renderStudio(); } };
        document.getElementById('st-btn-dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ed.value])); a.download = files[curFile].name; a.click(); };
        document.getElementById('st-btn-pub').onclick = async () => {
            const msg = document.getElementById('st-pub-msg');
            const title = (document.getElementById('st-pub-title').value || '').trim() || files[curFile].name;
            const description = (document.getElementById('st-pub-desc').value || '').trim() || 'Publicado via Lupirio Studio';
            const code = ed.value;
            if (!code.trim()) { msg.textContent = '✗ O código está vazio.'; return; }
            msg.textContent = '⏳ Publicando no Lupirio Search...';
            const newItem = {
                id: 'ST' + Date.now().toString(36).toUpperCase(),
                title, description, code, category: 'scripts',
                tags: ['studio', files[curFile].name.split('.').pop() || 'code'],
                author_tag: (user && user.username) || 'lupirio.dev',
                created_at: new Date().toISOString()
            };
            const d = await window.callAuth('/api/v1/studio/publish', newItem);
            try {
                const arr = JSON.parse(localStorage.getItem('lup_local_scripts') || '[]');
                arr.unshift(newItem);
                localStorage.setItem('lup_local_scripts', JSON.stringify(arr));
            } catch(_) {}
            msg.textContent = '✓ Publicado com sucesso! ID #' + newItem.id;
            syncData();
        };

        document.getElementById('md-close').onclick = () => document.getElementById('script-modal').classList.remove('open');
        document.getElementById('md-copy').onclick = () => navigator.clipboard.writeText(currentModal?.code || '');
        document.getElementById('md-studio').onclick = () => {
            document.getElementById('script-modal').classList.remove('open');
            files.push({ name: `lupirio-${String(currentModal.id).slice(-5)}.lua`, code: currentModal.code || '' });
            curFile = files.length - 1; renderStudio(); openTab('studio');
        };
        document.getElementById('md-fav').onclick = async () => {
            if (!user) return openTab('conta');
            const id = String(currentModal.id);
            user.favorites = user.favorites || [];
            user.favorites = user.favorites.includes(id) ? user.favorites.filter(x => x !== id) : [...user.favorites, id];
            await fetch('/api/v1/auth/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ favorites: user.favorites }) });
            renderCards();
        };

        document.getElementById('otp-send-btn').onclick = async () => {
            const m = document.getElementById('otp-msg');
            const val = document.getElementById('otp-user-input').value.trim();
            if (!val) { m.textContent = 'Digite seu @username ou ID do Discord.'; return; }
            m.textContent = 'Enviando código na sua DM do Discord...';
            const d = await window.callAuth('/api/v1/auth/request-otp', { identifier: val, query: val });
            if (!d || !d.ok) { m.textContent = '✗ ' + ((d && d.error) || 'Erro ao enviar DM.'); return; }
            challengeId = d.challengeId || d.userId;
            document.getElementById('otp-step-1').style.display = 'none';
            document.getElementById('otp-step-2').style.display = 'block';
            m.textContent = '✓ Código enviado para @' + (d.username || (d.targetUser && d.targetUser.username)) + '! Olhe sua DM.';
        };
        document.getElementById('otp-verify-btn').onclick = async () => {
            const m = document.getElementById('otp-msg');
            const code = document.getElementById('otp-code-input').value.trim();
            if (!code) { m.textContent = 'Digite o código de 6 dígitos.'; return; }
            m.textContent = 'Verificando código...';
            const d = await window.callAuth('/api/v1/auth/verify-otp', { challengeId, userId: challengeId, code });
            if (!d || !d.ok) { m.textContent = '✗ ' + ((d && d.error) || 'Código inválido.'); return; }
            token = d.sessionToken || 'tok';
            user = d.user || d.profile;
            localStorage.setItem('lup_tok', token);
            updateAuthUI();
            m.textContent = '';
        };
        document.getElementById('otp-back-btn').onclick = () => { document.getElementById('otp-step-1').style.display = 'block'; document.getElementById('otp-step-2').style.display = 'none'; };
        document.getElementById('acc-logout-btn').onclick = () => { user = null; token = ''; localStorage.removeItem('lup_tok'); updateAuthUI(); };
        document.getElementById('badge-dl-btn').onclick = () => { const a = document.createElement('a'); a.href = document.getElementById('badge-canvas').toDataURL('image/png'); a.download = 'cracha-lupirio.png'; a.click(); };

        document.querySelectorAll('.api-btn').forEach(b => b.onclick = async () => {
            const r = await fetch(b.getAttribute('data-ep'));
            document.getElementById('api-out').textContent = JSON.stringify(await r.json(), null, 2);
        });
    });
})();


window. callAuth = async (p, b) => {
  for (const u of ['', 'https://recex.github.io/Lupirio.dev/', 'http://localhost:8000']) {
    try {
      const c = new AbortController();
      setTimeout(() => c.abort(), 7000);
      const r = await fetch(u + p, { method: 'POST', body: JSON.stringify(b), signal: c.signal });
      const t = await r.text();
      if (t.trim().startsWith('{')) return JSON.parse(t);
    } catch(e) {}
  }
  return { ok: false, error: 'Abra http://localhost:8000 com o Termux ativo para receber a DM do Bot.' };
};
window.reqOtp = async () => {
  const inp = document.getElementById('auth-query') || document.querySelector('#tab-conta input');
  const msg = document.getElementById('auth-msg');
  const q = inp ? inp.value.trim() : '';
  if (!q) { if (msg) msg.textContent = 'Digite seu @username ou ID do Discord.'; return; }
  if (msg) msg.textContent = 'Enviando código na sua DM do Discord...';
  const d = await window.callAuth('/api/v1/auth/request-code', { query: q });
  if (d && d.ok) {
    window.PENDING_UID = d.userId;
    if (typeof STATE !== 'undefined') STATE.pendingUserId = d.userId;
    const box = document.getElementById('otp-box');
    if (box) box.style.display = 'block';
    if (msg) msg.textContent = '✓ Código enviado na DM de @' + d.username + '!';
  } else {
    if (msg) msg.textContent = '✗ ' + ((d && d.error) || 'Erro ao enviar DM.');
  }
};
window.verifyOtp = async () => {
  const inp = document.getElementById('auth-otp');
  const msg = document.getElementById('auth-msg');
  const code = inp ? inp.value.trim() : '';
  if (!code) { if (msg) msg.textContent = 'Digite o código de 6 dígitos.'; return; }
  if (msg) msg.textContent = 'Verificando código...';
  const uid = window.PENDING_UID || (typeof STATE !== 'undefined' && STATE.pendingUserId);
  const d = await window.callAuth('/api/v1/auth/verify-code', { userId: uid, code });
  if (d && d.ok) {
    if (typeof STATE !== 'undefined') STATE.user = d.profile;
    localStorage.setItem('lupirio_user', JSON.stringify(d.profile));
    if (typeof renderProfile === 'function') renderProfile();
    if (msg) msg.textContent = '✓ Conta conectada: @' + d.profile.username;
  } else {
    if (msg) msg.textContent = '✗ ' + ((d && d.error) || 'Código inválido.');
  }
};
