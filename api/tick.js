// 30분마다 깨어나, 지금 시간을 고른 기기들에 알림을 보낸다
const L = require('./_lib.js');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (L.missing().length) return res.status(503).json({ ready: false });
  try {
    const k = await L.keys(), a = Buffer.from(String(req.headers.authorization || '')), w = Buffer.from('Bearer ' + k.secret);
    if (a.length !== w.length || !L.crypto.timingSafeEqual(a, w)) return res.status(401).json({ error: 'auth' });
    const at = new Date(Math.round(Date.now() / 18e5) * 18e5), slot = at.getUTCHours() * 60 + at.getUTCMinutes(), key = 'ohneul:slot:' + slot;
    // 같은 시간에 두 번 불려도 한 번만 보낸다
    const [first] = await L.redis(['SET', 'ohneul:done:' + at.toISOString().slice(0, 16), '1', 'NX', 'EX', '3600']);
    if (!first) return res.status(200).json({ ok: true, again: true });
    const [flat] = await L.redis(['HGETALL', key]), list = [];
    for (let i = 0; i < (flat || []).length; i += 2) list.push([flat[i], flat[i + 1]]);
    let sent = 0, gone = [], fail = 0;
    for (let i = 0; i < list.length; i += 40) {
      await Promise.all(list.slice(i, i + 40).map(async ([id, ep]) => {
        try {
          let s = await L.send(ep, k, L.site(req));
          if (s === 429 || s >= 500) s = await L.send(ep, k, L.site(req));
          if (s === 404 || s === 410) gone.push(id); else if (s < 300) sent++; else fail++;
        } catch (e) { fail++; }
      }));
    }
    const cmds = [['SET', 'ohneul:last', at.toISOString()]];
    if (gone.length) cmds.push(['HDEL', key, ...gone], ['HDEL', 'ohneul:subs', ...gone]);
    await L.redis(...cmds);
    console.log('tick', at.toISOString(), { sent, gone: gone.length, fail });
    return res.status(200).json({ ok: true, sent, gone: gone.length, fail });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'server' });
  }
};
