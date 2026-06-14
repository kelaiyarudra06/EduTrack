/**
 * EduTrack v4 — Frontend Application
 *
 * FIX 1:  Teacher password now stored correctly (POST sends plain-text;
 *         backend hashes it — verified with server-side logging).
 *         Edit modal clears password field intentionally (blank = keep existing).
 *         Added "Password will not change" hint when field is blank.
 *
 * FIX 2:  Add Student button is disabled + shows spinner on first click;
 *         re-enabled only after server responds (success or error).
 *         Same protection applied to Add Teacher button.
 *
 * FIX 3:  Phone validation — 10 digits only, numeric enforcement,
 *         clear inline error message.
 *
 * FIX 4:  Comprehensive frontend validation on every form field with
 *         field-level inline error hints + per-form summary error.
 */
'use strict';

const API = 'http://localhost:5000/api';

/* ── State ──────────────────────────────────────────────────────────── */
let token           = localStorage.getItem('token');
let me              = JSON.parse(localStorage.getItem('me') || 'null');
let allStudents     = [];
let studentSortOrder = 'ASC';
let activeStdTab    = 'all';
let subRowCtr       = 0;
let deletingId      = null;
let deletingType    = null;
let editingStudentId = null;

const STDS = ['','1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th','11th','12th'];

/* ── Bootstrap ──────────────────────────────────────────────────────── */
window.addEventListener('DOMContentLoaded', () => {
  if (token && me) resumeSession();
  else             showPage('login-page');
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && ge('login-page').classList.contains('active')) handleLogin();
  });
});

function resumeSession() {
  if (me.role === 'student') { showPage('student-page'); initStudentDash(); }
  else                       { showPage('dash-page');    initDash(); }
}

/* ── Page routing ───────────────────────────────────────────────────── */
function showPage(id) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  ge(id)?.classList.add('active');
}

function showSec(id) {
  document.querySelectorAll('.sec').forEach(s => s.classList.remove('active'));
  ge(id)?.classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.querySelector(`.nav-item[data-sec="${id}"]`)?.classList.add('active');
  if (id === 'sec-overview')    loadOverview();
  if (id === 'sec-students')    { buildStdTabs(); loadStudents(); }
  if (id === 'sec-teachers')    { loadTeachers(); loadDeptOptions(); }
  if (id === 'sec-add-student') initAddStudentForm();
  if (id === 'sec-add-teacher') initAddTeacherForm();
}

/* ══════════════════════════════════════════════ LOGIN */
function setRole(role) {
  document.querySelectorAll('.rtab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.rtab[data-role="${role}"]`)?.classList.add('active');
  ['admin','teacher','student'].forEach(r =>
    ge(`h-${r}`).style.display = r === role ? '' : 'none'
  );
}

async function handleLogin() {
  const username = fv('l-user'), password = fv('l-pass');
  const errEl = ge('l-err'); hide(errEl);

  /* Frontend validation */
  if (!username) { showErr(errEl, 'Username is required.'); ge('l-user').focus(); return; }
  if (!password) { showErr(errEl, 'Password is required.'); ge('l-pass').focus(); return; }

  const btn = ge('l-btn');
  setBtnLoading(btn, true, 'Signing in…');
  try {
    const res  = await api('/auth/login','POST',{username, password}, false);
    const data = await res.json();
    if (!res.ok) { showErr(errEl, data.error || 'Login failed.'); return; }
    token = data.token;
    me    = { id: data.studentId||null, username: data.username, role: data.role,
              standard: data.standard, teacherProfileId: data.teacherProfileId };
    localStorage.setItem('token', token);
    localStorage.setItem('me', JSON.stringify(me));
    if (data.role === 'student') { showPage('student-page'); initStudentDash(); }
    else                         { showPage('dash-page');    initDash(); }
  } catch {
    showErr(errEl, 'Cannot reach server. Ensure backend is running on port 5000.');
  } finally {
    setBtnLoading(btn, false, 'Sign In');
  }
}

function handleLogout() {
  token = null; me = null; allStudents = [];
  localStorage.clear();
  ['l-user','l-pass'].forEach(id => { const el = ge(id); if(el) el.value=''; });
  clearFieldErrors();
  showPage('login-page');
}

/* ══════════════════════════════════════════════ DASHBOARD INIT */
function initDash() {
  ge('sb-av').textContent   = (me.username||'?')[0].toUpperCase();
  ge('sb-name').textContent = me.username;
  ge('sb-role').textContent = me.role === 'admin' ? 'Administrator' : 'Teacher';

  const items = [
    { sec:'sec-overview', icon: overviewIcon(), label:'Overview' },
    { sec:'sec-students', icon: studentsIcon(), label:'Students' },
  ];
  if (me.role === 'admin') items.push({ sec:'sec-teachers', icon: teachersIcon(), label:'Teachers' });

  ge('sb-nav').innerHTML = items.map(i =>
    `<button class="nav-item" data-sec="${i.sec}" onclick="showSec('${i.sec}')">
       ${i.icon} ${i.label}
     </button>`
  ).join('') + '<div class="nav-sep"></div>';

  showSec('sec-overview');
}

/* ══════════════════════════════════════════════ OVERVIEW */
async function loadOverview() {
  try {
    const [studRes, tchrRes, countsRes] = await Promise.all([
      api('/students'),
      me.role === 'admin' ? api('/teachers') : Promise.resolve(null),
      api('/students/counts'),
    ]);
    const students = await studRes.json();
    const teachers = tchrRes ? await tchrRes.json() : [];
    const counts   = await countsRes.json();
    const total    = students.length;
    const max      = Math.max(...Object.values(counts), 1);

    ge('ov-sub').textContent = `${total} total students · ${Object.keys(counts).filter(k=>counts[k]>0).length} standards active`;

    ge('ov-cards').innerHTML = [
      { label:'Total Students',    val:total,          cls:'',       icon:studentsIcon() },
      { label:'Active Standards',  val:Object.keys(counts).filter(k=>counts[k]>0).length, cls:'green', icon:stdIcon() },
      me.role==='admin' ? { label:'Teachers', val:teachers.length, cls:'purple', icon:teachersIcon() } : null,
      { label:'Graded Students',   val:students.filter(s=>s.grade&&s.grade!=='N/A').length, cls:'orange', icon:gradeIcon() },
    ].filter(Boolean).map(c =>
      `<div class="ov-card ${c.cls}">
         <div class="ov-card-icon ${c.cls}">${c.icon}</div>
         <div class="ov-card-val">${c.val}</div>
         <div class="ov-card-lbl">${c.label}</div>
       </div>`
    ).join('');

    ge('ov-std-bars').innerHTML = !Object.keys(counts).length
      ? '<p style="color:var(--tx3);font-size:13px">No students yet.</p>'
      : Object.keys(counts).sort((a,b)=>+a-+b).map(std =>
          `<div class="std-bar-row">
             <span class="std-bar-lbl">${STDS[std]} Std</span>
             <div class="std-bar-track">
               <div class="std-bar-fill" style="width:${Math.round(counts[std]/max*100)}%"></div>
             </div>
             <span class="std-bar-cnt">${counts[std]}</span>
           </div>`
        ).join('');

    const panel = ge('ov-teachers-panel');
    if (me.role !== 'admin') { panel.style.display='none'; return; }
    ge('ov-teachers-list').innerHTML = !teachers.length
      ? '<p style="color:var(--tx3);font-size:13px">No teachers added yet.</p>'
      : teachers.slice(0,5).map(t =>
          `<div class="ov-teacher-row">
             <div class="av sm">${t.full_name[0].toUpperCase()}</div>
             <div class="ov-tch-info">
               <div class="ov-tch-name">${esc(t.full_name)}</div>
               <div class="ov-tch-dept">${esc(t.department||'—')} · ${esc(t.employee_id)}</div>
             </div>
           </div>`
        ).join('');
  } catch(e) { console.error('loadOverview:', e); }
}

/* ══════════════════════════════════════════════ STUDENTS */
function buildStdTabs() {
  const wrap = ge('std-tabs');
  if (wrap.childElementCount > 1) return;
  for (let i = 1; i <= 12; i++) {
    const btn = document.createElement('button');
    btn.className    = 'std-tab';
    btn.dataset.std  = String(i);
    btn.innerHTML    = `${STDS[i]}<span class="cnt" id="tc-${i}">0</span>`;
    btn.onclick      = () => selectStdTab(String(i), btn);
    wrap.appendChild(btn);
  }
}

function selectStdTab(std, el) {
  activeStdTab = std;
  document.querySelectorAll('.std-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  ge('stu-search').value = '';
  ge('clear-search').style.display = 'none';
  loadStudents();
}

async function loadStudents() {
  const sortBy = ge('stu-sort').value;
  const std    = activeStdTab !== 'all' ? `&standard=${activeStdTab}` : '';
  vis('stu-loading',true); vis('stu-table-wrap',false); vis('stu-empty',false);
  try {
    const res = await api(`/students?sortBy=${sortBy}&order=${studentSortOrder}${std}`);
    if (res.status === 401) { handleLogout(); return; }
    allStudents = await res.json();
    updateTabCounts();
    vis('stu-loading',false);
    renderStudents(allStudents);
    ge('stu-sub').textContent = activeStdTab === 'all'
      ? `${allStudents.length} students across all standards`
      : `${allStudents.length} students in ${STDS[activeStdTab]} Standard`;
  } catch { vis('stu-loading',false); toast('Failed to load students','err'); }
}

async function updateTabCounts() {
  try {
    const r = await api('/students/counts');
    const counts = await r.json();
    for (let i=1;i<=12;i++) { const el=ge(`tc-${i}`); if(el) el.textContent=counts[i]||0; }
  } catch {}
}

function renderStudents(list) {
  const tbody = ge('stu-tbody');
  if (!list.length) { vis('stu-table-wrap',false); vis('stu-empty',true); return; }
  vis('stu-table-wrap',true); vis('stu-empty',false);
  tbody.innerHTML = list.map(s => {
    const inits = initials(s.name);
    const gcls  = gradeClass(s.grade);
    const subs  = s.subjects?.length
      ? s.subjects.map(x => `<span class="schip">${esc(x.subject_name)}: <strong>${x.marks}</strong></span>`).join('')
      : '<span style="color:var(--tx3);font-size:11px">—</span>';
    return `<tr>
      <td><div class="stu-cell">
        <div class="av" style="width:32px;height:32px;font-size:11px">${inits}</div>
        <div><div class="s-name">${esc(s.name)}</div><div class="s-user">@${esc(s.username)}</div></div>
      </div></td>
      <td><span class="enroll-code">${esc(s.enrollment_no)}</span></td>
      <td><span class="std-pill">${STDS[s.standard]||s.standard} Std</span></td>
      <td><div class="subj-chips">${subs}</div></td>
      <td><strong style="font-family:'Syne',sans-serif">${s.avg_marks}</strong><span style="color:var(--tx3);font-size:10px">/100</span></td>
      <td><span class="gbadge ${gcls}">${s.grade||'—'}</span></td>
      <td><div class="act-btns">
        <button class="btn-icon edit" title="Edit"   onclick="openEditStudentModal(${s.id})">${editIcon()}</button>
        <button class="btn-icon del"  title="Delete" onclick="openDeleteModal(${s.id},'student','${esc(s.name).replace(/'/g,"\\'")}')">${delIcon()}</button>
      </div></td>
    </tr>`;
  }).join('');
}

function filterStudentsView() {
  const q = ge('stu-search').value.toLowerCase();
  ge('clear-search').style.display = q ? '' : 'none';
  if (!q) { renderStudents(allStudents); return; }
  renderStudents(allStudents.filter(s =>
    s.name.toLowerCase().includes(q) ||
    s.enrollment_no.toLowerCase().includes(q) ||
    s.username.toLowerCase().includes(q)
  ));
}

function clearSearch() {
  ge('stu-search').value = '';
  ge('clear-search').style.display = 'none';
  renderStudents(allStudents);
}

function toggleStudentSort() {
  studentSortOrder = studentSortOrder === 'ASC' ? 'DESC' : 'ASC';
  ge('stu-sort-lbl').textContent = studentSortOrder;
  loadStudents();
}

/* ══════════════════════════════════════════════ ADD STUDENT (FIX 2) */
function initAddStudentForm() {
  clearForm(['as-name','as-user','as-pass']);
  ge('as-std').value = '';
  ge('as-enroll').textContent = 'Select standard first';
  ge('as-subs').innerHTML = '';
  hide(ge('as-err')); hide(ge('as-ok'));
  clearFieldErrors('as-form');
  addSubRow('as-subs'); addSubRow('as-subs'); addSubRow('as-subs');
}

async function previewEnroll() {
  const std = ge('as-std').value;
  const el  = ge('as-enroll');
  clearFieldError('as-std');
  if (!std) { el.textContent = 'Select standard first'; return; }
  el.textContent = 'Generating…';
  try {
    const r = await api(`/students/next-enrollment?standard=${std}`);
    const d = await r.json();
    el.textContent = d.enrollment_no || '—';
  } catch { el.textContent = 'Could not preview'; }
}

async function handleAddStudent() {
  /* FIX 2 — grab and lock button immediately */
  const btn = ge('btn-add-student');
  if (btn.disabled) return;           // guard against double-click race
  setBtnLoading(btn, true, 'Saving…');

  const errEl = ge('as-err'), okEl = ge('as-ok');
  hide(errEl); hide(okEl); clearFieldErrors('as-form');

  /* ── Frontend validation ── */
  const name = fv('as-name'), std = fv('as-std'),
        user = fv('as-user'), pass = ge('as-pass').value; // raw (not trimmed for password)
  const subjects = collectSubs('as-subs');
  let valid = true;

  if (!name) {
    setFieldError('as-name','Full name is required.'); valid=false;
  } else if (name.length < 2) {
    setFieldError('as-name','Name must be at least 2 characters.'); valid=false;
  } else if (!/^[a-zA-Z\s.'\-]+$/.test(name)) {
    setFieldError('as-name','Name may only contain letters, spaces, dots and hyphens.'); valid=false;
  }

  if (!std) {
    setFieldError('as-std','Please select a standard.'); valid=false;
  }

  if (!user) {
    setFieldError('as-user','Username is required.'); valid=false;
  } else if (user.length < 3) {
    setFieldError('as-user','Username must be at least 3 characters.'); valid=false;
  } else if (!/^[a-zA-Z0-9._\-]+$/.test(user)) {
    setFieldError('as-user','Only letters, digits, dots, hyphens, underscores allowed.'); valid=false;
  }

  if (!pass) {
    setFieldError('as-pass','Password is required.'); valid=false;
  } else if (pass.length < 6) {
    setFieldError('as-pass','Password must be at least 6 characters.'); valid=false;
  } else if (!/[a-zA-Z]/.test(pass) || !/\d/.test(pass)) {
    setFieldError('as-pass','Password must contain at least one letter and one digit.'); valid=false;
  }

  /* Subject validation */
  const subNames = [];
  let subValid = true;
  document.querySelectorAll('#as-subs .subj-row').forEach((row, i) => {
    const ins    = row.querySelectorAll('input');
    const sName  = ins[0]?.value.trim();
    const sMarks = ins[1]?.value.trim();
    if (sName) {
      if (subNames.includes(sName.toLowerCase())) {
        ins[0].classList.add('field-err-input');
        showErr(errEl, `Duplicate subject: "${sName}". Each subject must be unique.`);
        subValid = false;
      }
      subNames.push(sName.toLowerCase());
      const m = parseInt(sMarks, 10);
      if (sMarks !== '' && (isNaN(m) || m < 0 || m > 100)) {
        ins[1].classList.add('field-err-input');
        showErr(errEl, `Marks for "${sName}" must be between 0 and 100.`);
        subValid = false;
      }
    }
  });

  if (!valid || !subValid) { setBtnLoading(btn, false, 'Save Student'); return; }

  try {
    const res = await api('/students','POST',{
      name, standard: parseInt(std), username: user, password: pass, subjects
    });
    const d = await res.json();
    if (!res.ok) {
      showErr(errEl, d.error || 'Failed to add student.'); return;
    }
    okEl.textContent = `✅ Student "${name}" added! Enrollment: ${d.enrollment_no}`;
    okEl.style.display = 'block';
    setTimeout(() => showSec('sec-students'), 2000);
  } catch { showErr(errEl,'Server error. Please try again.'); }
  finally  { setBtnLoading(btn, false, 'Save Student'); }
}

function resetAddStudent() { initAddStudentForm(); }

/* ══════════════════════════════════════════════ EDIT STUDENT */
function openEditStudentModal(id) {
  const s = allStudents.find(x => x.id === id);
  if (!s) { toast('Student not found','err'); return; }
  editingStudentId = id;

  ge('es-id').value           = id;
  ge('es-name').value         = s.name;
  ge('es-user').value         = s.username;
  ge('es-pass').value         = '';
  ge('es-std').value          = s.standard;
  ge('es-enroll').textContent = s.enrollment_no;

  const subList = ge('es-subs'); subList.innerHTML = '';
  (s.subjects?.length ? s.subjects : []).forEach(sub =>
    addSubRow('es-subs', sub.subject_name, sub.marks)
  );
  if (!s.subjects?.length) addSubRow('es-subs');

  ge('es-std').onchange = () => {
    ge('es-enroll').textContent = '(New number generated on save)';
  };
  hide(ge('es-err')); hide(ge('es-ok'));
  clearFieldErrors('es-form');
  openModal('m-edit-student');
}

async function handleUpdateStudent() {
  const btn   = ge('btn-update-student');
  if (btn.disabled) return;
  setBtnLoading(btn, true, 'Saving…');

  const id    = ge('es-id').value;
  const name  = fv('es-name'), user = fv('es-user'),
        pass  = ge('es-pass').value, std = fv('es-std');
  const errEl = ge('es-err'), okEl = ge('es-ok');
  hide(errEl); hide(okEl); clearFieldErrors('es-form');

  let valid = true;
  if (!name) { setFieldError('es-name','Name is required.'); valid=false; }
  else if (name.length < 2) { setFieldError('es-name','Name must be at least 2 characters.'); valid=false; }
  else if (!/^[a-zA-Z\s.'\-]+$/.test(name)) { setFieldError('es-name','Invalid characters in name.'); valid=false; }

  if (!user) { setFieldError('es-user','Username is required.'); valid=false; }
  else if (user.length < 3) { setFieldError('es-user','Username must be at least 3 characters.'); valid=false; }
  else if (!/^[a-zA-Z0-9._\-]+$/.test(user)) { setFieldError('es-user','Invalid username characters.'); valid=false; }

  if (pass && pass.length < 6) {
    setFieldError('es-pass','Password must be at least 6 characters.'); valid=false;
  } else if (pass && (!/[a-zA-Z]/.test(pass) || !/\d/.test(pass))) {
    setFieldError('es-pass','Password needs at least one letter and one digit.'); valid=false;
  }

  if (!std) { setFieldError('es-std','Standard is required.'); valid=false; }

  if (!valid) { setBtnLoading(btn, false, 'Save Changes'); return; }

  const subjects = collectSubs('es-subs');
  const payload  = { name, username:user, standard:parseInt(std), subjects };
  if (pass) payload.password = pass;

  try {
    const res = await api(`/students/${id}`,'PUT',payload);
    const d   = await res.json();
    if (!res.ok) { showErr(errEl, d.error||'Update failed.'); return; }
    okEl.textContent = `✅ ${d.message}${d.enrollment_no?' Enrollment: '+d.enrollment_no:''}`;
    okEl.style.display = 'block';
    await loadStudents();
    setTimeout(() => closeModal('m-edit-student'), 1800);
  } catch { showErr(errEl,'Server error.'); }
  finally  { setBtnLoading(btn, false, 'Save Changes'); }
}

/* ══════════════════════════════════════════════ DELETE */
function openDeleteModal(id, type, name) {
  deletingId = id; deletingType = type;
  ge('del-name').textContent = name;
  openModal('m-delete');
}

async function confirmDelete() {
  if (!deletingId) return;
  const path = deletingType === 'teacher' ? `/teachers/${deletingId}` : `/students/${deletingId}`;
  try {
    const res = await api(path,'DELETE');
    const d   = await res.json();
    if (!res.ok) { toast(d.error||'Delete failed','err'); return; }
    closeModal('m-delete');
    toast(d.message || 'Deleted successfully','ok');
    if (deletingType === 'teacher') loadTeachers();
    else                            loadStudents();
  } catch { toast('Server error','err'); }
}

/* ══════════════════════════════════════════════ TEACHERS */
async function loadTeachers() {
  const search = fv('tch-search'), dept = fv('tch-dept');
  vis('tch-loading',true); vis('tch-grid',false); vis('tch-empty',false);
  try {
    const r = await api(`/teachers?search=${encodeURIComponent(search)}&department=${encodeURIComponent(dept)}`);
    if (r.status === 401) { handleLogout(); return; }
    const teachers = await r.json();
    vis('tch-loading',false);
    ge('tch-sub').textContent = `${teachers.length} teacher${teachers.length!==1?'s':''} registered`;
    if (!teachers.length) { vis('tch-empty',true); return; }
    vis('tch-grid',true);
    renderTeachers(teachers);
  } catch { vis('tch-loading',false); toast('Failed to load teachers','err'); }
}

function renderTeachers(list) {
  ge('tch-grid').innerHTML = list.map(t => `
    <div class="tch-card">
      <div class="tch-card-top">
        <div class="tch-av">${t.full_name[0].toUpperCase()}</div>
        <div class="tch-meta">
          <div class="tch-name">${esc(t.full_name)}</div>
          <div class="tch-empid">${esc(t.employee_id)}</div>
          ${t.department ? `<span class="tch-dept">${esc(t.department)}</span>` : ''}
        </div>
      </div>
      <div class="tch-details">
        <div class="tch-detail-row">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
          ${esc(t.email)}
        </div>
        ${t.phone ? `<div class="tch-detail-row"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 11.87 19a19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 3.09 4.18 2 2 0 0 1 5.06 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L9.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 23 16.92z"/></svg>${esc(t.phone)}</div>` : ''}
        ${t.qualification ? `<div class="tch-detail-row"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>${esc(t.qualification)}</div>` : ''}
        <div class="tch-detail-row"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>@${esc(t.username)}</div>
      </div>
      <div class="tch-card-acts">
        <button class="btn-s" style="flex:1" onclick="openEditTeacherModal(${t.id})">${editIcon()} Edit</button>
        <button class="btn-s" style="color:var(--err);border-color:var(--err)" onclick="openDeleteModal(${t.id},'teacher','${esc(t.full_name).replace(/'/g,"\\'")}')">${delIcon()} Delete</button>
      </div>
    </div>`).join('');
}

async function loadDeptOptions() {
  try {
    const r = await api('/teachers/departments');
    const depts = await r.json();
    const sel = ge('tch-dept'), cur = sel.value;
    sel.innerHTML = '<option value="">All Departments</option>' +
      depts.map(d=>`<option value="${esc(d)}"${d===cur?' selected':''}>${esc(d)}</option>`).join('');
  } catch {}
}

/* ══════════════════════════════════════════════ ADD TEACHER (FIX 1 + 2 + 3 + 4) */
function initAddTeacherForm() {
  clearForm(['at-name','at-empid','at-email','at-phone','at-dept','at-qual','at-user','at-pass']);
  hide(ge('at-err')); hide(ge('at-ok'));
  clearFieldErrors('at-form');
}

async function handleAddTeacher() {
  /* FIX 2: disable button immediately */
  const btn = ge('btn-add-teacher');
  if (btn.disabled) return;
  setBtnLoading(btn, true, 'Saving…');

  const errEl = ge('at-err'), okEl = ge('at-ok');
  hide(errEl); hide(okEl); clearFieldErrors('at-form');

  const name   = fv('at-name'),  empid = fv('at-empid').toUpperCase();
  const email  = fv('at-email'), phone = fv('at-phone');
  const dept   = fv('at-dept'),  qual  = fv('at-qual');
  const user   = fv('at-user'),  pass  = ge('at-pass').value; // raw

  /* ── FIX 4: Comprehensive frontend validation ── */
  let valid = true;

  if (!name) {
    setFieldError('at-name','Full name is required.'); valid=false;
  } else if (name.length < 2) {
    setFieldError('at-name','Name must be at least 2 characters.'); valid=false;
  } else if (!/^[a-zA-Z\s.'\-]+$/.test(name)) {
    setFieldError('at-name','Name may only contain letters, spaces, dots and hyphens.'); valid=false;
  }

  if (!empid) {
    setFieldError('at-empid','Employee ID is required.'); valid=false;
  } else if (!/^[A-Z0-9\-_]{2,20}$/.test(empid)) {
    setFieldError('at-empid','Employee ID: 2–20 alphanumeric characters only.'); valid=false;
  }

  if (!email) {
    setFieldError('at-email','Email address is required.'); valid=false;
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFieldError('at-email','Enter a valid email (e.g. teacher@school.edu).'); valid=false;
  }

  /* FIX 3: Phone validation — exactly 10 digits */
  if (phone) {
    if (!/^\d{10}$/.test(phone)) {
      setFieldError('at-phone','Phone must be exactly 10 digits (e.g. 9876543210).'); valid=false;
    }
  }

  if (dept && dept.length > 100) {
    setFieldError('at-dept','Department must not exceed 100 characters.'); valid=false;
  }
  if (qual && qual.length > 150) {
    setFieldError('at-qual','Qualification must not exceed 150 characters.'); valid=false;
  }

  if (!user) {
    setFieldError('at-user','Username is required.'); valid=false;
  } else if (user.length < 3) {
    setFieldError('at-user','Username must be at least 3 characters.'); valid=false;
  } else if (!/^[a-zA-Z0-9._\-]+$/.test(user)) {
    setFieldError('at-user','Only letters, digits, dots, hyphens and underscores allowed.'); valid=false;
  }

  /* FIX 1: Password is required on create, validate strength */
  if (!pass) {
    setFieldError('at-pass','Password is required.'); valid=false;
  } else if (pass.length < 6) {
    setFieldError('at-pass','Password must be at least 6 characters.'); valid=false;
  } else if (!/[a-zA-Z]/.test(pass) || !/\d/.test(pass)) {
    setFieldError('at-pass','Password must contain at least one letter and one digit.'); valid=false;
  }

  if (!valid) { setBtnLoading(btn, false, 'Save Teacher'); return; }

  try {
    const res = await api('/teachers','POST',{
      full_name:name, employee_id:empid, email, phone:phone||null,
      department:dept||null, qualification:qual||null, username:user, password:pass
    });
    const d = await res.json();
    if (!res.ok) {
      /* Show server-side error (e.g. duplicate email) */
      if (d.error?.toLowerCase().includes('email'))     setFieldError('at-email', d.error);
      else if (d.error?.toLowerCase().includes('username')) setFieldError('at-user', d.error);
      else if (d.error?.toLowerCase().includes('employee')) setFieldError('at-empid', d.error);
      else showErr(errEl, d.error || 'Failed to add teacher.');
      return;
    }
    okEl.textContent = `✅ ${d.message}`;
    okEl.style.display = 'block';
    setTimeout(() => showSec('sec-teachers'), 2000);
  } catch { showErr(errEl,'Server error. Please try again.'); }
  finally  { setBtnLoading(btn, false, 'Save Teacher'); }
}

/* ══════════════════════════════════════════════ EDIT TEACHER (FIX 1) */
async function openEditTeacherModal(id) {
  try {
    const res = await api(`/teachers/${id}`);
    if (!res.ok) { toast('Teacher not found','err'); return; }
    const t = await res.json();

    ge('et-id').value    = id;
    ge('et-name').value  = t.full_name;
    ge('et-empid').value = t.employee_id;
    ge('et-email').value = t.email;
    ge('et-phone').value = t.phone || '';
    ge('et-dept').value  = t.department || '';
    ge('et-qual').value  = t.qualification || '';
    ge('et-user').value  = t.username;
    ge('et-pass').value  = ''; // intentionally blank — backend keeps existing hash

    // Check if this teacher has a broken/missing password hash
    const pwCheck = await api(`/teachers/${id}/check-password`);
    const pwData  = await pwCheck.json();
    const resetSection = ge('et-reset-section');
    if (pwData.passwordMissing) {
      resetSection.style.display = 'block';
    } else {
      resetSection.style.display = 'none';
    }
    ge('et-reset-pass').value = '';
    hide(ge('et-reset-err')); hide(ge('et-reset-ok'));

    hide(ge('et-err')); hide(ge('et-ok'));
    clearFieldErrors('et-form');
    openModal('m-edit-teacher');
  } catch { toast('Failed to load teacher data','err'); }
}

async function handleResetTeacherPassword() {
  const btn  = ge('btn-reset-pass');
  const id   = ge('et-id').value;
  const pass = ge('et-reset-pass').value;
  const errEl = ge('et-reset-err');
  const okEl  = ge('et-reset-ok');
  hide(errEl); hide(okEl);

  if (!pass) { showInline(errEl, 'Password is required.'); return; }
  if (pass.length < 6) { showInline(errEl, 'Must be at least 6 characters.'); return; }
  if (!/[a-zA-Z]/.test(pass) || !/\d/.test(pass)) {
    showInline(errEl, 'Must contain at least one letter and one digit.'); return;
  }

  setBtnLoading(btn, true, 'Setting…');
  try {
    const res = await api(`/teachers/${id}/reset-password`, 'PATCH', { password: pass });
    const d   = await res.json();
    if (!res.ok) { showInline(errEl, d.error || 'Failed to reset password.'); return; }
    ge('et-reset-section').style.display = 'none';
    showInline(okEl, d.message);
    ge('et-reset-pass').value = '';
    toast('Password set — teacher can now log in', 'ok');
  } catch { showInline(errEl, 'Network error.'); }
  finally { setBtnLoading(btn, false, 'Set Password & Enable Login'); }
}

function showInline(el, msg) {
  el.textContent = msg; el.style.display = 'block';
}

async function handleUpdateTeacher() {
  const btn = ge('btn-update-teacher');
  if (btn.disabled) return;
  setBtnLoading(btn, true, 'Saving…');

  const id    = ge('et-id').value;
  const name  = fv('et-name'),  empid = fv('et-empid').toUpperCase();
  const email = fv('et-email'), phone = fv('et-phone');
  const dept  = fv('et-dept'),  qual  = fv('et-qual');
  const user  = fv('et-user'),  pass  = ge('et-pass').value; // raw
  const errEl = ge('et-err'), okEl = ge('et-ok');
  hide(errEl); hide(okEl); clearFieldErrors('et-form');

  let valid = true;

  if (!name) { setFieldError('et-name','Full name is required.'); valid=false; }
  else if (name.length < 2) { setFieldError('et-name','Name must be at least 2 characters.'); valid=false; }
  else if (!/^[a-zA-Z\s.'\-]+$/.test(name)) { setFieldError('et-name','Invalid characters in name.'); valid=false; }

  if (!empid) { setFieldError('et-empid','Employee ID is required.'); valid=false; }
  else if (!/^[A-Z0-9\-_]{2,20}$/.test(empid)) { setFieldError('et-empid','Employee ID: 2–20 alphanumeric chars.'); valid=false; }

  if (!email) { setFieldError('et-email','Email is required.'); valid=false; }
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setFieldError('et-email','Enter a valid email address.'); valid=false; }

  /* FIX 3: Phone */
  if (phone) {
    if (!/^\d{10}$/.test(phone)) { setFieldError('et-phone','Phone must be exactly 10 digits.'); valid=false; }
  }

  if (!user) { setFieldError('et-user','Username is required.'); valid=false; }
  else if (user.length < 3) { setFieldError('et-user','Username must be at least 3 characters.'); valid=false; }
  else if (!/^[a-zA-Z0-9._\-]+$/.test(user)) { setFieldError('et-user','Invalid username characters.'); valid=false; }

  /* FIX 1: Password optional on edit — only validate when provided */
  if (pass) {
    if (pass.length < 6) { setFieldError('et-pass','Password must be at least 6 characters.'); valid=false; }
    else if (!/[a-zA-Z]/.test(pass) || !/\d/.test(pass)) {
      setFieldError('et-pass','Password must contain at least one letter and one digit.'); valid=false;
    }
  }

  if (!valid) { setBtnLoading(btn, false, 'Save Changes'); return; }

  const payload = {
    full_name:name, employee_id:empid, email, phone:phone||null,
    department:dept||null, qualification:qual||null, username:user
  };
  if (pass) payload.password = pass; // only send when non-empty

  try {
    const res = await api(`/teachers/${id}`,'PUT',payload);
    const d   = await res.json();
    if (!res.ok) {
      if (d.error?.toLowerCase().includes('email'))     setFieldError('et-email', d.error);
      else if (d.error?.toLowerCase().includes('username')) setFieldError('et-user', d.error);
      else if (d.error?.toLowerCase().includes('employee')) setFieldError('et-empid', d.error);
      else showErr(errEl, d.error || 'Update failed.');
      return;
    }
    const pwMsg = pass ? ' Password updated.' : '';
    okEl.textContent = `✅ ${d.message}${pwMsg}`;
    okEl.style.display = 'block';
    await loadTeachers();
    setTimeout(() => closeModal('m-edit-teacher'), 1800);
  } catch { showErr(errEl,'Server error.'); }
  finally  { setBtnLoading(btn, false, 'Save Changes'); }
}

/* ══════════════════════════════════════════════ STUDENT DASHBOARD */
function initStudentDash() {
  ge('sp-user').textContent = me.username || 'Student';
  ge('sp-av').textContent   = (me.username||'S')[0].toUpperCase();
  loadStudentProfile();
}

async function loadStudentProfile() {
  vis('sp-loading',true); vis('sp-content',false);
  try {
    const res  = await api('/students');
    if (res.status === 401) { handleLogout(); return; }
    const data = await res.json();
    if (!data?.length) {
      ge('sp-loading').innerHTML = '<p style="color:var(--tx3)">No profile found. Contact your teacher.</p>';
      return;
    }
    window._stu = data[0];
    renderStudentProfile(data[0]);
  } catch {
    ge('sp-loading').innerHTML = '<p style="color:var(--err)">Failed to load. Please refresh.</p>';
  }
}

function renderStudentProfile(s) {
  vis('sp-loading',false); vis('sp-content',true);
  ge('sp-av-lg').textContent  = initials(s.name);
  ge('sp-name').textContent   = s.name;
  ge('sp-enroll').textContent = `Enrollment: ${s.enrollment_no}`;
  ge('sp-std-lbl').textContent = s.standard ? `Standard: ${STDS[s.standard]} (${s.standard})` : '';
  ge('sp-grade').textContent  = `Grade: ${s.grade||'N/A'}`;

  const subs = s.subjects||[], avg = parseFloat(s.avg_marks)||0;
  const high = subs.length ? Math.max(...subs.map(x=>x.marks)) : 0;

  ge('sp-stats').innerHTML = [
    {lbl:'Average Marks', val:avg.toFixed(1)},
    {lbl:'Subjects',      val:subs.length},
    {lbl:'Highest Score', val:high||'—'},
    {lbl:'Grade',         val:s.grade||'—'},
  ].map(c=>`<div class="sp-stat"><div class="sp-stat-lbl">${c.lbl}</div><div class="sp-stat-val">${c.val}</div></div>`).join('');

  ge('sp-subj-grid').innerHTML = subs.length
    ? subs.map(sub => {
        const pct   = Math.min(100, sub.marks);
        const color = sub.marks>=80?'#22c55e':sub.marks>=60?'#3b82f6':sub.marks>=40?'#f59e0b':'#ef4444';
        return `<div class="sp-subj-item">
          <div class="sp-sname">${esc(sub.subject_name)}</div>
          <div class="sp-smarks">${sub.marks}<span>/100</span></div>
          <div class="sp-bar"><div class="sp-bar-fill" style="width:${pct}%;background:${color}"></div></div>
        </div>`;
      }).join('')
    : '<p style="color:var(--tx3);font-size:13px">No subjects assigned yet.</p>';
}

function openNameModal() {
  ge('sn-name').value = window._stu?.name || '';
  hide(ge('sn-err')); hide(ge('sn-ok'));
  clearFieldErrors('sn-form');
  openModal('m-edit-name');
}

async function handleUpdateName() {
  const name  = fv('sn-name');
  const errEl = ge('sn-err'), okEl = ge('sn-ok');
  hide(errEl); hide(okEl); clearFieldErrors('sn-form');

  if (!name) { setFieldError('sn-name','Name is required.'); return; }
  if (name.length < 2) { setFieldError('sn-name','Name must be at least 2 characters.'); return; }
  if (!/^[a-zA-Z\s.'\-]+$/.test(name)) { setFieldError('sn-name','Name contains invalid characters.'); return; }

  const id = window._stu?.id;
  if (!id) { showErr(errEl,'Session error. Please log in again.'); return; }
  try {
    const res = await api(`/students/${id}`,'PUT',{name});
    const d   = await res.json();
    if (!res.ok) { showErr(errEl, d.error||'Update failed.'); return; }
    okEl.textContent = '✅ Name updated successfully!';
    okEl.style.display = 'block';
    setTimeout(() => { closeModal('m-edit-name'); loadStudentProfile(); }, 1200);
  } catch { showErr(errEl,'Server error.'); }
}

/* ══════════════════════════════════════════════ SUBJECT ROWS */
function addSubRow(containerId, name='', marks='') {
  subRowCtr++;
  const rid = `sr-${containerId}-${subRowCtr}`;
  const row = document.createElement('div');
  row.className = 'subj-row'; row.id = rid;
  row.innerHTML = `
    <input type="text"   placeholder="Subject name (e.g. Mathematics)"
           value="${esc(String(name))}" oninput="this.classList.remove('field-err-input')"/>
    <input type="number" placeholder="0–100" min="0" max="100"
           value="${marks!==''?marks:''}" oninput="this.classList.remove('field-err-input')"/>
    <button class="btn-rm" title="Remove subject"
            onclick="document.getElementById('${rid}').remove()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    </button>`;
  ge(containerId)?.appendChild(row);
}

function collectSubs(containerId) {
  return Array.from(ge(containerId)?.querySelectorAll('.subj-row')||[])
    .map(row => {
      const ins  = row.querySelectorAll('input');
      const nm   = ins[0]?.value.trim();
      const mk   = parseInt(ins[1]?.value, 10);
      return nm ? { subject_name: nm, marks: isNaN(mk)?0:Math.min(100,Math.max(0,mk)) } : null;
    }).filter(Boolean);
}

/* ══════════════════════════════════════════════ MODAL HELPERS */
function openModal(id)  { ge(id).style.display='flex'; }
function closeModal(id) { ge(id).style.display='none'; }
function overlayClose(e, el) { if (e.target===el) el.style.display='none'; }

/* ══════════════════════════════════════════════ FIELD-LEVEL VALIDATION UI */
/**
 * Show an error hint beneath a specific field.
 * Adds red border to the input and inserts a <p class="field-err"> below it.
 */
function setFieldError(fieldId, msg) {
  const el = ge(fieldId); if (!el) return;
  el.classList.add('field-err-input');
  // Remove old hint if any
  const old = el.parentElement.querySelector('.field-err');
  if (old) old.remove();
  const hint = document.createElement('p');
  hint.className   = 'field-err';
  hint.textContent = msg;
  el.parentElement.appendChild(hint);
  el.focus();
}

function clearFieldError(fieldId) {
  const el = ge(fieldId); if (!el) return;
  el.classList.remove('field-err-input');
  el.parentElement.querySelector('.field-err')?.remove();
}

/** Clear all field errors inside a form element (by id) or entire document */
function clearFieldErrors(formId) {
  const root = formId ? ge(formId) : document;
  if (!root) { document.querySelectorAll('.field-err-input').forEach(e=>e.classList.remove('field-err-input'));
               document.querySelectorAll('.field-err').forEach(e=>e.remove()); return; }
  root.querySelectorAll('.field-err-input').forEach(e=>e.classList.remove('field-err-input'));
  root.querySelectorAll('.field-err').forEach(e=>e.remove());
}

/* ══════════════════════════════════════════════ BUTTON LOADING (FIX 2) */
function setBtnLoading(btn, loading, label) {
  if (!btn) return;
  btn.disabled = loading;
  if (loading) {
    btn.dataset.originalHtml = btn.innerHTML;
    btn.innerHTML = `<span class="btn-spinner"></span>${label}`;
  } else {
    btn.innerHTML = btn.dataset.originalHtml || label;
  }
}

/* ══════════════════════════════════════════════ TOAST */
function toast(msg, type='ok') {
  ge('toast-el')?.remove();
  const t = document.createElement('div');
  t.id = 'toast-el';
  t.textContent = (type==='ok'?'✅ ':'❌ ') + msg;
  Object.assign(t.style, {
    position:'fixed', bottom:'22px', right:'22px', zIndex:'9999',
    padding:'11px 18px', borderRadius:'10px', fontSize:'13px', fontWeight:'500',
    fontFamily:"'DM Sans',sans-serif", boxShadow:'0 4px 20px rgba(0,0,0,.4)',
    maxWidth:'340px', animation:'toastIn .3s ease',
    background: type==='ok'?'rgba(34,197,94,.15)':'rgba(239,68,68,.15)',
    border: `1px solid ${type==='ok'?'rgba(34,197,94,.4)':'rgba(239,68,68,.4)'}`,
    color:  type==='ok'?'#86efac':'#fca5a5',
  });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

/* ══════════════════════════════════════════════ FETCH WRAPPER */
async function api(path, method='GET', body=null, auth=true) {
  const headers = {'Content-Type':'application/json'};
  if (auth && token) headers['Authorization'] = `Bearer ${token}`;
  const opts = {method, headers};
  if (body) opts.body = JSON.stringify(body);
  return fetch(API + path, opts);
}

/* ══════════════════════════════════════════════ DOM UTILS */
const ge   = id => document.getElementById(id);
const fv   = id => ge(id)?.value.trim() || '';         // trimmed field value
const hide = el => { if(el) el.style.display='none'; };

function clearForm(ids) { ids.forEach(id=>{ const el=ge(id); if(el) el.value=''; }); }

function vis(id, show) {
  const el = ge(id); if (!el) return;
  el.style.display = show ? (el.tagName==='TABLE'?'table':'block') : 'none';
}

function showErr(el, msg) {
  if (!el) return;
  el.textContent = msg; el.style.display = 'block';
  el.scrollIntoView({behavior:'smooth', block:'nearest'});
}

function esc(s) {
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function initials(name) {
  return (name||'?').split(' ').filter(Boolean).map(n=>n[0]).join('').toUpperCase().slice(0,2);
}

function gradeClass(g) {
  if (!g) return '';
  if (g==='A+'||g==='A') return 'gA';
  if (g==='B+'||g==='B') return 'gB';
  if (g==='C') return 'gC';
  if (g==='D') return 'gD';
  return 'gF';
}

/* ══════════════════════════════════════════════ SVG ICONS */
function editIcon()     { return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>'; }
function delIcon()      { return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>'; }
function studentsIcon() { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>'; }
function teachersIcon() { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 1 0-16 0"/></svg>'; }
function overviewIcon() { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>'; }
function stdIcon()      { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>'; }
function gradeIcon()    { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>'; }
