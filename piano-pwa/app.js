import { dbAPI } from './db.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

const HOURS_TO_MIN = (h) => Number(h) * 60;

function ymFromISO(iso) {
  // iso datetime -> YYYY-MM
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function fmtDT(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------- Modal helper ---------------- */
const modal = {
  el: $('#modal'),
  title: $('#modalTitle'),
  body: $('#modalBody'),
  btnSave: $('#modalSave'),
  btnCancel: $('#modalCancel'),
  btnClose: $('#modalClose'),
  _onSave: null,

  open({ title, bodyHTML, onSave, saveText = 'Salvează' }) {
    this.title.textContent = title;
    this.body.innerHTML = bodyHTML;
    this.btnSave.textContent = saveText;
    this._onSave = onSave;
    this.el.classList.remove('hidden');
  },
  close() {
    this.el.classList.add('hidden');
    this.body.innerHTML = '';
    this._onSave = null;
  }
};

modal.btnCancel.addEventListener('click', () => modal.close());
modal.btnClose.addEventListener('click', () => modal.close());
modal.btnSave.addEventListener('click', async () => {
  if (typeof modal._onSave === 'function') await modal._onSave();
});

/* ---------------- PWA registration ---------------- */
(async function registerSW() {
  try {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.register('/sw.js');
    }
  } catch (e) {
    console.warn('SW failed', e);
  }
})();

/* ---------------- Tabs routing ---------------- */
const views = ['students', 'subscriptions', 'lessons', 'payments', 'settings'];

function showView(name) {
  views.forEach(v => {
    $(`#view-${v}`).classList.toggle('hidden', v !== name);
    $(`.tab[data-view="${v}"]`).classList.toggle('active', v === name);
  });
}

$$('.tab').forEach(btn => btn.addEventListener('click', () => {
  showView(btn.dataset.view);
}));

/* ---------------- State ---------------- */
let students = [];
let subscriptions = [];
let lessons = [];
let payments = [];

/* ---------------- Load & render ---------------- */
async function refreshAll() {
  [students, subscriptions, lessons, payments] = await Promise.all([
    dbAPI.all(dbAPI.STORES.students),
    dbAPI.all(dbAPI.STORES.subscriptions),
    dbAPI.all(dbAPI.STORES.lessons),
    dbAPI.all(dbAPI.STORES.payments),
  ]);

  students.sort((a,b) => (a.name || '').localeCompare(b.name || ''));
  subscriptions.sort((a,b) => (b.month || '').localeCompare(a.month || ''));
  lessons.sort((a,b) => (b.startAt || '').localeCompare(a.startAt || ''));
  payments.sort((a,b) => (b.paidAt || '').localeCompare(a.paidAt || ''));

  fillStudentSelects();
  renderStudents();
  renderSubscriptions();
  renderLessons();
  renderPayments();
}

function fillStudentSelects() {
  const opts = ['<option value="">(toți)</option>'].concat(
    students.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`)
  ).join('');

  $('#subsStudentFilter').innerHTML = opts;
  $('#lessonStudentFilter').innerHTML = opts;
  $('#payStudentFilter').innerHTML = opts;
}

function studentName(id) {
  return students.find(s => s.id === id)?.name || '(necunoscut)';
}

function subscriptionBadge(sub) {
  const plan = HOURS_TO_MIN(sub.planHours);
  const used = Number(sub.consumedMinutes || 0);
  const left = Math.max(0, plan - used);
  const leftH = (left / 60);
  const cls = left === 0 ? 'danger' : (left <= 60 ? 'warn' : 'ok');
  return `<span class="badge ${cls}">${leftH.toFixed(left % 60 === 0 ? 0 : 1)}h rămase</span>`;
}

/* ---------------- Students ---------------- */
$('#studentSearch').addEventListener('input', renderStudents);

function renderStudents() {
  const q = ($('#studentSearch').value || '').trim().toLowerCase();
  const list = $('#studentsList');

  const filtered = students.filter(s => (s.name || '').toLowerCase().includes(q));

  if (filtered.length === 0) {
    list.innerHTML = `<div class="card muted">Nu există elevi (încă). Apasă “+ Elev”.</div>`;
    return;
  }

  list.innerHTML = filtered.map(s => {
    const subsCount = subscriptions.filter(x => x.studentId === s.id).length;
    const lessonsCount = lessons.filter(x => x.studentId === s.id).length;
    return `
      <div class="item">
        <div>
          <div><b>${escapeHtml(s.name)}</b></div>
          <div class="meta">
            ${escapeHtml(s.phone || '')}${s.phone && s.email ? ' • ' : ''}${escapeHtml(s.email || '')}
            <div class="badges">
              <span class="badge">${subsCount} abon.</span>
              <span class="badge">${lessonsCount} lecții</span>
            </div>
          </div>
        </div>
        <div class="itemActions">
          <button class="iconBtn" data-act="student-edit" data-id="${s.id}">Editează</button>
          <button class="iconBtn" data-act="student-del" data-id="${s.id}">Șterge</button>
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', onStudentAction));
}

async function onStudentAction(e) {
  const act = e.currentTarget.dataset.act;
  const id = e.currentTarget.dataset.id;
  const s = students.find(x => x.id === id);
  if (!s) return;

  if (act === 'student-edit') openStudentModal(s);
  if (act === 'student-del') {
    if (!confirm(`Ștergi elevul "${s.name}"? (nu șterge automat lecțiile/abonamentele)`)) return;
    await dbAPI.del(dbAPI.STORES.students, id);
    await refreshAll();
  }
}

$('#btnNewStudent').addEventListener('click', () => openStudentModal(null));

function openStudentModal(student) {
  const isEdit = !!student;
  const s = student || { name:'', phone:'', email:'', notes:'' };

  modal.open({
    title: isEdit ? `Editează elev` : `Elev nou`,
    bodyHTML: `
      <div class="card2">
        <label class="label">Nume</label>
        <input id="m_name" class="input" value="${escapeHtml(s.name)}" />
        <div style="height:10px"></div>

        <label class="label">Telefon</label>
        <input id="m_phone" class="input" value="${escapeHtml(s.phone)}" />
        <div style="height:10px"></div>

        <label class="label">Email</label>
        <input id="m_email" class="input" value="${escapeHtml(s.email)}" />
        <div style="height:10px"></div>

        <label class="label">Note</label>
        <textarea id="m_notes" class="input" rows="4">${escapeHtml(s.notes)}</textarea>
      </div>
    `,
    onSave: async () => {
      const name = ($('#m_name').value || '').trim();
      if (!name) { alert('Numele este obligatoriu.'); return; }

      const payload = {
        id: isEdit ? s.id : uid(),
        name,
        phone: ($('#m_phone').value || '').trim(),
        email: ($('#m_email').value || '').trim(),
        notes: ($('#m_notes').value || '').trim(),
        createdAt: isEdit ? s.createdAt : new Date().toISOString(),
      };

      await dbAPI.put(dbAPI.STORES.students, payload);
      modal.close();
      await refreshAll();
    }
  });
}

/* ---------------- Subscriptions ---------------- */
$('#subsStudentFilter').addEventListener('change', renderSubscriptions);
$('#subsMonthFilter').addEventListener('input', renderSubscriptions);
$('#btnNewSubscription').addEventListener('click', () => openSubscriptionModal(null));

function renderSubscriptions() {
  const studentId = $('#subsStudentFilter').value || '';
  const month = ($('#subsMonthFilter').value || '').trim();
  const list = $('#subsList');

  let arr = subscriptions.slice();
  if (studentId) arr = arr.filter(x => x.studentId === studentId);
  if (month) arr = arr.filter(x => (x.month || '').startsWith(month));

  if (arr.length === 0) {
    list.innerHTML = `<div class="card muted">Nu există abonamente pentru filtrul ales.</div>`;
    return;
  }

  list.innerHTML = arr.map(sub => {
    const planMin = HOURS_TO_MIN(sub.planHours);
    const usedMin = Number(sub.consumedMinutes || 0);
    const leftMin = Math.max(0, planMin - usedMin);
    return `
      <div class="item">
        <div>
          <div><b>${escapeHtml(studentName(sub.studentId))}</b> • ${escapeHtml(sub.month)}</div>
          <div class="meta">
            Plan: ${sub.planHours}h (${planMin} min) • Consumate: ${(usedMin/60).toFixed(usedMin % 60 === 0 ? 0 : 1)}h
            • Preț: ${escapeHtml(sub.price ?? '')}
            <div class="badges">
              ${subscriptionBadge(sub)}
              <span class="badge">${leftMin} min</span>
            </div>
          </div>
        </div>
        <div class="itemActions">
          <button class="iconBtn" data-act="sub-edit" data-id="${sub.id}">Editează</button>
          <button class="iconBtn" data-act="sub-del" data-id="${sub.id}">Șterge</button>
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', onSubAction));
}

async function onSubAction(e) {
  const act = e.currentTarget.dataset.act;
  const id = e.currentTarget.dataset.id;
  const sub = subscriptions.find(x => x.id === id);
  if (!sub) return;

  if (act === 'sub-edit') openSubscriptionModal(sub);
  if (act === 'sub-del') {
    if (!confirm(`Ștergi abonamentul ${sub.month} pentru ${studentName(sub.studentId)}?`)) return;
    await dbAPI.del(dbAPI.STORES.subscriptions, id);
    await refreshAll();
  }
}

function openSubscriptionModal(sub) {
  const isEdit = !!sub;
  const s = sub || {
    studentId: students[0]?.id || '',
    month: ymFromISO(new Date().toISOString()),
    planHours: 4,
    price: '',
    consumedMinutes: 0,
  };

  modal.open({
    title: isEdit ? 'Editează abonament' : 'Abonament nou',
    bodyHTML: `
      <div class="card grid2">
        <div>
          <label class="label">Elev</label>
          <select id="m_sub_student" class="input">
            ${students.map(st => `<option value="${st.id}" ${st.id===s.studentId?'selected':''}>${escapeHtml(st.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="label">Lună (YYYY-MM)</label>
          <input id="m_sub_month" class="input" value="${escapeHtml(s.month)}" />
        </div>

        <div>
          <label class="label">Plan ore / lună</label>
          <select id="m_sub_plan" class="input">
            ${[1,2,4,8].map(h => `<option value="${h}" ${Number(s.planHours)===h?'selected':''}>${h} ore</option>`).join('')}
          </select>
        </div>

        <div>
          <label class="label">Preț (lei)</label>
          <input id="m_sub_price" class="input" value="${escapeHtml(s.price)}" placeholder="ex: 400" />
        </div>

        <div>
          <label class="label">Consumate (minute)</label>
          <input id="m_sub_used" type="number" min="0" class="input" value="${Number(s.consumedMinutes||0)}" />
        </div>

        <div class="muted" style="align-self:end">
          Ore rămase se calculează automat din plan - consumate.
        </div>
      </div>
    `,
    onSave: async () => {
      const studentId = $('#m_sub_student').value;
      const month = ($('#m_sub_month').value || '').trim();
      const planHours = Number($('#m_sub_plan').value);
      const price = ($('#m_sub_price').value || '').trim();
      const used = Math.max(0, Number($('#m_sub_used').value || 0));

      if (!studentId) { alert('Alege un elev.'); return; }
      if (!/^\d{4}-\d{2}$/.test(month)) { alert('Luna trebuie să fie în format YYYY-MM (ex: 2026-02).'); return; }

      const payload = {
        id: isEdit ? s.id : uid(),
        studentId,
        month,
        planHours,
        price,
        consumedMinutes: used,
        createdAt: isEdit ? s.createdAt : new Date().toISOString(),
      };

      await dbAPI.put(dbAPI.STORES.subscriptions, payload);
      modal.close();
      await refreshAll();
    }
  });
}

/* ---------------- Lessons ---------------- */
$('#lessonStudentFilter').addEventListener('change', renderLessons);
$('#lessonFrom').addEventListener('change', renderLessons);
$('#lessonTo').addEventListener('change', renderLessons);
$('#btnNewLesson').addEventListener('click', () => openLessonModal(null));

function inRangeISO(iso, from, to) {
  const t = new Date(iso).getTime();
  if (from) {
    const f = new Date(from + 'T00:00:00').getTime();
    if (t < f) return false;
  }
  if (to) {
    const e = new Date(to + 'T23:59:59').getTime();
    if (t > e) return false;
  }
  return true;
}

function renderLessons() {
  const studentId = $('#lessonStudentFilter').value || '';
  const from = $('#lessonFrom').value || '';
  const to = $('#lessonTo').value || '';
  const list = $('#lessonsList');

  let arr = lessons.slice();
  if (studentId) arr = arr.filter(x => x.studentId === studentId);
  if (from || to) arr = arr.filter(x => inRangeISO(x.startAt, from, to));

  if (arr.length === 0) {
    list.innerHTML = `<div class="card muted">Nu există lecții pentru filtrul ales.</div>`;
    return;
  }

  list.innerHTML = arr.map(L => {
    const status = L.status || 'scheduled';
    const badgeCls =
      status === 'done' ? 'ok' :
      status === 'canceled' ? 'danger' :
      'warn';

    const sub = L.subscriptionId ? subscriptions.find(s => s.id === L.subscriptionId) : null;
    const subInfo = sub ? `${sub.month} (${sub.planHours}h)` : '—';

    return `
      <div class="item">
        <div>
          <div><b>${escapeHtml(studentName(L.studentId))}</b> • ${escapeHtml(fmtDT(L.startAt))}</div>
          <div class="meta">
            Durată: ${L.durationMinutes} min • Abonament: ${escapeHtml(subInfo)}
            <div class="badges">
              <span class="badge ${badgeCls}">${escapeHtml(status)}</span>
              ${sub ? subscriptionBadge(sub) : `<span class="badge">fără abon.</span>`}
            </div>
            ${L.progressNotes ? `<div class="meta"><b>Progres:</b> ${escapeHtml(L.progressNotes)}</div>` : ''}
            ${L.homework ? `<div class="meta"><b>Temă:</b> ${escapeHtml(L.homework)}</div>` : ''}
          </div>
        </div>
        <div class="itemActions">
          ${status !== 'done' ? `<button class="iconBtn" data-act="lesson-done" data-id="${L.id}">Marchează “Ținută”</button>` : ''}
          <button class="iconBtn" data-act="lesson-edit" data-id="${L.id}">Editează</button>
          <button class="iconBtn" data-act="lesson-del" data-id="${L.id}">Șterge</button>
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', onLessonAction));
}

async function onLessonAction(e) {
  const act = e.currentTarget.dataset.act;
  const id = e.currentTarget.dataset.id;
  const L = lessons.find(x => x.id === id);
  if (!L) return;

  if (act === 'lesson-edit') openLessonModal(L);
  if (act === 'lesson-del') {
    if (!confirm(`Ștergi lecția din ${fmtDT(L.startAt)}?`)) return;
    // dacă era done, NU “re-creditez” abonamentul automat (evităm bug-uri); o facem manual din abonament
    await dbAPI.del(dbAPI.STORES.lessons, id);
    await refreshAll();
  }
  if (act === 'lesson-done') {
    await markLessonDone(L);
  }
}

async function findOrPickSubscriptionForLesson(studentId, startAtISO) {
  const month = ymFromISO(startAtISO);
  const candidates = subscriptions.filter(s => s.studentId === studentId && s.month === month);

  if (candidates.length === 0) return null;
  // alegem primul (de obicei ai unul singur pe lună)
  return candidates[0];
}

async function markLessonDone(L) {
  if ((L.status || 'scheduled') === 'done') return;

  const sub = await findOrPickSubscriptionForLesson(L.studentId, L.startAt);

  // update lesson
  const updatedLesson = { ...L, status: 'done', subscriptionId: sub?.id || null };
  await dbAPI.put(dbAPI.STORES.lessons, updatedLesson);

  // consume subscription minutes if available
  if (sub) {
    const used = Number(sub.consumedMinutes || 0);
    const next = used + Number(L.durationMinutes || 60);
    await dbAPI.put(dbAPI.STORES.subscriptions, { ...sub, consumedMinutes: next });
  }

  await refreshAll();
}

function openLessonModal(lesson) {
  const isEdit = !!lesson;
  const L = lesson || {
    studentId: students[0]?.id || '',
    startAt: new Date().toISOString().slice(0,16), // for input datetime-local
    durationMinutes: 60,
    status: 'scheduled',
    progressNotes: '',
    homework: '',
  };

  const startLocal = isEdit
    ? new Date(L.startAt).toISOString().slice(0,16)
    : L.startAt;

  modal.open({
    title: isEdit ? 'Editează lecție' : 'Lecție nouă',
    saveText: 'Salvează',
    bodyHTML: `
      <div class="card grid2">
        <div>
          <label class="label">Elev</label>
          <select id="m_l_student" class="input">
            ${students.map(st => `<option value="${st.id}" ${st.id===L.studentId?'selected':''}>${escapeHtml(st.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="label">Data & ora</label>
          <input id="m_l_start" type="datetime-local" class="input" value="${escapeHtml(startLocal)}" />
        </div>

        <div>
          <label class="label">Durată (minute)</label>
          <input id="m_l_dur" type="number" min="15" step="5" class="input" value="${Number(L.durationMinutes||60)}" />
        </div>
        <div>
          <label class="label">Status</label>
          <select id="m_l_status" class="input">
            ${['scheduled','done','canceled','rescheduled'].map(s => `<option value="${s}" ${s===L.status?'selected':''}>${s}</option>`).join('')}
          </select>
        </div>

        <div style="grid-column:1/-1">
          <label class="label">Progres (ce s-a lucrat)</label>
          <textarea id="m_l_prog" class="input" rows="3">${escapeHtml(L.progressNotes || '')}</textarea>
        </div>

        <div style="grid-column:1/-1">
          <label class="label">Temă</label>
          <textarea id="m_l_hw" class="input" rows="3">${escapeHtml(L.homework || '')}</textarea>
        </div>

        <div class="muted" style="grid-column:1/-1">
          💡 Dacă marchezi “done”, se consumă automat din abonamentul elevului pentru luna lecției (dacă există).
        </div>
      </div>
    `,
    onSave: async () => {
      const studentId = $('#m_l_student').value;
      const start = $('#m_l_start').value; // local datetime
      if (!studentId) { alert('Alege un elev.'); return; }
      if (!start) { alert('Alege data/ora.'); return; }

      const startAt = new Date(start).toISOString();
      const durationMinutes = Math.max(15, Number($('#m_l_dur').value || 60));
      const status = $('#m_l_status').value;
      const progressNotes = ($('#m_l_prog').value || '').trim();
      const homework = ($('#m_l_hw').value || '').trim();

      // dacă schimbăm status în done, consumăm minute (o singură dată)
      const wasDone = isEdit && (lesson.status === 'done');
      const willBeDone = (status === 'done');

      const payload = {
        id: isEdit ? L.id : uid(),
        studentId,
        startAt,
        durationMinutes,
        status,
        progressNotes,
        homework,
        subscriptionId: isEdit ? (L.subscriptionId || null) : null,
        createdAt: isEdit ? L.createdAt : new Date().toISOString(),
      };

      await dbAPI.put(dbAPI.STORES.lessons, payload);

      if (!wasDone && willBeDone) {
        await markLessonDone(payload);
        modal.close();
        return;
      }

      modal.close();
      await refreshAll();
    }
  });
}

/* ---------------- Payments ---------------- */
$('#payStudentFilter').addEventListener('change', renderPayments);
$('#payMonthFilter').addEventListener('input', renderPayments);
$('#btnNewPayment').addEventListener('click', () => openPaymentModal(null));

function renderPayments() {
  const studentId = $('#payStudentFilter').value || '';
  const month = ($('#payMonthFilter').value || '').trim();
  const list = $('#paymentsList');

  let arr = payments.slice();
  if (studentId) arr = arr.filter(x => x.studentId === studentId);
  if (month) arr = arr.filter(x => (x.paidAt || '').startsWith(month));

  if (arr.length === 0) {
    list.innerHTML = `<div class="card muted">Nu există încasări pentru filtrul ales.</div>`;
    return;
  }

  const total = arr.reduce((s,p)=> s + Number(p.amount || 0), 0);

  list.innerHTML = `
    <div class="card"><b>Total:</b> ${total.toFixed(2)} lei</div>
    ${arr.map(p => `
      <div class="item">
        <div>
          <div><b>${escapeHtml(studentName(p.studentId))}</b> • ${escapeHtml(p.paidAt.slice(0,10))}</div>
          <div class="meta">
            Suma: <b>${Number(p.amount||0).toFixed(2)}</b> lei • Metodă: ${escapeHtml(p.method || 'cash')}
            ${p.note ? `<div class="meta">${escapeHtml(p.note)}</div>` : ''}
          </div>
        </div>
        <div class="itemActions">
          <button class="iconBtn" data-act="pay-edit" data-id="${p.id}">Editează</button>
          <button class="iconBtn" data-act="pay-del" data-id="${p.id}">Șterge</button>
        </div>
      </div>
    `).join('')}
  `;

  list.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', onPayAction));
}

async function onPayAction(e) {
  const act = e.currentTarget.dataset.act;
  const id = e.currentTarget.dataset.id;
  const p = payments.find(x => x.id === id);
  if (!p) return;

  if (act === 'pay-edit') openPaymentModal(p);
  if (act === 'pay-del') {
    if (!confirm('Ștergi încasarea?')) return;
    await dbAPI.del(dbAPI.STORES.payments, id);
    await refreshAll();
  }
}

function openPaymentModal(payment) {
  const isEdit = !!payment;
  const p = payment || {
    studentId: students[0]?.id || '',
    amount: 0,
    paidAt: new Date().toISOString().slice(0,10),
    method: 'cash',
    note: '',
  };

  modal.open({
    title: isEdit ? 'Editează încasare' : 'Încasare nouă',
    bodyHTML: `
      <div class="card grid2">
        <div>
          <label class="label">Elev</label>
          <select id="m_p_student" class="input">
            ${students.map(st => `<option value="${st.id}" ${st.id===p.studentId?'selected':''}>${escapeHtml(st.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="label">Data</label>
          <input id="m_p_date" type="date" class="input" value="${escapeHtml(p.paidAt.slice(0,10))}" />
        </div>

        <div>
          <label class="label">Suma (lei)</label>
          <input id="m_p_amount" type="number" min="0" step="0.01" class="input" value="${Number(p.amount||0)}" />
        </div>

        <div>
          <label class="label">Metodă</label>
          <select id="m_p_method" class="input">
            ${['cash','transfer','card'].map(m => `<option value="${m}" ${m===p.method?'selected':''}>${m}</option>`).join('')}
          </select>
        </div>

        <div style="grid-column:1/-1">
          <label class="label">Notă</label>
          <input id="m_p_note" class="input" value="${escapeHtml(p.note || '')}" />
        </div>
      </div>
    `,
    onSave: async () => {
      const studentId = $('#m_p_student').value;
      const paidAt = $('#m_p_date').value;
      const amount = Math.max(0, Number($('#m_p_amount').value || 0));
      const method = $('#m_p_method').value;
      const note = ($('#m_p_note').value || '').trim();

      if (!studentId) { alert('Alege un elev.'); return; }
      if (!paidAt) { alert('Alege data.'); return; }

      const payload = {
        id: isEdit ? p.id : uid(),
        studentId,
        amount,
        paidAt: new Date(paidAt + 'T12:00:00').toISOString(), // normalize
        method,
        note,
        createdAt: isEdit ? p.createdAt : new Date().toISOString(),
      };

      await dbAPI.put(dbAPI.STORES.payments, payload);
      modal.close();
      await refreshAll();
    }
  });
}

/* ---------------- Export / Import ---------------- */
$('#btnExport').addEventListener('click', async () => {
  const payload = await dbAPI.exportJSON();
  downloadJSON(payload, `piano-backup-${new Date().toISOString().slice(0,10)}.json`);
});

$('#fileImport').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    const merge = confirm('Vrei MERGE (păstrează + adaugă), sau OK=MERGE / Cancel=înlocuiește tot?') ? true : false;
    await dbAPI.importJSON(payload, { merge });
    alert('Import reușit ✔️');
    await refreshAll();
  } catch (err) {
    alert('Import eșuat: ' + (err?.message || err));
  } finally {
    e.target.value = '';
  }
});

/* ---------------- Settings actions ---------------- */
$('#btnWipeAll').addEventListener('click', async () => {
  if (!confirm('Sigur ștergi TOATE datele?')) return;
  await dbAPI.clearAll();
  await refreshAll();
});

$('#btnSeedDemo').addEventListener('click', async () => {
  const s1 = { id: uid(), name: 'Ana Pop', phone: '07xx xxx xxx', email:'', notes:'începător', createdAt: new Date().toISOString() };
  const s2 = { id: uid(), name: 'Mihai Ionescu', phone: '', email:'', notes:'nivel mediu', createdAt: new Date().toISOString() };
  await dbAPI.put(dbAPI.STORES.students, s1);
  await dbAPI.put(dbAPI.STORES.students, s2);

  const month = ymFromISO(new Date().toISOString());
  await dbAPI.put(dbAPI.STORES.subscriptions, {
    id: uid(), studentId: s1.id, month, planHours: 4, price: '400', consumedMinutes: 0, createdAt: new Date().toISOString()
  });

  await dbAPI.put(dbAPI.STORES.lessons, {
    id: uid(), studentId: s1.id, startAt: new Date(Date.now()+3600*1000).toISOString(),
    durationMinutes: 60, status: 'scheduled', subscriptionId: null,
    progressNotes: '', homework: '', createdAt: new Date().toISOString()
  });

  await dbAPI.put(dbAPI.STORES.payments, {
    id: uid(), studentId: s1.id, amount: 400, paidAt: new Date().toISOString(),
    method: 'cash', note: 'Abonament', createdAt: new Date().toISOString()
  });

  await refreshAll();
});

/* ---------------- Init ---------------- */
(async function init() {
  // default date filters
  const today = new Date();
  const pad = (n) => String(n).padStart(2,'0');
  const yyyy = today.getFullYear();
  const mm = pad(today.getMonth()+1);
  $('#subsMonthFilter').value = `${yyyy}-${mm}`;
  $('#payMonthFilter').value = `${yyyy}-${mm}`;

  // lessons range default: today -> +14 days
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const d2 = new Date(today.getTime() + 14*24*3600*1000);
  $('#lessonFrom').value = isoDate(today);
  $('#lessonTo').value = isoDate(d2);

  await refreshAll();
  showView('students');
})();
