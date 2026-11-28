// api/line.js
const RANK_MAP = {
  a: 'ace', '1': 'ace',
  '2': '2', '3': '3', '4': '4', '5': '5',
  '6': '6', '7': '7', '8': '8', '9': '9',
  '0': '10', '10': '10',
  j: 'jack', q: 'queen', k: 'king'
};

const SUIT_MAP = {
  c: 'clubs',
  s: 'spades',
  h: 'hearts',
  d: 'diamonds'
};

// 智慧轉換：在 LINE 傳 "3c"、"/3c/"、"0s" 會自動轉成 "3 of clubs"；
// 若傳任意其他文字（例如 "台北101"、"王小明"）則會原文送給 App！
function parseLineText(raw) {
  const text = (raw || '').trim();
  const match = text.match(/^\/?(10|[a0-9jqk])([cshd])\/?$/i);
  if (match) {
    const rank = RANK_MAP[match[1].toLowerCase()];
    const suit = SUIT_MAP[match[2].toLowerCase()];
    if (rank && suit) {
      return `${rank} of ${suit}`;
    }
  }
  return text;
}

async function saveToDatabase(value) {
  const payload = { prediction: String(value) };

  // 方式 A：若你有在 Vercel 環境變數設 FIREBASE_URL（例如 https://xxx.firebaseio.com/magic.json）
  if (process.env.FIREBASE_URL) {
    await fetch(process.env.FIREBASE_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return;
  }

  // 方式 B：使用與 api/magic.js 相同的 Upstash Redis
  const urlKey = Object.keys(process.env).find(
    (k) => k.endsWith('KV_REST_API_URL') || k.endsWith('REDIS_REST_URL')
  );
  const tokenKey = Object.keys(process.env).find(
    (k) => k.endsWith('KV_REST_API_TOKEN') || k.endsWith('REDIS_REST_TOKEN')
  );
  const REDIS_URL = urlKey ? process.env[urlKey] : null;
  const REDIS_TOKEN = tokenKey ? process.env[tokenKey] : null;

  if (!REDIS_URL || !REDIS_TOKEN) {
    throw new Error('尚未設定資料庫環境變數');
  }

  await fetch(REDIS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(['SET', 'magic_latest', JSON.stringify(payload)])
  });
}

async function replyLine(replyToken, text) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token || !replyToken) return;

  await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: 'text', text }]
    })
  }).catch(() => {});
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('LINE Webhook is ready');
  }

  // （選配防呆）若在 Vercel 設定了 LINE_WEBHOOK_KEY，網址後面必須帶 ?key=密碼
  if (process.env.LINE_WEBHOOK_KEY && req.query.key !== process.env.LINE_WEBHOOK_KEY) {
    return res.status(403).json({ error: 'Invalid key' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const events = Array.isArray(body.events) ? body.events : [];

    for (const event of events) {
      if (event.type === 'message' && event.message && event.message.type === 'text') {
        const finalValue = parseLineText(event.message.text);
        if (finalValue) {
          await saveToDatabase(finalValue);
          await replyLine(event.replyToken, `✅ 已傳送給 App：${finalValue}`);
        }
      }
    }

    // LINE 規定必須回傳 200 OK
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message });
  }
};// api/magic.js
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // 自動尋找 Vercel 注入的 Redis URL 與 Token（不管前面有沒有自訂前綴）
  const urlKey = Object.keys(process.env).find(
    (k) => k.endsWith('KV_REST_API_URL') || k.endsWith('REDIS_REST_URL')
  );
  const tokenKey = Object.keys(process.env).find(
    (k) => k.endsWith('KV_REST_API_TOKEN') || k.endsWith('REDIS_REST_TOKEN')
  );

  const REDIS_URL = urlKey ? process.env[urlKey] : null;
  const REDIS_TOKEN = tokenKey ? process.env[tokenKey] : null;

  if (!REDIS_URL || !REDIS_TOKEN) {
    return res.status(500).json({ error: '尚未連結 Upstash Redis 資料庫' });
  }

  try {
    if (req.method === 'POST' || req.method === 'PUT') {
      const data = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      await fetch(REDIS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${REDIS_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(['SET', 'magic_latest', JSON.stringify(data)])
      });
      return res.status(200).json(data);
    }

    const r = await fetch(REDIS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', 'magic_latest'])
    });
    const json = await r.json();
    const parsed = json.result ? JSON.parse(json.result) : { prediction: '' };

    // 過濾成純字串物件，確保 iOS App 解析 100% 不會報格式錯誤
    const clean = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== 'updatedAt' && v !== null && v !== undefined) {
        clean[k] = String(v);
      }
    }
    if (Object.keys(clean).length === 0) {
      clean.prediction = '';
    }

    return res.status(200).json(clean);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};