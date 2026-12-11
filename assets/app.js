(function () {
  'use strict';

  var API = '/api/state';
  var TOKEN_KEY = 'alaaTeamToken';
  var token = null;
  var state = null;
  var busy = false;

  var STATUSES = [
    { id: 'new', label: 'جديد', color: 'var(--new)' },
    { id: 'doing', label: 'شغال عليه', color: 'var(--doing)' },
    { id: 'waiting', label: 'مستني', color: 'var(--waiting)' },
    { id: 'done', label: 'خلص', color: 'var(--done)' }
  ];
  var PALETTE = ['blue', 'green', 'rose', 'violet', 'gray', 'gold'];

  var $ = function (sel, root) { return (root || document).querySelector(sel); };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(message, isError) {
    var el = $('#toast');
    el.textContent = message;
    el.className = 'toast show' + (isError ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '؟';
    if (parts.length === 1) return parts[0].slice(0, 2);
    return parts[0][0] + parts[1][0];
  }

  function colorFor(member, index) {
    if (member.kind === 'assistant') return 'gold';
    if (member.rank === 'owner') return 'gold';
    return PALETTE[index % PALETTE.length];
  }

  function rankLabel(rank) {
    if (rank === 'owner') return { text: 'مالك', cls: 'owner' };
    if (rank === 'manager') return { text: 'مدير', cls: 'manager' };
    return null;
  }

  function statusInfo(id) {
    for (var i = 0; i < STATUSES.length; i++) if (STATUSES[i].id === id) return STATUSES[i];
    return STATUSES[0];
  }

  function tasksOf(memberId) {
    return (state.tasks || []).filter(function (t) { return t.memberId === memberId; });
  }

  function memberById(id) {
    return (state.members || []).filter(function (m) { return m.id === id; })[0] || null;
  }

  function taskById(id) {
    return (state.tasks || []).filter(function (t) { return t.id === id; })[0] || null;
  }

  function fmtDate(value) {
    try {
      return new Date(value).toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { legacyCopy(text); });
    }
    legacyCopy(text);
    return Promise.resolve();
  }

  function legacyCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(area);
  }

  function taskText(task) {
    if (!task) return '';
    return task.note ? task.title + '\n' + task.note : task.title;
  }

  function replyBlock(task, member) {
    if (!member || !member.external) return '';
    var replies = task.replies || [];
    var last = replies[replies.length - 1];
    return '<div class="task-reply" data-mayar="1">' +
      '<div class="reply-head">' +
        '<button class="chip-btn" type="button" data-act="copy-task" data-id="' + esc(task.id) + '">نسخ</button>' +
        (replies.length ? '<span class="reply-count">' + replies.length + ' رد</span>' : '') +
      '</div>' +
      '<div class="reply-row">' +
        '<textarea rows="1" placeholder="رد ' + esc(member.name) + '…" data-reply-input="' + esc(task.id) + '"></textarea>' +
        '<button class="chip-btn solid" type="button" data-act="save-reply" data-id="' + esc(task.id) + '">سجّل</button>' +
      '</div>' +
      (last ? '<div class="reply-last">آخر رد: ' + esc(last.text) + ' · ' + esc(fmtDate(last.at)) + '</div>' : '') +
    '</div>';
  }

  /* ---------------- api ---------------- */

  function requestPath(path, method, body, withAuth) {
    var headers = { 'Content-Type': 'application/json' };
    if (withAuth !== false && token) headers.Authorization = 'Bearer ' + token;
    return fetch(path, {
      method: method,
      headers: headers,
      cache: 'no-store',
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || data.error) {
          var err = new Error(data.error || ('http_' + res.status));
          err.code = data.error || ('http_' + res.status);
          throw err;
        }
        return data;
      });
    });
  }

  function request(method, body, withAuth) {
    return requestPath(API, method, body, withAuth);
  }

  function applyPayload(data) {
    if (data && data.state) state = data.state;
    render();
  }

  function loadState() {
    return request('GET').then(function (data) {
      applyPayload(data);
      unlockView();
      loadDashboard();
    }).catch(function (err) {
      if (err.code === 'auth_required' || err.code === 'bad_pin') {
        clearToken();
        lockView();
      } else {
        toast('تعذّر تحميل البيانات: ' + err.message, true);
        lockView();
      }
    });
  }

  function mutate(op, payload) {
    if (busy) return Promise.resolve();
    busy = true;
    toast('بيتحفظ…');
    return request('POST', { op: op, payload: payload })
      .then(function (data) {
        applyPayload(data);
        toast('اتحفظ');
        return data;
      })
      .catch(function (err) {
        if (err.code === 'auth_required') {
          clearToken();
          lockView();
          toast('الجلسة خلصت، ادخل تاني', true);
        } else {
          toast('ماحصلش حفظ: ' + err.message, true);
        }
        throw err;
      })
      .finally(function () { busy = false; });
  }

  /* ---------------- view state ---------------- */

  function unlockView() {
    document.body.classList.remove('locked');
    $('#gate').setAttribute('hidden', 'hidden');
  }

  function lockView() {
    document.body.classList.add('locked');
    $('#gate').removeAttribute('hidden');
    $('#teamGrid').innerHTML = '';
    $('#board').innerHTML = '';
    $('#stats').innerHTML = '';
    if ($('#dashStats')) $('#dashStats').innerHTML = '';
    if ($('#dashWaiting')) $('#dashWaiting').innerHTML = '';
    if ($('#dashPeople')) $('#dashPeople').innerHTML = '';
    var input = $('#gatePin');
    if (input) { input.value = ''; setTimeout(function () { input.focus(); }, 80); }
  }

  function clearToken() {
    token = null;
    sessionStorage.removeItem(TOKEN_KEY);
  }

  /* ---------------- dashboard ---------------- */

  function loadDashboard() {
    return requestPath('/api/dashboard', 'GET').then(function (data) {
      renderDashboard(data.snapshot);
    }).catch(function (err) {
      if (err.code === 'auth_required') { clearToken(); lockView(); return; }
      renderDashboard(null);
    });
  }

  function renderDashboard(snap) {
    var counts = (snap && snap.counts && typeof snap.counts === 'object') ? snap.counts : null;
    var cols = [['new', 'جديد'], ['doing', 'شغال عليه'], ['waiting', 'مستني'], ['done', 'خلص']];
    $('#dashStats').innerHTML = cols.map(function (c) {
      var v = counts && typeof counts[c[0]] === 'number' ? counts[c[0]] : null;
      return '<div class="stat"><b>' + (v === null ? '—' : esc(v)) + '</b><span>' + c[1] + '</span></div>';
    }).join('');

    var up = $('#dashUpdated');
    if (snap && snap.updated_at) {
      var when = new Date(snap.updated_at);
      var old = !isNaN(when.getTime()) && (Date.now() - when.getTime()) > 86400000;
      up.innerHTML = esc(fmtDate(snap.updated_at)) + (old ? ' <span class="dash-stale">(قديم)</span>' : '');
    } else {
      up.textContent = 'مفيش تحديث لسه';
    }

    var detail = (snap && Array.isArray(snap.waiting_on_alaa_detail)) ? snap.waiting_on_alaa_detail : [];
    var waiting = detail.length
      ? detail.map(function (x) { return { t: (x && x.title) || '', w: (x && x.why) || '' }; }).filter(function (x) { return x.t; })
      : ((snap && Array.isArray(snap.waiting_on_alaa)) ? snap.waiting_on_alaa.map(function (x) {
          return { t: typeof x === 'string' ? x : ((x && x.title) || ''), w: '' };
        }).filter(function (x) { return x.t; }) : []);
    $('#dashWaiting').innerHTML = waiting.length
      ? waiting.map(function (x) {
          return '<div class="dash-row">' + esc(x.t) + (x.w ? '<span class="dash-why">' + esc(x.w) + '</span>' : '') + '</div>';
        }).join('')
      : '<div class="dash-empty">' + (snap ? 'مفيش حاجة مستنية قرار' : 'لا توجد بيانات بعد') + '</div>';

    var TEAM = ['علاء', 'instinct', 'ميار'];
    var people = (snap && Array.isArray(snap.people)) ? snap.people.filter(function (p) {
      if (!p || !p.name) return false;
      var n = String(p.name).toLowerCase();
      return TEAM.some(function (t) { return n.indexOf(t) !== -1; });
    }) : [];
    var peopleHtml = people.map(function (p) {
      var raw = Array.isArray(p.doing) ? p.doing : (Array.isArray(p.titles) ? p.titles : []);
      var doing = raw.map(function (d) { return typeof d === 'string' ? d : ((d && d.title) || ''); }).filter(Boolean);
      if (!doing.length) return '';
      return '<div class="dash-person">' + esc(p.name) + ' <span class="chip">' + doing.length + ' شغال عليه</span></div>' +
        '<div class="dash-tasks">' + doing.map(function (d) { return '<div class="dash-task">' + esc(d) + '</div>'; }).join('') + '</div>';
    }).join('');
    $('#dashPeople').innerHTML = peopleHtml || '<div class="dash-empty">' + (snap ? 'مفيش حد شغال على حاجة دلوقتي' : 'لا توجد بيانات بعد') + '</div>';
  }

  /* ---------------- render ---------------- */

  function render() {
    if (!state) return;
    renderStats();
    renderTeam();
    renderBoard();
  }

  function renderStats() {
    var members = state.members || [];
    var tasks = state.tasks || [];
    var open = tasks.filter(function (t) { return t.status !== 'done'; }).length;
    var done = tasks.filter(function (t) { return t.status === 'done'; }).length;
    var managers = members.filter(function (m) { return m.rank === 'manager' || m.rank === 'owner'; }).length;
    var items = [
      { n: members.length, l: 'أعضاء الفريق' },
      { n: open, l: 'مهام مفتوحة' },
      { n: done, l: 'مهام خلصت' },
      { n: managers, l: 'مديرين' }
    ];
    $('#stats').innerHTML = items.map(function (i) {
      return '<div class="stat"><b>' + esc(i.n) + '</b><span>' + esc(i.l) + '</span></div>';
    }).join('');
  }

  function renderTeam() {
    var members = state.members || [];
    if (!members.length) {
      $('#teamGrid').innerHTML = '<div class="empty">مفيش أعضاء لسه.</div>';
      return;
    }
    $('#teamGrid').innerHTML = members.map(function (m, i) {
      var rank = rankLabel(m.rank);
      var count = tasksOf(m.id).length;
      var isAi = m.kind === 'assistant';
      return '<article class="member-card' + (isAi ? ' is-assistant' : '') + '" data-member="' + esc(m.id) + '" tabindex="0" role="button">' +
        '<div class="member-top">' +
          '<div class="avatar ' + colorFor(m, i) + '">' + (isAi ? '<span class="ai">AI</span>' : esc(initials(m.name))) + '</div>' +
          '<div>' +
            '<div class="member-name">' + esc(m.name) +
              (isAi ? ' <span class="badge ai">مساعد ذكي</span>' : '') +
              (rank ? ' <span class="badge ' + rank.cls + '">' + rank.text + '</span>' : '') +
            '</div>' +
            '<div class="member-role">' + esc(m.role || '') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="member-body">' + esc(m.bio || '') + '</div>' +
        '<div class="member-foot">' +
          '<span class="tasks-count"><span class="dot" style="background:' + (isAi ? 'var(--gold)' : 'var(--muted)') + '"></span>' + count + ' مهام</span>' +
          '<span class="go">الملف ←</span>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function renderBoard() {
    var tasks = state.tasks || [];
    $('#board').innerHTML = STATUSES.map(function (s) {
      var list = tasks.filter(function (t) { return t.status === s.id; });
      var cards = list.map(function (t) {
        var m = memberById(t.memberId);
        var idx = m ? (state.members || []).indexOf(m) : 0;
        return '<div class="task" data-task="' + esc(t.id) + '" tabindex="0" role="button">' +
          '<div class="task-title">' + esc(t.title) + '</div>' +
          (t.note ? '<div class="task-note">' + esc(t.note) + '</div>' : '') +
          '<div class="task-foot">' +
            (m ? '<span class="mini-avatar ' + colorFor(m, idx) + '">' + (m.kind === 'assistant' ? 'AI' : esc(initials(m.name))) + '</span>' + esc(m.name) : '<span>بدون مسؤول</span>') +
          '</div>' +
          replyBlock(t, m) +
        '</div>';
      }).join('');
      return '<div class="col" data-status="' + s.id + '">' +
        '<div class="col-head"><span class="dot" style="background:' + s.color + '"></span>' + s.label +
          '<span class="count">' + list.length + '</span></div>' +
        (cards || '<div class="empty">فاضي</div>') +
      '</div>';
    }).join('');
  }

  /* ---------------- modal ---------------- */

  function openModal(html) {
    $('#modalPanel').innerHTML = html;
    $('#modalRoot').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    $('#modalRoot').hidden = true;
    $('#modalPanel').innerHTML = '';
    document.body.style.overflow = '';
  }

  /* ---------------- member + task views ---------------- */

  function openProfile(id) {
    var m = memberById(id);
    if (!m) return;
    var idx = (state.members || []).indexOf(m);
    var list = tasksOf(m.id);
    var isAi = m.kind === 'assistant';
    var rank = rankLabel(m.rank);
    var isOwner = m.rank === 'owner' || m.kind === 'owner';
    var tasksHtml = list.length ? list.map(function (t) {
      var s = statusInfo(t.status);
      return '<div class="row"><span>' + esc(t.title) + '</span><span class="status ' + s.id + '">' + s.label + '</span></div>';
    }).join('') : '<div class="empty">مفيش مهام على العضو ده.</div>';

    openModal(
      '<div class="modal-head">' +
        '<div class="profile-avatar ' + colorFor(m, idx) + '">' + (isAi ? 'AI' : esc(initials(m.name))) + '</div>' +
        '<div><h3>' + esc(m.name) + '</h3><p>' + esc(m.role || '') + '</p></div>' +
        '<button class="modal-close" data-close="1">×</button>' +
      '</div>' +
      '<div class="pill-row">' +
        (rank ? '<span class="chip">' + rank.text + '</span>' : '<span class="chip">عضو</span>') +
        (m.dept ? '<span class="chip">' + esc(m.dept) + '</span>' : '') +
        (isAi ? '<span class="chip">شغال جوه الموقع</span>' : '') +
      '</div>' +
      '<p class="hint" style="margin-top:14px">' + esc(m.bio || 'مفيش وصف لسه.') + '</p>' +
      '<div class="divider"></div>' +
      '<h4 style="font-size:14px;margin-bottom:8px">مهامه (' + list.length + ')</h4>' +
      '<div class="task-list">' + tasksHtml + '</div>' +
      '<div class="modal-actions">' +
        (isOwner ? '' : (m.rank === 'manager'
          ? '<button class="btn btn-soft small" data-act="rank" data-id="' + esc(m.id) + '" data-rank="member">تنزيل لعضو</button>'
          : '<button class="btn btn-primary small" data-act="rank" data-id="' + esc(m.id) + '" data-rank="manager">ترقية لمدير</button>')) +
        (isOwner ? '' : '<button class="btn btn-soft small" data-act="edit" data-id="' + esc(m.id) + '">تعديل البيانات</button>') +
        (isOwner ? '' : '<button class="btn btn-danger small" data-act="delete" data-id="' + esc(m.id) + '">حذف العضو</button>') +
        '<button class="btn btn-soft small" data-act="task-for" data-id="' + esc(m.id) + '">مهمة جديدة له</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn btn-soft small" data-close="1">إغلاق</button>' +
      '</div>'
    );
  }

  function openMemberForm(member) {
    var editing = !!member;
    openModal(
      '<div class="modal-head"><div><h3>' + (editing ? 'تعديل عضو' : 'عضو جديد') + '</h3>' +
      '<p>الاسم، الدور، والقسم. الباقي بيتظبط لوحده.</p></div>' +
      '<button class="modal-close" data-close="1">×</button></div>' +
      '<form id="memberForm">' +
        '<label class="field"><span>الاسم</span><input id="mName" required maxlength="60" value="' + esc(editing ? member.name : '') + '"></label>' +
        '<div class="field-row">' +
          '<label class="field"><span>الدور</span><input id="mRole" maxlength="60" placeholder="مثال: مساعدة تنسيق" value="' + esc(editing ? member.role : '') + '"></label>' +
          '<label class="field"><span>القسم</span><input id="mDept" maxlength="40" placeholder="مثال: التنسيق" value="' + esc(editing ? member.dept : '') + '"></label>' +
        '</div>' +
        '<label class="field"><span>نبذة قصيرة</span><textarea id="mBio" maxlength="240" placeholder="سطر أو اتنين عن شغله">' + esc(editing ? member.bio : '') + '</textarea></label>' +
        '<div class="modal-actions">' +
          '<button class="btn btn-primary" type="submit">' + (editing ? 'احفظ التعديل' : 'أضف العضو') + '</button>' +
          '<button class="btn btn-soft" type="button" data-close="1">إلغاء</button>' +
        '</div>' +
      '</form>'
    );
    $('#memberForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var payload = {
        name: $('#mName').value.trim(),
        role: $('#mRole').value.trim(),
        dept: $('#mDept').value.trim(),
        bio: $('#mBio').value.trim()
      };
      if (!payload.name) return toast('الاسم مطلوب', true);
      var op = editing ? 'update-member' : 'add-member';
      if (editing) payload.id = member.id;
      mutate(op, payload).then(function () { closeModal(); }).catch(function () {});
    });
  }

  function repliesHistory(task) {
    if (!task) return '';
    var replies = task.replies || [];
    var owner = memberById(task.memberId);
    if (!replies.length) return '';
    var rows = replies.slice().reverse().map(function (r) {
      return '<div class="row"><span>' + esc(r.text) + '</span><span class="status">' + esc(fmtDate(r.at)) + '</span></div>';
    }).join('');
    return '<div class="divider"></div><h4 style="font-size:13.5px;margin-bottom:8px">ردود ' + esc(owner ? owner.name : '') + ' (' + replies.length + ')</h4>' +
      '<div class="task-list">' + rows + '</div>';
  }

  function openTaskForm(task, presetMemberId) {
    var editing = !!task;
    var members = state.members || [];
    var options = members.map(function (m) {
      var selected = (editing ? task.memberId : presetMemberId) === m.id ? ' selected' : '';
      return '<option value="' + esc(m.id) + '"' + selected + '>' + esc(m.name) + '</option>';
    }).join('');
    var statusOptions = STATUSES.map(function (s) {
      var selected = (editing ? task.status : 'new') === s.id ? ' selected' : '';
      return '<option value="' + s.id + '"' + selected + '>' + s.label + '</option>';
    }).join('');

    openModal(
      '<div class="modal-head"><div><h3>' + (editing ? 'تعديل مهمة' : 'مهمة جديدة') + '</h3>' +
      '<p>حدد مين مسؤول عنها وهي واقفة فين.</p></div>' +
      '<button class="modal-close" data-close="1">×</button></div>' +
      '<form id="taskForm">' +
        '<label class="field"><span>المهمة</span><input id="tTitle" required maxlength="120" value="' + esc(editing ? task.title : '') + '"></label>' +
        '<div class="field-row">' +
          '<label class="field"><span>المسؤول</span><select id="tMember">' + options + '</select></label>' +
          '<label class="field"><span>الحالة</span><select id="tStatus">' + statusOptions + '</select></label>' +
        '</div>' +
        '<label class="field"><span>ملاحظة</span><textarea id="tNote" maxlength="240" placeholder="تفاصيل مختصرة">' + esc(editing ? task.note : '') + '</textarea></label>' +
        repliesHistory(editing ? task : null) +
        '<div class="modal-actions">' +
          '<button class="btn btn-primary" type="submit">' + (editing ? 'احفظ' : 'أضف المهمة') + '</button>' +
          (editing ? '<button class="btn btn-danger small" type="button" id="tDelete">حذف</button>' : '') +
          '<button class="btn btn-soft" type="button" data-close="1">إلغاء</button>' +
        '</div>' +
      '</form>'
    );
    $('#taskForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var payload = {
        title: $('#tTitle').value.trim(),
        memberId: $('#tMember').value,
        status: $('#tStatus').value,
        note: $('#tNote').value.trim()
      };
      if (!payload.title) return toast('اسم المهمة مطلوب', true);
      var op = editing ? 'update-task' : 'add-task';
      if (editing) payload.id = task.id;
      mutate(op, payload).then(function () { closeModal(); }).catch(function () {});
    });
    var del = $('#tDelete');
    if (del) del.addEventListener('click', function () {
      if (!confirm('تحذف المهمة دي؟')) return;
      mutate('delete-task', { id: task.id }).then(function () { closeModal(); }).catch(function () {});
    });
  }

  function openChangePin() {
    openModal(
      '<div class="modal-head"><div><h3>تغيير كود الإدارة</h3>' +
      '<p>الكود القديم مطلوب، والجديد من ٤ خانات على الأقل.</p></div>' +
      '<button class="modal-close" data-close="1">×</button></div>' +
      '<form id="pinForm">' +
        '<label class="field"><span>الكود الحالي</span><input type="password" inputmode="numeric" id="pinOld" required></label>' +
        '<label class="field"><span>الكود الجديد</span><input type="password" inputmode="numeric" id="pinNew" required minlength="4"></label>' +
        '<label class="field"><span>تأكيد الجديد</span><input type="password" inputmode="numeric" id="pinNew2" required minlength="4"></label>' +
        '<div class="modal-actions"><button class="btn btn-primary" type="submit">احفظ</button>' +
        '<button class="btn btn-soft" type="button" data-close="1">إلغاء</button></div>' +
      '</form>'
    );
    $('#pinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var oldPin = $('#pinOld').value.trim();
      var a = $('#pinNew').value.trim();
      var b = $('#pinNew2').value.trim();
      if (a.length < 4) return toast('الكود الجديد قصير', true);
      if (a !== b) return toast('الكودين مش زي بعض', true);
      request('POST', { op: 'set-pin', payload: { pin: a, current: oldPin } })
        .then(function () { closeModal(); toast('الكود اتغيّر'); })
        .catch(function (err) { toast(err.code === 'bad_pin' ? 'الكود الحالي غلط' : ('ماحصلش: ' + err.message), true); });
    });
  }

  /* ---------------- events ---------------- */

  document.addEventListener('click', function (e) {
    var closeEl = e.target.closest('[data-close]');
    if (closeEl) { closeModal(); return; }

    var actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      var action = actionEl.getAttribute('data-action');
      if (action === 'add-member') return openMemberForm(null);
      if (action === 'add-task') return openTaskForm(null, null);
    }

    var actEl = e.target.closest('[data-act]');
    if (actEl) {
      var act = actEl.getAttribute('data-act');
      var id = actEl.getAttribute('data-id');
      if (act === 'edit') return openMemberForm(memberById(id));
      if (act === 'task-for') return openTaskForm(null, id);
      if (act === 'copy-task') {
        var ct = taskById(id);
        copyToClipboard(taskText(ct)).then(function () { toast('نص المهمة اتنسخ'); });
        return;
      }
      if (act === 'save-reply') {
        var box = document.querySelector('[data-reply-input="' + id + '"]');
        var text = box ? box.value.trim() : '';
        if (!text) return toast('اكتب الرد الأول', true);
        mutate('add-reply', { id: id, text: text }).then(function () { if (box) box.value = ''; }).catch(function () {});
        return;
      }
      if (act === 'rank') {
        mutate('set-rank', { id: id, rank: actEl.getAttribute('data-rank') })
          .then(function () { openProfile(id); }).catch(function () {});
        return;
      }
      if (act === 'delete') {
        var m = memberById(id);
        if (!m) return;
        if (!confirm('تحذف ' + m.name + ' من الفريق؟')) return;
        mutate('delete-member', { id: id }).then(function () { closeModal(); }).catch(function () {});
        return;
      }
    }

    if (e.target.closest('[data-mayar]')) return;

    var memberEl = e.target.closest('[data-member]');
    if (memberEl) return openProfile(memberEl.getAttribute('data-member'));

    var taskEl = e.target.closest('[data-task]');
    if (taskEl) {
      var t = (state.tasks || []).filter(function (x) { return x.id === taskEl.getAttribute('data-task'); })[0];
      return openTaskForm(t, null);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('#modalRoot').hidden) closeModal();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.hasAttribute && e.target.hasAttribute('data-member')) {
      e.preventDefault();
      openProfile(e.target.getAttribute('data-member'));
    }
  });

  $('#gateForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var pin = $('#gatePin').value.trim();
    if (!pin) return;
    var btn = $('#gateBtn');
    btn.disabled = true;
    request('POST', { op: 'unlock', payload: { pin: pin } }, false)
      .then(function (data) {
        token = data.token;
        sessionStorage.setItem(TOKEN_KEY, token);
        applyPayload(data);
        unlockView();
        loadDashboard();
        toast('أهلاً بيك');
      })
      .catch(function (err) {
        var note = $('#gateNote');
        if (err.code === 'too_many_attempts') note.textContent = 'محاولات كتير. استنى دقيقة وجرب تاني.';
        else if (err.code === 'not_provisioned') note.textContent = 'الموقع لسه مااتظبطش من السيرفر.';
        else note.textContent = 'الكود مش مظبوط. جرب تاني.';
        toast('مش عارف أدخلك', true);
      })
      .finally(function () { btn.disabled = false; });
  });

  $('#dashRefresh').addEventListener('click', function () {
    toast('بيحدّث…');
    loadDashboard().then(function () { toast('اتحدّث'); });
  });

  $('#pinBtn').addEventListener('click', openChangePin);

  $('#logoutBtn').addEventListener('click', function () {
    clearToken();
    state = null;
    lockView();
    toast('خرجت');
  });

  window.addEventListener('scroll', function () {
    $('#siteHeader').classList.toggle('scrolled', window.scrollY > 12);
  });

  $('#year').textContent = new Date().getFullYear();

  /* ---------------- boot ---------------- */

  token = sessionStorage.getItem(TOKEN_KEY) || null;
  if (token) {
    loadState();
  } else {
    lockView();
  }
})();
