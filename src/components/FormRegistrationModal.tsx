import { useState } from 'react';
import { Check, Copy, ExternalLink, FileText, X } from 'lucide-react';
import type { PropertyListing } from '../types/listing';
import { DEAL_COMMISSION_NOTE, normalizeViewFormUrl } from '../services/googleSheets';

export interface FormRegistrationState {
  listing: PropertyListing;
  salesName: string;
  salesPhone: string;
  formUrl: string;
  notes: string;
}

interface FormRegistrationModalProps {
  state: FormRegistrationState | null;
  onClose: () => void;
}

export function FormRegistrationModal({ state, onClose }: FormRegistrationModalProps) {
  const [copiedSummary, setCopiedSummary] = useState(false);

  if (!state) return null;

  const safeFormUrl = normalizeViewFormUrl(state.formUrl);
  const unitSummary = [
    `نوع الملكية: ريسيل`,
    `المعلومات الخاصة بالسيلز والعمولة: ${DEAL_COMMISSION_NOTE} | السيلز: ${state.salesName}${state.salesPhone ? ` (${state.salesPhone})` : ''}${state.listing['معلومات السيلز والعمولة'] ? ` | ${state.listing['معلومات السيلز والعمولة']}` : ''}`,
    `نوع الوحدة: ${state.listing.unitCategory || 'شقة'}`,
    `المنطقة: ${state.listing.المنطقة}`,
    `المساحة: ${state.listing.المساحة}`,
    `السعر النهائي: ${state.listing['السعر النهائي']}`,
    `الدور: ${state.listing.الدور}`,
    `التشطيب: ${state.listing['نوع التشطيب']}`,
    `الغرف: ${state.listing['عدد الغرف']} | الحمامات: ${state.listing['عدد الحمامات']}`,
    `اسم المالك: ${state.listing['اسم المالك']}`,
    `رقم التواصل: ${state.listing['رقم التواصل']}`,
    `ملحوظات: ${state.notes}`,
    state.listing.sourceUrl ? `رابط الإعلان: ${state.listing.sourceUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const handleCopy = async () => {
    await navigator.clipboard.writeText(unitSummary);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="form-reg-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
            <FileText className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
            <h3 id="form-reg-title">تسجيل الوحدة في Google Form — {state.salesName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            تم تسجيل الوحدة في <strong>Sales Landing</strong> بملاحظة <strong>{DEAL_COMMISSION_NOTE}</strong>. يمكنك الآن فتح الفورم الخاص بالسيلز <strong>{state.salesName}</strong> ونسخ بيانات الوحدة لإتمام التسجيل:
          </p>

          <pre className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto">
            {unitSummary}
          </pre>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {copiedSummary ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedSummary ? 'تم نسخ المواصفات' : 'نسخ بيانات الوحدة'}</span>
            </button>

            <div className="flex items-center gap-2">
              {safeFormUrl ? (
                <a
                  href={safeFormUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors"
                >
                  <span>فتح فورم {state.salesName} للتسجيل</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              ) : (
                <span className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                  لم يُضف رابط Google Form لـ {state.salesName} بعد (أضفه من تبويب ربط Google Sheets)
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
