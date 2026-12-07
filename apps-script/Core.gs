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
  var PERM = { STAFF: 0, HEAD: 1, ADMIN: 2 }; // levels derived from the rights a user holds
  // Rights a user can hold (several at once). shared = a ward computer account: whoever uses it picks their own name.
  var RIGHTS = ['staff', 'head', 'quality', 'admin', 'shared']; // built-in ids; Admin can add more in config.rightDefs
  var CAPS = ['check', 'report', 'admin']; // what a right allows: do checklists, see reports, manage the system
  function defaultRightDefs() { return [{ id: 'staff', n: 'เจ้าหน้าที่', can: ['check'] }, { id: 'head', n: 'หัวหน้างาน', can: ['report'] }, { id: 'quality', n: 'งานคุณภาพ', can: ['report'], home: 'report' }, { id: 'admin', n: 'Admin', can: ['admin'] }]; }
  var DEFS = null; // right definitions of the current request (set in handle)
  var DEFAULT_POS = ['แพทย์', 'พยาบาล', 'เจ้าหน้าที่เก็บข้อมูล'];
  var OLD_POS = ['พยาบาลวิชาชีพ', 'พยาบาลเทคนิค', 'Paramedic', 'AEMT', 'ผู้ช่วยเหลือคนไข้'];
  var POS_MAP = { 'พยาบาลวิชาชีพ': 'พยาบาล', 'พยาบาลเทคนิค': 'พยาบาล' }; // positions from the earlier list that map to the new one
  var SHARED_OK = { me: 1, pickList: 1, actAs: 1 };
  var T = { USERS: 'Users', ASSIGN: 'Assign', RECORDS: 'Records', AUDIT: 'Audit', CONFIG: 'Config' };
  var HEADERS = {
    Users: ['email', 'name', 'nick', 'pos', 'perm', 'status', 'created'],
    Assign: ['date', 'shift', 'role', 'email', 'name', 'ts'],
    Records: ['ts', 'date', 'shift', 'role', 'type', 'email', 'name', 'byAdmin', 'payload'],
    Audit: ['ts', 'email', 'name', 'action', 'detail'],
    Config: ['key', 'value']
  };
  var TYPES = ['L', 'M1', 'M2', 'MD', 'T', 'E', 'N', 'S'];
  var CHECK_LISTS = ['L', 'M1', 'M2', 'MD']; // ready/not-ready lists (MD = M2 emergency drugs)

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
  function it(n, q, sub, e) { var o = { n: n, q: q, sub: sub || [] }; if (e) o.e = e; return o; }
  function drug(g) { return function (n, q) { var o = it(n, q, null, 1); o.g = g; return o; }; }
  // M2 emergency drug box, grouped by condition (from the paper form; Admin can edit)
  function defaultM2Drugs() {
    var acls = drug('หัวใจหยุดเต้น / หัวใจเต้นผิดจังหวะ (ACLS)'), acs = drug('กล้ามเนื้อหัวใจขาดเลือด (ACS)'), vaso = drug('ช็อก / ยากระตุ้นความดัน'),
      bp = drug('ความดันสูง / น้ำท่วมปอด'), alg = drug('แพ้รุนแรง / หอบหืด'), neuro = drug('ชัก / สับสนกระวนกระวาย'), tox = drug('หมดสติ / ยาเกินขนาด / น้ำตาลต่ำ');
    return [acls('Adrenaline 1 mg/ml', 5), acls('Amiodarone 150 mg/3 ml', 3), acls('Adenosine 6 mg/ml', 2), acls('Atropine 0.6 mg/ml', 5),
      acs('ASA gr.V (300 mg)', 3), acs('Clopidogrel 75 mg', 4), acs('Ticagrelor 90 mg', 4), acs('Isosorbide dinitrate SL', 4), acs('Nitroglycerin 50 mg/10 ml', 2),
      vaso('Dopamine 250 mg/10 ml', 2), vaso('Norepinephrine 4 mg/4 ml', 2),
      bp('Nicardipine 10 mg/10 ml', 2), bp('Furosemide 20 mg/2 ml', 5),
      alg('CPM 10 mg', 3), alg('Dexamethasone 4 mg', 5), alg('Hydrocortisone (10 ml/vial)', 2), alg('Pulmicort', 3),
      neuro('Diazepam 10 mg', 3), neuro('Phenytoin 250 mg/5 ml', 4), neuro('50% Magnesium sulfate 1 g/2 ml', 2), neuro('Haloperidol 5 mg/ml', 2),
      tox('Naloxone 0.4 mg/ml', 2), tox('50% Glucose 50 ml', 3)];
  }
  // Equipment for M1 (Negative room) and M2 (Resuscitation), grouped; items from the ward's earlier system (ItemMaster).
  function gi(g) { return function (n, q, sub) { var o = it(n, q, sub); o.g = g; return o; }; }
  var AIRWAY = 'อุปกรณ์ทางเดินหายใจ';
  function airway() {
    var a = gi(AIRWAY);
    return [a('Oxygen Pipeline', 1), a('Bag-valve-mask ผู้ใหญ่', 1), a('Bag-valve-mask เด็ก', 1), a('Bag-valve-mask ทารก', 1), a('Laryngoscope', 1), a('Video Laryngoscope', 1),
      a('ET Tube ทุกขนาด', 1), a('Stylet', 1), a('Bougie', 1), a('LMA', 1), a('Oropharyngeal Airway', 1), a('Nasopharyngeal Airway', 1), a('Suction Catheter', 1), a('End-tidal CO2 Detector', 1)];
  }
  function defaultEquip(k) {
    if (k === 'M1') {
      var n = gi('เครื่องมือห้อง Negative');
      return [n('Monitor Negative 1', 1, MON), n('Monitor Negative 2', 1, MON), n('เครื่อง Suction Negative 1', 1), n('เครื่อง Suction Negative 2', 1),
        n('Defibrillator', 1, ['แบตเตอรี่', 'กระดาษ EKG']), n('เครื่อง EKG', 1, ['แบตเตอรี่', 'กระดาษ EKG', 'Gel']), n('Humidifier Oxygen', 1), n('กระเป๋าออกซิเจน', 2)].concat(airway());
    }
    var r = gi('เครื่องมือ Resuscitation');
    return [r('Monitor Resus 1', 1, MON), r('Monitor Resus 2', 1, MON), r('เครื่อง Suction Resus 1', 1), r('เครื่อง Suction Resus 2', 1),
      r('Defibrillator', 1, ['แบตเตอรี่', 'กระดาษ EKG']), r('เครื่อง Mechanical CPR (Auto Pulse)', 1, ['แบตเตอรี่']), r('เครื่องช่วยหายใจ', 1),
      r('เครื่อง EKG 12 Lead', 1, ['แบตเตอรี่', 'กระดาษ EKG', 'Gel']), r('นาฬิกา CPR', 1, ['แบตเตอรี่']), r('Syringe pump', 2, ['แบตเตอรี่']), r('Infusion pump', 9, ['แบตเตอรี่']),
      r('Capnography (สาย End Tidal CO2)', 1), r('เครื่อง Ultrasound', 1), r('อุปกรณ์ IO', 1), r('Humidifier Oxygen', 1), r('กระเป๋าออกซิเจน', 2), r('Tourniquet', 2)].concat(airway());
  }
  // First-version equipment lists, to tell an untouched list from one the Admin edited.
  var OLD_EQ = { M1: 'Monitor Neg 1|Monitor Neg 2|เครื่อง Suction RS 1|เครื่อง Suction RS 2|Defibrillator|EKG|กระเป๋าออกซิเจน',
    M2: 'Monitor 1|Monitor 2|เครื่อง Suction RS 1|เครื่อง Suction RS 2|Defibrillator|Auto Pulse|EKG|นาฬิกา CPR|กระเป๋าออกซิเจน|Tourniquet|Syringe pump|Infusion pump|สาย End Tidal CO2' };
  function lit(n, q) { return it(n, q, null, 1); } // drug with one Exp date slot
  var MON = ['Cuff BP', 'O2 saturation', 'สาย EKG'];
  // Shift summary form. Item kinds: c = counter, s = total of another section (of), o = pick one of opts.
  // use: 'nurse' = counted as nursing staff for Productivity, 'total' = total patients of the shift.
  function fi(n, req, x) { var o = { n: n, k: 'c' }; if (req) o.req = 1; for (var k in x || {}) o[k] = x[k]; return o; }
  function fsec(id, t, items, chk) { var o = { id: id, t: t, items: items }; if (chk) o.chk = 1; return o; }
  function defaultForm() {
    return [
      fsec('info', 'ข้อมูลเวร', [fi('แพทย์ EP', 1), fi('แพทย์ Intern', 1), fi('พยาบาล', 1, { use: 'nurse' }), fi('Paramedic', 1), fi('AEMT', 1), fi('PN', 1), fi('NA', 1), fi('จำนวนผู้ป่วยทั้งหมด', 1, { use: 'total' })]),
      fsec('entry', 'ช่องทางการเข้ารับบริการ', [fi('Walk-in case', 1), fi('EMS case', 1), fi('อุบัติเหตุจราจร'), fi('อุบัติเหตุอื่นๆ'), fi('Case ที่รับมาจาก OPD', 1), fi('Refer in case', 1, { k: 's', of: 'refin' })], 1),
      fsec('refin', 'Refer in แต่ละ รพ.', [fi('รพ.เกาะพะงัน', 1), fi('รพ.เกาะเต่า'), fi('รพ.บ้านดอน'), fi('รพ.สมุยอินเตอร์'), fi('รพ.วัฒนแพทย์'), fi('รพ.กรุงเทพสมุย'), fi('รพ.ไทยอินเตอร์'), fi('รพ.อื่นๆ')]),
      fsec('fast', 'Fast track (STEMI, Stroke, Sepsis)', [fi('STEMI ทั้งหมด'), fi('Primary PCI'), fi('Thrombolysis'), fi('Stroke ทั้งหมด'), fi('rt-PA'), fi('TNK'), fi('Thrombectomy'), fi('Thrombectomy ส่ง รพ.', 0, { k: 'o', opts: ['รพ.วัฒนแพทย์', 'รพ.สุราษฎร์ธานี'] }), fi('Sepsis ทั้งหมด'), fi('Sepsis ได้ ATB ภายใน 1 ชม.')]),
      fsec('out', 'Outcome', [fi('Admit', 1), fi('Refer out', 1), fi('Discharge', 1), fi('Dead at ER', 1), fi('Dead before arrival'), fi('ผู้ป่วยค้าง OPD หลัง 20.00 น.'), fi('Discharge against medical advice')]),
      fsec('status', 'ER status ตอนส่งเวร', [fi('คงค้าง รอ admit'), fi('คงค้าง รอ refer out'), fi('คงเหลือจาก OPD หลัง 20:00')])
    ];
  }
  // Configs saved by older versions: old form layout (arrays), no Exp slot counts.
  function upgrade(c) {
    if (!c) return c;
    if (!Array.isArray(c.form) || (c.form.length && Array.isArray(c.form[0]))) c.form = defaultForm();
    if (c.lists && c.lists.L) c.lists.L.items.forEach(function (x) { if (x.e == null) x.e = 1; });
    if (c.lists && !c.lists.MD) c.lists.MD = { title: 'ยาฉุกเฉิน Resuscitation', role: 'M2', exp: true, items: defaultM2Drugs() };
    if (c.lists) { var LB = { L: ['ครบ', 'ไม่ครบ'], MD: ['ครบ', 'ไม่ครบ'], M1: ['พร้อม', 'ไม่พร้อม'], M2: ['พร้อม', 'ไม่พร้อม'] };
      Object.keys(LB).forEach(function (k) { var l = c.lists[k]; if (l && !l.yes) l.yes = LB[k][0]; if (l && !l.no) l.no = LB[k][1]; }); }
    if (!Array.isArray(c.expDays)) c.expDays = [1, 15];
    if (!Array.isArray(c.positions) || c.positions.join('|') === OLD_POS.join('|')) c.positions = DEFAULT_POS.slice();
    if (!Array.isArray(c.rightDefs)) c.rightDefs = defaultRightDefs();
    c.rightDefs.forEach(function (x) { if (x && x.home == null) x.home = x.id === 'quality' ? 'report' : ''; }); // งานคุณภาพ opens the reports page first
    var FIX = { 'Ticagrelor 75 mg/tab': 'Ticagrelor 90 mg', 'Nitroglycerin 50 mg/ml': 'Nitroglycerin 50 mg/10 ml', 'Phenytoin 250 mg/ml': 'Phenytoin 250 mg/5 ml', 'Naloxone 400 mg/1 ml': 'Naloxone 0.4 mg/ml' }; // strengths confirmed by the ward
    if (c.lists && c.lists.MD) c.lists.MD.items.forEach(function (x) { if (FIX[x.n]) x.n = FIX[x.n]; });
    (c.narc || []).forEach(function (x) { if (x.e == null) x.e = 1; });
    if (c.lists && !(c.eqv >= 2)) { // add the grouped equipment from the earlier system
      ['M1', 'M2'].forEach(function (k) {
        var l = c.lists[k]; if (!l || !Array.isArray(l.items)) return;
        if (l.items.map(function (x) { return x.n; }).join('|') === OLD_EQ[k]) { l.items = defaultEquip(k); return; }
        var have = {}; l.items.forEach(function (x) { have[x.n] = 1; if (!x.g) x.g = l.title; });
        airway().forEach(function (x) { if (!have[x.n]) l.items.push(x); });
      });
      c.eqv = 2;
    }
    delete c.thrombectomyTo;
    return c;
  }
  // Nursing staff count of a shift summary (sum of items marked use:'nurse'); null when not filled in.
  function nursesOf(f, cfg) {
    if (!f) return null;
    var n = 0, any = false;
    (cfg.form || []).forEach(function (sec) { (sec.items || []).forEach(function (x) { if (x.use === 'nurse' && f[x.n] != null) { n += +f[x.n] || 0; any = true; } }); });
    if (!any && f['จำนวนพยาบาล'] != null) return +f['จำนวนพยาบาล'] || null; // records from the first version
    return any ? n : null;
  }
  function defaultConfig() {
    return {
      lists: {
        L: { title: 'ยาตู้เย็น / ยาฉุกเฉิน', role: 'Leader', exp: true, yes: 'ครบ', no: 'ไม่ครบ', items: [lit('RI', 2), lit('ยาพ่น Ventolin', 1), lit('ยาพ่น Berodual', 1), lit('Heparin', 1), lit('ยาชาหยอดตา', 5), lit('Methergin', 3), lit('Syntocinon', 5), lit('Succinylcholine', 1), lit('Propofol', 2), lit('Etomidate', 20)] },
        M1: { title: 'อุปกรณ์ห้อง Negative', role: 'M1', exp: false, yes: 'พร้อม', no: 'ไม่พร้อม', items: defaultEquip('M1') },
        MD: { title: 'ยาฉุกเฉิน Resuscitation', role: 'M2', exp: true, yes: 'ครบ', no: 'ไม่ครบ', items: defaultM2Drugs() },
        M2: { title: 'อุปกรณ์ Resuscitation', role: 'M2', exp: false, yes: 'พร้อม', no: 'ไม่พร้อม', items: defaultEquip('M2') }
      },
      narc: [{ n: 'Morphine 10 mg', t: 5, ys: 1, e: 1 }, { n: 'Pethidine 50 mg', t: 5, ys: 1, e: 1 }, { n: 'Fentanyl 100 mcg', t: 2, ys: 1, e: 1 }, { n: 'Ketamine 50 mg', t: 1, e: 1 }, { n: 'Midazolam 5 mg', t: 4, e: 1 }, { n: 'rt-PA', t: 2, e: 1 }, { n: 'TNK', t: 1, e: 1 }],
      kpi: [['ผู้ป่วยวิกฤต (ESI 1) ได้รับการดูแลภายใน 4 นาที', 'f'], ['ผู้ป่วย Refer ได้รับการดูแลต่อเนื่องเมื่อถึง รพ.ปลายทาง', 'f'], ['EKG ภายใน 10 นาที ในผู้ป่วยเจ็บหน้าอก', 'f'], ['CT ภายใน 25 นาที ในผู้ป่วย Stroke', 'f'], ['CT ในผู้ป่วย Head injury GCS < 14', 'f'], ['CPR แล้ว ROSC', 'f'], ['ระบุตัวผู้ป่วยผิด', 'c'], ['ให้การรักษาผิดคน', 'c'], ['บาดเจ็บระหว่างส่งต่อ', 'c'], ['ภาวะแทรกซ้อนที่ป้องกันได้', 'c'], ['ความคลาดเคลื่อนทางยา', 'c'], ['ความคลาดเคลื่อนการให้เลือด', 'c'], ['เสียชีวิตที่ป้องกันได้', 'c'], ['กลับมารักษาซ้ำใน 48 ชม.', 'c'], ['ร้องเรียนพฤติกรรมบริการ / ละเมิดสิทธิ', 'c'], ['Over triage', 'c'], ['Under triage', 'c']],
      form: defaultForm(),
      temp: { min: 2, max: 8 },
      eqv: 2,
      rightDefs: defaultRightDefs(),
      positions: DEFAULT_POS.slice(), // staff positions, Admin can add/rename/delete
      expDays: [1, 15], // days of the month when every Exp date must be re-entered
      weights: [3.2, 2.5, 1, 0.5, 0.25],
      hrs: 7,
      defaultNurses: 5
    };
  }

  // Validate + normalise an admin-edited config. Throws on bad structure.
  function cleanConfig(c) {
    if (!c || typeof c !== 'object') throw err('bad_config', 'ตั้งค่าไม่ถูกต้อง');
    c = upgrade(JSON.parse(JSON.stringify(c)));
    var out = defaultConfig();
    CHECK_LISTS.forEach(function (k) {
      var l = c.lists && c.lists[k]; if (!l) return;
      out.lists[k].title = str(l.title, 80) || out.lists[k].title;
      out.lists[k].yes = str(l.yes, 20) || out.lists[k].yes; out.lists[k].no = str(l.no, 20) || out.lists[k].no;
      if (!Array.isArray(l.items)) throw err('bad_config', 'รายการ ' + k + ' ไม่ถูกต้อง');
      out.lists[k].items = l.items.filter(function (x) { return x && str(x.n, 80); }).map(function (x) {
        var o = { n: str(x.n, 80), q: num(x.q, 0, 999), sub: (Array.isArray(x.sub) ? x.sub : []).map(function (s) { return str(s, 60); }).filter(Boolean) };
        o.e = Math.round(num(x.e, 0, 10)); // number of Exp date slots
        if (str(x.g, 80)) o.g = str(x.g, 80); // group heading
        return o;
      });
    });
    if (Array.isArray(c.narc)) out.narc = c.narc.filter(function (x) { return x && str(x.n, 80); }).map(function (x) { var o = { n: str(x.n, 80), t: num(x.t, 0, 999) }; if (x.ys) o.ys = 1; o.e = Math.round(num(x.e, 0, 10)); return o; });
    if (Array.isArray(c.form)) out.form = cleanForm(c.form);
    if (Array.isArray(c.kpi)) out.kpi = c.kpi.filter(function (x) { return x && str(x[0], 120); }).map(function (x) { var o = [str(x[0], 120), x[1] === 'f' ? 'f' : 'c']; if (x[2] !== '' && x[2] != null && isFinite(+x[2])) o.push(+x[2]); return o; }); // [name, kind, target]
    if (Array.isArray(c.weights) && c.weights.length === 5) out.weights = c.weights.map(function (w) { return Math.round(num(w, 0, 24) * 100) / 100; });
    if (c.hrs != null) out.hrs = Math.max(1, num(c.hrs, 1, 12));
    if (c.defaultNurses != null) out.defaultNurses = Math.max(1, num(c.defaultNurses, 1, 50));
    if (Array.isArray(c.expDays)) out.expDays = c.expDays.map(function (v) { return Math.round(num(v, 1, 31)); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    if (c.temp) out.temp = { min: num(c.temp.min, -30, 30), max: num(c.temp.max, -30, 30) };
    if (Array.isArray(c.rightDefs)) {
      var seen = {}, rd = c.rightDefs.filter(function (x) { return x && /^[a-z][a-z0-9_]{0,23}$/.test(x.id) && x.id !== 'shared' && str(x.n, 30) && !seen[x.id] && (seen[x.id] = 1); })
        .map(function (x) { return { id: x.id, n: str(x.n, 30), can: CAPS.filter(function (k) { return (x.can || []).indexOf(k) >= 0; }), home: x.home === 'report' ? 'report' : '' }; });
      var ad = rd.filter(function (x) { return x.id === 'admin'; })[0]; // the Admin right can be renamed but never removed or weakened
      if (!ad) rd.push({ id: 'admin', n: 'Admin', can: ['admin'] }); else if (ad.can.indexOf('admin') < 0) ad.can.push('admin');
      out.rightDefs = rd;
    }
    if (Array.isArray(c.positions)) { var pp = c.positions.map(function (x) { return str(x, 40); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }); if (pp.length) out.positions = pp; }
    return out;
  }
  function cleanForm(F) {
    var ids = {}, names = {};
    var secs = F.filter(function (x) { return x && str(x.t, 120); }).map(function (x, i) {
      var id = str(x.id, 20).replace(/[^\w-]/g, '') || ('s' + i);
      while (ids[id]) id += 'x';
      ids[id] = 1;
      return { id: id, t: str(x.t, 120), chk: x.chk ? 1 : 0, items: Array.isArray(x.items) ? x.items : [] };
    });
    if (!secs.length) throw err('bad_config', 'สรุปเวรต้องมีอย่างน้อย 1 หัวข้อ');
    secs.forEach(function (sec) {
      sec.items = sec.items.filter(function (x) { return x && str(x.n, 120); }).map(function (x) {
        var o = { n: str(x.n, 120), k: x.k === 's' || x.k === 'o' ? x.k : 'c' };
        if (names[o.n]) throw err('bad_config', 'ชื่อรายการในสรุปเวรซ้ำกัน: ' + o.n);
        names[o.n] = 1;
        if (x.req) o.req = 1;
        if (o.k === 's') { o.of = str(x.of, 20); if (!ids[o.of] || o.of === sec.id) o.k = 'c', delete o.of; }
        if (o.k === 'o') { o.opts = (Array.isArray(x.opts) ? x.opts : []).map(function (v) { return str(v, 80); }).filter(Boolean).slice(0, 20); if (!o.opts.length) o.k = 'c', delete o.opts; }
        if (o.k === 'c' && (x.use === 'nurse' || x.use === 'total')) o.use = x.use;
        return o;
      });
      if (!sec.chk) delete sec.chk;
    });
    return secs;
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
  // Users.perm holds right ids, e.g. "~,staff,head". "~" = set explicitly by Admin. Rows written before
  // rights were assignable have no "~" and everyone in them is staff. First version stored 0/1/2.
  function parseRights(v) {
    v = String(v == null ? '' : v).trim();
    if (/^\d+$/.test(v)) return +v === 2 ? ['staff', 'admin'] : +v === 1 ? ['staff', 'head'] : ['staff'];
    var o = [], explicit = false;
    v.split(',').forEach(function (x) { x = x.trim(); if (x === '~') explicit = true; else if (/^[a-z][a-z0-9_]{0,23}$/.test(x) && o.indexOf(x) < 0) o.push(x); });
    if (o.indexOf('shared') >= 0) return ['shared'];
    if (!explicit && o.indexOf('staff') < 0) o.unshift('staff');
    return o;
  }
  function knownRights(a) { var ids = (DEFS || defaultRightDefs()).map(function (x) { return x.id; }).concat(['shared']); return a.filter(function (x) { return ids.indexOf(x) >= 0; }); }
  function rightsStr(a) { return ['~'].concat(a.filter(function (x) { return x !== '~'; })).join(','); }
  function capsOf(rt) {
    var defs = DEFS || defaultRightDefs(), c = {};
    defs.forEach(function (d) { if (rt.indexOf(d.id) >= 0) { d.can.forEach(function (k) { c[k] = 1; }); if (d.home === 'report') c.home = 'report'; } });
    return c;
  }
  function userObj(r) {
    var rt = parseRights(r[4]), shared = rt[0] === 'shared', c = shared ? {} : capsOf(rt);
    return { email: r[0], name: r[1], nick: r[2], pos: r[3], rights: rt, perm: c.admin ? PERM.ADMIN : c.report ? PERM.HEAD : PERM.STAFF, check: !!c.check, home: c.home === 'report' && (c.report || c.admin) ? 'report' : '', shared: shared, status: r[5] };
  }
  function displayName(u) { return u.nick ? u.name + ' (' + u.nick + ')' : u.name; }
  function getConfig(store) { return { config: upgrade(parse(store.getProp('config'), null)) || defaultConfig(), version: +store.getProp('version') || 1 }; }
  function audit(store, ctx, u, action, detail) { store.append(T.AUDIT, [ctx.now.toISOString(), u.email, displayName(u), action, detail || '']); }

  function requireActive(u) { if (!u || u.status !== 'active') throw err('not_active', 'ยังไม่ได้รับอนุมัติ หรือถูกพักสิทธิ์'); }
  function requirePerm(u, p) { requireActive(u); if (u.perm < p) throw err('forbidden', 'ไม่มีสิทธิ์ทำรายการนี้'); }

  // ---------- setup ----------
  function setup(store, ctx, adminEmail) {
    if (!store.getProp('config')) { store.setProp('config', json(defaultConfig())); store.setProp('version', '1'); }
    adminEmail = String(adminEmail || '').toLowerCase().trim();
    if (!adminEmail) return true;
    var f = findUser(store, adminEmail);
    if (!f) store.append(T.USERS, [adminEmail, 'ผู้ดูแลระบบ', '', '', 'admin', 'active', ctx.now.toISOString()]);
    else { var r = f.row.slice(), rt = parseRights(r[4]).filter(function (x) { return x !== 'shared'; }); if (rt.indexOf('admin') < 0) rt.push('admin'); r[4] = rightsStr(rt); r[5] = 'active'; store.setRow(T.USERS, f.i, r); } // run setup() again to promote an account that registered first
    return true;
  }

  // ---------- API ----------
  // email: verified email of the caller (from Google sign-in / session). Returns plain JSON-able objects.
  function handle(store, ctx, email, action, d) {
    email = String(email || '').toLowerCase();
    if (!email) throw err('no_auth', 'กรุณาเข้าสู่ระบบ');
    d = d || {};
    DEFS = (getConfig(store).config.rightDefs || defaultRightDefs());
    var f = findUser(store, email), u = f ? userObj(f.row) : null;
    var sharedEmail = ctx.via || (u && u.shared && u.status === 'active' ? email : null);
    if (ctx.via) { // a person working through a shared ward account: staff rights only, recorded under their own name
      var vf = findUser(store, String(ctx.via).toLowerCase()), vu = vf ? userObj(vf.row) : null;
      if (!vu || !vu.shared || vu.status !== 'active') throw err('no_auth', 'บัญชีกลางถูกปิด กรุณาเข้าสู่ระบบใหม่');
      if (!u || u.status !== 'active' || u.shared) throw err('no_auth', 'ชื่อนี้ใช้งานไม่ได้แล้ว กรุณาเลือกชื่อใหม่');
      u.rights = u.check ? ['staff'] : []; u.perm = PERM.STAFF; u.via = ctx.via;
    } else if (u && u.shared && !SHARED_OK[action]) throw err('pick_user', 'กรุณาเลือกชื่อผู้ใช้งาน');

    switch (action) {
      case 'me': {
        var res = { email: email, user: u, now: ctx.now.getTime(), current: currentShift(ctx.now), open: openShifts(ctx.now) };
        if (ctx.via) res.via = ctx.via;
        if (u && u.status === 'active' && !(u.shared && !ctx.via)) { var c = getConfig(store); res.config = c.config; res.version = c.version; res.team = teamOf(store, res.current.date, res.current.shift); }
        return res;
      }
      // ----- shared ward account: pick who is using it -----
      case 'pickList': {
        if (!sharedEmail) throw err('forbidden', 'ใช้ได้เฉพาะบัญชีกลาง');
        return { users: store.rows(T.USERS).map(userObj).filter(function (x) { return x.status === 'active' && !x.shared && x.check && x.perm < PERM.ADMIN; }) // Admins sign in with their own Gmail
          .map(function (x) { return { email: x.email, name: x.name, nick: x.nick, pos: x.pos }; })
          .sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }) };
      }
      case 'actAs': {
        if (!sharedEmail) throw err('forbidden', 'ใช้ได้เฉพาะบัญชีกลาง');
        var te = String(d.email || '').toLowerCase(), tf = findUser(store, te), tu = tf ? userObj(tf.row) : null;
        if (!tu || tu.status !== 'active' || tu.shared || !tu.check || tu.perm >= PERM.ADMIN) throw err('not_found', 'ไม่พบชื่อนี้ หรือยังไม่ได้รับอนุมัติ');
        var me2 = handle(store, { now: ctx.now, via: sharedEmail }, te, 'me', {});
        audit(store, ctx, tu, 'shared_login', 'เข้าใช้ผ่านบัญชีกลาง ' + sharedEmail);
        me2.as = te;
        return me2;
      }
      case 'register': {
        if (u) throw err('exists', 'อีเมลนี้สมัครไว้แล้ว');
        var name = str(d.name, 80); if (!name) throw err('bad_input', 'กรุณากรอกชื่อ-นามสกุล');
        store.append(T.USERS, [email, name, str(d.nick, 30), '', '', 'pending', ctx.now.toISOString()]);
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
        if (!u.check) throw err('forbidden', 'ยังไม่มีสิทธิ์เช็คของ (สิทธิ์เจ้าหน้าที่) ติดต่อ Admin');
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
        var map = {}, cfgD = getConfig(store).config;
        store.rows(T.RECORDS).forEach(function (r) {
          if (r[1] < from || r[1] > to || (r[4] !== 'E' && r[4] !== 'S')) return;
          var k = r[1] + '|' + r[2]; map[k] = map[k] || { date: r[1], shift: r[2] };
          map[k][r[4]] = parse(r[8], {}); // later rows overwrite earlier ones = latest wins
        });
        var out = Object.keys(map).sort().map(function (k) {
          var m = map[k];
          return { date: m.date, shift: m.shift, esi: m.E && m.E.esi || null, nurses: m.S && nursesOf(m.S.f, cfgD) || null };
        });
        return { from: from, to: to, rows: out };
      }

      // ----- admin -----
      // ----- reports (หัวหน้างาน / งานคุณภาพ / Admin) -----
      case 'report': {
        requirePerm(u, PERM.HEAD);
        var to2 = /^\d{4}-\d{2}-\d{2}$/.test(d.to) ? d.to : currentShift(ctx.now).date;
        var from2 = /^\d{4}-\d{2}-\d{2}$/.test(d.from) ? d.from : ymd(new Date(Date.parse(to2 + 'T00:00:00Z') - 13 * 86400000));
        if (from2 > to2) { var sw = from2; from2 = to2; to2 = sw; }
        if ((Date.parse(to2) - Date.parse(from2)) / 86400000 > 366) from2 = ymd(new Date(Date.parse(to2 + 'T00:00:00Z') - 366 * 86400000)); // up to one year
        var latest2 = {};
        store.rows(T.RECORDS).forEach(function (r) {
          if (r[1] < from2 || r[1] > to2) return;
          latest2[r[1] + '|' + r[2] + '|' + r[4]] = { ts: r[0], date: r[1], shift: r[2], role: r[3], type: r[4], name: r[6], byAdmin: +r[7] === 1, p: parse(r[8], {}) };
        });
        if ((Date.parse(to2) - Date.parse(from2)) / 86400000 > 35) Object.keys(latest2).forEach(function (k) { // long ranges: keep only what the report needs
          var p = latest2[k].p; if (!p.chk) return; var c = {}, nt = {}, yc = 0;
          Object.keys(p.chk).forEach(function (x) { if (p.chk[x] === 'n') { c[x] = 'n'; if (p.note && p.note[x]) nt[x] = p.note[x]; } else if (p.chk[x] === 'y') yc++; });
          p.chk = c; p.note = nt; p.yc = yc;
        });
        var assign2 = store.rows(T.ASSIGN).filter(function (r) { return r[0] >= from2 && r[0] <= to2; }).map(function (r) { return { date: r[0], shift: r[1], role: r[2], name: r[4] }; });
        var staff = store.rows(T.USERS).map(userObj).filter(function (x) { return x.status === 'active' && !x.shared; }).map(function (x) { return { name: x.name, nick: x.nick, pos: x.pos, rights: x.rights }; });
        return { from: from2, to: to2, records: Object.keys(latest2).sort().map(function (k) { return latest2[k]; }), assign: assign2, staff: staff };
      }
      case 'users': {
        requirePerm(u, PERM.ADMIN);
        var plist = getConfig(store).config.positions || [];
        store.rows(T.USERS).forEach(function (r, i) { var np = POS_MAP[r[3]]; if (np && plist.indexOf(r[3]) < 0 && plist.indexOf(np) >= 0) { var rr = r.slice(); rr[3] = np; store.setRow(T.USERS, i, rr); } }); // move users to the new position names
        return { users: store.rows(T.USERS).map(userObj) };
      }
      case 'setUser': {
        requirePerm(u, PERM.ADMIN);
        var t = findUser(store, String(d.email || '').toLowerCase()); if (!t) throw err('not_found');
        var r = t.row.slice(), what = [];
        var wasAdmin = userObj(r).perm >= PERM.ADMIN && r[5] === 'active';
        if (Array.isArray(d.rights)) { r[4] = rightsStr(knownRights(parseRights('~,' + d.rights.join(',')))); what.push('สิทธิ์=' + (rightsLabel(r[4]) || 'ไม่มีสิทธิ์')); }
        else if (d.perm != null) { r[4] = rightsStr(parseRights(num(d.perm, 0, 2))); what.push('สิทธิ์=' + rightsLabel(r[4])); }
        if (d.pos != null) { r[3] = str(d.pos, 40); what.push('ตำแหน่ง=' + r[3]); }
        if (d.status) { if (['active', 'suspended', 'pending'].indexOf(d.status) < 0) throw err('bad_input'); r[5] = d.status; what.push('สถานะ=' + d.status); }
        var isAdmin = userObj(r).perm >= PERM.ADMIN && r[5] === 'active';
        if (wasAdmin && !isAdmin && countAdmins(store) <= 1) throw err('last_admin', 'ต้องมี Admin อย่างน้อย 1 คน');
        store.setRow(T.USERS, t.i, r);
        audit(store, ctx, u, 'set_user', r[1] + ': ' + what.join(', '));
        return { ok: true };
      }
      case 'addUser': {
        requirePerm(u, PERM.ADMIN);
        var em = String(d.email || '').toLowerCase().trim(), nm = str(d.name, 80);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em) || !nm) throw err('bad_input', 'กรอกอีเมลและชื่อให้ถูกต้อง');
        if (findUser(store, em)) throw err('exists', 'มีผู้ใช้นี้แล้ว');
        store.append(T.USERS, [em, nm, str(d.nick, 30), str(d.pos, 40), rightsStr(Array.isArray(d.rights) ? knownRights(parseRights('~,' + d.rights.join(','))) : parseRights(num(d.perm || 0, 0, 2))), 'active', ctx.now.toISOString()]);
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
        var ren = d.renamePos && typeof d.renamePos === 'object' ? d.renamePos : {}, nRen = 0; // renamed positions follow to every user
        Object.keys(ren).forEach(function (o) { var nn = str(ren[o], 40); if (!nn || nn === o) return;
          store.rows(T.USERS).forEach(function (r, i) { if (r[3] === o) { var rr = r.slice(); rr[3] = nn; store.setRow(T.USERS, i, rr); nRen++; } }); });
        audit(store, ctx, u, 'save_config', (str(d.note, 200) || ('v' + v)) + (nRen ? ' · เปลี่ยนตำแหน่งผู้ใช้ ' + nRen + ' คน' : ''));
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
  function countAdmins(store) { return store.rows(T.USERS).filter(function (r) { return userObj(r).perm >= PERM.ADMIN && r[5] === 'active'; }).length; }
  function rightsLabel(v) { var defs = DEFS || defaultRightDefs(); return parseRights(v).map(function (x) { if (x === 'shared') return 'บัญชีกลาง'; var dd = defs.filter(function (y) { return y.id === x; })[0]; return dd ? dd.n : ''; }).filter(Boolean).join(' + '); }
  function teamOf(store, date, sh) {
    var team = {};
    store.rows(T.ASSIGN).forEach(function (r) { if (r[0] === date && r[1] === sh) team[r[2]] = { email: r[3], name: r[4] }; });
    return team;
  }
  function shiftState(store, date, sh) {
    var team = teamOf(store, date, sh), latest = {}, exp = {};
    store.rows(T.RECORDS).forEach(function (r) {
      if (r[1] === date && r[2] === sh) latest[r[4]] = { ts: r[0], role: r[3], email: r[5], name: r[6], byAdmin: +r[7] === 1, payload: parse(r[8], {}) };
      if (CHECK_LISTS.indexOf(r[4]) >= 0 || r[4] === 'N') { var pl = parse(r[8], {}); if (pl.exp) exp[r[4]] = pl.exp; } // carry expiry dates forward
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
    handle: handle, setup: setup, CHECK_LISTS: CHECK_LISTS, parseRights: parseRights, RIGHTS: RIGHTS, CAPS: CAPS, defaultRightDefs: defaultRightDefs, defaultConfig: defaultConfig, cleanConfig: cleanConfig,
    currentShift: currentShift, openShifts: openShifts, shiftWindow: shiftWindow, shiftById: shiftById,
    productivity: productivity, nursesOf: nursesOf, upgrade: upgrade, ymd: ymd, local: local
  };
})();
if (typeof module !== 'undefined') module.exports = ErCore;
