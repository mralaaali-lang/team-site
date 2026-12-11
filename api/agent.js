'use strict';

/*
 * مسار الوكيل (Instinct): قراءة المهام المسندة ليه وتحديث حالتها.
 * محمي بمفتاح على السيرفر (AGENT_KEY) — مش موجود في الريبو ولا في الواجهة.
 *
 *   GET  /api/agent?assignee=instinct            كل مهام الوكيل
 *   GET  /api/agent?assignee=instinct&status=doing
 *   POST /api/agent  {"id":"t_xxx","status":"done","note":"..."}
 *   POST /api/agent  {"title":"...","status":"new","note":"..."}   (إنشاء مهمة)
 */

const store = require('../lib/store');

const AGENT_KEY = process.env.AGENT_KEY;

function send(res, status, body) {
  res.status(status);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(body));
}

function matchesAssignee(member, wanted) {
  if (!member) return false;
  const w = String(wanted || '').trim().toLowerCase();
  if (!w) return false;
  return member.id.toLowerCase() === w ||
    member.name.toLowerCase() === w ||
    (member.kind === 'assistant' && (w === 'instinct' || w === 'agent' || w === 'me'));
}

function taskView(task, state) {
  const member = state.members.filter(function (m) { return m.id === task.memberId; })[0] || null;
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    note: task.note || '',
    assignee: member ? member.name : null,
    assigneeId: member ? member.id : null,
    updated: task.updated
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (!store.hasGhToken() || !AGENT_KEY) return send(res, 500, { error: 'not_provisioned' });

  const key = String(req.headers['x-agent-key'] || '');
  if (!key || !store.safeEqual(store.sha256(key), store.sha256(AGENT_KEY))) {
    return send(res, 401, { error: 'auth_required' });
  }

  try {
    const current = await store.readState();
    if (!current.state) return send(res, 503, { error: 'not_provisioned' });
    const state = current.state;

    if (req.method === 'GET') {
      const url = new URL(req.url, 'https://local');
      const wanted = url.searchParams.get('assignee');
      const status = url.searchParams.get('status');
      let tasks = (state.tasks || []).slice();
      if (wanted) {
        const member = state.members.filter(function (m) { return matchesAssignee(m, wanted); })[0] || null;
        if (!member) return send(res, 200, { ok: true, assignee: wanted, member: null, count: 0, tasks: [] });
        tasks = tasks.filter(function (t) { return t.memberId === member.id; });
      }
      if (status) tasks = tasks.filter(function (t) { return t.status === status; });
      return send(res, 200, {
        ok: true,
        count: tasks.length,
        statuses: store.STATUSES,
        tasks: tasks.map(function (t) { return taskView(t, state); })
      });
    }

    if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = null; }
    }
    if (!body || typeof body !== 'object') return send(res, 400, { error: 'bad_body' });

    let op = 'update-task';
    if (!body.id) {
      if (!body.title) return send(res, 400, { error: 'id_or_title_required' });
      op = 'add-task';
      const instinct = state.members.filter(function (m) { return m.kind === 'assistant'; })[0];
      body.memberId = body.memberId || (instinct ? instinct.id : null);
    }

    const applied = store.applyOp(state, op, body);
    let written = await store.writeState(applied.state, current.sha);
    if (written && written.conflict) {
      const retry = await store.readState();
      if (!retry.state) throw new Error('retry_failed');
      const reapplied = store.applyOp(retry.state, op, body);
      written = await store.writeState(reapplied.state, retry.sha);
      if (written && written.conflict) return send(res, 409, { error: 'conflict' });
      return send(res, 200, { ok: true, task: taskView(reapplied.result, reapplied.state) });
    }
    return send(res, 200, { ok: true, task: taskView(applied.result, applied.state) });
  } catch (err) {
    return send(res, 400, { error: String(err && err.message ? err.message : err) });
  }
};
