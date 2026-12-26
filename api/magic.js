// api/magic.js
const RANK_MAP = {
  a: 'ace', '1': 'ace', ace: 'ace', one: 'ace', 一: 'ace', 幺: 'ace', 尖: 'ace', 艾斯: 'ace',
  '2': '2', two: '2', 二: '2', 兩: '2', 两: '2',
  '3': '3', three: '3', 三: '3',
  '4': '4', four: '4', 四: '4',
  '5': '5', five: '5', 五: '5',
  '6': '6', six: '6', 六: '6',
  '7': '7', seven: '7', 七: '7',
  '8': '8', eight: '8', 八: '8',
  '9': '9', nine: '9', 九: '9',
  '0': '10', '10': '10', t: '10', ten: '10', 十: '10',
  j: 'jack', '11': 'jack', jack: 'jack', 傑克: 'jack', 杰克: 'jack', 勾: 'jack', 鉤: 'jack', 钩: 'jack',
  q: 'queen', '12': 'queen', queen: 'queen', 皇后: 'queen', 女皇: 'queen', 圈: 'queen', 皮蛋: 'queen',
  k: 'king', '13': 'king', king: 'king', 老k: 'king', 國王: 'king', 国王: 'king'
};

const SUIT_MAP = {
  c: 'clubs',
  s: 'spades',
  h: 'hearts',
  d: 'diamonds'
};

function resolveRank(token) {
  const key = String(token || '').trim().toLowerCase().replace(/\s+/g, '');
  return RANK_MAP[key] || '';
}

function resolveSuit(word) {
  const w = String(word || '').trim().toLowerCase();
  if (/^(hearts?|♥|紅心|红心|紅桃|红桃|愛心|爱心|桃心|h)$/i.test(w)) return 'hearts';
  if (/^(spades?|♠|黑桃|葵扇|黑心|s)$/i.test(w)) return 'spades';
  if (/^(clubs?|♣|梅花|草花|三葉草|三叶草|c)$/i.test(w)) return 'clubs';
  if (/^(diamonds?|♦|方塊|方块|方片|菱形|磚塊|砖块|階磚|阶砖|d)$/i.test(w)) return 'diamonds';
  return '';
}

function parseCardOrText(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';

  // 1) 保留原本精簡短碼格式（例如 qs, 10h, 0s, /3d/）
  const shortMatch = text.match(/^\/?(10|[a0-9jqk])\s*([cshd])\/?$/i);
  if (shortMatch) {
    const rank = RANK_MAP[shortMatch[1].toLowerCase()];
    const suit = SUIT_MAP[shortMatch[2].toLowerCase()];
    if (rank && suit) {
      return `${rank} of ${suit}`;
    }
  }

  // 2) 解析中英文口語或整句話（取最後出現的那張牌）
  const suitPat = '(?:hearts?|spades?|clubs?|diamonds?|♥|♠|♣|♦|紅心|红心|紅桃|红桃|愛心|爱心|桃心|黑桃|葵扇|黑心|梅花|草花|三葉草|三叶草|方塊|方块|方片|菱形|磚塊|砖块|階磚|阶砖)';
  const rankEnPat = '\\b(?:10|11|12|13|ace|one|two|three|four|five|six|seven|eight|nine|ten|jack|queen|king|[1-9ajqkt])\\b';
  const rankZhPat = '(?:老\\s*k\\b|十|一|幺|二|兩|两|三|四|五|六|七|八|九|傑克|杰克|勾|鉤|钩|皇后|女皇|圈|皮蛋|國王|国王|艾斯|尖)';
  const rankPat = `(?:${rankEnPat}|${rankZhPat})`;
  const fillerPat = '(?:\\s*(?:of|的|號|号|點|点|那張|那张|是)?\\s*)';

  const comboRegex = new RegExp(
    `(?:(\\bjoker\\b|鬼牌|小丑|大王|小王)|(${suitPat})${fillerPat}(${rankPat})|(${rankPat})${fillerPat}(${suitPat})|\\b(10|[a0-9jqk])([cshd])\\b)`,
    'gi'
  );

  let lastCard = '';
  let m;
  while ((m = comboRegex.exec(text)) !== null) {
    if (m[1]) {
      lastCard = 'joker';
    } else if (m[2] && m[3]) {
      const suit = resolveSuit(m[2]);
      const rank = resolveRank(m[3]);
      if (suit && rank) lastCard = `${rank} of ${suit}`;
    } else if (m[4] && m[5]) {
      const rank = resolveRank(m[4]);
      const suit = resolveSuit(m[5]);
      if (suit && rank) lastCard = `${rank} of ${suit}`;
    } else if (m[6] && m[7]) {
      const rank = RANK_MAP[m[6].toLowerCase()];
      const suit = SUIT_MAP[m[7].toLowerCase()];
      if (suit && rank) lastCard = `${rank} of ${suit}`;
    }
  }

  if (lastCard) return lastCard;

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
