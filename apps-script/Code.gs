/**
 * CAPeX poster & flash-slide upload – Google Apps Script backend.
 *
 * Saves uploads in your Google Drive and logs each one in a sheet:
 *   CAPeX poster submissions 2026/
 *     Posters/        Hansen_Soren_poster.pdf ...
 *     Flash slides/   Hansen_Soren_flash.pdf ...
 *     Submission log  (time, first name, last name, kind, saved as, original file name, link)
 *
 * Setup: paste this file into a new Apps Script project, run setup() once, then
 * Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 * There is no deadline check: uploads are accepted until you stop the web app.
 */

const PROPS = PropertiesService.getScriptProperties();
const MAX_MB = { poster: 25, flash: 15 };

/** Run once from the editor. Creates the folders and the log sheet. */
function setup() {
  if (PROPS.getProperty('SHEET_ID')) {
    Logger.log('Already set up: ' + DriveApp.getFolderById(PROPS.getProperty('ROOT_ID')).getUrl());
    return;
  }
  const root = DriveApp.createFolder('CAPeX poster submissions 2026');
  const posters = root.createFolder('Posters');
  const flash = root.createFolder('Flash slides');
  const ss = SpreadsheetApp.create('Submission log');
  DriveApp.getFileById(ss.getId()).moveTo(root);
  const sh = ss.getSheets()[0];
  sh.setName('Log');
  sh.appendRow(['Time', 'First name', 'Last name', 'Kind', 'Saved as', 'Original file name', 'Link']);
  sh.setFrozenRows(1);
  sh.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
  PROPS.setProperties({ ROOT_ID: root.getId(), POSTERS_ID: posters.getId(), FLASH_ID: flash.getId(), SHEET_ID: ss.getId() });
  Logger.log('Folder: ' + root.getUrl());
}

/** One file per request. */
function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const d = JSON.parse(e.postData.contents);
    const first = clean(d.first, 80), last = clean(d.last, 80);
    if (!safe(first) || !safe(last)) return out({ ok: false, error: 'Please write your first and last name.' });
    const kind = d.kind === 'poster' || d.kind === 'flash' ? d.kind : null;
    if (!kind) return out({ ok: false, error: 'Unknown file type.' });
    const bytes = Utilities.base64Decode(String(d.data || ''));
    if (!bytes.length) return out({ ok: false, error: 'The file is empty.' });
    if (bytes.length > MAX_MB[kind] * 1024 * 1024) return out({ ok: false, error: 'The file is larger than ' + MAX_MB[kind] + ' MB.' });
    // Every PDF starts with "%PDF".
    if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== '%PDF') {
      return out({ ok: false, error: (kind === 'poster' ? 'The poster' : 'The flash slide') + ' must be a PDF.' });
    }

    const name = safe(last) + '_' + safe(first) + '_' + kind + '.pdf';
    const folder = DriveApp.getFolderById(PROPS.getProperty(kind === 'poster' ? 'POSTERS_ID' : 'FLASH_ID'));

    lock.waitLock(30000);
    locked = true;
    // A new upload replaces the earlier file with the same name (old file goes to Drive trash).
    const it = folder.getFilesByName(name);
    while (it.hasNext()) it.next().setTrashed(true);
    const file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', name));
    SpreadsheetApp.openById(PROPS.getProperty('SHEET_ID')).getSheetByName('Log').appendRow([
      new Date(), first, last, kind, name, clean(d.originalName, 200), file.getUrl()
    ]);
    return out({ ok: true, filename: name });
  } catch (err) {
    return out({ ok: false, error: 'Upload failed: ' + err.message });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean(s, n) {
  // Text only; a leading = + - @ is escaped so the log sheet never treats input as a formula.
  s = String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function safe(s) {
  return String(s).replace(/^'/, '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ø/g, 'o').replace(/Ø/g, 'O').replace(/æ/g, 'ae').replace(/Æ/g, 'Ae').replace(/å/g, 'a').replace(/Å/g, 'A')
    .replace(/[^A-Za-z0-9 -]/g, '').trim().replace(/\s+/g, '-');
}
