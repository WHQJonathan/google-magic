// api/magic.js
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