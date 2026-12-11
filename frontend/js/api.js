// Lapisan komunikasi ke Supabase (Auth + Postgres + Storage).
// Antarmuka `Api` dibuat sama seperti versi Express lama, jadi app.js hampir tidak berubah.
(function () {
  const cfg = window.APP_CONFIG || {};
  const isConfigured =
    !!cfg.SUPABASE_URL && !!cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes('YOUR-PROJECT') && !cfg.SUPABASE_ANON_KEY.includes('YOUR-ANON');

  // Hanya ambil "https://xxxx.supabase.co" — buang path tambahan (mis. /rest/v1/) dan spasi
  // yang sering ikut tersalin dari dashboard dan menyebabkan "Invalid path specified in request URL".
  function cleanUrl(u) {
    try { return new URL(String(u).trim()).origin; } catch { return String(u).trim(); }
  }

  const sb = isConfigured && window.supabase
    ? window.supabase.createClient(cleanUrl(cfg.SUPABASE_URL), String(cfg.SUPABASE_ANON_KEY).trim())
    : null;

  const NOTE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const AVATAR_BUCKET = 'avatars';
  const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
  const AVATAR_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

  function requireClient() {
    if (!sb) throw new Error('Supabase belum dikonfigurasi. Isi SUPABASE_URL dan SUPABASE_ANON_KEY di js/config.js.');
    return sb;
  }

  // Terjemahkan pesan error Supabase ke bahasa Indonesia
  function friendly(err) {
    const msg = (err && err.message) || String(err);
    if (/invalid login credentials/i.test(msg)) return 'Email atau password salah.';
    if (/already registered|already been registered/i.test(msg)) return 'Email sudah terdaftar.';
    if (/email not confirmed/i.test(msg)) return 'Email belum dikonfirmasi. Cek inbox kamu.';
    if (/password should be at least/i.test(msg)) return 'Password minimal 6 karakter.';
    if (/rate limit|too many/i.test(msg)) return 'Terlalu banyak percobaan. Coba lagi beberapa saat lagi.';
    if (/failed to fetch|networkerror/i.test(msg)) return 'Tidak bisa terhubung ke server. Periksa koneksi internet.';
    return msg;
  }

  async function run(promise) {
    const { data, error } = await promise;
    if (error) throw new Error(friendly(error));
    return data;
  }

  function toUser(profile, authUser) {
    const { level, xpIntoLevel, xpNeeded } = Gamify.calcLevel(profile.xp);
    return {
      id: profile.id,
      username: profile.username,
      email: authUser ? authUser.email : '',
      xp: profile.xp,
      level, xpIntoLevel, xpNeeded,
      rank: Gamify.rankFromLevel(level),
      badges: profile.badges || [],
      avatar_url: profile.avatar_url || null,
      weekly_target: profile.weekly_target_minutes || 300,
      theme: profile.active_theme || 'default',
      frame: profile.active_frame || 'default',
      role: profile.role,
    };
  }

  async function loadUser() {
    const client = requireClient();
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error('Belum login.');
    const profile = await run(client.from('profiles').select('*').eq('id', session.user.id).single());
    return toUser(profile, session.user);
  }

  // <input type="datetime-local"> memberi waktu lokal tanpa zona -> simpan sebagai ISO (UTC)
  function normDeadline(v) {
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d) ? null : d.toISOString();
  }

  function pick(obj, keys) {
    const out = {};
    keys.forEach(k => { if (obj[k] !== undefined) out[k] = obj[k]; });
    return out;
  }

  const TASK_FIELDS = ['title', 'category', 'priority', 'deadline', 'xp_reward'];
  const SCHEDULE_FIELDS = ['course_name', 'day_of_week', 'start_time', 'end_time', 'room', 'color'];

  const Api = {
    isConfigured,

    /* ---------------- Auth ---------------- */
    async register({ username, email, password }) {
      const client = requireClient();
      if (!username || !email || !password) throw new Error('Username, email, dan password wajib diisi.');
      if (password.length < 6) throw new Error('Password minimal 6 karakter.');
      const { data, error } = await client.auth.signUp({
        email, password, options: { data: { username } },
      });
      if (error) throw new Error(friendly(error));
      // Email yang sudah terdaftar: Supabase tidak mengirim error, tapi identities kosong
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error('Email sudah terdaftar.');
      }
      if (!data.session) {
        throw new Error('Akun dibuat! Cek email kamu untuk konfirmasi, lalu masuk.');
      }
      return { user: await loadUser() };
    },

    async login({ email, password }) {
      const client = requireClient();
      const { error } = await client.auth.signInWithPassword({ email, password: password || '' });
      if (error) throw new Error(friendly(error));
      return { user: await loadUser() };
    },

    async logout() {
      if (!sb) return { ok: true };
      await sb.auth.signOut();
      return { ok: true };
    },

    async me() { return { user: await loadUser() }; },

    /* ---------------- Jadwal ---------------- */
    async getSchedules() {
      const rows = await run(requireClient().from('schedules').select('*')
        .order('day_of_week').order('start_time'));
      return { schedules: rows };
    },
    async createSchedule(payload) {
      const body = pick(payload, SCHEDULE_FIELDS);
      if (!body.course_name || body.day_of_week === undefined || !body.start_time || !body.end_time) {
        throw new Error('Data jadwal tidak lengkap.');
      }
      const row = await run(requireClient().from('schedules').insert(body).select().single());
      return { schedule: row };
    },
    async updateSchedule(id, payload) {
      const row = await run(requireClient().from('schedules')
        .update(pick(payload, SCHEDULE_FIELDS)).eq('id', id).select().single());
      return { schedule: row };
    },
    async deleteSchedule(id) {
      await run(requireClient().from('schedules').delete().eq('id', id));
      return { ok: true };
    },

    /* ---------------- Tugas ---------------- */
    async getTasks() {
      const rows = await run(requireClient().from('tasks').select('*')
        .order('deadline', { ascending: true, nullsFirst: false }));
      return { tasks: rows, recommendation: Gamify.recommendTask(rows) };
    },
    async createTask(payload) {
      if (!payload.title) throw new Error('Judul tugas wajib diisi.');
      const body = pick(payload, TASK_FIELDS);
      body.deadline = normDeadline(payload.deadline);
      const row = await run(requireClient().from('tasks').insert(body).select().single());
      return { task: row };
    },
    async updateTask(id, payload) {
      const body = pick(payload, TASK_FIELDS);
      if ('deadline' in body) body.deadline = normDeadline(body.deadline);
      const row = await run(requireClient().from('tasks').update(body).eq('id', id).select().single());
      return { task: row };
    },
    // XP, level-up, dan badge dihitung di database (fungsi SQL set_task_status)
    async updateTaskStatus(id, status) {
      const result = await run(requireClient().rpc('set_task_status', { p_task_id: Number(id), p_status: status }));
      return { task: result.task, user: await loadUser(), leveledUp: !!result.leveledUp };
    },
    async deleteCompletedTasks() {
      const rows = await run(requireClient().from('tasks').delete().eq('status', 'selesai').select('id'));
      return { deleted: rows.length };
    },
    async deleteTask(id) {
      await run(requireClient().from('tasks').delete().eq('id', id));
      return { ok: true };
    },

    /* ---------------- Statistik ---------------- */
    async getStats() {
      const since = new Date(Date.now() - 6 * 864e5).toISOString();
      const rows = await run(requireClient().from('progress').select('xp_earned, created_at')
        .gte('created_at', since));
      const byDay = {};
      rows.forEach(r => {
        const d = r.created_at.slice(0, 10); // tanggal UTC
        byDay[d] = (byDay[d] || 0) + r.xp_earned;
      });
      return { xpLast7Days: Object.entries(byDay).map(([d, xp]) => ({ d, xp })) };
    },

    /* ---------------- Focus, Misi, Streak ---------------- */
    async finishFocus(minutes, course) {
      const r = await run(requireClient().rpc('finish_focus', { p_minutes: Math.round(minutes), p_course: course || null }));
      return { gained: r.gained, user: await loadUser() };
    },
    async getActivity() {
      const c = requireClient();
      const since = new Date(Date.now() - 120 * 864e5).toISOString();
      const [sessions, progress, claims] = await Promise.all([
        run(c.from('study_sessions').select('minutes, course, created_at').gte('created_at', since)),
        run(c.from('progress').select('task_id, event, created_at').gte('created_at', since)),
        run(c.from('quest_claims').select('quest_id, day').gte('day', new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10))),
      ]);
      return { sessions, progress, claims };
    },
    async claimQuest(quest, day) {
      const r = await run(requireClient().rpc('claim_quest', { p_quest: quest, p_day: day, p_tz: new Date().getTimezoneOffset() }));
      return { gained: r.gained, user: await loadUser() };
    },

    /* ---------------- Catatan kuliah ---------------- */
    async getNotes() {
      return run(requireClient().from('notes').select('*').order('updated_at', { ascending: false }));
    },
    async saveNote(note, file, existing) {
      const c = requireClient();
      if (!note.title || !note.course) throw new Error('Mata kuliah dan judul wajib diisi.');
      const body = { course: note.course, title: note.title, body: note.body || '', task_id: note.task_id ? Number(note.task_id) : null };
      if (file) {
        if (!NOTE_TYPES.includes(file.type)) throw new Error('Lampiran harus gambar (JPG/PNG/WebP) atau PDF.');
        if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran lampiran maksimal 10 MB.');
        const { data: { session } } = await c.auth.getSession();
        const path = `${session.user.id}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        await run(c.storage.from('notes').upload(path, file, { contentType: file.type }));
        body.file_path = path; body.file_name = file.name;
        if (existing && existing.file_path) c.storage.from('notes').remove([existing.file_path]).catch(() => {});
      }
      if (existing) { body.updated_at = new Date().toISOString(); await run(c.from('notes').update(body).eq('id', existing.id)); }
      else await run(c.from('notes').insert(body));
    },
    async deleteNote(note) {
      const c = requireClient();
      await run(c.from('notes').delete().eq('id', note.id));
      if (note.file_path) c.storage.from('notes').remove([note.file_path]).catch(() => {});
    },
    async noteFileUrl(path) {
      const d = await run(requireClient().storage.from('notes').createSignedUrl(path, 3600));
      return d.signedUrl;
    },

    async setWeeklyTarget(minutes) {
      const m = Math.round(minutes);
      if (!(m >= 30 && m <= 6000)) throw new Error('Target harus antara 0,5 dan 100 jam.');
      const { data: { session } } = await requireClient().auth.getSession();
      await run(requireClient().from('profiles').update({ weekly_target_minutes: m }).eq('id', session.user.id));
      return m;
    },

    /* ---------------- Keuangan ---------------- */
    async getFinance() {
      const c = requireClient();
      const [tx, budgets] = await Promise.all([
        run(c.from('transactions').select('*').order('tx_date', { ascending: false }).order('id', { ascending: false })),
        run(c.from('budgets').select('*')),
      ]);
      return { tx, budgets };
    },
    async addTransaction(t) {
      const amount = Math.round(Number(t.amount));
      if (!(amount > 0)) throw new Error('Nominal harus lebih dari 0.');
      await run(requireClient().from('transactions').insert({ type: t.type, category: t.category, amount, note: t.note || null, method: t.method || null, tx_date: t.tx_date }));
    },
    async deleteTransaction(id) { await run(requireClient().from('transactions').delete().eq('id', id)); },
    async saveBudget(category, amount, existing) {
      const c = requireClient(), n = Math.round(Number(amount) || 0);
      if (!n) { if (existing) await run(c.from('budgets').delete().eq('id', existing.id)); }
      else if (existing) await run(c.from('budgets').update({ amount: n }).eq('id', existing.id));
      else await run(c.from('budgets').insert({ category, amount: n }));
    },

    /* ---------------- Tabungan & Transaksi Berulang ---------------- */
    async getGoals() { return run(requireClient().from('savings_goals').select('*').order('created_at', { ascending: false })); },
    async uploadGoalImage(file) {
      const c = requireClient(), ext = AVATAR_TYPES[file.type];
      if (!ext) throw new Error('Gambar harus JPG, PNG, atau WebP.');
      if (file.size > 3 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 3 MB.');
      const { data: { session } } = await c.auth.getSession();
      const path = `${session.user.id}/goal-${Date.now()}.${ext}`;
      await run(c.storage.from('goal-images').upload(path, file, { contentType: file.type, cacheControl: '3600' }));
      return c.storage.from('goal-images').getPublicUrl(path).data.publicUrl;
    },
    _removeGoalImage(url) {
      const i = url ? url.indexOf('/goal-images/') : -1;
      if (i !== -1) requireClient().storage.from('goal-images').remove([decodeURIComponent(url.slice(i + 13))]).catch(() => {});
    },
    async addGoal(g) {
      const target = Math.round(Number(g.target)), saved = Math.round(Number(g.saved) || 0);
      if (!g.name || !(target > 0)) throw new Error('Nama dan target nominal wajib diisi.');
      const image_url = g.image ? await Api.uploadGoalImage(g.image) : null;
      await run(requireClient().from('savings_goals').insert({ name: g.name, target_amount: target, saved_amount: saved, target_date: g.date || null, image_url }));
    },
    async setGoalImage(goal, file) {
      const url = await Api.uploadGoalImage(file);
      await run(requireClient().from('savings_goals').update({ image_url: url }).eq('id', goal.id));
      Api._removeGoalImage(goal.image_url);
    },
    async depositGoal(goal, amount) {
      const n = Math.round(Number(amount));
      if (!(n > 0)) throw new Error('Nominal setoran harus lebih dari 0.');
      await run(requireClient().from('savings_goals').update({ saved_amount: Number(goal.saved_amount) + n }).eq('id', goal.id));
    },
    async deleteGoal(goal) { await run(requireClient().from('savings_goals').delete().eq('id', goal.id)); Api._removeGoalImage(goal.image_url); },
    async getRecurring() { return run(requireClient().from('recurring_transactions').select('*').order('next_date')); },
    async addRecurring(r) {
      const amount = Math.round(Number(r.amount));
      if (!(amount > 0) || !r.next_date) throw new Error('Nominal dan tanggal wajib diisi.');
      await run(requireClient().from('recurring_transactions').insert({ type: r.type, category: r.category, amount, note: r.note || null, method: r.method || null, frequency: r.frequency, next_date: r.next_date }));
    },
    async updateRecurring(id, r) {
      const amount = Math.round(Number(r.amount));
      if (!(amount > 0) || !r.next_date) throw new Error('Nominal dan tanggal wajib diisi.');
      await run(requireClient().from('recurring_transactions').update({ type: r.type, category: r.category, amount, note: r.note || null, method: r.method || null, frequency: r.frequency, next_date: r.next_date }).eq('id', id));
    },
    async deleteRecurring(id) { await run(requireClient().from('recurring_transactions').delete().eq('id', id)); },
    async processRecurring() { return Number(await run(requireClient().rpc('process_recurring'))) || 0; },

    /* ---------------- Reward Shop ---------------- */
    async getPurchases() {
      return (await run(requireClient().from('purchases').select('item_id'))).map(r => r.item_id);
    },
    async buyItem(item) { await run(requireClient().rpc('buy_item', { p_item: item })); return loadUser(); },
    async equipItem(slot, item) { await run(requireClient().rpc('equip_item', { p_slot: slot, p_item: item })); return loadUser(); },

    /* ---------------- Foto profil (Supabase Storage) ---------------- */
    async uploadAvatar(file) {
      const client = requireClient();
      if (!file) throw new Error('Pilih file foto terlebih dahulu.');
      const ext = AVATAR_TYPES[file.type];
      if (!ext) throw new Error('Format foto harus JPG, PNG, atau WebP.');
      if (file.size > AVATAR_MAX_BYTES) throw new Error('Ukuran foto maksimal 2 MB.');

      const { data: { session } } = await client.auth.getSession();
      if (!session) throw new Error('Belum login.');
      const uid = session.user.id;

      const { avatar_url: oldUrl } = await run(client.from('profiles').select('avatar_url').eq('id', uid).single());

      // Nama file unik tiap upload -> otomatis lolos cache CDN
      const path = `${uid}/avatar-${Date.now()}.${ext}`;
      await run(client.storage.from(AVATAR_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '3600' }));
      const { data: pub } = client.storage.from(AVATAR_BUCKET).getPublicUrl(path);

      await run(client.from('profiles').update({ avatar_url: pub.publicUrl }).eq('id', uid));

      // Bersihkan foto lama (best-effort)
      if (oldUrl) {
        const marker = `/${AVATAR_BUCKET}/`;
        const idx = oldUrl.indexOf(marker);
        if (idx !== -1) {
          client.storage.from(AVATAR_BUCKET).remove([decodeURIComponent(oldUrl.slice(idx + marker.length))]).catch(() => {});
        }
      }
      return { avatar_url: pub.publicUrl };
    },
  };

  window.Api = Api;
})();
