'use strict';
// Everything that talks to the shared database. The page itself is in index.html.
const Store = {
  db: null,
  uid: null,
  groups: [],
  groupId: null,
  admin: false,

  async connect() {
    const cfg = window.KAKI_CONFIG || {};
    if (/^sb_secret_/.test(cfg.key || '')) throw new Error('config.js has a SECRET key. Remove it and delete that key in Supabase.');
    if (!cfg.url || !cfg.key) throw new Error('config.js needs the database url and publishable key.');
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    this.db = createClient(cfg.url, cfg.key);
  },

  async ok(request) {
    const { data, error } = await request;
    if (error) throw error;
    return data;
  },

  async all(table, ...keys) {
    const rows = [];
    for (;;) { // the server sends at most 1,000 rows at a time
      let q = this.db.from(table).select('*');
      for (const k of keys) q = q.order(k);
      const page = await this.ok(q.range(rows.length, rows.length + 999));
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  },

  // Returns the page's session, or null when nobody usable is signed in.
  async whoAmI() {
    const { data } = await this.db.auth.getSession();
    this.uid = data.session ? data.session.user.id : null;
    if (!this.uid) return null;
    const [admin, mine] = await Promise.all([
      this.ok(this.db.rpc('am_i_admin')), this.ok(this.db.from('players').select('id').eq('id', this.uid)),
    ]);
    this.admin = admin; // an admin is a normal player who can also review everyone
    return mine.length ? { role: admin ? 'creator' : 'user', playerId: this.uid } : null;
  },

  async signIn(email, password) {
    await this.ok(this.db.auth.signInWithPassword({ email, password }));
    return this.whoAmI();
  },

  async signOut() {
    this.uid = null;
    this.groups = [];
    this.groupId = null;
    await this.db.auth.signOut({ scope: 'local' });
  },

  async register(email, pin, details) {
    const { data, error } = await this.db.auth.signUp({ email, password: pin });
    if (error && /already/i.test(error.message)) {
      // They may have stopped halfway last time, for example with a wrong join code.
      const again = await this.db.auth.signInWithPassword({ email, password: pin });
      if (again.error) throw new Error('EMAIL ALREADY REGISTERED. SIGN IN INSTEAD');
    } else if (error) {
      throw error;
    } else if (!data.session) {
      throw new Error('EMAIL CONFIRMATION IS STILL ON IN SUPABASE. TELL THE ADMIN');
    }
    this.groupId = await this.ok(this.db.rpc('register_player', details));
    return this.whoAmI();
  },

  async joinGroup(code) {
    this.groupId = await this.ok(this.db.rpc('join_group', { p_code: code }));
  },

  // Loads the chosen group in the shape the page expects.
  async load() {
    const [groups, members, players, profiles, activities, weighIns, facts, admins] = await Promise.all([
      this.all('groups', 'id'), this.all('memberships', 'group_id', 'player_id'), this.all('players', 'joined_at', 'id'),
      this.all('profiles', 'player_id'), this.all('activities', 'uploaded_at', 'id'), this.all('weigh_ins', 'day', 'id'),
      this.ok(this.db.rpc('badge_facts')), this.admin ? this.ok(this.db.rpc('list_admins')) : [],
    ]);
    this.groups = groups;
    if (!groups.some(g => g.id === this.groupId)) this.groupId = groups.length ? groups[0].id : null;
    const team = new Map(members.filter(m => m.group_id === this.groupId).map(m => [m.player_id, m.team]));
    const profile = new Map(profiles.map(p => [p.player_id, p]));
    const fact = new Map(facts.map(f => [f.player_id, f]));
    return {
      groupTargetKm: 1500,
      players: players.filter(p => team.has(p.id)).map(p => {
        const out = {
          id: p.id, name: p.name, team: team.get(p.id), isAdmin: admins.includes(p.id),
          yearlyDistAim: Number(p.yearly_dist_aim), targetLongRunKm: Number(p.target_long_run_km),
        };
        const f = fact.get(p.id);
        if (f) out.facts = {
          checkIns: Number(f.check_ins), wlHit1: f.wl_hit1, wlHit2: f.wl_hit2, wlHit3: f.wl_hit3,
          wlScaleChamp: f.wl_champ, didBirthdayRun: f.birthday_run,
        };
        const d = profile.get(p.id); // only for yourself, or everyone if you are the admin
        if (d) Object.assign(out, {
          fullName: d.full_name, email: d.email, gender: d.gender, dob: d.dob, heightCm: Number(d.height_cm),
          startWeightKg: Number(d.start_weight_kg), totalWtLossAim: Number(d.total_wt_loss_aim),
        });
        return out;
      }),
      activities: activities.filter(a => team.has(a.player_id)).map(a => ({
        id: a.id, date: a.day, playerId: a.player_id, type: a.type, distanceKm: Number(a.distance_km),
        durationMin: a.duration_min, note: a.note, proofDataUrl: 'stored', proofPath: a.proof_path,
        uploadedAt: a.uploaded_at, uploadedLocalDate: a.uploaded_day, verified: a.verified,
      })),
      weighIns: weighIns.filter(w => team.has(w.player_id)).map(w => ({
        id: w.id, date: w.day, playerId: w.player_id, weightKg: Number(w.weight_kg),
      })),
    };
  },

  async addActivity(a, photoDataUrl) {
    const id = crypto.randomUUID();
    const path = `${a.playerId}/${id}.jpg`;
    const photo = await (await fetch(photoDataUrl)).blob();
    await this.ok(this.db.storage.from('proofs').upload(path, photo, { contentType: 'image/jpeg' }));
    try {
      await this.ok(this.db.from('activities').insert({
        id, player_id: a.playerId, day: a.date, type: a.type, distance_km: a.distanceKm,
        duration_min: a.durationMin, note: a.note, proof_path: path,
      }));
    } catch (e) {
      await this.db.storage.from('proofs').remove([path]); // don't leave a photo without a log
      throw e;
    }
  },

  async removeActivity(act) {
    await this.ok(this.db.from('activities').delete().eq('id', act.id));
    await this.db.storage.from('proofs').remove([act.proofPath]);
  },

  setVerified(id, verified) { return this.ok(this.db.from('activities').update({ verified }).eq('id', id)); },
  async proofUrl(act) { return (await this.ok(this.db.storage.from('proofs').createSignedUrl(act.proofPath, 300))).signedUrl; },
  saveWeighIn(playerId, day, kg) {
    return this.ok(this.db.from('weigh_ins').upsert({ player_id: playerId, day, weight_kg: kg }, { onConflict: 'player_id,day' }));
  },
  removeWeighIn(id) { return this.ok(this.db.from('weigh_ins').delete().eq('id', id)); },
  setAdmin(playerId, admin) { return this.ok(this.db.rpc('set_admin', { p_player: playerId, p_admin: admin })); },
  resetPin(playerId, pin) { return this.ok(this.db.rpc('admin_reset_pin', { p_player: playerId, p_pin: pin })); },

  explain(e) {
    const m = (e && e.message) || '';
    if (/invalid login/i.test(m)) return 'WRONG EMAIL OR PIN';
    if (/failed to fetch|networkerror|load failed/i.test(m)) return 'NO CONNECTION. TRY AGAIN';
    if (e && e.code === '23505') return 'ALREADY USED. TRY ANOTHER';
    if (e && e.code === '23514') return 'A VALUE IS OUT OF RANGE. PLEASE CHECK';
    if ((e && e.code === '42501') || /row-level security/i.test(m)) return 'NOT ALLOWED. REFRESH AND TRY AGAIN';
    return m || 'SOMETHING WENT WRONG';
  },
};
