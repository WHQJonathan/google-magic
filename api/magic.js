// api/magic.js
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
      const body =
        typeof req.body === 'string'
          ? (req.body.trim() ? JSON.parse(req.body) : {})
          : (req.body || {});

      // 1) LINE Webhook
      if (body && Array.isArray(body.events)) {
        for (const ev of body.events) {
          if (ev.type === 'message' && ev.message && ev.message.type === 'text') {
            const converted = parseCardOrText(ev.message.text);
            if (converted) {
              await savePrediction(redis, { prediction: converted, value: converted });
              await replyLine(ev.replyToken, `✅ 已傳送給 App：${converted}`);
            }
          }
        }
        return res.status(200).json({ ok: true });
      }

      // 2) MailFX / 假 Google 網頁 / iOS 捷徑
      const skipCardParse = body.source === 'web';
      const cleanWrite = {};
      for (const [k, v] of Object.entries(body)) {
        if (k !== 'updatedAt' && k !== 'source' && v !== null && v !== undefined) {
          cleanWrite[k] = skipCardParse ? String(v) : parseCardOrText(v);
        }
      }

      const mainVal = cleanWrite.prediction ?? cleanWrite.value ?? cleanWrite.text ?? '';
      cleanWrite.prediction = mainVal;
      cleanWrite.value = mainVal;

      await savePrediction(redis, cleanWrite);
      return res.status(200).json(cleanWrite);
    }

    // 3) GET ?text= 寫入備援
    const incoming = req.query.text || req.query.q || req.query.prediction || req.query.value;
    if (incoming !== undefined && String(incoming).trim() !== '') {
      const converted = parseCardOrText(incoming);
      const data = { prediction: converted, value: converted };
      await savePrediction(redis, data);
      return res.status(200).json(data);
    }

    // 4) 一般 GET：給魔術 App 讀取
    const r = await fetch(redis.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redis.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', 'magic_latest'])
    });
    const json = await r.json();
    const parsed = json.result ? JSON.parse(json.result) : { prediction: '', value: '' };

    if (!parsed || typeof parsed !== 'object' || parsed.destination || parsed.events) {
      return res.status(200).json({ prediction: '', value: '' });
    }

    const cleanRead = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== 'updatedAt' && v !== null && v !== undefined) {
        cleanRead[k] = String(v);
      }
    }
    if (!('prediction' in cleanRead)) {
      cleanRead.prediction = cleanRead.value ?? '';
    }
    if (!('value' in cleanRead)) {
      cleanRead.value = cleanRead.prediction ?? '';
    }

    return res.status(200).json(cleanRead);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};