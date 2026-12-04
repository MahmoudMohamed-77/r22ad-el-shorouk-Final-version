import { FormEvent, useEffect, useState } from 'react';
import { ExternalLink, Save, Trash2, X, Phone, MessageCircle, BadgeCheck } from 'lucide-react';
import { LISTING_COLUMNS, PropertyListing, PublisherStatus, TriState } from '../types/listing';

interface ListingDetailDrawerProps {
  listing: PropertyListing | null;
  activeSalesRep: string;
  onClose: () => void;
  onSave: (id: string, patch: Partial<PropertyListing>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onClassifySalesRole: (listing: PropertyListing, role: 'owner' | 'broker' | '') => void;
  onMarkSalesDone: (listing: PropertyListing, customNote?: string) => void;
}

function sanitizeHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getTelHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, '');
  if (!digits || digits.replace(/\D/g, '').length < 7) return null;
  return `tel:${digits}`;
}

function getWhatsappHref(listing: PropertyListing): string | null {
  if (listing.whatsappUrl) {
    try {
      const parsed = new URL(listing.whatsappUrl);
      if (parsed.protocol === 'https:' && (parsed.hostname.includes('wa.me') || parsed.hostname.includes('whatsapp.com'))) {
        return parsed.toString();
      }
    } catch {
      // Fallback
    }
  }
  const clean = listing['رقم التواصل'].replace(/[^\d]/g, '');
  if (/^01[0125]\d{8}$/.test(clean)) return `https://wa.me/2${clean}`;
  if (/^201[0125]\d{8}$/.test(clean)) return `https://wa.me/${clean}`;
  return null;
}

export function ListingDetailDrawer({
  listing,
  activeSalesRep,
  onClose,
  onSave,
  onDelete,
  onClassifySalesRole,
  onMarkSalesDone,
}: ListingDetailDrawerProps) {
  const [formState, setFormState] = useState<PropertyListing | null>(listing);
  const [isSaving, setIsSaving] = useState(false);
  const [doneCustomNote, setDoneCustomNote] = useState('');

  useEffect(() => {
    setFormState(listing);
    setDoneCustomNote('');
  }, [listing]);

  if (!listing || !formState) return null;

  const safeUrl = sanitizeHref(listing.sourceUrl);
  const telHref = getTelHref(listing['رقم التواصل']);
  const waHref = getWhatsappHref(listing);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await onSave(listing.id, {
        المنطقة: formState.المنطقة,
        الاتجاه: formState.الاتجاه,
        'نوع التشطيب': formState['نوع التشطيب'],
        'عداد مياه': formState['عداد مياه'],
        'عداد كهرباء': formState['عداد كهرباء'],
        'عداد غاز': formState['عداد غاز'],
        اسانسير: formState.اسانسير,
        جراج: formState.جراج,
        الدور: formState.الدور,
        'عدد الغرف': formState['عدد الغرف'],
        'عدد الحمامات': formState['عدد الحمامات'],
        المساحة: formState.المساحة,
        'السعر النهائي': formState['السعر النهائي'],
        'توكيل بيع': formState['توكيل بيع'],
        'اسم المالك': formState['اسم المالك'],
        'رقم التواصل': formState['رقم التواصل'],
        'معلومات السيلز والعمولة': formState['معلومات السيلز والعمولة'],
        ملحوظات: formState.ملحوظات,
        publisherStatus: formState.publisherStatus,
        verificationReason: formState.verificationReason,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
      role="dialog"
      aria-modal="true"
      aria-label="تفاصيل وتعديل الوحدة"
    >
      <div className="w-full max-w-2xl bg-white h-full border-r border-slate-200 flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">{listing.المنطقة}</h2>
            <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-2">
              <span>{listing.sourceCompany}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{listing['تاريخ التجميع']}</span>
              {safeUrl && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-teal-700 hover:underline"
                  >
                    <span>الرابط الأصلي</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Publisher Verification Status */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label
                htmlFor="drawer-publisher-status"
                className="text-xs font-semibold text-slate-800"
              >
                نتيجة فحص الوسيط والمطور
              </label>
              <select
                id="drawer-publisher-status"
                value={formState.publisherStatus || 'unknown'}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    publisherStatus: e.target.value as PublisherStatus,
                  })
                }
                className="h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-700"
              >
                <option value="owner_verified">مالك مؤكد (بدون وسيط)</option>
                <option value="resale_verified">ريسيل مؤكد (بدون مطور)</option>
                <option value="unknown">بدون مؤشرات وسيط أو مطور</option>
                <option value="broker">وسيط / شركة عقارية</option>
                <option value="developer">مطور عقاري / طرح أولي</option>
              </select>
            </div>
            {listing.verificationReason && (
              <p className="text-xs text-slate-600 leading-relaxed">{listing.verificationReason}</p>
            )}
          </div>

          {/* Sales Workflow: Owner/Broker & Done -> Sales Landing */}
          <div className="p-4 bg-teal-50/50 border border-teal-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  إجراء السيلز ({activeSalesRep})
                </div>
                <div className="text-[11px] text-slate-600">
                  تصنيف Owner/Broker ينسخ الرقم والتفاصيل لشيت منفصل، وزر Done يرحّل لـ Sales Landing بملاحظة: الداتا مشتركة بنسبة 70% و (محمود وعبده 30%).
                </div>
              </div>
              <select
                aria-label="تصنيف Owner أو Broker"
                value={formState.salesClassification || ''}
                onChange={(e) => {
                  const nextRole = e.target.value as 'owner' | 'broker' | '';
                  setFormState({ ...formState, salesClassification: nextRole });
                  onClassifySalesRole(listing, nextRole);
                }}
                className="h-8 px-2.5 text-xs font-semibold bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-700"
              >
                <option value="">اختر Owner أو Broker...</option>
                <option value="owner">Owner (مالك)</option>
                <option value="broker">Broker (وسيط)</option>
              </select>
            </div>

            {listing.doneBySales ? (
              <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-md text-xs font-semibold text-emerald-900">
                تم تنفيذ Done بواسطة {listing.doneBySales} {listing.doneAt ? `(${listing.doneAt})` : ''}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={doneCustomNote}
                  onChange={(e) => setDoneCustomNote(e.target.value)}
                  placeholder="ملاحظة إضافية عند الإغلاق (تُضاف مع الداتا مشتركة بنسبة 70% و محمود وعبده 30%)..."
                  className="flex-1 min-w-[200px] h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => onMarkSalesDone(listing, doneCustomNote)}
                  className="px-3.5 h-8 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors cursor-pointer shrink-0"
                >
                  تأكيد Done → Sales Landing
                </button>
              </div>
            )}
          </div>

          {/* Direct Contact Options & Payment / Price-per-Meter Summary */}
          {(telHref || waHref || safeUrl || listing.pricePerMeter || listing.paymentPlan || listing.isVerifiedListing || listing.unitCategory) && (
            <div className="p-4 bg-white border border-slate-200 rounded-lg space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  التواصل المباشر وتفاصيل السداد والتقييم
                </span>
                {listing.isVerifiedListing && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800">
                    <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>إعلان موثق من المنصة</span>
                  </span>
                )}
              </div>

              {(listing.pricePerMeter || listing.paymentPlan || listing.unitCategory) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  {listing.unitCategory && (
                    <div className="p-2 bg-slate-50 rounded border border-slate-200">
                      <span className="text-slate-500 block">تصنيف الوحدة</span>
                      <span className="font-semibold text-slate-900">{listing.unitCategory}</span>
                    </div>
                  )}
                  {listing.pricePerMeter && (
                    <div className="p-2 bg-slate-50 rounded border border-slate-200">
                      <span className="text-slate-500 block">سعر المتر التقديري</span>
                      <span className="font-semibold text-teal-800 tabular-nums">{listing.pricePerMeter}</span>
                    </div>
                  )}
                  {listing.paymentPlan && (
                    <div className="p-2 bg-slate-50 rounded border border-slate-200 sm:col-span-2">
                      <span className="text-slate-500 block">خطة السداد</span>
                      <span className="font-semibold text-slate-900">{listing.paymentPlan}</span>
                    </div>
                  )}
                </div>
              )}

              {(telHref || waHref || safeUrl) && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {telHref && (
                    <a
                      href={telHref}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="tabular-nums font-mono">{listing['رقم التواصل']}</span>
                    </a>
                  )}
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>واتساب مباشر</span>
                    </a>
                  )}
                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>فتح صفحة الإعلان</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Manual Sales & Commission Highlighted Input */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
            <label
              htmlFor="drawer-sales-info"
              className="block text-sm font-semibold text-slate-900"
            >
              معلومات السيلز والعمولة (تُملأ يدوياً)
            </label>
            <input
              id="drawer-sales-info"
              type="text"
              value={formState['معلومات السيلز والعمولة']}
              onChange={(e) =>
                setFormState({ ...formState, 'معلومات السيلز والعمولة': e.target.value })
              }
              placeholder="مثال: أ/ أحمد — عمولة 1.5% من المشتري"
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>

          {/* All Remaining Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {LISTING_COLUMNS.filter(
              (col) =>
                col.key !== 'معلومات السيلز والعمولة' &&
                col.key !== 'ملحوظات' &&
                col.key !== 'تاريخ التجميع'
            ).map((col) => {
              const val = String(formState[col.key] ?? '');
              if (col.triState) {
                return (
                  <div key={String(col.key)}>
                    <label
                      htmlFor={`field-${String(col.key)}`}
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      {col.label}
                    </label>
                    <select
                      id={`field-${String(col.key)}`}
                      value={val}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          [col.key]: e.target.value as TriState,
                        })
                      }
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                    >
                      <option value="نعم">نعم</option>
                      <option value="لا">لا</option>
                      <option value="غير محدد">غير محدد</option>
                    </select>
                  </div>
                );
              }

              return (
                <div key={String(col.key)}>
                  <label
                    htmlFor={`field-${String(col.key)}`}
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    {col.label}
                  </label>
                  <input
                    id={`field-${String(col.key)}`}
                    type="text"
                    value={val}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        [col.key]: e.target.value,
                      })
                    }
                    className={`w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 ${
                      col.numeric ? 'tabular-nums font-mono' : ''
                    }`}
                  />
                </div>
              );
            })}
          </div>

          <div>
            <label htmlFor="field-notes" className="block text-xs font-medium text-slate-600 mb-1">
              ملحوظات (تنتهي تلقائياً بوسم المصدر وتشمل مساحة الجاردن للأرضي بجاردن)
            </label>
            <textarea
              id="field-notes"
              rows={4}
              value={formState.ملحوظات}
              onChange={(e) => setFormState({ ...formState, ملحوظات: e.target.value })}
              className="w-full p-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 leading-relaxed"
            />
          </div>

          {/* Drawer Footer */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={async () => {
                await onDelete(listing.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>حذف الوحدة</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{isSaving ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
