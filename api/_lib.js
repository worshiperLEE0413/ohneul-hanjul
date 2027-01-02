// 한 줄 큐티 알림 서버 공용 부분. 저장하는 것은 '기기 주소'와 '받을 시간'뿐이고, 묵상 글은 오지 않는다.
const crypto = require('crypto');

// Vercel에서 저장소를 연결하면 주소와 열쇠가 저절로 들어온다(앞에 다른 글자가 붙어도 찾는다)
function env(...ends) {
  for (const end of ends) {
    const k = Object.keys(process.env).find((n) => n.endsWith(end) && process.env[n]);
    if (k) return process.env[k];
  }
  return '';
}
const redisUrl = () => env('KV_REST_API_URL', 'REDIS_REST_URL');
const redisToken = () => env('KV_REST_API_TOKEN', 'REDIS_REST_TOKEN');
const qToken = () => env('QSTASH_TOKEN');
const qUrl = () => (env('QSTASH_URL') || 'https://qstash.upstash.io').replace(/\/$/, '');
const missing = () => [!redisUrl() || !redisToken() ? 'redis' : '', !qToken() ? 'qstash' : ''].filter(Boolean);

async function redis(...cmds) {
  const r = await fetch(redisUrl().replace(/\/$/, '') + '/pipeline', {
    method: 'POST', headers: { Authorization: 'Bearer ' + redisToken(), 'Content-Type': 'application/json' }, body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  const out = await r.json();
  const bad = out.find((x) => x.error);
  if (bad) throw new Error('redis ' + bad.error);
  return out.map((x) => x.result);
}

const b64 = (b) => Buffer.from(b).toString('base64url');
// 알림을 보낼 때 쓰는 열쇠는 처음 한 번 스스로 만들어 저장소에 넣어 둔다
let cache = null;
async function keys() {
  if (cache) return cache;
  let [v] = await redis(['GET', 'ohneul:keys']);
  if (!v) {
    const jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    const pub = b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
    const mine = JSON.stringify({ jwk, pub, secret: crypto.randomBytes(24).toString('hex') });
    await redis(['SET', 'ohneul:keys', mine, 'NX']);
    [v] = await redis(['GET', 'ohneul:keys']);
  }
  cache = typeof v === 'string' ? JSON.parse(v) : v;
  return cache;
}

// 애플·구글·모질라·윈도우의 알림 주소만 받는다
const HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
function goodEndpoint(s) {
  if (typeof s !== 'string' || s.length > 1200) return false;
  try { const u = new URL(s); return u.protocol === 'https:' && !u.port && HOSTS.some((h) => h.test(u.hostname)); } catch (e) { return false; }
}

const site = (req) => process.env.VERCEL_PROJECT_PRODUCTION_URL || (req && req.headers.host) || '';
// 내용 없는 신호만 보내고, 글은 폰 안의 앱이 직접 보여 준다
// Topic 머리글은 넣지 않는다: 애플은 'daily'처럼 길이가 맞지 않는 값을 400 BadWebPushTopic으로 거절한다
async function send(endpoint, k, host) {
  const head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://' + host }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: crypto.createPrivateKey({ key: k.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  const r = await fetch(endpoint, { method: 'POST', headers: { TTL: '10800', Urgency: 'high', Authorization: 'vapid t=' + head + '.' + body + '.' + b64(sig) + ', k=' + k.pub }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) console.error('push', new URL(endpoint).hostname, r.status, (await r.text().catch(() => '')).slice(0, 120));
  return r.status;
}

const idOf = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
module.exports = { crypto, redis, keys, send, goodEndpoint, missing, site, idOf, qToken, qUrl };
