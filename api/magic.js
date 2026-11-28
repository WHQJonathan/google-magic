// api/magic.js
module.exports = async function handler(req, res) {
  // 允許跨域並禁止快取（確保 App 每次都抓到最新一張牌）
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // 讀取 Vercel 自動注入的 Upstash Redis 環境變數
  const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!REDIS_URL || !REDIS_TOKEN) {
    return res.status(500).json({ error: '尚未連結 Upstash Redis 資料庫' });
  }

  try {
    // 寫入撲克牌（由你的 Google 魔術網頁呼叫）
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

    // 讀取撲克牌（由你的魔術 App 呼叫）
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

    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};