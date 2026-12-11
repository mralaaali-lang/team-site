'use strict';

const crypto = require('crypto');

const REPO = process.env.GH_DATA_REPO || 'mralaaali-lang/team-site-data';
const BRANCH = process.env.GH_DATA_BRANCH || 'main';
const FILE_PATH = 'data/state.json';
const TOKEN = process.env.GH_TOKEN;
const STATUSES = ['new', 'doing', 'waiting', 'done'];

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function newId(prefix) {
  return prefix + '_' + crypto.randomBytes(5).toString('hex');
}

function seedState() {
  const now = new Date().toISOString();
  return {
    team: { name: 'فريق علاء', tagline: 'فريق واحد، وكل شغلة ليها صاحب' },
    settings: { pinHash: null },
    members: [
      {
        id: 'm_owner',
        name: 'علاء علي',
        role: 'المالك وصاحب القرار',
        dept: 'الإدارة',
        bio: 'صاحب الفريق. بيحدد الشغل، بيراجع النتايج، وبيرقّي ويضيف أعضاء التيم.',
        rank: 'owner',
        kind: 'human',
        joined: now
      },
      {
        id: 'm_instinct',
        name: 'Instinct',
        role: 'مساعد ذكي — تنفيذ ومتابعة',
        dept: 'التنفيذ',
        bio: 'المساعد الحقيقي في الفريق: بيستلم المهام، بينفّذها فعليًا (مواقع، فيديو، صفحات، بحث)، وبيرجّع النتيجة ويحدّث الحالة.',
        rank: 'member',
        kind: 'assistant',
        joined: now
      },
      {
        id: 'm_mayar',
        name: 'ميار',
        role: 'مساعدة تنسيق وتنظيم',
        dept: 'التنسيق',
        bio: 'بتنظّم النقاشات في جروب التليجرام، بتلخّص أهم النقاط، وبتجهّز استطلاعات الرأي. شغلها في الجروب، وكارتاها هنا للتعريف.',
        rank: 'member',
        kind: 'human',
        joined: now
      }
    ],
    tasks: [
      {
        id: 't_shorts',
        title: 'نشر الشورتس الخمسة من حلقة «يوم محمود»',
        memberId: 'm_instinct',
        status: 'waiting',
        note: 'الخمسة جاهزين (٢١-٢٥ ثانية، ١٠٨٠×١٩٢٠). مستنيين قرار النشر.',
        updated: now
      },
      {
        id: 't_facebook',
        title: 'استكمال بيانات صفحة «طفلي يكبر معاك»',
        memberId: 'm_instinct',
        status: 'doing',
        note: 'البيانات وصلت ٥٣٪. فاضل العنوان والمواعيد وزر الواتساب.',
        updated: now
      },
      {
        id: 't_episode',
        title: 'حلقة «يوم محمود» الطويلة على يوتيوب',
        memberId: 'm_instinct',
        status: 'done',
        note: 'نزلت ٢:٤٦ ص، ٣:٠١ دقيقة.',
        updated: now
      },
      {
        id: 't_experiment',
        title: 'تجربة «شورت واحد في اليوم»',
        memberId: 'm_owner',
        status: 'new',
        note: 'بدل ٤ شورتس في يوم واحد.',
        updated: now
      }
    ]
  };
}

function publicState(state) {
  const copy = JSON.parse(JSON.stringify(state));
  const hasPin = !!(copy.settings && copy.settings.pinHash);
  if (copy.settings) delete copy.settings.pinHash;
  return { state: copy, hasPin: hasPin };
}

function ghHeaders() {
  return {
    Authorization: 'Bearer ' + TOKEN,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'alaa-team-site'
  };
}

async function readState() {
  const url = 'https://api.github.com/repos/' + REPO + '/contents/' + FILE_PATH + '?ref=' + encodeURIComponent(BRANCH);
  const res = await fetch(url, { headers: ghHeaders(), cache: 'no-store' });
  if (res.status === 404) return { state: null, sha: null };
  if (!res.ok) throw new Error('gh_read_' + res.status);
  const body = await res.json();
  const text = Buffer.from(body.content || '', 'base64').toString('utf8');
  return { state: JSON.parse(text), sha: body.sha };
}

async function writeState(state, sha) {
  const url = 'https://api.github.com/repos/' + REPO + '/contents/' + FILE_PATH;
  const payload = {
    message: 'state update ' + new Date().toISOString(),
    content: Buffer.from(JSON.stringify(state, null, 2), 'utf8').toString('base64'),
    branch: BRANCH
  };
  if (sha) payload.sha = sha;
  const res = await fetch(url, {
    method: 'PUT',
    headers: Object.assign({ 'Content-Type': 'application/json' }, ghHeaders()),
    body: JSON.stringify(payload)
  });
  if (res.status === 409 || res.status === 422) return { conflict: true };
  if (!res.ok) {
    const detail = await res.text();
    throw new Error('gh_write_' + res.status + ':' + detail.slice(0, 120));
  }
  return res.json();
}

async function loadOrSeed() {
  const current = await readState();
  if (current.state) return current;
  const seeded = seedState();
  await writeState(seeded, null);
  return { state: seeded, sha: null };
}

function clean(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max || 120);
}

function applyOp(state, op, payload) {
  const now = new Date().toISOString();
  const p = payload || {};
  state.members = Array.isArray(state.members) ? state.members : [];
  state.tasks = Array.isArray(state.tasks) ? state.tasks : [];
  state.settings = state.settings || {};

  function findMember(id) {
    return state.members.filter(function (m) { return m.id === id; })[0];
  }

  switch (op) {
    case 'add-member': {
      if (state.members.length >= 60) throw new Error('team_full');
      const name = clean(p.name, 60);
      if (!name) throw new Error('name_required');
      const member = {
        id: newId('m'),
        name: name,
        role: clean(p.role, 60),
        dept: clean(p.dept, 40),
        bio: clean(p.bio, 240),
        rank: 'member',
        kind: 'human',
        joined: now
      };
      state.members.push(member);
      return { state: state, result: member };
    }
    case 'update-member': {
      const m = findMember(p.id);
      if (!m) throw new Error('member_not_found');
      if (p.name !== undefined) {
        const name = clean(p.name, 60);
        if (!name) throw new Error('name_required');
        m.name = name;
      }
      if (p.role !== undefined) m.role = clean(p.role, 60);
      if (p.dept !== undefined) m.dept = clean(p.dept, 40);
      if (p.bio !== undefined) m.bio = clean(p.bio, 240);
      return { state: state, result: m };
    }
    case 'delete-member': {
      const m = findMember(p.id);
      if (!m) throw new Error('member_not_found');
      if (m.rank === 'owner' || m.kind === 'owner') throw new Error('owner_locked');
      state.members = state.members.filter(function (x) { return x.id !== m.id; });
      state.tasks.forEach(function (t) { if (t.memberId === m.id) t.memberId = null; });
      return { state: state, result: { id: m.id } };
    }
    case 'set-rank': {
      const m = findMember(p.id);
      if (!m) throw new Error('member_not_found');
      if (m.rank === 'owner' || m.kind === 'owner') throw new Error('owner_locked');
      const rank = p.rank === 'manager' ? 'manager' : 'member';
      m.rank = rank;
      return { state: state, result: m };
    }
    case 'add-task': {
      if (state.tasks.length >= 300) throw new Error('tasks_full');
      const title = clean(p.title, 120);
      if (!title) throw new Error('title_required');
      const task = {
        id: newId('t'),
        title: title,
        memberId: findMember(p.memberId) ? p.memberId : null,
        status: STATUSES.indexOf(p.status) >= 0 ? p.status : 'new',
        note: clean(p.note, 240),
        updated: now
      };
      state.tasks.unshift(task);
      return { state: state, result: task };
    }
    case 'update-task': {
      const t = state.tasks.filter(function (x) { return x.id === p.id; })[0];
      if (!t) throw new Error('task_not_found');
      if (p.title !== undefined) {
        const title = clean(p.title, 120);
        if (!title) throw new Error('title_required');
        t.title = title;
      }
      if (p.memberId !== undefined) t.memberId = findMember(p.memberId) ? p.memberId : null;
      if (p.status !== undefined && STATUSES.indexOf(p.status) >= 0) t.status = p.status;
      if (p.note !== undefined) t.note = clean(p.note, 240);
      t.updated = now;
      return { state: state, result: t };
    }
    case 'delete-task': {
      const t = state.tasks.filter(function (x) { return x.id === p.id; })[0];
      if (!t) throw new Error('task_not_found');
      state.tasks = state.tasks.filter(function (x) { return x.id !== t.id; });
      return { state: state, result: { id: t.id } };
    }
    default:
      throw new Error('unknown_op');
  }
}

function send(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (!TOKEN) return send(res, 500, { error: 'missing_token' });

  try {
    if (req.method === 'GET') {
      const current = await loadOrSeed();
      return send(res, 200, publicState(current.state));
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = null; }
    }
    if (!body || !body.op) return send(res, 400, { error: 'bad_body' });

    const op = String(body.op);
    const payload = body.payload || {};
    const pinHeader = String(req.headers['x-team-pin'] || '');

    let current = await loadOrSeed();
    let state = current.state;

    if (op === 'set-pin') {
      if (state.settings && state.settings.pinHash) return send(res, 403, { error: 'pin_already_set' });
      const pin = clean(payload.pin, 32);
      if (pin.length < 4) return send(res, 400, { error: 'weak_pin' });
      state.settings = state.settings || {};
      state.settings.pinHash = sha256(pin);
      await writeState(state, current.sha);
      return send(res, 200, Object.assign({ ok: true }, publicState(state)));
    }

    const pinHash = state.settings && state.settings.pinHash;
    if (!pinHash) return send(res, 403, { error: 'pin_required' });
    if (!pinHeader || sha256(pinHeader) !== pinHash) return send(res, 403, { error: 'bad_pin' });

    if (op === 'verify') return send(res, 200, Object.assign({ ok: true }, publicState(state)));

    const applied = applyOp(state, op, payload);

    let written = await writeState(applied.state, current.sha);
    if (written && written.conflict) {
      const retry = await readState();
      if (!retry.state) throw new Error('retry_failed');
      const reapplied = applyOp(retry.state, op, payload);
      written = await writeState(reapplied.state, retry.sha);
      if (written && written.conflict) return send(res, 409, { error: 'conflict' });
      return send(res, 200, Object.assign({ ok: true, result: reapplied.result }, publicState(reapplied.state)));
    }

    return send(res, 200, Object.assign({ ok: true, result: applied.result }, publicState(applied.state)));
  } catch (err) {
    return send(res, 400, { error: String(err && err.message ? err.message : err) });
  }
};
