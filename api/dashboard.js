'use strict';

/*
 * داشبورد الموقع: بيقرا board-snapshot.json اللي وكيل لوحة المكتب بيكتبه في ريبو البيانات.
 * محمي بنفس توكن الموقع — مش عام.
 */

const store = require('../lib/store');

const DATA_TOKEN = process.env.DATA_TOKEN;

function send(res, status, body) {
  res.status(status);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (!store.hasGhToken() || !DATA_TOKEN) return send(res, 500, { error: 'not_provisioned' });
  if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' });

  const authHeader = String(req.headers.authorization || '');
  const bearer = /^Bearer\s+(.+)$/i.exec(authHeader);
  const authed = !!bearer && store.safeEqual(store.sha256(bearer[1]), store.sha256(DATA_TOKEN));
  if (!authed) return send(res, 401, { error: 'auth_required' });

  try {
    const snapshot = await store.readSnapshot();
    return send(res, 200, { ok: true, snapshot: snapshot });
  } catch (err) {
    return send(res, 400, { error: String(err && err.message ? err.message : err) });
  }
};
