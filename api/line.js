// api/magic.js 與 api/line.js 皆可使用同一份程式碼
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

// 支援 3C、QD、10S、0S、AH、/3c/ 等寫法轉換成英文全名；其他文字則原文保留
function parseCardOrText(raw) {
  const text = String(raw || '').trim();
  const match = text.match(/^\/?(10|[a0-9jqk])\s*([cshd])\/?$/i);
  if (match) {
    const rank = RANK_MAP[match[1].toLowerCase()];
    const suit = SUIT_MAP[match[2].toLowerCase()];
    if (rank && suit) {
      return `${rank} of ${suit}`;
    }
  }
  return text;
}

function getRedisCreds() {
  const urlKey = Object.keys(process.env).find(
    (k) => k.endsWith('KV_REST_API_URL') || k.endsWith('REDIS_REST_URL')
  );
  const tokenKey = Object.keys(process.env).find(
    (k) => k.endsWith('KV_REST_API_TOKEN') || k.endsWith('REDIS_REST_TOKEN')
  );
  return {
    url: urlKey ? process.env[urlKey] : null,
    token: tokenKey ? process.env[tokenKey] : null
  };
}

async function savePrediction(redis, data) {
  await fetch(redis.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redis.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(['SET', 'magic_latest', JSON.stringify(data)])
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
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const redis = getRedisCreds();
  if (!redis.url || !redis.token) {
    return res.status(500).json({ error: '尚未連結 Upstash Redis 資料庫' });
  }

  try {
    if (req.method === 'POST' || req.method === 'PUT') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

      // ★ 偵測到是 LINE Webhook 傳來的訊息
      if (body && Array.isArray(body.events)) {
        for (const ev of body.events) {
          if (ev.type === 'message' && ev.message && ev.message.type === 'text') {
            const converted = parseCardOrText(ev.message.text);
            if (converted) {
              await savePrediction(redis, { prediction: converted });
              await replyLine(ev.replyToken, `✅ 已傳送給 App：${converted}`);
            }
          }
        }
        return res.status(200).json({ ok: true });
      }

      // ★ 由假 Google 網頁傳來的資料
      const cleanWrite = {};
      for (const [k, v] of Object.entries(body)) {
        if (k !== 'updatedAt' && v !== null && v !== undefined) {
          cleanWrite[k] = String(v);
        }
      }
      if (Object.keys(cleanWrite).length === 0) {
        cleanWrite.prediction = '';
      }

      await savePrediction(redis, cleanWrite);
      return res.status(200).json(cleanWrite);
    }

    // ★ GET：給你的魔術 App 讀取最新結果
    const r = await fetch(redis.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redis.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', 'magic_latest'])
    });
    const json = await r.json();
    const parsed = json.result ? JSON.parse(json.result) : { prediction: '' };

    // 如果資料庫裡還留著舊的 destination/events 錯誤資料，直接忽略
    if (parsed.destination || parsed.events) {
      return res.status(200).json({ prediction: '' });
    }

    const cleanRead = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== 'updatedAt' && v !== null && v !== undefined) {
        cleanRead[k] = String(v);
      }
    }
    if (Object.keys(cleanRead).length === 0) {
      cleanRead.prediction = '';
    }

    return res.status(200).json(cleanRead);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};