/* API layer: talks to the Apps Script web app, or to an in-browser copy of the same core logic in demo mode.
   Also keeps an offline queue for submissions so staff never wait on the network. */
var ErApi = (function () {
  var CFG = window.ER_CONFIG || {};
  var DEMO = !CFG.API_URL;
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('er.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('er.' + k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem('er.' + k); } catch (e) {} }
  };

  // ---------- demo backend (localStorage) ----------
  var demo = null;
  function demoStore() {
    var db = LS.get('demo.db', null);
    var store = {
      rows: function (t) { return (db.t[t] = db.t[t] || []); },
      append: function (t, r) { store.rows(t).push(r); save(); },
      setRow: function (t, i, r) { store.rows(t)[i] = r; save(); },
      removeRow: function (t, i) { store.rows(t).splice(i, 1); save(); },
      getProp: function (k) { return k in db.p ? db.p[k] : null; },
      setProp: function (k, v) { db.p[k] = v; save(); }
    };
    function save() { LS.set('demo.db', db); }
    if (!db) {
      db = { t: {}, p: {} };
      var ctx = { now: new Date() };
      ErCore.setup(store, ctx, 'admin.demo@gmail.com');
      var U = ErCore.TABLES.USERS, iso = ctx.now.toISOString();
      store.setRow(U, 0, ['admin.demo@gmail.com', 'กมลวรรณ ศรีสมุย', 'แนน', 'พยาบาลวิชาชีพ', 2, 'active', iso]);
      store.append(U, ['head.demo@gmail.com', 'สุดารัตน์ แก้วใส', 'สุ', 'พยาบาลวิชาชีพ', 1, 'active', iso]);
      store.append(U, ['staff.demo@gmail.com', 'วิภาวี ทะเลงาม', 'วิ', 'พยาบาลวิชาชีพ', 0, 'active', iso]);
      store.append(U, ['koi.demo@gmail.com', 'ก้อย ศรีทอง', 'ก้อย', 'พยาบาลเทคนิค', 0, 'active', iso]);
      store.append(U, ['fai.demo@gmail.com', 'ธนพร ใจดี', 'ฝ้าย', 'พยาบาลวิชาชีพ', 0, 'pending', iso]);
      store.append(U, ['quality.demo@gmail.com', 'พิมพ์ชนก รักษ์ดี', 'พิมพ์', 'พยาบาลวิชาชีพ', 'quality', 'active', iso]);
      store.append(U, ['er.shared.demo@gmail.com', 'คอมพิวเตอร์กลาง ER', '', '', 'shared', 'active', iso]);
      // a teammate already holds M2 in the current shift, and 14 past days of triage counts for the dashboard
      var cur = ErCore.currentShift(ctx.now);
      store.append(ErCore.TABLES.ASSIGN, [cur.date, cur.shift, 'M2', 'koi.demo@gmail.com', 'ก้อย ศรีทอง (ก้อย)', iso]);
      var seed = 7, rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
      var cfg = ErCore.defaultConfig(), R = ErCore.TABLES.RECORDS, ppl = ['วิภาวี ทะเลงาม (วิ)', 'ก้อย ศรีทอง (ก้อย)', 'สุดารัตน์ แก้วใส (สุ)', 'กมลวรรณ ศรีสมุย (แนน)'];
      var who = function () { return ppl[Math.floor(rnd() * ppl.length)]; };
      var rec = function (date, sh, role, type, p) { store.rows(R).push([iso, date, sh, role, type, 'demo@gmail.com', who(), 0, JSON.stringify(p)]); };
      var chk = function (list, miss) {
        var o = { chk: {}, note: {}, exp: {} };
        list.items.forEach(function (x) { [x.n].concat(x.sub.map(function (s) { return x.n + '>' + s; })).forEach(function (k) {
          if (rnd() < miss) { o.chk[k] = 'n'; o.note[k] = 'ส่งซ่อม / แจ้งพัสดุ'; } else if (rnd() > 0.03) o.chk[k] = 'y'; }); });
        return o;
      };
      var pick = function (lo, hi) { return lo + Math.floor(rnd() * (hi - lo + 1)); };
      for (var d = 14; d >= 1; d--) {
        var date = ErCore.ymd(new Date(Date.parse(cur.date + 'T00:00:00Z') - d * 86400000));
        [['D', 45], ['E', 58], ['N', 28]].forEach(function (x) {
          var sh = x[0], n = Math.round(x[1] * (0.8 + rnd() * 0.5));
          var esi = [.02, .1, .4, .35, .13].map(function (p) { return Math.round(n * p * (0.7 + rnd() * 0.6)); }), tot = esi.reduce(function (a, b) { return a + b; }, 0);
          rec(date, sh, 'M3', 'E', { esi: esi });
          var L = chk(cfg.lists.L, 0.02); cfg.lists.L.items.forEach(function (it, i) { L.exp[it.n] = ErCore.ymd(new Date(Date.now() + (i * 23 - 20) * 86400000)); });
          rec(date, sh, 'Leader', 'L', L);
          rec(date, sh, 'Leader', 'T', { temp: rnd() < 0.06 ? 8.5 : Math.round((3 + rnd() * 3.5) * 10) / 10, fix: '' });
          if (sh !== 'N' || rnd() < 0.9) rec(date, sh, sh === 'N' ? 'Leader' : 'M1', 'M1', chk(cfg.lists.M1, 0.03));
          if (rnd() < 0.93) rec(date, sh, 'M2', 'M2', chk(cfg.lists.M2, 0.025));
          if (rnd() < 0.9) { var md = chk(cfg.lists.MD, 0.01); cfg.lists.MD.items.forEach(function (it, i) { md.exp[it.n] = ErCore.ymd(new Date(Date.now() + (i * 37 + 12) * 86400000)); }); rec(date, sh, 'M2', 'MD', md); }
          var nc = {}; cfg.narc.forEach(function (z) { var u = rnd() < 0.3 ? 1 : 0; nc[z.n] = { l: z.t - u, u: u, y: rnd() < 0.04 ? 0 : u }; });
          rec(date, sh, 'Inchart', 'N', { nc: nc, exp: {} });
          var f = { 'แพทย์ EP': pick(1, 2), 'แพทย์ Intern': pick(1, 3), 'พยาบาล': sh === 'N' ? pick(4, 5) : pick(5, 7), 'Paramedic': pick(0, 2), 'AEMT': pick(0, 1), 'PN': pick(0, 1), 'NA': pick(1, 2), 'จำนวนผู้ป่วยทั้งหมด': tot };
          var walk = Math.round(tot * 0.6), ems = Math.round(tot * 0.15), opd = Math.round(tot * 0.1), ref = tot - walk - ems - opd;
          f['Walk-in case'] = walk; f['EMS case'] = ems; f['Case ที่รับมาจาก OPD'] = opd; f['รพ.เกาะพะงัน'] = Math.max(0, ref - 1); f['รพ.เกาะเต่า'] = ref > 0 ? 1 : 0;
          f['อุบัติเหตุจราจร'] = pick(2, 8); f['STEMI ทั้งหมด'] = pick(0, 1); f['Stroke ทั้งหมด'] = pick(0, 2); f['Sepsis ทั้งหมด'] = pick(0, 3);
          var adm = Math.round(tot * 0.2), rfo = pick(0, 3); f['Admit'] = adm; f['Refer out'] = rfo; f['Dead at ER'] = rnd() < 0.05 ? 1 : 0; f['Discharge'] = tot - adm - rfo - f['Dead at ER'];
          rec(date, sh, 'Inchart', 'S', { f: f, opt: {}, risk: rnd() < 0.15 ? 'ผู้ป่วยล้น เตียงไม่พอช่วงหัวค่ำ' : '', kpi: { 'EKG ภายใน 10 นาที ในผู้ป่วยเจ็บหน้าอก': [String(pick(2, 4)), '4'], 'Over triage': String(pick(0, 2)), 'Under triage': String(pick(0, 1)) } });
        });
      }
      save();
    }
    return store;
  }
  var DEMO_ACCOUNTS = [
    { e: 'admin.demo@gmail.com', label: 'กมลวรรณ (Admin)' },
    { e: 'head.demo@gmail.com', label: 'สุดารัตน์ (หัวหน้าหน่วย)' },
    { e: 'staff.demo@gmail.com', label: 'วิภาวี (เจ้าหน้าที่)' },
    { e: 'quality.demo@gmail.com', label: 'พิมพ์ชนก (งานคุณภาพ)' },
    { e: 'er.shared.demo@gmail.com', label: 'คอมพิวเตอร์กลาง ER (บัญชีกลาง)' },
    { e: 'new.demo@gmail.com', label: 'ผู้ใช้ใหม่ (ยังไม่สมัคร)' }
  ];
  function demoCall(action, data, auth) {
    demo = demo || demoStore();
    return new Promise(function (ok, bad) {
      setTimeout(function () {
        try {
          var now = new Date(Date.now() + (LS.get('demo.skew', 0)));
          var email;
          if (action === 'login') { email = auth.idToken; var me = ErCore.handle(demo, { now: now }, email, 'me', {}); me.session = JSON.stringify({ e: email, x: now.getTime() + 10 * 3600000 }); return ok(me); }
          var s = JSON.parse(auth.session || 'null'); if (!s) throw codeErr('no_auth', 'กรุณาเข้าสู่ระบบ');
          if (now.getTime() > s.x) throw codeErr('expired', 'หมดเวรแล้ว');
          var res = ErCore.handle(demo, { now: now, via: s.as ? s.e : null }, s.as || s.e, action, data);
          if (action === 'claim') res.session = JSON.stringify({ e: s.e, as: s.as, x: res.sessionExp });
          if (action === 'actAs') res.session = JSON.stringify({ e: s.e, as: res.as, x: now.getTime() + 10 * 3600000 });
          ok(JSON.parse(JSON.stringify(res)));
        } catch (e) { bad(e); }
      }, 120);
    });
  }
  function codeErr(code, msg) { var e = new Error(msg); e.code = code; return e; }

  // ---------- real backend ----------
  function remoteCall(action, data, auth) {
    var body = JSON.stringify({ action: action, data: data || {}, session: auth.session, idToken: auth.idToken });
    return fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body, redirect: 'follow' })
      .then(function (r) {
        if (!r.ok) throw codeErr('network', 'เชื่อมต่อหลังบ้านไม่ได้ (' + r.status + ')');
        return r.text().then(function (t) {
          try { return JSON.parse(t); } catch (e) {
            var m = /(?:Type|Reference|Syntax|Range)?Error:[^<]{0,140}/.exec(t) || /<title>([^<]*)<\/title>/i.exec(t);
            throw codeErr('backend', 'หลังบ้าน (Apps Script) ทำงานผิดพลาด' + (m ? ': ' + (m[1] || m[0]).trim() : '') + ' — ตรวจว่าวางโค้ดครบทั้ง 2 ไฟล์ และกด Deploy เป็น New version แล้ว');
          }
        });
      })
      .then(function (j) { if (!j.ok) throw codeErr(j.code, j.message); return j.result; }, function (e) { if (e.code) throw e; throw codeErr('network', 'ไม่มีอินเทอร์เน็ต หรือเชื่อมต่อไม่ได้'); });
  }

  var session = LS.get('session', null);
  function call(action, data) {
    var auth = { session: session && session.token };
    return (DEMO ? demoCall : remoteCall)(action, data, auth).then(function (res) {
      if (res && res.session) setSession(res.session);
      return res;
    });
  }
  function login(idToken) {
    return (DEMO ? demoCall : remoteCall)('login', {}, { idToken: idToken }).then(function (res) { setSession(res.session); return res; });
  }
  function setSession(tok) { session = { token: tok }; LS.set('session', session); }
  function logout() { session = null; LS.del('session'); }

  // ---------- offline queue for submissions ----------
  var queue = LS.get('queue', []), flushing = false, listeners = [];
  function submit(rec) {
    queue.push(rec); LS.set('queue', queue); notify(); flush();
  }
  function flush() {
    if (flushing || !queue.length || !session) return;
    if (!DEMO && !navigator.onLine) return;
    flushing = true;
    var rec = queue[0];
    call('submit', rec).then(function () {
      queue.shift(); LS.set('queue', queue); flushing = false; notify(); flush();
    }, function (e) {
      flushing = false;
      if (e.code === 'network') { notify(); setTimeout(flush, 15000); return; }
      // the server refused it (e.g. shift closed): drop it and tell the user
      queue.shift(); LS.set('queue', queue); notify(e); flush();
    });
  }
  function notify(e) { listeners.forEach(function (f) { f(queue.length, e); }); }
  window.addEventListener('online', flush);
  setInterval(flush, 30000);

  return {
    DEMO: DEMO, DEMO_ACCOUNTS: DEMO_ACCOUNTS, CLIENT_ID: CFG.GOOGLE_CLIENT_ID, LS: LS,
    // wake the Apps Script container while the user is still looking at the screen (cold starts take seconds)
    warm: function () { if (!DEMO && window.fetch) try { fetch(CFG.API_URL, { mode: 'no-cors', cache: 'no-store' }).catch(function () {}); } catch (e) {} },
    call: call, login: login, logout: logout, hasSession: function () { return !!session; },
    submit: submit, flush: flush, pending: function () { return queue.length; }, onQueue: function (f) { listeners.push(f); },
    resetDemo: function () { LS.del('demo.db'); LS.del('session'); LS.del('queue'); LS.del('work'); demo = null; }
  };
})();
