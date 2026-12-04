import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Link2,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { PropertyListing, SheetsSyncConfig } from '../types/listing';
import {
  BROKER_SHEET_NAME,
  DEAL_COMMISSION_NOTE,
  MAIN_SHEET_NAME,
  OWNER_SHEET_NAME,
  SALES_LANDING_SHEET_NAME,
  SALES_TEAM,
  extractSpreadsheetId,
  isValidGoogleFormUrl,
} from '../services/googleSheets';
import { generateAppsScriptCodeGs, generateAppsScriptIndexHtml } from '../utils/appsScriptGenerator';
import type { ConfirmDialogState } from './ConfirmDialog';

interface SheetsWorkspacePanelProps {
  user: User | null;
  needsAuth: boolean;
  isLoggingIn: boolean;
  onGoogleLogin: () => void;
  onGoogleLogout: () => void;
  sheetsConfig: SheetsSyncConfig;
  listings: PropertyListing[];
  activeSalesRep: string;
  onSelectActiveSalesRep: (name: string) => void;
  isSyncing: boolean;
  syncFeedback: string | null;
  onCreateSpreadsheet: () => void;
  onLinkSpreadsheet: (spreadsheetId: string) => void;
  onSyncNow: () => void;
  onToggleAutoSync: (nextEnabled: boolean) => void;
  onSaveSalesFormUrls: (urls: Record<string, string>) => Promise<void>;
  requestConfirm: (dialog: ConfirmDialogState) => void;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function SheetsWorkspacePanel({
  user,
  needsAuth,
  isLoggingIn,
  onGoogleLogin,
  onGoogleLogout,
  sheetsConfig,
  listings,
  activeSalesRep,
  onSelectActiveSalesRep,
  isSyncing,
  syncFeedback,
  onCreateSpreadsheet,
  onLinkSpreadsheet,
  onSyncNow,
  onToggleAutoSync,
  onSaveSalesFormUrls,
  requestConfirm,
}: SheetsWorkspacePanelProps) {
  const [linkInput, setLinkInput] = useState(sheetsConfig.spreadsheetUrl || sheetsConfig.spreadsheetId || '');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [scriptTab, setScriptTab] = useState<'code_gs' | 'index_html'>('code_gs');
  const [copiedScript, setCopiedScript] = useState(false);
  const [draftForms, setDraftForms] = useState<Record<string, string>>(sheetsConfig.salesFormUrls || {});
  const [formsError, setFormsError] = useState<string | null>(null);
  const [isSavingForms, setIsSavingForms] = useState(false);

  useEffect(() => {
    setDraftForms(sheetsConfig.salesFormUrls || {});
  }, [sheetsConfig.salesFormUrls]);

  const codeGsContent = useMemo(
    () => generateAppsScriptCodeGs(sheetsConfig.salesFormUrls || {}),
    [sheetsConfig.salesFormUrls]
  );
  const indexHtmlContent = useMemo(() => generateAppsScriptIndexHtml(), []);

  const syncedCount = useMemo(() => {
    const syncedSet = new Set(sheetsConfig.syncedListingIds);
    return listings.filter((item) => syncedSet.has(item.id)).length;
  }, [listings, sheetsConfig.syncedListingIds]);

  const pendingCount = Math.max(0, listings.length - syncedCount);

  const handleCopyScript = async () => {
    const text = scriptTab === 'code_gs' ? codeGsContent : indexHtmlContent;
    await navigator.clipboard.writeText(text);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2000);
  };

  const handleLinkSubmit = () => {
    setLinkError(null);
    const id = extractSpreadsheetId(linkInput);
    if (!id) {
      setLinkError('أدخل رابط Google Sheets صحيح أو معرّف الجدول (Spreadsheet ID).');
      return;
    }
    requestConfirm({
      title: 'ربط وتهيئة جدول Google Sheets',
      description: `سيتم التحقق من الجدول (${id}) وإضافة التبويبات الناقصة تلقائياً: ${MAIN_SHEET_NAME} و ${OWNER_SHEET_NAME} و ${BROKER_SHEET_NAME} و ${SALES_LANDING_SHEET_NAME}. هل تريد المتابعة؟`,
      confirmLabel: 'ربط وتهيئة التبويبات',
      onConfirm: () => onLinkSpreadsheet(id),
    });
  };

  const handleSaveFormsClick = async () => {
    setFormsError(null);
    for (const member of SALES_TEAM) {
      const val = (draftForms[member.name] || '').trim();
      if (!isValidGoogleFormUrl(val)) {
        setFormsError(`رابط Google Form غير صالح لـ ${member.name}. يجب أن يبدأ بـ https://docs.google.com/forms/ أو https://forms.gle/`);
        return;
      }
    }
    setIsSavingForms(true);
    try {
      await onSaveSalesFormUrls(draftForms);
    } catch (err) {
      setFormsError(err instanceof Error ? err.message : 'تعذر حفظ روابط الفورمز.');
    } finally {
      setIsSavingForms(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Google Account Connection & Shorouk_Data Async Sync */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-teal-700" aria-hidden="true" />
              <span>ربط ومزامنة Google Sheets — {MAIN_SHEET_NAME}</span>
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              ترحيل فوري غير متزامن للوحدات الجديدة إلى شيت <strong>{MAIN_SHEET_NAME}</strong> مع فصل تلقائي لبيانات الملاك والوسطاء في تبويبي <strong>{OWNER_SHEET_NAME}</strong> و <strong>{BROKER_SHEET_NAME}</strong> وتسجيل الصفقات المغلقة في <strong>{SALES_LANDING_SHEET_NAME}</strong> بملاحظة <strong>{DEAL_COMMISSION_NOTE}</strong>.
            </p>
          </div>

          <div className="shrink-0">
            {needsAuth ? (
              <button
                type="button"
                onClick={onGoogleLogin}
                disabled={isLoggingIn}
                className="gsi-material-button"
              >
                <div className="gsi-material-button-state" />
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {isLoggingIn ? 'جاري تسجيل الدخول...' : 'Sign in with Google'}
                  </span>
                </div>
              </button>
            ) : (
              <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2">
                <div className="text-xs">
                  <div className="font-semibold text-emerald-950">
                    {user?.displayName || user?.email || 'حساب Google متصل'}
                  </div>
                  {user?.email && <div className="text-emerald-700">{user.email}</div>}
                </div>
                <button
                  type="button"
                  onClick={onGoogleLogout}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>خروج</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {syncFeedback && (
          <div className="px-4 py-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900">
            {syncFeedback}
          </div>
        )}

        {/* Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-[11px] text-slate-500">إجمالي الصفوف في التطبيق</div>
            <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">{listings.length}</div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-[11px] text-slate-500">تم ترحيلها للشيت</div>
            <div className="mt-1 text-lg font-bold text-teal-800 tabular-nums">{syncedCount}</div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-[11px] text-slate-500">صفوف جديدة بانتظار المزامنة</div>
            <div className="mt-1 text-lg font-bold text-amber-700 tabular-nums">{pendingCount}</div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-[11px] text-slate-500">حالة الشيت</div>
            <div className="mt-1 text-xs font-semibold text-slate-900 truncate">
              {sheetsConfig.spreadsheetId ? sheetsConfig.spreadsheetTitle : 'غير مربوط بعد'}
            </div>
          </div>
        </div>

        {/* Create or Link Spreadsheet */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          <div className="p-4 border border-slate-200 rounded-lg space-y-3 bg-slate-50/60">
            <div className="text-xs font-bold text-slate-900">
              إنشاء ملف {MAIN_SHEET_NAME} جديد مباشرة
            </div>
            <p className="text-xs text-slate-600">
              ينشئ جدول بيانات باسم <strong>{MAIN_SHEET_NAME}</strong> داخل حسابك في Google ويهيئ تبويبات <strong>{MAIN_SHEET_NAME}</strong> و <strong>{OWNER_SHEET_NAME}</strong> و <strong>{BROKER_SHEET_NAME}</strong> و <strong>{SALES_LANDING_SHEET_NAME}</strong> تلقائياً.
            </p>
            <button
              type="button"
              disabled={needsAuth || isSyncing}
              onClick={() =>
                requestConfirm({
                  title: `إنشاء جدول ${MAIN_SHEET_NAME} جديد`,
                  description: `سيتم إنشاء ملف Google Sheets جديد باسم "${MAIN_SHEET_NAME}" في حسابك مع 4 تبويبات منظمة (${MAIN_SHEET_NAME}, ${OWNER_SHEET_NAME}, ${BROKER_SHEET_NAME}, ${SALES_LANDING_SHEET_NAME}). هل تريد المتابعة؟`,
                  confirmLabel: 'إنشاء الشيت الآن',
                  onConfirm: onCreateSpreadsheet,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>إنشاء شيت {MAIN_SHEET_NAME} جديد</span>
            </button>
          </div>

          <div className="p-4 border border-slate-200 rounded-lg space-y-3 bg-slate-50/60">
            <label htmlFor="existing-sheet-input" className="block text-xs font-bold text-slate-900">
              أو ربط جدول Google Sheets موجود بالفعل
            </label>
            <div className="flex items-center gap-2">
              <input
                id="existing-sheet-input"
                type="text"
                dir="ltr"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="flex-1 h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
              <button
                type="button"
                disabled={needsAuth || isSyncing || !linkInput.trim()}
                onClick={handleLinkSubmit}
                className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ربط الشيت</span>
              </button>
            </div>
            {linkError && <p className="text-xs text-red-700">{linkError}</p>}
          </div>
        </div>

        {/* Sync Controls when linked */}
        {sheetsConfig.spreadsheetId && (
          <div className="p-4 bg-teal-50/50 border border-teal-200 rounded-lg flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                <span>الشيت المربوط: {sheetsConfig.spreadsheetTitle}</span>
                {sheetsConfig.spreadsheetUrl && (
                  <a
                    href={sheetsConfig.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-teal-800 hover:underline font-semibold"
                  >
                    <span>فتح في Google Sheets</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
              <div className="text-[11px] text-slate-600">
                آخر مزامنة:{' '}
                {sheetsConfig.lastSyncedAt
                  ? new Date(sheetsConfig.lastSyncedAt).toLocaleString('ar-EG')
                  : 'لم تتم المزامنة بعد'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sheetsConfig.autoSyncEnabled}
                  disabled={needsAuth}
                  onChange={(e) => {
                    const nextVal = e.target.checked;
                    if (nextVal) {
                      requestConfirm({
                        title: 'تفعيل المزامنة التلقائية غير المتزامنة',
                        description: `عند التفعيل سيتم إضافة أي صفوف جديدة تُجمع تلقائياً إلى شيت "${sheetsConfig.spreadsheetTitle}" (${MAIN_SHEET_NAME}) فور زيادة البيانات. هل تريد تفعيل المزامنة التلقائية؟`,
                        confirmLabel: 'تفعيل المزامنة التلقائية',
                        onConfirm: () => onToggleAutoSync(true),
                      });
                    } else {
                      onToggleAutoSync(false);
                    }
                  }}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                <span>مزامنة تلقائية عند زيادة الصفوف</span>
              </label>

              <button
                type="button"
                disabled={needsAuth || isSyncing}
                onClick={() =>
                  requestConfirm({
                    title: 'مزامنة الصفوف الجديدة إلى Google Sheets',
                    description: `سيتم إضافة ${pendingCount > 0 ? pendingCount : 'كل الصفوف غير المرسلة'} صف جديد إلى تبويب ${MAIN_SHEET_NAME} داخل "${sheetsConfig.spreadsheetTitle}" بدون تكرار الصفوف الموجودة. هل تريد المتابعة؟`,
                    confirmLabel: 'مزامنة الآن',
                    onConfirm: onSyncNow,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{isSyncing ? 'جاري المزامنة...' : `مزامنة الصفوف الجديدة (${pendingCount})`}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Active Sales Roster & Quick Rep Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-700" aria-hidden="true" />
              <span>فريق السيلز المعتمد ({SALES_TEAM.length} عضو — بدون فرح)</span>
            </h3>
            <p className="text-xs text-slate-600">
              اختر اسم السيلز النشط في هذه الجلسة ليُسجّل تلقائياً عند تصنيف وحدة كـ Owner أو Broker أو إغلاقها كـ Done إلى Sales Landing.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="active-sales-select" className="text-xs font-semibold text-slate-700">
              السيلز النشط الآن:
            </label>
            <select
              id="active-sales-select"
              value={activeSalesRep}
              onChange={(e) => onSelectActiveSalesRep(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
            >
              {SALES_TEAM.map((member) => (
                <option key={member.name} value={member.name}>
                  {member.phone ? `${member.name} — ${member.phone}` : member.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
          {SALES_TEAM.map((member) => {
            const isSelected = activeSalesRep === member.name;
            return (
              <button
                key={member.name}
                type="button"
                onClick={() => onSelectActiveSalesRep(member.name)}
                className={`text-right p-2.5 rounded-lg border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-teal-50 border-teal-700 text-teal-950'
                    : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <div className="text-xs font-bold">{member.name}</div>
                <div className="text-[11px] font-mono text-slate-600 mt-0.5 tabular-nums">
                  {member.phone || 'بدون رقم مسجل'}
                </div>
                <div className="text-[10px] font-mono text-teal-800 mt-0.5 tabular-nums">
                  رينج الأرقام: {member.rangeFrom} - {member.rangeTo}
                </div>
              </button>
            );
          })}
        </div>

        {/* Per-Sales Google Form URLs */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span>روابط Google Forms لكل سيلز (يُسجّل تلقائياً عند الضغط على Done)</span>
              </h4>
              <p className="text-[11px] text-slate-600">
                الصق رابط فورم توب ديل الخاص بكل سيلز هنا واضغط حفظ؛ تُدمج الروابط مباشرة في كود <strong>Code.gs</strong> وتُفتح/تُسجّل تلقائياً عند الضغط على <strong>Done</strong>.
              </p>
            </div>
            <button
              type="button"
              disabled={isSavingForms}
              onClick={() => void handleSaveFormsClick()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSavingForms ? 'جاري الحفظ...' : 'حفظ روابط الفورمز'}</span>
            </button>
          </div>

          {formsError && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {formsError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {SALES_TEAM.map((member) => (
              <div key={`form-${member.name}`} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <label
                  htmlFor={`sales-form-${member.name}`}
                  className="block text-[11px] font-bold text-slate-800"
                >
                  {member.name} {member.phone ? `(${member.phone})` : ''}
                </label>
                <input
                  id={`sales-form-${member.name}`}
                  type="url"
                  dir="ltr"
                  value={draftForms[member.name] || ''}
                  onChange={(e) =>
                    setDraftForms((prev) => ({ ...prev, [member.name]: e.target.value }))
                  }
                  placeholder="https://docs.google.com/forms/d/.../viewform"
                  className="w-full h-8 px-2.5 text-[11px] bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-700"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section 3: Generated Google Apps Script (Code.gs & Index.html) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Code2 className="w-4 h-4 text-teal-700" aria-hidden="true" />
              <span>ملفات Google Apps Script الجاهزة (Code.gs + Index.html)</span>
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              من داخل شيت <strong>{MAIN_SHEET_NAME}</strong> افتح <strong>Extensions ← Apps Script</strong>، أنشئ ملف <strong>Code.gs</strong> وملف <strong>Index.html</strong>، انسخ الأكواد التالية ثم اضغط <strong>Deploy ← New deployment ← Web app</strong>. يدعم زر <strong>تعديل / استكمال</strong> الاتصال بالمالك وتحديث التفاصيل، وتحديد كود النوع (من النوع) + رينج أرقام السيلز، وزر <strong>اختبار الفورم</strong> لفحص الـ 33 قسم بدون حفظ أو استهلاك رقم قبل الضغط على <strong>Done</strong>.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {copiedScript ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedScript ? 'تم النسخ' : 'نسخ الكود'}</span>
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile('Code.gs', codeGsContent, 'text/plain;charset=utf-8')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>تنزيل Code.gs</span>
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile('Index.html', indexHtmlContent, 'text/html;charset=utf-8')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>تنزيل Index.html</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setScriptTab('code_gs')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                scriptTab === 'code_gs'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Code.gs
            </button>
            <button
              type="button"
              onClick={() => setScriptTab('index_html')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                scriptTab === 'index_html'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Index.html
            </button>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-800 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>كلمات المرور تُحفظ مشفرة بـ SHA-256 في Script Properties</span>
          </div>
        </div>

        <pre
          dir="ltr"
          className="p-4 bg-slate-950 text-slate-100 rounded-lg text-[11px] font-mono overflow-auto max-h-[380px] leading-relaxed text-left"
        >
          <code>{scriptTab === 'code_gs' ? codeGsContent : indexHtmlContent}</code>
        </pre>
      </div>
    </div>
  );
}
