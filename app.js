// app.js المحدث بدون أي تعارض في الأسماء
var { SUPABASE_URL, SUPABASE_ANON_KEY } = window.APP_CONFIG || {};

var supabaseClient = null;
var currentUser = null;
var currentProfile = null;
var allCourses = [];
var myRegs = [];

function $(id){ return document.getElementById(id); }

function showSection(id){
  ['view-login','view-setup','view-student','view-doctor','view-admin'].forEach(v=>{
    if($(v)) $(v).classList.toggle('hidden', v !== id);
  });
}

function showMsg(el, text, type='info'){
  if(!el) return;
  el.innerHTML = `<div class="msg ${type}">${text}</div>`;
}

function clearMsg(el){ if(el) el.innerHTML=''; }

// ---------- Toast + نافذة التأكيد ----------
function toast(text, type='info'){
  let box = $('toastBox');
  if(!box){ box = document.createElement('div'); box.id = 'toastBox'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.setAttribute('role', 'status');
  t.textContent = text;
  box.appendChild(t);
  requestAnimationFrame(()=> t.classList.add('show'));
  setTimeout(()=>{ t.classList.remove('show'); setTimeout(()=> t.remove(), 300); }, 3500);
}

function confirmDialog(text, okLabel='حذف'){
  return new Promise(resolve=>{
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <p class="modal-text"></p>
        <div class="modal-actions">
          <button class="btn danger" data-ok>${okLabel}</button>
          <button class="btn outline" data-cancel>إلغاء</button>
        </div>
      </div>`;
    ov.querySelector('.modal-text').textContent = text;
    const close = v => { document.removeEventListener('keydown', onKey); ov.remove(); resolve(v); };
    const onKey = e => { if(e.key === 'Escape') close(false); };
    ov.querySelector('[data-ok]').addEventListener('click', ()=> close(true));
    ov.querySelector('[data-cancel]').addEventListener('click', ()=> close(false));
    ov.addEventListener('click', e => { if(e.target === ov) close(false); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(ov);
    ov.querySelector('[data-cancel]').focus();
  });
}

// ---------- الملف الشخصي والصورة ----------
const ROLE_LABELS = { student:'طالب', doctor:'دكتور', admin:'مشرف' };

function renderProfileHeader(){
  const p = currentProfile; if(!p) return;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'صباح الخير' : 'مساء الخير';
  const date = new Date().toLocaleDateString('ar-EG', { weekday:'long', day:'numeric', month:'long' });
  const initial = (p.full_name||'?').replace(/^د\.?\s*/, '').trim().charAt(0) || '?';
  document.querySelectorAll('.greet').forEach(e=> e.textContent = greet);
  document.querySelectorAll('[data-meta]').forEach(e=> e.textContent = [ROLE_LABELS[p.role]||p.role, p.email, date].filter(Boolean).join(' • '));
  document.querySelectorAll('[data-avatar]').forEach(box=>{
    box.querySelector('.avatar-initial').textContent = initial;
    const img = box.querySelector('.avatar-img');
    if(p.avatar_url){ img.src = p.avatar_url; img.classList.remove('hidden'); }
    else { img.removeAttribute('src'); img.classList.add('hidden'); }
  });
}

// تصغير الصورة إلى 256px قبل الرفع
function resizeImage(file, size=256){
  return new Promise((resolve, reject)=>{
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = ()=>{
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      canvas.getContext('2d').drawImage(img, (img.width-side)/2, (img.height-side)/2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('تعذر معالجة الصورة')), 'image/jpeg', 0.85);
    };
    img.onerror = ()=>{ URL.revokeObjectURL(url); reject(new Error('الملف ليس صورة صالحة')); };
    img.src = url;
  });
}

async function uploadAvatar(file){
  if(!file || !currentProfile) return;
  if(!file.type.startsWith('image/')){ toast('اختر ملف صورة', 'error'); return; }
  try {
    const blob = await resizeImage(file);
    const path = `${currentProfile.id}/avatar.jpg`;
    const { error: upErr } = await supabaseClient.storage.from('avatars').upload(path, blob, { upsert:true, contentType:'image/jpeg' });
    if(upErr) throw upErr;
    const { data } = supabaseClient.storage.from('avatars').getPublicUrl(path);
    const url = `${data.publicUrl}?v=${Date.now()}`;
    const { error } = await supabaseClient.from('profiles').update({ avatar_url: url }).eq('id', currentProfile.id);
    if(error) throw error;
    currentProfile.avatar_url = url;
    renderProfileHeader();
    toast('تم تحديث الصورة', 'success');
  } catch(e){
    toast(e.message || 'تعذر رفع الصورة (تأكد من تشغيل ملف avatars.sql)', 'error');
  }
}

document.addEventListener('change', e=>{
  if(e.target.matches('[data-avatar-input]')){
    uploadAvatar(e.target.files[0]);
    e.target.value = '';
  }
});

function topbar(show){
  if($('topbar')) $('topbar').classList.toggle('hidden', !show);
}

async function init(){
  if($('printScheduleBtn')) $('printScheduleBtn').addEventListener('click', printMySchedule);
  if($('printStudentsBtn')) $('printStudentsBtn').addEventListener('click', ()=>{ if(doctorStudentsState) printStudentsList(doctorStudentsState.course, doctorStudentsState.rows); });
  if($('loginForm')) $('loginForm').addEventListener('submit', e=>{ e.preventDefault(); doLogin(); });
  if($('pwToggle')) $('pwToggle').addEventListener('click', ()=>{
    const inp = $('loginPassword');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    $('pwToggle').classList.toggle('on', show);
    $('pwToggle').setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
  });
  var cfg = window.APP_CONFIG || {};
  var url = cfg.SUPABASE_URL;
  var key = cfg.SUPABASE_ANON_KEY;

  if(!url || url.includes('YOUR-PROJECT') || !key || key.includes('YOUR-ANON')){
    showSection('view-setup');
    return;
  }

  if(!window.supabase){
    showSection('view-login');
    showMsg($('loginMsg'),'لم يتم تحميل مكتبة Supabase. تحقق من الاتصال بالإنترنت.','error');
    return;
  }

  try {
    supabaseClient = window.supabase.createClient(url, key);
  } catch(err){
    showSection('view-login');
    showMsg($('loginMsg'),'خطأ في إعداد Supabase: '+ (err.message||err),'error');
    return;
  }

  if($('logoutBtn')) $('logoutBtn').addEventListener('click', doLogout);

  try {
    const { data } = await supabaseClient.auth.getSession();
    if(data && data.session){
      await handleSession(data.session);
    } else {
      showSection('view-login');
    }
    supabaseClient.auth.onAuthStateChange(async (_e, session)=>{
      if(session) await handleSession(session); 
      else { 
        currentUser = null; 
        currentProfile = null; 
        topbar(false); 
        showSection('view-login'); 
      }
    });
  } catch(err){
    showSection('view-login');
    showMsg($('loginMsg'),'تعذر الاتصال بـ Supabase: '+ (err.message||err),'error');
  }
}

async function handleSession(session){
  currentUser = session.user;
  const { data: profile, error } = await supabaseClient.from('profiles').select('*').eq('id', currentUser.id).single();
  
  if(error || !profile){
    showMsg($('loginMsg'), 'لم يتم العثور على الملف الشخصي. تواصل مع الإدارة.', 'error');
    await supabaseClient.auth.signOut();
    showSection('view-login');
    return;
  }

  if(profile.status !== 'active'){
    showMsg($('loginMsg'), 'الحساب غير مفعل. يرجى مراجعة الإدارة.', 'error');
    await supabaseClient.auth.signOut();
    showSection('view-login');
    return;
  }

  currentProfile = profile;
  renderProfileHeader();
  if($('userLabel')) $('userLabel').textContent = profile.full_name;
  topbar(true);

  if(profile.role === 'student'){
    if($('studentName')) $('studentName').textContent = profile.full_name;
    showSection('view-student');
    await loadStudent();
    setupStudentEvents();
  } else if(profile.role === 'doctor'){
    if($('doctorName')) $('doctorName').textContent = profile.full_name;
    showSection('view-doctor');
    await loadDoctor();
  } else if(profile.role === 'admin'){
    if($('adminName')) $('adminName').textContent = profile.full_name;
    showSection('view-admin');
    await loadAdmin();
    setupAdminEvents();
  }
}

async function doLogin(){
  clearMsg($('loginMsg'));
  const email = $('loginEmail').value.trim();
  const password = $('loginPassword').value;

  if(!email || !password){
    showMsg($('loginMsg'), 'أدخل البريد وكلمة المرور', 'error'); 
    return;
  }

  if(!supabaseClient){
    showMsg($('loginMsg'), 'Supabase غير مهيأ. راجع config.js.', 'error'); 
    return;
  }

  const btn = $('loginBtn');
  btn.disabled = true;
  btn.classList.add('loading');
  btn.textContent = 'جاري الدخول...';

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if(error){
      showMsg($('loginMsg'), /invalid login|credentials/i.test(error.message) ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة' : 'تعذر تسجيل الدخول: ' + error.message, 'error');
      return;
    }
    if(data && data.user){
      await handleSession(data.session);
    }
  } catch(err){
    showMsg($('loginMsg'), 'حدث خطأ: ' + (err.message||err), 'error');
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
    btn.textContent = 'دخول';
  }
}

async function doLogout(){
  if(supabaseClient) await supabaseClient.auth.signOut();
}

// ---------- Student ----------
let studentEventsBound = false;
function setupStudentEvents(){
  if(studentEventsBound) return;
  studentEventsBound = true;
  if($('courseSearch')) $('courseSearch').addEventListener('input', renderCourses);
}

async function loadStudent(){
  await loadCourses();
  await loadMyRegistrations();
  renderCourses();
  renderMyCourses();
  renderSchedule();
  renderSummary();
}

async function loadCourses(){
  const { data, error } = await supabaseClient.from('courses').select('*, doctor:profiles(full_name)').order('course_code');
  if(error){ console.error(error); return; }
  allCourses = data || [];
}

async function loadMyRegistrations(){
  const { data, error } = await supabaseClient.from('registrations')
    .select('*, course:courses(*, doctor:profiles(full_name))')
    .eq('student_id', currentProfile.id);
  if(error){ console.error(error); return; }
  myRegs = data || [];
  if($('studentRegCount')) $('studentRegCount').textContent = myRegs.length;
}

function isRegistered(courseId){ return myRegs.some(r=>r.course_id===courseId); }

function capacityHtml(enrolled, capacity){
  const cap = Number(capacity) || 0, n = Number(enrolled) || 0;
  const pct = cap ? Math.min(100, Math.round(n / cap * 100)) : 0;
  const level = pct >= 100 ? 'full' : pct >= 80 ? 'warn' : 'ok';
  return `<div class="cap" title="${pct}%"><span class="cap-num">${n}/${cap}</span><span class="cap-bar"><i class="${level}" style="width:${pct}%"></i></span></div>`;
}

function renderCourses(){
  const q = ($('courseSearch')?.value || '').toLowerCase();
  const tbody = $('coursesTable')?.querySelector('tbody');
  if(!tbody) return;
  tbody.innerHTML = '';

  const shown = allCourses.filter(c=>{
    if(!q) return true;
    return (c.course_code||'').toLowerCase().includes(q) || (c.course_name||'').toLowerCase().includes(q);
  });
  if(!shown.length){
    tbody.innerHTML = `<tr><td colspan="7" class="empty">${q ? 'لا توجد مقررات مطابقة للبحث' : 'لا توجد مقررات متاحة'}</td></tr>`;
    return;
  }
  shown.forEach(c=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${c.course_code}</td>
      <td>${c.course_name}</td>
      <td>${c.doctor?.full_name||'-'}</td>
      <td>${c.credit_hours}</td>
      <td>${capacityHtml(c.enrolled_count, c.capacity)}</td>
      <td>${c.schedule||'-'}</td>
      <td></td>
    `;
    const cell = tr.lastElementChild;
    const full = c.enrolled_count >= c.capacity;
    if(isRegistered(c.id)){
      const b = document.createElement('button'); b.className='btn outline'; b.textContent='مسجل'; b.disabled=true; cell.appendChild(b);
    } else {
      const b = document.createElement('button'); b.className = full ? 'btn full' : 'btn secondary'; b.textContent = full ? 'مكتمل' : 'تسجيل';
      b.disabled = full;
      b.addEventListener('click', async ()=>{ await registerCourse(c.id); });
      cell.appendChild(b);
    }
    tbody.appendChild(tr);
  });
}

async function registerCourse(courseId){
  try {
    const { data, error } = await supabaseClient.rpc('register_for_course', { p_course_id: courseId });
    if(error) throw error;
    await loadStudent();
    toast('تم التسجيل بنجاح', 'success');
  } catch(e){
    toast(e.message || 'تعذر التسجيل', 'error');
  }
}

function renderMyCourses(){
  const tbody = $('myCoursesTable')?.querySelector('tbody');
  if(!tbody) return;
  tbody.innerHTML = '';
  if(!myRegs.length){ tbody.innerHTML = '<tr><td colspan="5" class="empty">لم تسجل أي مقرر بعد. اختر من الجدول بالأعلى.</td></tr>'; return; }
  myRegs.forEach(r=>{
    const c = r.course;
    if(!c) return;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${c.course_code}</td>
      <td>${c.course_name}</td>
      <td>${c.doctor?.full_name||'-'}</td>
      <td>${c.schedule||'-'}</td>
      <td></td>
    `;
    const b = document.createElement('button'); b.className='btn danger'; b.textContent='حذف';
    b.addEventListener('click', async ()=>{ await dropCourse(r.course_id); });
    tr.lastElementChild.appendChild(b);
    tbody.appendChild(tr);
  });
}

async function dropCourse(courseId){
  if(!(await confirmDialog('هل تريد حذف المقرر؟'))) return;
  try {
    const { error } = await supabaseClient.rpc('drop_course', { p_course_id: courseId });
    if(error) throw error;
    await loadStudent();
    toast('تم حذف المقرر', 'success');
  } catch(e){
    toast(e.message || 'تعذر الحذف', 'error');
  }
}

function renderSummary(){
  const credits = myRegs.reduce((sum, r)=> sum + (Number(r.course?.credit_hours) || 0), 0);
  if($('studentCredits')) $('studentCredits').textContent = credits;

  // أقرب محاضرة قادمة (اليوم الحالي ثم الأيام التالية)
  const jsDays = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let best = null;
  myRegs.forEach(r=>{
    const c = r.course; if(!c) return;
    const m = (c.schedule||'').trim().match(/^(.*?)\s*(\d{1,2}):(\d{2})\s*-/);
    if(!m) return;
    const di = jsDays.indexOf(m[1].trim()); if(di === -1) return;
    const start = Number(m[2]) * 60 + Number(m[3]);
    let ahead = (di - now.getDay() + 7) % 7;
    if(ahead === 0 && start <= nowMin) ahead = 7;
    const score = ahead * 1440 + start;
    if(!best || score < best.score) best = { score, ahead, day: m[1].trim(), time: `${m[2]}:${m[3]}`, name: c.course_name };
  });
  const el = $('studentNext'), sub = $('studentNextSub');
  if(!el) return;
  if(!best){ el.textContent = '—'; if(sub) sub.textContent = 'لا توجد محاضرات'; return; }
  el.textContent = best.name;
  if(sub) sub.textContent = (best.ahead === 0 ? 'اليوم' : best.ahead === 1 ? 'غداً' : best.day) + ' - ' + best.time;
}

// ---------- الجدول الأسبوعي ----------
const WEEK_DAYS = ['السبت','الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة'];

function esc(v){
  return String(v ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// "الخميس 11:00-12:45" -> يوم + بداية + نهاية
function parseSchedule(text){
  const t = (text||'').trim();
  const m = t.match(/^(.*?)\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
  return m ? { day:m[1].trim(), from:m[2], to:m[3], ok:true } : { day:t || '-', from:'-', to:'-', ok:false };
}

function getScheduleRows(){
  const dayIndex = d => { const i = WEEK_DAYS.indexOf(d); return i === -1 ? WEEK_DAYS.length : i; };
  return myRegs.filter(r=>r.course).map(r=>{
    const c = r.course, p = parseSchedule(c.schedule);
    return { ...p, code:c.course_code, name:c.course_name, doctor:c.doctor?.full_name||'-', credits:Number(c.credit_hours)||0 };
  }).sort((a,b)=> dayIndex(a.day) - dayIndex(b.day) || a.from.padStart(5,'0').localeCompare(b.from.padStart(5,'0')));
}

// جدول أسبوعي: أيام في الأعمدة وفترات المحاضرات في الصفوف
function buildWeekGrid(rows){
  const ok = rows.filter(r=>r.ok);
  if(!ok.length) return { html:'', conflicts:[] };
  const days = WEEK_DAYS.slice(0, 6);
  if(ok.some(r=>r.day === 'الجمعة')) days.push('الجمعة');
  const slots = [...new Set(ok.map(r=>r.from + '|' + r.to))]
    .sort((a,b)=> a.split('|')[0].padStart(5,'0').localeCompare(b.split('|')[0].padStart(5,'0')));
  const conflicts = [];
  let html = '<thead><tr><th class="corner">الوقت</th>' + days.map(d=>`<th class="day">${d}</th>`).join('') + '</tr></thead><tbody>';
  slots.forEach(slot=>{
    const [from, to] = slot.split('|');
    html += `<tr><th class="slot">${from} - ${to}</th>`;
    days.forEach(d=>{
      const here = ok.filter(r=> r.day === d && r.from === from && r.to === to);
      if(!here.length){ html += '<td class="cell"></td>'; return; }
      if(here.length > 1) conflicts.push(`${d} ${from}-${to}`);
      html += `<td class="cell has${here.length > 1 ? ' conflict' : ''}">` +
        here.map(r=>`<b>${esc(r.code)}</b><span>${esc(r.name)}</span>`).join('') + '</td>';
    });
    html += '</tr>';
  });
  return { html: html + '</tbody>', conflicts };
}

function renderSchedule(){
  const tbody = document.querySelector('#scheduleTable tbody');
  if(!tbody) return;
  tbody.innerHTML = '';
  const rows = getScheduleRows();

  rows.forEach(row=>{
    const tr = document.createElement('tr');
    [row.day, row.from, row.to, row.code, row.name].forEach(value=>{
      const td = document.createElement('td');
      td.textContent = value;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  if(!rows.length){ tbody.innerHTML = '<tr><td colspan="5" class="empty">لا توجد مقررات مسجلة</td></tr>'; }

  const grid = buildWeekGrid(rows);
  const gridEl = $('weekGrid');
  if(gridEl){ gridEl.innerHTML = grid.html; gridEl.parentElement.classList.toggle('hidden', !grid.html); }
  const warn = $('scheduleWarn');
  if(warn){
    warn.innerHTML = grid.conflicts.length
      ? `<div class="msg error">⚠ يوجد تعارض في المواعيد: ${grid.conflicts.map(esc).join('، ')}</div>` : '';
  }
  if($('printScheduleBtn')) $('printScheduleBtn').disabled = !rows.length;
}

// ---------- الطباعة / PDF ----------
async function printDocument(title, metaLines, bodyHtml){
  let area = $('printArea');
  if(!area){ area = document.createElement('div'); area.id = 'printArea'; document.body.appendChild(area); }
  const date = new Date().toLocaleDateString('ar-EG', { year:'numeric', month:'long', day:'numeric' });
  area.innerHTML = `
    <header class="print-head">
      <img src="assets/logo.png" alt="شعار المعهد" />
      <div>
        <div class="print-inst">معهد القاهرة العالي للهندسة وعلوم الحاسب والإدارة</div>
        <div class="print-title">${esc(title)}</div>
      </div>
    </header>
    <div class="print-meta">${metaLines.map(l=>`<span>${esc(l)}</span>`).join('')}</div>
    ${bodyHtml}
    <footer class="print-foot">تمت الطباعة بتاريخ ${date} - نظام تسجيل المقررات</footer>`;
  const img = area.querySelector('img');
  if(img && !img.complete) await new Promise(r=>{ img.onload = img.onerror = r; });

  const oldTitle = document.title;
  document.title = title;
  document.body.classList.add('printing');
  const done = ()=>{
    document.body.classList.remove('printing');
    document.title = oldTitle;
    area.innerHTML = '';
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

function printMySchedule(){
  const rows = getScheduleRows();
  if(!rows.length){ toast('لا توجد مقررات مسجلة للطباعة', 'error'); return; }
  const credits = rows.reduce((s,r)=> s + r.credits, 0);
  const grid = buildWeekGrid(rows);
  const list = rows.map((r,i)=>`<tr><td>${i+1}</td><td>${esc(r.code)}</td><td class="r">${esc(r.name)}</td><td class="r">${esc(r.doctor)}</td><td>${r.credits}</td><td>${esc(r.day)}</td><td>${r.ok ? esc(r.from + ' - ' + r.to) : '-'}</td></tr>`).join('');
  const body = (grid.html ? `<table class="week">${grid.html}</table>` : '') + `
    <h3 class="print-sub">تفاصيل المقررات</h3>
    <table class="ptable">
      <thead><tr><th>#</th><th>الرمز</th><th>المقرر</th><th>الدكتور</th><th>الساعات</th><th>اليوم</th><th>الوقت</th></tr></thead>
      <tbody>${list}</tbody>
    </table>
    <p class="print-total">إجمالي الساعات المعتمدة: <b>${credits}</b> &nbsp;|&nbsp; عدد المقررات: <b>${rows.length}</b></p>`;
  printDocument('جدول المقررات', [`الطالب: ${currentProfile?.full_name||''}`, currentProfile?.email||''].filter(Boolean), body);
}

// كشف الطلاب المسجلين في مقرر (للدكتور والأدمن)
function printStudentsList(course, regs){
  const rows = (regs||[]).map(r=>({ name:r.student?.full_name||'-', email:r.student?.email||'-', date:r.registration_date }))
    .sort((a,b)=> a.name.localeCompare(b.name, 'ar'));
  if(!rows.length){ toast('لا يوجد طلاب للطباعة', 'error'); return; }
  const list = rows.map((r,i)=>`<tr><td>${i+1}</td><td class="r">${esc(r.name)}</td><td>${esc(r.email)}</td><td>${new Date(r.date).toLocaleDateString('ar-EG')}</td><td class="sign"></td></tr>`).join('');
  const body = `
    <table class="ptable roomy">
      <thead><tr><th>#</th><th>اسم الطالب</th><th>البريد الإلكتروني</th><th>تاريخ التسجيل</th><th>التوقيع</th></tr></thead>
      <tbody>${list}</tbody>
    </table>`;
  printDocument('كشف الطلاب المسجلين', [
    `المقرر: ${course.course_code} - ${course.course_name}`,
    `الدكتور: ${course.doctor?.full_name || currentProfile?.full_name || '-'}`,
    `الجدول: ${course.schedule || '-'}`,
    `عدد الطلاب: ${rows.length} من ${course.capacity}`
  ], body);
}

// ---------- Doctor ----------
async function loadDoctor(){
  const { data, error } = await supabaseClient.from('courses')
    .select('*, doctor:profiles(full_name)')
    .eq('doctor_id', currentProfile.id)
    .order('course_code');
  if(error){ console.error(error); return; }
  const tbody = $('doctorCoursesTable')?.querySelector('tbody');
  if(!tbody) return;
  tbody.innerHTML = '';
  (data||[]).forEach(c=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${c.course_code}</td>
      <td>${c.course_name}</td>
      <td>${c.enrolled_count}</td>
      <td>${c.capacity}</td>
      <td>${c.schedule||'-'}</td>
      <td></td>
    `;
    const b = document.createElement('button'); b.className='btn'; b.textContent='عرض الطلاب';
    b.addEventListener('click', async ()=>{ await loadDoctorStudents(c); });
    tr.lastElementChild.appendChild(b);
    tbody.appendChild(tr);
  });
}

var doctorStudentsState = null;
async function loadDoctorStudents(course){
  if($('selectedCourseName')) $('selectedCourseName').textContent = course.course_name;
  if($('doctorStudentsCard')) $('doctorStudentsCard').classList.remove('hidden');
  const { data, error } = await supabaseClient.from('registrations')
    .select('registration_date, student:profiles(full_name,email)')
    .eq('course_id', course.id);
  if(error){ console.error(error); return; }
  doctorStudentsState = { course, rows: data || [] };
  const tbody = $('doctorStudentsTable')?.querySelector('tbody');
  if(!tbody) return;
  tbody.innerHTML = '';
  (data||[]).forEach(r=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${r.student?.full_name||'-'}</td>
      <td>${r.student?.email||'-'}</td>
      <td>${new Date(r.registration_date).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'})}</td>
    `;
    tbody.appendChild(tr);
  });
  if(!(data||[]).length){
    tbody.innerHTML = '<tr><td colspan="3" class="muted">لا يوجد طلاب</td></tr>';
  }
}

// ---------- Admin ----------
let adminEventsBound = false;
function setupAdminEvents(){
  if(adminEventsBound) return;
  adminEventsBound = true;
  if($('saveCourseBtn')) $('saveCourseBtn').addEventListener('click', saveCourse);
  if($('addUserBtn')) $('addUserBtn').addEventListener('click', ()=> openUserDialog(null));
  if($('clearCourseBtn')) $('clearCourseBtn').addEventListener('click', clearCourseForm);
}

async function loadAdmin(){
  await loadStats();
  await loadAdminCourses();
  await loadAdminUsers();
  await loadAdminRegistrations();
  await loadDoctorsSelect();
}

async function loadStats(){
  const [s,d,c,r] = await Promise.all([
    supabaseClient.from('profiles').select('id',{count:'exact',head:true}).eq('role','student'),
    supabaseClient.from('profiles').select('id',{count:'exact',head:true}).eq('role','doctor'),
    supabaseClient.from('courses').select('id',{count:'exact',head:true}),
    supabaseClient.from('registrations').select('id',{count:'exact',head:true}),
  ]);
  if($('statStudents')) $('statStudents').textContent = s.count ?? 0;
  if($('statDoctors')) $('statDoctors').textContent = d.count ?? 0;
  if($('statCourses')) $('statCourses').textContent = c.count ?? 0;
  if($('statRegs')) $('statRegs').textContent = r.count ?? 0;
}

async function loadDoctorsSelect(){
  const { data } = await supabaseClient.from('profiles').select('id,full_name').eq('role','doctor').eq('status','active');
  const sel = $('courseDoctor');
  if(!sel) return;
  sel.innerHTML = '<option value="">-- اختر دكتوراً --</option>';
  (data||[]).forEach(d=>{
    const opt = document.createElement('option');
    opt.value = d.id; opt.textContent = d.full_name;
    sel.appendChild(opt);
  });
}

async function loadAdminCourses(){
  const { data } = await supabaseClient.from('courses').select('*, doctor:profiles(full_name)').order('course_code');
  const tbody = $('adminCoursesTable')?.querySelector('tbody');
  if(!tbody) return;
  tbody.innerHTML = '';
  (data||[]).forEach(c=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${c.course_code}</td>
      <td>${c.course_name}</td>
      <td>${c.doctor?.full_name||'-'}</td>
      <td>${capacityHtml(c.enrolled_count, c.capacity)}</td>
      <td></td>
    `;
    const studentsBtn = document.createElement('button'); studentsBtn.className='btn outline'; studentsBtn.textContent='الطلاب';
    studentsBtn.addEventListener('click', ()=>showCourseStudents(c));
    const edit = document.createElement('button'); edit.className='btn'; edit.textContent='تعديل';
    edit.addEventListener('click', ()=>fillCourseForm(c));
    const del = document.createElement('button'); del.className='btn danger'; del.textContent='حذف'; 
    del.addEventListener('click', ()=>deleteCourse(c.id));
    const actions = document.createElement('div'); actions.className='row-actions';
    actions.append(studentsBtn, edit, del);
    tr.lastElementChild.appendChild(actions);
    tbody.appendChild(tr);
  });
}

function fillCourseForm(c){
  if($('courseId')) $('courseId').value = c.id;
  if($('courseCode')) $('courseCode').value = c.course_code;
  if($('courseName')) $('courseName').value = c.course_name;
  if($('courseDesc')) $('courseDesc').value = c.description||'';
  if($('courseDoctor')) $('courseDoctor').value = c.doctor_id||'';
  if($('courseCredits')) $('courseCredits').value = c.credit_hours;
  if($('courseCapacity')) $('courseCapacity').value = c.capacity;
  if($('courseSchedule')) $('courseSchedule').value = c.schedule||'';
}

function clearCourseForm(){
  if($('courseId')) $('courseId').value='';
  if($('courseCode')) $('courseCode').value='';
  if($('courseName')) $('courseName').value='';
  if($('courseDesc')) $('courseDesc').value='';
  if($('courseDoctor')) $('courseDoctor').value='';
  if($('courseCredits')) $('courseCredits').value='';
  if($('courseCapacity')) $('courseCapacity').value='';
  if($('courseSchedule')) $('courseSchedule').value='';
  clearMsg($('courseMsg'));
}

async function saveCourse(){
  clearMsg($('courseMsg'));
  const payload = {
    course_code: $('courseCode').value.trim(),
    course_name: $('courseName').value.trim(),
    description: $('courseDesc').value.trim(),
    doctor_id: $('courseDoctor').value || null,
    credit_hours: parseInt($('courseCredits').value||'0',10),
    capacity: parseInt($('courseCapacity').value||'0',10),
    schedule: $('courseSchedule').value.trim(),
  };
  if(!payload.course_code || !payload.course_name || !payload.capacity){
    showMsg($('courseMsg'),'أدخل الرمز والاسم والسعة','error'); return;
  }
  const id = $('courseId').value;
  let res;
  if(id){
    res = await supabaseClient.from('courses').update(payload).eq('id', id);
  } else {
    res = await supabaseClient.from('courses').insert(payload);
  }
  if(res.error){ showMsg($('courseMsg'), res.error.message, 'error'); return; }
  showMsg($('courseMsg'),'تم الحفظ','success');
  clearCourseForm();
  await loadAdminCourses();
  await loadStats();
}

async function showCourseStudents(course){
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal modal-wide" role="dialog" aria-modal="true">
      <h3 class="modal-title"></h3>
      <div class="modal-body"><p class="muted">جاري التحميل...</p></div>
      <div class="modal-actions"><button class="btn" data-print disabled>طباعة القائمة</button><button class="btn outline" data-close>إغلاق</button></div>
    </div>`;
  ov.querySelector('.modal-title').textContent = `الطلاب المسجلون في ${course.course_code} - ${course.course_name}`;
  const close = ()=>{ document.removeEventListener('keydown', onKey); ov.remove(); };
  const onKey = e => { if(e.key === 'Escape') close(); };
  ov.querySelector('[data-close]').addEventListener('click', close);
  ov.addEventListener('click', e => { if(e.target === ov) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(ov);

  const body = ov.querySelector('.modal-body');
  const { data, error } = await supabaseClient.from('registrations')
    .select('registration_date, student:profiles(full_name,email)')
    .eq('course_id', course.id)
    .order('registration_date');
  if(error){ body.innerHTML = '<p class="muted">تعذر تحميل الطلاب</p>'; return; }
  ov.querySelector('[data-print]').disabled = !(data||[]).length;
  ov.querySelector('[data-print]').addEventListener('click', ()=> printStudentsList(course, data));
  if(!(data||[]).length){ body.innerHTML = '<p class="muted">لا يوجد طلاب مسجلون في هذا المقرر</p>'; return; }

  const table = document.createElement('table');
  table.className = 'table';
  table.innerHTML = '<thead><tr><th>#</th><th>الاسم</th><th>البريد</th><th>تاريخ التسجيل</th></tr></thead><tbody></tbody>';
  data.forEach((r, i)=>{
    const tr = document.createElement('tr');
    [i + 1, r.student?.full_name || '-', r.student?.email || '-', new Date(r.registration_date).toLocaleDateString('ar-EG')].forEach(v=>{
      const td = document.createElement('td'); td.textContent = v; tr.appendChild(td);
    });
    table.querySelector('tbody').appendChild(tr);
  });
  body.innerHTML = '';
  body.appendChild(table);
  const count = document.createElement('p');
  count.className = 'muted'; count.textContent = `الإجمالي: ${data.length} من ${course.capacity}`;
  body.appendChild(count);
}

async function deleteCourse(id){
  if(!(await confirmDialog('هل تريد حذف المقرر؟'))) return;
  const { error } = await supabaseClient.from('courses').delete().eq('id', id);
  if(error){ toast(error.message, 'error'); return; }
  await loadAdminCourses();
  await loadStats();
}

// استدعاء دالة إدارة المستخدمين (Edge Function) - تعمل بصلاحيات السيرفر
// اسم الدالة كما يظهر في رابطها (functions/v1/<slug>) في Supabase. المحرر قد يولّده تلقائياً مثل swift-action
// يقبل الاسم فقط أو الرابط الكامل، ونأخذ آخر جزء منه
var ADMIN_FUNCTION_SLUG = String((window.APP_CONFIG && window.APP_CONFIG.ADMIN_FUNCTION_SLUG) || 'swift-action').trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop();
async function callAdminUsers(body){
  const { data, error } = await supabaseClient.functions.invoke(ADMIN_FUNCTION_SLUG, { body });
  if(error){
    let msg = error.message || 'تعذر تنفيذ العملية';
    try { const j = await error.context.json(); if(j?.error) msg = j.error; } catch(_){}
    if(error.context?.status === 404) msg = 'الدالة ' + ADMIN_FUNCTION_SLUG + ' غير موجودة في Supabase (راجع README)';
    if(error.name === 'FunctionsFetchError' || /Failed to send a request/i.test(msg)) msg = 'تعذر الوصول للدالة (' + ADMIN_FUNCTION_SLUG + '). تأكد أن الاسم مطابق لآخر جزء في رابط الدالة في Supabase، وأن Verify JWT مغلق (راجع README).';
    throw new Error(msg);
  }
  if(data?.error) throw new Error(data.error);
  return data;
}

function randomPassword(len=10){
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const arr = new Uint32Array(len); crypto.getRandomValues(arr);
  return Array.from(arr, n => chars[n % chars.length]).join('') + '#7';
}

// نافذة إضافة / تعديل مستخدم
function openUserDialog(user){
  const isEdit = !!user;
  const isSelf = isEdit && user.id === currentProfile?.id;
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <form class="modal modal-wide" novalidate>
      <h3 class="modal-title">${isEdit ? 'تعديل مستخدم' : 'إضافة مستخدم'}</h3>
      <div class="form-grid">
        <div><label>الاسم الكامل</label><input name="full_name" autocomplete="off" /></div>
        <div><label>البريد الإلكتروني</label><input name="email" type="email" dir="ltr" autocomplete="off" /></div>
        <div><label>الدور</label>
          <select name="role">
            <option value="student">طالب</option><option value="doctor">دكتور</option><option value="admin">مشرف</option>
          </select></div>
        <div><label>الحالة</label>
          <select name="status"><option value="active">فعّال</option><option value="inactive">معطّل</option></select></div>
        <div class="span2"><label>كلمة المرور</label>
          <div class="pw-row">
            <input name="password" type="text" dir="ltr" autocomplete="new-password" />
            <button type="button" class="btn outline" data-gen>توليد</button>
          </div>
          <p class="muted" data-hint></p></div>
      </div>
      <div class="form-msg" role="alert"></div>
      <div class="modal-actions">
        <button type="submit" class="btn">${isEdit ? 'حفظ التعديلات' : 'إنشاء الحساب'}</button>
        <button type="button" class="btn outline" data-cancel>إلغاء</button>
      </div>
    </form>`;
  const form = ov.querySelector('form');
  const f = n => form.elements[n];
  if(isEdit){
    f('full_name').value = user.full_name || '';
    f('email').value = user.email || '';
    f('role').value = user.role;
    f('status').value = user.status;
    ov.querySelector('[data-hint]').textContent = 'اتركها فارغة لو لا تريد تغيير كلمة المرور.';
    if(isSelf){ f('role').disabled = true; f('status').disabled = true; }
  } else {
    f('status').closest('div').classList.add('hidden');
    ov.querySelector('[data-hint]').textContent = '8 أحرف على الأقل. سلّمها للمستخدم ويمكنه تغييرها لاحقاً.';
  }
  const msg = ov.querySelector('.form-msg');
  const close = ()=>{ document.removeEventListener('keydown', onKey); ov.remove(); };
  const onKey = e => { if(e.key === 'Escape') close(); };
  ov.querySelector('[data-cancel]').addEventListener('click', close);
  ov.querySelector('[data-gen]').addEventListener('click', ()=>{ f('password').value = randomPassword(); });
  document.addEventListener('keydown', onKey);

  form.addEventListener('submit', async e=>{
    e.preventDefault();
    msg.innerHTML = '';
    const v = { full_name:f('full_name').value.trim(), email:f('email').value.trim(), role:f('role').value, password:f('password').value };
    const fail = t => { msg.innerHTML = `<div class="msg error"></div>`; msg.firstChild.textContent = t; };
    if(!v.full_name) return fail('أدخل الاسم الكامل');
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return fail('البريد الإلكتروني غير صالح');
    if(!isEdit && v.password.length < 8) return fail('كلمة المرور 8 أحرف على الأقل');
    if(isEdit && v.password && v.password.length < 8) return fail('كلمة المرور 8 أحرف على الأقل');

    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      if(isEdit){
        const body = { action:'update', id:user.id, full_name:v.full_name, email:v.email };
        if(!isSelf){ body.role = v.role; body.status = f('status').value; }
        if(v.password) body.password = v.password;
        await callAdminUsers(body);
      } else {
        await callAdminUsers({ action:'create', full_name:v.full_name, email:v.email, role:v.role, password:v.password });
      }
      close();
      toast(isEdit ? 'تم حفظ التعديلات' : 'تم إنشاء الحساب', 'success');
      await loadAdminUsers(); await loadStats();
    } catch(err){
      fail(err.message);
    } finally { btn.disabled = false; }
  });

  document.body.appendChild(ov);
  f('full_name').focus();
}

async function deleteUser(u){
  if(!(await confirmDialog(`هل تريد حذف حساب "${u.full_name}"؟ سيتم حذف تسجيلاته أيضاً.`))) return;
  try {
    await callAdminUsers({ action:'delete', id:u.id });
    toast('تم حذف المستخدم', 'success');
    await loadAdminUsers(); await loadStats(); await loadAdminCourses(); await loadAdminRegistrations();
  } catch(err){ toast(err.message, 'error'); }
}

async function loadAdminUsers(){
  const { data } = await supabaseClient.from('profiles').select('*').order('created_at');
  const tbody = $('adminUsersTable')?.querySelector('tbody');
  if(!tbody) return;
  tbody.innerHTML = '';
  (data||[]).forEach(u=>{
    const isSelf = u.id === currentProfile?.id;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td></td>
      <td dir="ltr"></td>
      <td>${ROLE_LABELS[u.role]||esc(u.role)}</td>
      <td><span class="badge ${u.status==='active'?'badge-ok':'badge-off'}">${u.status==='active'?'فعّال':'معطّل'}</span></td>
      <td></td>
    `;
    tr.children[0].textContent = u.full_name + (isSelf ? ' (أنت)' : '');
    tr.children[1].textContent = u.email;

    const edit = document.createElement('button'); edit.className = 'btn'; edit.textContent = 'تعديل';
    edit.addEventListener('click', ()=> openUserDialog(u));
    const toggle = document.createElement('button');
    toggle.className = 'btn outline';
    toggle.textContent = u.status === 'active' ? 'تعطيل' : 'تفعيل';
    toggle.disabled = isSelf;
    toggle.addEventListener('click', async ()=>{
      const newStatus = u.status === 'active' ? 'inactive' : 'active';
      const { error } = await supabaseClient.from('profiles').update({status:newStatus}).eq('id', u.id);
      if(error){ toast(error.message, 'error'); return; }
      toast(newStatus === 'active' ? 'تم تفعيل الحساب' : 'تم تعطيل الحساب', 'success');
      await loadAdminUsers();
      await loadStats();
    });
    const del = document.createElement('button'); del.className = 'btn danger'; del.textContent = 'حذف';
    del.disabled = isSelf;
    del.addEventListener('click', ()=> deleteUser(u));
    const actions = document.createElement('div'); actions.className = 'row-actions';
    actions.append(edit, toggle, del);
    tr.lastElementChild.appendChild(actions);
    tbody.appendChild(tr);
  });
}

async function loadAdminRegistrations(){
  const { data } = await supabaseClient.from('registrations')
    .select('registration_date, student:profiles(full_name), course:courses(course_code,course_name)')
    .order('registration_date', {ascending:false});
  const tbody = $('adminRegsTable')?.querySelector('tbody');
  if(!tbody) return;
  tbody.innerHTML = '';
  (data||[]).forEach(r=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${r.student?.full_name||'-'}</td>
      <td>${r.course?.course_code||''} - ${r.course?.course_name||''}</td>
      <td>${new Date(r.registration_date).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'})}</td>
    `;
    tbody.appendChild(tr);
  });
}

if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// ---------- تسميات الأعمدة (لعرض الجداول كبطاقات على الموبايل) ----------
function labelTables(){
  document.querySelectorAll('table.table').forEach(table=>{
    const heads = Array.from(table.querySelectorAll('thead th')).map(th=>th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(tr=>{
      Array.from(tr.children).forEach((td, i)=>{
        if(!td.hasAttribute('data-label') && !td.hasAttribute('colspan')) td.setAttribute('data-label', heads[i] || '');
      });
    });
  });
}
(function(){
  let t = null;
  new MutationObserver(()=>{ clearTimeout(t); t = setTimeout(labelTables, 0); })
    .observe(document.body, { childList:true, subtree:true });
  document.addEventListener('DOMContentLoaded', labelTables);
})();