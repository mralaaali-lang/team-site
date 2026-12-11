'use strict';

const store = require('../lib/store');

const DATA_TOKEN = process.env.DATA_TOKEN;

function send(res, status, body) {
  res.status(status);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(body));
}

const attempts = new Map();
function throttled(key) {
  const now = Date.now();
  const row = attempts.get(key) || { count: 0, reset: now + 60000 };
  if (now > row.reset) { row.count = 0; row.reset = now + 60000; }
  row.count += 1;
  attempts.set(key, row);
  if (attempts.size > 500) attempts.clear();
  return row.count > 12;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (!store.hasGhToken() || !DATA_TOKEN) return send(res, 500, { error: 'not_provisioned' });

  const authHeader = String(req.headers.authorization || '');
  const bearer = /^Bearer\s+(.+)$/i.exec(authHeader);
  const authed = !!bearer && store.safeEqual(store.sha256(bearer[1]), store.sha256(DATA_TOKEN));

  try {
    if (req.method === 'GET') {
      if (!authed) return send(res, 401, { error: 'auth_required' });
      const current = await store.readState();
      if (!current.state) return send(res, 503, { error: 'not_provisioned' });
      return send(res, 200, store.publicState(current.state));
    }

    if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = null; }
    }
    if (!body || !body.op) return send(res, 400, { error: 'bad_body' });

    const op = String(body.op);
    const payload = body.payload || {};

    const current = await store.readState();
    if (!current.state) return send(res, 503, { error: 'not_provisioned' });
    const state = current.state;
    const pinHash = state.settings && state.settings.pinHash;
    if (!pinHash) return send(res, 503, { error: 'not_provisioned' });

    if (op === 'unlock') {
      const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || 'local');
      if (throttled(ip)) return send(res, 429, { error: 'too_many_attempts' });
      const pin = store.clean(payload.pin, 32);
      if (!pin || !store.safeEqual(store.sha256(pin), pinHash)) return send(res, 401, { error: 'bad_pin' });
      return send(res, 200, Object.assign({ ok: true, token: DATA_TOKEN }, store.publicState(state)));
    }

    if (!authed) return send(res, 401, { error: 'auth_required' });

    if (op === 'set-pin') {
      const pin = store.clean(payload.pin, 32);
      const currentPin = store.clean(payload.current, 32);
      if (!store.safeEqual(store.sha256(currentPin), pinHash)) return send(res, 403, { error: 'bad_pin' });
      if (pin.length < 4) return send(res, 400, { error: 'weak_pin' });
      state.settings.pinHash = store.sha256(pin);
      state.settings.pinChangedAt = new Date().toISOString();
      await store.writeState(state, current.sha);
      return send(res, 200, Object.assign({ ok: true }, store.publicState(state)));
    }

    const applied = store.applyOp(state, op, payload);
    let written = await store.writeState(applied.state, current.sha);
    if (written && written.conflict) {
      const retry = await store.readState();
      if (!retry.state) throw new Error('retry_failed');
      const reapplied = store.applyOp(retry.state, op, payload);
      written = await store.writeState(reapplied.state, retry.sha);
      if (written && written.conflict) return send(res, 409, { error: 'conflict' });
      return send(res, 200, Object.assign({ ok: true, result: reapplied.result }, store.publicState(reapplied.state)));
    }
    return send(res, 200, Object.assign({ ok: true, result: applied.result }, store.publicState(applied.state)));
  } catch (err) {
    return send(res, 400, { error: String(err && err.message ? err.message : err) });
  }
};
