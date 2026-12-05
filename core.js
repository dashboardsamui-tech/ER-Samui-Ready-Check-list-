/* ER Ready core logic — shared by Apps Script backend (Core.gs) and the browser demo mode.
   Keep this file free of Apps Script or browser globals: everything comes in through `store` and `ctx`.
   store: rows(t) -> array of rows (no header), append(t,row), setRow(t,i,row), removeRow(t,i), getProp(k), setProp(k,v)
   ctx:   { now: Date } */
var ErCore = (function () {
  var TZ_OFFSET_MIN = 7 * 60; // Asia/Bangkok, no DST
  var GRACE_MIN = 15;         // accept a shift's data up to 15 min after it ends
  var EARLY_MIN = 60;         // allow starting the next shift up to 60 min early
  var SHIFTS = [
    { id: 'D', name: 'เวรเช้า', start: 8, end: 16 },
    { id: 'E', name: 'เวรบ่าย', start: 16, end: 24 },
    { id: 'N', name: 'เวรดึก', start: 0, end: 8 }
  ];
  var ROLES = ['Leader', 'Inchart', 'M1', 'M2', 'M3'];
  var PERM = { STAFF: 0, HEAD: 1, ADMIN: 2 };
  var T = { USERS: 'Users', ASSIGN: 'Assign', RECORDS: 'Records', AUDIT: 'Audit', CONFIG: 'Config' };
  var HEADERS = {
    Users: ['email', 'name', 'nick', 'pos', 'perm', 'status', 'created'],
    Assign: ['date', 'shift', 'role', 'email', 'name', 'ts'],
    Records: ['ts', 'date', 'shift', 'role', 'type', 'email', 'name', 'byAdmin', 'payload'],
    Audit: ['ts', 'email', 'name', 'action', 'detail'],
    Config: ['key', 'value']
  };
  var TYPES = ['L', 'M1', 'M2', 'T', 'E', 'N', 'S'];

  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }

  // ---------- time / shifts ----------
  function local(now) { return new Date(now.getTime() + TZ_OFFSET_MIN * 60000); } // use getUTC* on the result
  function ymd(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function shiftById(id) { for (var i = 0; i < SHIFTS.length; i++) if (SHIFTS[i].id === id) return SHIFTS[i]; return null; }
  // Absolute start/end (UTC ms) of a shift on a local date "YYYY-MM-DD"
  function shiftWindow(date, id) {
    var s = shiftById(id); if (!s) throw err('bad_shift');
    var p = date.split('-'); var base = Date.UTC(+p[0], +p[1] - 1, +p[2]) - TZ_OFFSET_MIN * 60000;
    return { start: base + s.start * 3600000, end: base + s.end * 3600000 };
  }
  function currentShift(now) {
    var l = local(now), h = l.getUTCHours();
    var id = h < 8 ? 'N' : h < 16 ? 'D' : 'E';
    var date = ymd(l);
    var w = shiftWindow(date, id);
    return { date: date, shift: id, start: w.start, end: w.end };
  }
  // Shifts a user may work on right now: the current one, the next one if within EARLY_MIN, the previous one within GRACE_MIN
  function openShifts(now) {
    var t = now.getTime(), out = [];
    [-1, 0, 1].forEach(function (dd) {
      var l = local(new Date(t + dd * 86400000)), date = ymd(l);
      SHIFTS.forEach(function (s) {
        var w = shiftWindow(date, s.id);
        if (t >= w.start - EARLY_MIN * 60000 && t < w.end + GRACE_MIN * 60000) out.push({ date: date, shift: s.id, start: w.start, end: w.end });
      });
    });
    return out;
  }
  function isOpen(now, date, shift) { return openShifts(now).some(function (o) { return o.date === date && o.shift === shift; }); }

  // ---------- default config (from the paper forms) ----------
  function it(n, q, sub) { return { n: n, q: q, sub: sub || [] }; }
  var MON = ['Cuff BP', 'O2 saturation', 'สาย EKG'];
  function defaultConfig() {
    return {
      lists: {
        L: { title: 'ยาตู้เย็น / ยาฉุกเฉิน', role: 'Leader', exp: true, items: [it('RI', 2), it('ยาพ่น Ventolin', 1), it('ยาพ่น Berodual', 1), it('Heparin', 1), it('ยาชาหยอดตา', 5), it('Methergin', 3), it('Syntocinon', 5), it('Succinylcholine', 1), it('Propofol', 2), it('Etomidate', 20)] },
        M1: { title: 'อุปกรณ์ห้อง Negative', role: 'M1', exp: false, items: [it('Monitor Neg 1', 1, MON), it('Monitor Neg 2', 1, MON), it('เครื่อง Suction RS 1', 1), it('เครื่อง Suction RS 2', 1), it('Defibrillator', 1, ['แบตเตอรี่', 'กระดาษ EKG']), it('EKG', 1, ['แบตเตอรี่', 'กระดาษ EKG', 'เจล']), it('กระเป๋าออกซิเจน', 2)] },
        M2: { title: 'อุปกรณ์ Resuscitation', role: 'M2', exp: false, items: [it('Monitor 1', 1, MON), it('Monitor 2', 1, MON), it('เครื่อง Suction RS 1', 1), it('เครื่อง Suction RS 2', 1), it('Defibrillator', 1, ['แบตเตอรี่', 'กระดาษ EKG']), it('Auto Pulse', 1, ['แบตเตอรี่']), it('EKG', 1, ['แบตเตอรี่', 'กระดาษ EKG', 'เจล']), it('นาฬิกา CPR', 1, ['แบตเตอรี่']), it('กระเป๋าออกซิเจน', 2), it('Tourniquet', 1), it('Syringe pump', 2, ['แบตเตอรี่']), it('Infusion pump', 9, ['แบตเตอรี่']), it('สาย End Tidal CO2', 1)] }
      },
      narc: [{ n: 'Morphine 10 mg', t: 5, ys: 1 }, { n: 'Pethidine 50 mg', t: 5, ys: 1 }, { n: 'Fentanyl 100 mcg', t: 2, ys: 1 }, { n: 'Ketamine 50 mg', t: 1 }, { n: 'Midazolam 5 mg', t: 4 }, { n: 'rt-PA', t: 2 }, { n: 'TNK', t: 1 }],
      kpi: [['ผู้ป่วยวิกฤต (ESI 1) ได้รับการดูแลภายใน 4 นาที', 'f'], ['ผู้ป่วย Refer ได้รับการดูแลต่อเนื่องเมื่อถึง รพ.ปลายทาง', 'f'], ['EKG ภายใน 10 นาที ในผู้ป่วยเจ็บหน้าอก', 'f'], ['CT ภายใน 25 นาที ในผู้ป่วย Stroke', 'f'], ['CT ในผู้ป่วย Head injury GCS < 14', 'f'], ['CPR แล้ว ROSC', 'f'], ['ระบุตัวผู้ป่วยผิด', 'c'], ['ให้การรักษาผิดคน', 'c'], ['บาดเจ็บระหว่างส่งต่อ', 'c'], ['ภาวะแทรกซ้อนที่ป้องกันได้', 'c'], ['ความคลาดเคลื่อนทางยา', 'c'], ['ความคลาดเคลื่อนการให้เลือด', 'c'], ['เสียชีวิตที่ป้องกันได้', 'c'], ['กลับมารักษาซ้ำใน 48 ชม.', 'c'], ['ร้องเรียนพฤติกรรมบริการ / ละเมิดสิทธิ', 'c'], ['Over triage', 'c'], ['Under triage', 'c']],
      form: [
        ['ช่องทางการเข้ารับบริการ', [['Walk-in case', 1], ['EMS case', 1], ['อุบัติเหตุจราจร'], ['อุบัติเหตุอื่นๆ'], ['Case ที่รับมาจาก OPD', 1]]],
        ['Refer in แต่ละ รพ.', [['รพ.เกาะพะงัน', 1], ['รพ.เกาะเต่า'], ['รพ.บ้านดอน'], ['รพ.สมุยอินเตอร์'], ['รพ.วัฒนแพทย์'], ['รพ.กรุงเทพสมุย'], ['รพ.ไทยอินเตอร์'], ['รพ.อื่นๆ']]],
        ['Fast track (STEMI, Stroke, Sepsis)', [['STEMI ทั้งหมด'], ['Primary PCI'], ['Thrombolysis'], ['Stroke ทั้งหมด'], ['rt-PA'], ['TNK'], ['Thrombectomy'], ['Sepsis ทั้งหมด'], ['Sepsis ได้ ATB ภายใน 1 ชม.']]],
        ['Outcome', [['Admit', 1], ['Refer out', 1], ['Discharge', 1], ['Dead at ER', 1], ['Dead before arrival'], ['ผู้ป่วยค้าง OPD หลัง 20.00 น.'], ['Discharge against medical advice']]],
        ['ER status ตอนส่งเวร', [['คงค้าง รอ admit'], ['คงค้าง รอ refer out'], ['คงเหลือจาก OPD หลัง 20:00']]]
      ],
      thrombectomyTo: ['รพ.วัฒนแพทย์', 'รพ.สุราษฎร์ธานี'],
      temp: { min: 2, max: 8 },
      weights: [3.2, 2.5, 1, 0.5, 0.25],
      hrs: 7,
      defaultNurses: 5
    };
  }

  // Validate + normalise an admin-edited config. Throws on bad structure.
  function cleanConfig(c) {
    if (!c || typeof c !== 'object') throw err('bad_config', 'ตั้งค่าไม่ถูกต้อง');
    var out = defaultConfig();
    ['L', 'M1', 'M2'].forEach(function (k) {
      var l = c.lists && c.lists[k]; if (!l) return;
      out.lists[k].title = str(l.title, 80) || out.lists[k].title;
      if (!Array.isArray(l.items)) throw err('bad_config', 'รายการ ' + k + ' ไม่ถูกต้อง');
      out.lists[k].items = l.items.filter(function (x) { return x && str(x.n, 80); }).map(function (x) {
        return { n: str(x.n, 80), q: num(x.q, 0, 999), sub: (Array.isArray(x.sub) ? x.sub : []).map(function (s) { return str(s, 60); }).filter(Boolean) };
      });
    });
    if (Array.isArray(c.narc)) out.narc = c.narc.filter(function (x) { return x && str(x.n, 80); }).map(function (x) { var o = { n: str(x.n, 80), t: num(x.t, 0, 999) }; if (x.ys) o.ys = 1; return o; });
    if (Array.isArray(c.kpi)) out.kpi = c.kpi.filter(function (x) { return x && str(x[0], 120); }).map(function (x) { return [str(x[0], 120), x[1] === 'f' ? 'f' : 'c']; });
    if (Array.isArray(c.weights) && c.weights.length === 5) out.weights = c.weights.map(function (w) { return Math.round(num(w, 0, 24) * 100) / 100; });
    if (c.hrs != null) out.hrs = Math.max(1, num(c.hrs, 1, 12));
    if (c.defaultNurses != null) out.defaultNurses = Math.max(1, num(c.defaultNurses, 1, 50));
    if (c.temp) out.temp = { min: num(c.temp.min, -30, 30), max: num(c.temp.max, -30, 30) };
    return out;
  }
  function str(v, max) { return v == null ? '' : String(v).trim().slice(0, max); }
  function num(v, lo, hi) { var n = Number(v); if (!isFinite(n)) n = lo; return Math.min(hi, Math.max(lo, n)); }
  function json(v) { return JSON.stringify(v); }
  function parse(v, d) { try { return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  // ---------- data helpers ----------
  function findUser(store, email) {
    var rows = store.rows(T.USERS);
    for (var i = 0; i < rows.length; i++) if (String(rows[i][0]).toLowerCase() === email) return { i: i, row: rows[i] };
    return null;
  }
  function userObj(r) { return { email: r[0], name: r[1], nick: r[2], pos: r[3], perm: +r[4] || 0, status: r[5] }; }
  function displayName(u) { return u.nick ? u.name + ' (' + u.nick + ')' : u.name; }
  function getConfig(store) { return { config: parse(store.getProp('config'), null) || defaultConfig(), version: +store.getProp('version') || 1 }; }
  function audit(store, ctx, u, action, detail) { store.append(T.AUDIT, [ctx.now.toISOString(), u.email, displayName(u), action, detail || '']); }

  function requireActive(u) { if (!u || u.status !== 'active') throw err('not_active', 'ยังไม่ได้รับอนุมัติ หรือถูกพักสิทธิ์'); }
  function requirePerm(u, p) { requireActive(u); if (u.perm < p) throw err('forbidden', 'ไม่มีสิทธิ์ทำรายการนี้'); }

  // ---------- setup ----------
  function setup(store, ctx, adminEmail) {
    if (!store.getProp('config')) { store.setProp('config', json(defaultConfig())); store.setProp('version', '1'); }
    adminEmail = String(adminEmail || '').toLowerCase().trim();
    if (!adminEmail) return true;
    var f = findUser(store, adminEmail);
    if (!f) store.append(T.USERS, [adminEmail, 'ผู้ดูแลระบบ', '', 'พยาบาลวิชาชีพ', PERM.ADMIN, 'active', ctx.now.toISOString()]);
    else { var r = f.row.slice(); r[4] = PERM.ADMIN; r[5] = 'active'; store.setRow(T.USERS, f.i, r); } // run setup() again to promote an account that registered first
    return true;
  }

  // ---------- API ----------
  // email: verified email of the caller (from Google sign-in / session). Returns plain JSON-able objects.
  function handle(store, ctx, email, action, d) {
    email = String(email || '').toLowerCase();
    if (!email) throw err('no_auth', 'กรุณาเข้าสู่ระบบ');
    d = d || {};
    var f = findUser(store, email), u = f ? userObj(f.row) : null;

    switch (action) {
      case 'me': {
        var res = { email: email, user: u, now: ctx.now.getTime(), current: currentShift(ctx.now), open: openShifts(ctx.now) };
        if (u && u.status === 'active') { var c = getConfig(store); res.config = c.config; res.version = c.version; }
        return res;
      }
      case 'register': {
        if (u) throw err('exists', 'อีเมลนี้สมัครไว้แล้ว');
        var name = str(d.name, 80); if (!name) throw err('bad_input', 'กรุณากรอกชื่อ-นามสกุล');
        store.append(T.USERS, [email, name, str(d.nick, 30), str(d.pos, 40), PERM.STAFF, 'pending', ctx.now.toISOString()]);
        return { status: 'pending' };
      }
      case 'config': { requireActive(u); return getConfig(store); }

      case 'shift': { // state of one shift: who took which role + latest record per type
        requireActive(u);
        var date = str(d.date, 10), sh = str(d.shift, 1); shiftWindow(date, sh);
        return shiftState(store, date, sh);
      }
      case 'claim': {
        requireActive(u);
        var date2 = str(d.date, 10), sh2 = str(d.shift, 1), role = str(d.role, 10);
        if (ROLES.indexOf(role) < 0) throw err('bad_role');
        if (!isOpen(ctx.now, date2, sh2)) throw err('shift_closed', 'เวรนี้ปิดแล้ว หรือยังไม่ถึงเวลา');
        var rows = store.rows(T.ASSIGN), mine = -1;
        for (var i = 0; i < rows.length; i++) {
          if (rows[i][0] !== date2 || rows[i][1] !== sh2) continue;
          if (rows[i][2] === role && rows[i][3] !== email) throw err('taken', role + ' มีคนรับแล้ว: ' + rows[i][4]);
          if (rows[i][3] === email) mine = i;
        }
        var row = [date2, sh2, role, email, displayName(u), ctx.now.toISOString()];
        if (mine >= 0) store.setRow(T.ASSIGN, mine, row); else store.append(T.ASSIGN, row);
        var w = shiftWindow(date2, sh2);
        return { ok: true, end: w.end, sessionExp: w.end + GRACE_MIN * 60000 };
      }
      case 'submit': {
        requireActive(u);
        var date3 = str(d.date, 10), sh3 = str(d.shift, 1), type = str(d.type, 3), role3 = str(d.role, 10);
        if (TYPES.indexOf(type) < 0) throw err('bad_type');
        var byAdmin = !!d.byAdmin;
        if (byAdmin) requirePerm(u, PERM.ADMIN);
        else if (!isOpen(ctx.now, date3, sh3)) throw err('shift_closed', 'หมดเวลาส่งข้อมูลของเวรนี้แล้ว');
        shiftWindow(date3, sh3);
        var payload = json(d.payload || {});
        if (payload.length > 45000) throw err('too_big');
        store.append(T.RECORDS, [ctx.now.toISOString(), date3, sh3, role3, type, email, displayName(u), byAdmin ? 1 : 0, payload]);
        if (byAdmin) audit(store, ctx, u, 'admin_edit', role3 + ' ' + date3 + ' ' + shiftById(sh3).name + ' (' + type + ')');
        return { ok: true, ts: ctx.now.getTime() };
      }
      case 'dashboard': {
        requirePerm(u, PERM.HEAD);
        var days = num(d.days, 1, 92), to = currentShift(ctx.now).date, from = ymd(new Date(Date.parse(to + 'T00:00:00Z') - (days - 1) * 86400000));
        var map = {};
        store.rows(T.RECORDS).forEach(function (r) {
          if (r[1] < from || r[1] > to || (r[4] !== 'E' && r[4] !== 'S')) return;
          var k = r[1] + '|' + r[2]; map[k] = map[k] || { date: r[1], shift: r[2] };
          map[k][r[4]] = parse(r[8], {}); // later rows overwrite earlier ones = latest wins
        });
        var out = Object.keys(map).sort().map(function (k) {
          var m = map[k];
          return { date: m.date, shift: m.shift, esi: m.E && m.E.esi || null, nurses: m.S && m.S.f && m.S.f['จำนวนพยาบาล'] || null };
        });
        return { from: from, to: to, rows: out };
      }

      // ----- admin -----
      case 'users': { requirePerm(u, PERM.ADMIN); return { users: store.rows(T.USERS).map(userObj) }; }
      case 'setUser': {
        requirePerm(u, PERM.ADMIN);
        var t = findUser(store, String(d.email || '').toLowerCase()); if (!t) throw err('not_found');
        var r = t.row.slice(), what = [];
        if (d.perm != null) { r[4] = num(d.perm, 0, 2); what.push('สิทธิ์=' + ['เจ้าหน้าที่', 'หัวหน้าหน่วย', 'Admin'][r[4]]); }
        if (d.status) { if (['active', 'suspended', 'pending'].indexOf(d.status) < 0) throw err('bad_input'); r[5] = d.status; what.push('สถานะ=' + d.status); }
        if (r[0] === email && (r[4] < PERM.ADMIN || r[5] !== 'active') && countAdmins(store) <= 1) throw err('last_admin', 'ต้องมี Admin อย่างน้อย 1 คน');
        store.setRow(T.USERS, t.i, r);
        audit(store, ctx, u, 'set_user', r[1] + ': ' + what.join(', '));
        return { ok: true };
      }
      case 'addUser': {
        requirePerm(u, PERM.ADMIN);
        var em = String(d.email || '').toLowerCase().trim(), nm = str(d.name, 80);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em) || !nm) throw err('bad_input', 'กรอกอีเมลและชื่อให้ถูกต้อง');
        if (findUser(store, em)) throw err('exists', 'มีผู้ใช้นี้แล้ว');
        store.append(T.USERS, [em, nm, str(d.nick, 30), str(d.pos, 40) || 'พยาบาลวิชาชีพ', num(d.perm || 0, 0, 2), 'active', ctx.now.toISOString()]);
        audit(store, ctx, u, 'add_user', nm + ' <' + em + '>');
        return { ok: true };
      }
      case 'deleteUser': {
        requirePerm(u, PERM.ADMIN);
        var t2 = findUser(store, String(d.email || '').toLowerCase()); if (!t2) throw err('not_found');
        if (t2.row[0] === email) throw err('self', 'ลบบัญชีตัวเองไม่ได้');
        store.removeRow(T.USERS, t2.i);
        audit(store, ctx, u, 'delete_user', t2.row[1] + ' <' + t2.row[0] + '>');
        return { ok: true };
      }
      case 'saveConfig': {
        requirePerm(u, PERM.ADMIN);
        var cfg = cleanConfig(d.config), v = (+store.getProp('version') || 1) + 1;
        store.setProp('config', json(cfg)); store.setProp('version', String(v));
        audit(store, ctx, u, 'save_config', str(d.note, 200) || ('v' + v));
        return { ok: true, version: v, config: cfg };
      }
      case 'audit': {
        requirePerm(u, PERM.ADMIN);
        var a = store.rows(T.AUDIT); a = a.slice(Math.max(0, a.length - 200)).reverse();
        return { items: a.map(function (r) { return { ts: r[0], email: r[1], name: r[2], action: r[3], detail: r[4] }; }) };
      }
      default: throw err('bad_action', 'unknown action: ' + action);
    }
  }
  function countAdmins(store) { return store.rows(T.USERS).filter(function (r) { return +r[4] === PERM.ADMIN && r[5] === 'active'; }).length; }
  function shiftState(store, date, sh) {
    var team = {}, latest = {}, exp = {};
    store.rows(T.ASSIGN).forEach(function (r) { if (r[0] === date && r[1] === sh) team[r[2]] = { email: r[3], name: r[4] }; });
    store.rows(T.RECORDS).forEach(function (r) {
      if (r[1] === date && r[2] === sh) latest[r[4]] = { ts: r[0], role: r[3], email: r[5], name: r[6], byAdmin: +r[7] === 1, payload: parse(r[8], {}) };
      if (r[4] === 'L' || r[4] === 'N') { var pl = parse(r[8], {}); if (pl.exp) exp[r[4]] = pl.exp; } // carry expiry dates forward
    });
    return { date: date, shift: sh, team: team, latest: latest, exp: exp };
  }

  // Productivity, shared by dashboard UI and tests
  function productivity(esi, nurses, cfg) {
    var h = 0; for (var i = 0; i < 5; i++) h += (+esi[i] || 0) * cfg.weights[i];
    var n = Math.max(1, +nurses || cfg.defaultNurses);
    return { hours: h, pct: h * 100 / (n * cfg.hrs), need: Math.ceil(h / cfg.hrs), nurses: n };
  }

  return {
    SHIFTS: SHIFTS, ROLES: ROLES, PERM: PERM, TABLES: T, HEADERS: HEADERS,
    handle: handle, setup: setup, defaultConfig: defaultConfig, cleanConfig: cleanConfig,
    currentShift: currentShift, openShifts: openShifts, shiftWindow: shiftWindow, shiftById: shiftById,
    productivity: productivity, ymd: ymd, local: local
  };
})();
if (typeof module !== 'undefined') module.exports = ErCore;
