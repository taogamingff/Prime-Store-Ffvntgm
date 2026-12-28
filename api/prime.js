/**
 * Vercel Serverless Function: /api/prime?data=12-2026&regiao=VN&lang=en
 * Proxy phía máy chủ để trình duyệt không bị CORS khi gọi Free Fire Mania.
 */
const UPSTREAM = 'https://www.freefiremania.com.br/paginas/ajax-loja-prime.php';
const REGIONS = new Set(['VN','BR','SAC','NA','US','EUROPE','RU','IND','PK','BD','SG','ID','TH','TW','ME']);
const EDITION_RE = /^\d{1,2}-20\d{2}$/;
const TIMEOUT_MS = 20000;
const REGION_LANGUAGE = {
  VN: 'vi',
  BR: 'pt',
  SAC: 'pt',
  NA: 'en', US: 'en', EUROPE: 'en', RU: 'en', IND: 'en',
  PK: 'en', BD: 'en', SG: 'en', ID: 'en', TH: 'en', TW: 'en', ME: 'en'
};

async function fetchWithTimeout(url, options, ms){
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await fetch(url, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

module.exports = async function handler(req, res){
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');

  if(req.method === 'OPTIONS') return res.status(204).end();
  if(req.method !== 'GET') return res.status(405).json({success:false,error:'Method Not Allowed'});

  const q = req.query || {};
  const data = typeof q.data === 'string' ? q.data.trim() : '';
  const regiao = typeof q.regiao === 'string' ? q.regiao.trim().toUpperCase() : '';
  const requestedLang = typeof q.lang === 'string' ? q.lang.trim().toLowerCase() : '';
  if(!EDITION_RE.test(data)) return res.status(400).json({success:false,error:'Tham số data không hợp lệ (MM-YYYY).'});
  if(!REGIONS.has(regiao)) return res.status(400).json({success:false,error:'Tham số regiao không hợp lệ.'});
  // Ngôn ngữ được quyết định từ máy chủ để tránh giao diện và dữ liệu lệch ngôn ngữ.\n  const safeLang = REGION_LANGUAGE[regiao] || 'en';

  const url = new URL(UPSTREAM);
  url.searchParams.set('data', data);
  url.searchParams.set('regiao', regiao);
  url.searchParams.set('lang', safeLang);

  try{
    const upstreamResponse = await fetchWithTimeout(url.toString(), {
      method: 'GET', redirect: 'follow',
      headers: {
        'Accept': 'application/json, text/javascript, text/html, */*; q=0.01',
        'Accept-Language': safeLang === 'vi' ? 'vi-VN,vi;q=0.9,en;q=0.7' : safeLang === 'pt' ? 'pt-BR,pt;q=0.9,en;q=0.7' : 'en-US,en;q=0.9',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': 'https://www.freefiremania.com.br/',
        'Origin': 'https://www.freefiremania.com.br',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      }
    }, TIMEOUT_MS);

    const body = await upstreamResponse.text();
    if(!upstreamResponse.ok){
      return res.status(502).json({success:false,error:`Free Fire Mania trả về HTTP ${upstreamResponse.status}.`,preview:body.slice(0,500)});
    }

    // Endpoint hiện thường trả JSON {success:true, html:"..."}; vẫn hỗ trợ HTML thô
    // để tránh lỗi nếu phía nguồn đổi Content-Type hoặc cách đóng gói phản hồi.
    let payload = null;
    try { payload = JSON.parse(body); } catch {}
    let html = '';
    let monthName = '';
    if(typeof payload === 'string') html = payload;
    else if(payload && typeof payload === 'object'){
      html = typeof payload.html === 'string' ? payload.html :
             typeof payload.content === 'string' ? payload.content :
             typeof payload.data === 'string' ? payload.data : '';
      monthName = payload.month_name || '';
    }else if(/<([a-z][\s\S]*?)>/i.test(body)) html = body;

    if(!html){
      return res.status(502).json({success:false,error:'Nguồn dữ liệu không trả về HTML vật phẩm hợp lệ.',preview:body.slice(0,500)});
    }
    return res.status(200).json({success:true,html,month_name:monthName,data,regiao,lang:safeLang,fetchedAt:new Date().toISOString()});
  }catch(error){
    const timeout = error?.name === 'AbortError';
    return res.status(timeout ? 504 : 502).json({success:false,error:timeout ? 'Nguồn Free Fire Mania phản hồi quá lâu (timeout).' : `Không gọi được nguồn dữ liệu: ${error?.message || String(error)}`});
  }
};
