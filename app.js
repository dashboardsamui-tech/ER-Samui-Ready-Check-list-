/* ER Samui Daily Check — UI */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var API = ErApi, LS = API.LS, C = ErCore, CL = C.CHECK_LISTS;
  var UA = navigator.userAgent || '', IN_APP = /\bLine\/|FBAN|FBAV|FB_IAB|FBIOS|Instagram|MicroMessenger|KAKAOTALK|musical_ly|BytedanceWebview|; wv\)/i.test(UA);
  // LINE opens the page in the phone's own browser when asked
  if (/\bLine\//i.test(UA) && !/[?&]openExternalBrowser=1/.test(location.search)) { location.replace(location.pathname + (location.search ? location.search + '&' : '?') + 'openExternalBrowser=1' + location.hash); return; }
  var SH = {}; C.SHIFTS.forEach(function (s) { SH[s.id] = s; });
  var SHIFT_T = { D: '08:00–15:59', E: '16:00–23:59', N: '00:00–07:59' };
  var ROLE_DESC = { Leader: 'ออก EMS, ยาตู้เย็น + อุณหภูมิ', Inchart: 'หัวหน้าเวร, ยาเสพติด/HAD, สรุปเวร', M1: 'ห้อง Negative', M2: 'ห้อง Resuscitation', M3: 'Triage หน้า ER' };
  function rightDefs() { return (st.cfg && st.cfg.rightDefs) || C.defaultRightDefs(); }
  function rightName(id) { if (id === 'shared') return 'บัญชีกลาง'; var d = rightDefs().filter(function (x) { return x.id === id; })[0]; return d ? d.n : ''; }
  var CAP_N = { check: 'เช็คของตามหน้าที่', report: 'ดูหน้ารายงาน', admin: 'จัดการระบบ (Admin)' };
  function canCheck() { return !!(st.me && st.me.user && st.me.user.check !== false); }
  var POS0 = ['แพทย์', 'พยาบาล', 'เจ้าหน้าที่เก็บข้อมูล'];
  function posList() { return (st.cfg && st.cfg.positions) || (st.me && st.me.positions) || POS0; }
  var ESI_N = ['ESI 1 ช่วยชีวิตทันที', 'ESI 2 เร่งด่วนมาก', 'ESI 3 เร่งด่วน', 'ESI 4 ไม่เร่งด่วน', 'ESI 5 ทั่วไป'];

  var st = {
    scr: 'boot', me: null, cfg: null, version: 0, busy: false,
    reg: { name: '', nick: '', pos: 0 },
    pick: null,                       // {date, shift, role} on the assign screen
    work: LS.get('work', null),       // {date, shift, role, end, adm}
    tab: 0, sh: null, drafts: {}, dirty: {}, open: { x: 1, 0: 1 },
    dash: null, rep: { tab: 0, days: 14, data: null, filt: '', open: null }, admin: { tab: 0, users: null, audit: null, edit: null, edl: 'M1', fsec: 0, dirty: 0, del: null, date: null, shift: null }
  };

  // ---------- utilities ----------
  function toast(t) { var e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(function () { e.classList.remove('on'); }, 2400); }
  function fail(e) { st.busy = false; if (e && (e.code === 'expired' || e.code === 'no_auth')) return endSession(e.code === 'expired' ? 'หมดเวรแล้ว' : 'กรุณาเข้าสู่ระบบใหม่', e.message); toast(e && e.message || 'เกิดข้อผิดพลาด'); render(); }
  function name(u) { return u ? (u.nick ? u.name + ' (' + u.nick + ')' : u.name) : ''; }
  function perm() { return st.me && st.me.user ? +st.me.user.perm : 0; }
  function dkey(t) { var w = st.work; return 'd.' + w.date + '.' + w.shift + '.' + t + (w.adm ? '.adm' : ''); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function thDate(d) { var p = d.split('-'); return +p[2] + '/' + +p[1] + '/' + (+p[0] + 543); }
  var topbar = function (t, sub, right) { return '<div class="top"><div class="r1"><div><b>' + t + '</b><br><small>' + sub + '</small></div>' + (right || '') + '</div></div>'; };
  function chrome() { return (API.DEMO ? '<div class="demo">โหมดทดลอง: ข้อมูลเก็บในเครื่องนี้เท่านั้น <button class="btn sm ghost" data-act="resetdemo" style="min-height:28px;padding:0 8px;margin-left:6px;color:#fff;background:transparent">ล้างข้อมูลทดลอง</button></div>' : '') + (API.pending() ? '<div class="netbar">รอส่งขึ้นระบบ ' + API.pending() + ' รายการ · จะส่งให้อัตโนมัติเมื่อมีสัญญาณ</div>' : ''); }

  // ---------- boot / auth ----------
  function boot() {
    API.warm();
    if (!API.hasSession()) { st.scr = 'login'; return render(); }
    var cached = LS.get('me', null);
    if (cached && cached.user && cached.user.status === 'active') afterMe(cached, true); // open instantly, confirm below
    API.call('me').then(function (me) { afterMe(me, false, !!cached); }, function (e) {
      if (e.code === 'network' && cached) return; // offline: keep working from the cached profile
      API.logout(); LS.del('me'); st.scr = 'login'; render(); if (e.code !== 'no_auth' && e.code !== 'expired') toast(e.message);
    });
  }
  // quiet: refresh of an already shown screen; keep the user where they are unless their access changed
  function afterMe(me, fromCache, quiet) {
    if (me.config) me.config = C.upgrade(me.config); // tolerate an older backend / cached config
    if (!fromCache) { LS.set('me', { email: me.email, user: me.user, config: me.config, version: me.version }); }
    if (fromCache) { var now = new Date(); me.current = C.currentShift(now); me.open = C.openShifts(now); }
    if (quiet && st.me && me.user && me.user.status === 'active' && st.scr !== 'login' && st.scr !== 'boot') {
      st.me = me; if (st.scr !== 'work' || st.work.adm) { st.cfg = me.config; st.version = me.version; }
      if (me.team && st.scr === 'assign') st.team = me.team;
      render.keep = true; return render();
    }
    st.me = me; st.busy = false;
    if (me.team) st.team = me.team;
    if (!me.user) { st.scr = 'reg'; return render(); }
    if (me.user.status === 'pending') { st.scr = 'pending'; return render(); }
    if (me.user.status !== 'active') { API.logout(); st.scr = 'login'; toast('บัญชีนี้ถูกพักสิทธิ์ กรุณาติดต่อ Admin'); return render(); }
    if (me.user.shared && !me.via) return openPick();
    st.cfg = me.config; st.version = me.version;
    if (st.work && !st.work.adm && st.work.end > Date.now()) return enterWork(st.work);
    st.work = null; LS.del('work');
    if (me.user.home === 'report' && perm() >= 1) { st.scr = 'report'; st.rep.tab = st.rep.tab || 0; loadReport(); return render(); } // e.g. งานคุณภาพ: reports first
    if (!canCheck() && perm() >= 2) { st.scr = 'admin'; loadAdminTab(); return render(); } // no staff right: straight to their own page
    if (!canCheck() && perm() >= 1) { st.scr = 'report'; st.rep.tab = st.rep.tab || 0; loadReport(); return render(); }
    st.scr = 'assign'; render();
  }
  // ---------- shared ward account: who is using it ----------
  function openPick() { st.scr = 'pick'; st.work = null; LS.del('work'); st.pickq = ''; st.picks = null; render(); API.call('pickList').then(function (r) { st.picks = r.users; render(); }, fail); }
  function pickView() {
    var q = (st.pickq || '').toLowerCase(), L = st.picks;
    var list = !L ? '<div class="card"><span class="spin"></span> กำลังโหลดรายชื่อ…</div>' : '<div class="card">' + (L.filter(function (u) { return !q || (u.name + ' ' + u.nick + ' ' + u.pos).toLowerCase().indexOf(q) >= 0; }).map(function (u) {
      return '<button class="acct" data-as="' + esc(u.email) + '"><span class="av">' + esc((u.nick || u.name)[0] || '?') + '</span><span><b>' + esc(name(u)) + '</b><br><small>' + esc(u.pos || '') + '</small></span><span class="tag">เลือก ›</span></button>';
    }).join('') || '<p class="tag">ไม่พบชื่อ ถ้ายังไม่เคยลงทะเบียน ให้เข้าระบบด้วย Gmail ของตัวเองครั้งแรกเพื่อสมัคร</p>') + '</div>';
    return topbar('ใครกำลังใช้งาน?', 'คอมพิวเตอร์กลาง ER · ' + esc(st.me.email), '<button class="btn sm ghost tb" data-act="logout">ออก</button>') + chrome() +
      '<div class="body narrow"><div class="card"><label class="f" for="pq">ค้นหาชื่อ / ชื่อเล่น</label><input class="i" id="pq" data-pq="1" value="' + esc(st.pickq || '') + '" autocomplete="off" placeholder="พิมพ์ชื่อ…"><p class="tag" style="margin:8px 0 0">ข้อมูลที่บันทึกจะเป็นชื่อของคุณ บัญชีกลางใช้ได้เฉพาะงานเช็คและสรุปเวร หน้ารายงานและ Admin ต้องเข้าด้วย Gmail ของตัวเอง</p></div>' + list + '</div>';
  }
  function onGoogle(resp) { st.busy = true; st.loginErr = ''; render(); API.login(resp.credential).then(function (me) { afterMe(me); }, function (e) { st.busy = false; API.logout(); st.scr = 'login'; st.loginErr = (e && e.message || 'เข้าสู่ระบบไม่สำเร็จ') + (e && e.code ? ' [' + e.code + ']' : ''); render(); }); }
  function endSession(title, msg) {
    var w = st.work;
    var finish = function () {
      API.logout(); LS.del('me'); st.work = null; LS.del('work'); st.me = null; st.scr = 'login'; st.drafts = {}; st.dirty = {};
      $('#ovt').textContent = title; $('#ovm').textContent = msg || 'ระบบออกจากระบบให้อัตโนมัติ ข้อมูลที่บันทึกไว้ถูกส่งแล้ว ไม่มีการค้างในระบบ';
      $('#ov').classList.add('on'); render();
    };
    if (w && !w.adm) { Object.keys(st.dirty).forEach(function (t) { if (st.dirty[t]) { draft(t).dr = 1; sendType(t, true); } }); }
    finish();
  }

  // ---------- shift work ----------
  function tabsFor(w) {
    var r = w.role, night = w.shift === 'N';
    if (r === 'Leader') return night ? [{ l: 'ยา + ห้อง Negative', g: ['L', 'M1'] }, { l: 'อุณหภูมิตู้เย็น', k: 'T' }] : [{ l: 'ยาตู้เย็น', g: ['L'] }, { l: 'อุณหภูมิตู้เย็น', k: 'T' }];
    if (r === 'M1') return night && !w.adm ? [{ l: 'ห้อง Negative', k: 'X' }] : [{ l: 'ห้อง Negative', g: ['M1'] }];
    if (r === 'M2') return [{ l: 'อุปกรณ์ Resuscitation', g: ['M2'] }, { l: 'ยาฉุกเฉิน', g: ['MD'] }];
    if (r === 'M3') return [{ l: 'นับผู้ป่วย Triage', k: 'E' }];
    return [{ l: 'ยาเสพติด/HAD', k: 'N' }, { l: 'ภาพรวมเวร', k: 'O' }, { l: 'สรุปเวร', k: 'S' }, { l: 'ภาระงาน', k: 'D' }];
  }
  function typesOfTab(t) { return t.g ? t.g : (t.k && 'TENS'.indexOf(t.k) >= 0 ? [t.k] : []); }
  function enterWork(w) {
    st.work = w; st.tab = 0; st.drafts = {}; st.dirty = {}; st.scr = 'work'; st.busy = true;
    if (!w.adm) LS.set('work', w);
    render();
    return API.call('shift', { date: w.date, shift: w.shift }).then(function (sh) { st.sh = sh; st.busy = false; render(); }, fail);
  }
  function draft(t) {
    if (st.drafts[t]) return st.drafts[t];
    var saved = LS.get(dkey(t), null), latest = st.sh && st.sh.latest[t], prevExp = st.sh && st.sh.exp && st.sh.exp[t];
    if (saved && latest && (+latest.payload._t || 0) > (+saved._t || 0)) saved = null; // someone continued on another device
    var d = saved || (latest ? clone(latest.payload) : null);
    if (!d) {
      if (CL.indexOf(t) >= 0) d = { chk: {}, note: {}, exp: clone(prevExp || {}) };
      else if (t === 'T') d = { temp: null, fix: '' };
      else if (t === 'E') d = { esi: [0, 0, 0, 0, 0] };
      else if (t === 'N') { d = { nc: {}, exp: clone(prevExp || {}) }; st.cfg.narc.forEach(function (x) { d.nc[x.n] = { l: x.t, u: 0, y: 0 }; }); }
      else if (t === 'S') d = { f: {}, opt: {}, risk: '', kpi: {} };
    }
    d.chk = d.chk || {}; d.note = d.note || {}; d.exp = d.exp || {}; d.nc = d.nc || {}; d.f = d.f || {}; d.opt = d.opt || {}; d.kpi = d.kpi || {};
    if (!saved && !latest && (CL.indexOf(t) >= 0 || t === 'N') && !st.work.adm && isExpDay(st.work.date) && hasExp(t) && !(prevExp && prevExp._d === st.work.date)) {
      d.reExp = true; d.expPrev = clone(prevExp || {}); delete d.expPrev._d; d.exp = {}; // the 1st/15th: every Exp date entered again
    }
    if (prevExp && !d.reExp && (CL.indexOf(t) >= 0 || t === 'N')) Object.keys(prevExp).forEach(function (k) { if (!d.exp[k] && prevExp[k]) d.exp[k] = prevExp[k]; }); // Exp dates stay until someone changes them
    return (st.drafts[t] = d);
  }
  function touch(t) { st.dirty[t] = 1; st.drafts[t]._t = Date.now(); LS.set(dkey(t), st.drafts[t]); }
  function sendDirty() { var w = st.work; if (w && !w.adm) Object.keys(st.dirty).forEach(function (t) { if (st.dirty[t]) { draft(t).dr = 1; sendType(t, true); } }); }
  function backToAssign() { sendDirty(); st.work = null; st.sh = null; LS.del('work'); st.scr = 'assign'; st.pick = null; loadTeam(); render(); }
  function sendType(t, silent) {
    var w = st.work, d = draft(t);
    d.v = st.version;
    API.submit({ date: w.date, shift: w.shift, role: w.role, type: t, byAdmin: !!w.adm, payload: d });
    st.dirty[t] = 0;
    if (!silent) render();
  }

  // ---------- render pieces ----------
  function itemKeys(list) { var o = []; list.items.forEach(function (x) { o.push(x.n); x.sub.forEach(function (s) { o.push(x.n + '>' + s); }); }); return o; }
  function progOf(t, d) { var l = st.cfg.lists[t], k = itemKeys(l); d = d || draft(t); return [k.filter(function (x) { return d.chk[x]; }).length, k.length]; }
  function gprog(g) { return g.reduce(function (a, t) { var p = progOf(t); return [a[0] + p[0], a[1] + p[1]]; }, [0, 0]); }
  function narcOk(x, d) { var o = (d || draft('N')).nc[x.n] || { l: x.t, u: 0, y: 0 }; return o.l + o.u === x.t && (!x.ys || o.u === o.y); }
  function tabBadge(t) {
    if (t.g) { var p = gprog(t.g); return ' <span class="cnt ' + (p[0] === p[1] ? 'done' : '') + '">' + p[0] + '/' + p[1] + '</span>'; }
    if (t.k === 'N') { var n = st.cfg.narc.filter(function (x) { return narcOk(x); }).length; return ' <span class="cnt ' + (n === st.cfg.narc.length ? 'done' : 'bad') + '">' + n + '/' + st.cfg.narc.length + '</span>'; }
    return typesOfTab(t).some(function (x) { return st.dirty[x]; }) ? ' <span class="cnt">ยังไม่ส่ง</span>' : '';
  }
  // days left until expiry, counted in Bangkok calendar days; always shown so staff see the countdown
  function expDays(v) { if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return null; return Math.round((Date.parse(v + 'T00:00:00Z') - Date.parse(C.ymd(C.local(new Date())) + 'T00:00:00Z')) / 864e5); }
  function expTag(v) {
    var n = expDays(v); if (n == null) return '';
    return n < 0 ? '<span class="pill bad">หมดอายุแล้ว ' + (-n) + ' วัน</span>' : n === 0 ? '<span class="pill bad">หมดอายุวันนี้</span>' : n <= 30 ? '<span class="pill w">เหลือ ' + n + ' วัน</span>' : '<span class="pill ok">เหลือ ' + n + ' วัน</span>';
  }
  function expKeys(key, n) { var o = []; for (var j = 0; j < n; j++) o.push(j ? key + '#' + (j + 1) : key); return o; }
  // attr: data-exp (value "t|key") or data-nexp (value "key"); t = record type the draft belongs to
  function expRows(t, key, n) {
    var d = draft(t), attr = t === 'N' ? 'data-nexp' : 'data-exp';
    return expKeys(key, n).map(function (k, j) {
      var v = d.exp[k] || '', pv = d.reExp && d.expPrev ? d.expPrev[k] : '', ref = t === 'N' ? k : t + '|' + k;
      return '<div class="exp' + (d.reExp && !v ? ' need' : '') + '">Exp' + (n > 1 ? ' ' + (j + 1) : '') + ' <input class="i" type="date" ' + attr + '="' + esc(ref) + '" value="' + esc(v) + '"> ' + expTag(v) +
        (d.reExp && !v ? (pv ? '<span class="tag">ครั้งก่อน ' + thDate(pv) + '</span> <button class="btn sm ghost" data-useprev="' + esc(t + '|' + k) + '">ยืนยันวันเดิม</button>' : '<span class="pill w">ต้องลงใหม่</span>') : '') + '</div>';
    }).join('');
  }
  function isExpDay(date) { var dd = +String(date).slice(8, 10); return (st.cfg.expDays || []).indexOf(dd) >= 0; }
  function expMissing(t) { // Exp slots still empty in a re-entry draft
    var d = draft(t); if (!d.reExp) return 0; var n = 0;
    if (t === 'N') st.cfg.narc.forEach(function (x) { expKeys(x.n, x.e == null ? 1 : +x.e).forEach(function (k) { if (!d.exp[k]) n++; }); });
    else st.cfg.lists[t].items.forEach(function (x) { expKeys(x.n, +x.e || 0).forEach(function (k) { if (!d.exp[k]) n++; }); });
    return n;
  }
  function hasExp(t) { return t === 'N' ? st.cfg.narc.some(function (x) { return x.e == null || +x.e; }) : CL.indexOf(t) >= 0 && st.cfg.lists[t].items.some(function (x) { return +x.e; }); }
  function expBanner(types) {
    var need = types.filter(function (t) { return draft(t).reExp; }); if (!need.length) return '';
    var left = need.reduce(function (a, t) { return a + expMissing(t); }, 0), day = +String(st.work.date).slice(8, 10);
    return '<div class="card full expday"><b>วันที่ ' + day + ' วันตรวจวันหมดอายุ</b><p style="margin:4px 0 0">ดูวัน Exp ที่ตัวยาจริงแล้วลงใหม่ทุกช่อง ถ้าเป็นล็อตเดิมให้กด "ยืนยันวันเดิม" ' + (left ? '<span class="pill w">เหลือ ' + left + ' ช่อง</span>' : '<span class="pill ok">ลงครบแล้ว</span>') + '</p></div>';
  }
  function lab(t, w) { var l = st.cfg.lists[t]; return l && l[w] || (w === 'yes' ? 'พร้อม' : 'ไม่พร้อม'); }
  function row(t, key, label, q, sub, nExp) {
    var d = draft(t), v = d.chk[key], a = esc(t + '|' + key);
    return '<div class="row"><div class="nm ' + (sub ? 'sub' : '') + '">' + esc(label) + (q !== '' ? ' <span class="q">× ' + esc(q) + '</span>' : '') + '</div>' +
      '<div class="yn"><button class="y ' + (v === 'y' ? 'on' : '') + '" data-k="' + a + '" data-v="y">' + esc(lab(t, 'yes')) + '</button><button class="n ' + (v === 'n' ? 'on' : '') + '" data-k="' + a + '" data-v="n">' + esc(lab(t, 'no')) + '</button></div>' +
      (nExp ? expRows(t, key, nExp) : '') +
      (v === 'n' ? '<div class="note"><input class="i" placeholder="ปัญหา / ส่งซ่อม / แจ้งใคร" data-note="' + a + '" value="' + esc(d.note[key] || '') + '"></div>' : '') + '</div>';
  }
  function checklist(g) {
    var p = gprog(g);
    var h = expBanner(g) + '<div class="card full"><div class="sec"><div><b>' + p[0] + '/' + p[1] + '</b> รายการ' + (g.length > 1 ? ' · รวมงาน M1 ให้อัตโนมัติ' : '') + '</div></div><div class="prog"><i style="width:' + (p[1] ? p[0] / p[1] * 100 : 0) + '%"></i></div></div>';
    g.forEach(function (t) {
      var l = st.cfg.lists[t], pp = progOf(t);
      h += '<div class="card full"><div class="sec"><h3 style="margin:0">' + esc(l.title) + ' <span class="tag">' + pp[0] + '/' + pp[1] + '</span></h3><button class="btn sm ghost" data-all="' + t + '">' + esc(lab(t, 'yes')) + 'ทั้งหมด</button></div>' + (l.items.some(function (x) { return +x.e; }) ? '<p class="tag" style="margin:0 0 4px">วัน Exp ที่กรอกไว้จะติดไปทุกเวรอัตโนมัติ' + ((st.cfg.expDays || []).length ? ' และต้องลงใหม่ทุกวันที่ ' + st.cfg.expDays.join(', ') + ' ของเดือน' : '') + '</p>' : '') + '<div class="lst">';
      var lastG = null;
      l.items.forEach(function (x) { if (x.g && x.g !== lastG) h += '<h4 class="grph">' + esc(x.g) + '</h4>'; lastG = x.g || lastG; var g = row(t, x.n, x.n, x.q, 0, +x.e || 0); x.sub.forEach(function (s) { g += row(t, x.n + '>' + s, s, '', 1, 0); }); h += '<div class="grp">' + g + '</div>'; });
      h += '</div></div>';
    });
    return h;
  }
  function tempView() {
    var d = draft('T'), c = st.cfg.temp, v = d.temp, bad = v != null && (v < c.min || v > c.max);
    return '<div class="card" style="text-align:center"><h3>อุณหภูมิตู้เย็นแช่ยา</h3><p class="tag">ช่วงที่ยอมรับ ' + c.min + '–' + c.max + ' °C</p>' +
      '<div class="step" style="justify-content:center"><button data-temp="-0.5" aria-label="ลด">−</button><output class="big" style="min-width:90px;color:' + (v == null ? 'var(--mute)' : bad ? 'var(--red)' : 'var(--ok)') + '">' + (v == null ? '—' : v.toFixed(1)) + '</output><button data-temp="0.5" aria-label="เพิ่ม">+</button></div>' +
      '<p>°C ' + (v == null ? '<span class="tag">แตะ + หรือ − เพื่อเริ่มที่ 4.0</span>' : bad ? '<span class="pill bad">นอกช่วง</span>' : '<span class="pill ok">ปกติ</span>') + '</p>' +
      (bad ? '<input class="i" data-fix="1" placeholder="การแก้ไข (จำเป็น) เช่น ย้ายยา แจ้งช่าง" value="' + esc(d.fix || '') + '">' : '') + '</div>';
  }
  function esiView() {
    var d = draft('E'), tot = d.esi.reduce(function (a, b) { return a + b; }, 0);
    return '<div class="card"><div class="sec"><h3>ผู้ป่วยเวรนี้</h3><span class="big">' + tot + '</span></div><p class="tag">กด + ทุกครั้งที่คัดกรองเสร็จ ไม่ต้องใส่ชื่อผู้ป่วย ระบบส่งให้เองทุก 10 ครั้งที่กด</p></div><div class="card">' +
      ESI_N.map(function (n, i) { return '<div class="row"><div class="nm">' + n + '</div><div class="step"><button data-esi="' + i + '" data-d="-1" aria-label="ลด">−</button><output>' + d.esi[i] + '</output><button data-esi="' + i + '" data-d="1" aria-label="เพิ่ม" class="plus">+</button></div></div>'; }).join('') + '</div>';
  }
  function stp(n, f, v, lab) { return '<div class="nf"><label>' + lab + '</label><div class="step sm"><button data-nk="' + esc(n) + '" data-nf="' + f + '" data-d="-1" aria-label="ลด ' + lab + '">−</button><output>' + v + '</output><button data-nk="' + esc(n) + '" data-nf="' + f + '" data-d="1" aria-label="เพิ่ม ' + lab + '">+</button></div></div>'; }
  function narcView() {
    var d = draft('N'), all = st.cfg.narc, ok = all.filter(function (x) { return narcOk(x); }).length;
    return expBanner(['N']) + '<div class="card full"><div class="sec"><div><b>' + ok + '/' + all.length + '</b> ตรงกัน</div></div><div class="prog"><i style="width:' + (all.length ? ok / all.length * 100 : 0) + '%"></i></div><p class="tag" style="margin:6px 0 0">กฎ: คงเหลือ + ซาก = Total · ซาก = ใบ ยส. · วัน Exp ติดไปทุกเวร' + ((st.cfg.expDays || []).length ? ' ลงใหม่ทุกวันที่ ' + st.cfg.expDays.join(', ') : '') + '</p></div>' +
      all.map(function (x) {
        var o = d.nc[x.n] || (d.nc[x.n] = { l: x.t, u: 0, y: 0 }), s1 = o.l + o.u - x.t, s2 = o.u - o.y, m = [];
        if (s1) m.push('คงเหลือ + ซาก = ' + (o.l + o.u) + ' ' + (s1 > 0 ? 'เกิน' : 'ขาด') + ' Total ' + Math.abs(s1));
        if (x.ys && s2) m.push('ซาก ' + o.u + ' ไม่ตรงกับใบ ยส. ' + o.y);
        return '<div class="card ' + (m.length ? 'warnc' : '') + '"><div class="sec"><b>' + esc(x.n) + '</b><span>Total ' + x.t + ' ' + (m.length ? '<span class="pill bad">ไม่ตรง</span>' : '<span class="pill ok">ตรง</span>') + '</span></div>' +
          '<div class="nfs">' + stp(x.n, 'l', o.l, 'คงเหลือในตู้') + (x.ys ? stp(x.n, 'u', o.u, 'ซาก (Amp)') + stp(x.n, 'y', o.y, 'ใบ ยส.') : stp(x.n, 'u', o.u, 'ใช้ไป')) + '</div>' +
          m.map(function (t) { return '<p class="err">' + t + '</p>'; }).join('') +
          '<div style="margin-top:6px;display:grid;gap:4px">' + expRows('N', x.n, x.e == null ? 1 : +x.e) + '</div></div>';
      }).join('');
  }
  function overView() {
    var sh = st.sh || { team: {}, latest: {} }, L = sh.latest, night = st.work.shift === 'N';
    var pr = function (t) { var x = L[t]; return x ? progOf(t, x.payload) : null; };
    var who = function (r) { return sh.team[r] ? sh.team[r].name : 'ยังไม่มีคนรับ'; };
    var rows = [['Leader', pr('L'), who('Leader') + (L.T && L.T.payload.temp != null ? ' · ตู้เย็น ' + L.T.payload.temp.toFixed(1) + ' °C' : ''), L.L && L.L.payload.dr], ['M1', pr('M1'), night ? 'ตรวจโดย Leader (เวรดึก)' : who('M1'), L.M1 && L.M1.payload.dr], ['M2', pr('M2'), who('M2'), L.M2 && L.M2.payload.dr], ['M2 ยา', pr('MD'), who('M2'), L.MD && L.MD.payload.dr], ['M3', null, who('M3') + (L.E ? ' · ผู้ป่วย ' + L.E.payload.esi.reduce(function (a, b) { return a + b; }, 0) + ' ราย' : '')]];
    var nr = [];
    CL.forEach(function (t) { if (!L[t]) return; var p = L[t].payload; Object.keys(p.chk || {}).forEach(function (k) { if (p.chk[k] === 'n') nr.push([k.replace('>', ' › '), p.note && p.note[k]]); }); });
    var nd = draft('N');
    return '<div class="card"><div class="sec"><h3 style="margin:0">สถานะการเช็คของเวร</h3><button class="btn sm ghost" data-act="refresh">รีเฟรช</button></div>' +
      rows.map(function (r) { return '<div class="row"><div class="nm">' + r[0] + '<br><span class="q">' + esc(r[2]) + '</span></div><div>' + (r[1] ? (r[3] ? '<span class="pill w">ร่าง ' + r[1][0] + '/' + r[1][1] + '</span>' : r[1][0] === r[1][1] ? '<span class="pill ok">ครบ ' + r[1][1] + '</span>' : '<span class="pill w">' + r[1][0] + '/' + r[1][1] + '</span>') : (r[0] !== 'M3' ? '<span class="pill bad">ยังไม่ส่ง</span>' : '')) + '</div></div>'; }).join('') + '</div>' +
      '<div class="card"><h3>ไม่พร้อมใช้ (' + nr.length + ')</h3>' + (nr.length ? nr.map(function (n) { return '<div class="row"><div class="nm">' + esc(n[0]) + (n[1] ? '<br><span class="q">' + esc(n[1]) + '</span>' : '') + '</div><span class="pill bad">ไม่พร้อม</span></div>'; }).join('') : '<p class="tag">ไม่มี</p>') + '</div>' +
      '<div class="card"><h3>ยาเสพติด</h3><p style="margin:0">' + st.cfg.narc.filter(function (x) { return narcOk(x, nd); }).length + '/' + st.cfg.narc.length + ' ตรงกัน</p></div>';
  }
  function fv(k) { return draft('S').f[k] || 0; }
  function cnt(k, req) { return '<div class="row"><div class="nm fm">' + esc(k) + (req ? ' <span style="color:var(--red)">*</span>' : '') + '</div><div class="step"><button data-f="' + esc(k) + '" data-d="-1" aria-label="ลด">−</button><output style="font-size:18px;min-width:36px">' + fv(k) + '</output><button data-f="' + esc(k) + '" data-d="1" aria-label="เพิ่ม">+</button></div></div>'; }
  function formItem(use) { var r = null; st.cfg.form.forEach(function (s) { s.items.forEach(function (x) { if (!r && x.use === use) r = x; }); }); return r; }
  function secById(id) { return st.cfg.form.filter(function (s) { return s.id === id; })[0]; }
  function secSum(sec, depth) {
    if (!sec || (depth || 0) > 4) return 0;
    return sec.items.reduce(function (a, x) { return a + (x.k === 's' ? secSum(secById(x.of), (depth || 0) + 1) : x.k === 'o' ? 0 : fv(x.n)); }, 0);
  }
  function sumView() {
    var d = draft('S'), F = st.cfg.form, totI = formItem('total'), tot = totI ? fv(totI.n) : null;
    var m3 = st.sh && st.sh.latest.E ? st.sh.latest.E.payload.esi.reduce(function (a, b) { return a + b; }, 0) : null;
    var opened = function (s, i) { return st.open[s.id] != null ? st.open[s.id] : i === 0; };
    var item = function (x) {
      if (x.k === 's') { var o = secById(x.of); return '<div class="row"><div class="nm fm">' + esc(x.n) + (x.req ? ' <span style="color:var(--red)">*</span>' : '') + '</div><div><b style="font-size:18px">' + secSum(o) + '</b> <span class="tag">รวมจาก "' + esc(o ? o.t : '?') + '"</span></div></div>'; }
      if (x.k === 'o') return '<div class="row"><div class="nm fm">' + esc(x.n) + '</div><div class="yn" style="flex-wrap:wrap;justify-content:flex-end">' + x.opts.map(function (h) { return '<button class="y ' + (d.opt[x.n] === h ? 'on' : '') + '" data-opt="' + esc(x.n) + '" data-v="' + esc(h) + '">' + esc(h.replace(/^รพ\./, '')) + '</button>'; }).join('') + '</div></div>';
      return cnt(x.n, x.req) + (x.use === 'total' && m3 != null && m3 !== fv(x.n) ? '<p style="margin:4px 0"><button class="btn sm ghost" data-act="pullm3">ใช้ยอดจาก M3: ' + m3 + ' ราย</button></p>' : '');
    };
    var html = '<div class="card full"><h3>รายงานประจำวัน ห้องฉุกเฉิน</h3><p class="tag" style="margin:0">' + thDate(st.work.date) + ' · ' + SH[st.work.shift].name + ' · ผู้รายงาน ' + esc(name(st.me.user)) + '</p></div>';
    F.forEach(function (sec, i) {
      var sum = secSum(sec), chk = sec.chk && tot != null ? '<p style="margin:4px 0">' + (sum === tot ? '<span class="pill ok">รวม ' + sum + ' = ผู้ป่วย ' + tot + '</span>' : '<span class="pill w">รวม ' + sum + ' ≠ ผู้ป่วย ' + tot + '</span>') + '</p>' : '';
      html += '<details class="card" data-sec="' + esc(sec.id) + '" ' + (opened(sec, i) ? 'open' : '') + '><summary>' + (i + 1) + '. ' + esc(sec.t) + (sec.items.some(function (x) { return x.use; }) ? '' : ' <span class="tag">(' + sum + ')</span>') + '</summary>' + chk + sec.items.map(item).join('') + '</details>';
    });
    return html + '<div class="card"><h3>' + (F.length + 1) + '. ความเสี่ยง / ปัญหาที่เจอ</h3><textarea class="i" data-risk="1" placeholder="ไม่ต้องใส่ชื่อหรือ HN ผู้ป่วย">' + esc(d.risk || '') + '</textarea></div>' +
      '<details class="card" data-sec="k" ' + (st.open.k ? 'open' : '') + '><summary>ตัวชี้วัดคุณภาพ</summary><p class="tag">แบบเศษส่วน: ทำได้ / ทั้งหมด · แบบนับ: จำนวนครั้ง</p>' +
      st.cfg.kpi.map(function (k) { var v = d.kpi[k[0]]; return '<div class="row"><div class="nm fm" style="font-size:14px">' + esc(k[0]) + '</div><div style="display:flex;gap:4px;align-items:center">' + (k[1] === 'f' ? '<input class="i" inputmode="numeric" style="width:56px;padding:6px" data-kpi="' + esc(k[0]) + '" data-pos="0" value="' + esc(v ? v[0] : '') + '" aria-label="ทำได้"> / <input class="i" inputmode="numeric" style="width:56px;padding:6px" data-kpi="' + esc(k[0]) + '" data-pos="1" value="' + esc(v ? v[1] : '') + '" aria-label="ทั้งหมด">' : '<input class="i" inputmode="numeric" style="width:64px;padding:6px" placeholder="0" data-kpi="' + esc(k[0]) + '" value="' + esc(v == null ? '' : v) + '" aria-label="จำนวน">') + '</div></div>'; }).join('') + '</details>';
  }
  var col = function (p) { return p > 110 ? 'var(--red)' : p < 90 ? 'var(--warn)' : 'var(--ok)'; };
  function liveCard() {
    var L = st.sh && st.sh.latest || {}, esi = L.E ? L.E.payload.esi : [0, 0, 0, 0, 0], n = (st.drafts.S && C.nursesOf(st.drafts.S.f, st.cfg)) || (L.S && C.nursesOf(L.S.payload.f, st.cfg)) || st.cfg.defaultNurses;
    var p = C.productivity(esi, n, st.cfg);
    return '<div class="card"><div class="sec"><h3 style="margin:0">เวรนี้</h3><button class="btn sm ghost" data-act="refresh">รีเฟรช</button></div><div class="grid3"><div><div class="big" style="color:' + col(p.pct) + '">' + Math.round(p.pct) + '%</div><span class="tag">Productivity</span></div><div><div class="big">' + p.hours.toFixed(1) + '</div><span class="tag">ชม.การพยาบาล</span></div><div><div class="big">' + p.need + '</div><span class="tag">ควรมีพยาบาล (มี ' + p.nurses + ')</span></div></div></div>';
  }
  function historyCards() {
    var D = st.dash;
    if (!D) return '<div class="card"><span class="spin"></span> กำลังโหลด…</div>';
    var rows = D.rows.filter(function (r) { return r.esi; }).map(function (r) { var p = C.productivity(r.esi, r.nurses, st.cfg); p.date = r.date; p.shift = r.shift; p.n = r.esi.reduce(function (a, b) { return a + b; }, 0); return p; });
    if (!rows.length) return '<div class="card"><h3>ย้อนหลัง</h3><p class="tag">ยังไม่มีข้อมูล ESI ในช่วงนี้</p></div>';
    var avg = rows.reduce(function (a, b) { return a + b.pct; }, 0) / rows.length, over = rows.filter(function (x) { return x.pct > 110; }).length, pt = rows.reduce(function (a, b) { return a + b.n; }, 0);
    var by = {}; rows.forEach(function (r) { (by[r.shift] = by[r.shift] || []).push(r.need); });
    var need = Object.keys(by).map(function (k) { return [k, Math.ceil(by[k].reduce(function (a, b) { return a + b; }, 0) / by[k].length)]; }).sort(function (a, b) { return b[1] - a[1]; })[0];
    var order = { N: 0, D: 1, E: 2 };
    rows.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : order[a.shift] - order[b.shift]; });
    return '<div class="card"><h3>' + D.days + ' วันที่ผ่านมา</h3><div class="grid3"><div><div class="big">' + Math.round(avg) + '%</div><span class="tag">เฉลี่ย</span></div><div><div class="big" style="color:var(--red)">' + over + '/' + rows.length + '</div><span class="tag">เวรที่เกิน 110%</span></div><div><div class="big">' + pt + '</div><span class="tag">ผู้ป่วยรวม</span></div></div></div>' +
      '<div class="card"><h3>ใช้ขออัตรากำลัง</h3><p style="margin:0;font-size:14.5px">' + SH[need[0]].name + 'ต้องการพยาบาลเฉลี่ย ' + need[1] + ' คนต่อเวร (ตามเกณฑ์ที่ตั้งไว้)</p></div>' +
      '<div class="card"><h3>Productivity รายเวร</h3><p class="tag">เส้นตั้ง = 110%</p><div class="bars">' + rows.map(function (s) { return '<div class="bar"><span>' + thDate(s.date).slice(0, -5) + ' ' + ({ D: 'ช', E: 'บ', N: 'ด' })[s.shift] + '</span><div class="t"><i style="width:' + Math.min(s.pct / 160 * 100, 100) + '%;background:' + col(s.pct) + '"></i><s style="left:' + (110 / 160 * 100) + '%"></s></div><b>' + Math.round(s.pct) + '%</b></div>'; }).join('') + '</div></div>';
  }
  function weightsCard() {
    if (perm() < 2) return '<p class="tag">เกณฑ์: ESI1–5 = ' + st.cfg.weights.join(', ') + ' ชม./ราย · ทำงานจริง ' + st.cfg.hrs + ' ชม./คน/เวร (Admin ปรับได้)</p>';
    var w = st.wedit || (st.wedit = { weights: st.cfg.weights.slice(), hrs: st.cfg.hrs });
    return '<div class="card"><h3>ตั้งเกณฑ์ภาระงาน</h3><p class="tag">รพ. ยังไม่มีเกณฑ์ตายตัว ปรับแล้วกดบันทึก ทุกเครื่องใช้ค่าใหม่</p>' +
      ['ESI 1', 'ESI 2', 'ESI 3', 'ESI 4', 'ESI 5'].map(function (n, i) { return '<div class="row"><div class="nm fm">' + n + ' <span class="q">ชม./ราย</span></div><div class="step"><button data-w="' + i + '" data-d="-0.05">−</button><output style="font-size:18px;min-width:56px">' + w.weights[i].toFixed(2) + '</output><button data-w="' + i + '" data-d="0.05">+</button></div></div>'; }).join('') +
      '<div class="row"><div class="nm fm">เวลาทำงานจริงต่อเวร <span class="q">ชม./คน</span></div><div class="step"><button data-hr="-0.5">−</button><output style="font-size:18px;min-width:56px">' + w.hrs.toFixed(1) + '</output><button data-hr="0.5">+</button></div></div>' +
      '<button class="btn" data-act="saveweights" style="margin-top:8px">บันทึกเกณฑ์</button></div>';
  }
  function loadDash(days) { st.dash = null; API.call('dashboard', { days: days || 14 }).then(function (d) { d.days = days || 14; st.dash = d; render(); }, fail); }

  // ---------- admin ----------
  var LISTS = { L: ['ยาตู้เย็น (Leader)', 'it'], M1: ['ห้อง Negative (M1)', 'it'], M2: ['Resuscitation (M2)', 'it'], MD: ['ยาฉุกเฉิน (M2)', 'it'], N: ['ยาเสพติด/HAD', 'narc'], F: ['สรุปเวร', 'form'], K: ['ตัวชี้วัด', 'kpi'], P: ['ตำแหน่งงาน', 'pos'], R: ['สิทธิ์ผู้ใช้', 'rights'], X: ['ค่าอื่นๆ', 'x'] };
  function editArr(k) { var c = st.admin.edit; if (k === 'F') { var f = c.form[st.admin.fsec]; return f ? f.items : []; } if (k === 'R') { if (!c.rightDefs) c.rightDefs = C.defaultRightDefs(); return c.rightDefs; } if (k === 'P') { if (!c._pos) c._pos = (c.positions || POS0).map(function (n) { return { n: n, o: n }; }); return c._pos; } return k === 'N' ? c.narc : k === 'K' ? c.kpi : k === 'X' ? [] : c.lists[k].items; }
  function stepper(attr, i, v) { return '<div class="step sm"><button ' + attr + '="' + i + '" data-d="-1" aria-label="ลด">−</button><output>' + v + '</output><button ' + attr + '="' + i + '" data-d="1" aria-label="เพิ่ม">+</button></div>'; }
  function uniqName(base) { var all = {}; st.admin.edit.form.forEach(function (s) { s.items.forEach(function (x) { all[x.n] = 1; }); }); var n = base, j = 2; while (all[n]) n = base + ' ' + j++; return n; }
  function admForm() {
    var A = st.admin, F = A.edit.form; if (A.fsec >= F.length) A.fsec = Math.max(0, F.length - 1);
    var sec = F[A.fsec];
    var h = '<div class="card full"><h3>หัวข้อในสรุปเวร</h3><div class="chips">' + F.map(function (s, i) { return '<button class="chip ' + (i === A.fsec ? 'on' : '') + '" data-fsec="' + i + '">' + (i + 1) + '. ' + esc(s.t) + '</button>'; }).join('') + '<button class="chip" data-act="fsadd">+ หัวข้อใหม่</button></div></div>';
    if (!sec) return h;
    h += '<div class="card full"><label class="f">ชื่อหัวข้อ</label><div class="etop" style="grid-template-columns:minmax(0,1fr) auto"><input class="i" data-fst="1" value="' + esc(sec.t) + '"><div class="mv"><button data-fsmv="-1" ' + (A.fsec ? '' : 'disabled') + ' aria-label="เลื่อนขึ้น">↑</button><button data-fsmv="1" ' + (A.fsec < F.length - 1 ? '' : 'disabled') + ' aria-label="เลื่อนลง">↓</button>' + (A.fdel ? '' : '<button class="dl" data-act="fsaskdel" aria-label="ลบหัวข้อ">✕</button>') + '</div></div>' +
      (A.fdel ? '<p class="err">ลบหัวข้อ "' + esc(sec.t) + '" และรายการทั้งหมดในหัวข้อนี้?</p><div class="uact"><button class="btn sm" data-act="fsdel">ยืนยันลบ</button><button class="btn sm ghost" data-act="fsno">ยกเลิก</button></div>' : '') +
      '<label class="tg"><input type="checkbox" data-fchk="1" ' + (sec.chk ? 'checked' : '') + '> ยอดรวมของหัวข้อนี้ต้องเท่ากับจำนวนผู้ป่วยทั้งหมด</label></div>';
    var others = F.filter(function (s) { return s !== sec; });
    h += '<div class="card full"><div class="sec"><h3 style="margin:0">รายการ <span class="tag">' + sec.items.length + '</span></h3>' + (A.dirty ? '<span class="pill w">ยังไม่บันทึก</span>' : '<span class="pill ok">v' + st.version + '</span>') + '</div>' +
      sec.items.map(function (x, i) {
        var kind = '<div class="ef"><label>ชนิด</label><select class="i" data-fk="' + i + '"><option value="c" ' + (x.k === 'c' ? 'selected' : '') + '>นับจำนวน (+/−)</option><option value="s" ' + (x.k === 's' ? 'selected' : '') + (others.length ? '' : ' disabled') + '>ยอดรวมจากหัวข้ออื่น</option><option value="o" ' + (x.k === 'o' ? 'selected' : '') + '>เลือก 1 ตัวเลือก</option></select></div>';
        var more = x.k === 's' ? '<div class="ef grow"><label>รวมจากหัวข้อ</label><select class="i" data-fof="' + i + '">' + others.map(function (s) { return '<option value="' + esc(s.id) + '" ' + (s.id === x.of ? 'selected' : '') + '>' + esc(s.t) + '</option>'; }).join('') + '</select></div>'
          : x.k === 'o' ? '<div class="ef grow"><label>ตัวเลือก (คั่นด้วย ,)</label><input class="i" data-fopts="' + i + '" value="' + esc((x.opts || []).join(', ')) + '"></div>'
          : '<div class="ef grow"><label>ใช้คำนวณ</label><select class="i" data-fuse="' + i + '"><option value="">—</option><option value="nurse" ' + (x.use === 'nurse' ? 'selected' : '') + '>นับเป็นบุคลากรพยาบาล (Productivity)</option><option value="total" ' + (x.use === 'total' ? 'selected' : '') + '>จำนวนผู้ป่วยทั้งหมดของเวร</option></select></div>';
        return '<div class="erow"><div class="etop"><span class="num">' + (i + 1) + '</span><input class="i" data-nm="' + i + '" value="' + esc(x.n) + '" aria-label="ชื่อรายการ"><div class="mv"><button data-mv="' + i + '" data-d="-1" ' + (i ? '' : 'disabled') + ' aria-label="เลื่อนขึ้น">↑</button><button data-mv="' + i + '" data-d="1" ' + (i < sec.items.length - 1 ? '' : 'disabled') + ' aria-label="เลื่อนลง">↓</button><button class="dl" data-rm="' + i + '" aria-label="ลบ">✕</button></div></div><div class="eext">' + kind + more + '<label class="tg"><input type="checkbox" data-freq="' + i + '" ' + (x.req ? 'checked' : '') + '> จำเป็น *</label></div></div>';
      }).join('') + '<button class="btn ghost" data-act="additem" style="margin-top:10px">+ เพิ่มรายการ</button></div>';
    return h + '<div class="card full"><p class="tag" style="margin:0">ข้อมูลที่ส่งไปแล้วยังอยู่ครบ ถ้าเปลี่ยนชื่อรายการ ข้อมูลเก่าจะเก็บไว้ใต้ชื่อเดิม · ช่อง "นับเป็นบุคลากรพยาบาล" ใช้คำนวณ Productivity (เลือกได้หลายช่อง ระบบจะรวมให้)</p>' + (A.dirty ? '<button class="btn ghost" data-act="discard" style="margin-top:8px">ยกเลิกการแก้ไข</button>' : '') + '</div>';
  }
  function admOther() {
    var c = st.admin.edit, A = st.admin;
    var num = function (key, v, step, lab, unit) { return '<div class="row"><div class="nm fm">' + lab + (unit ? ' <span class="q">' + unit + '</span>' : '') + '</div><div class="step sm"><button data-xc="' + key + '" data-d="-' + step + '">−</button><output style="min-width:52px">' + v + '</output><button data-xc="' + key + '" data-d="' + step + '">+</button></div></div>'; };
    return '<div class="card full"><div class="sec"><h3 style="margin:0">ค่าอื่นๆ</h3>' + (A.dirty ? '<span class="pill w">ยังไม่บันทึก</span>' : '<span class="pill ok">v' + st.version + '</span>') + '</div>' +
      num('tmin', c.temp.min, 0.5, 'อุณหภูมิตู้เย็นต่ำสุด', '°C') + num('tmax', c.temp.max, 0.5, 'อุณหภูมิตู้เย็นสูงสุด', '°C') +
      num('nurses', c.defaultNurses, 1, 'จำนวนพยาบาลตั้งต้น', 'ใช้เมื่อยังไม่กรอกสรุปเวร') + num('hrs', c.hrs, 0.5, 'เวลาทำงานจริงต่อเวร', 'ชม./คน') +
      '<label class="f" for="xd">วันที่ต้องลงวัน Exp ใหม่ทุกเดือน (คั่นด้วย ,)</label><input class="i" id="xd" data-expdays="1" inputmode="numeric" value="' + esc((c.expDays || []).join(', ')) + '" placeholder="เช่น 1, 15">' +
      '<p class="tag">เว้นว่าง = ไม่บังคับลงใหม่ · เกณฑ์ชั่วโมงต่อ ESI ปรับได้ที่หน้ารายงาน แท็บผู้ป่วย/ภาระงาน</p></div>';
  }
  function admUsers() {
    var U = st.admin.users; if (!U) return '<div class="card"><span class="spin"></span> กำลังโหลด…</div>';
    var me = st.me.email, pend = U.filter(function (u) { return u.status === 'pending'; }), rest = U.filter(function (u) { return u.status !== 'pending'; });
    return '<div class="card"><h3>รออนุมัติ (' + pend.length + ')</h3>' + (pend.length ? pend.map(function (u) { return '<div class="row"><div class="nm">' + esc(name(u)) + '<br><span class="q">' + esc(u.pos) + ' · ' + esc(u.email) + '</span></div><div class="yn"><button class="y" data-ap="' + esc(u.email) + '">อนุมัติ</button><button class="n" data-del="' + esc(u.email) + '">ปฏิเสธ</button></div></div>'; }).join('') : '<p class="tag">ไม่มีคำขอค้าง</p>') + '</div>' +
      '<div class="card"><h3>เพิ่มผู้ใช้เอง</h3><input class="i" id="nu-e" type="email" placeholder="อีเมล Gmail" autocomplete="off"><input class="i" id="nu-n" placeholder="ชื่อ-นามสกุล" style="margin-top:8px"><button class="btn" data-act="adduser" style="margin-top:8px">เพิ่ม</button></div>' +
      '<div class="card"><h3>เจ้าหน้าที่ (' + rest.length + ')</h3><p class="tag">แตะเพื่อมอบ/ถอนสิทธิ์ ให้ได้หลายสิทธิ์พร้อมกัน · ต้องมีสิทธิ์ที่เช็คของได้ (เช่น เจ้าหน้าที่) จึงจะรับหน้าที่ Leader/M1–M3/Inchart ได้ · ผู้ที่เช็คของได้จะเข้าหน้าเลือกเวรและหน้าที่ก่อนเสมอ แล้วกดปุ่ม รายงาน หรือ Admin ด้านบน · เพิ่ม/แก้ชื่อสิทธิ์ได้ที่ แก้เช็คลิสต์ › สิทธิ์ผู้ใช้ · บัญชีกลาง = Gmail ของคอมพิวเตอร์กลาง ER ทุกคนเลือกชื่อตัวเองก่อนใช้ และใช้ได้เฉพาะสิทธิ์เจ้าหน้าที่</p>' +
      rest.map(function (u) {
        var e = esc(u.email), self = u.email === me;
        return '<div class="urow ' + (u.status === 'active' ? '' : 'off') + '"><div><b>' + esc(name(u)) + '</b>' + (u.status === 'suspended' ? ' <span class="pill bad">พักสิทธิ์</span>' : '') + (self ? ' <span class="pill ok">คุณ</span>' : '') + '<br><span class="q">' + e + '</span></div>' +
          (u.shared ? '' : '<label class="upos">ตำแหน่ง <select class="i" data-upos="' + e + '">' + (posList().indexOf(u.pos) < 0 ? '<option selected>' + esc(u.pos || '—') + '</option>' : '') + posList().map(function (p) { return '<option ' + (p === u.pos ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></label>') +
          '<div class="chips">' + rightDefs().map(function (x) { return x.id; }).concat(['shared']).map(function (k) { var on = (u.rights || []).indexOf(k) >= 0; return '<button class="chip ' + (on ? 'on' : '') + '" data-right="' + e + '" data-v="' + k + '" aria-pressed="' + on + '">' + (on ? '✓ ' : '') + esc(rightName(k)) + '</button>'; }).join('') + '</div>' +
          (self ? '' : '<div class="uact"><button class="btn sm ghost" data-sus="' + e + '">' + (u.status === 'active' ? 'พักสิทธิ์' : 'คืนสิทธิ์') + '</button>' + (st.admin.del === u.email ? '<button class="btn sm" data-delok="' + e + '">ยืนยันลบ</button><button class="btn sm ghost" data-act="delno">ยกเลิก</button>' : '<button class="btn sm ghost dl" data-askdel="' + e + '">ลบ</button>') + '</div>') + '</div>';
      }).join('') + '</div>';
  }
  function admEdit() {
    var A = st.admin; if (!A.edit) A.edit = clone(st.cfg);
    var k = A.edl, ty = LISTS[k][1];
    var chips = '<div class="card full"><h3>เลือกรายการที่จะแก้</h3><div class="chips">' + Object.keys(LISTS).map(function (kk) { return '<button class="chip ' + (kk === k ? 'on' : '') + '" data-edl="' + kk + '">' + LISTS[kk][0] + '</button>'; }).join('') + '</div></div>';
    if (ty === 'form') return chips + admForm();
    if (ty === 'x') return chips + admOther();
    var arr = editArr(k);
    var rows = arr.map(function (x, i) {
      var nm = ty === 'kpi' ? x[0] : x.n, extra = '';
      if (ty === 'it') extra = '<div class="ef"><label>จำนวน</label>' + stepper('data-q', i, x.q) + '</div><div class="ef"><label>ช่อง Exp</label>' + stepper('data-ex', i, +x.e || 0) + '</div><div class="ef grow"><label>อุปกรณ์ย่อย (คั่นด้วย ,)</label><input class="i" data-sub="' + i + '" value="' + esc(x.sub.join(', ')) + '"></div><div class="ef grow"><label>กลุ่ม (หัวข้อ)</label><input class="i" data-grp="' + i + '" value="' + esc(x.g || '') + '" placeholder="ไม่มีกลุ่ม"></div>';
      if (ty === 'narc') extra = '<div class="ef"><label>Total</label>' + stepper('data-q', i, x.t) + '</div><div class="ef"><label>ช่อง Exp</label>' + stepper('data-ex', i, x.e == null ? 1 : +x.e) + '</div><label class="tg"><input type="checkbox" data-ys="' + i + '" ' + (x.ys ? 'checked' : '') + '> นับซาก + ใบ ยส.</label>';
      if (ty === 'rights') { var rc = (A.users || []).filter(function (u) { return (u.rights || []).indexOf(x.id) >= 0; }).length;
        extra = '<div class="chips">' + C.CAPS.map(function (cp) { var on = (x.can || []).indexOf(cp) >= 0, lock = x.id === 'admin' && cp === 'admin'; return '<button class="chip ' + (on ? 'on' : '') + '" data-rcap="' + i + '" data-v="' + cp + '" ' + (lock ? 'disabled' : '') + ' aria-pressed="' + on + '">' + (on ? '✓ ' : '') + CAP_N[cp] + '</button>'; }).join('') + '<button class="chip ' + (x.home === 'report' ? 'on' : '') + '" data-rhome="' + i + '" aria-pressed="' + (x.home === 'report') + '">' + (x.home === 'report' ? '✓ ' : '') + 'Login แล้วเข้าหน้ารายงานก่อน</button></div><span class="tag">' + (A.users ? 'มีผู้ใช้ ' + rc + ' คน' : '') + (x.id === 'admin' ? ' · สิทธิ์ Admin ลบไม่ได้' : '') + '</span>'; }
      if (ty === 'pos') { var cnt = (A.users || []).filter(function (u) { return u.pos === (x.o || x.n); }).length; extra = '<span class="tag">' + (x.o && x.o !== x.n ? 'เปลี่ยนชื่อจาก "' + esc(x.o) + '" · ' : '') + (A.users ? 'มีผู้ใช้ ' + cnt + ' คน' : '') + '</span>'; }
      if (ty === 'kpi') extra = '<div class="ef"><label>เป้าหมาย ' + (x[1] === 'f' ? '(ร้อยละ ≥)' : '(ไม่เกิน ครั้ง)') + '</label><input class="i" data-ktg="' + i + '" inputmode="decimal" value="' + esc(x[2] != null ? x[2] : '') + '" placeholder="ไม่ตั้ง" style="max-width:120px"></div><div class="seg"><button class="' + (x[1] === 'f' ? 'on' : '') + '" data-kt="' + i + '" data-v="f">ทำได้/ทั้งหมด</button><button class="' + (x[1] === 'c' ? 'on' : '') + '" data-kt="' + i + '" data-v="c">นับครั้ง</button></div>';
      return '<div class="erow"><div class="etop"><span class="num">' + (i + 1) + '</span><input class="i" data-nm="' + i + '" value="' + esc(nm) + '" aria-label="ชื่อรายการ"><div class="mv"><button data-mv="' + i + '" data-d="-1" ' + (i ? '' : 'disabled') + ' aria-label="เลื่อนขึ้น">↑</button><button data-mv="' + i + '" data-d="1" ' + (i < arr.length - 1 ? '' : 'disabled') + ' aria-label="เลื่อนลง">↓</button><button class="dl" data-rm="' + i + '" aria-label="ลบ">✕</button></div></div><div class="eext">' + extra + '</div></div>';
    }).join('');
    return chips +
      '<div class="card full"><div class="sec"><h3 style="margin:0">' + LISTS[k][0] + ' <span class="tag">' + arr.length + ' รายการ</span></h3>' + (A.dirty ? '<span class="pill w">ยังไม่บันทึก</span>' : '<span class="pill ok">v' + st.version + '</span>') + '</div>' +
      (ty === 'it' ? '<label class="f">ชื่อหัวข้อ</label><input class="i" data-ltitle="1" value="' + esc(A.edit.lists[k].title) + '"><div class="grid2"><div><label class="f">คำบนปุ่มผ่าน</label><input class="i" data-llab="yes" value="' + esc(A.edit.lists[k].yes || '') + '" placeholder="เช่น ครบ / พร้อม"></div><div><label class="f">คำบนปุ่มไม่ผ่าน</label><input class="i" data-llab="no" value="' + esc(A.edit.lists[k].no || '') + '" placeholder="เช่น ไม่ครบ / ไม่พร้อม"></div></div>' : '') + rows + '<button class="btn ghost" data-act="additem" style="margin-top:10px">+ เพิ่มรายการ</button></div>' +
      (ty === 'rights' ? '<div class="card full"><p class="tag" style="margin:0">กำหนดชื่อสิทธิ์ และเลือกว่าสิทธิ์นั้นทำอะไรได้ แล้วไปมอบให้แต่ละคนที่แท็บ ผู้ใช้และสิทธิ์ · ผู้ใช้ 1 คนมีได้หลายสิทธิ์ · ลบสิทธิ์แล้ว ผู้ที่เคยได้จะไม่ได้ความสามารถนั้นอีก</p></div>' : '') +
      (ty === 'pos' ? '<div class="card full"><p class="tag" style="margin:0">ใช้ในหน้าสมัครใช้งานและหน้าจัดการผู้ใช้ · เปลี่ยนชื่อแล้วผู้ใช้ที่มีตำแหน่งเดิมจะเปลี่ยนตามอัตโนมัติ · ลบตำแหน่งแล้วผู้ใช้เดิมยังแสดงตำแหน่งเดิม จนกว่า Admin จะเปลี่ยนให้ในแท็บผู้ใช้</p></div>' : '') +
      '<div class="card full"><p class="tag" style="margin:0">บันทึกแล้วทุกเครื่องได้รายการใหม่เมื่อเริ่มเวรครั้งถัดไป เวรที่กำลังเช็คอยู่ใช้รายการเดิมจนจบเวร ประวัติเก่ายังแสดงชื่อรายการตามเดิม</p>' + (A.dirty ? '<button class="btn ghost" data-act="discard" style="margin-top:8px">ยกเลิกการแก้ไข</button>' : '') + '</div>';
  }
  function admRoles() {
    var A = st.admin; if (!A.date) { var c = C.currentShift(new Date()); A.date = c.date; A.shift = c.shift; }
    return '<div class="card"><h3>ดูและแก้ไขข้อมูลทุก Role</h3><p class="tag">ใช้เมื่อเจ้าหน้าที่ลืมกดหรือกรอกผิด ทุกการแก้ของ Admin ถูกบันทึกในประวัติ</p><label class="f" for="adate">วันที่</label><input class="i" type="date" id="adate" value="' + esc(A.date) + '">' +
      '<label class="f">เวร</label><div class="grid3">' + C.SHIFTS.map(function (s) { return '<button class="opt ' + (A.shift === s.id ? 'on' : '') + '" data-ash="' + s.id + '"><b>' + s.name.replace('เวร', '') + '</b><span>' + SHIFT_T[s.id] + '</span></button>'; }).join('') + '</div></div>' +
      '<div class="card">' + C.ROLES.map(function (r) { return '<div class="row"><div class="nm">' + r + '<br><span class="q">' + ROLE_DESC[r] + '</span></div><button class="btn sm ghost" data-asrole="' + r + '">เปิดแก้ไข</button></div>'; }).join('') + '</div>';
  }
  var ACT_N = { admin_edit: 'Admin แก้ข้อมูลเวร', set_user: 'เปลี่ยนสิทธิ์/สถานะ', add_user: 'เพิ่มผู้ใช้', delete_user: 'ลบผู้ใช้', save_config: 'แก้เช็คลิสต์/เกณฑ์', shared_login: 'เข้าใช้ผ่านบัญชีกลาง' };
  function admLog() {
    var a = st.admin.audit; if (!a) return '<div class="card"><span class="spin"></span> กำลังโหลด…</div>';
    return '<div class="card"><h3>ประวัติการแก้ไข</h3>' + (a.length ? a.map(function (x) { return '<div class="row"><div class="nm fm">' + esc(ACT_N[x.action] || x.action) + ': ' + esc(x.detail) + '<br><span class="q">' + esc(x.name) + '</span></div><span class="tag">' + esc(new Date(x.ts).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })) + '</span></div>'; }).join('') : '<p class="tag">ยังไม่มี</p>') + '</div>';
  }
  function loadAdminTab() {
    var A = st.admin;
    if (A.tab === 0) API.call('users').then(function (r) { A.users = r.users; render(); }, fail);
    if (A.tab === 3) API.call('audit').then(function (r) { A.audit = r.items; render(); }, fail);
  }

  // ---------- reports & statistics (หัวหน้างาน / งานคุณภาพ / Admin only) ----------
  var TYPE_N = { L: 'ยาตู้เย็น', M1: 'ห้อง Negative', M2: 'Resuscitation', MD: 'ยา M2', T: 'อุณหภูมิตู้เย็น', E: 'นับผู้ป่วย ESI', N: 'ยาเสพติด/HAD', S: 'สรุปเวร' };
  var SH_S = { D: 'ช', E: 'บ', N: 'ด' }, SH_ORD = { N: 0, D: 1, E: 2 };
  var REP_T = ['ภาพรวม', 'KPI / รายเวร', 'ประวัติการตรวจ', 'ยาและอุปกรณ์', 'ผู้ป่วย/ภาระงาน', 'เจ้าหน้าที่'];
  function sum(a) { return a.reduce(function (x, y) { return x + (+y || 0); }, 0); }
  function pct(a, b) { return b ? Math.round(a * 100 / b) : 0; }
  function slotLabel(s) { return thDate(s.date).slice(0, -5) + ' ' + SH_S[s.shift]; }
  var MON_TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var MON_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function repSel() { var R = st.rep, t = C.currentShift(new Date()).date; return R.sel || (R.sel = { day: t, mo: +t.slice(5, 7), q: Math.floor((+t.slice(5, 7) - 1) / 3) + 1, y: +t.slice(0, 4) }); }
  function repRange() { // period of the report: { from, to, label } (labels in Buddhist Era)
    var R = st.rep, m = R.mode || 'recent', S = repSel(), today = C.currentShift(new Date()).date, sm, y, mo;
    if (m === 'day') return { from: S.day, to: S.day, label: 'วันที่ ' + thDate(S.day) };
    if (m === 'month') { y = S.y; mo = S.mo; return { from: y + '-' + (mo < 10 ? '0' : '') + mo + '-01', to: C.ymd(new Date(Date.UTC(y, mo, 0))), label: 'เดือน' + MON_TH[mo - 1] + ' ' + (y + 543) }; }
    if (m === 'quarter') { sm = (S.q - 1) * 3; return { from: C.ymd(new Date(Date.UTC(S.y, sm, 1))), to: C.ymd(new Date(Date.UTC(S.y, sm + 3, 0))), label: 'ไตรมาส ' + S.q + '/' + (S.y + 543) + ' (' + MON_S[sm] + '–' + MON_S[sm + 2] + ')' }; }
    if (m === 'year') return { from: S.y + '-01-01', to: S.y + '-12-31', label: 'ปี ' + (S.y + 543) };
    if (m === 'custom' && R.cf && R.ct) return { from: R.cf, to: R.ct, label: thDate(R.cf) + ' – ' + thDate(R.ct) };
    return { from: C.ymd(new Date(Date.parse(today + 'T00:00:00Z') - (R.days - 1) * 864e5)), to: today, label: R.days + ' วันล่าสุด' };
  }
  function repLabel() { var R = st.rep; return (R.label || '') + (R.sh ? ' · ' + SH[R.sh].name : ''); }
  function loadReport() {
    var R = st.rep, rg = repRange();
    R.data = null; R.agg = null; R.label = rg.label;
    API.call('report', { from: rg.from, to: rg.to }).then(function (d) { R.data = d; R.from = d.from; R.to = d.to; R.agg = aggregate(d); render(); }, fail);
  }
  function listKeys(t) { return itemKeys(st.cfg.lists[t]); }
  function aggregate(D) {
    var cfg = st.cfg, by = {}, now = Date.now(), A = { slots: [], notReady: [], freq: {}, temps: [], narcBad: [], exp: {}, person: {}, form: {}, kpi: {}, risks: [], rate: {}, staff: {}, hist: [] };
    D.records.forEach(function (r) { var k = r.date + '|' + r.shift; (by[k] = by[k] || { date: r.date, shift: r.shift })[r.type] = r; });
    var first = D.records.reduce(function (m, r) { return !m || r.date < m ? r.date : m; }, null); // days before the first record (before the app was used) are not counted
    A.since = first && first > D.from ? first : null;
    for (var t = Date.parse((A.since || D.from) + 'T00:00:00Z'), t1 = Date.parse(D.to + 'T00:00:00Z'); t <= t1; t += 864e5) {
      var ds = C.ymd(new Date(t));
      ['N', 'D', 'E'].forEach(function (sh) { if (st.rep.sh && sh !== st.rep.sh) return; if (C.shiftWindow(ds, sh).start <= now) A.slots.push(by[ds + '|' + sh] || { date: ds, shift: sh }); });
    }
    var info = cfg.form.filter(function (s) { return s.items.some(function (x) { return x.use === 'nurse'; }); })[0] || cfg.form[0];
    ['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].forEach(function (k) { A.rate[k] = 0; });
    A.slots.forEach(function (s) {
      ['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].forEach(function (k) { if (s[k]) A.rate[k]++; });
      s.esi = s.E && s.E.p.esi || null; s.pts = s.esi ? sum(s.esi) : null;
      s.nurses = s.S ? C.nursesOf(s.S.p.f, cfg) : null;
      s.prod = s.esi ? C.productivity(s.esi, s.nurses, cfg) : null;
      s.nr = 0;
      CL.forEach(function (k) {
        if (!s[k]) return; var p = s[k].p, keys = Object.keys(p.chk || {});
        keys.forEach(function (key) { if (p.chk[key] !== 'n') return; s.nr++; var label = key.replace('>', ' › ');
          A.notReady.push({ date: s.date, shift: s.shift, type: k, item: label, note: p.note && p.note[key] || '', name: s[k].name }); A.freq[label] = (A.freq[label] || 0) + 1; });
      });
      if (s.T && s.T.p.temp != null) A.temps.push({ s: s, v: +s.T.p.temp, bad: s.T.p.temp < cfg.temp.min || s.T.p.temp > cfg.temp.max, fix: s.T.p.fix || '' });
      if (s.N) cfg.narc.forEach(function (x) { var o = s.N.p.nc && s.N.p.nc[x.n]; if (!o) return; var m = [];
        if (o.l + o.u !== x.t) m.push('คงเหลือ+ซาก ' + (o.l + o.u) + ' ≠ Total ' + x.t); if (x.ys && o.u !== o.y) m.push('ซาก ' + o.u + ' ≠ ใบ ยส. ' + o.y);
        if (m.length) A.narcBad.push({ date: s.date, shift: s.shift, drug: x.n, msg: m.join(' · '), name: s.N.name }); });
      if (s.S) {
        var f = s.S.p.f || {};
        Object.keys(f).forEach(function (k) { A.form[k] = (A.form[k] || 0) + (+f[k] || 0); });
        info.items.forEach(function (x) { if (x.k !== 'c' || x.use === 'total') return; var b = A.staff[x.n] = A.staff[x.n] || { D: [], E: [], N: [] }; if (f[x.n] != null) b[s.shift].push(+f[x.n] || 0); });
        var kp = s.S.p.kpi || {}; Object.keys(kp).forEach(function (k) { var v = kp[k], o = A.kpi[k] = A.kpi[k] || { a: 0, b: 0, c: 0, n: 0 };
          if (Array.isArray(v)) { if (v[1] !== '' && v[1] != null) { o.a += +v[0] || 0; o.b += +v[1] || 0; o.n++; } } else if (v !== '' && v != null) { o.c += +v || 0; o.n++; } });
        if (s.S.p.risk) A.risks.push({ date: s.date, shift: s.shift, text: s.S.p.risk, name: s.S.name });
      }
      ['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].forEach(function (k) { if (!s[k]) return; var n = s[k].name || '—'; var pp = A.person[n] = A.person[n] || { total: 0 }; pp[k] = (pp[k] || 0) + 1; pp.total++; A.hist.push({ s: s, k: k, r: s[k] }); });
    });
    // latest expiry date per item (records come sorted date|shift|type; re-sort by time)
    D.records.slice().sort(function (a, b) { return a.ts < b.ts ? -1 : 1; }).forEach(function (r) {
      if ((CL.indexOf(r.type) < 0 && r.type !== 'N') || !r.p.exp) return;
      Object.keys(r.p.exp).forEach(function (k) { if (k.charAt(0) !== '_' && r.p.exp[k]) A.exp[r.type + '|' + k] = { type: r.type, item: k.replace('>', ' › ').replace(/#(\d+)$/, ' (Exp $1)'), date: r.p.exp[k] }; });
    });
    A.hist.sort(function (a, b) { return a.s.date !== b.s.date ? (a.s.date < b.s.date ? 1 : -1) : SH_ORD[b.s.shift] - SH_ORD[a.s.shift]; });
    A.withE = A.slots.filter(function (s) { return s.esi; });
    return A;
  }
  function histResult(h) { var r = histResult0(h); if (h.r.p && h.r.p.dr) r = ['w', 'ร่าง · ' + r[1]]; return r; }
  function histResult0(h) {
    var p = h.r.p, k = h.k;
    if (CL.indexOf(k) >= 0) { var keys = listKeys(k), y = p.yc != null ? p.yc : keys.filter(function (x) { return p.chk && p.chk[x] === 'y'; }).length, n = Object.keys(p.chk || {}).filter(function (x) { return p.chk[x] === 'n'; }).length;
      return [n ? 'bad' : y >= keys.length ? 'ok' : 'w', n ? lab(k, 'no') + ' ' + n + ' รายการ' : lab(k, 'yes') + ' ' + y + '/' + keys.length]; }
    if (k === 'T') { var bad = p.temp < st.cfg.temp.min || p.temp > st.cfg.temp.max; return [bad ? 'bad' : 'ok', (p.temp != null ? (+p.temp).toFixed(1) : '—') + ' °C' + (bad ? ' นอกช่วง' : '')]; }
    if (k === 'E') return ['ok', sum(p.esi || []) + ' ราย'];
    if (k === 'N') { var ok = st.cfg.narc.filter(function (x) { return narcOk(x, p); }).length; return [ok === st.cfg.narc.length ? 'ok' : 'bad', 'ตรง ' + ok + '/' + st.cfg.narc.length]; }
    return ['ok', 'ส่งแล้ว' + (h.s.pts != null ? '' : '')];
  }
  function histDetail(h) {
    var p = h.r.p, k = h.k, o = [];
    if (CL.indexOf(k) >= 0) Object.keys(p.chk || {}).forEach(function (x) { if (p.chk[x] === 'n') o.push(lab(k, 'no') + ': ' + x.replace('>', ' › ') + (p.note && p.note[x] ? ' — ' + p.note[x] : '')); });
    if (k === 'T' && p.fix) o.push('การแก้ไข: ' + p.fix);
    if (k === 'E') o.push(ESI_N.map(function (n, i) { return 'ESI ' + (i + 1) + ': ' + ((p.esi || [])[i] || 0); }).join(' · '));
    if (k === 'N') st.cfg.narc.forEach(function (x) { var c = p.nc && p.nc[x.n]; if (c && !narcOk(x, p)) o.push(x.n + ': คงเหลือ ' + c.l + ' · ซาก ' + c.u + (x.ys ? ' · ใบ ยส. ' + c.y : '')); });
    if (k === 'S') { var f = p.f || {}; o.push(Object.keys(f).filter(function (x) { return +f[x]; }).map(function (x) { return x + ' ' + f[x]; }).join(' · ')); if (p.risk) o.push('ความเสี่ยง: ' + p.risk); }
    if (h.r.byAdmin) o.push('แก้ไขโดย Admin');
    return o.length ? o.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') : '<div class="tag">ไม่มีรายการผิดปกติ</div>';
  }
  // ----- chart pieces (plain HTML/SVG, no library) -----
  function tile(v, lab, sub, tone) { return '<div class="tile"><div class="tv' + (tone ? ' ' + tone : '') + '">' + v + '</div><div class="tl">' + lab + '</div>' + (sub ? '<div class="tag">' + sub + '</div>' : '') + '</div>'; }
  function hbars(rows, unit, max) { // rows: [label, value, tip?]
    max = max || Math.max.apply(null, rows.map(function (r) { return r[1]; }).concat([1]));
    return '<div class="hb">' + rows.map(function (r) { return '<div class="hbr" data-tip="' + esc(r[2] || (r[0] + ': ' + r[1] + (unit || ''))) + '" tabindex="0"><span class="hbl">' + esc(r[0]) + '</span><span class="hbt"><i style="width:' + (r[1] / max * 100) + '%"></i></span><b>' + r[1] + (unit || '') + '</b></div>'; }).join('') + '</div>';
  }
  function esiColumns(slots) { // patients per day, ESI stacked (ESI 1 at the base, darkest)
    var days = {}, order = [];
    slots.forEach(function (s) { if (!s.esi) return; if (!days[s.date]) { days[s.date] = [0, 0, 0, 0, 0]; order.push(s.date); } s.esi.forEach(function (v, i) { days[s.date][i] += +v || 0; }); });
    if (!order.length) return '<p class="tag">ยังไม่มีข้อมูล ESI ในช่วงนี้</p>';
    var max = Math.max.apply(null, order.map(function (d) { return sum(days[d]); })), top = Math.ceil(max / 20) * 20 || 20;
    var grid = [1, 0.5].map(function (f) { return '<div class="gl" style="bottom:' + f * 100 + '%"><span>' + Math.round(top * f) + '</span></div>'; }).join('');
    return '<div class="cols-chart"><div class="plot">' + grid + order.map(function (d) {
      var v = days[d], tot = sum(v), tip = thDate(d) + ' · รวม ' + tot + ' ราย | ' + v.map(function (x, i) { return 'ESI' + (i + 1) + ' ' + x; }).join(' · ');
      return '<div class="col" data-tip="' + esc(tip) + '" tabindex="0"><div class="stk" style="height:' + (tot / top * 100) + '%">' + v.map(function (x, i) { return x ? '<i class="e' + (i + 1) + '" style="flex:' + x + '"></i>' : ''; }).join('') + '</div></div>';
    }).join('') + '</div><div class="xl">' + order.map(function (d, i) { return '<span>' + (order.length <= 16 || i % Math.ceil(order.length / 12) === 0 ? thDate(d).split('/').slice(0, 2).join('/') : '') + '</span>'; }).join('') + '</div>' +
      '<div class="lg">' + [1, 2, 3, 4, 5].map(function (i) { return '<span><i class="e' + i + '"></i>ESI ' + i + '</span>'; }).join('') + '</div></div>';
  }
  function tempChart(T) {
    if (!T.length) return '<p class="tag">ยังไม่มีข้อมูลอุณหภูมิ</p>';
    var c = st.cfg.temp, lo = Math.min(c.min - 1, Math.min.apply(null, T.map(function (x) { return x.v; }))), hi = Math.max(c.max + 1, Math.max.apply(null, T.map(function (x) { return x.v; })));
    var W = 360, H = 150, L = 28, B = 18, y = function (v) { return 6 + (hi - v) / (hi - lo) * (H - B - 6); }, x = function (i) { return L + (T.length < 2 ? (W - L) / 2 : i * (W - L - 8) / (T.length - 1)); };
    var pts = T.map(function (t, i) { return x(i).toFixed(1) + ',' + y(t.v).toFixed(1); }).join(' ');
    return '<svg class="tc" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="อุณหภูมิตู้เย็นรายเวร">' +
      '<rect class="band" x="' + L + '" y="' + y(c.max) + '" width="' + (W - L) + '" height="' + (y(c.min) - y(c.max)) + '"/>' +
      [c.min, c.max].map(function (v) { return '<text x="' + (L - 4) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + v + '°</text>'; }).join('') +
      '<line class="base" x1="' + L + '" x2="' + W + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>' +
      '<polyline class="ln" points="' + pts + '"/>' +
      T.map(function (t, i) { return '<circle class="' + (t.bad ? 'bad' : 'pt') + '" cx="' + x(i).toFixed(1) + '" cy="' + y(t.v).toFixed(1) + '" r="' + (t.bad ? 4.5 : 3) + '" data-tip="' + esc(slotLabel(t.s) + ' · ' + t.v.toFixed(1) + ' °C' + (t.bad ? ' นอกช่วง' + (t.fix ? ' · ' + t.fix : '') : '')) + '"/>'; }).join('') +
      '<text x="' + L + '" y="' + (H - 4) + '">' + esc(slotLabel(T[0].s)) + '</text><text x="' + W + '" y="' + (H - 4) + '" text-anchor="end">' + esc(slotLabel(T[T.length - 1].s)) + '</text></svg>' +
      '<div class="lg"><span><i class="bandk"></i>ช่วงที่ยอมรับ ' + c.min + '–' + c.max + ' °C</span><span><i class="badk"></i>นอกช่วง</span></div>';
  }
  function prodBars(slots) {
    var rows = slots.filter(function (s) { return s.prod; }).slice().reverse();
    if (!rows.length) return '<p class="tag">ยังไม่มีข้อมูล</p>';
    return '<p class="tag">เส้นตั้ง = 110% · เขียว 90–110% · ส้ม ต่ำกว่า 90% · แดง เกิน 110%</p><div class="bars">' + rows.map(function (s) { var p = s.prod.pct;
      return '<div class="bar" data-tip="' + esc(slotLabel(s) + ' · ผู้ป่วย ' + s.pts + ' · พยาบาล ' + s.prod.nurses + ' · ควรมี ' + s.prod.need) + '"><span>' + slotLabel(s) + '</span><div class="t"><i style="width:' + Math.min(p / 160 * 100, 100) + '%;background:' + col(p) + '"></i><s style="left:' + (110 / 160 * 100) + '%"></s></div><b>' + Math.round(p) + '%</b></div>'; }).join('') + '</div>';
  }
  // ----- tabs -----
  function repOverview(A) {
    var n = A.slots.length, rq = ['L', 'M1', 'M2', 'MD', 'N', 'S'], full = A.slots.filter(function (s) { return rq.every(function (k) { return s[k]; }); }).length;
    var pr = A.withE.filter(function (s) { return s.prod; }), avg = pr.length ? Math.round(sum(pr.map(function (s) { return s.prod.pct; })) / pr.length) : 0, over = pr.filter(function (s) { return s.prod.pct > 110; }).length;
    var soon = Object.keys(A.exp).filter(function (k) { var n = expDays(A.exp[k].date); return n != null && n <= 30; }).length;
    return '<div class="card full"><div class="tiles">' +
      tile(n, 'เวรในช่วงนี้', esc(repLabel())) + tile(pct(full, n) + '%', 'เวรที่ส่งเช็คครบ', full + '/' + n + ' เวร', full === n ? 'ok' : 'w') +
      tile(sum(A.withE.map(function (s) { return s.pts; })), 'ผู้ป่วยรวม', A.withE.length ? 'เฉลี่ย ' + Math.round(sum(A.withE.map(function (s) { return s.pts; })) / A.withE.length) + ' ราย/เวร' : '') +
      tile(avg + '%', 'Productivity เฉลี่ย', 'เกิน 110%: ' + over + ' เวร', avg > 110 ? 'bad' : avg < 90 ? 'w' : 'ok') +
      tile(A.notReady.length, 'ครั้งที่อุปกรณ์/ยาไม่พร้อม', Object.keys(A.freq).length + ' รายการ', A.notReady.length ? 'bad' : 'ok') +
      tile(A.narcBad.length, 'ยาเสพติดไม่ตรง', 'ครั้ง', A.narcBad.length ? 'bad' : 'ok') +
      tile(A.temps.filter(function (t) { return t.bad; }).length, 'อุณหภูมินอกช่วง', 'จาก ' + A.temps.length + ' ครั้ง', A.temps.some(function (t) { return t.bad; }) ? 'bad' : 'ok') +
      tile(soon, 'ยาใกล้หมดอายุ', 'ภายใน 30 วัน', soon ? 'w' : 'ok') + '</div></div>' +
      '<div class="card full"><h3>ผู้ป่วยต่อวัน แยกตาม ESI</h3>' + esiColumns(A.slots) + '</div>' +
      '<div class="card"><h3>อัตราการส่งข้อมูล</h3><p class="tag">จาก ' + n + ' เวร</p>' + hbars(['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].map(function (k) { return [TYPE_N[k], pct(A.rate[k], n), TYPE_N[k] + ': ส่ง ' + A.rate[k] + '/' + n + ' เวร']; }), '%', 100) + '</div>' +
      '<div class="card"><h3>อุปกรณ์/ยาที่ไม่พร้อมบ่อย</h3>' + (Object.keys(A.freq).length ? hbars(topFreq(A, 6), ' ครั้ง') : '<p class="tag">ไม่มี</p>') + '</div>';
  }
  function topFreq(A, n) { return Object.keys(A.freq).sort(function (a, b) { return A.freq[b] - A.freq[a]; }).slice(0, n).map(function (k) { return [k, A.freq[k]]; }); }
  function repHistory(A) {
    var R = st.rep, f = R.filt, rows = A.hist.filter(function (h) { return !f || h.k === f; }), shown = rows.slice(0, 300);
    return '<div class="card full"><div class="chips">' + [['', 'ทั้งหมด']].concat(Object.keys(TYPE_N).map(function (k) { return [k, TYPE_N[k]]; })).map(function (c) { return '<button class="chip ' + (f === c[0] ? 'on' : '') + '" data-hf="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="card full"><div class="sec"><h3 style="margin:0">ประวัติการตรวจเช็ค <span class="tag">' + rows.length + ' รายการ</span></h3></div><div class="tw"><table class="ht"><thead><tr><th>เวร</th><th>รายการ</th><th>ผู้ตรวจ</th><th>ผล</th></tr></thead><tbody>' +
      shown.map(function (h, i) { var r = histResult(h), id = h.s.date + h.s.shift + h.k, op = R.open === id;
        return '<tr class="hr" data-ho="' + id + '" tabindex="0"><td style="white-space:nowrap">' + slotLabel(h.s) + '</td><td>' + TYPE_N[h.k] + '</td><td>' + esc(h.r.name || '') + '</td><td><span class="pill ' + r[0] + '">' + esc(r[1]) + '</span> <span class="tag">' + (op ? '▴' : '▾') + '</span></td></tr>' +
          (op ? '<tr><td colspan="4" class="hd">' + histDetail(h) + '<div class="tag">บันทึก ' + esc(new Date(h.r.ts).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })) + '</div></td></tr>' : ''); }).join('') +
      '</tbody></table></div>' + (rows.length > shown.length ? '<p class="tag">แสดง 300 รายการล่าสุด ดาวน์โหลด CSV เพื่อดูทั้งหมด</p>' : '') + (rows.length ? '' : '<p class="tag">ไม่มีข้อมูลในช่วงนี้</p>') + '</div>';
  }
  function repItems(A) {
    var ex = Object.keys(A.exp).map(function (k) { return A.exp[k]; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(0, 25);
    return '<div class="card"><h3>ไม่พร้อมใช้บ่อยที่สุด</h3>' + (Object.keys(A.freq).length ? hbars(topFreq(A, 10), ' ครั้ง') : '<p class="tag">ไม่มี</p>') + '</div>' +
      '<div class="card"><h3>อุณหภูมิตู้เย็นรายเวร</h3>' + tempChart(A.temps) + '</div>' +
      '<div class="card"><h3>วันหมดอายุที่ใกล้ที่สุด</h3>' + (ex.length ? '<div class="tw"><table><thead><tr><th>รายการ</th><th>หมวด</th><th>Exp</th><th></th></tr></thead><tbody>' + ex.map(function (e) { return '<tr><td>' + esc(e.item) + '</td><td>' + TYPE_N[e.type] + '</td><td>' + thDate(e.date) + '</td><td>' + expTag(e.date) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="tag">ยังไม่มีการบันทึกวันหมดอายุ</p>') + '</div>' +
      '<div class="card"><h3>ยาเสพติด/HAD ไม่ตรง (' + A.narcBad.length + ')</h3>' + (A.narcBad.length ? A.narcBad.slice().reverse().slice(0, 30).map(function (b) { return '<div class="row"><div class="nm fm">' + esc(b.drug) + '<br><span class="q">' + esc(b.msg) + ' · ' + esc(b.name || '') + '</span></div><span class="tag">' + thDate(b.date) + ' ' + SH_S[b.shift] + '</span></div>'; }).join('') : '<p class="tag">ตรงทุกครั้ง</p>') + '</div>' +
      '<div class="card full"><h3>รายการไม่พร้อมล่าสุด (' + A.notReady.length + ')</h3>' + (A.notReady.length ? '<div class="tw"><table><thead><tr><th>วันที่</th><th>รายการ</th><th>หมายเหตุ</th><th>ผู้ตรวจ</th></tr></thead><tbody>' + A.notReady.slice().reverse().slice(0, 50).map(function (x) { return '<tr><td>' + thDate(x.date) + ' ' + SH_S[x.shift] + '</td><td>' + esc(x.item) + '</td><td>' + esc(x.note) + '</td><td>' + esc(x.name || '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="tag">ไม่มี</p>') + '</div>';
  }
  function repPatients(A) {
    var es = [0, 0, 0, 0, 0]; A.withE.forEach(function (s) { s.esi.forEach(function (v, i) { es[i] += +v || 0; }); });
    var tot = sum(es), bySh = ['D', 'E', 'N'].map(function (sh) { var L = A.withE.filter(function (s) { return s.shift === sh; }); return [SH[sh].name, L.length ? Math.round(sum(L.map(function (s) { return s.pts; })) / L.length) : 0]; });
    var need = ['D', 'E', 'N'].map(function (sh) { var L = A.withE.filter(function (s) { return s.shift === sh && s.prod; }); return [SH[sh].name, L.length ? Math.ceil(sum(L.map(function (s) { return s.prod.need; })) / L.length) : 0]; });
    var sections = st.cfg.form.filter(function (sec) { return !sec.items.some(function (x) { return x.use; }); }).map(function (sec) {
      var rows = sec.items.filter(function (x) { return x.k === 'c' && A.form[x.n]; }).map(function (x) { return [x.n, A.form[x.n]]; });
      return rows.length ? '<div class="card"><h3>' + esc(sec.t) + '</h3>' + hbars(rows, '') + '</div>' : '';
    }).join('');
    var kp = st.cfg.kpi.filter(function (k) { return A.kpi[k[0]] && A.kpi[k[0]].n; });
    return '<div class="card"><h3>สัดส่วน ESI</h3><p class="tag">ผู้ป่วยรวม ' + tot + ' ราย</p><div class="hb">' + es.map(function (v, i) { return '<div class="hbr" data-tip="ESI ' + (i + 1) + ': ' + v + ' ราย (' + pct(v, tot) + '%)" tabindex="0"><span class="hbl"><i class="sw e' + (i + 1) + '"></i>' + ESI_N[i] + '</span><span class="hbt"><i class="e' + (i + 1) + '" style="width:' + (tot ? v / Math.max.apply(null, es) * 100 : 0) + '%"></i></span><b>' + pct(v, tot) + '%</b></div>'; }).join('') + '</div></div>' +
      '<div class="card"><h3>ผู้ป่วยเฉลี่ยต่อเวร</h3>' + hbars(bySh, ' ราย') + '<h3 style="margin-top:14px">พยาบาลที่ควรมีเฉลี่ย (ตามเกณฑ์)</h3>' + hbars(need, ' คน') + '<p class="tag">ใช้ประกอบการขออัตรากำลัง</p></div>' +
      '<div class="card full"><h3>Productivity รายเวร</h3>' + prodBars(A.slots) + '</div>' + sections +
      '<div class="card full"><h3>ตัวชี้วัดคุณภาพ (รวมทั้งช่วง)</h3>' + (kp.length ? '<div class="tw"><table><thead><tr><th>ตัวชี้วัด</th><th>ผล</th><th>เวรที่กรอก</th></tr></thead><tbody>' + kp.map(function (k) { var o = A.kpi[k[0]]; return '<tr><td>' + esc(k[0]) + '</td><td><b>' + (k[1] === 'f' ? o.a + '/' + o.b + ' (' + pct(o.a, o.b) + '%)' : o.c + ' ครั้ง') + '</b></td><td>' + o.n + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="tag">ยังไม่มีการกรอกตัวชี้วัด</p>') + '</div>' +
      '<div class="card full"><h3>ความเสี่ยง / ปัญหาที่รายงาน (' + A.risks.length + ')</h3>' + (A.risks.length ? A.risks.slice().reverse().slice(0, 40).map(function (r) { return '<div class="row"><div class="nm fm">' + esc(r.text) + '<br><span class="q">' + esc(r.name || '') + '</span></div><span class="tag">' + thDate(r.date) + ' ' + SH_S[r.shift] + '</span></div>'; }).join('') : '<p class="tag">ไม่มี</p>') + '</div>' + weightsCard();
  }
  function repStaff(A) {
    var S = st.rep.data.staff, pos = {}, rt = {};
    S.forEach(function (u) { pos[u.pos || 'ไม่ระบุ'] = (pos[u.pos || 'ไม่ระบุ'] || 0) + 1; (u.rights || []).forEach(function (r) { rt[r] = (rt[r] || 0) + 1; }); });
    var avg = function (a) { return a.length ? (sum(a) / a.length).toFixed(1) : '–'; };
    var ppl = Object.keys(A.person).sort(function (a, b) { return A.person[b].total - A.person[a].total; });
    return '<div class="card"><h3>เจ้าหน้าที่ในระบบ (' + S.length + ' คน)</h3>' + hbars(Object.keys(pos).map(function (k) { return [k, pos[k]]; }), ' คน') +
      '<p class="tag" style="margin-top:8px">' + rightDefs().map(function (x) { return esc(x.n) + ' ' + (rt[x.id] || 0); }).join(' · ') + '</p></div>' +
      '<div class="card"><h3>อัตรากำลังเฉลี่ยต่อเวร</h3><p class="tag">จากสรุปเวรของ Inchart</p><div class="tw"><table><thead><tr><th>ตำแหน่ง</th><th>เช้า</th><th>บ่าย</th><th>ดึก</th></tr></thead><tbody>' +
      Object.keys(A.staff).map(function (k) { var b = A.staff[k]; return '<tr><td>' + esc(k) + '</td><td>' + avg(b.D) + '</td><td>' + avg(b.E) + '</td><td>' + avg(b.N) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="card full"><h3>จำนวนครั้งที่ส่งข้อมูล รายบุคคล</h3>' + (ppl.length ? '<div class="tw"><table><thead><tr><th>ชื่อ</th>' + ['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].map(function (k) { return '<th>' + TYPE_N[k] + '</th>'; }).join('') + '<th>รวม</th></tr></thead><tbody>' +
        ppl.map(function (n) { var p = A.person[n]; return '<tr><td>' + esc(n) + '</td>' + ['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].map(function (k) { return '<td>' + (p[k] || '') + '</td>'; }).join('') + '<td><b>' + p.total + '</b></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="tag">ยังไม่มีข้อมูล</p>') + '</div>';
  }
  function reportView() {
    var R = st.rep, A = R.agg;
    var m = R.mode || 'recent', S = repSel(), yNow = +C.currentShift(new Date()).date.slice(0, 4), years = [];
    for (var yy = yNow; yy >= Math.max(2025, yNow - 4); yy--) years.push(yy);
    var ysel = function () { return '<select class="i" data-rsel="y">' + years.map(function (v) { return '<option value="' + v + '" ' + (S.y === v ? 'selected' : '') + '>ปี ' + (v + 543) + '</option>'; }).join('') + '</select>'; };
    var pick = m === 'day' ? '<input class="i" type="date" data-rsel="day" value="' + esc(S.day) + '">'
      : m === 'month' ? '<select class="i" data-rsel="mo">' + MON_TH.map(function (n, i) { return '<option value="' + (i + 1) + '" ' + (S.mo === i + 1 ? 'selected' : '') + '>' + n + '</option>'; }).join('') + '</select>' + ysel()
      : m === 'quarter' ? '<select class="i" data-rsel="q">' + [1, 2, 3, 4].map(function (q) { return '<option value="' + q + '" ' + (S.q === q ? 'selected' : '') + '>ไตรมาส ' + q + ' (' + MON_S[(q - 1) * 3] + '–' + MON_S[(q - 1) * 3 + 2] + ')</option>'; }).join('') + '</select>' + ysel()
      : m === 'year' ? ysel()
      : m === 'custom' ? '<label>จาก <input class="i" type="date" id="rf" value="' + esc(R.cf || R.from || '') + '"></label><label>ถึง <input class="i" type="date" id="rt" value="' + esc(R.ct || R.to || '') + '"></label><button class="btn sm" data-act="rgo">แสดง</button>'
      : [7, 14, 30, 90].map(function (d) { return '<button class="chip ' + (R.days === d ? 'on' : '') + '" data-rd="' + d + '">' + d + ' วัน</button>'; }).join('');
    var ctl = '<div class="card full noprint rep-ctl"><div class="seg rmode">' + [['recent', 'ล่าสุด'], ['day', 'วัน'], ['month', 'เดือน'], ['quarter', 'ไตรมาส'], ['year', 'ปี'], ['custom', 'กำหนดเอง']].map(function (o) { return '<button class="' + (m === o[0] ? 'on' : '') + '" data-rmode="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      '<div class="rng">' + pick + '</div>' +
      '<div class="chips rsh">' + [['', 'ทุกเวร'], ['D', 'เวรเช้า'], ['E', 'เวรบ่าย'], ['N', 'เวรดึก']].map(function (o) { return '<button class="chip ' + ((R.sh || '') === o[0] ? 'on' : '') + '" data-rsh="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      '<div class="xp"><button class="btn sm" data-act="xlsx">ดาวน์โหลด Excel (.xlsx)</button><button class="btn sm ghost" data-act="print">พิมพ์ / PDF</button></div>' +
      '<details class="xpd" ' + (R.xpo ? 'open' : '') + '><summary>ไฟล์ CSV แยกรายการ</summary><div class="xp"><button class="btn sm ghost" data-xp="shift">สรุปรายเวร</button><button class="btn sm ghost" data-xp="hist">ประวัติการตรวจ</button><button class="btn sm ghost" data-xp="nr">รายการไม่พร้อม</button><button class="btn sm ghost" data-xp="staff">เจ้าหน้าที่</button></div></details></div>';
    var body = !A ? '<div class="card full"><span class="spin"></span> กำลังรวบรวมข้อมูล…</div>' : [repOverview, repKpiShift, repHistory, repItems, repPatients, repStaff][R.tab](A);
    return topbar('รายงานและสถิติ', esc(repLabel()) + (A && R.from !== R.to ? ' · ' + thDate(R.from) + ' – ' + thDate(R.to) : ''), (canCheck() ? '<button class="btn sm ghost tb" data-act="toassign">' + (st.me.user.home === 'report' ? 'เช็คของ' : '‹ กลับ') + '</button> ' : '') + (perm() >= 2 ? '<button class="btn sm ghost tb" data-act="toadmin">Admin</button> ' : '') + (st.me.user.home === 'report' || !canCheck() ? '<button class="btn sm ghost tb" data-act="logout">ออก</button>' : '')) + chrome() +
      '<div class="tabs noprint">' + REP_T.map(function (t, i) { return '<button class="' + (i === R.tab ? 'on' : '') + '" data-rtab="' + i + '">' + t + '</button>'; }).join('') + '</div>' +
      '<div class="body cols">' + ctl + '<h2 class="ponly">' + REP_T[R.tab] + ' · ' + esc(repLabel()) + (A ? ' (' + thDate(R.from) + ' – ' + thDate(R.to) + ')' : '') + '</h2>' + body + '</div>';
  }
  // ----- KPI & per-shift tables (shared by the screen and the Excel file) -----
  var RQ = ['L', 'M1', 'M2', 'MD', 'N', 'S']; // what a fully reported shift has
  function infoSec() { return st.cfg.form.filter(function (sec) { return sec.items.some(function (x) { return x.use; }); })[0] || { items: [] }; }
  function countItems() { var o = []; st.cfg.form.forEach(function (sec) { if (sec === infoSec()) return; sec.items.forEach(function (x) { if (x.k === 'c' || x.k === 's') o.push(x.n); }); }); return o; }
  function doctorsOf(f) { var n = null; infoSec().items.forEach(function (x) { if (/แพทย์/.test(x.n) && f[x.n] != null) n = (n || 0) + (+f[x.n] || 0); }); return n; }
  function shiftTable(A) {
    var items = countItems(), num = function (v) { return v == null || v === '' ? '' : +v; };
    var head = ['วันที่', 'เวร', 'ส่งข้อมูล', 'ผู้ป่วยรวม', 'ESI 1', 'ESI 2', 'ESI 3', 'ESI 4', 'ESI 5', 'แพทย์', 'พยาบาล', 'Productivity %', 'ควรมีพยาบาล', 'อุปกรณ์/ยาไม่พร้อม', 'อุณหภูมิตู้เย็น °C'].concat(items).concat(['ความเสี่ยง/ปัญหา']);
    var rows = A.slots.slice().sort(function (a, b) { return a.date !== b.date ? (a.date < b.date ? -1 : 1) : SH_ORD[a.shift] - SH_ORD[b.shift]; }).map(function (sl) {
      var f = sl.S ? sl.S.p.f || {} : {}, miss = RQ.filter(function (k) { return !sl[k]; }).length;
      return [thDate(sl.date), SH[sl.shift].name, miss ? 'ขาด ' + miss + '/' + RQ.length : 'ครบ', num(sl.pts)].concat(sl.esi ? sl.esi.map(num) : ['', '', '', '', ''])
        .concat([num(sl.S ? doctorsOf(f) : null), num(sl.nurses), sl.prod ? Math.round(sl.prod.pct) : '', sl.prod ? sl.prod.need : '', sl.nr, sl.T && sl.T.p.temp != null ? +sl.T.p.temp : ''])
        .concat(items.map(function (k) { return num(f[k]); })).concat([sl.S ? sl.S.p.risk || '' : '']);
    });
    return { head: head, rows: rows, nItems: items.length };
  }
  function kpiTable(A) { // [name, numerator, denominator, %, target, result]
    return st.cfg.kpi.map(function (k) {
      var o = A.kpi[k[0]] || { a: 0, b: 0, c: 0, n: 0 }, t = k[2], has = t != null && t !== '';
      if (k[1] === 'f') { var pc = o.b ? Math.round(o.a * 1000 / o.b) / 10 : null;
        return [k[0], o.a, o.b, pc == null ? '' : pc, has ? '≥ ' + t + '%' : '', pc == null || !has ? '' : pc >= t ? 'ผ่าน' : 'ไม่ผ่าน', o.n]; }
      return [k[0], o.c, '', '', has ? '≤ ' + t + ' ครั้ง' : '', !o.n || !has ? '' : o.c <= t ? 'ผ่าน' : 'ไม่ผ่าน', o.n];
    });
  }
  function summaryRows(A) {
    var n = A.slots.length, full = A.slots.filter(function (sl) { return RQ.every(function (k) { return sl[k]; }); }).length, es = [0, 0, 0, 0, 0];
    A.withE.forEach(function (sl) { sl.esi.forEach(function (v, i) { es[i] += +v || 0; }); });
    var pts = sum(es), pr = A.withE.filter(function (sl) { return sl.prod; }), soon = Object.keys(A.exp).filter(function (k) { var d = expDays(A.exp[k].date); return d != null && d <= 30; }).length;
    var doc = [], nur = []; A.slots.forEach(function (sl) { if (!sl.S) return; var dc = doctorsOf(sl.S.p.f || {}); if (dc != null) doc.push(dc); if (sl.nurses != null) nur.push(sl.nurses); });
    var avg = function (a, d) { return a.length ? Math.round(sum(a) / a.length * (d || 1)) / (d || 1) : ''; };
    var rows = [['ช่วงเวลา', repLabel()], ['วันที่', thDate(A.since || st.rep.from) + ' – ' + thDate(st.rep.to) + (A.since ? ' (เริ่มนับจากวันแรกที่มีข้อมูล)' : '')], ['จำนวนเวร', n], ['เวรที่ส่งข้อมูลครบ', full], ['ร้อยละเวรที่ส่งครบ', n ? Math.round(full * 1000 / n) / 10 : ''],
      ['ผู้ป่วยรวม', pts], ['ผู้ป่วยเฉลี่ยต่อเวร', avg(A.withE.map(function (sl) { return sl.pts; }), 10)]]
      .concat(es.map(function (v, i) { return ['ESI ' + (i + 1), v]; }))
      .concat([['แพทย์เฉลี่ยต่อเวร', avg(doc, 10)], ['พยาบาลเฉลี่ยต่อเวร', avg(nur, 10)], ['Productivity เฉลี่ย (%)', pr.length ? Math.round(sum(pr.map(function (sl) { return sl.prod.pct; })) / pr.length) : ''],
        ['เวรที่ Productivity เกิน 110%', pr.filter(function (sl) { return sl.prod.pct > 110; }).length], ['ครั้งที่อุปกรณ์/ยาไม่พร้อม', A.notReady.length], ['ยาเสพติด/HAD ไม่ตรง (ครั้ง)', A.narcBad.length],
        ['อุณหภูมิตู้เย็นนอกช่วง (ครั้ง)', A.temps.filter(function (t) { return t.bad; }).length], ['ยาใกล้หมดอายุใน 30 วัน (รายการ)', soon], ['ความเสี่ยง/ปัญหาที่รายงาน', A.risks.length]]);
    countItems().forEach(function (k) { rows.push([k, A.form[k] || 0]); });
    return rows;
  }
  function repKpiShift(A) {
    var K = kpiTable(A), T = shiftTable(A), pill = function (r) { return r ? '<span class="pill ' + (r === 'ผ่าน' ? 'ok' : 'bad') + '">' + r + '</span>' : '<span class="tag">–</span>'; };
    var head = T.head.slice(0, -1), shown = T.rows.slice(-200);
    return '<div class="card full"><div class="sec"><h3 style="margin:0">ตัวชี้วัดคุณภาพ <span class="tag">' + esc(repLabel()) + '</span></h3></div><div class="tw"><table class="kt"><thead><tr><th>ตัวชี้วัด</th><th>ตัวตั้ง</th><th>ตัวหาร</th><th>ร้อยละ</th><th>เป้าหมาย</th><th>ผล</th></tr></thead><tbody>' +
      K.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + r[1] + '</td><td>' + (r[2] === '' ? '–' : r[2]) + '</td><td><b>' + (r[3] === '' ? '–' : r[3] + '%') + '</b></td><td>' + esc(r[4] || '–') + '</td><td>' + pill(r[5]) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="tag">ตัวตั้ง/ตัวหาร รวมจากสรุปเวรทุกเวรในช่วงนี้ · ตัวชี้วัดแบบนับครั้งแสดงจำนวนในช่อง ตัวตั้ง · Admin ตั้งเป้าหมายได้ที่ แก้เช็คลิสต์ › ตัวชี้วัด</p></div>' +
      '<div class="card full"><div class="sec"><h3 style="margin:0">ข้อมูลรายเวร <span class="tag">' + T.rows.length + ' เวร</span></h3></div>' + (A.since ? '<p class="tag">เริ่มนับจาก ' + thDate(A.since) + ' วันแรกที่มีข้อมูลในช่วงนี้</p>' : '') + '<div class="tw"><table class="st"><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      shown.map(function (r) { return '<tr>' + r.slice(0, -1).map(function (v, i) { return '<td' + (i < 2 ? ' style="white-space:nowrap"' : '') + '>' + (i === 2 ? '<span class="pill ' + (v === 'ครบ' ? 'ok' : 'w') + '">' + v + '</span>' : esc(v === '' ? '–' : v)) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>' + (T.rows.length > shown.length ? '<p class="tag">แสดง 200 เวรล่าสุด ดาวน์โหลด Excel เพื่อดูทั้งหมด</p>' : '') + (T.rows.length ? '' : '<p class="tag">ไม่มีข้อมูลในช่วงนี้</p>') + '</div>';
  }
  function exportXlsx() {
    var R = st.rep, A = R.agg; if (!A) return toast('กำลังโหลดข้อมูล');
    if (!window.XLSX) return toast('โหลดตัวสร้าง Excel ไม่สำเร็จ ลองรีเฟรช');
    var T = shiftTable(A), nr = [['วันที่', 'เวร', 'หมวด', 'รายการ', 'หมายเหตุ', 'ผู้ตรวจ']];
    A.notReady.forEach(function (x) { nr.push([thDate(x.date), SH[x.shift].name, TYPE_N[x.type], x.item, x.note, x.name]); });
    A.narcBad.forEach(function (x) { nr.push([thDate(x.date), SH[x.shift].name, 'ยาเสพติด/HAD', x.drug, x.msg, x.name]); });
    var sheets = [{ name: 'Summary', rows: [['หัวข้อ', 'ค่า']].concat(summaryRows(A)) },
      { name: 'KPI', rows: [['ตัวชี้วัด', 'ตัวตั้ง', 'ตัวหาร', 'ร้อยละ', 'เป้าหมาย', 'ผล', 'จำนวนเวรที่กรอก']].concat(kpiTable(A)) },
      { name: 'Shift Details', rows: [T.head].concat(T.rows) }, { name: 'Not Ready', rows: nr }];
    var fn = 'ER-Samui-Report_' + (R.mode || 'recent') + (R.sh ? '-' + R.sh : '') + '_' + R.from + '_' + R.to + '.xlsx', blob = XLSX.blob(sheets), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = fn; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    toast('ดาวน์โหลด ' + fn + ' แล้ว');
  }
  // ----- export -----
  function csv(rows) { return '﻿' + rows.map(function (r) { return r.map(function (v) { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n'); }
  function download(fn, text) {
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = fn; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    toast('ดาวน์โหลด ' + fn + ' แล้ว');
  }
  function exportCsv(kind) {
    var R = st.rep, A = R.agg; if (!A) return;
    var fn = 'ER-Samui-' + ({ shift: 'shift-summary', hist: 'check-history', nr: 'not-ready', staff: 'staff' })[kind] + '_' + R.from + '_' + R.to + '.csv', rows;
    if (kind === 'shift') {
      var items = []; st.cfg.form.forEach(function (sec) { sec.items.forEach(function (x) { if (x.k === 'c') items.push(x.n); }); });
      rows = [['วันที่', 'เวร', 'ESI 1', 'ESI 2', 'ESI 3', 'ESI 4', 'ESI 5', 'ผู้ป่วยรวม (M3)', 'พยาบาล', 'ชม.การพยาบาล', 'Productivity %', 'ควรมีพยาบาล', 'อุปกรณ์/ยาไม่พร้อม', 'อุณหภูมิ °C'].concat(items).concat(['ความเสี่ยง'])];
      A.slots.forEach(function (s) { var f = s.S ? s.S.p.f || {} : {};
        rows.push([s.date, SH[s.shift].name].concat(s.esi || ['', '', '', '', '']).concat([s.pts, s.prod ? s.prod.nurses : '', s.prod ? s.prod.hours.toFixed(2) : '', s.prod ? Math.round(s.prod.pct) : '', s.prod ? s.prod.need : '', s.nr, s.T ? s.T.p.temp : '']).concat(items.map(function (k) { return f[k] != null ? f[k] : ''; })).concat([s.S ? s.S.p.risk || '' : ''])); });
    } else if (kind === 'hist') {
      rows = [['วันที่', 'เวร', 'รายการ', 'ผู้ตรวจ', 'ผล', 'รายละเอียด', 'เวลาบันทึก', 'แก้โดย Admin']];
      A.hist.forEach(function (h) { var d = document.createElement('div'); d.innerHTML = histDetail(h); rows.push([h.s.date, SH[h.s.shift].name, TYPE_N[h.k], h.r.name, histResult(h)[1], d.textContent, h.r.ts, h.r.byAdmin ? 'ใช่' : '']); });
    } else if (kind === 'nr') {
      rows = [['วันที่', 'เวร', 'หมวด', 'รายการ', 'หมายเหตุ', 'ผู้ตรวจ']];
      A.notReady.forEach(function (x) { rows.push([x.date, SH[x.shift].name, TYPE_N[x.type], x.item, x.note, x.name]); });
      A.narcBad.forEach(function (x) { rows.push([x.date, SH[x.shift].name, 'ยาเสพติด/HAD', x.drug, x.msg, x.name]); });
    } else {
      rows = [['ชื่อ'].concat(['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].map(function (k) { return TYPE_N[k]; })).concat(['รวม'])];
      Object.keys(A.person).forEach(function (n) { var p = A.person[n]; rows.push([n].concat(['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'].map(function (k) { return p[k] || 0; })).concat([p.total])); });
      rows.push([]); rows.push(['ตำแหน่ง', 'เฉลี่ยเวรเช้า', 'เฉลี่ยเวรบ่าย', 'เฉลี่ยเวรดึก']);
      Object.keys(A.staff).forEach(function (k) { var b = A.staff[k], av = function (a) { return a.length ? (sum(a) / a.length).toFixed(1) : ''; }; rows.push([k, av(b.D), av(b.E), av(b.N)]); });
    }
    download(fn, csv(rows));
  }
  // ----- hover / tap tooltip for chart marks -----
  (function () {
    var tip = document.createElement('div'); tip.className = 'ctip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
    var show = function (el, x, y) { tip.textContent = el.getAttribute('data-tip'); tip.style.display = 'block'; var w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, x - w / 2)) + 'px'; tip.style.top = Math.max(6, y - h - 12) + 'px'; };
    document.addEventListener('pointermove', function (e) { var el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else tip.style.display = 'none'; });
    document.addEventListener('pointerdown', function (e) { var el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else tip.style.display = 'none'; });
    document.addEventListener('focusin', function (e) { var el = e.target.closest && e.target.closest('[data-tip]'); if (el) { var r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.top); } else tip.style.display = 'none'; });
    document.addEventListener('scroll', function () { tip.style.display = 'none'; }, true);
  })();

  // ---------- main render ----------
  function render() {
    var A = $('#app'), y = (A.querySelector('.body') || {}).scrollTop || 0, keep = render.keep; render.keep = false;
    var h = '';
    if (st.scr === 'boot') h = '<div class="hero"><h2>ER Samui Daily Check</h2><p><span class="spin"></span></p></div>';
    else if (st.scr === 'login') {
      h = '<div class="hero"><svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="14" fill="#fff"/><path d="M26 14h12v12h12v12H38v12H26V38H14V26h12z" fill="#1565c0"/></svg><h2>ER Samui Daily Check</h2><p>เช็คความพร้อมใช้ และสรุปเวร<br>งานอุบัติเหตุและฉุกเฉิน โรงพยาบาลเกาะสมุย</p></div>' + chrome() + '<div class="body narrow"><div class="card">' +
        (st.busy ? '<p style="text-align:center"><span class="spin"></span> กำลังเข้าสู่ระบบ…</p>' : !API.DEMO && IN_APP ? inAppNotice() : API.DEMO ? '<h3>เลือกบัญชีทดลอง</h3>' + API.DEMO_ACCOUNTS.map(function (a) { return '<button class="acct" data-demo="' + esc(a.e) + '"><span class="av">' + esc(a.label[0]) + '</span><span><b>' + esc(a.label) + '</b><br><small>' + esc(a.e) + '</small></span><span></span></button>'; }).join('') : '<div id="gbtn"></div>') +
        (st.loginErr && !st.busy ? '<div class="lerr"><b>เข้าสู่ระบบไม่สำเร็จ</b><br>' + esc(st.loginErr) + '</div>' : '') + '<p class="tag" style="margin:10px 0 0">ใช้ Gmail ของตัวเองได้ ครั้งแรกต้องสมัครและรอหัวหน้างานอนุมัติ</p></div></div>';
    }
    else if (st.scr === 'reg') {
      var r = st.reg;
      h = topbar('สมัครใช้งานครั้งแรก', 'กรอกครั้งเดียว ใช้ได้ตลอด') + chrome() + '<div class="body narrow"><div class="card"><label class="f">บัญชี Google</label><div class="ro">' + esc(st.me.email) + '</div>' +
        '<label class="f" for="rn">ชื่อ-นามสกุล *</label><input class="i" id="rn" data-rg="name" value="' + esc(r.name) + '" autocomplete="name">' +
        '<label class="f" for="rk">ชื่อเล่น (แสดงในทีมเวร)</label><input class="i" id="rk" data-rg="nick" value="' + esc(r.nick) + '">' +
        '<p class="tag">ข้อมูลนี้ใช้ภายในงาน ER เท่านั้น Admin จะกำหนดตำแหน่งและสิทธิ์ให้ก่อนเริ่มใช้งาน</p></div><button class="btn ghost" data-act="logout">ใช้บัญชีอื่น</button></div><div class="foot"><button class="btn" data-act="register" ' + (st.busy ? 'disabled' : '') + '>ส่งคำขอใช้งาน</button></div>';
    }
    else if (st.scr === 'pending') h = topbar('รออนุมัติ', esc(st.me.email)) + chrome() + '<div class="body narrow"><div class="card" style="text-align:center;padding:28px 16px"><h2>ส่งคำขอแล้ว</h2><p>เมื่อหัวหน้างานหรือ Admin อนุมัติแล้ว กด "ตรวจสอบอีกครั้ง"</p><button class="btn" data-act="recheck">ตรวจสอบอีกครั้ง</button><button class="btn ghost" data-act="logout" style="margin-top:8px">ออกจากระบบ</button></div></div>';
    else if (st.scr === 'assign') h = assignView();
    else if (st.scr === 'pick') h = pickView();
    else if (st.scr === 'report') h = reportView();
    else if (st.scr === 'dash') h = topbar('แดชบอร์ดภาระงาน', 'หัวหน้างาน / Admin', '<button class="btn sm ghost tb" data-act="toassign">กลับ</button>') + chrome() + '<div class="body cols">' + historyCards() + weightsCard() + '</div>';
    else if (st.scr === 'admin') {
      var T = [['ผู้ใช้และสิทธิ์', admUsers], ['แก้เช็คลิสต์', admEdit], ['ทุก Role', admRoles], ['ประวัติ', admLog]], at = st.admin.tab;
      var pend = st.admin.users ? st.admin.users.filter(function (u) { return u.status === 'pending'; }).length : 0;
      h = topbar('Admin', esc(name(st.me.user)), '<button class="btn sm ghost tb" data-act="toassign">กลับ</button>') + chrome() + '<div class="tabs">' + T.map(function (x, i) { return '<button class="' + (i === at ? 'on' : '') + '" data-atab="' + i + '">' + x[0] + (i === 0 && pend ? ' <span class="cnt bad">' + pend + '</span>' : '') + '</button>'; }).join('') + '</div><div class="body cols">' + T[at][1]() + '</div>' +
        (at === 1 ? '<div class="foot"><button class="btn" data-act="savecfg" ' + (st.admin.dirty ? '' : 'disabled') + '>บันทึกและซิงค์ทุกเครื่อง</button></div>' : '');
    }
    else if (st.scr === 'work') h = workView();
    A.innerHTML = h;
    if (st.scr === 'login' && !API.DEMO && !st.busy) gsiButton();
    var b = A.querySelector('.body'); if (b && keep) b.scrollTop = y;
    syncHistory();
    tick();
  }
  function assignView() {
    var me = st.me, open = me.open, P = st.pick;
    if (!P || !open.some(function (o) { return o.date === P.date && o.shift === P.shift; })) P = st.pick = { date: me.current.date, shift: me.current.shift, role: '' };
    var team = st.team || {}, night = P.shift === 'N';
    if (!canCheck()) return topbar('สวัสดี ' + esc(me.user.nick || me.user.name), '', '<div style="text-align:right">' + (perm() >= 1 ? '<button class="btn sm ghost tb" data-act="toreport">รายงาน</button> ' : '') + (perm() >= 2 ? '<button class="btn sm ghost tb" data-act="toadmin">Admin</button>' : '') + '</div>') + chrome() +
      '<div class="body narrow"><div class="card"><h3>ยังไม่มีสิทธิ์เช็คของ</h3><p>บัญชีนี้ยังไม่ได้รับสิทธิ์เจ้าหน้าที่ จึงรับหน้าที่ในเวรไม่ได้ ถ้าต้องการ ให้ Admin มอบสิทธิ์ให้</p></div><button class="btn ghost" data-act="logout">ออกจากระบบ</button></div>';
    var right = (me.via ? '<button class="btn sm ghost tb" data-act="switchuser">เปลี่ยนคน</button> ' : '') + (perm() >= 1 ? '<button class="btn sm ghost tb" data-act="toreport">รายงาน</button> ' : '') + (perm() >= 2 ? '<button class="btn sm ghost tb" data-act="toadmin">Admin</button>' : '');
    return topbar('สวัสดี ' + esc(me.user.nick || me.user.name), me.via ? 'ใช้งานผ่านคอมพิวเตอร์กลาง ER' : 'เลือกเวรและหน้าที่ของคุณ', '<div style="text-align:right">' + right + '</div>') + chrome() + '<div class="body narrow"><h3>เวร</h3><div class="grid3">' +
      open.map(function (o) { return '<button class="opt ' + (o.date === P.date && o.shift === P.shift ? 'on' : '') + '" data-pick="' + o.date + '|' + o.shift + '"><b>' + SH[o.shift].name.replace('เวร', '') + '</b><span>' + SHIFT_T[o.shift] + '<br>' + thDate(o.date) + '</span></button>'; }).join('') +
      '</div><p class="tag">ระบบเลือกเวรตามเวลาปัจจุบันให้แล้ว เปลี่ยนได้ถ้ามาก่อนเวลา</p><h3>หน้าที่ (Assign)</h3><div style="display:grid;gap:8px">' +
      C.ROLES.map(function (k) {
        var who = team[k] && team[k].email !== me.email ? team[k].name : '';
        var desc = night && k === 'M1' ? 'เวรดึก Leader ตรวจห้อง Negative แทน' : night && k === 'Leader' ? ROLE_DESC[k] + ' + ห้อง Negative (งาน M1)' : ROLE_DESC[k];
        return '<button class="opt ' + (P.role === k ? 'on' : '') + '" data-role="' + k + '" ' + (who ? 'disabled' : '') + '><b>' + k + (who ? ' <span class="pill w">' + esc(who) + ' รับแล้ว</span>' : '') + '</b><span>' + desc + '</span></button>';
      }).join('') + '</div><button class="btn ghost" data-act="logout" style="margin-top:14px">ออกจากระบบ</button></div><div class="foot"><button class="btn" data-act="start" ' + (P.role && !st.busy ? '' : 'disabled') + '>เริ่มเวร</button></div>';
  }
  function workView() {
    var w = st.work;
    if (st.busy && !st.sh) return topbar(esc(w.role) + ' · ' + SH[w.shift].name, '', w.adm ? '' : '<button class="btn sm ghost tb" data-act="backassign">‹ กลับ</button>') + '<div class="body"><div class="card"><span class="spin"></span> กำลังโหลดข้อมูลเวร…</div></div>';
    var L = tabsFor(w); if (st.tab >= L.length) st.tab = 0; var T = L[st.tab], body = '';
    if (T.g) body = checklist(T.g); else if (T.k === 'T') body = tempView(); else if (T.k === 'E') body = esiView(); else if (T.k === 'N') body = narcView(); else if (T.k === 'O') body = overView(); else if (T.k === 'S') body = sumView();
    else if (T.k === 'D') body = liveCard() + (perm() >= 1 ? historyCards() : '<p class="tag">ดูย้อนหลังได้เมื่อมีสิทธิ์หัวหน้างานขึ้นไป</p>');
    else if (T.k === 'X') body = '<div class="card"><h3>เวรดึก: Leader ตรวจอุปกรณ์ห้อง Negative แทน</h3><p>M1 ไม่ต้องเช็คในเวรนี้</p></div>';
    var types = typesOfTab(T), last = st.tab === L.length - 1;
    var head = topbar(esc(w.role) + ' · ' + SH[w.shift].name, esc(name(st.me.user)) + ' · ' + thDate(w.date) + ' ' + SHIFT_T[w.shift],
      w.adm ? '<button class="btn sm ghost tb" data-act="toadmin">‹ กลับ Admin</button>' : '<div style="text-align:right"><span class="timer" id="tm">--:--:--</span><div class="tbs"><button class="btn sm ghost tb" data-act="backassign">‹ กลับ</button><button class="btn sm ghost tb" data-act="logout">ออก</button></div></div>');
    var isDr = types.some(function (t) { return draft(t).dr; }), saveL = (T.k === 'S' ? 'ส่งสรุปเวร' : last ? 'บันทึกและส่ง' : 'บันทึก แล้วไปต่อ');
    var foot = types.length ? (w.adm ? '' : '<button class="btn ghost dr" data-act="savedraft">บันทึกร่าง</button>') + '<button class="btn" data-act="save">' + saveL + '</button>' : (last ? '' : '<button class="btn ghost" data-act="next">ถัดไป</button>');
    return head + (w.adm ? '<div class="admbar">โหมด Admin: แก้ไขแทน ' + esc(w.role) + ' · บันทึกในประวัติ <button class="btn sm ghost" data-act="toadmin">กลับ Admin</button></div>' : '') + chrome() +
      (L.length > 1 ? '<div class="tabs">' + L.map(function (x, i) { return '<button class="' + (i === st.tab ? 'on' : '') + '" data-tab="' + i + '">' + esc(x.l) + tabBadge(x) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="body cols">' + (isDr ? '<div class="card drnote">📝 หน้านี้ยังเป็น<b>ร่าง</b> ทำต่อได้เลย เสร็จแล้วกด "' + saveL + '"</div>' : '') + body + '</div>' + (foot ? '<div class="foot">' + foot + '</div>' : '');
  }
  function tick() {
    var e = $('#tm'), w = st.work; if (!w || w.adm) return;
    var s = Math.max(0, Math.round((w.end - Date.now()) / 1000));
    if (e) e.textContent = 'เหลือ ' + [s / 3600 | 0, (s % 3600) / 60 | 0, s % 60].map(function (x) { return (x < 10 ? '0' : '') + x; }).join(':');
    if (s <= 0 && st.scr === 'work') endSession('หมดเวรแล้ว');
  }
  setInterval(tick, 1000);

  // ---------- Google sign-in ----------
  function gsiButton() {
    var host = $('#gbtn'); if (!host) return;
    if (!API.CLIENT_ID) { host.innerHTML = '<p class="err">ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_ID ใน config.js</p>'; return; }
    var go = function () {
      google.accounts.id.initialize({ client_id: API.CLIENT_ID, callback: onGoogle, auto_select: false, ux_mode: 'popup' });
      google.accounts.id.renderButton(host, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: Math.min(320, host.clientWidth || 320), locale: 'th' });
    };
    if (window.google && google.accounts) return go();
    if (!gsiButton.loading) { gsiButton.loading = 1; var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = function () { render(); }; document.head.appendChild(s); }
    host.innerHTML = '<span class="spin"></span>';
  }

  // ---------- events ----------
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b || b.disabled) return;
    var d = b.dataset, act = d.act, w = st.work;
    if (b.id === 'ovok') { $('#ov').classList.remove('on'); return; }
    if (d.demo) { st.busy = true; render(); return API.login(d.demo).then(function (me) { afterMe(me); }, fail); }
    if (act === 'resetdemo') { API.resetDemo(); st = Object.assign(st, { scr: 'login', me: null, work: null }); return render(); }
    if (act === 'copylink') return copyLink();
    if (act === 'backassign') return backToAssign();
    if (act === 'logout') { sendDirty(); API.logout(); LS.del('me'); st.work = null; LS.del('work'); st.me = null; st.scr = 'login'; return render(); }
    if (act === 'register') { if (!st.reg.name.trim()) return toast('กรุณากรอกชื่อ-นามสกุล'); st.busy = true; render(); return API.call('register', { name: st.reg.name, nick: st.reg.nick }).then(function () { return API.call('me'); }).then(function (me) { afterMe(me); }, fail); }
    if (d.as) { st.busy = true; return API.call('actAs', { email: d.as }).then(function (me) { st.busy = false; LS.del('work'); st.work = null; afterMe(me); }, fail); }
    if (d.rtab) { st.rep.tab = +d.rtab; st.rep.open = null; return render(); }
    if (d.rd) { st.rep.days = +d.rd; loadReport(); return render(); }
    if (d.rmode) { st.rep.mode = d.rmode; if (d.rmode !== 'custom') loadReport(); return render(); }
    if (d.rsh != null) { st.rep.sh = d.rsh; if (st.rep.data) st.rep.agg = aggregate(st.rep.data); return render(); }
    if (act === 'xlsx') return exportXlsx();
    if (act === 'rgo') { st.rep.cf = $('#rf').value; st.rep.ct = $('#rt').value; if (!st.rep.cf || !st.rep.ct) return toast('กรุณาเลือกวันที่'); if ((Date.parse(st.rep.ct) - Date.parse(st.rep.cf)) / 864e5 > 366) return toast('เลือกได้ไม่เกิน 1 ปี'); loadReport(); return render(); }
    if (d.xp) return exportCsv(d.xp);
    if (act === 'print') return window.print();
    if (d.hf != null && st.scr === 'report') { st.rep.filt = d.hf; st.rep.open = null; return render(); }
    if (act === 'switchuser') { sendDirty(); return openPick(); }
    if (act === 'recheck') { return API.call('me').then(function (me) { afterMe(me); }, fail); }
    if (d.pick) { var p = d.pick.split('|'); st.pick = { date: p[0], shift: p[1], role: '' }; loadTeam(); return render(); }
    if (d.role) { st.pick.role = d.role; return render(); }
    if (act === 'start') {
      var P = st.pick; st.busy = true; render();
      return API.call('claim', P).then(function (r) { st.busy = false; return enterWork({ date: P.date, shift: P.shift, role: P.role, end: r.end }); }, function (e) { loadTeam(); fail(e); });
    }
    if (act === 'toassign') { st.scr = 'assign'; st.work = null; loadTeam(); return render(); }
    if (act === 'todash' || act === 'toreport') { st.scr = 'report'; st.rep.tab = st.rep.tab || 0; loadReport(); return render(); }
    if (act === 'toadmin') { st.scr = 'admin'; st.work = null; st.sh = null; loadAdminTab(); return render(); }
    // --- work ---
    if (d.tab) { st.tab = +d.tab; if (tabsFor(w)[st.tab].k === 'D' && perm() >= 1 && !st.dash) loadDash(7); return render(); }
    if (d.k) { var kk = d.k.split('|'), dd = draft(kk[0]); dd.chk[kk[1]] = dd.chk[kk[1]] === d.v ? undefined : d.v; if (!dd.chk[kk[1]]) delete dd.chk[kk[1]]; touch(kk[0]); render.keep = true; return render(); }
    if (d.useprev) { var up = d.useprev.split('|'), du = draft(up[0]); du.exp[up[1]] = du.expPrev[up[1]]; touch(up[0]); render.keep = true; return render(); }
    if (d.all) { var l = st.cfg.lists[d.all], da = draft(d.all); itemKeys(l).forEach(function (k) { if (!da.chk[k]) da.chk[k] = 'y'; }); touch(d.all); toast('ทำเครื่องหมาย "' + lab(d.all, 'yes') + '" ทั้งหมดแล้ว แก้รายการที่ไม่' + lab(d.all, 'yes') + 'ได้'); render.keep = true; return render(); }
    if (d.temp) { var dt = draft('T'); dt.temp = dt.temp == null ? 4 : Math.round((dt.temp + +d.temp) * 10) / 10; touch('T'); return render(); }
    if (d.esi) { var de = draft('E'); de.esi[+d.esi] = Math.max(0, de.esi[+d.esi] + +d.d); touch('E'); st.esiTaps = (st.esiTaps || 0) + 1; if (st.esiTaps % 10 === 0) sendType('E', true); render.keep = true; return render(); }
    if (d.nk) { var dn = draft('N'), x = st.cfg.narc.filter(function (n) { return n.n === d.nk; })[0], o = dn.nc[d.nk] || (dn.nc[d.nk] = { l: x.t, u: 0, y: 0 }); o[d.nf] = Math.max(0, o[d.nf] + +d.d); touch('N'); render.keep = true; return render(); }
    if (d.f) { var ds = draft('S'); ds.f[d.f] = Math.max(0, (ds.f[d.f] || 0) + +d.d); touch('S'); render.keep = true; return render(); }
    if (d.opt) { var dx = draft('S'); dx.opt[d.opt] = dx.opt[d.opt] === d.v ? '' : d.v; touch('S'); render.keep = true; return render(); }
    if (act === 'pullm3') { var dm = draft('S'), ti = formItem('total'); if (!ti) return; dm.f[ti.n] = st.sh.latest.E.payload.esi.reduce(function (a, b) { return a + b; }, 0); touch('S'); render.keep = true; return render(); }
    if (act === 'refresh') { return API.call('shift', { date: w.date, shift: w.shift }).then(function (sh) { st.sh = sh; toast('อัปเดตแล้ว'); render(); }, fail); }
    if (act === 'next') { st.tab++; return render(); }
    if (act === 'savedraft') {
      typesOfTab(tabsFor(w)[st.tab]).forEach(function (t) { var dd = draft(t); dd.dr = 1; dd._t = Date.now(); LS.set(dkey(t), dd); sendType(t, true); });
      toast(API.pending() ? 'บันทึกร่างแล้ว กำลังส่งขึ้นระบบ กลับมาทำต่อได้' : 'บันทึกร่างแล้ว กลับมาทำต่อได้จากทุกเครื่อง');
      render.keep = true; return render();
    }
    if (act === 'save') {
      var T = tabsFor(w)[st.tab], types = typesOfTab(T);
      if (T.k === 'T') { var tt = draft('T'); if (tt.temp == null) return toast('กรุณาบันทึกอุณหภูมิ'); if ((tt.temp < st.cfg.temp.min || tt.temp > st.cfg.temp.max) && !String(tt.fix || '').trim()) return toast('อุณหภูมินอกช่วง กรุณาใส่การแก้ไข'); }
      var miss = types.reduce(function (a, t) { return a + expMissing(t); }, 0);
      if (miss) { render.keep = true; render(); return toast('วันนี้ต้องลงวัน Exp ใหม่ทุกช่อง ยังเหลือ ' + miss + ' ช่อง'); }
      types.forEach(function (t) { var dt = draft(t); delete dt.dr; dt._t = Date.now(); LS.set(dkey(t), dt); if (dt.reExp) { dt.exp._d = w.date; dt.reExp = false; delete dt.expPrev; } else if (dt.exp && dt.exp._d == null && hasExp(t) && isExpDay(w.date) && !w.adm) dt.exp._d = w.date; sendType(t, true); });
      if (st.tab < tabsFor(w).length - 1) st.tab++;
      toast(API.pending() ? 'บันทึกแล้ว กำลังส่งขึ้นระบบ' : 'บันทึกแล้ว');
      return render();
    }
    // --- dashboard weights ---
    if (d.w) { st.wedit.weights[+d.w] = Math.max(0, Math.round((st.wedit.weights[+d.w] + +d.d) * 100) / 100); render.keep = true; return render(); }
    if (d.hr) { st.wedit.hrs = Math.max(1, st.wedit.hrs + +d.hr); render.keep = true; return render(); }
    if (act === 'saveweights') { var cw = clone(st.cfg); cw.weights = st.wedit.weights; cw.hrs = st.wedit.hrs; return API.call('saveConfig', { config: cw, note: 'ปรับเกณฑ์ภาระงาน' }).then(function (r) { st.cfg = r.config; st.version = r.version; st.wedit = null; if (st.rep.data) st.rep.agg = aggregate(st.rep.data); toast('บันทึกเกณฑ์แล้ว'); render(); }, fail); }
    // --- admin ---
    var A = st.admin, reloadUsers = function () { return API.call('users').then(function (r) { A.users = r.users; render(); }); };
    if (d.atab) { A.tab = +d.atab; loadAdminTab(); return render(); }
    if (d.ap) return API.call('setUser', { email: d.ap, status: 'active' }).then(reloadUsers, fail);
    if (d.right) { var ru = A.users.filter(function (x) { return x.email === d.right; })[0], rr = (ru.rights || []).slice(), ri = rr.indexOf(d.v);
      if (ri >= 0) rr.splice(ri, 1); else if (d.v === 'shared') rr = ['shared']; else { rr = rr.filter(function (x) { return x !== 'shared'; }); rr.push(d.v); }
      return API.call('setUser', { email: d.right, rights: rr }).then(reloadUsers, fail); }
    if (d.sus) { var u = A.users.filter(function (x) { return x.email === d.sus; })[0]; return API.call('setUser', { email: d.sus, status: u.status === 'active' ? 'suspended' : 'active' }).then(reloadUsers, fail); }
    if (d.askdel) { A.del = d.askdel; return render(); }
    if (act === 'delno') { A.del = null; return render(); }
    if (d.delok || d.del) { A.del = null; return API.call('deleteUser', { email: d.delok || d.del }).then(reloadUsers, fail); }
    if (act === 'adduser') { return API.call('addUser', { email: $('#nu-e').value, name: $('#nu-n').value }).then(function () { toast('เพิ่มแล้ว แจ้งให้เข้าระบบด้วยอีเมลนี้'); return reloadUsers(); }, fail); }
    if (d.edl) { A.edl = d.edl; A.fdel = 0; if ((d.edl === 'P' || d.edl === 'R') && !A.users) API.call('users').then(function (r) { A.users = r.users; render(); }, fail); return render(); }
    if (d.mv) { var ar = editArr(A.edl), i = +d.mv, j = i + +d.d, tmp = ar[i]; ar[i] = ar[j]; ar[j] = tmp; A.dirty = 1; render.keep = true; return render(); }
    if (d.rhome != null) { var rh = editArr('R')[+d.rhome]; rh.home = rh.home === 'report' ? '' : 'report'; A.dirty = 1; render.keep = true; return render(); }
    if (d.rcap != null) { var rdx = editArr('R')[+d.rcap], ci = rdx.can.indexOf(d.v); if (ci >= 0) rdx.can.splice(ci, 1); else rdx.can.push(d.v); A.dirty = 1; render.keep = true; return render(); }
    if (d.rm && A.edl === 'R' && editArr('R')[+d.rm].id === 'admin') return toast('สิทธิ์ Admin ลบไม่ได้ เปลี่ยนชื่อได้');
    if (d.rm) { editArr(A.edl).splice(+d.rm, 1); A.dirty = 1; render.keep = true; return render(); }
    if (d.q) { var aq = editArr(A.edl)[+d.q]; if ('t' in aq) aq.t = Math.max(0, aq.t + +d.d); else aq.q = Math.max(0, aq.q + +d.d); A.dirty = 1; render.keep = true; return render(); }
    if (d.ex) { var ae = editArr(A.edl)[+d.ex], cur = ae.e == null ? (A.edl === 'N' ? 1 : 0) : +ae.e; ae.e = Math.min(10, Math.max(0, cur + +d.d)); A.dirty = 1; render.keep = true; return render(); }
    if (d.fsec) { A.fsec = +d.fsec; A.fdel = 0; return render(); }
    if (act === 'fsadd') { var ids = A.edit.form.map(function (x) { return x.id; }), nid = 's' + Date.now().toString(36); A.edit.form.push({ id: nid, t: 'หัวข้อใหม่', items: [] }); A.fsec = A.edit.form.length - 1; A.dirty = 1; return render(); }
    if (d.fsmv) { var Fm = A.edit.form, fi = A.fsec, fj = fi + +d.fsmv, ft = Fm[fi]; Fm[fi] = Fm[fj]; Fm[fj] = ft; A.fsec = fj; A.dirty = 1; render.keep = true; return render(); }
    if (act === 'fsaskdel') { A.fdel = 1; return render(); }
    if (act === 'fsno') { A.fdel = 0; return render(); }
    if (act === 'fsdel') { var gone = A.edit.form.splice(A.fsec, 1)[0]; A.edit.form.forEach(function (s2) { s2.items.forEach(function (x) { if (x.k === 's' && x.of === gone.id) { x.k = 'c'; delete x.of; } }); }); A.fdel = 0; A.fsec = Math.max(0, A.fsec - 1); A.dirty = 1; return render(); }
    if (d.xc) { var cx = A.edit, dv = +d.d, r1 = function (v) { return Math.round(v * 10) / 10; };
      if (d.xc === 'tmin') cx.temp.min = r1(cx.temp.min + dv); if (d.xc === 'tmax') cx.temp.max = r1(cx.temp.max + dv);
      if (d.xc === 'nurses') cx.defaultNurses = Math.max(1, cx.defaultNurses + dv); if (d.xc === 'hrs') cx.hrs = Math.max(1, r1(cx.hrs + dv));
      A.dirty = 1; render.keep = true; return render(); }
    if (d.kt) { editArr(A.edl)[+d.kt][1] = d.v; A.dirty = 1; render.keep = true; return render(); }
    if (act === 'additem') { var ty = LISTS[A.edl][1]; var ea = editArr(A.edl), lastIt = ea[ea.length - 1]; ea.push(ty === 'rights' ? { id: 'r' + Date.now().toString(36), n: 'สิทธิ์ใหม่', can: [] } : ty === 'pos' ? { n: 'ตำแหน่งใหม่' } : ty === 'it' ? (function () { var o = { n: 'รายการใหม่', q: 1, sub: [], e: A.edl === 'L' || A.edl === 'MD' ? 1 : 0 }; if (lastIt && lastIt.g) o.g = lastIt.g; return o; })() : ty === 'narc' ? { n: 'ยาใหม่', t: 1, e: 1 } : ty === 'form' ? { n: uniqName('รายการใหม่'), k: 'c' } : ['ตัวชี้วัดใหม่', 'c']); A.dirty = 1; render(); var bd = $('#app .body'); bd.scrollTop = bd.scrollHeight; return; }
    if (act === 'discard') { A.edit = null; A.dirty = 0; A.fdel = 0; return render(); }
    if (act === 'savecfg') {
      var ren = {}; if (A.edit._pos) { var pn = A.edit._pos.map(function (x) { return String(x.n || '').trim(); }).filter(Boolean);
        if (!pn.length) return toast('ต้องมีอย่างน้อย 1 ตำแหน่ง'); if (pn.some(function (x, i) { return pn.indexOf(x) !== i; })) return toast('มีชื่อตำแหน่งซ้ำกัน');
        A.edit._pos.forEach(function (x) { var nn = String(x.n || '').trim(); if (x.o && nn && nn !== x.o) ren[x.o] = nn; }); A.edit.positions = pn; delete A.edit._pos; }
      return API.call('saveConfig', { config: A.edit, renamePos: ren, note: 'แก้ ' + LISTS[A.edl][0] }).then(function (r) { st.cfg = r.config; st.version = r.version; A.edit = null; A.dirty = 0; if (Object.keys(ren).length) reloadUsers(); var m = LS.get('me', null); if (m) { m.config = r.config; m.version = r.version; LS.set('me', m); } toast('บันทึกแล้ว v' + r.version); render(); }, fail); }
    if (d.ash) { A.shift = d.ash; return render(); }
    if (d.asrole) { A.date = $('#adate').value || A.date; return enterWork({ date: A.date, shift: A.shift, role: d.asrole, adm: 1 }); }
  });
  document.addEventListener('click', function (ev) { var tr = ev.target.closest && ev.target.closest('tr[data-ho]'); if (!tr) return; st.rep.open = st.rep.open === tr.dataset.ho ? null : tr.dataset.ho; render.keep = true; render(); });
  document.addEventListener('keydown', function (ev) { if (ev.key !== 'Enter') return; var tr = ev.target.closest && ev.target.closest('tr[data-ho]'); if (tr) tr.click(); });
  document.addEventListener('input', function (ev) {
    var t = ev.target, d = t.dataset;
    if (d.rg) st.reg[d.rg] = t.value;
    if (d.pq) { st.pickq = t.value; var pos = t.selectionStart; render(); var pi = $('#pq'); if (pi) { pi.focus(); try { pi.setSelectionRange(pos, pos); } catch (e) {} } }
    if (d.note) { var p = d.note.split('|'); draft(p[0]).note[p[1]] = t.value; touch(p[0]); }
    if (d.fix) { draft('T').fix = t.value; touch('T'); }
    if (d.risk) { draft('S').risk = t.value; touch('S'); }
    if (d.kpi) { var s = draft('S'), v = t.value.replace(/[^\d]/g, ''); if (d.pos != null) { var a = s.kpi[d.kpi] || ['', '']; a[+d.pos] = v; s.kpi[d.kpi] = a; } else s.kpi[d.kpi] = v; touch('S'); }
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target, d = t.dataset;
    if (d.rsel && t.value) { var Sx = repSel(); Sx[d.rsel] = d.rsel === 'day' ? t.value : +t.value; loadReport(); return render(); }
    if (d.upos) return API.call('setUser', { email: d.upos, pos: t.value }).then(function () { return API.call('users'); }).then(function (r) { st.admin.users = r.users; toast('เปลี่ยนตำแหน่งแล้ว'); render(); }, fail);
    if (d.exp) { var p = d.exp.split('|'); draft(p[0]).exp[p[1]] = t.value; touch(p[0]); render.keep = true; render(); }
    if (d.nexp) { draft('N').exp[d.nexp] = t.value; touch('N'); render.keep = true; render(); }
    if (st.scr === 'admin' && st.admin.edit) {
      var arr = editArr(st.admin.edl), ch = false;
      if (d.nm != null) { var x = arr[+d.nm]; if (Array.isArray(x)) x[0] = t.value; else x.n = t.value; ch = true; }
      if (d.ktg != null) { var kv = t.value.replace(/[^\d.]/g, ''); if (kv === '') arr[+d.ktg].length = 2; else arr[+d.ktg][2] = +kv; ch = true; }
      if (d.sub != null) { arr[+d.sub].sub = t.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); ch = true; }
      if (d.ys != null) { if (t.checked) arr[+d.ys].ys = 1; else delete arr[+d.ys].ys; ch = true; }
      if (d.grp != null) { if (t.value.trim()) arr[+d.grp].g = t.value.trim(); else delete arr[+d.grp].g; ch = true; }
      if (d.ltitle) { st.admin.edit.lists[st.admin.edl].title = t.value; ch = true; }
      if (d.llab) { st.admin.edit.lists[st.admin.edl][d.llab] = t.value.trim(); ch = true; }
      if (d.expdays != null) { st.admin.edit.expDays = t.value.split(/[ ,]+/).map(Number).filter(function (v) { return v >= 1 && v <= 31; }); ch = true; }
      var fsc = st.admin.edit.form[st.admin.fsec];
      if (d.fst && fsc) { fsc.t = t.value; ch = true; }
      if (d.fchk && fsc) { if (t.checked) fsc.chk = 1; else delete fsc.chk; ch = true; }
      if (d.freq != null) { if (t.checked) arr[+d.freq].req = 1; else delete arr[+d.freq].req; ch = true; }
      if (d.fopts != null) { arr[+d.fopts].opts = t.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); ch = true; }
      if (d.fuse != null) { if (t.value) arr[+d.fuse].use = t.value; else delete arr[+d.fuse].use; ch = true; }
      if (d.fof != null) { arr[+d.fof].of = t.value; ch = true; }
      if (d.fk != null) { var fx = arr[+d.fk]; fx.k = t.value; delete fx.use; delete fx.of; delete fx.opts;
        if (fx.k === 's') { var oth = st.admin.edit.form.filter(function (s) { return s !== fsc; })[0]; if (oth) fx.of = oth.id; else fx.k = 'c'; }
        if (fx.k === 'o') fx.opts = ['ตัวเลือก 1', 'ตัวเลือก 2'];
        st.admin.dirty = 1; render.keep = true; return render(); }
      if (ch) { st.admin.dirty = 1; var sb = $('[data-act="savecfg"]'); if (sb) sb.disabled = false; }
    }
    if (t.id === 'adate') st.admin.date = t.value;
  });
  document.addEventListener('toggle', function (ev) { var s = ev.target.dataset && ev.target.dataset.sec; if (s !== undefined) st.open[s] = ev.target.open; if (ev.target.classList.contains('xpd')) st.rep.xpo = ev.target.open; }, true);
  function loadTeam() {
    var P = st.pick || (st.me && { date: st.me.current.date, shift: st.me.current.shift }); if (!P) return;
    API.call('shift', P).then(function (sh) { st.team = sh.team; if (st.scr === 'assign') render(); }, function () {});
  }
  API.onQueue(function (n, e) { if (e) toast('ส่งไม่สำเร็จ: ' + e.message); if (st.scr !== 'boot') { render.keep = true; render(); } });
  var _afterMe = afterMe; afterMe = function (me, fromCache, quiet) { _afterMe(me, fromCache, quiet); if (st.scr === 'assign' && !me.team && !quiet) loadTeam(); };

  // ---------- phone/browser back button ----------
  var DEEP = { work: 1, dash: 1, admin: 1, report: 1 };
  function syncHistory() {
    if (!window.history || !history.pushState) return;
    var cur = history.state && history.state.s;
    if (DEEP[st.scr] && cur !== st.scr) { if (DEEP[cur]) history.replaceState({ s: st.scr }, ''); else history.pushState({ s: st.scr }, ''); }
    else if (!DEEP[st.scr] && DEEP[cur]) history.replaceState({ s: st.scr }, '');
  }
  window.addEventListener('popstate', function () {
    if (st.scr === 'work') { if (st.work && st.work.adm) { st.scr = 'admin'; st.work = null; st.sh = null; loadAdminTab(); return render(); } return backToAssign(); }
    if (st.scr === 'dash' || st.scr === 'admin' || st.scr === 'report') { st.scr = 'assign'; st.work = null; loadTeam(); return render(); }
  });

  // ---------- in-app browsers (LINE, Facebook, Instagram…) block Google sign-in ----------
  function inAppNotice() {
    var android = /Android/i.test(navigator.userAgent), url = location.href.split('#')[0];
    var chrome = 'intent://' + url.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(url) + ';end';
    return '<h3>เปิดในเบราว์เซอร์ของเครื่องก่อน</h3><p style="margin:0 0 10px">เปิดจากในแอป (เช่น LINE, Facebook) Google ไม่อนุญาตให้เข้าสู่ระบบ ' + (android ? 'กดปุ่มด้านล่างเพื่อเปิดใน Chrome' : 'แตะปุ่ม <b>⋯</b> หรือ <b>แชร์</b> แล้วเลือก <b>เปิดใน Safari</b>') + '</p>' +
      (android ? '<a class="btn" style="display:grid;place-items:center;text-decoration:none" href="' + esc(chrome) + '">เปิดใน Chrome</a>' : '') +
      '<button class="btn ghost" data-act="copylink" style="margin-top:8px">คัดลอกลิงก์ แล้วไปวางในเบราว์เซอร์</button><input class="i" id="lnk" readonly value="' + esc(url) + '" style="margin-top:8px;font-size:13px">';
  }
  function copyLink() {
    var i = $('#lnk'), done = function () { toast('คัดลอกแล้ว เปิด Chrome หรือ Safari แล้ววางลิงก์'); };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(i.value).then(done, function () { i.select(); try { document.execCommand('copy'); done(); } catch (e) {} });
    i.select(); try { document.execCommand('copy'); done(); } catch (e) {}
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  boot();
})();
