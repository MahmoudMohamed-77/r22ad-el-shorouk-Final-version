import {
  BROKER_SHEET_NAME,
  DEAL_COMMISSION_NOTE,
  MAIN_SHEET_HEADERS,
  MAIN_SHEET_NAME,
  OWNER_SHEET_NAME,
  ROLE_SHEET_HEADERS,
  SALES_LANDING_HEADERS,
  SALES_LANDING_SHEET_NAME,
  SALES_TEAM,
  UNIT_CODE_PREFIXES,
} from '../services/googleSheets';

export function generateAppsScriptCodeGs(salesFormUrls: Record<string, string> = {}): string {
  const salesRosterLiteral = JSON.stringify(SALES_TEAM, null, 2);
  const unitPrefixesLiteral = JSON.stringify(UNIT_CODE_PREFIXES, null, 2);
  const normalizedForms: Record<string, string> = {};
  for (const member of SALES_TEAM) {
    normalizedForms[member.name] = (salesFormUrls[member.name] || '').trim();
  }
  const defaultFormsLiteral = JSON.stringify(normalizedForms, null, 2);
  const mainHeadersLiteral = JSON.stringify(MAIN_SHEET_HEADERS);
  const roleHeadersLiteral = JSON.stringify(ROLE_SHEET_HEADERS);
  const salesLandingHeadersLiteral = JSON.stringify(SALES_LANDING_HEADERS);

  return `/**
 * Shorouk_Data - Google Apps Script Web App & Sheet Automation
 * 1) Sales Login with salted SHA-256 passwords stored in ScriptProperties (no hardcoded passwords).
 * 2) Displays ALL columns from "${MAIN_SHEET_NAME}" dynamically inside Index.html + Edit/Complete modal.
 * 3) Sales Range Numbers + Top Deal Category Prefixes (من النوع) -> generates unique Unit Codes (e.g. FA100501).
 * 4) Owner / Broker classification -> appends to "Owner" or "Broker" & removes unit from viewer.
 * 5) Done button -> appends to "Sales Landing" with "${DEAL_COMMISSION_NOTE}", removes unit from viewer,
 *    and fills/submits the 33-section Google Form (via FormApp for /edit OR FB_PUBLIC_LOAD_DATA_ for /viewform & forms.gle).
 */

var MAIN_SHEET_NAME = '${MAIN_SHEET_NAME}';
var OWNER_SHEET_NAME = '${OWNER_SHEET_NAME}';
var BROKER_SHEET_NAME = '${BROKER_SHEET_NAME}';
var SALES_LANDING_SHEET_NAME = '${SALES_LANDING_SHEET_NAME}';
var COMMISSION_NOTE = '${DEAL_COMMISSION_NOTE}';
var AUTH_PROP_KEY = 'SHOROUK_SALES_AUTH_HASHES_V1';
var FORMS_PROP_KEY = 'SHOROUK_SALES_FORMS_V1';
var RANGES_PROP_KEY = 'SHOROUK_SALES_RANGES_V1';

var SALES_TEAM = ${salesRosterLiteral};
var UNIT_CODE_PREFIXES = ${unitPrefixesLiteral};
var DEFAULT_SALES_FORMS = ${defaultFormsLiteral};

var MAIN_HEADERS = ${mainHeadersLiteral};
var ROLE_HEADERS = ${roleHeadersLiteral};
var SALES_LANDING_HEADERS = ${salesLandingHeadersLiteral};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Shorouk_Data | لوحة متابعة السيلز')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function getSalesRoster() {
  return SALES_TEAM;
}

function isPasswordsInitialized() {
  var raw = PropertiesService.getScriptProperties().getProperty(AUTH_PROP_KEY);
  if (!raw) return false;
  try {
    var parsed = JSON.parse(raw);
    return Object.keys(parsed).length >= SALES_TEAM.length;
  } catch (e) {
    return false;
  }
}

function hashPassword_(password, salt) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + String(password),
    Utilities.Charset.UTF_8
  );
  return bytes.map(function(b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function constantTimeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getFormMapInternal_() {
  var result = {};
  for (var i = 0; i < SALES_TEAM.length; i++) {
    var name = SALES_TEAM[i].name;
    result[name] = DEFAULT_SALES_FORMS[name] || '';
  }
  var raw = PropertiesService.getScriptProperties().getProperty(FORMS_PROP_KEY);
  if (raw) {
    try {
      var saved = JSON.parse(raw);
      for (var k in saved) {
        if (Object.prototype.hasOwnProperty.call(saved, k) && typeof saved[k] === 'string' && saved[k].trim()) {
          result[k] = saved[k].trim();
        }
      }
    } catch (e) {
      // Ignore malformed stored forms JSON
    }
  }
  return result;
}

function validateFormUrl_(url) {
  var s = String(url || '').trim();
  if (!s) return '';
  if (!/^https:\\/\\/(docs\\.google\\.com\\/forms\\/|forms\\.gle\\/)/i.test(s)) {
    throw new Error('رابط Google Form يجب أن يبدأ بـ https://docs.google.com/forms/ أو https://forms.gle/');
  }
  return s;
}

/**
 * First-run password + optional Google Form URL initialization from Index.html setup screen.
 * Refuses to overwrite passwords once initialized (use changeMyPassword or resetAllPasswordsFromEditor).
 */
function initializeSalesPasswords(passwordMap, formUrlMap) {
  if (isPasswordsInitialized()) {
    throw new Error('كلمات المرور مفعّلة بالفعل. استخدم شاشة تسجيل الدخول أو تغيير كلمة المرور.');
  }
  var authStore = {};
  var formsStore = getFormMapInternal_();

  for (var i = 0; i < SALES_TEAM.length; i++) {
    var member = SALES_TEAM[i];
    var pwd = passwordMap && passwordMap[member.name] ? String(passwordMap[member.name]).trim() : '';
    if (pwd.length < 4) {
      throw new Error('يجب إدخال كلمة مرور لا تقل عن 4 أحرف لكل عضو سيلز (' + member.name + ').');
    }
    var salt = Utilities.getUuid();
    authStore[member.name] = {
      salt: salt,
      hash: hashPassword_(pwd, salt),
      phone: member.phone
    };
    if (formUrlMap && typeof formUrlMap[member.name] === 'string' && formUrlMap[member.name].trim()) {
      formsStore[member.name] = validateFormUrl_(formUrlMap[member.name]);
    }
  }
  PropertiesService.getScriptProperties().setProperty(AUTH_PROP_KEY, JSON.stringify(authStore));
  PropertiesService.getScriptProperties().setProperty(FORMS_PROP_KEY, JSON.stringify(formsStore));
  return { ok: true };
}

/**
 * Helper to reset passwords manually from the Apps Script Editor if needed.
 */
function resetAllPasswordsFromEditor() {
  PropertiesService.getScriptProperties().deleteProperty(AUTH_PROP_KEY);
}

function getSalesForms(token) {
  requireSession_(token);
  return getFormMapInternal_();
}

function saveSalesForms(token, formUrlMap) {
  requireSession_(token);
  var formsStore = getFormMapInternal_();
  for (var i = 0; i < SALES_TEAM.length; i++) {
    var name = SALES_TEAM[i].name;
    if (formUrlMap && Object.prototype.hasOwnProperty.call(formUrlMap, name)) {
      formsStore[name] = validateFormUrl_(formUrlMap[name]);
    }
  }
  PropertiesService.getScriptProperties().setProperty(FORMS_PROP_KEY, JSON.stringify(formsStore));
  return formsStore;
}

function getSalesRangesInternal_() {
  var result = {};
  for (var i = 0; i < SALES_TEAM.length; i++) {
    var m = SALES_TEAM[i];
    var f = Number(m.rangeFrom) || 1;
    var t = Number(m.rangeTo) || (f + 49);
    result[m.name] = { from: f, to: t, next: f };
  }
  var raw = PropertiesService.getScriptProperties().getProperty(RANGES_PROP_KEY);
  if (raw) {
    try {
      var saved = JSON.parse(raw);
      for (var k in saved) {
        if (Object.prototype.hasOwnProperty.call(saved, k) && saved[k] && typeof saved[k] === 'object') {
          var sf = Number(saved[k].from);
          var st = Number(saved[k].to);
          var sn = Number(saved[k].next);
          if (!isNaN(sf) && !isNaN(st) && sf > 0 && st >= sf) {
            result[k] = {
              from: Math.floor(sf),
              to: Math.floor(st),
              next: (!isNaN(sn) && sn >= sf) ? Math.floor(sn) : Math.floor(sf)
            };
          }
        }
      }
    } catch (e) {
      // Ignore malformed ranges JSON
    }
  }
  return result;
}

function getSalesRanges(token) {
  requireSession_(token);
  return getSalesRangesInternal_();
}

function saveSalesRanges(token, rangeMap) {
  requireSession_(token);
  var current = getSalesRangesInternal_();
  for (var i = 0; i < SALES_TEAM.length; i++) {
    var name = SALES_TEAM[i].name;
    if (rangeMap && Object.prototype.hasOwnProperty.call(rangeMap, name) && rangeMap[name]) {
      var item = rangeMap[name];
      var f = Math.floor(Number(item.from));
      var t = Math.floor(Number(item.to));
      var n = Math.floor(Number(item.next));
      if (isNaN(f) || isNaN(t) || f < 1 || t < f) {
        throw new Error('نطاق الأرقام غير صالح لـ ' + name + ' (يجب أن يكون من <= إلى وأكبر من صفر).');
      }
      if (isNaN(n) || n < f) n = f;
      current[name] = { from: f, to: t, next: n };
    }
  }
  PropertiesService.getScriptProperties().setProperty(RANGES_PROP_KEY, JSON.stringify(current));
  return current;
}

function peekNextSalesNumber_(salesName) {
  var ranges = getSalesRangesInternal_();
  return ranges[salesName] || { from: 1, to: 50, next: 1 };
}

function allocateNextSalesNumber_(salesName) {
  var ranges = getSalesRangesInternal_();
  var r = ranges[salesName] || { from: 1, to: 50, next: 1 };
  var assigned = r.next;
  r.next = assigned + 1;
  ranges[salesName] = r;
  PropertiesService.getScriptProperties().setProperty(RANGES_PROP_KEY, JSON.stringify(ranges));
  return { assigned: assigned, range: r };
}

function getPrefixRuleByCode_(code) {
  var target = String(code || '').trim().toUpperCase();
  for (var i = 0; i < UNIT_CODE_PREFIXES.length; i++) {
    if (UNIT_CODE_PREFIXES[i].code.toUpperCase() === target) {
      return UNIT_CODE_PREFIXES[i];
    }
  }
  return null;
}

function formatUnitCode_(prefixCode, seqNumber) {
  var rule = getPrefixRuleByCode_(prefixCode);
  var seq = Math.max(0, Math.floor(Number(seqNumber) || 0));
  if (rule) {
    return String(rule.alpha || '') + String(Number(rule.base || 100000) + seq);
  }
  var m = String(prefixCode || '').trim().match(/^([A-Za-z]*)(\\d+)$/);
  if (m) {
    return m[1].toUpperCase() + String(Number(m[2]) + seq);
  }
  return String(100000 + seq);
}

function loginSales(salesName, password) {
  var raw = PropertiesService.getScriptProperties().getProperty(AUTH_PROP_KEY);
  if (!raw) {
    throw new Error('لم يتم تهيئة كلمات المرور بعد.');
  }
  var authStore = JSON.parse(raw);
  var record = authStore[salesName];
  if (!record) {
    throw new Error('اسم السيلز غير موجود في القائمة.');
  }
  var candidateHash = hashPassword_(String(password || ''), record.salt);
  if (!constantTimeEquals_(candidateHash, record.hash)) {
    throw new Error('كلمة المرور غير صحيحة.');
  }

  var token = Utilities.getUuid();
  var formsMap = getFormMapInternal_();
  var myRange = peekNextSalesNumber_(salesName);
  var sessionObj = {
    name: salesName,
    phone: record.phone || ''
  };
  CacheService.getScriptCache().put('SESSION_' + token, JSON.stringify(sessionObj), 21600);
  return {
    token: token,
    salesName: sessionObj.name,
    salesPhone: sessionObj.phone,
    formUrl: formsMap[salesName] || '',
    range: myRange
  };
}

function changeMyPassword(token, currentPassword, newPassword) {
  var session = requireSession_(token);
  if (!newPassword || String(newPassword).trim().length < 4) {
    throw new Error('كلمة المرور الجديدة يجب أن لا تقل عن 4 أحرف.');
  }
  var raw = PropertiesService.getScriptProperties().getProperty(AUTH_PROP_KEY);
  var authStore = JSON.parse(raw);
  var record = authStore[session.name];
  var currentHash = hashPassword_(String(currentPassword || ''), record.salt);
  if (!constantTimeEquals_(currentHash, record.hash)) {
    throw new Error('كلمة المرور الحالية غير صحيحة.');
  }
  var nextSalt = Utilities.getUuid();
  authStore[session.name] = {
    salt: nextSalt,
    hash: hashPassword_(String(newPassword).trim(), nextSalt),
    phone: record.phone || ''
  };
  PropertiesService.getScriptProperties().setProperty(AUTH_PROP_KEY, JSON.stringify(authStore));
  return { ok: true };
}

function requireSession_(token) {
  if (!token) throw new Error('انتهت الجلسة، يرجى تسجيل الدخول مرة أخرى.');
  var raw = CacheService.getScriptCache().get('SESSION_' + token);
  if (!raw) throw new Error('انتهت الجلسة، يرجى تسجيل الدخول مرة أخرى.');
  return JSON.parse(raw);
}

function ensureSheetWithHeaders_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.setRightToLeft(true);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    var existingHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    for (var i = 0; i < headers.length; i++) {
      if (existingHeaders.indexOf(headers[i]) === -1) {
        sheet.getRange(1, sheet.getLastColumn() + 1).setValue(headers[i]);
        existingHeaders.push(headers[i]);
      }
    }
  }
  return sheet;
}

function getHeaderIndexMap_(sheet) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var map = {};
  for (var i = 0; i < headers.length; i++) {
    map[String(headers[i]).trim()] = i;
  }
  return map;
}

function cellVal_(row, map, headerName) {
  var idx = map[headerName];
  return idx !== undefined && idx < row.length ? String(row[idx] || '') : '';
}

function formatPhoneText_(phone) {
  var s = String(phone || '').trim();
  if (/^0\\d{6,}$/.test(s)) return "'" + s;
  return s;
}

function getPhoneVal_(row, map) {
  return cellVal_(row, map, 'رقم التواصل') || cellVal_(row, map, 'رقم التليفون') || cellVal_(row, map, 'التليفون');
}

function getDashboardUnits(token) {
  requireSession_(token);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var mainSheet = ensureSheetWithHeaders_(ss, MAIN_SHEET_NAME, MAIN_HEADERS);
  var lastCol = mainSheet.getLastColumn();
  var rawHeaders = mainSheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var headers = rawHeaders.map(function(h) { return String(h || '').trim(); });

  var lastRow = mainSheet.getLastRow();
  if (lastRow < 2) {
    return { headers: headers, units: [] };
  }

  var map = getHeaderIndexMap_(mainSheet);
  var values = mainSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var units = [];

  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    var hasAnyValue = false;
    var cells = [];
    for (var c = 0; c < headers.length; c++) {
      var valStr = c < row.length && row[c] !== null && row[c] !== undefined ? String(row[c]) : '';
      if (valStr.trim() !== '') hasAnyValue = true;
      cells.push(valStr);
    }
    if (!hasAnyValue) continue;

    var classification = cellVal_(row, map, 'التصنيف (Owner/Broker)').trim();
    var doneBySales = cellVal_(row, map, 'تم بواسطة السيلز').trim();

    // Remove any unit already classified as Owner/Broker or marked Done from Index.html viewer
    if (classification !== '' || doneBySales !== '') {
      continue;
    }

    units.push({
      rowNumber: r + 2,
      id: cellVal_(row, map, 'ID') || ('ROW_' + (r + 2)),
      classification: '',
      doneBySales: '',
      doneAt: cellVal_(row, map, 'تاريخ الإغلاق'),
      notes: cellVal_(row, map, 'ملحوظات'),
      cells: cells
    });
  }

  return {
    headers: headers,
    units: units.reverse()
  };
}

function rowExistsInSheet_(sheet, unitId, phone) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  var vals = sheet.getRange(2, 1, lastRow - 1, Math.min(2, sheet.getLastColumn())).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (unitId && String(vals[i][0]).trim() === String(unitId).trim()) return true;
    if (phone && vals[i].length > 1 && String(vals[i][1]).trim() === String(phone).trim() && String(vals[i][0]).trim() === String(unitId).trim()) {
      return true;
    }
  }
  return false;
}

function findTargetRowIndex_(mainSheet, map, rowNumber, unitId) {
  var lastRow = mainSheet.getLastRow();
  var lastCol = mainSheet.getLastColumn();
  if (rowNumber >= 2 && rowNumber <= lastRow) {
    var candidate = mainSheet.getRange(rowNumber, 1, 1, lastCol).getValues()[0];
    var candidateId = cellVal_(candidate, map, 'ID') || ('ROW_' + rowNumber);
    if (!unitId || candidateId === unitId) {
      return { rowNumber: rowNumber, row: candidate };
    }
  }
  if (unitId && map['ID'] !== undefined && lastRow >= 2) {
    var allVals = mainSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    for (var i = 0; i < allVals.length; i++) {
      if (cellVal_(allVals[i], map, 'ID') === unitId) {
        return { rowNumber: i + 2, row: allVals[i] };
      }
    }
  }
  throw new Error('لم يتم العثور على الوحدة في الشيت، سيتم تحديث القائمة.');
}

var READ_ONLY_HEADERS = {
  'ID': true,
  'تاريخ التجميع': true,
  'المصدر': true,
  'رابط الإعلان': true,
  'التصنيف (Owner/Broker)': true,
  'تم بواسطة السيلز': true,
  'تاريخ الإغلاق': true
};

function applyRowEdits_(mainSheet, map, headers, rowNumber, row, updatesByHeader) {
  var nextRowValues = [];
  var displayCells = [];
  for (var i = 0; i < headers.length; i++) {
    var existing = i < row.length && row[i] !== null && row[i] !== undefined ? row[i] : '';
    var headerName = headers[i];
    if (headerName === 'رقم التواصل' || headerName === 'رقم التليفون' || headerName === 'التليفون') {
      var cleanExistingPhone = String(existing).replace(/^'/, '');
      nextRowValues.push(formatPhoneText_(cleanExistingPhone));
      displayCells.push(cleanExistingPhone);
    } else {
      nextRowValues.push(existing);
      displayCells.push(String(existing));
    }
  }

  if (updatesByHeader && typeof updatesByHeader === 'object') {
    for (var key in updatesByHeader) {
      if (!Object.prototype.hasOwnProperty.call(updatesByHeader, key)) continue;
      if (READ_ONLY_HEADERS[key]) continue;
      var colIdx = map[key];
      if (colIdx === undefined || colIdx >= headers.length) continue;
      var rawVal = updatesByHeader[key] === null || updatesByHeader[key] === undefined ? '' : String(updatesByHeader[key]).trim();
      if (key === 'رقم التواصل' || key === 'رقم التليفون' || key === 'التليفون') {
        var cleanPhone = rawVal.replace(/^'/, '');
        nextRowValues[colIdx] = formatPhoneText_(cleanPhone);
        displayCells[colIdx] = cleanPhone;
      } else {
        nextRowValues[colIdx] = rawVal;
        displayCells[colIdx] = rawVal;
      }
    }
  }

  mainSheet.getRange(rowNumber, 1, 1, headers.length).setValues([nextRowValues]);
  return { rowValues: nextRowValues, cells: displayCells };
}

function executeClassifyInternal_(ss, mainSheet, map, rowNumber, row, session, classification) {
  var classCol = map['التصنيف (Owner/Broker)'] + 1;
  mainSheet.getRange(rowNumber, classCol).setValue(classification);

  var salesColIdx = map['معلومات السيلز والعمولة'];
  if (salesColIdx !== undefined && !cellVal_(row, map, 'معلومات السيلز والعمولة').trim()) {
    mainSheet.getRange(rowNumber, salesColIdx + 1).setValue(session.name + ' (' + classification + ')');
  }

  var targetName = classification === 'Owner' ? OWNER_SHEET_NAME : BROKER_SHEET_NAME;
  var targetSheet = ensureSheetWithHeaders_(ss, targetName, ROLE_HEADERS);
  var resolvedId = cellVal_(row, map, 'ID') || ('ROW_' + rowNumber);
  var phone = getPhoneVal_(row, map);

  if (!rowExistsInSheet_(targetSheet, resolvedId, phone)) {
    targetSheet.appendRow([
      resolvedId,
      formatPhoneText_(phone),
      cellVal_(row, map, 'اسم المالك'),
      cellVal_(row, map, 'المنطقة'),
      cellVal_(row, map, 'الاتجاه'),
      cellVal_(row, map, 'نوع التشطيب'),
      cellVal_(row, map, 'عداد مياه'),
      cellVal_(row, map, 'عداد كهرباء'),
      cellVal_(row, map, 'عداد غاز'),
      cellVal_(row, map, 'اسانسير'),
      cellVal_(row, map, 'جراج'),
      cellVal_(row, map, 'المساحة'),
      cellVal_(row, map, 'السعر النهائي'),
      cellVal_(row, map, 'الدور'),
      cellVal_(row, map, 'عدد الغرف'),
      cellVal_(row, map, 'عدد الحمامات'),
      cellVal_(row, map, 'توكيل بيع'),
      cellVal_(row, map, 'معلومات السيلز والعمولة') || (session.name + ' (' + classification + ')'),
      cellVal_(row, map, 'تاريخ التجميع'),
      cellVal_(row, map, 'المصدر'),
      cellVal_(row, map, 'رابط الإعلان'),
      classification,
      session.name,
      new Date().toLocaleString('ar-EG'),
      cellVal_(row, map, 'ملحوظات')
    ]);
  }

  return { ok: true, classification: classification, rowNumber: rowNumber };
}

function updateUnitRow(token, rowNumber, unitId, updatesByHeader) {
  var session = requireSession_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var mainSheet = ensureSheetWithHeaders_(ss, MAIN_SHEET_NAME, MAIN_HEADERS);
    var headers = mainSheet.getRange(1, 1, 1, mainSheet.getLastColumn()).getValues()[0].map(function(h) { return String(h || '').trim(); });
    var map = getHeaderIndexMap_(mainSheet);
    var found = findTargetRowIndex_(mainSheet, map, rowNumber, unitId);
    rowNumber = found.rowNumber;
    var row = found.row;

    var existingClass = cellVal_(row, map, 'التصنيف (Owner/Broker)').trim();
    var existingDone = cellVal_(row, map, 'تم بواسطة السيلز').trim();
    if (existingClass !== '' || existingDone !== '') {
      throw new Error('عذراً، تم العمل على هذه الوحدة بالفعل (' + (existingDone || existingClass) + '). سيتم تحديث قائمتك وإخفاؤها.');
    }

    var editResult = applyRowEdits_(mainSheet, map, headers, rowNumber, row, updatesByHeader);
    var resolvedId = cellVal_(editResult.cells, map, 'ID') || ('ROW_' + rowNumber);
    return {
      ok: true,
      rowNumber: rowNumber,
      id: resolvedId,
      cells: editResult.cells,
      updatedBy: session.name
    };
  } finally {
    lock.releaseLock();
  }
}

function updateAndClassifyUnitRow(token, rowNumber, unitId, updatesByHeader, classification) {
  var session = requireSession_(token);
  if (classification !== 'Owner' && classification !== 'Broker') {
    throw new Error('التصنيف يجب أن يكون Owner أو Broker.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var mainSheet = ensureSheetWithHeaders_(ss, MAIN_SHEET_NAME, MAIN_HEADERS);
    var headers = mainSheet.getRange(1, 1, 1, mainSheet.getLastColumn()).getValues()[0].map(function(h) { return String(h || '').trim(); });
    var map = getHeaderIndexMap_(mainSheet);
    var found = findTargetRowIndex_(mainSheet, map, rowNumber, unitId);
    rowNumber = found.rowNumber;
    var row = found.row;

    var existingClass = cellVal_(row, map, 'التصنيف (Owner/Broker)').trim();
    var existingDone = cellVal_(row, map, 'تم بواسطة السيلز').trim();
    if (existingClass !== '' || existingDone !== '') {
      throw new Error('عذراً، تم العمل على هذه الوحدة بالفعل (' + (existingDone || existingClass) + '). سيتم تحديث قائمتك وإخفاؤها.');
    }

    var editResult = applyRowEdits_(mainSheet, map, headers, rowNumber, row, updatesByHeader);
    return executeClassifyInternal_(ss, mainSheet, map, rowNumber, editResult.cells, session, classification);
  } finally {
    lock.releaseLock();
  }
}

function classifyUnitRow(token, rowNumber, unitId, classification) {
  var session = requireSession_(token);
  if (classification !== 'Owner' && classification !== 'Broker') {
    throw new Error('التصنيف يجب أن يكون Owner أو Broker.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var mainSheet = ensureSheetWithHeaders_(ss, MAIN_SHEET_NAME, MAIN_HEADERS);
    var map = getHeaderIndexMap_(mainSheet);
    var found = findTargetRowIndex_(mainSheet, map, rowNumber, unitId);
    rowNumber = found.rowNumber;
    var row = found.row;

    var existingClass = cellVal_(row, map, 'التصنيف (Owner/Broker)').trim();
    var existingDone = cellVal_(row, map, 'تم بواسطة السيلز').trim();
    if (existingClass !== '' || existingDone !== '') {
      throw new Error('عذراً، تم العمل على هذه الوحدة بالفعل (' + (existingDone || existingClass) + '). سيتم تحديث قائمتك وإخفاؤها.');
    }

    return executeClassifyInternal_(ss, mainSheet, map, rowNumber, row, session, classification);
  } finally {
    lock.releaseLock();
  }
}

function normalizeViewFormUrl_(rawUrl) {
  var u = String(rawUrl || '').trim();
  if (!u) return '';
  if (/^https:\\/\\/docs\\.google\\.com\\/forms\\/d\\/e\\//i.test(u)) {
    return u.replace(/\\/(edit|formResponse)(\\?.*)?$/i, '/viewform');
  }
  if (/^https:\\/\\/docs\\.google\\.com\\/forms\\/d\\//i.test(u)) {
    return u.replace(/\\/(edit|prefill|formResponse)(\\?.*)?$/i, '/viewform');
  }
  return u;
}

function openFormByAnyUrl_(rawUrl) {
  var u = String(rawUrl || '').trim();
  if (/^https:\\/\\/forms\\.gle\\//i.test(u)) {
    var resp = UrlFetchApp.fetch(u, { followRedirects: false, muteHttpExceptions: true });
    var loc = resp.getHeaders()['Location'] || resp.getHeaders()['location'];
    if (loc) u = String(loc);
  }
  return FormApp.openByUrl(u);
}

function inferUnitTypeLabel_(row, map) {
  var hay = (
    cellVal_(row, map, 'المنطقة') + ' ' +
    cellVal_(row, map, 'الدور') + ' ' +
    cellVal_(row, map, 'ملحوظات')
  ).toLowerCase();
  if (hay.indexOf('دوبلكس') !== -1 || hay.indexOf('duplex') !== -1) return 'دوبلكس';
  if (hay.indexOf('فيلا') !== -1 || hay.indexOf('توين') !== -1 || hay.indexOf('تاون') !== -1) return 'فيلا كاملة للبيع';
  if (hay.indexOf('أرض') !== -1 || hay.indexOf('ارض') !== -1) return 'قطعة ارض';
  if (hay.indexOf('عمارة') !== -1 || hay.indexOf('عماره') !== -1) return 'عماره كاملة للبيع';
  if (hay.indexOf('محل') !== -1 || hay.indexOf('تجاري') !== -1) return 'محل تجاري';
  return 'شقة';
}

function normalizeArabic_(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\\s+/g, ' ');
}

function matchChoiceObject_(choices, preferredValue) {
  var target = normalizeArabic_(preferredValue);
  if (!target || target === 'غير محدد') return null;
  for (var i = 0; i < choices.length; i++) {
    var normVal = normalizeArabic_(choices[i].getValue());
    if (normVal === target) return choices[i];
  }
  for (var j = 0; j < choices.length; j++) {
    var normVal2 = normalizeArabic_(choices[j].getValue());
    if (normVal2.indexOf(target) !== -1 || target.indexOf(normVal2) !== -1) {
      return choices[j];
    }
  }
  return null;
}

function inferLocationCategory_(region) {
  var r = normalizeArabic_(region);
  if (r.indexOf('كمبوند') !== -1 || r.indexOf('بروج') !== -1 || r.indexOf('باتيو') !== -1 || r.indexOf('وصال') !== -1 || r.indexOf('ديفينا') !== -1 || r.indexOf('معادي فيو') !== -1 || r.indexOf('سوديك') !== -1 || r.indexOf('بريفادو') !== -1 || r.indexOf('مدينتي') !== -1) {
    return 'كمبوند';
  }
  if (r.indexOf('اسكان') !== -1 || r.indexOf('شباب') !== -1 || r.indexOf('اجتماعي') !== -1 || r.indexOf('عائلي') !== -1) {
    return 'إسكان اجتماعي وعائلي';
  }
  if (r.indexOf('حي') !== -1) {
    return 'احياء';
  }
  return 'مناطق';
}

function inferFloorChoice_(floorText) {
  var f = normalizeArabic_(floorText);
  if (f.indexOf('جاردن') !== -1 || f.indexOf('حديقه') !== -1) return 'ارضي بجاردن';
  if (f.indexOf('ارضي') !== -1) return 'ارضي';
  if (f.indexOf('اول') !== -1 || f === '1') return 'الاول';
  if (f.indexOf('ثاني') !== -1 || f.indexOf('تاني') !== -1 || f === '2') return 'الثاني';
  if (f.indexOf('ثالث') !== -1 || f.indexOf('تالت') !== -1 || f === '3') return 'الثالث';
  if (f.indexOf('روف') !== -1) return 'الروف';
  return String(floorText || '').trim() || 'الاول';
}

function inferTriStateChoice_(val) {
  var v = normalizeArabic_(val);
  if (v === 'نعم') return 'نعم';
  return 'لا';
}

function extractNumberIfPresent_(val, fallbackNum) {
  var s = String(val || '').trim();
  var m = s.match(/\\d+(?:[.,]\\d+)?/);
  if (m) return m[0].replace(',', '.');
  return fallbackNum !== undefined ? fallbackNum : s;
}

function inferUnitPrefixCode_(row, map, overridePrefixCode) {
  if (overridePrefixCode && getPrefixRuleByCode_(overridePrefixCode)) {
    return getPrefixRuleByCode_(overridePrefixCode).code;
  }
  var unitType = inferUnitTypeLabel_(row, map);
  var region = cellVal_(row, map, 'المنطقة');
  var locCat = inferLocationCategory_(region);
  var finNorm = normalizeArabic_(cellVal_(row, map, 'نوع التشطيب'));
  var dirNorm = normalizeArabic_(cellVal_(row, map, 'الاتجاه'));

  var isHalf = (finNorm.indexOf('نصف') !== -1 || finNorm.indexOf('طوب') !== -1 || finNorm.indexOf('محاره') !== -1);
  var isFinished = !isHalf && finNorm !== '' && finNorm !== 'غير محدد';
  var isBack = (dirNorm.indexOf('خلفي') !== -1);

  if (unitType === 'قطعة ارض') return 'G100000';
  if (unitType === 'عماره كاملة للبيع') return 'P100000';
  if (unitType === 'فيلا كاملة للبيع') return isFinished ? 'VF100000' : 'V100000';
  if (unitType === 'محل تجاري') return isFinished ? 'COF100000' : 'CO100000';

  if (unitType === 'دوبلكس') {
    if (locCat === 'كمبوند') return isFinished ? 'FDK400000' : 'DK400000';
    if (locCat === 'احياء') {
      if (isFinished) return isBack ? 'DFA600000' : 'DFA500000';
      return isBack ? 'DA600000' : 'DA500000';
    }
    if (isFinished) return isBack ? 'DF800000' : 'DF700000';
    return isBack ? 'D800000' : 'D700000';
  }

  if (locCat === 'كمبوند') return isFinished ? 'KF300000' : 'K300000';
  if (locCat === 'إسكان اجتماعي وعائلي') return isFinished ? 'FH100000' : 'H100000';
  if (locCat === 'احياء') {
    if (isFinished) return isBack ? 'FA200000' : 'FA100000';
    return isBack ? 'A200000' : 'A100000';
  }
  if (isFinished) return isBack ? 'F200000' : 'F100000';
  return isBack ? '200000' : '100000';
}

function matchAnswerForFormTitle_(title, row, map, session, finalNotes, unitCode) {
  var t = normalizeArabic_(title);
  var phone = getPhoneVal_(row, map).replace(/^'/, '').trim();
  var region = cellVal_(row, map, 'المنطقة');
  var area = cellVal_(row, map, 'المساحة');
  var price = cellVal_(row, map, 'السعر النهائي');
  var floor = cellVal_(row, map, 'الدور');
  var rooms = cellVal_(row, map, 'عدد الغرف');
  var baths = cellVal_(row, map, 'عدد الحمامات');
  var finishing = cellVal_(row, map, 'نوع التشطيب');
  var direction = cellVal_(row, map, 'الاتجاه');
  var ownerName = cellVal_(row, map, 'اسم المالك');
  var salesInfo = cellVal_(row, map, 'معلومات السيلز والعمولة');
  var sourceUrl = cellVal_(row, map, 'رابط الإعلان');

  if (t.indexOf('كود') !== -1 || t.indexOf('رقم الوحده') !== -1) {
    return unitCode || '';
  }
  if (t.indexOf('نوع الملكيه') !== -1) return 'ريسيل';
  if (t.indexOf('المعلومات الخاصه بالسيلز') !== -1 || t.indexOf('العموله') !== -1) {
    return (unitCode ? ('كود الوحدة: ' + unitCode + ' | ') : '') +
      COMMISSION_NOTE +
      ' | السيلز: ' + session.name +
      (session.phone ? (' (' + session.phone + ')') : '') +
      (salesInfo ? (' | ' + salesInfo) : '');
  }
  if (t.indexOf('نوع الوحده') !== -1) return inferUnitTypeLabel_(row, map);
  if (t.indexOf('الموقع') !== -1) return inferLocationCategory_(region);
  if (t.indexOf('الشقه في منطقه') !== -1 || t.indexOf('المنطقه') !== -1 || t.indexOf('الحي') !== -1 || t.indexOf('العنوان') !== -1 || t.indexOf('المشروع') !== -1 || t.indexOf('المجاور') !== -1) return region;
  if (t.indexOf('المدينه') !== -1) {
    if (region.indexOf('مدينتي') !== -1) return 'مدينتي';
    if (region.indexOf('هليوبوليس') !== -1 || region.indexOf('هيليوبوليس') !== -1) return 'هليوبوليس الجديدة';
    return 'الشروق';
  }
  if (t.indexOf('الاتجاه') !== -1 || t.indexOf('الواجهه') !== -1) {
    return direction && direction !== 'غير محدد' ? direction : 'امامي';
  }
  if (t.indexOf('نوع الشقه') !== -1 || t.indexOf('التشطيب') !== -1) {
    var finNorm = normalizeArabic_(finishing);
    if (finNorm.indexOf('نصف') !== -1 || finNorm.indexOf('محاره') !== -1 || finNorm.indexOf('طوب') !== -1) return 'نصف تشطيب';
    return 'متشطب';
  }
  if (t.indexOf('مياه') !== -1) return inferTriStateChoice_(cellVal_(row, map, 'عداد مياه'));
  if (t.indexOf('كهرباء') !== -1) return inferTriStateChoice_(cellVal_(row, map, 'عداد كهرباء'));
  if (t.indexOf('غاز') !== -1) return inferTriStateChoice_(cellVal_(row, map, 'عداد غاز'));
  if (t.indexOf('اسانسير') !== -1 || t.indexOf('مصعد') !== -1) return inferTriStateChoice_(cellVal_(row, map, 'اسانسير'));
  if (t.indexOf('جراج') !== -1) return inferTriStateChoice_(cellVal_(row, map, 'جراج'));
  if (t.indexOf('عدد الادوار') !== -1 || t.indexOf('الدور') !== -1 || t.indexOf('الطابق') !== -1) return inferFloorChoice_(floor);
  if (t.indexOf('كم غرفه') !== -1 || t.indexOf('غرف') !== -1) return (rooms && rooms !== 'غير محدد') ? extractNumberIfPresent_(rooms, '3') : '3';
  if (t.indexOf('كم حمام') !== -1 || t.indexOf('حمام') !== -1) return (baths && baths !== 'غير محدد') ? extractNumberIfPresent_(baths, '2') : '2';
  if (t.indexOf('المساحه') !== -1) return (area && area !== 'غير محدد') ? extractNumberIfPresent_(area, area) : 'غير محدد';
  if (t.indexOf('السعر') !== -1 || t.indexOf('المطلوب') !== -1) return (price && price !== 'غير محدد') ? price : 'غير محدد';
  if (t.indexOf('توكيل') !== -1) return inferTriStateChoice_(cellVal_(row, map, 'توكيل بيع'));
  if (t.indexOf('اسم السيلز') !== -1) return session.name;
  if (t.indexOf('اسم المالك') !== -1 || t.indexOf('اسم العميل') !== -1 || t.indexOf('الاسم') !== -1) return (ownerName && ownerName !== 'غير محدد') ? ownerName : 'غير محدد';
  if (t.indexOf('تليفون') !== -1 || t.indexOf('موبايل') !== -1 || t.indexOf('هاتف') !== -1 || t.indexOf('واتس') !== -1 || t.indexOf('تواصل') !== -1) return (phone && phone !== 'غير محدد') ? phone : '00000000000';
  if (t.indexOf('رابط') !== -1) return sourceUrl;
  if (t.indexOf('ملاحظات') !== -1 || t.indexOf('ملحوظات') !== -1 || t.indexOf('تفاصيل') !== -1) return finalNotes;
  return '';
}

function splitFormIntoSections_(items) {
  var sections = [{ pageId: 'START', title: 'القسم 1', pageBreak: null, items: [] }];
  var idToSectionIdx = { START: 0 };
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.getType() === FormApp.ItemType.PAGE_BREAK) {
      var pb = it.asPageBreakItem();
      var secObj = { pageId: String(pb.getId()), title: pb.getTitle() || ('القسم ' + (sections.length + 1)), pageBreak: pb, items: [] };
      idToSectionIdx[secObj.pageId] = sections.length;
      sections.push(secObj);
    } else {
      sections[sections.length - 1].items.push(it);
    }
  }
  return { sections: sections, idToSectionIdx: idToSectionIdx };
}

function extractFbPublicLoadData_(html) {
  var marker = 'FB_PUBLIC_LOAD_DATA_';
  var idx = html.indexOf(marker);
  if (idx === -1) return null;
  var bracketStart = html.indexOf('[', idx);
  if (bracketStart === -1) return null;
  var depth = 0;
  var inStr = false;
  var esc = false;
  var endIdx = -1;
  for (var i = bracketStart; i < html.length; i++) {
    var ch = html.charAt(i);
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === '\\\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
    } else {
      if (ch === '"') {
        inStr = true;
      } else if (ch === '[') {
        depth++;
      } else if (ch === ']') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
  }
  if (endIdx === -1) return null;
  return JSON.parse(html.substring(bracketStart, endIdx + 1));
}

function matchRawChoice_(choices, preferredValue) {
  var target = normalizeArabic_(preferredValue);
  if (!target || target === 'غير محدد') return null;
  for (var i = 0; i < choices.length; i++) {
    var ch = choices[i];
    if (!ch || ch[4] === 1) continue;
    if (normalizeArabic_(ch[0]) === target) return ch;
  }
  for (var j = 0; j < choices.length; j++) {
    var ch2 = choices[j];
    if (!ch2 || ch2[4] === 1) continue;
    var normVal = normalizeArabic_(ch2[0]);
    if (normVal && (normVal.indexOf(target) !== -1 || target.indexOf(normVal) !== -1)) {
      return ch2;
    }
  }
  return null;
}

function submitOrTestViaViewForm_(rawFormUrl, row, map, session, finalNotes, unitCode, dryRun) {
  var viewUrl = normalizeViewFormUrl_(rawFormUrl);
  var fetchResp = UrlFetchApp.fetch(rawFormUrl, { followRedirects: true, muteHttpExceptions: true });
  var statusCode = fetchResp.getResponseCode();
  var html = fetchResp.getContentText();

  if (statusCode >= 400 || !html) {
    return {
      formConfigured: true,
      formSubmitted: false,
      mode: 'viewform',
      unitCode: unitCode,
      formUrl: viewUrl,
      prefilledUrl: viewUrl,
      visitedSections: [],
      matchedFields: [],
      formMessage: 'تعذر فتح رابط الفورم (' + statusCode + '). تأكد أن الرابط صحيح ومتاح للرد.'
    };
  }

  var loadData = null;
  try {
    loadData = extractFbPublicLoadData_(html);
  } catch (parseErr) {
    loadData = null;
  }

  if (!loadData || !loadData[1] || !loadData[1][1]) {
    return {
      formConfigured: true,
      formSubmitted: false,
      mode: 'viewform',
      unitCode: unitCode,
      formUrl: viewUrl,
      prefilledUrl: viewUrl,
      visitedSections: [],
      matchedFields: [],
      formMessage: 'الفورم يتطلب تسجيل دخول Google أو لا يسمح بقراءة الحقول تلقائياً؛ افتح الرابط وانسخ البيانات جاهزة.'
    };
  }

  var actionMatch = html.match(/action="(https:\\/\\/docs\\.google\\.com\\/forms\\/[^"]+\\/formResponse)"/i);
  var fbzxMatch = html.match(/name="fbzx"\\s+value="([^"]+)"/i);
  var formResponseUrl = actionMatch ? actionMatch[1] : viewUrl.replace(/\\/(viewform|edit|prefill)(\\?.*)?$/i, '/formResponse');
  var baseViewUrl = formResponseUrl.replace(/\\/formResponse(\\?.*)?$/i, '/viewform');

  var rawItems = loadData[1][1];
  var sections = [{ pageId: 'START', title: 'القسم 1', navTarget: null, items: [] }];
  var pageIdToSecIdx = { START: 0 };

  for (var i = 0; i < rawItems.length; i++) {
    var it = rawItems[i];
    if (!it) continue;
    if (it[3] === 8) {
      var pid = String(it[0]);
      var navTarget = (it[5] && it[5].length > 0) ? it[5][0] : null;
      pageIdToSecIdx[pid] = sections.length;
      sections.push({
        pageId: pid,
        title: String(it[1] || ('القسم ' + (sections.length + 1))),
        navTarget: navTarget,
        items: []
      });
    } else {
      sections[sections.length - 1].items.push(it);
    }
  }

  var payload = {};
  var prefilledParams = [];
  var visitedSectionIndices = [];
  var visitedSectionsLog = [];
  var matchedFields = [];
  var visitedMap = {};
  var currentSecIdx = 0;
  var guard = 0;

  while (currentSecIdx >= 0 && currentSecIdx < sections.length && guard < 60) {
    guard++;
    if (visitedMap[currentSecIdx]) break;
    visitedMap[currentSecIdx] = true;
    visitedSectionIndices.push(currentSecIdx);

    var sec = sections[currentSecIdx];
    visitedSectionsLog.push('قسم ' + (currentSecIdx + 1) + ': ' + sec.title);
    var routeTargetId = null;

    for (var k = 0; k < sec.items.length; k++) {
      var item = sec.items[k];
      var itemTitle = String(item[1] || '');
      var itemType = item[3];
      if (!item[4] || !item[4][0]) continue;
      var qMeta = item[4][0];
      var entryId = qMeta[0];
      var choices = qMeta[1] || [];
      var isReq = (qMeta[2] === 1);
      var ans = matchAnswerForFormTitle_(itemTitle, row, map, session, finalNotes, unitCode);
      var entryKey = 'entry.' + entryId;

      if (itemType === 0 || itemType === 1) {
        var txtVal = ans || (isReq ? (itemType === 1 ? finalNotes : 'غير محدد') : '');
        if (txtVal) {
          payload[entryKey] = String(txtVal);
          prefilledParams.push(entryKey + '=' + encodeURIComponent(String(txtVal)));
          matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: String(txtVal) });
        }
      } else if (itemType === 2 || itemType === 3) {
        var matchedCh = matchRawChoice_(choices, ans);
        var hasOther = false;
        for (var oc = 0; oc < choices.length; oc++) {
          if (choices[oc] && choices[oc][4] === 1) { hasOther = true; break; }
        }
        if (matchedCh) {
          var chosenLabel = String(matchedCh[0]);
          payload[entryKey] = chosenLabel;
          prefilledParams.push(entryKey + '=' + encodeURIComponent(chosenLabel));
          matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: chosenLabel });
          if (matchedCh[2] !== null && matchedCh[2] !== undefined) {
            routeTargetId = matchedCh[2];
          }
        } else if (ans && hasOther && itemType === 2) {
          payload[entryKey] = '__other_option__';
          payload[entryKey + '.other_option_response'] = String(ans);
          prefilledParams.push(entryKey + '=' + encodeURIComponent('__other_option__'));
          prefilledParams.push(entryKey + '.other_option_response=' + encodeURIComponent(String(ans)));
          matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: 'Other: ' + String(ans) });
        } else if (isReq && choices.length > 0 && choices[0][4] !== 1) {
          var fallbackLabel = String(choices[0][0]);
          payload[entryKey] = fallbackLabel;
          prefilledParams.push(entryKey + '=' + encodeURIComponent(fallbackLabel));
          matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: fallbackLabel + ' (افتراضي)' });
          if (choices[0][2] !== null && choices[0][2] !== undefined) {
            routeTargetId = choices[0][2];
          }
        }
      } else if (itemType === 4) {
        var cbCh = matchRawChoice_(choices, ans);
        if (cbCh) {
          payload[entryKey] = String(cbCh[0]);
          prefilledParams.push(entryKey + '=' + encodeURIComponent(String(cbCh[0])));
          matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: String(cbCh[0]) });
        } else if (isReq && choices.length > 0 && choices[0][4] !== 1) {
          payload[entryKey] = String(choices[0][0]);
          prefilledParams.push(entryKey + '=' + encodeURIComponent(String(choices[0][0])));
          matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: String(choices[0][0]) });
        }
      }
    }

    if (routeTargetId !== null && routeTargetId !== undefined) {
      var rNum = Number(routeTargetId);
      if (rNum < 0) break;
      if (pageIdToSecIdx[String(routeTargetId)] !== undefined) {
        currentSecIdx = pageIdToSecIdx[String(routeTargetId)];
        continue;
      }
    }

    var nextIdx = currentSecIdx + 1;
    if (nextIdx >= sections.length) break;
    var pbNav = sections[nextIdx].navTarget;
    if (pbNav !== null && pbNav !== undefined) {
      var pbNum = Number(pbNav);
      if (pbNum < 0) break;
      if (pageIdToSecIdx[String(pbNav)] !== undefined) {
        currentSecIdx = pageIdToSecIdx[String(pbNav)];
        continue;
      }
    }
    currentSecIdx = nextIdx;
  }

  var prefilledUrl = baseViewUrl + (prefilledParams.length > 0 ? ('?usp=pp_url&' + prefilledParams.join('&')) : '');

  if (dryRun) {
    return {
      formConfigured: true,
      formSubmitted: false,
      dryRun: true,
      mode: 'viewform (قراءة ' + sections.length + ' قسم)',
      unitCode: unitCode,
      formUrl: baseViewUrl,
      prefilledUrl: prefilledUrl,
      totalFormSections: sections.length,
      visitedSections: visitedSectionsLog,
      matchedFields: matchedFields,
      formMessage: 'تم فحص مسار الفورم (' + visitedSectionsLog.length + ' قسم نشط من أصل ' + sections.length + ') وتجهيز ' + matchedFields.length + ' حقل مع رابط المعاينة المعبّأ.'
    };
  }

  payload['fvv'] = '1';
  payload['pageHistory'] = visitedSectionIndices.join(',');
  if (fbzxMatch && fbzxMatch[1]) {
    payload['fbzx'] = fbzxMatch[1];
  }

  try {
    var postResp = UrlFetchApp.fetch(formResponseUrl, {
      method: 'post',
      payload: payload,
      followRedirects: true,
      muteHttpExceptions: true
    });
    var postCode = postResp.getResponseCode();
    var postHtml = postResp.getContentText() || '';
    var confirmed = (
      postCode === 200 &&
      (
        postHtml.indexOf('freebirdFormviewerViewResponseConfirmationMessage') !== -1 ||
        postHtml.indexOf('تم تسجيل ردك') !== -1 ||
        postHtml.indexOf('لقد تم تسجيل ردك') !== -1 ||
        postHtml.indexOf('Your response has been recorded') !== -1 ||
        postHtml.indexOf('formResponse') === -1
      )
    );

    if (confirmed) {
      return {
        formConfigured: true,
        formSubmitted: true,
        mode: 'viewform',
        unitCode: unitCode,
        formUrl: baseViewUrl,
        prefilledUrl: prefilledUrl,
        totalFormSections: sections.length,
        visitedSections: visitedSectionsLog,
        matchedFields: matchedFields,
        formMessage: 'تم إرسال وتسجيل الوحدة تلقائياً في Google Form الخاص بـ ' + session.name + ' (كود: ' + unitCode + ' | ' + matchedFields.length + ' حقل).'
      };
    }

    return {
      formConfigured: true,
      formSubmitted: false,
      mode: 'viewform',
      unitCode: unitCode,
      formUrl: baseViewUrl,
      prefilledUrl: prefilledUrl,
      totalFormSections: sections.length,
      visitedSections: visitedSectionsLog,
      matchedFields: matchedFields,
      formMessage: 'تم تجهيز الرابط المعبّأ بكل الحقول (' + matchedFields.length + ' حقل)؛ افتحه لإكمال أي حقل إلزامي أو تأكيد الإرسال.'
    };
  } catch (postErr) {
    return {
      formConfigured: true,
      formSubmitted: false,
      mode: 'viewform',
      unitCode: unitCode,
      formUrl: baseViewUrl,
      prefilledUrl: prefilledUrl,
      totalFormSections: sections.length,
      visitedSections: visitedSectionsLog,
      matchedFields: matchedFields,
      formMessage: 'تم تجهيز الرابط المعبّأ (' + matchedFields.length + ' حقل): ' + postErr.message
    };
  }
}

function registerUnitInGoogleForm_(rawFormUrl, row, map, session, finalNotes, unitCode, dryRun) {
  var viewFormUrl = normalizeViewFormUrl_(rawFormUrl);
  if (!rawFormUrl) {
    return {
      formConfigured: false,
      formSubmitted: false,
      unitCode: unitCode,
      formUrl: '',
      prefilledUrl: '',
      visitedSections: [],
      matchedFields: [],
      formMessage: 'لم يتم ربط رابط Google Form لهذا السيلز بعد.'
    };
  }

  var isPublicResponderUrl = /^https:\\/\\/forms\\.gle\\//i.test(rawFormUrl) || /\\/forms\\/d\\/e\\//i.test(rawFormUrl);

  if (!isPublicResponderUrl) {
    try {
      var form = openFormByAnyUrl_(rawFormUrl);
      var formResp = form.createResponse();
      var allItems = form.getItems();
      var parsed = splitFormIntoSections_(allItems);
      var sections = parsed.sections;
      var idToSectionIdx = parsed.idToSectionIdx;

      var visitedSectionsLog = [];
      var matchedFields = [];
      var currentSecIdx = 0;
      var visited = {};
      var guard = 0;

      while (currentSecIdx >= 0 && currentSecIdx < sections.length && guard < 60) {
        guard++;
        if (visited[currentSecIdx]) break;
        visited[currentSecIdx] = true;

        var sec = sections[currentSecIdx];
        visitedSectionsLog.push('قسم ' + (currentSecIdx + 1) + ': ' + sec.title);
        var routeChoice = null;

        for (var k = 0; k < sec.items.length; k++) {
          var item = sec.items[k];
          var type = item.getType();
          var itemTitle = item.getTitle();
          var ans = matchAnswerForFormTitle_(itemTitle, row, map, session, finalNotes, unitCode);

          if (type === FormApp.ItemType.TEXT) {
            var txtItem = item.asTextItem();
            var txtVal = ans || (txtItem.isRequired() ? 'غير محدد' : '');
            if (txtVal) {
              formResp.withItemResponse(txtItem.createResponse(String(txtVal)));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: String(txtVal) });
            }
          } else if (type === FormApp.ItemType.PARAGRAPH_TEXT) {
            var pItem = item.asParagraphTextItem();
            var pVal = ans || (pItem.isRequired() ? finalNotes : '');
            if (pVal) {
              formResp.withItemResponse(pItem.createResponse(String(pVal)));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: String(pVal) });
            }
          } else if (type === FormApp.ItemType.MULTIPLE_CHOICE) {
            var mcItem = item.asMultipleChoiceItem();
            var mcChoices = mcItem.getChoices();
            var chosenObj = matchChoiceObject_(mcChoices, ans);
            if (chosenObj) {
              formResp.withItemResponse(mcItem.createResponse(chosenObj.getValue()));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: chosenObj.getValue() });
              if (chosenObj.getPageNavigationType() !== FormApp.PageNavigationType.CONTINUE) {
                routeChoice = chosenObj;
              }
            } else if (ans && mcItem.hasOtherOption()) {
              formResp.withItemResponse(mcItem.createResponse(String(ans)));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: 'Other: ' + String(ans) });
            } else if (mcItem.isRequired() && mcChoices.length > 0) {
              formResp.withItemResponse(mcItem.createResponse(mcChoices[0].getValue()));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: mcChoices[0].getValue() + ' (افتراضي)' });
              if (mcChoices[0].getPageNavigationType() !== FormApp.PageNavigationType.CONTINUE) {
                routeChoice = mcChoices[0];
              }
            }
          } else if (type === FormApp.ItemType.LIST) {
            var listItem = item.asListItem();
            var listChoices = listItem.getChoices();
            var listObj = matchChoiceObject_(listChoices, ans);
            if (listObj) {
              formResp.withItemResponse(listItem.createResponse(listObj.getValue()));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: listObj.getValue() });
              if (listObj.getPageNavigationType() !== FormApp.PageNavigationType.CONTINUE) {
                routeChoice = listObj;
              }
            } else if (listItem.isRequired() && listChoices.length > 0) {
              formResp.withItemResponse(listItem.createResponse(listChoices[0].getValue()));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: listChoices[0].getValue() + ' (افتراضي)' });
              if (listChoices[0].getPageNavigationType() !== FormApp.PageNavigationType.CONTINUE) {
                routeChoice = listChoices[0];
              }
            }
          } else if (type === FormApp.ItemType.CHECKBOX) {
            var cbItem = item.asCheckboxItem();
            var cbChoices = cbItem.getChoices();
            var cbObj = matchChoiceObject_(cbChoices, ans);
            if (cbObj) {
              formResp.withItemResponse(cbItem.createResponse([cbObj.getValue()]));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: cbObj.getValue() });
            } else if (cbItem.isRequired() && cbChoices.length > 0) {
              formResp.withItemResponse(cbItem.createResponse([cbChoices[0].getValue()]));
              matchedFields.push({ section: currentSecIdx + 1, title: itemTitle, value: cbChoices[0].getValue() });
            }
          }
        }

        if (routeChoice) {
          var navType = routeChoice.getPageNavigationType();
          if (navType === FormApp.PageNavigationType.SUBMIT) {
            break;
          }
          if (navType === FormApp.PageNavigationType.GO_TO_PAGE && routeChoice.getGotoPage()) {
            var targetIdx = idToSectionIdx[String(routeChoice.getGotoPage().getId())];
            currentSecIdx = targetIdx !== undefined ? targetIdx : (currentSecIdx + 1);
            continue;
          }
        }

        var nextSecIdx = currentSecIdx + 1;
        if (nextSecIdx < sections.length && sections[nextSecIdx].pageBreak) {
          var secNav = sections[nextSecIdx].pageBreak.getPageNavigationType();
          if (secNav === FormApp.PageNavigationType.SUBMIT) {
            break;
          }
          if (secNav === FormApp.PageNavigationType.GO_TO_PAGE && sections[nextSecIdx].pageBreak.getGoToPage()) {
            var jumpIdx = idToSectionIdx[String(sections[nextSecIdx].pageBreak.getGoToPage().getId())];
            currentSecIdx = jumpIdx !== undefined ? jumpIdx : nextSecIdx;
            continue;
          }
        }
        currentSecIdx = nextSecIdx;
      }

      var prefilledUrl = formResp.toPrefilledUrl() || viewFormUrl;
      if (dryRun) {
        return {
          formConfigured: true,
          formSubmitted: false,
          dryRun: true,
          mode: 'FormApp (' + sections.length + ' قسم)',
          unitCode: unitCode,
          formUrl: viewFormUrl,
          prefilledUrl: prefilledUrl,
          totalFormSections: sections.length,
          visitedSections: visitedSectionsLog,
          matchedFields: matchedFields,
          formMessage: 'تم فحص الفورم (' + visitedSectionsLog.length + ' قسم نشط من أصل ' + sections.length + ') وتعبئة ' + matchedFields.length + ' حقل بدون إرسال.'
        };
      }

      try {
        formResp.submit();
        return {
          formConfigured: true,
          formSubmitted: true,
          mode: 'FormApp',
          unitCode: unitCode,
          formUrl: viewFormUrl,
          prefilledUrl: prefilledUrl,
          totalFormSections: sections.length,
          visitedSections: visitedSectionsLog,
          matchedFields: matchedFields,
          formMessage: 'تم تسجيل الوحدة تلقائياً داخل Google Form الخاص بـ ' + session.name + ' (كود: ' + unitCode + ' | ' + matchedFields.length + ' حقل).'
        };
      } catch (submitErr) {
        return {
          formConfigured: true,
          formSubmitted: false,
          mode: 'FormApp',
          unitCode: unitCode,
          formUrl: viewFormUrl,
          prefilledUrl: prefilledUrl,
          totalFormSections: sections.length,
          visitedSections: visitedSectionsLog,
          matchedFields: matchedFields,
          formMessage: 'تم تعبئة الحقول المتطابقة تلقائياً في الفورم؛ افتح الرابط لإكمال أي حقل مطلوب: ' + submitErr.message
        };
      }
    } catch (formAppErr) {
      // Fallback transparently to public viewform / FB_PUBLIC_LOAD_DATA_ mode when /edit permission is unavailable
      return submitOrTestViaViewForm_(rawFormUrl, row, map, session, finalNotes, unitCode, dryRun);
    }
  }

  return submitOrTestViaViewForm_(rawFormUrl, row, map, session, finalNotes, unitCode, dryRun);
}

function testUnitFormFill(token, rowNumber, unitId, prefixOverride, updatesByHeader) {
  var session = requireSession_(token);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var mainSheet = ensureSheetWithHeaders_(ss, MAIN_SHEET_NAME, MAIN_HEADERS);
  var headers = mainSheet.getRange(1, 1, 1, mainSheet.getLastColumn()).getValues()[0].map(function(h) { return String(h || '').trim(); });
  var map = getHeaderIndexMap_(mainSheet);
  var found = findTargetRowIndex_(mainSheet, map, rowNumber, unitId);
  var row = found.row;

  var previewRow = [];
  for (var i = 0; i < headers.length; i++) {
    previewRow.push(i < row.length && row[i] !== null && row[i] !== undefined ? String(row[i]).replace(/^'/, '') : '');
  }
  if (updatesByHeader && typeof updatesByHeader === 'object') {
    for (var key in updatesByHeader) {
      if (Object.prototype.hasOwnProperty.call(updatesByHeader, key) && !READ_ONLY_HEADERS[key]) {
        var colIdx = map[key];
        if (colIdx !== undefined && colIdx < headers.length) {
          previewRow[colIdx] = String(updatesByHeader[key] || '').trim();
        }
      }
    }
  }

  var prefixCode = inferUnitPrefixCode_(previewRow, map, prefixOverride);
  var myRange = peekNextSalesNumber_(session.name);
  var previewCode = formatUnitCode_(prefixCode, myRange.next);
  var existingNotes = cellVal_(previewRow, map, 'ملحوظات');
  var finalNotes = 'كود الوحدة: ' + previewCode + ' | ' + COMMISSION_NOTE + (existingNotes ? (' | ' + existingNotes) : '');

  var formsMap = getFormMapInternal_();
  var repFormUrl = formsMap[session.name] || '';
  var res = registerUnitInGoogleForm_(repFormUrl, previewRow, map, session, finalNotes, previewCode, true);
  res.prefixCode = prefixCode;
  res.range = myRange;
  return res;
}

function executeMarkDoneInternal_(ss, mainSheet, map, rowNumber, row, session, customNote, prefixOverride) {
  var resolvedId = cellVal_(row, map, 'ID') || ('ROW_' + rowNumber);
  var nowStr = new Date().toLocaleString('ar-EG');

  var prefixCode = inferUnitPrefixCode_(row, map, prefixOverride);
  var alloc = allocateNextSalesNumber_(session.name);
  var unitCode = formatUnitCode_(prefixCode, alloc.assigned);

  var existingSalesInfo = cellVal_(row, map, 'معلومات السيلز والعمولة');
  var finalSalesInfo = 'كود الوحدة: ' + unitCode + ' | ' + COMMISSION_NOTE + ' | السيلز: ' + session.name + (existingSalesInfo ? (' | ' + existingSalesInfo) : '');

  var existingNotes = cellVal_(row, map, 'ملحوظات');
  var finalNotes = 'كود الوحدة: ' + unitCode + ' | ' + COMMISSION_NOTE;
  if (customNote && String(customNote).trim()) {
    finalNotes += ' | ' + String(customNote).trim();
  }
  if (existingNotes && existingNotes.indexOf(COMMISSION_NOTE) === -1) {
    finalNotes += ' | ' + existingNotes;
  } else if (existingNotes && existingNotes.indexOf(COMMISSION_NOTE) !== -1) {
    finalNotes = 'كود الوحدة: ' + unitCode + ' | ' + existingNotes + (customNote ? ' | ' + String(customNote).trim() : '');
  }

  mainSheet.getRange(rowNumber, map['تم بواسطة السيلز'] + 1).setValue(session.name);
  mainSheet.getRange(rowNumber, map['تاريخ الإغلاق'] + 1).setValue(nowStr);
  mainSheet.getRange(rowNumber, map['ملحوظات'] + 1).setValue(finalNotes);
  if (map['معلومات السيلز والعمولة'] !== undefined) {
    mainSheet.getRange(rowNumber, map['معلومات السيلز والعمولة'] + 1).setValue(finalSalesInfo);
  }

  var landingSheet = ensureSheetWithHeaders_(ss, SALES_LANDING_SHEET_NAME, SALES_LANDING_HEADERS);
  if (!rowExistsInSheet_(landingSheet, resolvedId, '')) {
    landingSheet.appendRow([
      resolvedId,
      session.name,
      formatPhoneText_(session.phone || ''),
      formatPhoneText_(getPhoneVal_(row, map)),
      cellVal_(row, map, 'اسم المالك'),
      cellVal_(row, map, 'المنطقة'),
      cellVal_(row, map, 'الاتجاه'),
      cellVal_(row, map, 'نوع التشطيب'),
      cellVal_(row, map, 'عداد مياه'),
      cellVal_(row, map, 'عداد كهرباء'),
      cellVal_(row, map, 'عداد غاز'),
      cellVal_(row, map, 'اسانسير'),
      cellVal_(row, map, 'جراج'),
      cellVal_(row, map, 'المساحة'),
      cellVal_(row, map, 'السعر النهائي'),
      cellVal_(row, map, 'الدور'),
      cellVal_(row, map, 'عدد الغرف'),
      cellVal_(row, map, 'عدد الحمامات'),
      cellVal_(row, map, 'توكيل بيع'),
      finalSalesInfo,
      cellVal_(row, map, 'تاريخ التجميع'),
      cellVal_(row, map, 'التصنيف (Owner/Broker)') || 'غير مصنف',
      cellVal_(row, map, 'المصدر'),
      cellVal_(row, map, 'رابط الإعلان'),
      nowStr,
      finalNotes
    ]);
  }

  var formsMap = getFormMapInternal_();
  var repFormUrl = formsMap[session.name] || '';
  var formResult = registerUnitInGoogleForm_(repFormUrl, row, map, session, finalNotes, unitCode, false);

  var unitSummary = [
    'كود الوحدة: ' + unitCode + ' (النوع: ' + prefixCode + ' | رقم السيلز: ' + alloc.assigned + ')',
    'نوع الملكية: ريسيل',
    'المعلومات الخاصة بالسيلز والعمولة: ' + finalSalesInfo,
    'نوع الوحدة: ' + inferUnitTypeLabel_(row, map),
    'المنطقة: ' + cellVal_(row, map, 'المنطقة'),
    'المساحة: ' + cellVal_(row, map, 'المساحة'),
    'السعر النهائي: ' + cellVal_(row, map, 'السعر النهائي'),
    'الدور: ' + cellVal_(row, map, 'الدور'),
    'التشطيب: ' + cellVal_(row, map, 'نوع التشطيب'),
    'الغرف: ' + cellVal_(row, map, 'عدد الغرف') + ' | الحمامات: ' + cellVal_(row, map, 'عدد الحمامات'),
    'اسم المالك: ' + cellVal_(row, map, 'اسم المالك'),
    'رقم التواصل: ' + getPhoneVal_(row, map),
    'ملحوظات: ' + finalNotes,
    'رابط الإعلان: ' + cellVal_(row, map, 'رابط الإعلان')
  ].join('\\n');

  return {
    ok: true,
    unitCode: unitCode,
    prefixCode: prefixCode,
    assignedNumber: alloc.assigned,
    range: alloc.range,
    doneBySales: session.name,
    doneAt: nowStr,
    notes: finalNotes,
    formConfigured: formResult.formConfigured,
    formSubmitted: formResult.formSubmitted,
    formUrl: formResult.formUrl,
    prefilledUrl: formResult.prefilledUrl,
    visitedSections: formResult.visitedSections || [],
    matchedFields: formResult.matchedFields || [],
    formMessage: formResult.formMessage,
    unitSummary: unitSummary
  };
}

function markUnitDone(token, rowNumber, unitId, customNote, prefixOverride) {
  var session = requireSession_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var mainSheet = ensureSheetWithHeaders_(ss, MAIN_SHEET_NAME, MAIN_HEADERS);
    var map = getHeaderIndexMap_(mainSheet);
    var found = findTargetRowIndex_(mainSheet, map, rowNumber, unitId);
    rowNumber = found.rowNumber;
    var row = found.row;

    var existingClass = cellVal_(row, map, 'التصنيف (Owner/Broker)').trim();
    var existingDone = cellVal_(row, map, 'تم بواسطة السيلز').trim();
    if (existingDone !== '' || existingClass !== '') {
      throw new Error('عذراً، هذه الوحدة تم العمل عليها بالفعل (' + (existingDone || existingClass) + '). سيتم تحديث قائمتك وإخفاؤها.');
    }

    return executeMarkDoneInternal_(ss, mainSheet, map, rowNumber, row, session, customNote, prefixOverride);
  } finally {
    lock.releaseLock();
  }
}

function updateAndMarkUnitDone(token, rowNumber, unitId, updatesByHeader, customNote, prefixOverride) {
  var session = requireSession_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var mainSheet = ensureSheetWithHeaders_(ss, MAIN_SHEET_NAME, MAIN_HEADERS);
    var headers = mainSheet.getRange(1, 1, 1, mainSheet.getLastColumn()).getValues()[0].map(function(h) { return String(h || '').trim(); });
    var map = getHeaderIndexMap_(mainSheet);
    var found = findTargetRowIndex_(mainSheet, map, rowNumber, unitId);
    rowNumber = found.rowNumber;
    var row = found.row;

    var existingClass = cellVal_(row, map, 'التصنيف (Owner/Broker)').trim();
    var existingDone = cellVal_(row, map, 'تم بواسطة السيلز').trim();
    if (existingDone !== '' || existingClass !== '') {
      throw new Error('عذراً، هذه الوحدة تم العمل عليها بالفعل (' + (existingDone || existingClass) + '). سيتم تحديث قائمتك وإخفاؤها.');
    }

    var editResult = applyRowEdits_(mainSheet, map, headers, rowNumber, row, updatesByHeader);
    return executeMarkDoneInternal_(ss, mainSheet, map, rowNumber, editResult.cells, session, customNote, prefixOverride);
  } finally {
    lock.releaseLock();
  }
}
`;
}

export function generateAppsScriptIndexHtml(): string {
  const unitPrefixesLiteral = JSON.stringify(UNIT_CODE_PREFIXES);
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Shorouk_Data | بوابة فريق السيلز</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif; }
    body { margin: 0; background: #f8fafc; color: #0f172a; }
    .container { max-width: 1640px; margin: 0 auto; padding: 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 14px; }
    h1, h2, h3 { margin: 0 0 8px; }
    .muted { color: #64748b; font-size: 13px; }
    .btn { padding: 8px 14px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; font-weight: 600; font-size: 12px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
    .btn-primary { background: #0f766e; border-color: #0f766e; color: #fff; }
    .btn-done { background: #065f46; border-color: #065f46; color: #fff; padding: 5px 10px; font-size: 11px; }
    .btn-edit { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; padding: 5px 10px; font-size: 11px; }
    .btn-edit:hover { background: #dbeafe; }
    .btn-test { background: #fffbeb; border-color: #fcd34d; color: #b45309; padding: 5px 10px; font-size: 11px; }
    .btn-test:hover { background: #fef3c7; }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    input, select, textarea { padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 12px; background: #fff; }
    .grid-setup { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin: 16px 0; }
    .grid-edit { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin: 12px 0; }
    .setup-card { padding: 12px; border: 1px solid #e2e8f0; border-radius: 10px; background: #f8fafc; display: flex; flex-direction: column; gap: 8px; }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field label { font-size: 12px; font-weight: 600; color: #334155; }
    .toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    .table-wrap { overflow-x: auto; max-height: 75vh; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; border-left: 1px solid #f1f5f9; text-align: right; white-space: nowrap; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; position: sticky; top: 0; z-index: 2; }
    tr:hover td { background: #f8fafc; }
    .alert { padding: 10px 14px; border-radius: 8px; font-size: 13px; margin-bottom: 12px; }
    .alert-err { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
    .alert-ok { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
    .hidden { display: none !important; }
    .link-btn { color: #0f766e; font-weight: 600; text-decoration: none; }
    .link-btn:hover { text-decoration: underline; }
    .notes-cell { max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55); display: flex; align-items: center; justify-content: center; z-index: 50; padding: 16px; }
    .modal-box { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; max-width: 840px; width: 100%; max-height: 90vh; overflow-y: auto; padding: 20px; }
    .edit-meta-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 10px; font-size: 12px; }
    .prefix-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; margin-bottom: 10px; font-size: 12px; }
    .summary-pre { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; font-size: 12px; white-space: pre-wrap; line-height: 1.6; }
    .code-badge { display: inline-block; padding: 3px 8px; border-radius: 6px; background: #f1f5f9; border: 1px solid #cbd5e1; font-family: monospace; font-size: 11px; font-weight: 700; color: #0f172a; direction: ltr; }
    .prefix-cell-wrap { display: flex; align-items: center; gap: 6px; }
    .pill-list { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 12px; }
    .sec-tag { padding: 3px 8px; border-radius: 6px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; font-size: 11px; font-weight: 600; }
    .range-inputs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  </style>
</head>
<body>
  <div class="container">
    <div id="statusBox" class="alert hidden"></div>

    <!-- First-run Password + Google Form Setup Screen -->
    <div id="setupScreen" class="card hidden">
      <h2>تهيئة كلمات المرور وروابط الفورمز لفريق السيلز (أول تشغيل)</h2>
      <p class="muted">عيّن كلمة مرور لكل عضو سيلز (بدون فرح) وأدخل رابط Google Form الخاص بكل سيلز ليتم التسجيل فيه تلقائياً عند الضغط على Done، مع حفظ رينج الأرقام التسلسلية المخصص لكل سيلز.</p>
      <div id="setupFields" class="grid-setup"></div>
      <button id="saveSetupBtn" class="btn btn-primary" type="button">حفظ كلمات المرور وروابط الفورمز والبدء</button>
    </div>

    <!-- Login Screen -->
    <div id="loginScreen" class="card hidden" style="max-width: 440px; margin: 40px auto;">
      <h2>تسجيل دخول السيلز — Shorouk_Data</h2>
      <p class="muted">اختر اسمك وأدخل كلمة المرور الخاصة بك لتصنيف الوحدات (Owner / Broker)، اختبار تعبئة الفورم، أو إتمام التسجيل في Sales Landing وGoogle Form.</p>
      <div class="field" style="margin-top: 14px;">
        <label for="loginSalesSelect">اسم السيلز</label>
        <select id="loginSalesSelect"></select>
      </div>
      <div class="field" style="margin-top: 12px;">
        <label for="loginPasswordInput">كلمة المرور</label>
        <input id="loginPasswordInput" type="password" placeholder="أدخل كلمة المرور..." />
      </div>
      <button id="loginBtn" class="btn btn-primary" type="button" style="width: 100%; margin-top: 16px;">دخول</button>
    </div>

    <!-- Main Sales Dashboard -->
    <div id="dashboardScreen" class="hidden">
      <div class="card toolbar">
        <div>
          <h1 style="font-size: 18px;">Shorouk_Data — الوحدات المتاحة للسيلز (جميع الأعمدة)</h1>
          <div id="userBanner" class="muted"></div>
          <div class="muted" style="margin-top: 2px;">تُخفى الوحدة فوراً بمجرد اختيار Owner أو Broker أو Done. يمكنك تعديل التفاصيل أو تجربة تعبئة الفورم (33 قسم) وتحديد كود النوع (من النوع) قبل التنفيذ.</div>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
          <span id="countBanner" class="muted" style="font-weight: 600;"></span>
          <input id="searchBox" type="search" placeholder="بحث في جميع الأعمدة..." />
          <button id="rangesSettingsBtn" class="btn" type="button">أرقام السيلز (Ranges)</button>
          <button id="formsSettingsBtn" class="btn" type="button">روابط Google Forms</button>
          <button id="refreshBtn" class="btn" type="button">تحديث</button>
          <button id="logoutBtn" class="btn" type="button">خروج</button>
        </div>
      </div>

      <div class="card table-wrap">
        <table>
          <thead>
            <tr id="unitsTheadRow"></tr>
          </thead>
          <tbody id="unitsTbody"></tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- Modal 1: Configure Google Form URL for each sales rep -->
  <div id="formsModal" class="modal-backdrop hidden">
    <div class="modal-box">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <h3>روابط Google Forms الخاصة بكل سيلز</h3>
        <button id="closeFormsModalBtn" class="btn" type="button">إغلاق</button>
      </div>
      <p class="muted">أضف أو حدّث رابط Google Form الخاص بكل سيلز (سواء /viewform أو /edit أو forms.gle) ليُسجّل تلقائياً عند الضغط على Done.</p>
      <div id="formsModalFields" class="grid-setup"></div>
      <div style="display: flex; justify-content: flex-end; gap: 8px;">
        <button id="saveFormsBtn" class="btn btn-primary" type="button">حفظ الروابط</button>
      </div>
    </div>
  </div>

  <!-- Modal 1B: Configure Sales Range Numbers -->
  <div id="rangesModal" class="modal-backdrop hidden">
    <div class="modal-box">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <h3>إعدادات رينج الأرقام التسلسلية للسيلز</h3>
        <button id="closeRangesModalBtn" class="btn" type="button">إغلاق</button>
      </div>
      <p class="muted">يتم دمج الرقم التسلسلي القادم للسيلز مع بادئة النوع (من النوع) مثل FA100000 + 501 = FA100501 عند الضغط على Done.</p>
      <div id="rangesModalFields" class="grid-setup"></div>
      <div style="display: flex; justify-content: flex-end; gap: 8px;">
        <button id="saveRangesBtn" class="btn btn-primary" type="button">حفظ الرينجات</button>
      </div>
    </div>
  </div>

  <!-- Modal 2: Done -> Google Form Registration / Prefilled Launch -->
  <div id="doneFormModal" class="modal-backdrop hidden">
    <div class="modal-box">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <h3>تسجيل الوحدة في فورم السيلز</h3>
        <button id="closeDoneFormModalBtn" class="btn" type="button">إغلاق</button>
      </div>
      <p id="doneFormMessage" class="muted"></p>
      <pre id="doneFormSummary" class="summary-pre"></pre>
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 12px;">
        <button id="copySummaryBtn" class="btn" type="button">نسخ بيانات الوحدة</button>
        <a id="openSalesFormLink" class="btn btn-primary hidden" href="#" target="_blank" rel="noopener noreferrer">فتح الفورم المعبّأ لإكمال التسجيل</a>
      </div>
    </div>
  </div>

  <!-- Modal 2B: Dry-Run Test Form Fill Results -->
  <div id="testFormModal" class="modal-backdrop hidden">
    <div class="modal-box">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <h3>نتيجة اختبار تعبئة الفورم (بدون حفظ أو استهلاك رقم)</h3>
        <button id="closeTestFormModalBtn" class="btn" type="button">إغلاق</button>
      </div>
      <div id="testFormMeta" class="alert alert-ok"></div>
      <div style="font-size: 12px; font-weight: 700; color: #334155;">الأقسام المتفرعة التي سيمر بها المسار الشرطي:</div>
      <div id="testFormSectionsWrap" class="pill-list"></div>
      <div class="table-wrap" style="max-height: 36vh; border: 1px solid #e2e8f0; border-radius: 8px;">
        <table>
          <thead>
            <tr>
              <th>رقم القسم</th>
              <th>السؤال في الفورم</th>
              <th>القيمة التي سيتم تعبئتها</th>
            </tr>
          </thead>
          <tbody id="testFormFieldsTbody"></tbody>
        </table>
      </div>
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 12px;">
        <span class="muted">هذه المعاينة لا تغيّر الشيت ولا تستهلك رقم السيلز.</span>
        <a id="openTestPrefilledLink" class="btn btn-primary hidden" href="#" target="_blank" rel="noopener noreferrer">فتح رابط المعاينة المعبّأ في الفورم</a>
      </div>
    </div>
  </div>

  <!-- Modal 3: Edit / Complete Unit Details After Calling Owner -->
  <div id="editUnitModal" class="modal-backdrop hidden">
    <div class="modal-box">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <h3>تعديل واستكمال بيانات الوحدة (بعد التواصل مع المالك)</h3>
        <button id="closeEditModalBtn" class="btn" type="button">إغلاق</button>
      </div>
      <p class="muted" style="margin-bottom: 10px;">اتصل بالمالك أو راسله واتساب لاستكمال أي بيانات غير محددة، ثم اختر تصنيف الكود (من النوع) واختبر الفورم أو نفّذ التصنيف / Done مباشرة.</p>
      <div class="edit-meta-bar">
        <div id="editModalMetaInfo" style="font-weight: 600; color: #334155;"></div>
        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
          <a id="editModalTelLink" class="btn hidden" href="#">اتصال بالمالك</a>
          <a id="editModalWaLink" class="btn hidden" href="#" target="_blank" rel="noopener noreferrer">واتساب</a>
          <a id="editModalAdLink" class="btn hidden" href="#" target="_blank" rel="noopener noreferrer">فتح الإعلان</a>
        </div>
      </div>
      <div class="prefix-bar">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <label for="editPrefixSelect" style="font-weight: 700; color: #0f766e;">تصنيف الكود (من النوع):</label>
          <select id="editPrefixSelect"></select>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <span class="muted">الكود المتوقع:</span>
          <span id="editCodePreview" class="code-badge"></span>
        </div>
      </div>
      <div id="editUnitFields" class="grid-edit"></div>
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 14px; border-top: 1px solid #e2e8f0; padding-top: 12px;">
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button id="cancelEditBtn" class="btn" type="button">إلغاء</button>
          <button id="testEditFormBtn" class="btn btn-test" type="button" style="padding: 8px 12px; font-size: 12px;">اختبار الفورم بالبيانات الحالية</button>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button id="saveEditOnlyBtn" class="btn btn-primary" type="button">حفظ التعديلات في الشيت</button>
          <button id="saveEditOwnerBtn" class="btn" type="button">حفظ + Owner</button>
          <button id="saveEditBrokerBtn" class="btn" type="button">حفظ + Broker</button>
          <button id="saveEditDoneBtn" class="btn btn-done" type="button" style="padding: 8px 14px; font-size: 12px;">حفظ + Done (Form &amp; Landing)</button>
        </div>
      </div>
    </div>
  </div>

  <datalist id="dl-direction">
    <option value="امامي"></option>
    <option value="خلفي"></option>
    <option value="بحري"></option>
    <option value="قبلي"></option>
    <option value="شرقي"></option>
    <option value="غربي"></option>
    <option value="ناصية"></option>
    <option value="غير محدد"></option>
  </datalist>
  <datalist id="dl-finishing">
    <option value="متشطب"></option>
    <option value="نصف تشطيب"></option>
    <option value="على الطوب"></option>
    <option value="تشطيب شركة"></option>
    <option value="غير محدد"></option>
  </datalist>
  <datalist id="dl-floor">
    <option value="ارضي"></option>
    <option value="ارضي بجاردن"></option>
    <option value="الاول"></option>
    <option value="الثاني"></option>
    <option value="الثالث"></option>
    <option value="الرابع"></option>
    <option value="الخامس"></option>
    <option value="السادس"></option>
    <option value="الروف"></option>
    <option value="غير محدد"></option>
  </datalist>

  <script>
    var UNIT_CODE_PREFIXES = ${unitPrefixesLiteral};
    var sessionToken = '';
    var currentUser = null;
    var sheetHeaders = [];
    var allUnits = [];
    var roster = [];
    var autoRefreshTimer = null;
    var activeEditUnit = null;
    var editPrefixManuallyChanged = false;

    function showStatus(msg, isError) {
      var box = document.getElementById('statusBox');
      box.textContent = msg;
      box.className = 'alert ' + (isError ? 'alert-err' : 'alert-ok');
    }

    function clearStatus() {
      var box = document.getElementById('statusBox');
      box.className = 'alert hidden';
      box.textContent = '';
    }

    function updateUserBanner() {
      if (!currentUser) return;
      var rangeTxt = '';
      if (currentUser.range) {
        rangeTxt = ' | رينج الأرقام: ' + currentUser.range.from + '-' + currentUser.range.to + ' (القادم: ' + currentUser.range.next + ')';
      }
      document.getElementById('userBanner').textContent =
        'مسجل باسم: ' + currentUser.salesName +
        (currentUser.salesPhone ? (' | ' + currentUser.salesPhone) : '') +
        rangeTxt +
        (currentUser.formUrl ? ' | الفورم مربوط' : ' | بدون رابط فورم بعد');
    }

    function normalizeArClient(text) {
      return String(text || '')
        .trim()
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/\\s+/g, ' ');
    }

    function getCellByHeaderClient(cells, headerName) {
      var idx = sheetHeaders.indexOf(headerName);
      if (idx === -1 || !cells || idx >= cells.length) return '';
      return String(cells[idx] || '');
    }

    function inferUnitTypeClient(cells) {
      var hay = (
        getCellByHeaderClient(cells, 'المنطقة') + ' ' +
        getCellByHeaderClient(cells, 'الدور') + ' ' +
        getCellByHeaderClient(cells, 'ملحوظات')
      ).toLowerCase();
      if (hay.indexOf('دوبلكس') !== -1 || hay.indexOf('duplex') !== -1) return 'دوبلكس';
      if (hay.indexOf('فيلا') !== -1 || hay.indexOf('توين') !== -1 || hay.indexOf('تاون') !== -1) return 'فيلا كاملة للبيع';
      if (hay.indexOf('أرض') !== -1 || hay.indexOf('ارض') !== -1) return 'قطعة ارض';
      if (hay.indexOf('عمارة') !== -1 || hay.indexOf('عماره') !== -1) return 'عماره كاملة للبيع';
      if (hay.indexOf('محل') !== -1 || hay.indexOf('تجاري') !== -1) return 'محل تجاري';
      return 'شقة';
    }

    function inferLocationCatClient(region) {
      var r = normalizeArClient(region);
      if (r.indexOf('كمبوند') !== -1 || r.indexOf('بروج') !== -1 || r.indexOf('باتيو') !== -1 || r.indexOf('وصال') !== -1 || r.indexOf('ديفينا') !== -1 || r.indexOf('معادي فيو') !== -1 || r.indexOf('سوديك') !== -1 || r.indexOf('بريفادو') !== -1 || r.indexOf('مدينتي') !== -1) {
        return 'كمبوند';
      }
      if (r.indexOf('اسكان') !== -1 || r.indexOf('شباب') !== -1 || r.indexOf('اجتماعي') !== -1 || r.indexOf('عائلي') !== -1) {
        return 'إسكان اجتماعي وعائلي';
      }
      if (r.indexOf('حي') !== -1) {
        return 'احياء';
      }
      return 'مناطق';
    }

    function inferPrefixCodeClient(cells) {
      var unitType = inferUnitTypeClient(cells);
      var region = getCellByHeaderClient(cells, 'المنطقة');
      var locCat = inferLocationCatClient(region);
      var finNorm = normalizeArClient(getCellByHeaderClient(cells, 'نوع التشطيب'));
      var dirNorm = normalizeArClient(getCellByHeaderClient(cells, 'الاتجاه'));

      var isHalf = (finNorm.indexOf('نصف') !== -1 || finNorm.indexOf('طوب') !== -1 || finNorm.indexOf('محاره') !== -1);
      var isFinished = !isHalf && finNorm !== '' && finNorm !== 'غير محدد';
      var isBack = (dirNorm.indexOf('خلفي') !== -1);

      if (unitType === 'قطعة ارض') return 'G100000';
      if (unitType === 'عماره كاملة للبيع') return 'P100000';
      if (unitType === 'فيلا كاملة للبيع') return isFinished ? 'VF100000' : 'V100000';
      if (unitType === 'محل تجاري') return isFinished ? 'COF100000' : 'CO100000';

      if (unitType === 'دوبلكس') {
        if (locCat === 'كمبوند') return isFinished ? 'FDK400000' : 'DK400000';
        if (locCat === 'احياء') {
          if (isFinished) return isBack ? 'DFA600000' : 'DFA500000';
          return isBack ? 'DA600000' : 'DA500000';
        }
        if (isFinished) return isBack ? 'DF800000' : 'DF700000';
        return isBack ? 'D800000' : 'D700000';
      }

      if (locCat === 'كمبوند') return isFinished ? 'KF300000' : 'K300000';
      if (locCat === 'إسكان اجتماعي وعائلي') return isFinished ? 'FH100000' : 'H100000';
      if (locCat === 'احياء') {
        if (isFinished) return isBack ? 'FA200000' : 'FA100000';
        return isBack ? 'A200000' : 'A100000';
      }
      if (isFinished) return isBack ? 'F200000' : 'F100000';
      return isBack ? '200000' : '100000';
    }

    function formatUnitCodeClient(prefixCode, seqNumber) {
      var target = String(prefixCode || '').trim().toUpperCase();
      var seq = Math.max(0, Math.floor(Number(seqNumber) || 0));
      for (var i = 0; i < UNIT_CODE_PREFIXES.length; i++) {
        if (UNIT_CODE_PREFIXES[i].code.toUpperCase() === target) {
          return String(UNIT_CODE_PREFIXES[i].alpha || '') + String(Number(UNIT_CODE_PREFIXES[i].base || 100000) + seq);
        }
      }
      var m = target.match(/^([A-Z]*)(\\d+)$/);
      if (m) return m[1] + String(Number(m[2]) + seq);
      return String(100000 + seq);
    }

    function populatePrefixSelectElement(selectEl, selectedCode) {
      selectEl.textContent = '';
      UNIT_CODE_PREFIXES.forEach(function(rule) {
        var opt = document.createElement('option');
        opt.value = rule.code;
        opt.textContent = rule.code + ' — ' + rule.label;
        selectEl.appendChild(opt);
      });
      selectEl.value = selectedCode || '100000';
    }

    function isAnyModalOpen() {
      return ['editUnitModal', 'testFormModal', 'rangesModal', 'formsModal', 'doneFormModal'].some(function(id) {
        var el = document.getElementById(id);
        return el && !el.classList.contains('hidden');
      });
    }

    function boot() {
      google.script.run
        .withSuccessHandler(function(list) {
          roster = list || [];
          populateRosterControls();
          google.script.run
            .withSuccessHandler(function(ready) {
              if (ready) {
                document.getElementById('loginScreen').classList.remove('hidden');
              } else {
                document.getElementById('setupScreen').classList.remove('hidden');
              }
            })
            .withFailureHandler(function(err) { showStatus(err.message, true); })
            .isPasswordsInitialized();
        })
        .withFailureHandler(function(err) { showStatus(err.message, true); })
        .getSalesRoster();
    }

    function populateRosterControls() {
      var select = document.getElementById('loginSalesSelect');
      var setupWrap = document.getElementById('setupFields');
      select.textContent = '';
      setupWrap.textContent = '';

      roster.forEach(function(member) {
        var rangeTxt = (member.rangeFrom && member.rangeTo) ? (' [' + member.rangeFrom + '-' + member.rangeTo + ']') : '';
        var opt = document.createElement('option');
        opt.value = member.name;
        opt.textContent = (member.phone ? (member.name + ' (' + member.phone + ')') : member.name) + rangeTxt;
        select.appendChild(opt);

        var card = document.createElement('div');
        card.className = 'setup-card';

        var pwdField = document.createElement('div');
        pwdField.className = 'field';
        var label = document.createElement('label');
        label.textContent = (member.phone ? (member.name + ' — ' + member.phone) : member.name) + (member.rangeFrom ? (' (رينج: ' + member.rangeFrom + '-' + member.rangeTo + ')') : '');
        var input = document.createElement('input');
        input.type = 'password';
        input.placeholder = 'كلمة مرور ' + member.name;
        input.setAttribute('data-sales-name', member.name);
        pwdField.appendChild(label);
        pwdField.appendChild(input);
        card.appendChild(pwdField);

        var formField = document.createElement('div');
        formField.className = 'field';
        var formLabel = document.createElement('label');
        formLabel.textContent = 'رابط Google Form (اختياري الآن)';
        var formInput = document.createElement('input');
        formInput.type = 'url';
        formInput.dir = 'ltr';
        formInput.placeholder = 'https://docs.google.com/forms/...';
        formInput.setAttribute('data-form-sales-name', member.name);
        formField.appendChild(formLabel);
        formField.appendChild(formInput);
        card.appendChild(formField);

        setupWrap.appendChild(card);
      });
    }

    document.getElementById('saveSetupBtn').addEventListener('click', function() {
      clearStatus();
      var pwdInputs = document.querySelectorAll('#setupFields input[data-sales-name]');
      var formInputs = document.querySelectorAll('#setupFields input[data-form-sales-name]');
      var pwdMap = {};
      var formMap = {};
      pwdInputs.forEach(function(inp) {
        pwdMap[inp.getAttribute('data-sales-name')] = inp.value;
      });
      formInputs.forEach(function(inp) {
        formMap[inp.getAttribute('data-form-sales-name')] = inp.value;
      });
      var btn = document.getElementById('saveSetupBtn');
      btn.disabled = true;
      google.script.run
        .withSuccessHandler(function() {
          btn.disabled = false;
          document.getElementById('setupScreen').classList.add('hidden');
          document.getElementById('loginScreen').classList.remove('hidden');
          showStatus('تم حفظ كلمات المرور وروابط الفورمز بنجاح. يمكنك تسجيل الدخول الآن.', false);
        })
        .withFailureHandler(function(err) {
          btn.disabled = false;
          showStatus(err.message, true);
        })
        .initializeSalesPasswords(pwdMap, formMap);
    });

    document.getElementById('loginBtn').addEventListener('click', function() {
      clearStatus();
      var salesName = document.getElementById('loginSalesSelect').value;
      var password = document.getElementById('loginPasswordInput').value;
      var btn = document.getElementById('loginBtn');
      btn.disabled = true;
      google.script.run
        .withSuccessHandler(function(res) {
          btn.disabled = false;
          sessionToken = res.token;
          currentUser = res;
          document.getElementById('loginScreen').classList.add('hidden');
          document.getElementById('dashboardScreen').classList.remove('hidden');
          updateUserBanner();
          loadUnits();
          if (autoRefreshTimer) clearInterval(autoRefreshTimer);
          autoRefreshTimer = setInterval(function() {
            if (sessionToken && !isAnyModalOpen()) {
              loadUnits();
            }
          }, 20000);
        })
        .withFailureHandler(function(err) {
          btn.disabled = false;
          showStatus(err.message, true);
        })
        .loginSales(salesName, password);
    });

    document.getElementById('logoutBtn').addEventListener('click', function() {
      sessionToken = '';
      currentUser = null;
      if (autoRefreshTimer) {
        clearInterval(autoRefreshTimer);
        autoRefreshTimer = null;
      }
      document.getElementById('dashboardScreen').classList.add('hidden');
      document.getElementById('loginScreen').classList.remove('hidden');
      document.getElementById('loginPasswordInput').value = '';
      clearStatus();
    });

    document.getElementById('formsSettingsBtn').addEventListener('click', function() {
      google.script.run
        .withSuccessHandler(function(formsMap) {
          var wrap = document.getElementById('formsModalFields');
          wrap.textContent = '';
          roster.forEach(function(member) {
            var field = document.createElement('div');
            field.className = 'field';
            var label = document.createElement('label');
            label.textContent = member.phone ? (member.name + ' (' + member.phone + ')') : member.name;
            var inp = document.createElement('input');
            inp.type = 'url';
            inp.dir = 'ltr';
            inp.value = (formsMap && formsMap[member.name]) || '';
            inp.placeholder = 'https://docs.google.com/forms/...';
            inp.setAttribute('data-edit-form-name', member.name);
            field.appendChild(label);
            field.appendChild(inp);
            wrap.appendChild(field);
          });
          document.getElementById('formsModal').classList.remove('hidden');
        })
        .withFailureHandler(function(err) { showStatus(err.message, true); })
        .getSalesForms(sessionToken);
    });

    document.getElementById('closeFormsModalBtn').addEventListener('click', function() {
      document.getElementById('formsModal').classList.add('hidden');
    });

    document.getElementById('saveFormsBtn').addEventListener('click', function() {
      var inputs = document.querySelectorAll('#formsModalFields input[data-edit-form-name]');
      var map = {};
      inputs.forEach(function(inp) {
        map[inp.getAttribute('data-edit-form-name')] = inp.value;
      });
      var btn = document.getElementById('saveFormsBtn');
      btn.disabled = true;
      google.script.run
        .withSuccessHandler(function(saved) {
          btn.disabled = false;
          document.getElementById('formsModal').classList.add('hidden');
          if (currentUser) {
            currentUser.formUrl = saved[currentUser.salesName] || '';
            updateUserBanner();
          }
          showStatus('تم حفظ روابط Google Forms بنجاح.', false);
        })
        .withFailureHandler(function(err) {
          btn.disabled = false;
          showStatus(err.message, true);
        })
        .saveSalesForms(sessionToken, map);
    });

    document.getElementById('rangesSettingsBtn').addEventListener('click', function() {
      google.script.run
        .withSuccessHandler(function(rangesMap) {
          var wrap = document.getElementById('rangesModalFields');
          wrap.textContent = '';
          roster.forEach(function(member) {
            var r = (rangesMap && rangesMap[member.name]) || {
              from: member.rangeFrom || 1,
              to: member.rangeTo || 50,
              next: member.rangeFrom || 1
            };
            var card = document.createElement('div');
            card.className = 'setup-card';
            var title = document.createElement('div');
            title.style.fontWeight = '700';
            title.style.fontSize = '12px';
            title.textContent = member.phone ? (member.name + ' (' + member.phone + ')') : member.name;
            card.appendChild(title);

            var grid = document.createElement('div');
            grid.className = 'range-inputs';

            [
              { key: 'from', label: 'من', val: r.from },
              { key: 'to', label: 'إلى', val: r.to },
              { key: 'next', label: 'الرقم القادم', val: r.next }
            ].forEach(function(def) {
              var f = document.createElement('div');
              f.className = 'field';
              var lbl = document.createElement('label');
              lbl.textContent = def.label;
              var inp = document.createElement('input');
              inp.type = 'number';
              inp.min = '1';
              inp.dir = 'ltr';
              inp.value = String(def.val);
              inp.setAttribute('data-range-sales', member.name);
              inp.setAttribute('data-range-key', def.key);
              f.appendChild(lbl);
              f.appendChild(inp);
              grid.appendChild(f);
            });

            card.appendChild(grid);
            wrap.appendChild(card);
          });
          document.getElementById('rangesModal').classList.remove('hidden');
        })
        .withFailureHandler(function(err) { showStatus(err.message, true); })
        .getSalesRanges(sessionToken);
    });

    document.getElementById('closeRangesModalBtn').addEventListener('click', function() {
      document.getElementById('rangesModal').classList.add('hidden');
    });

    document.getElementById('saveRangesBtn').addEventListener('click', function() {
      var inputs = document.querySelectorAll('#rangesModalFields input[data-range-sales]');
      var map = {};
      inputs.forEach(function(inp) {
        var name = inp.getAttribute('data-range-sales');
        var key = inp.getAttribute('data-range-key');
        if (!map[name]) map[name] = {};
        map[name][key] = Number(inp.value);
      });
      var btn = document.getElementById('saveRangesBtn');
      btn.disabled = true;
      google.script.run
        .withSuccessHandler(function(saved) {
          btn.disabled = false;
          document.getElementById('rangesModal').classList.add('hidden');
          if (currentUser && saved && saved[currentUser.salesName]) {
            currentUser.range = saved[currentUser.salesName];
            updateUserBanner();
            renderTable();
          }
          showStatus('تم حفظ رينجات الأرقام التسلسلية للسيلز بنجاح.', false);
        })
        .withFailureHandler(function(err) {
          btn.disabled = false;
          showStatus(err.message, true);
        })
        .saveSalesRanges(sessionToken, map);
    });

    document.getElementById('closeDoneFormModalBtn').addEventListener('click', function() {
      document.getElementById('doneFormModal').classList.add('hidden');
    });

    document.getElementById('closeTestFormModalBtn').addEventListener('click', function() {
      document.getElementById('testFormModal').classList.add('hidden');
    });

    document.getElementById('copySummaryBtn').addEventListener('click', function() {
      var text = document.getElementById('doneFormSummary').textContent || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function() {
          showStatus('تم نسخ تفاصيل الوحدة وجاهزة للصق في الفورم.', false);
        });
      }
    });

    document.getElementById('refreshBtn').addEventListener('click', loadUnits);
    document.getElementById('searchBox').addEventListener('input', renderTable);

    function loadUnits() {
      google.script.run
        .withSuccessHandler(function(payload) {
          sheetHeaders = (payload && payload.headers) ? payload.headers : [];
          allUnits = (payload && payload.units) ? payload.units : [];
          renderHeaders();
          renderTable();
        })
        .withFailureHandler(function(err) { showStatus(err.message, true); })
        .getDashboardUnits(sessionToken);
    }

    var READ_ONLY_CLIENT_HEADERS = {
      'ID': true,
      'تاريخ التجميع': true,
      'المصدر': true,
      'رابط الإعلان': true,
      'التصنيف (Owner/Broker)': true,
      'تم بواسطة السيلز': true,
      'تاريخ الإغلاق': true
    };
    var TRI_STATE_HEADERS = {
      'عداد مياه': true,
      'عداد كهرباء': true,
      'عداد غاز': true,
      'اسانسير': true,
      'جراج': true,
      'توكيل بيع': true
    };
    var DATALIST_MAP = {
      'الاتجاه': 'dl-direction',
      'نوع التشطيب': 'dl-finishing',
      'الدور': 'dl-floor'
    };

    function updateEditModalPhoneLinks(phoneVal) {
      var telEl = document.getElementById('editModalTelLink');
      var waEl = document.getElementById('editModalWaLink');
      var digits = String(phoneVal || '').replace(/[^\\d]/g, '');
      if (digits.length >= 7 && !/x/i.test(String(phoneVal || ''))) {
        telEl.href = 'tel:' + digits;
        telEl.classList.remove('hidden');
        if (/^01[0125]\\d{8}$/.test(digits)) {
          waEl.href = 'https://wa.me/2' + digits;
          waEl.classList.remove('hidden');
        } else {
          waEl.classList.add('hidden');
        }
      } else {
        telEl.classList.add('hidden');
        waEl.classList.add('hidden');
      }
    }

    function setEditModalBusy(busy) {
      ['closeEditModalBtn', 'cancelEditBtn', 'testEditFormBtn', 'saveEditOnlyBtn', 'saveEditOwnerBtn', 'saveEditBrokerBtn', 'saveEditDoneBtn'].forEach(function(id) {
        var el = document.getElementById(id);
        if (el) el.disabled = busy;
      });
    }

    function closeEditUnitModal() {
      activeEditUnit = null;
      editPrefixManuallyChanged = false;
      document.getElementById('editUnitModal').classList.add('hidden');
      setEditModalBusy(false);
    }

    function collectEditModalUpdates() {
      var updates = {};
      var controls = document.querySelectorAll('#editUnitFields [data-edit-header]');
      controls.forEach(function(el) {
        var headerName = el.getAttribute('data-edit-header');
        if (headerName) updates[headerName] = el.value;
      });
      return updates;
    }

    function refreshEditCodePreview() {
      if (!activeEditUnit) return;
      var selectEl = document.getElementById('editPrefixSelect');
      var badgeEl = document.getElementById('editCodePreview');
      if (!editPrefixManuallyChanged) {
        var updates = collectEditModalUpdates();
        var mergedCells = (activeEditUnit.cells || []).slice();
        for (var key in updates) {
          if (Object.prototype.hasOwnProperty.call(updates, key)) {
            var idx = sheetHeaders.indexOf(key);
            if (idx !== -1) mergedCells[idx] = updates[key];
          }
        }
        selectEl.value = inferPrefixCodeClient(mergedCells);
      }
      var nextSeq = (currentUser && currentUser.range && currentUser.range.next) ? currentUser.range.next : 1;
      badgeEl.textContent = formatUnitCodeClient(selectEl.value, nextSeq);
    }

    document.getElementById('editPrefixSelect').addEventListener('change', function() {
      editPrefixManuallyChanged = true;
      var chosen = document.getElementById('editPrefixSelect').value;
      if (activeEditUnit) {
        activeEditUnit.selectedPrefix = chosen;
      }
      var nextSeq = (currentUser && currentUser.range && currentUser.range.next) ? currentUser.range.next : 1;
      document.getElementById('editCodePreview').textContent = formatUnitCodeClient(chosen, nextSeq);
    });

    function openTestFormDialog(res) {
      if (res && res.range && currentUser) {
        currentUser.range = res.range;
        updateUserBanner();
      }
      var metaEl = document.getElementById('testFormMeta');
      metaEl.className = 'alert ' + (res && res.formConfigured ? 'alert-ok' : 'alert-err');
      var codeTxt = res && res.unitCode ? (' | الكود المتوقع: ' + res.unitCode) : '';
      var modeTxt = res && res.mode ? (' | الوضع: ' + res.mode) : '';
      metaEl.textContent = (res && res.formMessage ? res.formMessage : 'نتيجة الفحص') + codeTxt + modeTxt;

      var secWrap = document.getElementById('testFormSectionsWrap');
      secWrap.textContent = '';
      var secs = (res && res.visitedSections) ? res.visitedSections : [];
      if (secs.length === 0) {
        var emptySec = document.createElement('span');
        emptySec.className = 'muted';
        emptySec.textContent = 'لم يتم قراءة أقسام (تأكد من ربط رابط الفورم الصحيح).';
        secWrap.appendChild(emptySec);
      } else {
        secs.forEach(function(secTitle) {
          var tag = document.createElement('span');
          tag.className = 'sec-tag';
          tag.textContent = secTitle;
          secWrap.appendChild(tag);
        });
      }

      var tbody = document.getElementById('testFormFieldsTbody');
      tbody.textContent = '';
      var fields = (res && res.matchedFields) ? res.matchedFields : [];
      if (fields.length === 0) {
        var trEmpty = document.createElement('tr');
        var tdEmpty = document.createElement('td');
        tdEmpty.colSpan = 3;
        tdEmpty.className = 'muted';
        tdEmpty.textContent = 'لا توجد حقول معبّأة للعرض.';
        trEmpty.appendChild(tdEmpty);
        tbody.appendChild(trEmpty);
      } else {
        fields.forEach(function(item) {
          var tr = document.createElement('tr');
          var tdSec = document.createElement('td');
          tdSec.textContent = 'قسم ' + item.section;
          var tdTitle = document.createElement('td');
          tdTitle.textContent = item.title || '';
          var tdVal = document.createElement('td');
          tdVal.style.whiteSpace = 'normal';
          tdVal.textContent = item.value || '';
          tr.appendChild(tdSec);
          tr.appendChild(tdTitle);
          tr.appendChild(tdVal);
          tbody.appendChild(tr);
        });
      }

      var previewLink = document.getElementById('openTestPrefilledLink');
      var targetUrl = res ? (res.prefilledUrl || res.formUrl || '') : '';
      if (isSafeHttpUrl(targetUrl)) {
        previewLink.href = targetUrl;
        previewLink.classList.remove('hidden');
      } else {
        previewLink.classList.add('hidden');
      }

      document.getElementById('testFormModal').classList.remove('hidden');
    }

    function openEditUnitModal(u) {
      activeEditUnit = u;
      editPrefixManuallyChanged = Boolean(u.selectedPrefix && u.selectedPrefix !== inferPrefixCodeClient(u.cells || []));
      var cells = u.cells || [];
      var fieldsWrap = document.getElementById('editUnitFields');
      fieldsWrap.textContent = '';

      var idVal = u.id || '';
      var sourceVal = '';
      var adUrlVal = '';
      var phoneVal = '';

      sheetHeaders.forEach(function(headerName, idx) {
        var val = idx < cells.length ? String(cells[idx] || '') : '';
        if (headerName === 'المصدر') sourceVal = val;
        if (headerName === 'رابط الإعلان') adUrlVal = val;
        if (headerName === 'رقم التواصل' || headerName === 'رقم التليفون' || headerName === 'التليفون') {
          if (!phoneVal) phoneVal = val;
        }
      });

      document.getElementById('editModalMetaInfo').textContent =
        'ID: ' + idVal + (sourceVal ? (' | المصدر: ' + sourceVal) : '');
      updateEditModalPhoneLinks(phoneVal);

      var adLinkEl = document.getElementById('editModalAdLink');
      if (isSafeHttpUrl(adUrlVal)) {
        adLinkEl.href = adUrlVal;
        adLinkEl.classList.remove('hidden');
      } else {
        adLinkEl.classList.add('hidden');
      }

      var initialPrefix = u.selectedPrefix || inferPrefixCodeClient(cells);
      populatePrefixSelectElement(document.getElementById('editPrefixSelect'), initialPrefix);

      sheetHeaders.forEach(function(headerName, idx) {
        if (!headerName || READ_ONLY_CLIENT_HEADERS[headerName]) return;
        var currentVal = idx < cells.length ? String(cells[idx] || '') : '';
        var field = document.createElement('div');
        field.className = 'field';
        if (headerName === 'ملحوظات' || headerName === 'معلومات السيلز والعمولة') {
          field.style.gridColumn = '1 / -1';
        }

        var label = document.createElement('label');
        label.textContent = headerName;
        field.appendChild(label);

        if (TRI_STATE_HEADERS[headerName]) {
          var sel = document.createElement('select');
          sel.setAttribute('data-edit-header', headerName);
          var opts = ['غير محدد', 'نعم', 'لا'];
          if (currentVal && opts.indexOf(currentVal) === -1) {
            opts.unshift(currentVal);
          }
          opts.forEach(function(optVal) {
            var o = document.createElement('option');
            o.value = optVal;
            o.textContent = optVal;
            sel.appendChild(o);
          });
          sel.value = currentVal || 'غير محدد';
          sel.addEventListener('change', refreshEditCodePreview);
          field.appendChild(sel);
        } else if (headerName === 'ملحوظات' || headerName === 'معلومات السيلز والعمولة') {
          var ta = document.createElement('textarea');
          ta.rows = 2;
          ta.value = currentVal;
          ta.placeholder = 'أضف ' + headerName + '...';
          ta.setAttribute('data-edit-header', headerName);
          ta.addEventListener('input', refreshEditCodePreview);
          field.appendChild(ta);
        } else {
          var inp = document.createElement('input');
          var isPhone = (headerName === 'رقم التواصل' || headerName === 'رقم التليفون' || headerName === 'التليفون');
          inp.type = isPhone ? 'tel' : 'text';
          if (isPhone) {
            inp.dir = 'ltr';
            inp.addEventListener('input', function() {
              updateEditModalPhoneLinks(inp.value);
            });
          } else {
            inp.addEventListener('input', refreshEditCodePreview);
          }
          if (DATALIST_MAP[headerName]) {
            inp.setAttribute('list', DATALIST_MAP[headerName]);
          }
          inp.value = currentVal;
          inp.placeholder = headerName;
          inp.setAttribute('data-edit-header', headerName);
          field.appendChild(inp);
        }

        fieldsWrap.appendChild(field);
      });

      refreshEditCodePreview();
      setEditModalBusy(false);
      document.getElementById('editUnitModal').classList.remove('hidden');
    }

    document.getElementById('closeEditModalBtn').addEventListener('click', closeEditUnitModal);
    document.getElementById('cancelEditBtn').addEventListener('click', closeEditUnitModal);

    document.getElementById('testEditFormBtn').addEventListener('click', function() {
      if (!activeEditUnit) return;
      var targetUnit = activeEditUnit;
      var updates = collectEditModalUpdates();
      var chosenPrefix = document.getElementById('editPrefixSelect').value;
      setEditModalBusy(true);
      google.script.run
        .withSuccessHandler(function(res) {
          setEditModalBusy(false);
          openTestFormDialog(res);
        })
        .withFailureHandler(function(err) {
          setEditModalBusy(false);
          showStatus(err.message, true);
        })
        .testUnitFormFill(sessionToken, targetUnit.rowNumber, targetUnit.id, chosenPrefix, updates);
    });

    document.getElementById('saveEditOnlyBtn').addEventListener('click', function() {
      if (!activeEditUnit) return;
      var targetUnit = activeEditUnit;
      var updates = collectEditModalUpdates();
      var chosenPrefix = document.getElementById('editPrefixSelect').value;
      setEditModalBusy(true);
      google.script.run
        .withSuccessHandler(function(res) {
          if (res && res.cells) {
            allUnits = allUnits.map(function(item) {
              if (item.rowNumber === targetUnit.rowNumber || item.id === targetUnit.id) {
                return {
                  rowNumber: res.rowNumber || item.rowNumber,
                  id: res.id || item.id,
                  classification: item.classification,
                  doneBySales: item.doneBySales,
                  doneAt: item.doneAt,
                  notes: item.notes,
                  selectedPrefix: chosenPrefix,
                  cells: res.cells
                };
              }
              return item;
            });
          }
          closeEditUnitModal();
          renderTable();
          showStatus('تم حفظ البيانات المستكملة في شيت Shorouk_Data بنجاح.', false);
        })
        .withFailureHandler(function(err) {
          closeEditUnitModal();
          showStatus(err.message, true);
          loadUnits();
        })
        .updateUnitRow(sessionToken, targetUnit.rowNumber, targetUnit.id, updates);
    });

    function handleSaveAndClassifyFromModal(classification) {
      if (!activeEditUnit) return;
      var targetUnit = activeEditUnit;
      var updates = collectEditModalUpdates();
      setEditModalBusy(true);
      google.script.run
        .withSuccessHandler(function() {
          closeEditUnitModal();
          removeUnitFromViewer(targetUnit.rowNumber);
          showStatus('تم حفظ البيانات وتصنيف الوحدة كـ ' + classification + ' في الشيت وإزالتها من العرض.', false);
        })
        .withFailureHandler(function(err) {
          closeEditUnitModal();
          removeUnitFromViewer(targetUnit.rowNumber);
          showStatus(err.message, true);
          loadUnits();
        })
        .updateAndClassifyUnitRow(sessionToken, targetUnit.rowNumber, targetUnit.id, updates, classification);
    }

    document.getElementById('saveEditOwnerBtn').addEventListener('click', function() {
      handleSaveAndClassifyFromModal('Owner');
    });
    document.getElementById('saveEditBrokerBtn').addEventListener('click', function() {
      handleSaveAndClassifyFromModal('Broker');
    });

    document.getElementById('saveEditDoneBtn').addEventListener('click', function() {
      if (!activeEditUnit) return;
      var targetUnit = activeEditUnit;
      var updates = collectEditModalUpdates();
      var chosenPrefix = document.getElementById('editPrefixSelect').value;
      setEditModalBusy(true);
      google.script.run
        .withSuccessHandler(function(res) {
          closeEditUnitModal();
          if (res && res.range && currentUser) {
            currentUser.range = res.range;
            updateUserBanner();
          }
          removeUnitFromViewer(targetUnit.rowNumber);
          var codeNote = (res && res.unitCode) ? (' (كود: ' + res.unitCode + ')') : '';
          if (res && res.formSubmitted) {
            showStatus('تم حفظ البيانات وترحيل الوحدة إلى Sales Landing وتسجيلها تلقائياً في Google Form السيلز' + codeNote + '!', false);
          } else if (res && res.formConfigured) {
            showStatus('تم حفظ البيانات وترحيل الوحدة إلى Sales Landing' + codeNote + ' — أكمل تسجيل الفورم من النافذة.', false);
            openDoneFormDialog(res);
          } else {
            showStatus('تم حفظ البيانات المستكملة وترحيل الوحدة إلى Sales Landing' + codeNote + ' بملاحظة: ${DEAL_COMMISSION_NOTE} وإزالتها من العرض.', false);
          }
        })
        .withFailureHandler(function(err) {
          closeEditUnitModal();
          removeUnitFromViewer(targetUnit.rowNumber);
          showStatus(err.message, true);
          loadUnits();
        })
        .updateAndMarkUnitDone(sessionToken, targetUnit.rowNumber, targetUnit.id, updates, '', chosenPrefix);
    });

    function renderHeaders() {
      var headRow = document.getElementById('unitsTheadRow');
      headRow.textContent = '';

      var thEdit = document.createElement('th');
      thEdit.textContent = 'تعديل / استكمال';
      headRow.appendChild(thEdit);

      var thPrefix = document.createElement('th');
      thPrefix.textContent = 'نوع الكود (من النوع)';
      headRow.appendChild(thPrefix);

      var thTest = document.createElement('th');
      thTest.textContent = 'اختبار الفورم';
      headRow.appendChild(thTest);

      var thClass = document.createElement('th');
      thClass.textContent = 'التصنيف (Owner/Broker)';
      headRow.appendChild(thClass);

      var thDone = document.createElement('th');
      thDone.textContent = 'تنفيذ Done';
      headRow.appendChild(thDone);

      sheetHeaders.forEach(function(headerText) {
        var th = document.createElement('th');
        th.textContent = headerText || '';
        headRow.appendChild(th);
      });
    }

    function isSafeHttpUrl(val) {
      return /^https?:\\/\\//i.test(String(val || '').trim());
    }

    function removeUnitFromViewer(rowNumber) {
      allUnits = allUnits.filter(function(item) {
        return item.rowNumber !== rowNumber;
      });
      renderTable();
    }

    function openDoneFormDialog(res) {
      var codeTxt = (res && res.unitCode) ? ('[كود الوحدة: ' + res.unitCode + '] ') : '';
      document.getElementById('doneFormMessage').textContent =
        codeTxt + (res.formMessage || 'تم تسجيل الوحدة في Sales Landing. افتح الفورم لإكمال التسجيل:');
      document.getElementById('doneFormSummary').textContent = res.unitSummary || '';
      var linkEl = document.getElementById('openSalesFormLink');
      var targetUrl = res.prefilledUrl || res.formUrl || '';
      if (isSafeHttpUrl(targetUrl)) {
        linkEl.href = targetUrl;
        linkEl.classList.remove('hidden');
      } else {
        linkEl.classList.add('hidden');
      }
      document.getElementById('doneFormModal').classList.remove('hidden');
    }

    function renderTable() {
      var tbody = document.getElementById('unitsTbody');
      tbody.textContent = '';
      var q = (document.getElementById('searchBox').value || '').trim().toLowerCase();

      var visible = allUnits.filter(function(u) {
        if (!q) return true;
        var hay = (u.cells || []).join(' ').toLowerCase();
        return hay.indexOf(q) !== -1;
      });

      document.getElementById('countBanner').textContent =
        'المتاح الآن: ' + visible.length + ' / ' + allUnits.length + ' | الأعمدة: ' + sheetHeaders.length;

      var nextSeq = (currentUser && currentUser.range && currentUser.range.next) ? currentUser.range.next : 1;

      visible.forEach(function(u) {
        var tr = document.createElement('tr');
        if (!u.selectedPrefix) {
          u.selectedPrefix = inferPrefixCodeClient(u.cells || []);
        }

        // 0. Edit / Complete missing unit details after contacting owner -> Sync to Shorouk_Data
        var tdEdit = document.createElement('td');
        var editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-edit';
        editBtn.textContent = 'تعديل / استكمال';
        editBtn.addEventListener('click', function() {
          openEditUnitModal(u);
        });
        tdEdit.appendChild(editBtn);
        tr.appendChild(tdEdit);

        // 1. Unit Prefix (من النوع) + Live Code Preview
        var tdPrefix = document.createElement('td');
        var prefixWrap = document.createElement('div');
        prefixWrap.className = 'prefix-cell-wrap';
        var prefixSel = document.createElement('select');
        prefixSel.style.maxWidth = '210px';
        populatePrefixSelectElement(prefixSel, u.selectedPrefix);
        var codeBadge = document.createElement('span');
        codeBadge.className = 'code-badge';
        codeBadge.textContent = formatUnitCodeClient(u.selectedPrefix, nextSeq);
        prefixSel.addEventListener('change', function() {
          u.selectedPrefix = prefixSel.value;
          var seqNow = (currentUser && currentUser.range && currentUser.range.next) ? currentUser.range.next : 1;
          codeBadge.textContent = formatUnitCodeClient(u.selectedPrefix, seqNow);
        });
        prefixWrap.appendChild(prefixSel);
        prefixWrap.appendChild(codeBadge);
        tdPrefix.appendChild(prefixWrap);
        tr.appendChild(tdPrefix);

        // 2. Dry-run Form Test (no sheet change, no sequence consumed)
        var tdTest = document.createElement('td');
        var testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'btn btn-test';
        testBtn.textContent = 'اختبار الفورم';
        testBtn.addEventListener('click', function() {
          testBtn.disabled = true;
          testBtn.textContent = 'جاري الفحص...';
          google.script.run
            .withSuccessHandler(function(res) {
              testBtn.disabled = false;
              testBtn.textContent = 'اختبار الفورم';
              openTestFormDialog(res);
            })
            .withFailureHandler(function(err) {
              testBtn.disabled = false;
              testBtn.textContent = 'اختبار الفورم';
              showStatus(err.message, true);
            })
            .testUnitFormFill(sessionToken, u.rowNumber, u.id, u.selectedPrefix, null);
        });
        tdTest.appendChild(testBtn);
        tr.appendChild(tdTest);

        // 3. Owner/Broker Dropdown -> Sync to Sheet & Remove from Viewer
        var tdClass = document.createElement('td');
        var sel = document.createElement('select');
        [
          { v: '', t: 'اختر...' },
          { v: 'Owner', t: 'Owner' },
          { v: 'Broker', t: 'Broker' }
        ].forEach(function(optDef) {
          var o = document.createElement('option');
          o.value = optDef.v;
          o.textContent = optDef.t;
          sel.appendChild(o);
        });
        sel.addEventListener('change', function() {
          var chosen = sel.value;
          if (!chosen) return;
          sel.disabled = true;
          google.script.run
            .withSuccessHandler(function() {
              removeUnitFromViewer(u.rowNumber);
              showStatus('تم حفظ الوحدة في شيت ' + chosen + ' وإزالتها من العرض لمنع عمل أي سيلز آخر عليها.', false);
            })
            .withFailureHandler(function(err) {
              removeUnitFromViewer(u.rowNumber);
              showStatus(err.message, true);
              loadUnits();
            })
            .classifyUnitRow(sessionToken, u.rowNumber, u.id, chosen);
        });
        tdClass.appendChild(sel);
        tr.appendChild(tdClass);

        // 4. Done -> Sales Landing + Google Form Registration & Remove from Viewer
        var tdDone = document.createElement('td');
        var doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.className = 'btn btn-done';
        doneBtn.textContent = 'Done → Form & Landing';
        doneBtn.addEventListener('click', function() {
          doneBtn.disabled = true;
          google.script.run
            .withSuccessHandler(function(res) {
              if (res && res.range && currentUser) {
                currentUser.range = res.range;
                updateUserBanner();
              }
              removeUnitFromViewer(u.rowNumber);
              var codeNote = (res && res.unitCode) ? (' (كود: ' + res.unitCode + ')') : '';
              if (res && res.formSubmitted) {
                showStatus('تم ترحيل الوحدة إلى Sales Landing وتسجيلها تلقائياً في Google Form السيلز' + codeNote + '!', false);
              } else if (res && res.formConfigured) {
                showStatus('تم ترحيل الوحدة إلى Sales Landing' + codeNote + ' — أكمل تسجيل الفورم من النافذة.', false);
                openDoneFormDialog(res);
              } else {
                showStatus('تم ترحيل الوحدة إلى Sales Landing' + codeNote + ' بملاحظة: ${DEAL_COMMISSION_NOTE} وإزالتها من العرض. (أضف رابط الفورم من زر روابط Google Forms لتسجيل الفورم تلقائياً).', false);
              }
            })
            .withFailureHandler(function(err) {
              removeUnitFromViewer(u.rowNumber);
              showStatus(err.message, true);
              loadUnits();
            })
            .markUnitDone(sessionToken, u.rowNumber, u.id, '', u.selectedPrefix);
        });
        tdDone.appendChild(doneBtn);
        tr.appendChild(tdDone);

        // 5. ALL columns dynamically rendered via safe DOM APIs
        var cells = u.cells || [];
        sheetHeaders.forEach(function(headerName, colIdx) {
          var td = document.createElement('td');
          var val = colIdx < cells.length ? String(cells[colIdx] || '') : '';
          if (headerName === 'ملحوظات') {
            td.className = 'notes-cell';
            td.title = val;
            td.textContent = val;
          } else if (headerName === 'رقم التواصل' || headerName === 'رقم التليفون') {
            var phoneSpan = document.createElement('span');
            phoneSpan.style.fontFamily = 'monospace';
            phoneSpan.style.fontWeight = '700';
            phoneSpan.textContent = val;
            td.appendChild(phoneSpan);
            var digits = val.replace(/[^\\d]/g, '');
            if (digits.length >= 7 && !/x/i.test(val)) {
              var telA = document.createElement('a');
              telA.href = 'tel:' + digits;
              telA.className = 'link-btn';
              telA.style.marginRight = '8px';
              telA.textContent = 'اتصال';
              td.appendChild(telA);
              if (/^01[0125]\\d{8}$/.test(digits)) {
                var waA = document.createElement('a');
                waA.href = 'https://wa.me/2' + digits;
                waA.target = '_blank';
                waA.rel = 'noopener noreferrer';
                waA.className = 'link-btn';
                waA.style.marginRight = '8px';
                waA.textContent = 'واتساب';
                td.appendChild(waA);
              }
            }
          } else if (headerName === 'رابط الإعلان' && isSafeHttpUrl(val)) {
            var a = document.createElement('a');
            a.href = val;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.className = 'link-btn';
            a.textContent = 'فتح الإعلان';
            td.appendChild(a);
          } else {
            td.textContent = val;
          }
          tr.appendChild(td);
        });

        tbody.appendChild(tr);
      });
    }

    boot();
  </script>
</body>
</html>
`;
}
