/**
 * SiteSpark — Google Apps Script bridge (Sheets ledger + Gmail + Drive snapshot + daily trigger)
 *
 * Setup (5 minutes, see README "Google Sheet & email"):
 *  1. Create a Google Sheet named "SiteSpark Ledger". Extensions → Apps Script. Paste this file.
 *  2. Project Settings → Script properties:
 *       SECRET        = same value as SHEETS_SECRET on the server
 *       DASHBOARD_URL = https://<your-app>.onrender.com   (public URL of the dashboard)
 *       CRON_SECRET   = same value as CRON_SECRET on the server
 *  3. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → copy the /exec URL
 *     into SHEETS_WEBHOOK_URL on the server.
 *  4. Run `installDailyTrigger` once (authorise Gmail/Sheets/Drive) → the daily report fires every day at 19:00.
 */
const LEDGER = 'Ledger';
const SNAPSHOT_FILE = 'sitespark-snapshot.json';

function props_() { return PropertiesService.getScriptProperties(); }
function out_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!body.secret || body.secret !== props_().getProperty('SECRET')) return out_({ ok: false, error: 'bad secret' });
    switch (body.action) {
      case 'upsertTasks': return out_(upsertTasks_(body.columns, body.rows));
      case 'listTasks': return out_(listTasks_());
      case 'sendEmail': return out_(sendEmail_(body));
      case 'saveSnapshot': return out_(saveSnapshot_(body.data));
      case 'loadSnapshot': return out_(loadSnapshot_());
      default: return out_({ ok: false, error: 'unknown action ' + body.action });
    }
  } catch (err) { return out_({ ok: false, error: String(err) }); }
}

function doGet() { return out_({ ok: true, service: 'SiteSpark ledger bridge', sheet: SpreadsheetApp.getActive().getUrl() }); }

function sheet_(columns) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(LEDGER);
  if (!sh) sh = ss.insertSheet(LEDGER);
  if (sh.getLastRow() === 0 && columns) {
    sh.appendRow(columns);
    sh.getRange(1, 1, 1, columns.length).setFontWeight('bold').setBackground('#6d5efc').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

function upsertTasks_(columns, rows) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet_(columns);
    const last = sh.getLastRow();
    const ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0])) : [];
    rows.forEach(row => {
      const i = ids.indexOf(String(row[0]));
      if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
      else { sh.appendRow(row); ids.push(String(row[0])); }
    });
    colourStatus_(sh, columns.indexOf('Status') + 1);
    return { ok: true, count: rows.length };
  } finally { lock.releaseLock(); }
}

function colourStatus_(sh, col) {
  if (col < 1 || sh.getLastRow() < 2) return;
  const range = sh.getRange(2, col, sh.getLastRow() - 1, 1);
  const rules = [['Completed', '#dcfce7'], ['In Progress', '#dbeafe'], ['Blocked', '#fee2e2'], ['Queued', '#f1f5f9']]
    .map(([t, c]) => SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(t).setBackground(c).setRanges([range]).build());
  sh.setConditionalFormatRules(rules);
}

function listTasks_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(LEDGER);
  if (!sh || sh.getLastRow() < 2) return { ok: true, rows: [] };
  return { ok: true, rows: sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues() };
}

function sendEmail_(b) {
  const opts = { htmlBody: b.html || undefined, name: 'SiteSpark AI Agency' };
  if (b.replyTo) opts.replyTo = b.replyTo;
  GmailApp.sendEmail(b.to, b.subject, b.text || 'See HTML version', opts);
  return { ok: true, remainingQuota: MailApp.getRemainingDailyQuota() };
}

function snapshotFile_() {
  const it = DriveApp.getFilesByName(SNAPSHOT_FILE);
  return it.hasNext() ? it.next() : null;
}
function saveSnapshot_(data) {
  const f = snapshotFile_();
  if (f) f.setContent(data); else DriveApp.createFile(SNAPSHOT_FILE, data, 'application/json');
  return { ok: true };
}
function loadSnapshot_() { const f = snapshotFile_(); return { ok: true, data: f ? f.getBlob().getDataAsString() : null }; }

/** Daily trigger: asks the server's Project Manager to compile & email the daily status report. */
function dailyReport() {
  const url = props_().getProperty('DASHBOARD_URL') + '/api/cron/daily?key=' + encodeURIComponent(props_().getProperty('CRON_SECRET'));
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  console.log('daily report trigger', r.getResponseCode(), r.getContentText());
}
/** Every 10 minutes: wakes a sleeping free-tier server and runs its scheduler. */
function keepAlive() {
  const url = props_().getProperty('DASHBOARD_URL') + '/api/cron/tick?key=' + encodeURIComponent(props_().getProperty('CRON_SECRET'));
  UrlFetchApp.fetch(url, { muteHttpExceptions: true });
}
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyReport').timeBased().everyDays(1).atHour(19).inTimezone('Asia/Tashkent').create();
  ScriptApp.newTrigger('keepAlive').timeBased().everyMinutes(10).create();
  sheet_(['Task ID', 'Timestamp', 'Assigned By', 'Agent Name', 'Task Description', 'Priority', 'Status', 'Output / Result Link', 'Completion Time', 'Title', 'Deadline', 'Blocked Reason', 'Duration (min)']);
}
