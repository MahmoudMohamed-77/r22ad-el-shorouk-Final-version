import type { PropertyListing } from '../types/listing';

export interface SalesMember {
  name: string;
  phone: string;
  rangeFrom: number;
  rangeTo: number;
}

export const SALES_TEAM: SalesMember[] = [
  { name: 'Shaimaa', phone: '01070739066', rangeFrom: 501, rangeTo: 550 },
  { name: 'Abdo Taha', phone: '01025534410', rangeFrom: 51, rangeTo: 100 },
  { name: 'saif', phone: '01093229890', rangeFrom: 201, rangeTo: 250 },
  { name: 'Kamel Alaa', phone: '01070738966', rangeFrom: 451, rangeTo: 500 },
  { name: 'Mohamed M', phone: '01111770858', rangeFrom: 851, rangeTo: 900 },
  { name: 'Mahmoud Maher', phone: '01070738993', rangeFrom: 551, rangeTo: 600 },
  { name: 'Ahmed desoky', phone: '01039607681', rangeFrom: 601, rangeTo: 650 },
  { name: 'Mahmoud', phone: '01033950424', rangeFrom: 801, rangeTo: 850 },
  { name: 'Adam', phone: '01070738977', rangeFrom: 1051, rangeTo: 1100 },
  { name: 'Muhra', phone: '01063580410', rangeFrom: 651, rangeTo: 700 },
  { name: 'M.Ahmed', phone: '', rangeFrom: 1201, rangeTo: 1250 },
  { name: 'M.Ayman', phone: '01070738995', rangeFrom: 101, rangeTo: 150 },
  { name: 'jana ahmed', phone: '01070738991', rangeFrom: 701, rangeTo: 750 },
];

export interface UnitCodePrefixRule {
  code: string;
  alpha: string;
  base: number;
  label: string;
}

export const UNIT_CODE_PREFIXES: UnitCodePrefixRule[] = [
  { code: 'FA100000', alpha: 'FA', base: 100000, label: 'احياء - متشطب - امامي' },
  { code: 'FA200000', alpha: 'FA', base: 200000, label: 'احياء - متشطب - خلفي' },
  { code: 'A100000', alpha: 'A', base: 100000, label: 'احياء - نصف تشطيب - امامي' },
  { code: 'A200000', alpha: 'A', base: 200000, label: 'احياء - نصف تشطيب - خلفي' },
  { code: 'F100000', alpha: 'F', base: 100000, label: 'مناطق - متشطب - امامي' },
  { code: 'F200000', alpha: 'F', base: 200000, label: 'مناطق - متشطب - خلفي' },
  { code: '100000', alpha: '', base: 100000, label: 'مناطق - نصف تشطيب - امامي' },
  { code: '200000', alpha: '', base: 200000, label: 'مناطق - نصف تشطيب - خلفي' },
  { code: 'KF300000', alpha: 'KF', base: 300000, label: 'كمبوندات - متشطب' },
  { code: 'K300000', alpha: 'K', base: 300000, label: 'كمبوندات - نصف تشطيب' },
  { code: 'FDK400000', alpha: 'FDK', base: 400000, label: 'كمبوند - دوبلكس - متشطب' },
  { code: 'DK400000', alpha: 'DK', base: 400000, label: 'كمبوند - دوبلكس - نصف تشطيب' },
  { code: 'DFA500000', alpha: 'DFA', base: 500000, label: 'دوبلكس احياء - متشطب - امامي' },
  { code: 'DFA600000', alpha: 'DFA', base: 600000, label: 'دوبلكس احياء - متشطب - خلفي' },
  { code: 'DA500000', alpha: 'DA', base: 500000, label: 'دوبلكس احياء - نصف تشطيب - امامي' },
  { code: 'DA600000', alpha: 'DA', base: 600000, label: 'دوبلكس احياء - نصف تشطيب - خلفي' },
  { code: 'DF700000', alpha: 'DF', base: 700000, label: 'دوبلكس مناطق - متشطب - امامي' },
  { code: 'DF800000', alpha: 'DF', base: 800000, label: 'دوبلكس مناطق - متشطب - خلفي' },
  { code: 'D700000', alpha: 'D', base: 700000, label: 'دوبلكس مناطق - نصف تشطيب - امامي' },
  { code: 'D800000', alpha: 'D', base: 800000, label: 'دوبلكس مناطق - نصف تشطيب - خلفي' },
  { code: 'FH100000', alpha: 'FH', base: 100000, label: 'إسكان - متشطب' },
  { code: 'H100000', alpha: 'H', base: 100000, label: 'إسكان - نصف تشطيب' },
  { code: 'COF100000', alpha: 'COF', base: 100000, label: 'تجاري متشطب' },
  { code: 'CO100000', alpha: 'CO', base: 100000, label: 'تجاري نصف تشطيب' },
  { code: 'VF100000', alpha: 'VF', base: 100000, label: 'فيلا متشطب' },
  { code: 'V100000', alpha: 'V', base: 100000, label: 'فيلا نصف متشطب' },
  { code: 'P100000', alpha: 'P', base: 100000, label: 'عمارات' },
  { code: 'G100000', alpha: 'G', base: 100000, label: 'الاراضي' },
];

export const MAIN_SHEET_NAME = 'Shorouk_Data';
export const OWNER_SHEET_NAME = 'Owner';
export const BROKER_SHEET_NAME = 'Broker';
export const SALES_LANDING_SHEET_NAME = 'Sales Landing';
export const DEAL_COMMISSION_NOTE = 'الداتا مشتركة بنسبة 70% و (محمود وعبده 30%)';

export const MAIN_SHEET_HEADERS = [
  'ID',
  'المنطقة',
  'الاتجاه',
  'نوع التشطيب',
  'عداد مياه',
  'عداد كهرباء',
  'عداد غاز',
  'اسانسير',
  'جراج',
  'الدور',
  'عدد الغرف',
  'عدد الحمامات',
  'المساحة',
  'السعر النهائي',
  'توكيل بيع',
  'اسم المالك',
  'رقم التواصل',
  'معلومات السيلز والعمولة',
  'ملحوظات',
  'تاريخ التجميع',
  'المصدر',
  'رابط الإعلان',
  'التصنيف (Owner/Broker)',
  'تم بواسطة السيلز',
  'تاريخ الإغلاق',
];

export const ROLE_SHEET_HEADERS = [
  'ID',
  'رقم التواصل',
  'اسم المالك',
  'المنطقة',
  'الاتجاه',
  'نوع التشطيب',
  'عداد مياه',
  'عداد كهرباء',
  'عداد غاز',
  'اسانسير',
  'جراج',
  'المساحة',
  'السعر النهائي',
  'الدور',
  'عدد الغرف',
  'عدد الحمامات',
  'توكيل بيع',
  'معلومات السيلز والعمولة',
  'تاريخ التجميع',
  'المصدر',
  'رابط الإعلان',
  'التصنيف',
  'اسم السيلز',
  'تاريخ التسجيل',
  'ملحوظات',
];

export const SALES_LANDING_HEADERS = [
  'ID',
  'اسم السيلز',
  'رقم السيلز',
  'رقم التواصل للعميل',
  'اسم المالك',
  'المنطقة',
  'الاتجاه',
  'نوع التشطيب',
  'عداد مياه',
  'عداد كهرباء',
  'عداد غاز',
  'اسانسير',
  'جراج',
  'المساحة',
  'السعر النهائي',
  'الدور',
  'عدد الغرف',
  'عدد الحمامات',
  'توكيل بيع',
  'معلومات السيلز والعمولة',
  'تاريخ التجميع',
  'التصنيف',
  'المصدر',
  'رابط الإعلان',
  'تاريخ التنفيذ',
  'ملحوظات',
];

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{10,120})/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9-_]{10,120}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function isValidGoogleFormUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return true;
  return /^https:\/\/(docs\.google\.com\/forms\/|forms\.gle\/)/i.test(trimmed);
}

export function normalizeViewFormUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (/^https:\/\/docs\.google\.com\/forms\/d\/e\//i.test(trimmed)) {
    return trimmed.replace(/\/(edit|formResponse)(\?.*)?$/i, '/viewform');
  }
  if (/^https:\/\/docs\.google\.com\/forms\/d\//i.test(trimmed)) {
    return trimmed.replace(/\/(edit|prefill|formResponse)(\?.*)?$/i, '/viewform');
  }
  return trimmed;
}

async function sheetsFetch<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (!response.ok) {
    let errText = `Google Sheets API error (${response.status})`;
    try {
      const json = (await response.json()) as { error?: { message?: string } };
      if (json?.error?.message) {
        errText = json.error.message;
      }
    } catch {
      // Ignore parse failure
    }
    const err = new Error(errText) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  return (await response.json()) as T;
}

function formatPhoneForSheet(phone: string): string {
  const trimmed = (phone || '').trim();
  if (!trimmed) return '';
  if (/^0\d{6,}$/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function formatListingMainRow(listing: PropertyListing): string[] {
  const classificationLabel =
    listing.salesClassification === 'owner'
      ? 'Owner'
      : listing.salesClassification === 'broker'
        ? 'Broker'
        : '';

  return [
    listing.id,
    listing.المنطقة || '',
    listing.الاتجاه || '',
    listing['نوع التشطيب'] || '',
    listing['عداد مياه'] || '',
    listing['عداد كهرباء'] || '',
    listing['عداد غاز'] || '',
    listing.اسانسير || '',
    listing.جراج || '',
    listing.الدور || '',
    listing['عدد الغرف'] || '',
    listing['عدد الحمامات'] || '',
    listing.المساحة || '',
    listing['السعر النهائي'] || '',
    listing['توكيل بيع'] || '',
    listing['اسم المالك'] || '',
    formatPhoneForSheet(listing['رقم التواصل'] || ''),
    listing['معلومات السيلز والعمولة'] || '',
    listing.ملحوظات || '',
    listing['تاريخ التجميع'] || '',
    listing.sourceCompany || '',
    listing.sourceUrl || '',
    classificationLabel,
    listing.doneBySales || '',
    listing.doneAt || '',
  ];
}

function formatRoleSheetRow(
  listing: PropertyListing,
  roleTab: 'Owner' | 'Broker',
  salesName: string
): string[] {
  return [
    listing.id,
    formatPhoneForSheet(listing['رقم التواصل'] || ''),
    listing['اسم المالك'] || '',
    listing.المنطقة || '',
    listing.الاتجاه || '',
    listing['نوع التشطيب'] || '',
    listing['عداد مياه'] || '',
    listing['عداد كهرباء'] || '',
    listing['عداد غاز'] || '',
    listing.اسانسير || '',
    listing.جراج || '',
    listing.المساحة || '',
    listing['السعر النهائي'] || '',
    listing.الدور || '',
    listing['عدد الغرف'] || '',
    listing['عدد الحمامات'] || '',
    listing['توكيل بيع'] || '',
    listing['معلومات السيلز والعمولة'] || '',
    listing['تاريخ التجميع'] || '',
    listing.sourceCompany || '',
    listing.sourceUrl || '',
    roleTab,
    salesName || '',
    new Date().toLocaleString('ar-EG'),
    listing.ملحوظات || '',
  ];
}

export function buildCommissionNote(existingNotes?: string, customNote?: string): string {
  const parts: string[] = [];
  if (customNote && customNote.trim()) {
    parts.push(customNote.trim());
  }
  if (existingNotes && existingNotes.trim() && !existingNotes.includes(DEAL_COMMISSION_NOTE)) {
    parts.push(existingNotes.trim());
  }
  return [DEAL_COMMISSION_NOTE, ...parts].join(' | ');
}

function formatSalesLandingRow(
  listing: PropertyListing,
  salesName: string,
  salesPhone: string,
  customNote?: string
): string[] {
  const classificationLabel =
    listing.salesClassification === 'owner'
      ? 'Owner'
      : listing.salesClassification === 'broker'
        ? 'Broker'
        : 'غير مصنف';

  return [
    listing.id,
    salesName || 'غير محدد',
    formatPhoneForSheet(salesPhone || ''),
    formatPhoneForSheet(listing['رقم التواصل'] || ''),
    listing['اسم المالك'] || '',
    listing.المنطقة || '',
    listing.الاتجاه || '',
    listing['نوع التشطيب'] || '',
    listing['عداد مياه'] || '',
    listing['عداد كهرباء'] || '',
    listing['عداد غاز'] || '',
    listing.اسانسير || '',
    listing.جراج || '',
    listing.المساحة || '',
    listing['السعر النهائي'] || '',
    listing.الدور || '',
    listing['عدد الغرف'] || '',
    listing['عدد الحمامات'] || '',
    listing['توكيل بيع'] || '',
    listing['معلومات السيلز والعمولة'] || '',
    listing['تاريخ التجميع'] || '',
    classificationLabel,
    listing.sourceCompany || '',
    listing.sourceUrl || '',
    new Date().toLocaleString('ar-EG'),
    buildCommissionNote(listing.ملحوظات, customNote),
  ];
}

async function ensureHeadersForSheet(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  headers: string[]
): Promise<void> {
  const range = encodeURIComponent(`'${sheetTitle}'!A1:AZ1`);
  const existing = await sheetsFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    token
  );
  const firstRow = existing.values?.[0] || [];
  if (firstRow.length === 0 || firstRow.every((cell) => !String(cell || '').trim())) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
      token,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [headers],
        }),
      }
    );
  }
}

export async function ensureSpreadsheetStructure(
  token: string,
  spreadsheetId: string
): Promise<{
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetNames: string[];
}> {
  const meta = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string; sheetId?: number } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`,
    token
  );

  const existingTitles = new Set(
    (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean)
  );

  const requiredTabs: Array<{ title: string; headers: string[] }> = [
    { title: MAIN_SHEET_NAME, headers: MAIN_SHEET_HEADERS },
    { title: OWNER_SHEET_NAME, headers: ROLE_SHEET_HEADERS },
    { title: BROKER_SHEET_NAME, headers: ROLE_SHEET_HEADERS },
    { title: SALES_LANDING_SHEET_NAME, headers: SALES_LANDING_HEADERS },
  ];

  const missingTabs = requiredTabs.filter((tab) => !existingTitles.has(tab.title));
  if (missingTabs.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((tab) => ({
            addSheet: {
              properties: {
                title: tab.title,
                rightToLeft: true,
              },
            },
          })),
        }),
      }
    );
  }

  for (const tab of requiredTabs) {
    await ensureHeadersForSheet(token, spreadsheetId, tab.title, tab.headers);
  }

  return {
    spreadsheetId: meta.spreadsheetId || spreadsheetId,
    spreadsheetTitle: meta.properties?.title || MAIN_SHEET_NAME,
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    sheetNames: requiredTabs.map((t) => t.title),
  };
}

export async function createShoroukSpreadsheet(
  token: string,
  title = MAIN_SHEET_NAME
): Promise<{
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
}> {
  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
  }>('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: title.trim() || MAIN_SHEET_NAME,
        locale: 'ar_EG',
      },
      sheets: [
        { properties: { title: MAIN_SHEET_NAME, rightToLeft: true } },
        { properties: { title: OWNER_SHEET_NAME, rightToLeft: true } },
        { properties: { title: BROKER_SHEET_NAME, rightToLeft: true } },
        { properties: { title: SALES_LANDING_SHEET_NAME, rightToLeft: true } },
      ],
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'${MAIN_SHEET_NAME}'!A1`, values: [MAIN_SHEET_HEADERS] },
          { range: `'${OWNER_SHEET_NAME}'!A1`, values: [ROLE_SHEET_HEADERS] },
          { range: `'${BROKER_SHEET_NAME}'!A1`, values: [ROLE_SHEET_HEADERS] },
          { range: `'${SALES_LANDING_SHEET_NAME}'!A1`, values: [SALES_LANDING_HEADERS] },
        ],
      }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetTitle: created.properties?.title || MAIN_SHEET_NAME,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

export async function appendListingsToMainSheet(
  token: string,
  spreadsheetId: string,
  listings: PropertyListing[]
): Promise<{ appendedCount: number; appendedIds: string[]; remoteIds: string[] }> {
  await ensureSpreadsheetStructure(token, spreadsheetId);

  const idRange = encodeURIComponent(`'${MAIN_SHEET_NAME}'!A2:A`);
  const existing = await sheetsFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${idRange}`,
    token
  );
  const remoteIdSet = new Set(
    (existing.values || []).map((row) => String(row[0] || '').trim()).filter(Boolean)
  );

  const unsynced = listings.filter((item) => item.id && !remoteIdSet.has(item.id));
  if (unsynced.length === 0) {
    return {
      appendedCount: 0,
      appendedIds: [],
      remoteIds: Array.from(remoteIdSet),
    };
  }

  const rows = unsynced.map(formatListingMainRow);
  const appendRange = encodeURIComponent(`'${MAIN_SHEET_NAME}'!A1`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        values: rows,
      }),
    }
  );

  const appendedIds = unsynced.map((item) => item.id);
  for (const id of appendedIds) {
    remoteIdSet.add(id);
  }

  return {
    appendedCount: appendedIds.length,
    appendedIds,
    remoteIds: Array.from(remoteIdSet),
  };
}

export async function appendUnitToRoleSheet(
  token: string,
  spreadsheetId: string,
  roleTab: 'Owner' | 'Broker',
  listing: PropertyListing,
  salesName: string
): Promise<{ appended: boolean }> {
  await ensureSpreadsheetStructure(token, spreadsheetId);

  const checkRange = encodeURIComponent(`'${roleTab}'!A2:B`);
  const existing = await sheetsFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${checkRange}`,
    token
  );

  const existingIds = new Set(
    (existing.values || []).map((row) => String(row[0] || '').trim()).filter(Boolean)
  );
  if (existingIds.has(listing.id)) {
    return { appended: false };
  }

  const appendRange = encodeURIComponent(`'${roleTab}'!A1`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [formatRoleSheetRow(listing, roleTab, salesName)],
      }),
    }
  );

  return { appended: true };
}

export async function appendUnitToSalesLanding(
  token: string,
  spreadsheetId: string,
  listing: PropertyListing,
  salesName: string,
  salesPhone: string,
  customNote?: string
): Promise<{ appended: boolean }> {
  await ensureSpreadsheetStructure(token, spreadsheetId);

  const checkRange = encodeURIComponent(`'${SALES_LANDING_SHEET_NAME}'!A2:A`);
  const existing = await sheetsFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${checkRange}`,
    token
  );

  const existingIds = new Set(
    (existing.values || []).map((row) => String(row[0] || '').trim()).filter(Boolean)
  );
  if (existingIds.has(listing.id)) {
    return { appended: false };
  }

  const appendRange = encodeURIComponent(`'${SALES_LANDING_SHEET_NAME}'!A1`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [formatSalesLandingRow(listing, salesName, salesPhone, customNote)],
      }),
    }
  );

  return { appended: true };
}
