// Run: node tests/core.test.js
const assert = require('assert');
const C = require('../core.js');

function memStore() {
  const t = {}, p = {};
  return {
    rows: k => (t[k] = t[k] || []),
    append: (k, r) => (t[k] = t[k] || []).push(r),
    setRow: (k, i, r) => { t[k][i] = r; },
    removeRow: (k, i) => { t[k].splice(i, 1); },
    getProp: k => (k in p ? p[k] : null),
    setProp: (k, v) => { p[k] = v; },
    _t: t
  };
}
// 2026-12-06 10:00 Bangkok = 03:00Z (morning shift D)
const at = iso => ({ now: new Date(iso) });
const MORNING = at('2026-12-06T03:00:00Z');
let pass = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok  ', name); } catch (e) { console.error('FAIL', name, '\n', e); process.exitCode = 1; } }
const throwsCode = (fn, code) => assert.throws(fn, e => e.code === code, 'expected ' + code);

test('currentShift picks D/E/N in Bangkok time', () => {
  assert.deepStrictEqual([C.currentShift(new Date('2026-12-06T03:00:00Z')).shift, C.currentShift(new Date('2026-12-06T10:00:00Z')).shift, C.currentShift(new Date('2026-12-05T18:00:00Z')).shift], ['D', 'E', 'N']);
  // 01:00 Bangkok on 6 Dec = 18:00Z on 5 Dec -> night shift dated 2026-12-06
  assert.strictEqual(C.currentShift(new Date('2026-12-05T18:00:00Z')).date, '2026-12-06');
});
test('shift windows: E ends at local midnight, N is 00-08', () => {
  const e = C.shiftWindow('2026-12-06', 'E'), n = C.shiftWindow('2026-12-07', 'N');
  assert.strictEqual(new Date(e.end).toISOString(), '2026-12-06T17:00:00.000Z');
  assert.strictEqual(new Date(n.start).toISOString(), '2026-12-06T17:00:00.000Z');
  assert.strictEqual(new Date(n.end).toISOString(), '2026-12-07T01:00:00.000Z');
});
test('openShifts: early start and grace', () => {
  const ids = iso => C.openShifts(new Date(iso)).map(o => o.date + o.shift).sort();
  assert.deepStrictEqual(ids('2026-12-06T03:00:00Z'), ['2026-12-06D']);           // 10:00
  assert.deepStrictEqual(ids('2026-12-06T00:30:00Z'), ['2026-12-06D', '2026-12-06N']); // 07:30, 30 min before morning
  assert.deepStrictEqual(ids('2026-12-06T09:10:00Z'), ['2026-12-06D', '2026-12-06E']); // 16:10, grace for morning
  assert.deepStrictEqual(ids('2026-12-06T09:20:00Z'), ['2026-12-06E']);           // 16:20, grace over
});

function seeded() {
  const s = memStore(); C.setup(s, MORNING, 'Admin@Gmail.com');
  return s;
}
test('setup seeds config and first admin (lowercased)', () => {
  const s = seeded();
  const me = C.handle(s, MORNING, 'admin@gmail.com', 'me');
  assert.strictEqual(me.user.perm, 2); assert.strictEqual(me.user.status, 'active');
  assert.ok(me.config.lists.M1.items.length === 22); assert.strictEqual(me.version, 1);
});
test('setup run again promotes an admin who registered first', () => {
  const s = memStore(); C.setup(s, MORNING, '');
  C.handle(s, MORNING, 'boss@gmail.com', 'register', { name: 'หัวหน้า' });
  assert.strictEqual(C.handle(s, MORNING, 'boss@gmail.com', 'me').user.status, 'pending');
  C.setup(s, MORNING, 'Boss@gmail.com');
  const u = C.handle(s, MORNING, 'boss@gmail.com', 'me').user;
  assert.strictEqual(u.perm, 2); assert.strictEqual(u.status, 'active'); assert.strictEqual(u.name, 'หัวหน้า');
  assert.strictEqual(s.rows('Users').length, 1);
});
test('register -> pending -> blocked until approved', () => {
  const s = seeded();
  assert.strictEqual(C.handle(s, MORNING, 'new@gmail.com', 'me').user, null);
  throwsCode(() => C.handle(s, MORNING, 'new@gmail.com', 'register', { name: '' }), 'bad_input');
  C.handle(s, MORNING, 'new@gmail.com', 'register', { name: 'ธนพร ใจดี', nick: 'ฝ้าย', pos: 'พยาบาลวิชาชีพ' });
  throwsCode(() => C.handle(s, MORNING, 'new@gmail.com', 'register', { name: 'x' }), 'exists');
  assert.strictEqual(C.handle(s, MORNING, 'new@gmail.com', 'me').config, undefined);
  throwsCode(() => C.handle(s, MORNING, 'new@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M1' }), 'not_active');
  throwsCode(() => C.handle(s, MORNING, 'new@gmail.com', 'users'), 'not_active');
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'new@gmail.com', status: 'active' });
  assert.ok(C.handle(s, MORNING, 'new@gmail.com', 'me').config);
});
function withStaff() {
  const s = seeded();
  C.handle(s, MORNING, 'admin@gmail.com', 'addUser', { email: 'a@gmail.com', name: 'A' });
  C.handle(s, MORNING, 'admin@gmail.com', 'addUser', { email: 'b@gmail.com', name: 'B', nick: 'บี' });
  return s;
}
test('claim: one person per role, re-claim moves you, closed shift rejected', () => {
  const s = withStaff();
  const r = C.handle(s, MORNING, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M2' });
  assert.strictEqual(new Date(r.end).toISOString(), '2026-12-06T09:00:00.000Z');
  throwsCode(() => C.handle(s, MORNING, 'b@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M2' }), 'taken');
  C.handle(s, MORNING, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M1' });
  C.handle(s, MORNING, 'b@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M2' });
  const st = C.handle(s, MORNING, 'a@gmail.com', 'shift', { date: '2026-12-06', shift: 'D' });
  assert.deepStrictEqual(Object.keys(st.team).sort(), ['M1', 'M2']);
  assert.strictEqual(st.team.M2.name, 'B (บี)');
  throwsCode(() => C.handle(s, MORNING, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'E', role: 'M1' }), 'shift_closed');
  throwsCode(() => C.handle(s, MORNING, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'Boss' }), 'bad_role');
});
test('submit: latest record wins; closed shift rejected for staff, allowed for admin with audit', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M1', type: 'M1', payload: { chk: { x: 'n' } } });
  C.handle(s, at('2026-12-06T04:00:00Z'), 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M1', type: 'M1', payload: { chk: { x: 'y' } } });
  let st = C.handle(s, MORNING, 'a@gmail.com', 'shift', { date: '2026-12-06', shift: 'D' });
  assert.strictEqual(st.latest.M1.payload.chk.x, 'y');
  const late = at('2026-12-06T09:30:00Z');
  throwsCode(() => C.handle(s, late, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M1', type: 'M1', payload: {} }), 'shift_closed');
  throwsCode(() => C.handle(s, late, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M1', type: 'M1', byAdmin: true, payload: {} }), 'forbidden');
  C.handle(s, late, 'admin@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M1', type: 'M1', byAdmin: true, payload: { chk: { x: 'n' } } });
  st = C.handle(s, late, 'a@gmail.com', 'shift', { date: '2026-12-06', shift: 'D' });
  assert.strictEqual(st.latest.M1.byAdmin, true);
  assert.ok(C.handle(s, late, 'admin@gmail.com', 'audit').items.some(i => i.action === 'admin_edit'));
  throwsCode(() => C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', type: 'ZZ' }), 'bad_type');
});
test('admin user management: perms, suspend, delete, last-admin guard', () => {
  const s = withStaff();
  throwsCode(() => C.handle(s, MORNING, 'a@gmail.com', 'setUser', { email: 'b@gmail.com', perm: 2 }), 'forbidden');
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', perm: 1 });
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'b@gmail.com', status: 'suspended' });
  throwsCode(() => C.handle(s, MORNING, 'b@gmail.com', 'config'), 'not_active');
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'admin@gmail.com', perm: 0 }), 'last_admin');
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'deleteUser', { email: 'admin@gmail.com' }), 'self');
  C.handle(s, MORNING, 'admin@gmail.com', 'deleteUser', { email: 'b@gmail.com' });
  assert.deepStrictEqual(C.handle(s, MORNING, 'admin@gmail.com', 'users').users.map(u => u.email), ['admin@gmail.com', 'a@gmail.com']);
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'addUser', { email: 'nope', name: 'x' }), 'bad_input');
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'addUser', { email: 'a@gmail.com', name: 'x' }), 'exists');
  // head can see dashboard, staff cannot
  C.handle(s, MORNING, 'a@gmail.com', 'dashboard', { days: 7 });
  C.handle(s, MORNING, 'admin@gmail.com', 'addUser', { email: 'c@gmail.com', name: 'C' });
  throwsCode(() => C.handle(s, MORNING, 'c@gmail.com', 'dashboard', {}), 'forbidden');
});
test('saveConfig: validates, bumps version, strips junk', () => {
  const s = withStaff();
  const cfg = C.defaultConfig();
  cfg.lists.M1.items.push({ n: '  เครื่องวัดไข้  ', q: '3', sub: ['แบตเตอรี่', ''], evil: '<script>' });
  cfg.lists.M1.items.push({ n: '' });
  cfg.narc[3].ys = 1; cfg.weights = [3, 2, 1, 0.5, 0.2]; cfg.kpi.push(['ใหม่', 'zzz']);
  throwsCode(() => C.handle(s, MORNING, 'a@gmail.com', 'saveConfig', { config: cfg }), 'forbidden');
  const r = C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: cfg });
  assert.strictEqual(r.version, 2);
  const it = r.config.lists.M1.items;
  assert.strictEqual(it.length, 23); assert.deepStrictEqual(it[22], { n: 'เครื่องวัดไข้', q: 3, sub: ['แบตเตอรี่'], e: 0 });
  assert.strictEqual(r.config.narc[3].ys, 1); assert.strictEqual(r.config.kpi.slice(-1)[0][1], 'c');
  assert.strictEqual(C.handle(s, MORNING, 'a@gmail.com', 'config').version, 2);
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: { lists: { M1: { items: 'x' } } } }), 'bad_config');
});
test('dashboard returns latest ESI + nurses per shift, productivity math', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', perm: 1 });
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M3', type: 'E', payload: { esi: [1, 1, 1, 1, 1] } });
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M3', type: 'E', payload: { esi: [1, 4, 14, 11, 4] } });
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'Inchart', type: 'S', payload: { f: { 'จำนวนพยาบาล': 5 } } });
  const d = C.handle(s, MORNING, 'a@gmail.com', 'dashboard', { days: 7 });
  assert.strictEqual(d.rows.length, 1); assert.deepStrictEqual(d.rows[0].esi, [1, 4, 14, 11, 4]); assert.strictEqual(d.rows[0].nurses, 5);
  const p = C.productivity(d.rows[0].esi, d.rows[0].nurses, C.defaultConfig());
  assert.strictEqual(p.hours.toFixed(2), '33.70'); assert.strictEqual(Math.round(p.pct), 96); assert.strictEqual(p.need, 5);
});
test('no email -> no_auth; unknown action', () => {
  const s = seeded();
  throwsCode(() => C.handle(s, MORNING, '', 'me'), 'no_auth');
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'dropTables'), 'bad_action');
});
test('expiry dates carry over to later shifts', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'Leader', type: 'L', payload: { exp: { RI: '2027-01-01' } } });
  const st = C.handle(s, MORNING, 'a@gmail.com', 'shift', { date: '2026-12-06', shift: 'E' });
  assert.deepStrictEqual(st.exp.L, { RI: '2027-01-01' });
});
test('shift summary form: staff positions, nurse count for productivity, old config upgrade', () => {
  const s = seeded();
  const cfg = C.handle(s, MORNING, 'admin@gmail.com', 'me').config;
  assert.deepStrictEqual(cfg.form[0].items.map(x => x.n).slice(0, 7), ['แพทย์ EP', 'แพทย์ Intern', 'พยาบาล', 'Paramedic', 'AEMT', 'PN', 'NA']);
  assert.strictEqual(C.nursesOf({ 'พยาบาล': 4, 'PN': 2 }, cfg), 4);
  cfg.form[0].items.find(x => x.n === 'PN').use = 'nurse';
  const r = C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: cfg });
  assert.strictEqual(C.nursesOf({ 'พยาบาล': 4, 'PN': 2 }, r.config), 6);
  assert.strictEqual(C.nursesOf({ 'จำนวนพยาบาล': 5 }, r.config), 5); // first-version records
  // a config saved by the first version (form as arrays) is upgraded on read
  const old = C.defaultConfig(); old.form = [['x', [['a', 1]]]]; old.lists.L.items.forEach(x => delete x.e); old.narc.forEach(x => delete x.e);
  s.setProp('config', JSON.stringify(old));
  const up = C.handle(s, MORNING, 'admin@gmail.com', 'me').config;
  assert.strictEqual(up.form[0].id, 'info'); assert.strictEqual(up.lists.MD.items.length, 23); assert.ok(up.lists.MD.items.every(x => x.g && x.e === 1)); assert.strictEqual(up.lists.L.items[0].e, 1); assert.strictEqual(up.narc[0].e, 1);
});
test('saveConfig: form sections, item kinds, duplicate names, Exp slot counts', () => {
  const s = seeded(), cfg = C.defaultConfig();
  cfg.form.push({ id: 'new one!', t: ' หัวข้อใหม่ ', chk: true, items: [{ n: 'ก', k: 's', of: 'refin', req: 1 }, { n: 'ข', k: 's', of: 'nope' }, { n: 'ค', k: 'o', opts: [] }, { n: 'ง', k: 'o', opts: ['x', ' '] }, { n: '' }] });
  cfg.lists.L.items[0].e = 3; cfg.lists.L.items[1].e = 0; cfg.lists.M2.items[0].e = 2; cfg.narc[0].e = 99;
  const r = C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: cfg }).config;
  const sec = r.form[r.form.length - 1];
  assert.strictEqual(sec.id, 'newone'); assert.strictEqual(sec.t, 'หัวข้อใหม่'); assert.strictEqual(sec.chk, 1);
  assert.deepStrictEqual(sec.items, [{ n: 'ก', k: 's', req: 1, of: 'refin' }, { n: 'ข', k: 'c' }, { n: 'ค', k: 'c' }, { n: 'ง', k: 'o', opts: ['x'] }]);
  assert.strictEqual(r.lists.L.items[0].e, 3); assert.strictEqual(r.lists.L.items[1].e, 0); assert.strictEqual(r.lists.M2.items[0].e, 2); assert.strictEqual(r.narc[0].e, 10);
  // saving again keeps an explicit 0 (not reset to the default of 1)
  assert.strictEqual(C.handle(s, MORNING, 'admin@gmail.com', 'me').config.lists.L.items[1].e, 0);
  const dup = C.defaultConfig(); dup.form[1].items.push({ n: 'พยาบาล' });
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: dup }), 'bad_config');
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: Object.assign(C.defaultConfig(), { form: [] }) }), 'bad_config');
});
test('me includes the current shift team; dashboard reads nurses from the new form', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M2' });
  assert.strictEqual(C.handle(s, MORNING, 'b@gmail.com', 'me').team.M2.email, 'a@gmail.com');
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M3', type: 'E', payload: { esi: [0, 0, 7, 0, 0] } });
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'Inchart', type: 'S', payload: { f: { 'พยาบาล': 3 } } });
  const row = C.handle(s, MORNING, 'admin@gmail.com', 'dashboard', { days: 1 }).rows[0];
  assert.strictEqual(row.nurses, 3);
});
test('expiry dates carry over for M1/M2 too', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M2', type: 'M2', payload: { exp: { 'Monitor 1': '2027-02-01' } } });
  assert.deepStrictEqual(C.handle(s, MORNING, 'b@gmail.com', 'shift', { date: '2026-12-06', shift: 'E' }).exp.M2, { 'Monitor 1': '2027-02-01' });
});
test('rights: several per user, quality sees reports, legacy 0/1/2 values, last-admin guard', () => {
  const s = withStaff();
  assert.deepStrictEqual(C.parseRights(2), ['staff', 'admin']); assert.deepStrictEqual(C.parseRights('1'), ['staff', 'head']); assert.deepStrictEqual(C.parseRights('admin,shared'), ['shared']);
  assert.deepStrictEqual(C.parseRights('head'), ['staff', 'head']); assert.deepStrictEqual(C.parseRights('~,head'), ['head']); // older rows: everyone was staff
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', rights: ['quality', 'head', 'bogus'] });
  const a = C.handle(s, MORNING, 'a@gmail.com', 'me').user;
  assert.deepStrictEqual(a.rights, ['quality', 'head']); assert.strictEqual(a.perm, 1);
  assert.ok(C.handle(s, MORNING, 'a@gmail.com', 'report', {}).records);
  throwsCode(() => C.handle(s, MORNING, 'a@gmail.com', 'users'), 'forbidden');
  throwsCode(() => C.handle(s, MORNING, 'b@gmail.com', 'report', {}), 'forbidden');
  throwsCode(() => C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'admin@gmail.com', rights: ['head'] }), 'last_admin');
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'b@gmail.com', rights: ['admin'] });
  C.handle(s, MORNING, 'b@gmail.com', 'setUser', { email: 'admin@gmail.com', rights: [] }); // another admin exists now
  throwsCode(() => C.handle(s, MORNING, 'b@gmail.com', 'setUser', { email: 'b@gmail.com', status: 'suspended' }), 'last_admin');
});
test('shared ward account: pick a name, staff rights only, records under that person', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'admin@gmail.com', 'addUser', { email: 'ward@gmail.com', name: 'คอม ER', rights: ['shared'] });
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', rights: ['staff', 'head'] });
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'b@gmail.com', rights: ['quality'] }); // no staff right: not in the list
  const me = C.handle(s, MORNING, 'ward@gmail.com', 'me');
  assert.strictEqual(me.user.shared, true); assert.strictEqual(me.config, undefined);
  throwsCode(() => C.handle(s, MORNING, 'ward@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M1' }), 'pick_user');
  const list = C.handle(s, MORNING, 'ward@gmail.com', 'pickList').users.map(u => u.email);
  assert.ok(list.includes('a@gmail.com') && !list.includes('ward@gmail.com') && !list.includes('admin@gmail.com') && !list.includes('b@gmail.com'));
  throwsCode(() => C.handle(s, MORNING, 'ward@gmail.com', 'actAs', { email: 'admin@gmail.com' }), 'not_found');
  const as = C.handle(s, MORNING, 'ward@gmail.com', 'actAs', { email: 'a@gmail.com' });
  assert.strictEqual(as.as, 'a@gmail.com'); assert.strictEqual(as.user.perm, 0); assert.strictEqual(as.via, 'ward@gmail.com');
  const ctx = { now: MORNING.now, via: 'ward@gmail.com' };
  C.handle(s, ctx, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M1' });
  C.handle(s, ctx, 'a@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M1', type: 'M1', payload: { chk: {} } });
  assert.strictEqual(s.rows('Records').slice(-1)[0][5], 'a@gmail.com');
  throwsCode(() => C.handle(s, ctx, 'a@gmail.com', 'report', {}), 'forbidden'); // head rights not usable through the ward account
  throwsCode(() => C.handle(s, MORNING, 'b@gmail.com', 'actAs', { email: 'a@gmail.com' }), 'forbidden');
  throwsCode(() => C.handle(s, MORNING, 'ward@gmail.com', 'actAs', { email: 'ward@gmail.com' }), 'not_found');
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'ward@gmail.com', status: 'suspended' });
  throwsCode(() => C.handle(s, ctx, 'a@gmail.com', 'me'), 'no_auth');
});
test('report: latest record per shift and type within the range', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', rights: ['quality'] });
  C.handle(s, MORNING, 'b@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M3', type: 'E', payload: { esi: [1, 0, 0, 0, 0] } });
  C.handle(s, MORNING, 'b@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M3', type: 'E', payload: { esi: [2, 0, 0, 0, 0] } });
  const r = C.handle(s, MORNING, 'a@gmail.com', 'report', { from: '2026-12-01', to: '2026-12-06' });
  const e = r.records.filter(x => x.type === 'E');
  assert.strictEqual(e.length, 1); assert.deepStrictEqual(e[0].p.esi, [2, 0, 0, 0, 0]); assert.strictEqual(r.from, '2026-12-01');
  assert.ok(r.staff.length >= 3);
});
test('Exp re-check days and button labels are admin-editable', () => {
  const s = seeded(); const c0 = C.handle(s, MORNING, 'admin@gmail.com', 'me').config;
  assert.deepStrictEqual(c0.expDays, [1, 15]); assert.strictEqual(c0.lists.L.yes, 'ครบ'); assert.strictEqual(c0.lists.M1.no, 'ไม่พร้อม');
  const c = JSON.parse(JSON.stringify(c0)); c.expDays = [15, 1, 1, 40, 'x']; c.lists.MD.yes = ' มี '; c.lists.MD.no = '';
  const r = C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: c }).config;
  assert.deepStrictEqual(r.expDays, [1, 15, 31]); assert.strictEqual(r.lists.MD.yes, 'มี'); assert.strictEqual(r.lists.MD.no, 'ไม่ครบ');
  const old = C.defaultConfig(); delete old.expDays; delete old.lists.L.yes; s.setProp('config', JSON.stringify(old));
  const up = C.handle(s, MORNING, 'admin@gmail.com', 'me').config; assert.deepStrictEqual(up.expDays, [1, 15]); assert.strictEqual(up.lists.L.yes, 'ครบ');
});
test('M1/M2 equipment: grouped defaults and migration of saved lists', () => {
  const d = C.defaultConfig();
  assert.ok(d.lists.M1.items.every(x => x.g)); assert.ok(d.lists.M2.items.some(x => x.n === 'Laryngoscope' && x.g === 'อุปกรณ์ทางเดินหายใจ'));
  const old = JSON.parse(JSON.stringify(d)); delete old.eqv;
  old.lists.M1.items = ['Monitor Neg 1', 'Monitor Neg 2', 'เครื่อง Suction RS 1', 'เครื่อง Suction RS 2', 'Defibrillator', 'EKG', 'กระเป๋าออกซิเจน'].map(n => ({ n, q: 1, sub: [] }));
  old.lists.M2.items = [{ n: 'Monitor 1', q: 1, sub: [] }, { n: 'Bougie', q: 1, sub: [] }]; // edited by Admin
  const u = C.upgrade(old);
  assert.deepStrictEqual(u.lists.M1.items.map(x => x.n), d.lists.M1.items.map(x => x.n));
  assert.strictEqual(u.lists.M2.items[0].g, 'อุปกรณ์ Resuscitation'); assert.strictEqual(u.lists.M2.items.filter(x => x.n === 'Bougie').length, 1);
  assert.ok(u.lists.M2.items.some(x => x.n === 'LMA')); assert.strictEqual(u.eqv, 2);
  u.lists.M2.items = u.lists.M2.items.slice(0, 1); const again = C.upgrade(C.cleanConfig(u)); assert.strictEqual(again.lists.M2.items.length, 1); // Admin removals stick
});
test('positions: admin edits list, renames follow users; many rights per user', () => {
  const s = withStaff();
  assert.deepStrictEqual(C.defaultConfig().positions, ['แพทย์', 'พยาบาล', 'เจ้าหน้าที่เก็บข้อมูล']);
  C.handle(s, MORNING, 'new@gmail.com', 'register', { name: 'N', pos: 'แพทย์' }); // position is not chosen at sign-up
  assert.strictEqual(C.handle(s, MORNING, 'admin@gmail.com', 'users').users.find(u => u.email === 'new@gmail.com').pos, '');
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', pos: 'เจ้าหน้าที่เก็บข้อมูล', rights: ['head', 'quality', 'admin'] });
  let a = C.handle(s, MORNING, 'admin@gmail.com', 'users').users.find(u => u.email === 'a@gmail.com');
  assert.strictEqual(a.pos, 'เจ้าหน้าที่เก็บข้อมูล'); assert.deepStrictEqual(a.rights, ['head', 'quality', 'admin']);
  const c = C.handle(s, MORNING, 'admin@gmail.com', 'me').config;
  c.positions = ['แพทย์', 'พยาบาล PN', 'พยาบาล PN', ' ', 'EMT'];
  const r = C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: c, renamePos: { 'เจ้าหน้าที่เก็บข้อมูล': 'พยาบาล PN' } });
  assert.deepStrictEqual(r.config.positions, ['แพทย์', 'พยาบาล PN', 'EMT']);
  a = C.handle(s, MORNING, 'admin@gmail.com', 'users').users.find(u => u.email === 'a@gmail.com');
  assert.strictEqual(a.pos, 'พยาบาล PN');
  throwsCode(() => C.handle(s, MORNING, 'b@gmail.com', 'setUser', { email: 'a@gmail.com', pos: 'x' }), 'forbidden');
});
test('rights are assigned by Admin: no automatic staff, custom rights with chosen abilities', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', rights: ['quality'] });
  throwsCode(() => C.handle(s, MORNING, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M1' }), 'forbidden');
  assert.strictEqual(C.handle(s, MORNING, 'a@gmail.com', 'me').user.check, false);
  const c = C.handle(s, MORNING, 'admin@gmail.com', 'me').config;
  c.rightDefs.push({ id: 'r1', n: 'ผู้ตรวจยา', can: ['check', 'report', 'zzz'] });
  c.rightDefs = c.rightDefs.filter(x => x.id !== 'admin').concat([{ id: 'admin', n: 'ผู้ดูแล', can: [] }]);
  const cfg = C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: c }).config;
  assert.deepStrictEqual(cfg.rightDefs.find(x => x.id === 'r1').can, ['check', 'report']);
  assert.deepStrictEqual(cfg.rightDefs.find(x => x.id === 'admin').can, ['admin']); // Admin right can't be weakened
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', rights: ['r1'] });
  const a = C.handle(s, MORNING, 'a@gmail.com', 'me').user; assert.strictEqual(a.check, true); assert.strictEqual(a.perm, 1);
  C.handle(s, MORNING, 'a@gmail.com', 'claim', { date: '2026-12-06', shift: 'D', role: 'M1' });
});
test('old position names move to the new list; งานคุณภาพ opens reports first', () => {
  const s = withStaff();
  C.handle(s, MORNING, 'admin@gmail.com', 'setUser', { email: 'a@gmail.com', pos: 'พยาบาลวิชาชีพ', rights: ['staff', 'quality'] });
  const old = C.defaultConfig(); old.positions = ['พยาบาลวิชาชีพ', 'พยาบาลเทคนิค', 'Paramedic', 'AEMT', 'ผู้ช่วยเหลือคนไข้']; old.rightDefs.forEach(x => delete x.home);
  s.setProp('config', JSON.stringify(old));
  assert.deepStrictEqual(C.handle(s, MORNING, 'admin@gmail.com', 'me').config.positions, ['แพทย์', 'พยาบาล', 'เจ้าหน้าที่เก็บข้อมูล']);
  assert.strictEqual(C.handle(s, MORNING, 'admin@gmail.com', 'users').users.find(u => u.email === 'a@gmail.com').pos, 'พยาบาล');
  assert.strictEqual(C.handle(s, MORNING, 'a@gmail.com', 'me').user.home, 'report');
  assert.strictEqual(C.handle(s, MORNING, 'b@gmail.com', 'me').user.home, '');
  const c = C.handle(s, MORNING, 'admin@gmail.com', 'me').config; c.rightDefs.find(x => x.id === 'quality').home = '';
  C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: c });
  assert.strictEqual(C.handle(s, MORNING, 'a@gmail.com', 'me').user.home, ''); // Admin turned it off and it stays off
});
test('KPI targets saved; report covers up to a year and trims long-range payloads', () => {
  const s = withStaff(); const c = C.handle(s, MORNING, 'admin@gmail.com', 'me').config;
  c.kpi[0] = [c.kpi[0][0], 'f', '90']; c.kpi[1] = [c.kpi[1][0], 'f', 'x'];
  const r = C.handle(s, MORNING, 'admin@gmail.com', 'saveConfig', { config: c }).config;
  assert.deepStrictEqual(r.kpi[0].slice(1), ['f', 90]); assert.strictEqual(r.kpi[1].length, 2);
  C.handle(s, MORNING, 'b@gmail.com', 'submit', { date: '2026-12-06', shift: 'D', role: 'M1', type: 'M1', payload: { chk: { a: 'y', b: 'n', c: 'y' }, note: { a: 'x', b: 'ชำรุด' } } });
  const y = C.handle(s, MORNING, 'admin@gmail.com', 'report', { from: '2026-01-01', to: '2026-12-06' });
  assert.strictEqual(y.from, '2026-01-01'); const m = y.records.find(x => x.type === 'M1');
  assert.deepStrictEqual(m.p.chk, { b: 'n' }); assert.strictEqual(m.p.yc, 2); assert.deepStrictEqual(m.p.note, { b: 'ชำรุด' });
  const w = C.handle(s, MORNING, 'admin@gmail.com', 'report', { from: '2026-12-01', to: '2026-12-06' });
  assert.strictEqual(w.records.find(x => x.type === 'M1').p.chk.a, 'y'); // short ranges keep everything
});
console.log(`\n${pass} passed`);
