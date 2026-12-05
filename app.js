/* ER Ready — UI */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var API = ErApi, LS = API.LS, C = ErCore;
  var SH = {}; C.SHIFTS.forEach(function (s) { SH[s.id] = s; });
  var SHIFT_T = { D: '08:00–15:59', E: '16:00–23:59', N: '00:00–07:59' };
  var ROLE_DESC = { Leader: 'ออก EMS, ยาตู้เย็น + อุณหภูมิ', Inchart: 'หัวหน้าเวร, ยาเสพติด/HAD, สรุปเวร', M1: 'ห้อง Negative', M2: 'ห้อง Resuscitation', M3: 'Triage หน้า ER' };
  var PERM_N = ['เจ้าหน้าที่', 'หัวหน้าหน่วย', 'Admin'];
  var POS = ['พยาบาลวิชาชีพ', 'พยาบาลเทคนิค', 'ผู้ช่วยเหลือคนไข้'];
  var ESI_N = ['ESI 1 ช่วยชีวิตทันที', 'ESI 2 เร่งด่วนมาก', 'ESI 3 เร่งด่วน', 'ESI 4 ไม่เร่งด่วน', 'ESI 5 ทั่วไป'];

  var st = {
    scr: 'boot', me: null, cfg: null, version: 0, busy: false,
    reg: { name: '', nick: '', pos: 0 },
    pick: null,                       // {date, shift, role} on the assign screen
    work: LS.get('work', null),       // {date, shift, role, end, adm}
    tab: 0, sh: null, drafts: {}, dirty: {}, open: { x: 1, 0: 1 },
    dash: null, admin: { tab: 0, users: null, audit: null, edit: null, edl: 'M1', dirty: 0, del: null, date: null, shift: null }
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
    if (!API.hasSession()) { st.scr = 'login'; return render(); }
    API.call('me').then(afterMe, function (e) { API.logout(); st.scr = 'login'; render(); if (e.code !== 'no_auth' && e.code !== 'expired') toast(e.message); });
  }
  function afterMe(me) {
    st.me = me; st.busy = false;
    if (!me.user) { st.scr = 'reg'; return render(); }
    if (me.user.status === 'pending') { st.scr = 'pending'; return render(); }
    if (me.user.status !== 'active') { API.logout(); st.scr = 'login'; toast('บัญชีนี้ถูกพักสิทธิ์ กรุณาติดต่อ Admin'); return render(); }
    st.cfg = me.config; st.version = me.version;
    if (st.work && !st.work.adm && st.work.end > Date.now()) return enterWork(st.work);
    st.work = null; LS.del('work'); st.scr = 'assign'; render();
  }
  function onGoogle(resp) { st.busy = true; render(); API.login(resp.credential).then(afterMe, fail); }
  function endSession(title, msg) {
    var w = st.work;
    var finish = function () {
      API.logout(); st.work = null; LS.del('work'); st.me = null; st.scr = 'login'; st.drafts = {}; st.dirty = {};
      $('#ovt').textContent = title; $('#ovm').textContent = msg || 'ระบบออกจากระบบให้อัตโนมัติ ข้อมูลที่บันทึกไว้ถูกส่งแล้ว ไม่มีการค้างในระบบ';
      $('#ov').classList.add('on'); render();
    };
    if (w && !w.adm) { Object.keys(st.dirty).forEach(function (t) { if (st.dirty[t]) sendType(t, true); }); }
    finish();
  }

  // ---------- shift work ----------
  function tabsFor(w) {
    var r = w.role, night = w.shift === 'N';
    if (r === 'Leader') return night ? [{ l: 'ยา + ห้อง Negative', g: ['L', 'M1'] }, { l: 'อุณหภูมิตู้เย็น', k: 'T' }] : [{ l: 'ยาตู้เย็น', g: ['L'] }, { l: 'อุณหภูมิตู้เย็น', k: 'T' }];
    if (r === 'M1') return night && !w.adm ? [{ l: 'ห้อง Negative', k: 'X' }] : [{ l: 'ห้อง Negative', g: ['M1'] }];
    if (r === 'M2') return [{ l: 'อุปกรณ์ Resuscitation', g: ['M2'] }];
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
    var d = saved || (latest ? clone(latest.payload) : null);
    if (!d) {
      if (t === 'L' || t === 'M1' || t === 'M2') d = { chk: {}, note: {}, exp: t === 'L' ? clone(prevExp || {}) : {} };
      else if (t === 'T') d = { temp: null, fix: '' };
      else if (t === 'E') d = { esi: [0, 0, 0, 0, 0] };
      else if (t === 'N') { d = { nc: {}, exp: clone(prevExp || {}) }; st.cfg.narc.forEach(function (x) { d.nc[x.n] = { l: x.t, u: 0, y: 0 }; }); }
      else if (t === 'S') { d = { f: {}, thx: '', risk: '', kpi: {} }; d.f['จำนวนพยาบาล'] = st.cfg.defaultNurses; }
    }
    d.chk = d.chk || {}; d.note = d.note || {}; d.exp = d.exp || {}; d.nc = d.nc || {}; d.f = d.f || {}; d.kpi = d.kpi || {};
    return (st.drafts[t] = d);
  }
  function touch(t) { st.dirty[t] = 1; LS.set(dkey(t), st.drafts[t]); }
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
  function expTag(v) { if (!v) return ''; var n = (new Date(v) - new Date()) / 864e5; return n < 0 ? '<span class="pill bad">หมดอายุ</span>' : n < 30 ? '<span class="pill w">เหลือ ' + Math.ceil(n) + ' วัน</span>' : '<span class="pill ok">ปกติ</span>'; }
  function row(t, key, label, q, sub, withExp) {
    var d = draft(t), v = d.chk[key], a = esc(t + '|' + key);
    return '<div class="row"><div class="nm ' + (sub ? 'sub' : '') + '">' + esc(label) + (q !== '' ? ' <span class="q">× ' + esc(q) + '</span>' : '') + '</div>' +
      '<div class="yn"><button class="y ' + (v === 'y' ? 'on' : '') + '" data-k="' + a + '" data-v="y">พร้อม</button><button class="n ' + (v === 'n' ? 'on' : '') + '" data-k="' + a + '" data-v="n">ไม่พร้อม</button></div>' +
      (withExp ? '<div class="exp">Exp <input class="i" type="date" data-exp="' + a + '" value="' + esc(d.exp[key] || '') + '"> ' + expTag(d.exp[key]) + '</div>' : '') +
      (v === 'n' ? '<div class="note"><input class="i" placeholder="ปัญหา / ส่งซ่อม / แจ้งใคร" data-note="' + a + '" value="' + esc(d.note[key] || '') + '"></div>' : '') + '</div>';
  }
  function checklist(g) {
    var p = gprog(g);
    var h = '<div class="card"><div class="sec"><div><b>' + p[0] + '/' + p[1] + '</b> รายการ' + (g.length > 1 ? ' · รวมงาน M1 ให้อัตโนมัติ' : '') + '</div></div><div class="prog"><i style="width:' + (p[1] ? p[0] / p[1] * 100 : 0) + '%"></i></div></div>';
    g.forEach(function (t) {
      var l = st.cfg.lists[t], pp = progOf(t);
      h += '<div class="card"><div class="sec"><h3 style="margin:0">' + esc(l.title) + ' <span class="tag">' + pp[0] + '/' + pp[1] + '</span></h3><button class="btn sm ghost" data-all="' + t + '">พร้อมทั้งหมด</button></div>';
      l.items.forEach(function (x) { h += row(t, x.n, x.n, x.q, 0, t === 'L'); x.sub.forEach(function (s) { h += row(t, x.n + '>' + s, s, '', 1, 0); }); });
      h += '</div>';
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
    return '<div class="card"><div class="sec"><div><b>' + ok + '/' + all.length + '</b> ตรงกัน</div></div><div class="prog"><i style="width:' + (all.length ? ok / all.length * 100 : 0) + '%"></i></div><p class="tag" style="margin:6px 0 0">กฎ: คงเหลือ + ซาก = Total · ซาก = ใบ ยส.</p></div>' +
      all.map(function (x) {
        var o = d.nc[x.n] || (d.nc[x.n] = { l: x.t, u: 0, y: 0 }), s1 = o.l + o.u - x.t, s2 = o.u - o.y, m = [];
        if (s1) m.push('คงเหลือ + ซาก = ' + (o.l + o.u) + ' ' + (s1 > 0 ? 'เกิน' : 'ขาด') + ' Total ' + Math.abs(s1));
        if (x.ys && s2) m.push('ซาก ' + o.u + ' ไม่ตรงกับใบ ยส. ' + o.y);
        return '<div class="card ' + (m.length ? 'warnc' : '') + '"><div class="sec"><b>' + esc(x.n) + '</b><span>Total ' + x.t + ' ' + (m.length ? '<span class="pill bad">ไม่ตรง</span>' : '<span class="pill ok">ตรง</span>') + '</span></div>' +
          '<div class="nfs">' + stp(x.n, 'l', o.l, 'คงเหลือในตู้') + (x.ys ? stp(x.n, 'u', o.u, 'ซาก (Amp)') + stp(x.n, 'y', o.y, 'ใบ ยส.') : stp(x.n, 'u', o.u, 'ใช้ไป')) + '</div>' +
          m.map(function (t) { return '<p class="err">' + t + '</p>'; }).join('') +
          '<div class="exp" style="margin-top:6px">Exp <input class="i" type="date" data-nexp="' + esc(x.n) + '" value="' + esc(d.exp[x.n] || '') + '"> ' + expTag(d.exp[x.n]) + '</div></div>';
      }).join('');
  }
  function overView() {
    var sh = st.sh || { team: {}, latest: {} }, L = sh.latest, night = st.work.shift === 'N';
    var pr = function (t) { var x = L[t]; return x ? progOf(t, x.payload) : null; };
    var who = function (r) { return sh.team[r] ? sh.team[r].name : 'ยังไม่มีคนรับ'; };
    var rows = [['Leader', pr('L'), who('Leader') + (L.T && L.T.payload.temp != null ? ' · ตู้เย็น ' + L.T.payload.temp.toFixed(1) + ' °C' : '')], ['M1', pr('M1'), night ? 'ตรวจโดย Leader (เวรดึก)' : who('M1')], ['M2', pr('M2'), who('M2')], ['M3', null, who('M3') + (L.E ? ' · ผู้ป่วย ' + L.E.payload.esi.reduce(function (a, b) { return a + b; }, 0) + ' ราย' : '')]];
    var nr = [];
    ['L', 'M1', 'M2'].forEach(function (t) { if (!L[t]) return; var p = L[t].payload; Object.keys(p.chk || {}).forEach(function (k) { if (p.chk[k] === 'n') nr.push([k.replace('>', ' › '), p.note && p.note[k]]); }); });
    var nd = draft('N');
    return '<div class="card"><div class="sec"><h3 style="margin:0">สถานะการเช็คของเวร</h3><button class="btn sm ghost" data-act="refresh">รีเฟรช</button></div>' +
      rows.map(function (r) { return '<div class="row"><div class="nm">' + r[0] + '<br><span class="q">' + esc(r[2]) + '</span></div><div>' + (r[1] ? (r[1][0] === r[1][1] ? '<span class="pill ok">ครบ ' + r[1][1] + '</span>' : '<span class="pill w">' + r[1][0] + '/' + r[1][1] + '</span>') : (r[0] !== 'M3' ? '<span class="pill bad">ยังไม่ส่ง</span>' : '')) + '</div></div>'; }).join('') + '</div>' +
      '<div class="card"><h3>ไม่พร้อมใช้ (' + nr.length + ')</h3>' + (nr.length ? nr.map(function (n) { return '<div class="row"><div class="nm">' + esc(n[0]) + (n[1] ? '<br><span class="q">' + esc(n[1]) + '</span>' : '') + '</div><span class="pill bad">ไม่พร้อม</span></div>'; }).join('') : '<p class="tag">ไม่มี</p>') + '</div>' +
      '<div class="card"><h3>ยาเสพติด</h3><p style="margin:0">' + st.cfg.narc.filter(function (x) { return narcOk(x, nd); }).length + '/' + st.cfg.narc.length + ' ตรงกัน</p></div>';
  }
  function fv(k) { return draft('S').f[k] || 0; }
  function cnt(k, req) { return '<div class="row"><div class="nm fm">' + esc(k) + (req ? ' <span style="color:var(--red)">*</span>' : '') + '</div><div class="step"><button data-f="' + esc(k) + '" data-d="-1" aria-label="ลด">−</button><output style="font-size:18px;min-width:36px">' + fv(k) + '</output><button data-f="' + esc(k) + '" data-d="1" aria-label="เพิ่ม">+</button></div></div>'; }
  function sumView() {
    var d = draft('S'), F = st.cfg.form, sumSec = function (i) { return F[i][1].reduce(function (a, x) { return a + fv(x[0]); }, 0); };
    var tot = fv('จำนวนผู้ป่วยทั้งหมด'), refIn = sumSec(1), entry = fv('Walk-in case') + fv('EMS case') + fv('Case ที่รับมาจาก OPD') + refIn;
    var outc = ['Admit', 'Refer out', 'Discharge', 'Dead at ER', 'Discharge against medical advice'].reduce(function (a, k) { return a + fv(k); }, 0);
    var chk = function (v, lab) { return v === tot ? '<span class="pill ok">' + lab + ' ' + v + ' = ผู้ป่วย ' + tot + '</span>' : '<span class="pill w">' + lab + ' ' + v + ' ≠ ผู้ป่วย ' + tot + '</span>'; };
    var m3 = st.sh && st.sh.latest.E ? st.sh.latest.E.payload.esi.reduce(function (a, b) { return a + b; }, 0) : null;
    var sec = function (i, extra) {
      return '<details class="card" data-sec="' + i + '" ' + (st.open[i] ? 'open' : '') + '><summary>' + (i + 2) + '. ' + esc(F[i][0]) + ' <span class="tag">(' + sumSec(i) + ')</span></summary>' + (extra || '') +
        F[i][1].map(function (r) { return cnt(r[0], r[1]); }).join('') +
        (i === 2 ? '<div class="row"><div class="nm fm">Thrombectomy ส่ง รพ.</div><div class="yn">' + st.cfg.thrombectomyTo.map(function (h) { return '<button class="y ' + (d.thx === h ? 'on' : '') + '" data-thx="' + esc(h) + '">' + esc(h.replace('รพ.', '')) + '</button>'; }).join('') + '</div></div>' : '') + '</details>';
    };
    return '<div class="card"><h3>รายงานประจำวัน ห้องฉุกเฉิน</h3><p class="tag" style="margin:0">' + thDate(st.work.date) + ' · ' + SH[st.work.shift].name + ' · ผู้รายงาน ' + esc(name(st.me.user)) + '</p></div>' +
      '<details class="card" data-sec="x" ' + (st.open.x ? 'open' : '') + '><summary>1. ข้อมูลเวร</summary>' + cnt('จำนวนพยาบาล', 1) + cnt('จำนวนแพทย์', 1) + cnt('จำนวนผู้ป่วยทั้งหมด', 1) +
      (m3 != null && m3 !== tot ? '<button class="btn sm ghost" data-act="pullm3">ใช้ยอดจาก M3: ' + m3 + ' ราย</button>' : '') + '</details>' +
      sec(0, '<p style="margin:4px 0">' + chk(entry, 'Walk-in+EMS+OPD+Refer in') + '</p><div class="row"><div class="nm fm">Refer in case *</div><div><b style="font-size:18px">' + refIn + '</b> <span class="tag">รวมจากส่วนที่ 3</span></div></div>') +
      sec(1) + sec(2) + sec(3, '<p style="margin:4px 0">' + chk(outc, 'Outcome รวม') + '</p>') + sec(4) +
      '<div class="card"><h3>7. ความเสี่ยง / ปัญหาที่เจอ</h3><textarea class="i" data-risk="1" placeholder="ไม่ต้องใส่ชื่อหรือ HN ผู้ป่วย">' + esc(d.risk || '') + '</textarea></div>' +
      '<details class="card" data-sec="k" ' + (st.open.k ? 'open' : '') + '><summary>ตัวชี้วัดคุณภาพ</summary><p class="tag">แบบเศษส่วน: ทำได้ / ทั้งหมด · แบบนับ: จำนวนครั้ง</p>' +
      st.cfg.kpi.map(function (k) { var v = d.kpi[k[0]]; return '<div class="row"><div class="nm fm" style="font-size:14px">' + esc(k[0]) + '</div><div style="display:flex;gap:4px;align-items:center">' + (k[1] === 'f' ? '<input class="i" inputmode="numeric" style="width:56px;padding:6px" data-kpi="' + esc(k[0]) + '" data-pos="0" value="' + esc(v ? v[0] : '') + '" aria-label="ทำได้"> / <input class="i" inputmode="numeric" style="width:56px;padding:6px" data-kpi="' + esc(k[0]) + '" data-pos="1" value="' + esc(v ? v[1] : '') + '" aria-label="ทั้งหมด">' : '<input class="i" inputmode="numeric" style="width:64px;padding:6px" placeholder="0" data-kpi="' + esc(k[0]) + '" value="' + esc(v == null ? '' : v) + '" aria-label="จำนวน">') + '</div></div>'; }).join('') + '</details>';
  }
  var col = function (p) { return p > 110 ? 'var(--red)' : p < 90 ? 'var(--warn)' : 'var(--ok)'; };
  function liveCard() {
    var L = st.sh && st.sh.latest || {}, esi = L.E ? L.E.payload.esi : [0, 0, 0, 0, 0], n = (L.S && L.S.payload.f && L.S.payload.f['จำนวนพยาบาล']) || (st.drafts.S && st.drafts.S.f['จำนวนพยาบาล']) || st.cfg.defaultNurses;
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
  var LISTS = { L: ['ยาตู้เย็น (Leader)', 'it'], M1: ['ห้อง Negative (M1)', 'it'], M2: ['Resuscitation (M2)', 'it'], N: ['ยาเสพติด/HAD', 'narc'], K: ['ตัวชี้วัด', 'kpi'] };
  function editArr(k) { var c = st.admin.edit; return k === 'N' ? c.narc : k === 'K' ? c.kpi : c.lists[k].items; }
  function admUsers() {
    var U = st.admin.users; if (!U) return '<div class="card"><span class="spin"></span> กำลังโหลด…</div>';
    var me = st.me.email, pend = U.filter(function (u) { return u.status === 'pending'; }), rest = U.filter(function (u) { return u.status !== 'pending'; });
    return '<div class="card"><h3>รออนุมัติ (' + pend.length + ')</h3>' + (pend.length ? pend.map(function (u) { return '<div class="row"><div class="nm">' + esc(name(u)) + '<br><span class="q">' + esc(u.pos) + ' · ' + esc(u.email) + '</span></div><div class="yn"><button class="y" data-ap="' + esc(u.email) + '">อนุมัติ</button><button class="n" data-del="' + esc(u.email) + '">ปฏิเสธ</button></div></div>'; }).join('') : '<p class="tag">ไม่มีคำขอค้าง</p>') + '</div>' +
      '<div class="card"><h3>เพิ่มผู้ใช้เอง</h3><input class="i" id="nu-e" type="email" placeholder="อีเมล Gmail" autocomplete="off"><input class="i" id="nu-n" placeholder="ชื่อ-นามสกุล" style="margin-top:8px"><button class="btn" data-act="adduser" style="margin-top:8px">เพิ่ม</button></div>' +
      '<div class="card"><h3>เจ้าหน้าที่ (' + rest.length + ')</h3><p class="tag">พักสิทธิ์ = เข้าระบบไม่ได้ชั่วคราว · ลบ = เอาออกถาวร (ประวัติการตรวจยังอยู่)</p>' +
      rest.map(function (u) {
        var e = esc(u.email), self = u.email === me;
        return '<div class="urow ' + (u.status === 'active' ? '' : 'off') + '"><div><b>' + esc(name(u)) + '</b>' + (u.status === 'suspended' ? ' <span class="pill bad">พักสิทธิ์</span>' : '') + (self ? ' <span class="pill ok">คุณ</span>' : '') + '<br><span class="q">' + esc(u.pos) + ' · ' + e + '</span></div>' +
          '<div class="seg">' + PERM_N.map(function (p, j) { return '<button class="' + (+u.perm === j ? 'on' : '') + '" data-perm="' + e + '" data-v="' + j + '">' + p + '</button>'; }).join('') + '</div>' +
          (self ? '' : '<div class="uact"><button class="btn sm ghost" data-sus="' + e + '">' + (u.status === 'active' ? 'พักสิทธิ์' : 'คืนสิทธิ์') + '</button>' + (st.admin.del === u.email ? '<button class="btn sm" data-delok="' + e + '">ยืนยันลบ</button><button class="btn sm ghost" data-act="delno">ยกเลิก</button>' : '<button class="btn sm ghost dl" data-askdel="' + e + '">ลบ</button>') + '</div>') + '</div>';
      }).join('') + '</div>';
  }
  function admEdit() {
    var A = st.admin; if (!A.edit) A.edit = clone(st.cfg);
    var k = A.edl, ty = LISTS[k][1], arr = editArr(k);
    var rows = arr.map(function (x, i) {
      var nm = ty === 'kpi' ? x[0] : x.n, extra = '';
      if (ty === 'it') extra = '<div class="ef"><label>จำนวน</label><div class="step sm"><button data-q="' + i + '" data-d="-1">−</button><output>' + x.q + '</output><button data-q="' + i + '" data-d="1">+</button></div></div><div class="ef grow"><label>อุปกรณ์ย่อย (คั่นด้วย ,)</label><input class="i" data-sub="' + i + '" value="' + esc(x.sub.join(', ')) + '"></div>';
      if (ty === 'narc') extra = '<div class="ef"><label>Total</label><div class="step sm"><button data-q="' + i + '" data-d="-1">−</button><output>' + x.t + '</output><button data-q="' + i + '" data-d="1">+</button></div></div><label class="tg"><input type="checkbox" data-ys="' + i + '" ' + (x.ys ? 'checked' : '') + '> นับซาก + ใบ ยส.</label>';
      if (ty === 'kpi') extra = '<div class="seg"><button class="' + (x[1] === 'f' ? 'on' : '') + '" data-kt="' + i + '" data-v="f">ทำได้/ทั้งหมด</button><button class="' + (x[1] === 'c' ? 'on' : '') + '" data-kt="' + i + '" data-v="c">นับครั้ง</button></div>';
      return '<div class="erow"><div class="etop"><span class="num">' + (i + 1) + '</span><input class="i" data-nm="' + i + '" value="' + esc(nm) + '" aria-label="ชื่อรายการ"><div class="mv"><button data-mv="' + i + '" data-d="-1" ' + (i ? '' : 'disabled') + ' aria-label="เลื่อนขึ้น">↑</button><button data-mv="' + i + '" data-d="1" ' + (i < arr.length - 1 ? '' : 'disabled') + ' aria-label="เลื่อนลง">↓</button><button class="dl" data-rm="' + i + '" aria-label="ลบ">✕</button></div></div><div class="eext">' + extra + '</div></div>';
    }).join('');
    return '<div class="card"><h3>เลือกรายการที่จะแก้</h3><div class="chips">' + Object.keys(LISTS).map(function (kk) { return '<button class="chip ' + (kk === k ? 'on' : '') + '" data-edl="' + kk + '">' + LISTS[kk][0] + '</button>'; }).join('') + '</div></div>' +
      '<div class="card"><div class="sec"><h3 style="margin:0">' + LISTS[k][0] + ' <span class="tag">' + arr.length + ' รายการ</span></h3>' + (A.dirty ? '<span class="pill w">ยังไม่บันทึก</span>' : '<span class="pill ok">v' + st.version + '</span>') + '</div>' + rows + '<button class="btn ghost" data-act="additem" style="margin-top:10px">+ เพิ่มรายการ</button></div>' +
      '<div class="card"><p class="tag" style="margin:0">บันทึกแล้วทุกเครื่องได้รายการใหม่เมื่อเริ่มเวรครั้งถัดไป เวรที่กำลังเช็คอยู่ใช้รายการเดิมจนจบเวร ประวัติเก่ายังแสดงชื่อรายการตามเดิม</p>' + (A.dirty ? '<button class="btn ghost" data-act="discard" style="margin-top:8px">ยกเลิกการแก้ไข</button>' : '') + '</div>';
  }
  function admRoles() {
    var A = st.admin; if (!A.date) { var c = C.currentShift(new Date()); A.date = c.date; A.shift = c.shift; }
    return '<div class="card"><h3>ดูและแก้ไขข้อมูลทุก Role</h3><p class="tag">ใช้เมื่อเจ้าหน้าที่ลืมกดหรือกรอกผิด ทุกการแก้ของ Admin ถูกบันทึกในประวัติ</p><label class="f" for="adate">วันที่</label><input class="i" type="date" id="adate" value="' + esc(A.date) + '">' +
      '<label class="f">เวร</label><div class="grid3">' + C.SHIFTS.map(function (s) { return '<button class="opt ' + (A.shift === s.id ? 'on' : '') + '" data-ash="' + s.id + '"><b>' + s.name.replace('เวร', '') + '</b><span>' + SHIFT_T[s.id] + '</span></button>'; }).join('') + '</div></div>' +
      '<div class="card">' + C.ROLES.map(function (r) { return '<div class="row"><div class="nm">' + r + '<br><span class="q">' + ROLE_DESC[r] + '</span></div><button class="btn sm ghost" data-asrole="' + r + '">เปิดแก้ไข</button></div>'; }).join('') + '</div>';
  }
  var ACT_N = { admin_edit: 'Admin แก้ข้อมูลเวร', set_user: 'เปลี่ยนสิทธิ์/สถานะ', add_user: 'เพิ่มผู้ใช้', delete_user: 'ลบผู้ใช้', save_config: 'แก้เช็คลิสต์/เกณฑ์' };
  function admLog() {
    var a = st.admin.audit; if (!a) return '<div class="card"><span class="spin"></span> กำลังโหลด…</div>';
    return '<div class="card"><h3>ประวัติการแก้ไข</h3>' + (a.length ? a.map(function (x) { return '<div class="row"><div class="nm fm">' + esc(ACT_N[x.action] || x.action) + ': ' + esc(x.detail) + '<br><span class="q">' + esc(x.name) + '</span></div><span class="tag">' + esc(new Date(x.ts).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })) + '</span></div>'; }).join('') : '<p class="tag">ยังไม่มี</p>') + '</div>';
  }
  function loadAdminTab() {
    var A = st.admin;
    if (A.tab === 0) API.call('users').then(function (r) { A.users = r.users; render(); }, fail);
    if (A.tab === 3) API.call('audit').then(function (r) { A.audit = r.items; render(); }, fail);
  }

  // ---------- main render ----------
  function render() {
    var A = $('#app'), y = (A.querySelector('.body') || {}).scrollTop || 0, keep = render.keep; render.keep = false;
    var h = '';
    if (st.scr === 'boot') h = '<div class="hero"><h2>ER Ready</h2><p><span class="spin"></span></p></div>';
    else if (st.scr === 'login') {
      h = '<div class="hero"><svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="14" fill="#fff"/><path d="M26 14h12v12h12v12H38v12H26V38H14V26h12z" fill="#d7263d"/></svg><h2>ER Ready</h2><p>เช็คความพร้อมใช้ และสรุปเวร<br>งานอุบัติเหตุและฉุกเฉิน โรงพยาบาลเกาะสมุย</p></div>' + chrome() + '<div class="body"><div class="card">' +
        (st.busy ? '<p style="text-align:center"><span class="spin"></span> กำลังเข้าสู่ระบบ…</p>' : API.DEMO ? '<h3>เลือกบัญชีทดลอง</h3>' + API.DEMO_ACCOUNTS.map(function (a) { return '<button class="acct" data-demo="' + esc(a.e) + '"><span class="av">' + esc(a.label[0]) + '</span><span><b>' + esc(a.label) + '</b><br><small>' + esc(a.e) + '</small></span><span></span></button>'; }).join('') : '<div id="gbtn"></div>') +
        '<p class="tag" style="margin:10px 0 0">ใช้ Gmail ของตัวเองได้ ครั้งแรกต้องสมัครและรอหัวหน้าหน่วยอนุมัติ</p></div></div>';
    }
    else if (st.scr === 'reg') {
      var r = st.reg;
      h = topbar('สมัครใช้งานครั้งแรก', 'กรอกครั้งเดียว ใช้ได้ตลอด') + chrome() + '<div class="body"><div class="card"><label class="f">บัญชี Google</label><div class="ro">' + esc(st.me.email) + '</div>' +
        '<label class="f" for="rn">ชื่อ-นามสกุล *</label><input class="i" id="rn" data-rg="name" value="' + esc(r.name) + '" autocomplete="name">' +
        '<label class="f" for="rk">ชื่อเล่น (แสดงในทีมเวร)</label><input class="i" id="rk" data-rg="nick" value="' + esc(r.nick) + '">' +
        '<label class="f">ตำแหน่ง *</label><div class="chips">' + POS.map(function (p, i) { return '<button class="chip ' + (r.pos === i ? 'on' : '') + '" data-rpos="' + i + '">' + p + '</button>'; }).join('') + '</div>' +
        '<p class="tag">ข้อมูลนี้ใช้ภายในงาน ER เท่านั้น หัวหน้าหน่วยจะตรวจสอบก่อนเปิดสิทธิ์</p></div><button class="btn ghost" data-act="logout">ใช้บัญชีอื่น</button></div><div class="foot"><button class="btn" data-act="register" ' + (st.busy ? 'disabled' : '') + '>ส่งคำขอใช้งาน</button></div>';
    }
    else if (st.scr === 'pending') h = topbar('รออนุมัติ', esc(st.me.email)) + chrome() + '<div class="body"><div class="card" style="text-align:center;padding:28px 16px"><h2>ส่งคำขอแล้ว</h2><p>เมื่อหัวหน้าหน่วยหรือ Admin อนุมัติแล้ว กด "ตรวจสอบอีกครั้ง"</p><button class="btn" data-act="recheck">ตรวจสอบอีกครั้ง</button><button class="btn ghost" data-act="logout" style="margin-top:8px">ออกจากระบบ</button></div></div>';
    else if (st.scr === 'assign') h = assignView();
    else if (st.scr === 'dash') h = topbar('แดชบอร์ดภาระงาน', 'หัวหน้าหน่วย / Admin', '<button class="btn sm ghost tb" data-act="toassign">กลับ</button>') + chrome() + '<div class="body">' + historyCards() + weightsCard() + '</div>';
    else if (st.scr === 'admin') {
      var T = [['ผู้ใช้และสิทธิ์', admUsers], ['แก้เช็คลิสต์', admEdit], ['ทุก Role', admRoles], ['ประวัติ', admLog]], at = st.admin.tab;
      var pend = st.admin.users ? st.admin.users.filter(function (u) { return u.status === 'pending'; }).length : 0;
      h = topbar('Admin', esc(name(st.me.user)), '<button class="btn sm ghost tb" data-act="toassign">กลับ</button>') + chrome() + '<div class="tabs">' + T.map(function (x, i) { return '<button class="' + (i === at ? 'on' : '') + '" data-atab="' + i + '">' + x[0] + (i === 0 && pend ? ' <span class="cnt bad">' + pend + '</span>' : '') + '</button>'; }).join('') + '</div><div class="body">' + T[at][1]() + '</div>' +
        (at === 1 ? '<div class="foot"><button class="btn" data-act="savecfg" ' + (st.admin.dirty ? '' : 'disabled') + '>บันทึกและซิงค์ทุกเครื่อง</button></div>' : '');
    }
    else if (st.scr === 'work') h = workView();
    A.innerHTML = h;
    if (st.scr === 'login' && !API.DEMO && !st.busy) gsiButton();
    var b = A.querySelector('.body'); if (b && keep) b.scrollTop = y;
    tick();
  }
  function assignView() {
    var me = st.me, open = me.open, P = st.pick;
    if (!P || !open.some(function (o) { return o.date === P.date && o.shift === P.shift; })) P = st.pick = { date: me.current.date, shift: me.current.shift, role: '' };
    var team = st.team || {}, night = P.shift === 'N';
    var right = (perm() >= 1 ? '<button class="btn sm ghost tb" data-act="todash">แดชบอร์ด</button> ' : '') + (perm() >= 2 ? '<button class="btn sm ghost tb" data-act="toadmin">Admin</button>' : '');
    return topbar('สวัสดี ' + esc(me.user.nick || me.user.name), 'เลือกเวรและหน้าที่ของคุณ', '<div style="text-align:right">' + right + '</div>') + chrome() + '<div class="body"><h3>เวร</h3><div class="grid3">' +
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
    if (st.busy && !st.sh) return topbar(esc(w.role) + ' · ' + SH[w.shift].name, '') + '<div class="body"><div class="card"><span class="spin"></span> กำลังโหลดข้อมูลเวร…</div></div>';
    var L = tabsFor(w); if (st.tab >= L.length) st.tab = 0; var T = L[st.tab], body = '';
    if (T.g) body = checklist(T.g); else if (T.k === 'T') body = tempView(); else if (T.k === 'E') body = esiView(); else if (T.k === 'N') body = narcView(); else if (T.k === 'O') body = overView(); else if (T.k === 'S') body = sumView();
    else if (T.k === 'D') body = liveCard() + (perm() >= 1 ? historyCards() : '<p class="tag">ดูย้อนหลังได้เมื่อมีสิทธิ์หัวหน้าหน่วยขึ้นไป</p>');
    else if (T.k === 'X') body = '<div class="card"><h3>เวรดึก: Leader ตรวจอุปกรณ์ห้อง Negative แทน</h3><p>M1 ไม่ต้องเช็คในเวรนี้</p></div>';
    var types = typesOfTab(T), last = st.tab === L.length - 1;
    var head = topbar(esc(w.role) + ' · ' + SH[w.shift].name, esc(name(st.me.user)) + ' · ' + thDate(w.date) + ' ' + SHIFT_T[w.shift],
      w.adm ? '' : '<div style="text-align:right"><span class="timer" id="tm">--:--:--</span><br><button class="btn sm ghost tb" data-act="logout">ออก</button></div>');
    var foot = types.length ? '<button class="btn" data-act="save">' + (T.k === 'S' ? 'ส่งสรุปเวร' : last ? 'บันทึกและส่ง' : 'บันทึก แล้วไปต่อ') + '</button>' : (last ? '' : '<button class="btn ghost" data-act="next">ถัดไป</button>');
    return head + (w.adm ? '<div class="admbar">โหมด Admin: แก้ไขแทน ' + esc(w.role) + ' · บันทึกในประวัติ <button class="btn sm ghost" data-act="toadmin">กลับ Admin</button></div>' : '') + chrome() +
      (L.length > 1 ? '<div class="tabs">' + L.map(function (x, i) { return '<button class="' + (i === st.tab ? 'on' : '') + '" data-tab="' + i + '">' + esc(x.l) + tabBadge(x) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="body">' + body + '</div>' + (foot ? '<div class="foot">' + foot + '</div>' : '');
  }
  function tick() {
    var e = $('#tm'), w = st.work; if (!w || w.adm) return;
    var s = Math.max(0, Math.round((w.end - Date.now()) / 1000));
    if (e) e.textContent = 'ออกเวรใน ' + [s / 3600 | 0, (s % 3600) / 60 | 0, s % 60].map(function (x) { return (x < 10 ? '0' : '') + x; }).join(':');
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
    if (d.demo) { st.busy = true; render(); return API.login(d.demo).then(afterMe, fail); }
    if (act === 'resetdemo') { API.resetDemo(); st = Object.assign(st, { scr: 'login', me: null, work: null }); return render(); }
    if (act === 'logout') { if (w && !w.adm && Object.keys(st.dirty).some(function (t) { return st.dirty[t]; })) Object.keys(st.dirty).forEach(function (t) { if (st.dirty[t]) sendType(t, true); }); API.logout(); st.work = null; LS.del('work'); st.me = null; st.scr = 'login'; return render(); }
    if (d.rpos) { st.reg.pos = +d.rpos; return render(); }
    if (act === 'register') { if (!st.reg.name.trim()) return toast('กรุณากรอกชื่อ-นามสกุล'); st.busy = true; render(); return API.call('register', { name: st.reg.name, nick: st.reg.nick, pos: POS[st.reg.pos] }).then(function () { return API.call('me'); }).then(afterMe, fail); }
    if (act === 'recheck') { return API.call('me').then(afterMe, fail); }
    if (d.pick) { var p = d.pick.split('|'); st.pick = { date: p[0], shift: p[1], role: '' }; loadTeam(); return render(); }
    if (d.role) { st.pick.role = d.role; return render(); }
    if (act === 'start') {
      var P = st.pick; st.busy = true; render();
      return API.call('claim', P).then(function (r) { st.busy = false; return enterWork({ date: P.date, shift: P.shift, role: P.role, end: r.end }); }, function (e) { loadTeam(); fail(e); });
    }
    if (act === 'toassign') { st.scr = 'assign'; st.work = null; loadTeam(); return render(); }
    if (act === 'todash') { st.scr = 'dash'; loadDash(14); return render(); }
    if (act === 'toadmin') { st.scr = 'admin'; st.work = null; loadAdminTab(); return render(); }
    // --- work ---
    if (d.tab) { st.tab = +d.tab; if (tabsFor(w)[st.tab].k === 'D' && perm() >= 1 && !st.dash) loadDash(7); return render(); }
    if (d.k) { var kk = d.k.split('|'), dd = draft(kk[0]); dd.chk[kk[1]] = dd.chk[kk[1]] === d.v ? undefined : d.v; if (!dd.chk[kk[1]]) delete dd.chk[kk[1]]; touch(kk[0]); render.keep = true; return render(); }
    if (d.all) { var l = st.cfg.lists[d.all], da = draft(d.all); itemKeys(l).forEach(function (k) { if (!da.chk[k]) da.chk[k] = 'y'; }); touch(d.all); toast('ทำเครื่องหมายพร้อมใช้ทั้งหมดแล้ว แก้รายการที่ไม่พร้อมได้'); render.keep = true; return render(); }
    if (d.temp) { var dt = draft('T'); dt.temp = dt.temp == null ? 4 : Math.round((dt.temp + +d.temp) * 10) / 10; touch('T'); return render(); }
    if (d.esi) { var de = draft('E'); de.esi[+d.esi] = Math.max(0, de.esi[+d.esi] + +d.d); touch('E'); st.esiTaps = (st.esiTaps || 0) + 1; if (st.esiTaps % 10 === 0) sendType('E', true); render.keep = true; return render(); }
    if (d.nk) { var dn = draft('N'), x = st.cfg.narc.filter(function (n) { return n.n === d.nk; })[0], o = dn.nc[d.nk] || (dn.nc[d.nk] = { l: x.t, u: 0, y: 0 }); o[d.nf] = Math.max(0, o[d.nf] + +d.d); touch('N'); render.keep = true; return render(); }
    if (d.f) { var ds = draft('S'); ds.f[d.f] = Math.max(0, (ds.f[d.f] || 0) + +d.d); touch('S'); render.keep = true; return render(); }
    if (d.thx) { var dx = draft('S'); dx.thx = dx.thx === d.thx ? '' : d.thx; touch('S'); render.keep = true; return render(); }
    if (act === 'pullm3') { var dm = draft('S'); dm.f['จำนวนผู้ป่วยทั้งหมด'] = st.sh.latest.E.payload.esi.reduce(function (a, b) { return a + b; }, 0); touch('S'); render.keep = true; return render(); }
    if (act === 'refresh') { return API.call('shift', { date: w.date, shift: w.shift }).then(function (sh) { st.sh = sh; toast('อัปเดตแล้ว'); render(); }, fail); }
    if (act === 'next') { st.tab++; return render(); }
    if (act === 'save') {
      var T = tabsFor(w)[st.tab], types = typesOfTab(T);
      if (T.k === 'T') { var tt = draft('T'); if (tt.temp == null) return toast('กรุณาบันทึกอุณหภูมิ'); if ((tt.temp < st.cfg.temp.min || tt.temp > st.cfg.temp.max) && !String(tt.fix || '').trim()) return toast('อุณหภูมินอกช่วง กรุณาใส่การแก้ไข'); }
      types.forEach(function (t) { sendType(t, true); });
      if (st.tab < tabsFor(w).length - 1) st.tab++;
      toast(API.pending() ? 'บันทึกแล้ว กำลังส่งขึ้นระบบ' : 'บันทึกแล้ว');
      return render();
    }
    // --- dashboard weights ---
    if (d.w) { st.wedit.weights[+d.w] = Math.max(0, Math.round((st.wedit.weights[+d.w] + +d.d) * 100) / 100); render.keep = true; return render(); }
    if (d.hr) { st.wedit.hrs = Math.max(1, st.wedit.hrs + +d.hr); render.keep = true; return render(); }
    if (act === 'saveweights') { var cw = clone(st.cfg); cw.weights = st.wedit.weights; cw.hrs = st.wedit.hrs; return API.call('saveConfig', { config: cw, note: 'ปรับเกณฑ์ภาระงาน' }).then(function (r) { st.cfg = r.config; st.version = r.version; st.wedit = null; toast('บันทึกเกณฑ์แล้ว'); render(); }, fail); }
    // --- admin ---
    var A = st.admin, reloadUsers = function () { return API.call('users').then(function (r) { A.users = r.users; render(); }); };
    if (d.atab) { A.tab = +d.atab; loadAdminTab(); return render(); }
    if (d.ap) return API.call('setUser', { email: d.ap, status: 'active' }).then(reloadUsers, fail);
    if (d.perm) return API.call('setUser', { email: d.perm, perm: +d.v }).then(reloadUsers, fail);
    if (d.sus) { var u = A.users.filter(function (x) { return x.email === d.sus; })[0]; return API.call('setUser', { email: d.sus, status: u.status === 'active' ? 'suspended' : 'active' }).then(reloadUsers, fail); }
    if (d.askdel) { A.del = d.askdel; return render(); }
    if (act === 'delno') { A.del = null; return render(); }
    if (d.delok || d.del) { A.del = null; return API.call('deleteUser', { email: d.delok || d.del }).then(reloadUsers, fail); }
    if (act === 'adduser') { return API.call('addUser', { email: $('#nu-e').value, name: $('#nu-n').value }).then(function () { toast('เพิ่มแล้ว แจ้งให้เข้าระบบด้วยอีเมลนี้'); return reloadUsers(); }, fail); }
    if (d.edl) { A.edl = d.edl; return render(); }
    if (d.mv) { var ar = editArr(A.edl), i = +d.mv, j = i + +d.d, tmp = ar[i]; ar[i] = ar[j]; ar[j] = tmp; A.dirty = 1; render.keep = true; return render(); }
    if (d.rm) { editArr(A.edl).splice(+d.rm, 1); A.dirty = 1; render.keep = true; return render(); }
    if (d.q) { var aq = editArr(A.edl)[+d.q]; if ('t' in aq) aq.t = Math.max(0, aq.t + +d.d); else aq.q = Math.max(0, aq.q + +d.d); A.dirty = 1; render.keep = true; return render(); }
    if (d.kt) { editArr(A.edl)[+d.kt][1] = d.v; A.dirty = 1; render.keep = true; return render(); }
    if (act === 'additem') { var ty = LISTS[A.edl][1]; editArr(A.edl).push(ty === 'it' ? { n: 'รายการใหม่', q: 1, sub: [] } : ty === 'narc' ? { n: 'ยาใหม่', t: 1 } : ['ตัวชี้วัดใหม่', 'c']); A.dirty = 1; render(); var bd = $('#app .body'); bd.scrollTop = bd.scrollHeight; return; }
    if (act === 'discard') { A.edit = null; A.dirty = 0; return render(); }
    if (act === 'savecfg') { return API.call('saveConfig', { config: A.edit, note: 'แก้ ' + LISTS[A.edl][0] }).then(function (r) { st.cfg = r.config; st.version = r.version; A.edit = null; A.dirty = 0; toast('บันทึกแล้ว v' + r.version); render(); }, fail); }
    if (d.ash) { A.shift = d.ash; return render(); }
    if (d.asrole) { A.date = $('#adate').value || A.date; return enterWork({ date: A.date, shift: A.shift, role: d.asrole, adm: 1 }); }
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target, d = t.dataset;
    if (d.rg) st.reg[d.rg] = t.value;
    if (d.note) { var p = d.note.split('|'); draft(p[0]).note[p[1]] = t.value; touch(p[0]); }
    if (d.fix) { draft('T').fix = t.value; touch('T'); }
    if (d.risk) { draft('S').risk = t.value; touch('S'); }
    if (d.kpi) { var s = draft('S'), v = t.value.replace(/[^\d]/g, ''); if (d.pos != null) { var a = s.kpi[d.kpi] || ['', '']; a[+d.pos] = v; s.kpi[d.kpi] = a; } else s.kpi[d.kpi] = v; touch('S'); }
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target, d = t.dataset;
    if (d.exp) { var p = d.exp.split('|'); draft(p[0]).exp[p[1]] = t.value; touch(p[0]); render.keep = true; render(); }
    if (d.nexp) { draft('N').exp[d.nexp] = t.value; touch('N'); render.keep = true; render(); }
    if (st.scr === 'admin' && st.admin.edit) {
      var arr = editArr(st.admin.edl), ch = false;
      if (d.nm != null) { var x = arr[+d.nm]; if (Array.isArray(x)) x[0] = t.value; else x.n = t.value; ch = true; }
      if (d.sub != null) { arr[+d.sub].sub = t.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); ch = true; }
      if (d.ys != null) { if (t.checked) arr[+d.ys].ys = 1; else delete arr[+d.ys].ys; ch = true; }
      if (ch) { st.admin.dirty = 1; var sb = $('[data-act="savecfg"]'); if (sb) sb.disabled = false; }
    }
    if (t.id === 'adate') st.admin.date = t.value;
  });
  document.addEventListener('toggle', function (ev) { var s = ev.target.dataset && ev.target.dataset.sec; if (s !== undefined) st.open[s] = ev.target.open; }, true);
  function loadTeam() {
    var P = st.pick || (st.me && { date: st.me.current.date, shift: st.me.current.shift }); if (!P) return;
    API.call('shift', P).then(function (sh) { st.team = sh.team; if (st.scr === 'assign') render(); }, function () {});
  }
  API.onQueue(function (n, e) { if (e) toast('ส่งไม่สำเร็จ: ' + e.message); if (st.scr !== 'boot') { render.keep = true; render(); } });
  var _afterMe = afterMe; afterMe = function (me) { _afterMe(me); if (st.scr === 'assign') loadTeam(); };

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  boot();
})();
