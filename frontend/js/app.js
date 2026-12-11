// Smart Study Planner — MoonKnight Edition
// Main application logic (vanilla JS SPA)

const DAY_NAMES = ['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'];
const SCHEDULE_COLORS = ['#4f9eff','#7ec8ff','#34d399','#f5c451','#ff4d6d','#a78bfa','#f472b6'];
const CATEGORY_LABEL = { coding:'Coding', laporan:'Laporan', presentasi:'Presentasi', baca:'Baca Materi', lainnya:'Lainnya' };

const state = {
  user: null,
  tasks: [],
  schedules: [],
  recommendation: null,
  taskFilter: 'semua',
  charts: {},
  activity: { sessions: [], progress: [], claims: [] },
  notes: [],
  purchases: [],
  fin: { tx: [], budgets: [] },
  goals: [], rec: [], recurringDone: false, recToast: false,
};

/* ============================ Helpers ============================ */
function $(sel, root = document) { return root.querySelector(sel); }
function $all(sel, root = document) { return [...root.querySelectorAll(sel)]; }

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type ? 'toast--' + type : ''}`;
  el.innerHTML = msg;
  $('#toastStack').appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function fmtCountdown(deadline) {
  if (!deadline) return { text: 'Tanpa deadline', urgent: false };
  const diff = new Date(deadline).getTime() - Date.now();
  if (diff <= 0) return { text: '⚠️ Lewat deadline', urgent: true };
  const hours = diff / 36e5;
  if (hours < 24) return { text: `⏰ ${Math.floor(hours)} jam lagi`, urgent: hours <= 6 };
  const days = Math.floor(hours / 24);
  return { text: `📅 ${days} hari lagi`, urgent: days <= 1 };
}

// ISO (UTC) dari database -> format "YYYY-MM-DDTHH:mm" waktu lokal untuk <input type="datetime-local">
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtDeadlineShort(deadline) {
  if (!deadline) return '—';
  const d = new Date(deadline);
  return d.toLocaleString('id-ID', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
}

/* ============================ Auth ============================ */
function initAuthTabs() {
  $all('.auth-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      $all('.auth-tab').forEach(t => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      const target = tab.dataset.tab;
      $('#loginForm').classList.toggle('is-hidden', target !== 'login');
      $('#registerForm').classList.toggle('is-hidden', target !== 'register');
    });
  });
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  $('#loginError').textContent = '';
  try {
    const { user } = await Api.login({ email: fd.get('email'), password: fd.get('password') });
    await enterApp(user);
  } catch (err) { $('#loginError').textContent = err.message; }
});

$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  $('#registerError').textContent = '';
  try {
    const { user } = await Api.register({
      username: fd.get('username'), email: fd.get('email'), password: fd.get('password'),
    });
    await enterApp(user);
  } catch (err) { $('#registerError').textContent = err.message; }
});

$('#demoLoginBtn').addEventListener('click', async () => {
  const demo = { email: 'demo@moonknight.app', password: 'demo123', username: 'DemoKnight' };
  try {
    let res;
    try { res = await Api.login({ email: demo.email, password: demo.password }); }
    catch { res = await Api.register(demo); }
    await enterApp(res.user);
  } catch (err) { toast(err.message, 'error'); }
});

$('#logoutBtn').addEventListener('click', async () => {
  await Api.logout();
  location.reload();
});

async function enterApp(user) {
  state.user = user;
  $('#authGate').classList.add('is-hidden');
  $('#appShell').classList.remove('is-hidden');
  await loadAllData();
  renderAll();
}

/* ============================ Data loading ============================ */
async function loadAllData() {
  const [taskRes, schedRes] = await Promise.all([Api.getTasks(), Api.getSchedules()]);
  state.tasks = taskRes.tasks;
  state.recommendation = taskRes.recommendation;
  state.schedules = schedRes.schedules;
  state.activity = await Api.getActivity();
  state.notes = await Api.getNotes();
  state.purchases = await Api.getPurchases();
  if (!state.recurringDone) {             // buat transaksi terjadwal yang sudah jatuh tempo (sekali per sesi)
    state.recurringDone = true;
    try { const n = await Api.processRecurring(); if (n) setTimeout(() => toast(`🔁 ${n} transaksi terjadwal dibuat otomatis`), 800); }
    catch (e) { console.error(e); }
  }
  state.fin = await Api.getFinance();
  state.goals = await Api.getGoals();
  state.rec = await Api.getRecurring();
}

// Tiap bagian digambar terpisah: kalau satu gagal, bagian lain tetap tampil dan error-nya ditampilkan di layar.
function renderAll() {
  const steps = [
    ['Top XP', renderTopXp], ['Dashboard', renderDashboard], ['Jadwal', renderWeekGrid], ['Tugas', renderTasks],
    ['Profile', renderProfile], ['Grafik', renderCharts], ['Fokus & Misi', renderFocusPage],
    ['Catatan', renderNotes], ['Laporan', renderReport], ['Hadiah', renderRewards],
    ['Pengingat', renderReminders], ['Notifikasi', checkReminders], ['Keuangan', renderFinance], ['Tabungan', renderGoals], ['Transaksi Berulang', renderRecurring], ['Ringkasan', renderSummary],
  ];
  const failed = [];
  steps.forEach(([label, fn]) => {
    try { fn(); } catch (e) { console.error(`Gagal render ${label}:`, e); failed.push(`${label}: ${e.message}`); }
  });
  if (failed.length) toast(`Gagal menampilkan ${failed.join(' | ')}`, 'error');
}

/* ============================ Top XP ring ============================ */
function renderTopXp() {
  const u = state.user;
  $('#topLevel').textContent = u.level;
  $('#topRank').textContent = u.rank;
  $('#topXp').textContent = u.xp;
  const pct = Math.min(1, u.xpIntoLevel / u.xpNeeded);
  const circumference = 2 * Math.PI * 27;
  $('#xpRingFill').style.strokeDasharray = circumference;
  $('#xpRingFill').style.strokeDashoffset = circumference * (1 - pct);
}

/* ============================ Dashboard ============================ */
function renderDashboard() {
  const done = state.tasks.filter(t => t.status === 'selesai').length;
  const proses = state.tasks.filter(t => t.status === 'proses').length;
  const belum = state.tasks.filter(t => t.status === 'belum').length;
  const total = state.tasks.length || 1;

  $('#statDone').textContent = done;
  $('#statProses').textContent = proses;
  $('#statBelum').textContent = belum;
  $('#statDoneBar').style.width = `${(done/total)*100}%`;

  // AI recommendation
  const rec = state.recommendation;
  $('#aiRecText').textContent = rec
    ? `🔥 Kerjakan ini sekarang: "${rec.title}" — ${CATEGORY_LABEL[rec.category] || rec.category}${rec.deadline ? ' · ' + fmtCountdown(rec.deadline).text : ''}`
    : 'Tidak ada tugas aktif. Tambahkan tugas untuk mulai bertarung melawan deadline.';

  // Today schedule
  const todayIdx = (new Date().getDay() + 6) % 7; // Senin=0
  const todayItems = state.schedules.filter(s => s.day_of_week === todayIdx).sort((a,b)=>a.start_time.localeCompare(b.start_time));
  const todayWrap = $('#todaySchedule');
  todayWrap.innerHTML = todayItems.length ? todayItems.map(s => `
    <div class="sched-row" style="border-left-color:${s.color}">
      <div><strong>${escapeHtml(s.course_name)}</strong><br><span class="muted">${escapeHtml(s.room || 'Ruang tidak diketahui')}</span></div>
      <span class="muted">${s.start_time} - ${s.end_time}</span>
    </div>`).join('') : `<p class="empty-state">Tidak ada kelas hari ini. Waktunya fokus tugas 🌙</p>`;

  // Upcoming deadlines
  const upcoming = state.tasks
    .filter(t => t.status !== 'selesai' && t.deadline)
    .sort((a,b) => new Date(a.deadline) - new Date(b.deadline))
    .slice(0, 5);
  const deadlineWrap = $('#upcomingDeadlines');
  deadlineWrap.innerHTML = upcoming.length ? upcoming.map(t => {
    const c = fmtCountdown(t.deadline);
    return `<div class="deadline-row">
      <div><strong>${escapeHtml(t.title)}</strong><br><span class="muted">${CATEGORY_LABEL[t.category] || t.category}</span></div>
      <span class="countdown ${c.urgent ? 'is-urgent' : ''}">${c.text}</span>
    </div>`;
  }).join('') : `<p class="empty-state">Tidak ada deadline mendesak. Tetap waspada 🛡️</p>`;
}

function escapeHtml(str='') {
  return str.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* ============================ Jadwal (week grid) ============================ */
function renderWeekGrid() {
  const grid = $('#weekGrid');
  grid.innerHTML = DAY_NAMES.map((name, idx) => {
    const items = state.schedules.filter(s => s.day_of_week === idx).sort((a,b)=>a.start_time.localeCompare(b.start_time));
    return `<div class="day-col">
      <p class="day-col__label">${name}</p>
      ${items.map(s => `
        <div class="sched-chip" style="background:${s.color}" data-id="${s.id}">
          ${escapeHtml(s.course_name)}
          <small>${s.start_time}–${s.end_time}${s.room ? ' · ' + escapeHtml(s.room) : ''}</small>
        </div>`).join('') || ''}
    </div>`;
  }).join('');

  $all('.sched-chip', grid).forEach(chip => {
    chip.addEventListener('click', () => openScheduleModal(state.schedules.find(s => s.id == chip.dataset.id)));
  });
}

function buildColorSwatches(selected) {
  const wrap = $('#colorSwatches');
  wrap.innerHTML = SCHEDULE_COLORS.map(c =>
    `<div class="swatch ${c === selected ? 'is-active' : ''}" style="background:${c}" data-color="${c}"></div>`
  ).join('');
  $all('.swatch', wrap).forEach(sw => {
    sw.addEventListener('click', () => {
      $all('.swatch', wrap).forEach(s => s.classList.remove('is-active'));
      sw.classList.add('is-active');
    });
  });
}

function openScheduleModal(schedule = null) {
  const form = $('#scheduleForm');
  form.reset();
  form.id.value = schedule?.id || '';
  if (schedule) {
    form.course_name.value = schedule.course_name;
    form.day_of_week.value = schedule.day_of_week;
    form.start_time.value = schedule.start_time;
    form.end_time.value = schedule.end_time;
    form.room.value = schedule.room || '';
  }
  buildColorSwatches(schedule?.color || SCHEDULE_COLORS[0]);
  openModal('scheduleModal');
}

$('#addScheduleBtn').addEventListener('click', () => openScheduleModal());

$('#scheduleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const activeSwatch = $('.swatch.is-active');
  const payload = {
    course_name: fd.get('course_name'),
    day_of_week: Number(fd.get('day_of_week')),
    start_time: fd.get('start_time'),
    end_time: fd.get('end_time'),
    room: fd.get('room'),
    color: activeSwatch ? activeSwatch.dataset.color : SCHEDULE_COLORS[0],
  };
  const id = fd.get('id');
  try {
    if (id) await Api.updateSchedule(id, payload);
    else await Api.createSchedule(payload);
    closeModal();
    await loadAllData();
    renderWeekGrid();
    renderDashboard();
    toast('Jadwal tersimpan ✅');
  } catch (err) { toast(err.message, 'error'); }
});

/* ============================ Tugas ============================ */
function openTaskModal(task = null) {
  const form = $('#taskForm');
  form.reset();
  form.id.value = task?.id || '';
  if (task) {
    form.title.value = task.title;
    form.category.value = task.category;
    form.priority.value = task.priority;
    form.deadline.value = toLocalInput(task.deadline);
  }
  openModal('taskModal');
}

$('#addTaskBtn').addEventListener('click', () => openTaskModal());

$('#taskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = {
    title: fd.get('title'),
    category: fd.get('category'),
    priority: fd.get('priority'),
    deadline: fd.get('deadline') || null,
  };
  const id = fd.get('id');
  try {
    if (id) await Api.updateTask(id, payload);
    else await Api.createTask(payload);
    closeModal();
    await loadAllData();
    renderDashboard(); renderTasks(); renderCharts();
    toast('Tugas tersimpan ✅');
  } catch (err) { toast(err.message, 'error'); }
});

$all('.chip[data-filter]').forEach(chip => {
  chip.addEventListener('click', () => {
    $all('.chip[data-filter]').forEach(c => c.classList.remove('is-active'));
    chip.classList.add('is-active');
    state.taskFilter = chip.dataset.filter;
    renderTasks();
  });
});

// Tugas selesai disembunyikan dari daftar setelah 2 hari (data & statistik tetap tersimpan)
const DONE_VISIBLE_MS = 2 * 864e5;
const isExpiredDone = t => t.status === 'selesai' && t.completed_at && Date.now() - new Date(t.completed_at) > DONE_VISIBLE_MS;

function renderTasks() {
  const doneAll = state.tasks.filter(t => t.status === 'selesai').length;
  const clearBtn = $('#clearDoneBtn');
  clearBtn.classList.toggle('is-hidden', doneAll === 0);
  clearBtn.innerHTML = `<i class="fa-solid fa-broom"></i> Hapus Semua Selesai (${doneAll})`;
  let items = state.tasks.filter(t => !isExpiredDone(t));
  if (state.taskFilter === 'urgent') items = items.filter(t => t.priority === 'urgent');
  else if (state.taskFilter !== 'semua') items = items.filter(t => t.status === state.taskFilter);

  items.sort((a,b) => {
    if (a.status === 'selesai' && b.status !== 'selesai') return 1;
    if (b.status === 'selesai' && a.status !== 'selesai') return -1;
    if (!a.deadline) return 1;
    if (!b.deadline) return -1;
    return new Date(a.deadline) - new Date(b.deadline);
  });

  const wrap = $('#taskList');
  wrap.innerHTML = items.length ? items.map(t => {
    const c = fmtCountdown(t.deadline);
    return `<div class="task-item ${t.status === 'selesai' ? 'is-selesai' : ''}" data-id="${t.id}">
      <button class="task-check ${t.status === 'selesai' ? 'is-checked' : ''}" data-action="toggle" title="Tandai selesai">
        <i class="fa-solid fa-check"></i>
      </button>
      <div class="task-item__body">
        <p class="task-item__title">${escapeHtml(t.title)}</p>
        <div class="task-item__meta">
          <span class="badge-tag badge-tag--${t.priority === 'urgent' ? 'urgent' : 'normal'}">${t.priority === 'urgent' ? 'URGENT' : 'NORMAL'}</span>
          <span class="badge-tag badge-tag--status">${CATEGORY_LABEL[t.category] || t.category}</span>
          <span class="countdown ${c.urgent ? 'is-urgent' : ''}">${c.text}</span>
          <span>+${t.xp_reward} XP</span>
        </div>
      </div>
      <div class="task-item__actions">
        <button class="icon-btn" data-action="edit" title="Edit"><i class="fa-solid fa-pen"></i></button>
        <button class="icon-btn" data-action="delete" title="Hapus"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`;
  }).join('') : `<p class="empty-state">Belum ada tugas pada filter ini. Tambahkan tugas baru!</p>`;

  $all('.task-item', wrap).forEach(row => {
    const id = row.dataset.id;
    row.querySelector('[data-action="toggle"]').addEventListener('click', () => toggleTaskStatus(id));
    row.querySelector('[data-action="edit"]').addEventListener('click', () => openTaskModal(state.tasks.find(t => t.id == id)));
    row.querySelector('[data-action="delete"]').addEventListener('click', () => deleteTask(id));
  });
}

async function toggleTaskStatus(id) {
  const task = state.tasks.find(t => t.id == id);
  const nextStatus = task.status === 'selesai' ? 'belum' : 'selesai';
  try {
    const { user, leveledUp } = await Api.updateTaskStatus(id, nextStatus);
    state.user = user;
    await loadAllData();
    renderAll();
    if (nextStatus === 'selesai') {
      toast(`+${task.xp_reward} XP diperoleh! ⚡`, 'xp');
    }
    if (leveledUp) showLevelUp(user.level);
  } catch (err) { toast(err.message, 'error'); }
}

async function deleteTask(id) {
  if (!confirm('Hapus tugas ini?')) return;
  try {
    await Api.deleteTask(id);
    await loadAllData();
    renderDashboard(); renderTasks(); renderCharts();
    toast('Tugas dihapus');
  } catch (err) { toast(err.message, 'error'); }
}

function showLevelUp(level) {
  $('#levelupLevel').textContent = `Level ${level}`;
  $('#levelupOverlay').classList.remove('is-hidden');
}
$('#levelupClose').addEventListener('click', () => $('#levelupOverlay').classList.add('is-hidden'));

/* ============================ Profile ============================ */
function renderProfile() {
  const u = state.user;
  $('#profileUsername').textContent = u.username;
  $('#profileRank').textContent = `${u.rank} · Level ${u.level}`;
  const pct = Math.min(100, (u.xpIntoLevel / u.xpNeeded) * 100);
  $('#profileXpBar').style.width = pct + '%';
  $('#profileXpText').textContent = `${u.xpIntoLevel} / ${u.xpNeeded} XP menuju level berikutnya`;

  const img = $('#profileAvatarImg');
  const svg = $('#profileAvatarSvg');
  if (u.avatar_url) {
    img.src = u.avatar_url;
    img.classList.remove('is-hidden');
    svg.classList.add('is-hidden');
  } else {
    img.classList.add('is-hidden');
    svg.classList.remove('is-hidden');
  }

  const allBadges = [
    { id:'first_blood', name:'Langkah Pertama', desc:'Selesaikan tugas pertama', icon:'fa-shoe-prints' },
    { id:'grinder', name:'Sang Penggiat', desc:'10 tugas selesai', icon:'fa-fire' },
    { id:'task_master', name:'Task Master', desc:'50 tugas selesai', icon:'fa-crown' },
    { id:'no_deadline_missed', name:'No Deadline Missed', desc:'Tak pernah telat', icon:'fa-shield-halved' },
    { id:'master_rank', name:'Moon Master', desc:'Capai rank Master', icon:'fa-moon' },
  ];
  const earnedIds = new Set(u.badges.map(b => b.id));
  $('#badgeList').innerHTML = allBadges.map(b => `
    <div class="badge-item ${earnedIds.has(b.id) ? '' : 'is-locked'}">
      <i class="fa-solid ${b.icon}"></i>
      <p>${b.name}</p>
      <small>${b.desc}</small>
    </div>`).join('');
}

$('#avatarBtn').addEventListener('click', () => $('#avatarInput').click());
$('#avatarInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const btn = $('#avatarBtn');
  btn.disabled = true;
  try {
    const { avatar_url } = await Api.uploadAvatar(file);
    state.user.avatar_url = avatar_url;
    renderProfile();
    toast('Foto profil diperbarui ✅');
  } catch (err) { toast(err.message, 'error'); }
  finally { btn.disabled = false; }
});

/* ============================ Charts ============================ */
// Ukuran grafik diatur oleh kotak .chart-box (tinggi tetap), bukan oleh lebar layar
if (window.Chart) Chart.defaults.maintainAspectRatio = false;

function renderCharts() {
  const done = state.tasks.filter(t => t.status === 'selesai').length;
  const proses = state.tasks.filter(t => t.status === 'proses').length;
  const belum = state.tasks.filter(t => t.status === 'belum').length;

  const chartColors = { grid:'#223047', text:'#c7cedb' };

  destroyChart('status');
  state.charts.status = new Chart($('#statusChart'), {
    type: 'doughnut',
    data: {
      labels: ['Selesai','Proses','Belum'],
      datasets: [{ data:[done,proses,belum], backgroundColor:['#34d399','#f5c451','#ff4d6d'], borderWidth:0 }]
    },
    options: { plugins:{ legend:{ labels:{ color: chartColors.text } } } }
  });

  const catMap = {};
  state.tasks.forEach(t => { catMap[t.category] = (catMap[t.category]||0) + 1; });
  destroyChart('category');
  state.charts.category = new Chart($('#categoryChart'), {
    type: 'bar',
    data: {
      labels: Object.keys(catMap).map(k => CATEGORY_LABEL[k] || k),
      datasets: [{ label:'Jumlah Tugas', data:Object.values(catMap), backgroundColor:'#4f9eff', borderRadius:6 }]
    },
    options: {
      plugins:{ legend:{ display:false } },
      scales:{ x:{ ticks:{ color:chartColors.text }, grid:{ color:chartColors.grid } }, y:{ ticks:{ color:chartColors.text, precision:0 }, grid:{ color:chartColors.grid } } }
    }
  });

  fetchAndRenderXpChart(chartColors);
}

async function fetchAndRenderXpChart(chartColors) {
  try {
    const stats = await Api.getStats();
    const labels = [];
    const data = [];
    const map = new Map(stats.xpLast7Days.map(r => [r.d, r.xp]));
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0,10);
      labels.push(d.toLocaleDateString('id-ID', { weekday:'short' }));
      data.push(map.get(key) || 0);
    }
    destroyChart('xp');
    state.charts.xp = new Chart($('#xpChart'), {
      type: 'line',
      data: { labels, datasets: [{ label:'XP', data, borderColor:'#7ec8ff', backgroundColor:'rgba(126,200,255,.15)', fill:true, tension:.35 }] },
      options: {
        plugins:{ legend:{ display:false } },
        scales:{ x:{ ticks:{ color:chartColors.text }, grid:{ color:chartColors.grid } }, y:{ ticks:{ color:chartColors.text, precision:0 }, grid:{ color:chartColors.grid } } }
      }
    });
  } catch { /* silent */ }
}

function destroyChart(key) { if (state.charts[key]) { state.charts[key].destroy(); delete state.charts[key]; } }

/* ============================ Focus, Misi, Streak ============================ */
const dayKey = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
const QUESTS = [
  { id: 'tasks2',  title: 'Selesaikan 2 tugas hari ini', xp: 30, max: 2 },
  { id: 'focus30', title: 'Belajar selama 30 menit',     xp: 30, max: 30 },
  { id: 'ontime',  title: 'Selesaikan 1 tugas sebelum deadline', xp: 40, max: 1 },
];

function dailyStats() {
  const today = dayKey(new Date()), { sessions, progress } = state.activity;
  const done = progress.filter(r => r.event === 'task_completed' && dayKey(r.created_at) === today);
  return {
    tasks2: done.length,
    focus30: sessions.filter(s => dayKey(s.created_at) === today).reduce((n, s) => n + s.minutes, 0),
    ontime: done.filter(r => { const t = state.tasks.find(x => x.id === r.task_id); return t && t.deadline && new Date(t.deadline) >= new Date(r.created_at); }).length,
  };
}

// hari aktif = ada sesi fokus atau tugas selesai
function activityByDay() {
  const m = {};
  state.activity.sessions.forEach(s => { const k = dayKey(s.created_at); m[k] = (m[k] || 0) + s.minutes; });
  state.activity.progress.filter(r => r.event === 'task_completed').forEach(r => { const k = dayKey(r.created_at); m[k] = (m[k] || 0) + 15; });
  return m;
}

function calcStreak(byDay) {
  const day = n => dayKey(new Date(Date.now() - n * 864e5));
  let now = 0, i = byDay[day(0)] ? 0 : 1;           // hari ini belum belajar -> streak masih hidup sampai besok
  while (byDay[day(i)]) { now++; i++; }
  let best = 0, run = 0;
  for (let n = 119; n >= 0; n--) { run = byDay[day(n)] ? run + 1 : 0; best = Math.max(best, run); }
  return { now, best: Math.max(best, now) };
}

function renderFocusPage() {
  const courses = [...new Set([...state.schedules.map(s => s.course_name), ...state.notes.map(n => n.course), ...state.activity.sessions.map(s => s.course)].filter(Boolean))].sort();
  const cs = $('#focusCourse'), curCourse = cs.value;
  cs.innerHTML = '<option value="">Mata kuliah: Umum</option>' + courses.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  cs.value = curCourse;
  const stats = dailyStats(), today = dayKey(new Date());
  const claimed = new Set(state.activity.claims.filter(c => c.day === today).map(c => c.quest_id));
  $('#questList').innerHTML = QUESTS.map(q => {
    const val = Math.min(stats[q.id], q.max), ready = stats[q.id] >= q.max, got = claimed.has(q.id);
    return `<div class="quest ${got ? 'is-done' : ''}"><div class="quest__info"><strong>${q.title}</strong>
      <div class="quest__bar"><span style="width:${val / q.max * 100}%"></span></div>
      <small class="muted">${val}/${q.max} · +${q.xp} XP</small></div>
      <button type="button" class="btn btn--primary" data-quest="${q.id}" ${ready && !got ? '' : 'disabled'}>${got ? 'Diklaim ✓' : 'Klaim'}</button></div>`;
  }).join('');
  $all('[data-quest]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { const r = await Api.claimQuest(b.dataset.quest, today); state.user = r.user; renderTopXp(); renderProfile(); await loadAllData(); renderFocusPage(); toast(`Misi selesai! +${r.gained} XP 🎯`); }
    catch (e) { toast(e.message, 'error'); renderFocusPage(); }
  }));

  const byDay = activityByDay(), { now, best } = calcStreak(byDay);
  $('#streakNow').textContent = now; $('#streakBest').textContent = best;
  $('#streakReminder').classList.toggle('is-hidden', !!byDay[today]);
  let cells = '';
  for (let n = 27; n >= 0; n--) {
    const k = dayKey(new Date(Date.now() - n * 864e5)), v = byDay[k] || 0, lvl = v === 0 ? 0 : v < 30 ? 1 : v < 60 ? 2 : 3;
    cells += `<span class="heat__cell lv${lvl}" title="${k}: ${v} poin aktivitas"></span>`;
  }
  $('#heatGrid').innerHTML = cells;

  const weekAgo = Date.now() - 7 * 864e5;
  $('#weekMinutes').textContent = state.activity.sessions.filter(s => new Date(s.created_at) >= weekAgo).reduce((n, s) => n + s.minutes, 0);
  $('#focusHistory').innerHTML = state.activity.sessions.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8)
    .map(s => `<li><span>${new Date(s.created_at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><strong>${s.minutes} menit</strong></li>`).join('')
    || '<li class="muted">Belum ada sesi. Mulai fokus pertamamu!</li>';
}

/* ---- Timer Pomodoro (berbasis waktu akhir, tetap akurat walau tab di background) ---- */
const timer = { mode: 'focus', endAt: null, remaining: 25 * 60, tick: null };
const minsOf = id => Math.max(1, Math.min(+$(id).value || 25, id === '#breakMin' ? 60 : 180));
const fmtClock = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function timerReset() {
  clearInterval(timer.tick); timer.tick = null; timer.endAt = null;
  timer.remaining = (timer.mode === 'focus' ? minsOf('#focusMin') : minsOf('#breakMin')) * 60;
  $('#focusTime').textContent = fmtClock(timer.remaining);
  $('#focusStart').textContent = 'Mulai';
  $('#focusLabel').textContent = timer.mode === 'focus' ? 'Siap belajar' : 'Waktunya istirahat';
  document.title = 'Smart Study & Finance Planner — MoonKnight';
}

async function timerDone() {
  const wasFocus = timer.mode === 'focus', mins = minsOf('#focusMin');
  timerReset();
  if (wasFocus) {
    try { const r = await Api.finishFocus(mins, $('#focusCourse').value); state.user = r.user; renderTopXp(); renderProfile(); await loadAllData(); renderFocusPage(); toast(`Sesi selesai! +${r.gained} XP 📚`); }
    catch (e) { toast(e.message, 'error'); }
    setMode('break');
  } else { toast('Istirahat selesai. Siap fokus lagi? 🌙'); setMode('focus'); }
}

function setMode(m) {
  timer.mode = m;
  $all('[data-fmode]').forEach(c => c.classList.toggle('is-active', c.dataset.fmode === m));
  timerReset();
}

function timerToggle() {
  if (timer.tick) { timer.remaining = Math.max(0, Math.round((timer.endAt - Date.now()) / 1000)); clearInterval(timer.tick); timer.tick = null; $('#focusStart').textContent = 'Lanjut'; $('#focusLabel').textContent = 'Dijeda'; return; }
  timer.endAt = Date.now() + timer.remaining * 1000;
  $('#focusStart').textContent = 'Jeda'; $('#focusLabel').textContent = timer.mode === 'focus' ? 'Sedang fokus…' : 'Istirahat…';
  timer.tick = setInterval(() => {
    const left = Math.max(0, Math.round((timer.endAt - Date.now()) / 1000));
    $('#focusTime').textContent = fmtClock(left); document.title = `${fmtClock(left)} · Fokus`;
    if (left <= 0) timerDone();
  }, 250);
}

$('#focusStart').addEventListener('click', timerToggle);
$('#focusReset').addEventListener('click', timerReset);
$all('[data-fmode]').forEach(c => c.addEventListener('click', () => setMode(c.dataset.fmode)));
['#focusMin', '#breakMin'].forEach(id => $(id).addEventListener('change', () => { if (!timer.tick) timerReset(); }));
$('#focusZen').addEventListener('click', () => $('#focusCard').classList.toggle('is-zen'));
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#focusCard').classList.remove('is-zen'); });

/* ============================ Catatan ============================ */
let editingNote = null;

function renderNotes() {
  const sel = $('#noteTask'), cur = sel.value;
  sel.innerHTML = '<option value="">— Hubungkan ke tugas (opsional) —</option>' +
    state.tasks.map(t => `<option value="${t.id}">${escapeHtml(t.title)}</option>`).join('');
  sel.value = cur;

  const q = $('#noteSearch').value.trim().toLowerCase();
  const taskName = id => (state.tasks.find(t => t.id === id) || {}).title;
  const groups = {};
  state.notes.filter(n => !q || [n.title, n.course, n.body].join(' ').toLowerCase().includes(q))
    .forEach(n => (groups[n.course] = groups[n.course] || []).push(n));
  $('#noteList').innerHTML = Object.keys(groups).sort().map(c =>
    `<h4 class="note-course">${escapeHtml(c)}</h4>` + groups[c].map(n => `
      <article class="note">
        <div class="note__head"><strong>${escapeHtml(n.title)}</strong>
          <span><button type="button" class="icon-btn" data-note-edit="${n.id}" aria-label="Edit"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="icon-btn" data-note-del="${n.id}" aria-label="Hapus"><i class="fa-solid fa-trash"></i></button></span></div>
        <p class="note__body">${escapeHtml(n.body)}</p>
        ${n.task_id && taskName(n.task_id) ? `<small class="muted">🔗 Tugas: ${escapeHtml(taskName(n.task_id))}</small>` : ''}
        ${n.file_path ? `<div><button type="button" class="btn btn--ghost" data-note-file="${n.id}">📎 ${escapeHtml(n.file_name || 'Lampiran')}</button></div>` : ''}
      </article>`).join('')).join('') || '<p class="muted">Belum ada catatan.</p>';
}

function resetNoteForm() {
  editingNote = null;
  $('#noteForm').reset();
  $('#noteFormTitle').textContent = 'Catatan Baru';
  $('#noteCancel').classList.add('is-hidden');
}

$('#noteSearch').addEventListener('input', renderNotes);
$('#noteCancel').addEventListener('click', resetNoteForm);
$('#noteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#noteSave'); btn.disabled = true;
  try {
    await Api.saveNote({ course: $('#noteCourse').value.trim(), title: $('#noteTitle').value.trim(), body: $('#noteBody').value, task_id: $('#noteTask').value },
      $('#noteFile').files[0], editingNote);
    resetNoteForm(); await loadAllData(); renderNotes(); toast('Catatan disimpan 📝');
  } catch (err) { toast(err.message, 'error'); }
  finally { btn.disabled = false; }
});

$('#noteList').addEventListener('click', async (e) => {
  const btn = e.target.closest('button'); if (!btn) return;
  const find = id => state.notes.find(n => n.id === Number(id));
  try {
    if (btn.dataset.noteEdit) {
      editingNote = find(btn.dataset.noteEdit);
      $('#noteCourse').value = editingNote.course; $('#noteTitle').value = editingNote.title;
      $('#noteBody').value = editingNote.body; $('#noteTask').value = editingNote.task_id || '';
      $('#noteFormTitle').textContent = 'Edit Catatan'; $('#noteCancel').classList.remove('is-hidden');
      $('#noteForm').scrollIntoView({ behavior: 'smooth' });
    } else if (btn.dataset.noteDel) {
      if (!confirm('Hapus catatan ini?')) return;
      await Api.deleteNote(find(btn.dataset.noteDel)); await loadAllData(); renderNotes(); toast('Catatan dihapus');
    } else if (btn.dataset.noteFile) {
      const w = window.open('', '_blank');           // dibuka dulu agar tidak diblokir popup blocker
      try { const url = await Api.noteFileUrl(find(btn.dataset.noteFile).file_path); w.opener = null; w.location = url; }
      catch (err) { w.close(); throw err; }
    }
  } catch (err) { toast(err.message, 'error'); }
});

/* ============================ Laporan Mingguan ============================ */
function weekStart(offset) {                      // Senin 00:00 waktu lokal; offset 0 = minggu ini, 1 = minggu lalu
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * offset);
  return d;
}
function weekStats(offset) {
  const s = weekStart(offset), e = new Date(s); e.setDate(e.getDate() + 7);
  const inRange = x => { const t = new Date(x); return t >= s && t < e; };
  const sess = state.activity.sessions.filter(r => inRange(r.created_at));
  const done = state.activity.progress.filter(r => r.event === 'task_completed' && inRange(r.created_at));
  const byCourse = {};
  sess.forEach(r => { if (r.course) byCourse[r.course] = (byCourse[r.course] || 0) + r.minutes; });
  return {
    minutes: sess.reduce((n, r) => n + r.minutes, 0), tasks: done.length,
    days: new Set([...sess, ...done].map(r => dayKey(r.created_at))).size,
    top: Object.entries(byCourse).sort((a, b) => b[1] - a[1])[0] || null,
  };
}
const fmtMin = m => m >= 60 ? `${Math.floor(m / 60)} j ${m % 60} m` : `${m} m`;
const fmtDelta = (cur, prev) => prev === 0 ? (cur > 0 ? '▲ baru minggu ini' : 'sama seperti minggu lalu')
  : cur === prev ? 'sama seperti minggu lalu' : `${cur > prev ? '▲' : '▼'} ${Math.abs(Math.round((cur - prev) / prev * 100))}% vs minggu lalu`;

function renderReport() {
  const cur = weekStats(0), prev = weekStats(1), target = state.user.weekly_target || 300;
  $('#repTime').textContent = fmtMin(cur.minutes);   $('#repTimeD').textContent = fmtDelta(cur.minutes, prev.minutes);
  $('#repTasks').textContent = cur.tasks;            $('#repTasksD').textContent = fmtDelta(cur.tasks, prev.tasks);
  $('#repDays').textContent = `${cur.days}/7`;       $('#repDaysD').textContent = fmtDelta(cur.days, prev.days);
  $('#repTop').textContent = cur.top ? cur.top[0] : '—';
  $('#repTopD').textContent = cur.top ? `${fmtMin(cur.top[1])} · minggu lalu: ${prev.top ? prev.top[0] : '—'}` : 'Pilih mata kuliah saat sesi fokus';
  const pct = Math.min(100, Math.round(cur.minutes / target * 100)), left = target - cur.minutes;
  const daysLeft = 7 - ((new Date().getDay() + 6) % 7);
  $('#repBar').style.width = pct + '%';
  $('#repEval').textContent = left <= 0 ? `🎉 Target tercapai! ${fmtMin(cur.minutes)} dari target ${fmtMin(target)}.`
    : `${pct}% dari target ${fmtMin(target)}. Kurang ${fmtMin(left)} lagi (±${Math.ceil(left / daysLeft)} menit/hari selama ${daysLeft} hari).`;
  if (document.activeElement !== $('#weeklyTarget')) $('#weeklyTarget').value = +(target / 60).toFixed(1);
}
$('#weeklyTargetSave').addEventListener('click', async () => {
  try { state.user.weekly_target = await Api.setWeeklyTarget(parseFloat($('#weeklyTarget').value) * 60); renderReport(); toast('Target mingguan disimpan 🎯'); }
  catch (e) { toast(e.message, 'error'); }
});

/* ============================ Hadiah: Koin, Toko, Achievement ============================ */
// Harga HARUS sama dengan fungsi SQL shop_price() — server yang memverifikasi.
const SHOP = [
  { id: 'theme_forest',  slot: 'theme', name: 'Tema Hutan Malam',  icon: '🌲', price: 60 },
  { id: 'theme_crimson', slot: 'theme', name: 'Tema Bulan Merah',  icon: '🌑', price: 60 },
  { id: 'theme_gold',    slot: 'theme', name: 'Tema Emas Purnama', icon: '🌕', price: 120 },
  { id: 'frame_gold',    slot: 'frame', name: 'Bingkai Emas',      icon: '🥇', price: 80 },
  { id: 'frame_neon',    slot: 'frame', name: 'Bingkai Neon',      icon: '💠', price: 100 },
];
const TITLES = [[1, 'Murid Baru'], [3, 'Pemburu Deadline'], [5, 'Ksatria Bulan'], [8, 'Moon Master'], [12, 'Legenda Purnama']];

function achCtx() {
  const { sessions, progress } = state.activity;
  const ontime = progress.filter(r => { const t = state.tasks.find(x => x.id === r.task_id); return r.event === 'task_completed' && t && t.deadline && new Date(t.deadline) >= new Date(r.created_at); }).length;
  return {
    done: state.tasks.filter(t => t.status === 'selesai').length, ontime,
    minutes: sessions.reduce((n, s) => n + s.minutes, 0), longest: Math.max(0, ...sessions.map(s => s.minutes)),
    night: sessions.some(s => new Date(s.created_at).getHours() < 5),
    streak: calcStreak(activityByDay()).best, notes: state.notes.length,
    level: state.user.level, bought: state.purchases.length,
  };
}
const ACHIEVEMENTS = [
  { id: 'first',  icon: '🌱', name: 'Langkah Pertama',   desc: 'Selesaikan 1 tugas',          ok: c => c.done >= 1 },
  { id: 'ten',    icon: '⚔️', name: 'Sang Penggiat',     desc: 'Selesaikan 10 tugas',         ok: c => c.done >= 10 },
  { id: 'ontime', icon: '⏰', name: 'Tepat Waktu',        desc: '5 tugas selesai sebelum deadline', ok: c => c.ontime >= 5 },
  { id: 'f60',    icon: '📖', name: 'Jam Pertama',        desc: 'Belajar total 60 menit',      ok: c => c.minutes >= 60 },
  { id: 'f600',   icon: '🏃', name: 'Maraton 10 Jam',     desc: 'Belajar total 10 jam',        ok: c => c.minutes >= 600 },
  { id: 's3',     icon: '🔥', name: 'Api Kecil',          desc: 'Streak 3 hari',               ok: c => c.streak >= 3 },
  { id: 's7',     icon: '🌋', name: 'Api Besar',          desc: 'Streak 7 hari',               ok: c => c.streak >= 7 },
  { id: 'n5',     icon: '📚', name: 'Kolektor Catatan',   desc: 'Buat 5 catatan',              ok: c => c.notes >= 5 },
  { id: 'l5',     icon: '🌙', name: 'Ksatria Bulan',      desc: 'Capai level 5',               ok: c => c.level >= 5 },
  { id: 'owl',    icon: '🦉', name: 'Burung Hantu',       desc: 'Selesaikan sesi fokus lewat tengah malam', ok: c => c.night, secret: true },
  { id: 'iron',   icon: '🛡️', name: 'Tak Kenal Lelah',    desc: 'Satu sesi fokus ≥ 90 menit',  ok: c => c.longest >= 90, secret: true },
  { id: 'style',  icon: '🎨', name: 'Kolektor Gaya',      desc: 'Beli 3 item di toko',         ok: c => c.bought >= 3, secret: true },
];

function applyCosmetics() {
  const u = state.user;
  document.body.dataset.theme = (u.theme || 'default').replace('theme_', '');
  document.body.dataset.frame = (u.frame || 'default').replace('frame_', '');
}

function renderRewards() {
  const u = state.user, spent = state.purchases.reduce((n, id) => n + ((SHOP.find(s => s.id === id) || {}).price || 0), 0);
  const coins = Math.max(0, Math.floor(u.xp / 5) - spent);
  $('#rwCoins').textContent = coins;
  $('#rwTitle').textContent = TITLES.filter(t => u.level >= t[0]).pop()[1];
  $('#shopGrid').innerHTML = SHOP.map(s => {
    const owned = state.purchases.includes(s.id), on = u[s.slot] === s.id;
    return `<div class="shop-item ${on ? 'is-on' : ''}"><div class="shop-item__icon">${s.icon}</div><strong>${s.name}</strong>
      <button type="button" class="btn ${owned ? 'btn--ghost' : 'btn--primary'}" data-shop="${s.id}" ${!owned && coins < s.price ? 'disabled' : ''}>
      ${on ? 'Dipakai ✓' : owned ? 'Pakai' : `🪙 ${s.price}`}</button></div>`;
  }).join('') + `<div class="shop-item"><div class="shop-item__icon">↺</div><strong>Kembali ke default</strong>
    <button type="button" class="btn btn--ghost" data-shop="reset">Reset tampilan</button></div>`;
  const ctx = achCtx(), got = ACHIEVEMENTS.filter(a => a.ok(ctx));
  $('#achCount').textContent = `${got.length}/${ACHIEVEMENTS.length}`;
  $('#achGrid').innerHTML = ACHIEVEMENTS.map(a => {
    const ok = got.includes(a);
    return `<div class="shop-item ${ok ? 'is-on' : 'is-locked'}"><div class="shop-item__icon">${ok || !a.secret ? a.icon : '❓'}</div>
      <strong>${ok || !a.secret ? a.name : 'Achievement Rahasia'}</strong><small class="muted">${ok || !a.secret ? a.desc : 'Terus belajar untuk membukanya…'}</small></div>`;
  }).join('');
  applyCosmetics();
}

$('#shopGrid').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-shop]'); if (!b) return;
  b.disabled = true;
  try {
    if (b.dataset.shop === 'reset') { await Api.equipItem('theme', 'default'); state.user = await Api.equipItem('frame', 'default'); }
    else {
      const item = SHOP.find(s => s.id === b.dataset.shop);
      if (!state.purchases.includes(item.id)) { await Api.buyItem(item.id); state.purchases = await Api.getPurchases(); toast(`${item.name} dibeli! 🛍️`); }
      state.user = await Api.equipItem(item.slot, item.id);
    }
  } catch (err) { toast(err.message, 'error'); }
  renderRewards();
});

$('#clearDoneBtn').addEventListener('click', async () => {
  const n = state.tasks.filter(t => t.status === 'selesai').length;
  if (!n || !confirm(`Hapus ${n} tugas yang sudah selesai? Tindakan ini tidak bisa dibatalkan.`)) return;
  const btn = $('#clearDoneBtn'); btn.disabled = true;
  try { const r = await Api.deleteCompletedTasks(); await loadAllData(); renderAll(); toast(`${r.deleted} tugas selesai dihapus 🧹`); }
  catch (e) { toast(e.message, 'error'); }
  finally { btn.disabled = false; }
});

/* ============================ Pengingat deadline (< 24 jam) ============================ */
// Notifikasi browser hanya berjalan selama aplikasi terbuka di tab (tanpa server push).
const REMIND_MS = 24 * 3600e3;
const notifiedMem = new Set();

function dueSoon() {
  const now = Date.now();
  return state.tasks.filter(t => t.status !== 'selesai' && t.deadline && new Date(t.deadline) - now <= REMIND_MS)
    .sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
}
function leftText(t) {
  const ms = new Date(t.deadline) - Date.now(), abs = Math.abs(ms);
  const m = Math.floor(abs / 6e4), d = Math.floor(m / 1440), j = Math.floor((m % 1440) / 60);
  const txt = d ? `${d} hari ${j} jam` : j ? `${j} jam ${m % 60} menit` : `${m} menit`;
  return ms < 0 ? `Terlambat ${txt}` : `${txt} lagi`;
}

function renderReminders() {
  const list = dueSoon();
  $('#deadlineAlert').classList.toggle('has-items', list.length > 0);
  $('#deadlineAlertList').innerHTML = list.map(t =>
    `<li><span>${escapeHtml(t.title)}</span><strong class="${new Date(t.deadline) < Date.now() ? 'is-late' : ''}">${leftText(t)}</strong></li>`).join('')
    || '<li class="muted">Tidak ada deadline dalam 24 jam ke depan 🌙</li>';
  $('#notifBtn').classList.toggle('is-hidden', !('Notification' in window) || Notification.permission !== 'default');
}

function checkReminders() {
  if (!state.user) return;
  const fresh = dueSoon().filter(t => new Date(t.deadline) > Date.now()).filter(t => {
    const key = `mk-notified:${t.id}:${t.deadline}`;
    if (notifiedMem.has(key)) return false;
    notifiedMem.add(key);
    try { if (localStorage.getItem(key)) return false; localStorage.setItem(key, '1'); } catch { /* storage tidak tersedia */ }
    return true;
  });
  if (!fresh.length) return;
  toast(`⏰ ${fresh.length} tugas deadline &lt; 24 jam: ${fresh.slice(0, 2).map(t => escapeHtml(t.title)).join(', ')}${fresh.length > 2 ? '…' : ''}`);
  if ('Notification' in window && Notification.permission === 'granted') {
    fresh.forEach(t => new Notification('⏰ Deadline kurang dari 24 jam', { body: `${t.title} — ${leftText(t)}`, icon: 'apple-touch-icon.png', tag: `mk-${t.id}` }));
  }
}

$('#notifBtn').addEventListener('click', async () => {
  const r = await Notification.requestPermission();
  toast(r === 'granted' ? 'Notifikasi browser aktif 🔔' : 'Notifikasi tidak diizinkan di browser', r === 'granted' ? '' : 'error');
  renderReminders(); checkReminders();
});
setInterval(() => { if (state.user) { renderReminders(); checkReminders(); } }, 60000);

/* ============================ Keuangan ============================ */
const rupiah = n => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);
const FIN_CATS = {
  income:  ['Uang bulanan', 'Beasiswa', 'Freelance', 'Hadiah / Lainnya'],
  expense: ['Makanan & Minuman', 'Transportasi', 'Kebutuhan Kuliah', 'Hiburan', 'Internet & Pulsa', 'Kebutuhan Pribadi', 'Kos & Tagihan'],
};
let finChart = null;

function fillTxCategories() {
  $('#txCategory').innerHTML = FIN_CATS[$('#txType').value].map(c => `<option>${c}</option>`).join('');
}
function spentByCategory(month) {
  const m = {};
  state.fin.tx.filter(t => t.type === 'expense' && t.tx_date.slice(0, 7) === month).forEach(t => { m[t.category] = (m[t.category] || 0) + Number(t.amount); });
  return m;
}

function renderFinance() {
  const { tx, budgets } = state.fin, month = dayKey(new Date()).slice(0, 7);
  if (!$('#txDate').value) $('#txDate').value = dayKey(new Date());
  if (!$('#txCategory').options.length) fillTxCategories();
  const sum = (type, mm) => tx.filter(t => t.type === type && (!mm || t.tx_date.slice(0, 7) === mm)).reduce((n, t) => n + Number(t.amount), 0);
  $('#finBalance').textContent = rupiah(sum('income') - sum('expense'));
  $('#finIncome').textContent = rupiah(sum('income', month));
  $('#finExpense').textContent = rupiah(sum('expense', month));

  const spent = spentByCategory(month), totalLimit = budgets.reduce((n, b) => n + Number(b.amount), 0);
  const spentBudgeted = budgets.reduce((n, b) => n + (spent[b.category] || 0), 0);
  $('#finLeft').textContent = budgets.length ? rupiah(totalLimit - spentBudgeted) : '—';
  $('#finLeftD').textContent = budgets.length ? `dari anggaran ${rupiah(totalLimit)}` : 'Atur anggaran di Budget Planner';

  $('#budgetList').innerHTML = FIN_CATS.expense.map(cat => {
    const b = budgets.find(x => x.category === cat), used = spent[cat] || 0, pct = b ? Math.round(used / b.amount * 100) : 0;
    const cls = pct >= 100 ? 'bar-over' : pct >= 80 ? 'bar-warn' : '';
    const msg = !b ? '' : pct >= 100 ? '🚨 Melebihi batas!' : pct >= 80 ? '⚠️ Mendekati batas' : '';
    return `<div class="bud-row"><div class="bud-row__top"><strong>${cat}</strong>
      <input type="number" class="rep-input" min="0" step="any" placeholder="Batas Rp" value="${b ? b.amount : ''}" data-budget="${cat}"></div>
      <div class="quest__bar ${cls}"><span style="width:${Math.min(pct, 100)}%"></span></div>
      <small class="muted">${rupiah(used)}${b ? ` / ${rupiah(b.amount)} (${pct}%)` : ' · belum ada batas'} ${msg}</small></div>`;
  }).join('');

  $('#txList').innerHTML = tx.slice(0, 10).map(t => `<li><span>${escapeHtml(t.category)}<br><small class="muted">${t.tx_date} · ${escapeHtml(t.method || '-')}${t.note ? ' · ' + escapeHtml(t.note) : ''}</small></span>
    <span><strong class="${t.type === 'income' ? 'fin-in' : 'fin-out'}">${t.type === 'income' ? '+' : '−'}${rupiah(t.amount)}</strong>
    <button type="button" class="icon-btn" data-txdel="${t.id}" aria-label="Hapus"><i class="fa-solid fa-trash"></i></button></span></li>`).join('')
    || '<li class="muted">Belum ada transaksi.</li>';

  $('#txRecent').innerHTML = tx.slice(0, 6).map(t => `<li><span>${escapeHtml(t.category)}<br><small class="muted">${t.tx_date} · ${escapeHtml(t.method || '-')}</small></span><strong class="${t.type === 'income' ? 'fin-in' : 'fin-out'}">${t.type === 'income' ? '+' : '−'}${rupiah(t.amount)}</strong></li>`).join('') || '<li class="muted">Belum ada transaksi.</li>';

  if (window.Chart) {
    const months = [...Array(6)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i)); return dayKey(d).slice(0, 7); });
    if (finChart) finChart.destroy();
    finChart = new Chart($('#finChart'), { type: 'bar', data: { labels: months,
      datasets: [{ label: 'Pemasukan', data: months.map(m => sum('income', m)), backgroundColor: '#3ddc97' },
                 { label: 'Pengeluaran', data: months.map(m => sum('expense', m)), backgroundColor: '#ff6b81' }] },
      options: { plugins: { legend: { labels: { color: '#cfd8ea' } } }, scales: { x: { ticks: { color: '#9fb0cc' } }, y: { ticks: { color: '#9fb0cc' }, beginAtZero: true } } } });
  }
}

$('#txType').addEventListener('change', fillTxCategories);
$('#txForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = { type: $('#txType').value, category: $('#txCategory').value, amount: $('#txAmount').value, tx_date: $('#txDate').value, method: $('#txMethod').value, note: $('#txNote').value.trim() };
  try {
    await Api.addTransaction(t);
    $('#txAmount').value = ''; $('#txNote').value = '';
    await loadAllData(); renderAll(); toast('Transaksi disimpan 💸');
    const b = state.fin.budgets.find(x => x.category === t.category);
    if (t.type === 'expense' && b) {
      const pct = Math.round((spentByCategory(dayKey(new Date()).slice(0, 7))[t.category] || 0) / b.amount * 100);
      if (pct >= 100) toast(`🚨 Anggaran ${escapeHtml(t.category)} sudah melebihi batas (${pct}%)!`, 'error');
      else if (pct >= 80) toast(`⚠️ Anggaran ${escapeHtml(t.category)} sudah ${pct}% terpakai`, 'error');
    }
  } catch (err) { toast(err.message, 'error'); }
});
$('#txList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-txdel]'); if (!b || !confirm('Hapus transaksi ini?')) return;
  try { await Api.deleteTransaction(b.dataset.txdel); await loadAllData(); renderAll(); } catch (err) { toast(err.message, 'error'); }
});
$('#budgetList').addEventListener('change', async (e) => {
  const inp = e.target.closest('[data-budget]'); if (!inp) return;
  try { await Api.saveBudget(inp.dataset.budget, inp.value, state.fin.budgets.find(x => x.category === inp.dataset.budget)); await loadAllData(); renderAll(); toast('Anggaran disimpan 🎯'); }
  catch (err) { toast(err.message, 'error'); }
});

/* ============================ Saving Goals ============================ */
function renderGoals() {
  $('#goalList').innerHTML = state.goals.map(g => {
    const pct = Math.min(100, Math.round(g.saved_amount / g.target_amount * 100)), left = Math.max(0, g.target_amount - g.saved_amount);
    let hint = left === 0 ? '🎉 Target tercapai!' : '';
    if (left && g.target_date) {
      const d = Math.ceil((new Date(g.target_date + 'T00:00') - Date.now()) / 864e5);
      hint = d < 0 ? `⚠️ Sudah lewat ${-d} hari dari target` : `${d} hari lagi · perlu ±${rupiah(Math.ceil(left / Math.max(1, d / 30)))}/bulan`;
    }
    return `<div class="bud-row">${g.image_url ? `<img class="goal-img" src="${escapeHtml(g.image_url)}" alt="">` : ''}<div class="bud-row__top"><strong>${escapeHtml(g.name)}</strong>
      <button type="button" class="icon-btn" data-goaldel="${g.id}" aria-label="Hapus"><i class="fa-solid fa-trash"></i></button></div>
      <div class="quest__bar"><span style="width:${pct}%"></span></div>
      <small class="muted">${rupiah(g.saved_amount)} / ${rupiah(g.target_amount)} (${pct}%)${g.target_date ? ' · target ' + g.target_date : ''}<br>${hint}</small>
      ${left ? `<div class="bud-row__top"><input type="number" class="rep-input" min="1" step="any" placeholder="Setor Rp" data-goalin="${g.id}"><button type="button" class="btn btn--ghost" data-goaldep="${g.id}">+ Setor</button></div>` : ''}<button type="button" class="btn btn--ghost goal-imgbtn" data-goalimg="${g.id}">🖼️ ${g.image_url ? 'Ganti' : 'Tambah'} gambar</button></div>`;
  }).join('') || '<p class="muted">Belum ada target tabungan.</p>';
}
$('#goalForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await Api.addGoal({ name: $('#goalName').value.trim(), target: $('#goalTarget').value, saved: $('#goalSaved').value, date: $('#goalDate').value, image: $('#goalImage').files[0] });
    $('#goalForm').reset(); await loadAllData(); renderAll(); toast('Target tabungan dibuat 🎯'); }
  catch (err) { toast(err.message, 'error'); }
});
$('#goalList').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.goaldel) { if (!confirm('Hapus target tabungan ini?')) return; await Api.deleteGoal(state.goals.find(g => g.id === Number(b.dataset.goaldel))); }
    else if (b.dataset.goaldep) { await Api.depositGoal(state.goals.find(g => g.id === Number(b.dataset.goaldep)), $(`[data-goalin="${b.dataset.goaldep}"]`).value); toast('Setoran tercatat 💰'); }
    else return;
    await loadAllData(); renderAll();
  } catch (err) { toast(err.message, 'error'); }
});

let goalImgId = null;
$('#goalList').addEventListener('click', (e) => { const b = e.target.closest('[data-goalimg]'); if (!b) return; goalImgId = Number(b.dataset.goalimg); $('#goalImgInput').click(); });
$('#goalImgInput').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { await Api.setGoalImage(state.goals.find(g => g.id === goalImgId), f); await loadAllData(); renderAll(); toast('Gambar diperbarui 🖼️'); }
  catch (err) { toast(err.message, 'error'); }
});

/* ============================ Transaksi Berulang ============================ */
let editingRec = null;
function resetRecForm() {
  editingRec = null; $('#recForm').reset(); $('#recStart').value = dayKey(new Date());
  $('#recCategory').innerHTML = FIN_CATS.expense.map(c => `<option>${c}</option>`).join('');
  $('#recFormTitle').textContent = 'Transaksi Berulang Baru'; $('#recSave').textContent = 'Simpan Jadwal'; $('#recCancel').classList.add('is-hidden');
}
function renderRecurring() {
  if (!$('#recStart').value) $('#recStart').value = dayKey(new Date());
  if (!$('#recCategory').options.length) $('#recCategory').innerHTML = FIN_CATS[$('#recType').value].map(c => `<option>${c}</option>`).join('');
  const dueIn = t => Math.round((new Date(t.next_date + 'T00:00') - new Date().setHours(0, 0, 0, 0)) / 864e5);
  const dueText = t => { const d = dueIn(t); return d <= 0 ? 'hari ini' : d === 1 ? 'besok' : `${d} hari lagi`; };
  $('#recList').innerHTML = state.rec.map(t => `<li><span>${escapeHtml(t.note || t.category)}<br><small class="muted">${t.frequency === 'monthly' ? 'Bulanan' : 'Mingguan'} · berikutnya ${t.next_date} (${dueText(t)})</small></span>
    <span><strong class="${t.type === 'income' ? 'fin-in' : 'fin-out'}">${t.type === 'income' ? '+' : '−'}${rupiah(t.amount)}</strong>
    <button type="button" class="icon-btn" data-recedit="${t.id}" aria-label="Edit"><i class="fa-solid fa-pen"></i></button>
    <button type="button" class="icon-btn" data-recdel="${t.id}" aria-label="Hentikan"><i class="fa-solid fa-trash"></i></button></span></li>`).join('')
    || '<li class="muted">Belum ada jadwal.</li>';
  if (!state.recToast && state.rec.length) {       // pengingat: jatuh tempo dalam 3 hari
    state.recToast = true;
    const soon = state.rec.filter(t => dueIn(t) <= 3);
    if (soon.length) toast(`🔔 Segera jatuh tempo: ${soon.slice(0, 3).map(t => `${escapeHtml(t.note || t.category)} (${dueText(t)})`).join(', ')}`);
  }
}
$('#recType').addEventListener('change', () => { $('#recCategory').innerHTML = FIN_CATS[$('#recType').value].map(c => `<option>${c}</option>`).join(''); });
$('#recForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { const rec = { type: $('#recType').value, category: $('#recCategory').value, amount: $('#recAmount').value, note: $('#recNote').value.trim(), method: $('#recMethod').value, frequency: $('#recFreq').value, next_date: $('#recStart').value };
    if (editingRec) await Api.updateRecurring(editingRec.id, rec); else await Api.addRecurring(rec);
    const wasEdit = !!editingRec; resetRecForm(); await loadAllData(); renderAll(); toast(wasEdit ? 'Jadwal diperbarui ✏️' : 'Jadwal disimpan 🔁'); }
  catch (err) { toast(err.message, 'error'); }
});
$('#recCancel').addEventListener('click', resetRecForm);
$('#recList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-recedit]'); if (!b) return;
  const t = state.rec.find(x => x.id === Number(b.dataset.recedit)); if (!t) return;
  editingRec = t; $('#recType').value = t.type;
  $('#recCategory').innerHTML = FIN_CATS[t.type].map(c => `<option>${c}</option>`).join(''); $('#recCategory').value = t.category;
  $('#recNote').value = t.note || ''; $('#recAmount').value = t.amount; $('#recFreq').value = t.frequency;
  $('#recStart').value = t.next_date; $('#recMethod').value = t.method || 'Transfer Bank';
  $('#recFormTitle').textContent = 'Edit Transaksi Berulang'; $('#recSave').textContent = 'Simpan Perubahan'; $('#recCancel').classList.remove('is-hidden');
  $('#recForm').scrollIntoView({ behavior: 'smooth' });
});
$('#recList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-recdel]'); if (!b || !confirm('Hentikan transaksi berulang ini?')) return;
  try { await Api.deleteRecurring(b.dataset.recdel); await loadAllData(); renderAll(); } catch (err) { toast(err.message, 'error'); }
});

/* ============================ Ringkasan: anggaran, tabungan, transaksi berulang (hanya tampil) ============================ */
function renderSummary() {
  const spent = spentByCategory(dayKey(new Date()).slice(0, 7));
  $('#sumBudget').innerHTML = state.fin.budgets.map(b => {
    const used = spent[b.category] || 0, pct = Math.round(used / b.amount * 100);
    const cls = pct >= 100 ? 'bar-over' : pct >= 80 ? 'bar-warn' : '', msg = pct >= 100 ? '🚨 Melebihi batas' : pct >= 80 ? '⚠️ Mendekati batas' : '';
    return `<div class="bud-row"><div class="bud-row__top"><strong>${escapeHtml(b.category)}</strong><small class="muted">${pct}%</small></div>
      <div class="quest__bar ${cls}"><span style="width:${Math.min(pct, 100)}%"></span></div><small class="muted">${rupiah(used)} / ${rupiah(b.amount)} ${msg}</small></div>`;
  }).join('') || '<p class="muted">Belum ada anggaran. Atur di menu Anggaran.</p>';

  $('#sumGoals').innerHTML = state.goals.map(g => {
    const pct = Math.min(100, Math.round(g.saved_amount / g.target_amount * 100));
    return `<div class="bud-row sum-goal">${g.image_url ? `<img class="goal-thumb" src="${escapeHtml(g.image_url)}" alt="">` : ''}
      <div class="sum-goal__body"><div class="bud-row__top"><strong>${escapeHtml(g.name)}</strong><small class="muted">${pct}%</small></div>
      <div class="quest__bar"><span style="width:${pct}%"></span></div>
      <small class="muted">${rupiah(g.saved_amount)} / ${rupiah(g.target_amount)}${g.target_date ? ' · target ' + g.target_date : ''}</small></div></div>`;
  }).join('') || '<p class="muted">Belum ada target tabungan.</p>';

  const today = new Date().setHours(0, 0, 0, 0);
  $('#sumRec').innerHTML = state.rec.slice(0, 6).map(t => {
    const d = Math.round((new Date(t.next_date + 'T00:00') - today) / 864e5);
    return `<li><span>${escapeHtml(t.note || t.category)}<br><small class="muted">${t.frequency === 'monthly' ? 'Bulanan' : 'Mingguan'} · ${t.next_date} (${d <= 0 ? 'hari ini' : d === 1 ? 'besok' : d + ' hari lagi'})</small></span>
      <strong class="${t.type === 'income' ? 'fin-in' : 'fin-out'}">${t.type === 'income' ? '+' : '−'}${rupiah(t.amount)}</strong></li>`;
  }).join('') || '<li class="muted">Belum ada jadwal berulang.</li>';
}
// Tombol "Kelola →" membuka menu terkait (tambah/edit tetap di menu masing-masing)
$all('[data-goto]').forEach(b => b.addEventListener('click', () => document.querySelector(`.nav-item[data-view="${b.dataset.goto}"]`).click()));

/* ============================ Navigation ============================ */
const VIEW_TITLES = {
  dashboard: ['Dashboard','Ringkasan aktivitas malam ini'],
  jadwal: ['Jadwal Kuliah','Atur kelasmu minggu ini'],
  tugas: ['Tugas','Kalahkan deadline satu per satu'],
  fokus: ['Fokus & Misi','Belajar, selesaikan misi, jaga streak'],
  catatan: ['Catatan','Ringkasan materi per mata kuliah'],
  laporan: ['Laporan Mingguan','Hasil belajarmu minggu ini'],
  keuangan: ['Keuangan','Ringkasan kondisi keuanganmu'],
  transaksi: ['Transaksi','Catat pemasukan dan pengeluaran'],
  anggaran: ['Anggaran','Atur batas pengeluaran bulanan'],
  tabungan: ['Tabungan','Wujudkan target tabunganmu'],
  berulang: ['Transaksi Berulang','Tagihan dan pemasukan terjadwal'],
  hadiah: ['Hadiah','Koin, toko, dan achievement'],
  statistik: ['Statistik','Pantau progres perjuanganmu'],
  profile: ['Profile','Level, rank, dan pencapaianmu'],
};

$all('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    $all('.nav-item').forEach(i => i.classList.remove('is-active'));
    item.classList.add('is-active');
    const view = item.dataset.view;
    $all('.view').forEach(v => v.classList.remove('is-active'));
    $(`#view-${view}`).classList.add('is-active');
    const [title, sub] = VIEW_TITLES[view];
    $('#viewTitle').textContent = title;
    $('#viewSubtitle').textContent = sub;
  });
});

/* ============================ Modal helpers ============================ */
function openModal(id) {
  $('#modalBackdrop').classList.remove('is-hidden');
  $all('.modal').forEach(m => m.classList.remove('is-open'));
  $(`#${id}`).classList.add('is-open');
}
function closeModal() {
  $('#modalBackdrop').classList.add('is-hidden');
  $all('.modal').forEach(m => m.classList.remove('is-open'));
}
$('#modalBackdrop').addEventListener('click', (e) => { if (e.target.id === 'modalBackdrop') closeModal(); });
$all('[data-close-modal]').forEach(btn => btn.addEventListener('click', closeModal));

/* ============================ Spotify / Fokus Audio ============================ */
// Pemutar mengambang. Iframe hanya dibuat saat pertama kali dibuka, dan TIDAK dihapus saat
// panel disembunyikan, sehingga musik tetap berjalan sambil kamu pindah halaman.
const audio = { playlist: $('[data-playlist]').dataset.playlist, loaded: false };

function renderSpotify() {
  $('#spotifyEmbedWrap').innerHTML =
    `<iframe title="Pemutar Spotify" style="border-radius:12px;border:0" ` +
    `src="https://open.spotify.com/embed/playlist/${audio.playlist}?utm_source=generator&theme=0" ` +
    `width="100%" height="352" allowfullscreen ` +
    `allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>`;
  audio.loaded = true;
}

function setAudioDock(open) {
  const dock = $('#audioDock');
  dock.classList.toggle('is-collapsed', !open);
  dock.inert = !open;
  dock.setAttribute('aria-hidden', String(!open));
  const toggle = $('#audioFab');
  toggle.classList.toggle('is-active', open);
  toggle.setAttribute('aria-expanded', String(open));
  if (open && !audio.loaded) renderSpotify();
}

$('#audioFab').addEventListener('click', () => setAudioDock($('#audioDock').classList.contains('is-collapsed')));
$('#audioClose').addEventListener('click', () => setAudioDock(false));
$all('[data-playlist]').forEach(chip => {
  chip.addEventListener('click', () => {
    if (chip.dataset.playlist === audio.playlist && audio.loaded) return;
    $all('[data-playlist]').forEach(c => c.classList.remove('is-active'));
    chip.classList.add('is-active');
    audio.playlist = chip.dataset.playlist;
    renderSpotify();
  });
});

/* ============================ Boot ============================ */
initAuthTabs();

(async function boot() {
  if (!Api.isConfigured) {
    $('#loginError').textContent = 'Supabase belum dikonfigurasi. Isi SUPABASE_URL dan SUPABASE_ANON_KEY di js/config.js.';
    return;
  }
  try {
    const { user } = await Api.me();
    await enterApp(user);
  } catch (e) {
    // "Belum login" = normal, tampilkan auth gate. Error lain harus terlihat, bukan ditelan diam-diam.
    if (!/Belum login/i.test((e && e.message) || '')) { console.error(e); toast(`Gagal memuat data: ${e.message}`, 'error'); }
  }
})();
