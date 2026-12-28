/**
 * API Proxy: /api/prime?data=12-2026&regiao=VN&lang=en
 * Dùng CommonJS để tương thích mọi cấu hình Vercel.
 */

const UPSTREAM = 'https://www.freefiremania.com.br/paginas/ajax-loja-prime.php';

const REGIONS = new Set([
  'VN','BR','SAC','NA','US','EUROPE','RU','IND','PK',
  'BD','SG','ID','TH','TW','ME'
]);
const EDITION_RE = /^\d{1,2}-20\d{2}$/;
const TIMEOUT_MS = 15000;

async function fetchWithTimeout(url, opts, ms){
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res){
  // ---- CORS ----
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');

  if(req.method === 'OPTIONS'){
    res.status(204).end();
    return;
  }
  if(req.method !== 'GET'){
    res.status(405).json({ success:false, error:'Method Not Allowed' });
    return;
  }

  // ---- Lấy & validate query ----
  const q = req.query || {};
  const data   = typeof q.data   === 'string' ? q.data.trim()            : '';
  const regiao = typeof q.regiao === 'string' ? q.regiao.trim().toUpperCase() : '';
  const lang   = typeof q.lang   === 'string' ? q.lang.trim().toLowerCase()   : 'en';

  if(!EDITION_RE.test(data)){
    res.status(400).json({ success:false, error:'Tham số "data" không hợp lệ (MM-YYYY).' });
    return;
  }
  if(!REGIONS.has(regiao)){
    res.status(400).json({ success:false, error:'Tham số "regiao" không hợp lệ.' });
    return;
  }
  const safeLang = (lang === 'vi' || lang === 'pt' || lang === 'en') ? lang : 'en';

  // ---- Build upstream URL ----
  const upstream = new URL(UPSTREAM);
  upstream.searchParams.set('data',   data);
  upstream.searchParams.set('regiao', regiao);
  upstream.searchParams.set('lang',   safeLang);

  // ---- Header giả lập trình duyệt gọi AJAX từ chính trang nguồn ----
  const headers = {
    'Accept': 'application/json, text/javascript, */*; q=0.01',
    'Accept-Language': 'en-US,en;q=0.9,vi;q=0.8',
    'X-Requested-With': 'XMLHttpRequest',
    'Referer': 'https://www.freefiremania.com.br/',
    'Origin':  'https://www.freefiremania.com.br',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
                  'AppleWebKit/537.36 (KHTML, like Gecko) ' +
                  'Chrome/124.0.0.0 Safari/537.36',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache'
  };

  try {
    const r = await fetchWithTimeout(upstream.toString(), {
      method: 'GET',
      headers,
      redirect: 'follow'
    }, TIMEOUT_MS);

    const text = await r.text();

    if(!r.ok){
      res.status(502).json({
        success: false,
        error: `Upstream trả về HTTP ${r.status}`,
        upstreamStatus: r.status,
        preview: text.slice(0, 300)
      });
      return;
    }

    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      res.status(502).json({
        success: false,
        error: 'Upstream không trả về JSON (có thể bị chặn bot).',
        preview: text.slice(0, 300)
      });
      return;
    }

    if(!payload || payload.success !== true || typeof payload.html !== 'string'){
      res.status(502).json({
        success: false,
        error: 'Định dạng dữ liệu upstream không hợp lệ.',
        payload: { success: payload?.success, hasHtml: typeof payload?.html === 'string' }
      });
      return;
    }

    res.status(200).json({
      success: true,
      html: payload.html,
      month_name: payload.month_name,
      data,
      regiao,
      lang: safeLang,
      fetchedAt: new Date().toISOString()
    });
  } catch(err){
    const aborted = err && err.name === 'AbortError';
    res.status(aborted ? 504 : 500).json({
      success: false,
      error: aborted
        ? 'Upstream phản hồi quá lâu (timeout).'
        : 'Lỗi khi gọi upstream: ' + (err?.message || String(err))
    });
  }
};
