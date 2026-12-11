(function () {
  'use strict';

  var API = '/api/state';
  var STORE_KEY = 'alaa-team-pin';
  var state = null;
  var hasPin = false;
  var pin = null;
  var unlocked = false;
  var busy = false;

  var STATUSES = [
    { id: 'new', label: 'جديد', color: 'var(--new)' },
    { id: 'doing', label: 'شغال عليه', color: 'var(--doing)' },
    { id: 'waiting', label: 'مستني', color: 'var(--waiting)' },
    { id: 'done', label: 'خلص', color: 'var(--done)' }
  ];
  var PALETTE = ['blue', 'green', 'rose', 'violet', 'gray', 'gold'];

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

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
    return (parts[0][0] + parts[1][0]);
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

  /* ---------------- api ---------------- */

  function request(method, body, extraHeaders) {
    var headers = { 'Content-Type': 'application/json' };
    if (pin) headers['x-team-pin'] = pin;
    if (extraHeaders) for (var k in extraHeaders) headers[k] = extraHeaders[k];
    return fetch(API, {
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

  function applyPayload(data) {
    if (data && data.state) state = data.state;
    if (data && typeof data.hasPin === 'boolean') hasPin = data.hasPin;
    render();
  }

  function load() {
    return request('GET').then(applyPayload).catch(function (err) {
      $('#teamGrid').innerHTML = '<div class="empty">تعذّر تحميل البيانات (' + esc(err.message) + ').</div>';
      $('#board').innerHTML = '';
      toast('تعذّر تحميل البيانات', true);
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
        if (err.code === 'bad_pin' || err.code === 'pin_required') {
          unlocked = false;
          pin = null;
          localStorage.removeItem(STORE_KEY);
          updateAdminUI();
          toast('كود الإدارة مش مظبوط', true);
          openUnlock();
        } else {
          toast('ماحصلش حفظ: ' + err.message, true);
        }
        throw err;
      })
      .finally(function () { busy = false; });
  }

  /* ---------------- render ---------------- */

  function render() {
    if (!state) return;
    renderStats();
    renderTeam();
    renderBoard();
    updateAdminUI();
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
        '</div>';
      }).join('');
      return '<div class="col" data-status="' + s.id + '">' +
        '<div class="col-head"><span class="dot" style="background:' + s.color + '"></span>' + s.label +
          '<span class="count">' + list.length + '</span></div>' +
        (cards || '<div class="empty">فاضي</div>') +
      '</div>';
    }).join('');
  }

  function updateAdminUI() {
    var btn = $('#adminBtn');
    if (unlocked) {
      btn.textContent = 'وضع الإدارة — خروج';
      btn.classList.add('is-on');
    } else {
      btn.textContent = 'دخول الإدارة';
      btn.classList.remove('is-on');
    }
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

  function requireUnlock() {
    if (unlocked) return true;
    openUnlock();
    return false;
  }

  /* ---------------- auth ---------------- */

  function openUnlock() {
    if (!hasPin) {
      openModal(
        '<div class="modal-head"><div><h3>اضبط كود الإدارة</h3>' +
        '<p>أول مرة بس: اختار كود من ٤ أرقام أو أكتر. هو اللي هيحمي التعديل بعد كده.</p></div>' +
        '<button class="modal-close" data-close="1">×</button></div>' +
        '<form id="pinForm">' +
          '<label class="field"><span>الكود الجديد</span><input type="password" inputmode="numeric" id="pin1" autocomplete="new-password" required minlength="4"></label>' +
          '<label class="field"><span>تأكيد الكود</span><input type="password" inputmode="numeric" id="pin2" autocomplete="new-password" required minlength="4"></label>' +
          '<p class="hint">خليه في دماغك — مفيش استرجاع من الموقع نفسه.</p>' +
          '<div class="modal-actions"><button class="btn btn-primary" type="submit">احفظ الكود وافتح الإدارة</button>' +
          '<button class="btn btn-soft" type="button" data-close="1">إلغاء</button></div>' +
        '</form>'
      );
      $('#pinForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var a = $('#pin1').value.trim();
        var b = $('#pin2').value.trim();
        if (a.length < 4) return toast('الكود قصير', true);
        if (a !== b) return toast('الكودين مش زي بعض', true);
        pin = a;
        request('POST', { op: 'set-pin', payload: { pin: a } }).then(function (data) {
          localStorage.setItem(STORE_KEY, a);
          unlocked = true;
          hasPin = true;
          applyPayload(data);
          closeModal();
          toast('الإدارة اتفتحت');
        }).catch(function (err) { toast('ماحصلش: ' + err.message, true); });
      });
      return;
    }
    openModal(
      '<div class="modal-head"><div><h3>دخول الإدارة</h3>' +
      '<p>اكتب كود الإدارة عشان تضيف أو تعدّل.</p></div>' +
      '<button class="modal-close" data-close="1">×</button></div>' +
      '<form id="unlockForm">' +
        '<label class="field"><span>كود الإدارة</span><input type="password" inputmode="numeric" id="pinInput" autocomplete="current-password" required></label>' +
        '<div class="modal-actions"><button class="btn btn-primary" type="submit">دخول</button>' +
        '<button class="btn btn-soft" type="button" data-close="1">إلغاء</button></div>' +
      '</form>'
    );
    setTimeout(function () { var f = $('#pinInput'); if (f) f.focus(); }, 60);
    $('#unlockForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var value = $('#pinInput').value.trim();
      if (!value) return;
      pin = value;
      request('POST', { op: 'verify', payload: {} }).then(function () {
        localStorage.setItem(STORE_KEY, value);
        unlocked = true;
        updateAdminUI();
        closeModal();
        toast('أهلاً — وضع الإدارة شغال');
      }).catch(function () {
        pin = null;
        toast('كود غلط', true);
      });
    });
  }

  /* ---------------- member views ---------------- */

  function openProfile(id) {
    var m = memberById(id);
    if (!m) return;
    var idx = (state.members || []).indexOf(m);
    var list = tasksOf(m.id);
    var isAi = m.kind === 'assistant';
    var rank = rankLabel(m.rank);
    var canEdit = unlocked && m.rank !== 'owner';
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
        (unlocked && m.rank !== 'owner' ? (m.rank === 'manager'
          ? '<button class="btn btn-soft small" data-act="rank" data-id="' + esc(m.id) + '" data-rank="member">تنزيل لعضو</button>'
          : '<button class="btn btn-primary small" data-act="rank" data-id="' + esc(m.id) + '" data-rank="manager">ترقية لمدير</button>') : '') +
        (canEdit ? '<button class="btn btn-soft small" data-act="edit" data-id="' + esc(m.id) + '">تعديل البيانات</button>' : '') +
        (canEdit ? '<button class="btn btn-danger small" data-act="delete" data-id="' + esc(m.id) + '">حذف العضو</button>' : '') +
        (unlocked ? '<button class="btn btn-soft small" data-act="task-for" data-id="' + esc(m.id) + '">مهمة جديدة له</button>' : '') +
        '<span class="spacer"></span>' +
        '<button class="btn btn-soft small" data-close="1">إغلاق</button>' +
      '</div>' +
      (unlocked ? '' : '<p class="hint">التعديل محتاج تدخل وضع الإدارة.</p>')
    );
  }

  function openMemberForm(member) {
    if (!requireUnlock()) return;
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

  function openTaskForm(task, presetMemberId) {
    if (!requireUnlock()) return;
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

  function openTaskView(id) {
    var t = (state.tasks || []).filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    if (unlocked) return openTaskForm(t);
    var s = statusInfo(t.status);
    var m = memberById(t.memberId);
    openModal(
      '<div class="modal-head"><div><h3>' + esc(t.title) + '</h3><p>' + esc(m ? m.name : 'بدون مسؤول') + '</p></div>' +
      '<button class="modal-close" data-close="1">×</button></div>' +
      '<div class="pill-row"><span class="chip status ' + s.id + '">' + s.label + '</span></div>' +
      (t.note ? '<p class="hint" style="margin-top:14px">' + esc(t.note) + '</p>' : '') +
      '<div class="modal-actions"><button class="btn btn-soft small" data-close="1">إغلاق</button>' +
      '<button class="btn btn-primary small" data-act="unlock">دخول الإدارة للتعديل</button></div>'
    );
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
      if (act === 'unlock') return openUnlock();
      if (act === 'edit') return openMemberForm(memberById(id));
      if (act === 'task-for') return openTaskForm(null, id);
      if (act === 'rank') {
        var rank = actEl.getAttribute('data-rank');
        mutate('set-rank', { id: id, rank: rank }).then(function () { openProfile(id); }).catch(function () {});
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

    var memberEl = e.target.closest('[data-member]');
    if (memberEl) return openProfile(memberEl.getAttribute('data-member'));

    var taskEl = e.target.closest('[data-task]');
    if (taskEl) return openTaskView(taskEl.getAttribute('data-task'));
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('#modalRoot').hidden) closeModal();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.hasAttribute && e.target.hasAttribute('data-member')) {
      e.preventDefault();
      openProfile(e.target.getAttribute('data-member'));
    }
  });

  $('#adminBtn').addEventListener('click', function () {
    if (unlocked) {
      unlocked = false;
      pin = null;
      localStorage.removeItem(STORE_KEY);
      updateAdminUI();
      toast('خرجت من وضع الإدارة');
      return;
    }
    openUnlock();
  });

  window.addEventListener('scroll', function () {
    $('#siteHeader').classList.toggle('scrolled', window.scrollY > 12);
  });

  $('#year').textContent = new Date().getFullYear();

  /* ---------------- boot ---------------- */

  $('#teamGrid').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  load().then(function () {
    var saved = localStorage.getItem(STORE_KEY);
    if (!saved) return;
    pin = saved;
    return request('POST', { op: 'verify', payload: {} }).then(function () {
      unlocked = true;
      updateAdminUI();
    }).catch(function () {
      pin = null;
      localStorage.removeItem(STORE_KEY);
    });
  });
})();
