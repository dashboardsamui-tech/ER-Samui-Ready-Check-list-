/**
 * ER Ready — Apps Script backend (web app).
 * Files in this Apps Script project: Code.gs (this file) + Core.gs (copy of core.js).
 * Script properties to set (Project Settings > Script properties):
 *   GOOGLE_CLIENT_ID  OAuth Web client ID used by the sign-in button
 *   ADMIN_EMAIL       Gmail of the first Admin (used once by setup())
 * SESSION_SECRET is created automatically by setup().
 * Deploy > New deployment > Web app: Execute as "Me", Who has access "Anyone".
 */

var SESSION_HOURS_PENDING = 1;   // session length before a user is approved / before picking a shift
var SESSION_HOURS_MAX = 10;      // hard cap

// Run once from the editor (select "setup" > Run). Creates the sheets and the first Admin.
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(ErCore.HEADERS).forEach(function (t) {
    var sh = ss.getSheetByName(t) || ss.insertSheet(t);
    if (sh.getLastRow() === 0) { sh.appendRow(ErCore.HEADERS[t]); sh.setFrozenRows(1); }
    sh.getRange(1, 1, sh.getMaxRows(), ErCore.HEADERS[t].length).setNumberFormat('@'); // keep dates/ids as plain text
  });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SESSION_SECRET')) props.setProperty('SESSION_SECRET', Utilities.getUuid() + Utilities.getUuid());
  var store = sheetStore();
  ErCore.setup(store, { now: new Date() }, props.getProperty('ADMIN_EMAIL'));
  store.flush();
  Logger.log('ตั้งค่าเสร็จแล้ว Admin: ' + props.getProperty('ADMIN_EMAIL'));
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, app: 'ER Ready', time: new Date().toISOString() }))
    .setMimeType(ContentService.MimeType.JSON);
}

// The web app sends POST with Content-Type text/plain (avoids CORS preflight). Body: {action, data, session?, idToken?}
function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData && e.postData.contents || '{}');
    out = { ok: true, result: route(req) };
  } catch (err) {
    out = { ok: false, code: err.code || 'error', message: err.code ? err.message : 'เกิดข้อผิดพลาดที่ระบบหลังบ้าน' };
    if (!err.code) console.error(err && err.stack || err);
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route(req) {
  var now = new Date(), action = String(req.action || '');
  var email;
  if (action === 'login') {
    email = verifyGoogleToken(req.idToken);
    // read-only: no lock needed, so sign-in never waits behind someone else's save
    var me = ErCore.handle(sheetStore(), { now: now }, email, 'me', {});
    var hours = me.user && me.user.status === 'active' ? SESSION_HOURS_MAX : SESSION_HOURS_PENDING;
    me.session = signSession(email, now.getTime() + hours * 3600000);
    return me;
  }
  var auth = verifySession(req.session);         // {e: signed-in Gmail, as: person picked on a shared ward account}
  email = auth.as || auth.e;
  var ctx = { now: now, via: auth.as ? auth.e : null };
  var writes = { users: 1, register: 1, claim: 1, submit: 1, setUser: 1, addUser: 1, deleteUser: 1, saveConfig: 1, actAs: 1 };
  var lock = null;
  if (writes[action]) { lock = LockService.getScriptLock(); lock.waitLock(20000); }
  try {
    var store = sheetStore();
    var res = ErCore.handle(store, ctx, email, action, req.data || {});
    store.flush();
    if (action === 'claim' && res.sessionExp) res.session = signSession(auth.e, Math.min(res.sessionExp, now.getTime() + SESSION_HOURS_MAX * 3600000), auth.as);
    if (action === 'register') res.session = signSession(auth.e, now.getTime() + SESSION_HOURS_PENDING * 3600000);
    if (action === 'actAs') res.session = signSession(auth.e, now.getTime() + SESSION_HOURS_MAX * 3600000, res.as);
    return res;
  } finally { if (lock) lock.releaseLock(); }
}

// ---------- auth ----------
function verifyGoogleToken(idToken) {
  if (!idToken) throw codeErr('no_auth', 'กรุณาเข้าสู่ระบบด้วย Google');
  var cache = CacheService.getScriptCache(), key = 'tok_' + hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken)).slice(0, 40);
  var hit = cache.get(key); if (hit) return hit;
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw codeErr('no_auth', 'ยืนยันตัวตนกับ Google ไม่สำเร็จ ลองใหม่อีกครั้ง');
  var info = JSON.parse(r.getContentText());
  var clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  if (!clientId || info.aud !== clientId) throw codeErr('no_auth', 'Client ID ไม่ตรงกับที่ตั้งไว้');
  if (String(info.email_verified) !== 'true') throw codeErr('no_auth', 'อีเมลนี้ยังไม่ได้ยืนยันกับ Google');
  if (+info.exp * 1000 < Date.now()) throw codeErr('no_auth', 'การเข้าสู่ระบบหมดอายุ');
  var email = String(info.email).toLowerCase();
  cache.put(key, email, 600);
  return email;
}
function signSession(email, exp, as) {
  var o = { e: email, x: exp }; if (as) o.as = as;
  var body = Utilities.base64EncodeWebSafe(JSON.stringify(o));
  return body + '.' + mac(body);
}
function verifySession(tok) {
  if (!tok || tok.indexOf('.') < 0) throw codeErr('no_auth', 'กรุณาเข้าสู่ระบบ');
  var p = tok.split('.');
  if (mac(p[0]) !== p[1]) throw codeErr('no_auth', 'กรุณาเข้าสู่ระบบใหม่');
  var s = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0])).getDataAsString());
  if (Date.now() > s.x) throw codeErr('expired', 'หมดเวรแล้ว ระบบออกจากระบบให้อัตโนมัติ');
  return { e: s.e, as: s.as || null };
}
function mac(body) {
  var secret = PropertiesService.getScriptProperties().getProperty('SESSION_SECRET');
  if (!secret) throw codeErr('not_setup', 'ยังไม่ได้รัน setup()');
  return hex(Utilities.computeHmacSha256Signature(body, secret)).slice(0, 43);
}
function hex(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function codeErr(code, msg) { var e = new Error(msg); e.code = code; return e; }

// ---------- sheet store (reads each sheet once per request, writes immediately) ----------
function sheetStore() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), cache = {}, props = PropertiesService.getScriptProperties();
  function sheet(t) { var s = ss.getSheetByName(t); if (!s) throw codeErr('not_setup', 'ไม่พบชีต ' + t + ' กรุณารัน setup()'); return s; }
  function cols(t) { return ErCore.HEADERS[t].length; }
  return {
    rows: function (t) {
      if (cache[t]) return cache[t];
      var s = sheet(t), n = s.getLastRow() - 1;
      cache[t] = n > 0 ? s.getRange(2, 1, n, cols(t)).getValues().map(function (r) { return r.map(cell); }) : [];
      return cache[t];
    },
    append: function (t, row) { sheet(t).appendRow(row); if (cache[t]) cache[t].push(row); },
    setRow: function (t, i, row) { sheet(t).getRange(i + 2, 1, 1, row.length).setValues([row]); if (cache[t]) cache[t][i] = row; },
    removeRow: function (t, i) { sheet(t).deleteRow(i + 2); if (cache[t]) cache[t].splice(i, 1); },
    getProp: function (k) { var r = this.rows('Config'); for (var i = 0; i < r.length; i++) if (r[i][0] === k) return r[i][1]; return null; },
    setProp: function (k, v) { var r = this.rows('Config'); for (var i = 0; i < r.length; i++) if (r[i][0] === k) return this.setRow('Config', i, [k, v]); this.append('Config', [k, v]); },
    flush: function () { SpreadsheetApp.flush(); }
  };
}
// Sheets turns "2026-12-06" into a Date; give the core plain strings back.
function cell(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Bangkok', 'yyyy-MM-dd');
  return v;
}
