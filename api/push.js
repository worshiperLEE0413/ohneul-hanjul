// 앱이 부르는 곳: 준비됐는지 묻기(GET), 알림 켜기·시간 바꾸기(POST), 끄기(DELETE)
const L = require('./_lib.js');
const MAX = 3000;

// 30분마다 /api/tick을 깨우는 예약을 하나만 만들어 둔다(같은 이름이라 여러 번 불러도 하나)
async function ensureClock(req, k) {
  const host = L.site(req), [was] = await L.redis(['GET', 'ohneul:clock']);
  if (was === host) return;
  const r = await fetch(L.qUrl() + '/v2/schedules/https://' + host + '/api/tick', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + L.qToken(), 'Upstash-Cron': '*/30 * * * *', 'Upstash-Schedule-Id': 'ohneul-tick', 'Upstash-Retries': '2', 'Upstash-Forward-Authorization': 'Bearer ' + k.secret },
  });
  if (!r.ok) throw new Error('qstash ' + r.status);
  await L.redis(['SET', 'ohneul:clock', host]);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const miss = L.missing();
  if (miss.length) return res.status(503).json({ ready: false, missing: miss });
  try {
    const k = await L.keys();
    if (req.method === 'GET') {
      const [last] = await L.redis(['GET', 'ohneul:last']);
      return res.status(200).json({ ready: true, key: k.pub, last: last || null });
    }
    const o = req.headers.origin;
    if (o && new URL(o).host !== req.headers.host) return res.status(403).json({ error: 'origin' });
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (!L.goodEndpoint(b.endpoint)) return res.status(400).json({ error: 'endpoint' });
    const id = L.idOf(b.endpoint), [old] = await L.redis(['HGET', 'ohneul:subs', id]);

    if (req.method === 'DELETE') {
      if (old !== null) await L.redis(['HDEL', 'ohneul:slot:' + old, id], ['HDEL', 'ohneul:subs', id]);
      return res.status(200).json({ ok: true });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

    const m = /^([01]\d|2[0-3]):(00|30)$/.exec(b.at || ''), off = Number(b.off);
    if (!m || !Number.isInteger(off) || Math.abs(off) > 840) return res.status(400).json({ error: 'time' });
    // 폰의 시간을 세계 표준시의 '몇 분째'로 바꾸어 30분 칸에 넣는다
    const slot = Math.round((((+m[1] * 60 + +m[2] + off) % 1440) + 1440) % 1440 / 30) * 30 % 1440;
    if (old === null) { const [n] = await L.redis(['HLEN', 'ohneul:subs']); if (n >= MAX) return res.status(507).json({ error: 'full' }); }
    await ensureClock(req, k);
    const cmds = [['HSET', 'ohneul:slot:' + slot, id, b.endpoint], ['HSET', 'ohneul:subs', id, String(slot)]];
    if (old !== null && String(old) !== String(slot)) cmds.unshift(['HDEL', 'ohneul:slot:' + old, id]);
    await L.redis(...cmds);
    let test = null;
    if (b.test) test = await L.send(b.endpoint, k, L.site(req));
    return res.status(200).json({ ok: true, test });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String(e.message || e).slice(0, 80) });
  }
};
