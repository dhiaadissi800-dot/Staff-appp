// NIGHTLIFE Staff App — zéro dépendance (Node 18+). Lance: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Chargement du fichier .env s'il existe
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const l of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

const PORT = Number(process.env.PORT || 3000);
const WEBHOOK_URL = (process.env.WEBHOOK_URL || '').trim();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update((process.env.ADMIN_PASS || 'NightLife@2026') + '_nl_secret').digest('hex');

// Gestion des comptes Admins (supporte ADMIN_USER/ADMIN_PASS et ADMIN_USERS="admin:pass1,staff:pass2")
function getAdmins() {
  const admins = new Map();
  const mainUser = (process.env.ADMIN_USER || 'admin').trim();
  const mainPass = (process.env.ADMIN_PASS || 'NightLife@2026').trim();
  if (mainUser && mainPass) admins.set(mainUser.toLowerCase(), { user: mainUser, pass: mainPass });

  if (process.env.ADMIN_USERS) {
    for (const pair of process.env.ADMIN_USERS.split(',')) {
      const idx = pair.indexOf(':');
      if (idx > 0) {
        const u = pair.slice(0, idx).trim();
        const p = pair.slice(idx + 1).trim();
        if (u && p) admins.set(u.toLowerCase(), { user: u, pass: p });
      }
    }
  }
  return admins;
}

// Tokens signés stateless (persistent même si le serveur redémarre !)
function createToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + 7 * 24 * 3600 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || Date.now() > data.exp) return null;
    return data.u;
  } catch {
    return null;
  }
}

const DB_FILE = path.join(__dirname, 'data.json');
const SETTINGS_FILE = path.join(__dirname, 'settings.json');

const loadApps = () => {
  try {
    if (!fs.existsSync(DB_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
};

const saveApps = (data) => {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
};

const loadSettings = () => {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
};

const saveSettings = (obj) => {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(obj, null, 2), 'utf8');
};

const M = {
  fr: {
    a: "✅ Félicitations, tu as été accepté sur le staff app NIGHTLIFE !",
    r: "❌ Désolé, ta candidature au staff NIGHTLIFE n'a pas été retenue."
  },
  en: {
    a: "✅ Congratulations, you have been accepted on the NIGHTLIFE staff app!",
    r: "❌ Sorry, your NIGHTLIFE staff application was not accepted."
  },
  ar: {
    a: "✅ مبروك، تم قبولك في الستاف NIGHTLIFE!",
    r: "❌ نأسف، لم يتم قبول طلبك في ستاف NIGHTLIFE."
  },
  it: {
    a: "✅ Complimenti, sei stato accettato nello staff app NIGHTLIFE!",
    r: "❌ Spiacenti, la tua candidatura allo staff NIGHTLIFE non è stata accettata."
  },
  es: {
    a: "✅ ¡Felicidades, has sido aceptado en el staff app de NIGHTLIFE!",
    r: "❌ Lo sentimos, tu solicitud al staff de NIGHTLIFE no fue aceptada."
  }
};

const readBody = (req) => new Promise((resolve) => {
  let b = '';
  req.on('data', (c) => {
    b += c;
    if (b.length > 2e5) req.destroy();
  });
  req.on('end', () => {
    try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); }
  });
});

const sendJson = (res, code, obj) => {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(JSON.stringify(obj));
};

async function sendDiscordWebhook(app, status, adminUser, customNote) {
  const url = (loadSettings().webhook || WEBHOOK_URL || '').trim();
  if (!url) throw new Error('Webhook Discord non configuré');

  const discordField = (app.a[0] || '').trim();
  const rpName = (app.a[2] || 'N/A').trim();
  const isId = /^\d{17,20}$/.test(discordField);
  const mention = isId ? `<@${discordField}>` : `**${discordField}**`;
  const msgText = (M[app.lang] || M.fr)[status === 'accepted' ? 'a' : 'r'];

  const fields = [
    { name: 'Candidat', value: isId ? `<@${discordField}> (${discordField})` : discordField, inline: true },
    { name: 'Nom RP / Jeu', value: rpName || 'N/A', inline: true },
    { name: 'Décision', value: status === 'accepted' ? '✅ Accepté' : '❌ Refusé', inline: true }
  ];
  if (adminUser) {
    fields.push({ name: 'Traité par', value: adminUser, inline: true });
  }
  if (customNote && customNote.trim()) {
    fields.push({ name: 'Note / Raison', value: customNote.trim().slice(0, 1000), inline: false });
  }

  const payload = {
    content: `${mention} ${msgText}`,
    allowed_mentions: { parse: ['users'] },
    embeds: [{
      title: status === 'accepted' ? 'NIGHTLIFE STAFF — Candidature Acceptée' : 'NIGHTLIFE STAFF — Candidature Refusée',
      color: status === 'accepted' ? 0x4ade80 : 0xff7a9c,
      fields,
      timestamp: new Date().toISOString()
    }]
  };

  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!r.ok) {
    const errTxt = await r.text().catch(() => '');
    throw new Error(`Erreur Discord (${r.status}): ${errTxt.slice(0, 120)}`);
  }
}

http.createServer(async (req, res) => {
  const u = req.url.split('?')[0];
  const adminUser = verifyToken(req.headers.authorization);

  try {
    // Page principale
    if (req.method === 'GET' && (u === '/' || u === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
    }

    // Soumission d'une candidature (tout le monde voit toutes les candidatures côté serveur)
    if (u === '/api/apply' && req.method === 'POST') {
      const b = await readBody(req);
      if (!Array.isArray(b.a) || b.a.length < 8 || b.a.some(x => typeof x !== 'string' || x.length > 2000) || !b.a[0].trim()) {
        return sendJson(res, 400, { error: 'Champs invalides' });
      }
      const d = loadApps();
      d.push({
        id: crypto.randomUUID(),
        a: b.a.map(s => s.trim()),
        lang: M[b.lang] ? b.lang : 'fr',
        at: Date.now(),
        status: 'pending'
      });
      saveApps(d);
      return sendJson(res, 200, { ok: 1 });
    }

    // Connexion Admin
    if (u === '/api/login' && req.method === 'POST') {
      const b = await readBody(req);
      const inputUser = String(b.user || '').trim().toLowerCase();
      const inputPass = String(b.pass || '').trim();
      const admins = getAdmins();
      const found = admins.get(inputUser);
      if (found && found.pass === inputPass) {
        return sendJson(res, 200, { token: createToken(found.user), user: found.user });
      }
      return sendJson(res, 401, { error: 'Identifiants incorrects' });
    }

    // Vérification de session
    if (u === '/api/me' && req.method === 'GET') {
      if (!adminUser) return sendJson(res, 401, { error: 'Non connecté' });
      return sendJson(res, 200, { user: adminUser });
    }

    // Routes protégées Admin
    if (!adminUser) return sendJson(res, 401, { error: 'Non autorisé' });

    // Configuration Webhook
    if (u === '/api/settings') {
      if (req.method === 'GET') {
        const currentUrl = (loadSettings().webhook || WEBHOOK_URL || '').trim();
        return sendJson(res, 200, { webhook: currentUrl });
      }
      if (req.method === 'POST') {
        const b = await readBody(req);
        const wh = String(b.webhook || '').trim();
        if (!/^https:\/\/(discord|discordapp|canary\.discord|ptb\.discord)\.com\/api\/webhooks\/\d+\/[\w-]+/.test(wh)) {
          return sendJson(res, 400, { error: 'URL de webhook Discord invalide' });
        }
        saveSettings({ webhook: wh });
        return sendJson(res, 200, { ok: 1, webhook: wh });
      }
    }

    // Liste complète des candidatures (partagée entre tous les admins)
    if (u === '/api/apps' && req.method === 'GET') {
      const apps = loadApps().sort((a, b) => b.at - a.at);
      return sendJson(res, 200, { apps });
    }

    // Accepter ou Refuser + envoi Webhook Discord
    if (u === '/api/decide' && req.method === 'POST') {
      const b = await readBody(req);
      const d = loadApps();
      const x = d.find(i => i.id === b.id);
      if (!x || !['accepted', 'refused'].includes(b.status)) {
        return sendJson(res, 400, { error: 'Requête invalide' });
      }
      await sendDiscordWebhook(x, b.status, adminUser, b.note || '');
      x.status = b.status;
      x.decidedBy = adminUser;
      x.decidedAt = Date.now();
      if (b.note) x.note = String(b.note).trim();
      saveApps(d);
      return sendJson(res, 200, { ok: 1 });
    }

    // Supprimer une candidature
    if (req.method === 'DELETE' && u.startsWith('/api/apps/')) {
      const targetId = decodeURIComponent(u.slice('/api/apps/'.length));
      const d = loadApps();
      const next = d.filter(x => x.id !== targetId);
      saveApps(next);
      return sendJson(res, 200, { ok: 1 });
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error('[NIGHTLIFE ERROR]', e.message);
    return sendJson(res, 500, { error: e.message || 'Erreur serveur' });
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log(`NIGHTLIFE Staff App démarré sur http://0.0.0.0:${PORT}`);
});
