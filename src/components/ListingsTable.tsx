import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Check, Search, Trash2, Eye, Plus, Phone, MessageCircle, BadgeCheck } from 'lucide-react';
import { LISTING_COLUMNS, PropertyListing, PublisherStatus, TargetCityId, TriState } from '../types/listing';
import { SALES_TEAM } from '../services/googleSheets';

interface ListingsTableProps {
  listings: PropertyListing[];
  isLoading: boolean;
  onUpdateField: (id: string, field: keyof PropertyListing, value: string) => Promise<void>;
  onDeleteSelected: (ids: string[]) => Promise<void>;
  onSelectListing: (listing: PropertyListing) => void;
  onGoToScrape: () => void;
  activeSalesRep: string;
  onChangeActiveSalesRep: (name: string) => void;
  onClassifySalesRole: (listing: PropertyListing, role: 'owner' | 'broker' | '') => void;
  onMarkSalesDone: (listing: PropertyListing) => void;
  sheetsConnected: boolean;
}

type SegmentFilter = 'all' | 'verified' | 'owner' | 'resale' | 'garden' | 'needs_sales';

function detectListingCity(item: PropertyListing): Exclude<TargetCityId, 'all'> | 'other' {
  const hay = `${item.المنطقة} ${item.ملحوظات} ${item.sourceUrl}`.toLowerCase();
  if (/مدينت[يى]|بريفادو|پريڤادو|privado|madinaty|l=2944|%d9%85%d8%af%d9%8a%d9%86%d8%aa%d9%8a/i.test(hay)) {
    return 'madinaty';
  }
  if (/هليوبوليس\s*الجديد[ةه]|هيليوبوليس\s*الجديد[ةه]|new[\s-]*heliopolis|طلال[ةه]|talala|l=20209|%d9%87%d9%84%d9%8a%d9%88%d8%a8%d9%88%d9%84%d9%8a%d8%b3/i.test(hay)) {
    return 'new_heliopolis';
  }
  if (
    /شروق|shorouk|البروج|burouj|الباتيو|patio|وصال|wesal|ديفينا|معادي\s*فيو|المستثمر\s*الصغير|اسكان\s*الشباب|إسكان\s*الشباب|l=10359/i.test(
      hay
    )
  ) {
    return 'shorouk';
  }
  return 'other';
}

function renderTriStateText(val: TriState) {
  if (val === 'نعم') {
    return <span className="text-emerald-700 font-semibold">نعم</span>;
  }
  if (val === 'لا') {
    return <span className="text-red-700 font-semibold">لا</span>;
  }
  return <span className="text-slate-400">غير محدد</span>;
}

function renderPublisherCheckText(status?: PublisherStatus) {
  if (status === 'owner_verified') {
    return <span className="text-emerald-700 font-semibold">مالك مؤكد</span>;
  }
  if (status === 'resale_verified') {
    return <span className="text-teal-800 font-semibold">ريسيل مؤكد</span>;
  }
  if (status === 'broker') {
    return <span className="text-amber-700 font-semibold">وسيط / شركة</span>;
  }
  if (status === 'developer') {
    return <span className="text-red-700 font-semibold">مطور عقاري</span>;
  }
  return <span className="text-slate-500">بدون مؤشرات وسيط</span>;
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
      // Fall back to deriving from phone
    }
  }
  const clean = listing['رقم التواصل'].replace(/[^\d]/g, '');
  if (/^01[0125]\d{8}$/.test(clean)) return `https://wa.me/2${clean}`;
  if (/^201[0125]\d{8}$/.test(clean)) return `https://wa.me/${clean}`;
  return null;
}

const WEBSITE_FILTER_DEFINITIONS: Array<{
  id: string;
  label: string;
  matchCompanies: string[];
}> = [
  { id: 'Property Finder', label: 'بروبرتي فايندر', matchCompanies: ['Property Finder'] },
  { id: 'Bayut Egypt', label: 'بيوت مصر', matchCompanies: ['Bayut Egypt'] },
  { id: 'Nawy', label: 'ناوي', matchCompanies: ['Nawy'] },
  { id: 'Aqarmap', label: 'عقارماب', matchCompanies: ['Aqarmap'] },
  { id: 'Dubizzle Egypt', label: 'دوبيزل مصر', matchCompanies: ['Dubizzle Egypt', 'OLX Egypt'] },
  { id: 'OpenSooq Egypt', label: 'السوق المفتوح', matchCompanies: ['OpenSooq Egypt', 'OpenSooq'] },
  { id: 'Mourjan', label: 'مرجان', matchCompanies: ['Mourjan'] },
  { id: 'Facebook', label: 'فيسبوك', matchCompanies: ['Facebook'] },
];

function getCompanyArabicLabel(company: string): string {
  const found = WEBSITE_FILTER_DEFINITIONS.find((def) =>
    def.matchCompanies.some((c) => c.toLowerCase() === company.trim().toLowerCase())
  );
  return found ? found.label : company || 'غير محدد';
}

function getSafeExternalUrl(url: string): string | null {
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

export function ListingsTable({
  listings,
  isLoading,
  onUpdateField,
  onDeleteSelected,
  onSelectListing,
  onGoToScrape,
  activeSalesRep,
  onChangeActiveSalesRep,
  onClassifySalesRole,
  onMarkSalesDone,
  sheetsConnected,
}: ListingsTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [segment, setSegment] = useState<SegmentFilter>('all');
  const [cityFilter, setCityFilter] = useState<TargetCityId>('all');
  const [companyFilter, setCompanyFilter] = useState<string>('الكل');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingSalesId, setEditingSalesId] = useState<string | null>(null);
  const [editingSalesValue, setEditingSalesValue] = useState<string>('');
  const [copiedTsv, setCopiedTsv] = useState(false);

  const cityFilters = useMemo(() => {
    let shorouk = 0;
    let madinaty = 0;
    let newHeliopolis = 0;
    for (const item of listings) {
      const c = detectListingCity(item);
      if (c === 'madinaty') madinaty += 1;
      else if (c === 'new_heliopolis') newHeliopolis += 1;
      else if (c === 'shorouk') shorouk += 1;
    }
    return [
      { id: 'all' as TargetCityId, label: 'كل المدن', count: listings.length },
      { id: 'shorouk' as TargetCityId, label: 'مدينة الشروق', count: shorouk },
      { id: 'madinaty' as TargetCityId, label: 'مدينتي', count: madinaty },
      { id: 'new_heliopolis' as TargetCityId, label: 'هليوبوليس الجديدة', count: newHeliopolis },
    ];
  }, [listings]);

  const websiteFilters = useMemo(() => {
    const countsByKey = new Map<string, number>();
    const extraCompanies = new Map<string, number>();

    for (const item of listings) {
      const company = (item.sourceCompany || '').trim();
      if (!company) continue;
      const matchedDef = WEBSITE_FILTER_DEFINITIONS.find((def) =>
        def.matchCompanies.some((c) => c.toLowerCase() === company.toLowerCase())
      );
      if (matchedDef) {
        countsByKey.set(matchedDef.id, (countsByKey.get(matchedDef.id) || 0) + 1);
      } else {
        extraCompanies.set(company, (extraCompanies.get(company) || 0) + 1);
      }
    }

    const tabs: Array<{ id: string; label: string; count: number }> = [
      { id: 'الكل', label: 'كل المواقع', count: listings.length },
      ...WEBSITE_FILTER_DEFINITIONS.map((def) => ({
        id: def.id,
        label: def.label,
        count: countsByKey.get(def.id) || 0,
      })),
    ];

    for (const [company, count] of extraCompanies.entries()) {
      tabs.push({ id: company, label: company, count });
    }

    return tabs;
  }, [listings]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const activeDef = WEBSITE_FILTER_DEFINITIONS.find((def) => def.id === companyFilter);

    return listings.filter((item) => {
      if (
        segment === 'verified' &&
        (item.publisherStatus === 'broker' || item.publisherStatus === 'developer')
      ) {
        return false;
      }
      if (segment === 'owner' && item.sellerType !== 'من المالك' && item.publisherStatus !== 'owner_verified') {
        return false;
      }
      if (segment === 'resale' && item.sellerType !== 'ريسيل' && item.publisherStatus !== 'resale_verified') {
        return false;
      }
      if (segment === 'garden' && !/جاردن|حديقة/.test(item.الدور)) return false;
      if (segment === 'needs_sales' && item['معلومات السيلز والعمولة'].trim() !== '') return false;

      if (cityFilter !== 'all' && detectListingCity(item) !== cityFilter) {
        return false;
      }

      if (companyFilter !== 'الكل') {
        const company = (item.sourceCompany || '').trim();
        if (activeDef) {
          const matches = activeDef.matchCompanies.some(
            (c) => c.toLowerCase() === company.toLowerCase()
          );
          if (!matches) return false;
        } else if (company !== companyFilter) {
          return false;
        }
      }

      if (!q) return true;
      return (
        item.المنطقة.toLowerCase().includes(q) ||
        item['نوع التشطيب'].toLowerCase().includes(q) ||
        item.المساحة.toLowerCase().includes(q) ||
        item['السعر النهائي'].toLowerCase().includes(q) ||
        item['اسم المالك'].toLowerCase().includes(q) ||
        item['رقم التواصل'].toLowerCase().includes(q) ||
        item.ملحوظات.toLowerCase().includes(q) ||
        item['معلومات السيلز والعمولة'].toLowerCase().includes(q) ||
        item.sourceCompany.toLowerCase().includes(q)
      );
    });
  }, [listings, searchQuery, segment, cityFilter, companyFilter]);

  const [currentPage, setCurrentPage] = useState<number>(1);
  const PAGE_SIZE = 50;
  const topListingIdRef = useRef<string | undefined>(listings[0]?.id);

  useEffect(() => {
    const topId = listings[0]?.id;
    if (topId && topListingIdRef.current && topId !== topListingIdRef.current) {
      setCurrentPage(1);
    }
    topListingIdRef.current = topId;
  }, [listings]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const stats = useMemo(() => {
    const total = listings.length;
    const ownerCount = listings.filter((i) => i.sellerType === 'من المالك').length;
    const gardenCount = listings.filter((i) => /جاردن|حديقة/.test(i.الدور)).length;
    const missingSalesCount = listings.filter((i) => i['معلومات السيلز والعمولة'].trim() === '').length;
    return { total, ownerCount, gardenCount, missingSalesCount };
  }, [listings]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((item) => selectedIds.has(item.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((item) => item.id)));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyTsv = async () => {
    const headers = LISTING_COLUMNS.map((c) => c.label).join('\t');
    const rows = filtered.map((item) =>
      LISTING_COLUMNS.map((c) =>
        String(item[c.key] ?? '').replace(/\t/g, ' ').replace(/\r?\n/g, ' ')
      ).join('\t')
    );
    await navigator.clipboard.writeText([headers, ...rows].join('\n'));
    setCopiedTsv(true);
    setTimeout(() => setCopiedTsv(false), 2000);
  };

  const commitSalesEdit = async (id: string) => {
    setEditingSalesId(null);
    await onUpdateField(id, 'معلومات السيلز والعمولة', editingSalesValue.trim());
  };

  return (
    <div className="space-y-4">
      {/* 4-column Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">إجمالي الوحدات المجمعة</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{stats.total}</div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">من المالك مباشرة</div>
          <div className="mt-1 text-2xl font-bold text-teal-800 tabular-nums">{stats.ownerCount}</div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">وحدات ارضي بجاردن</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{stats.gardenCount}</div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">تحتاج إدخال السيلز والعمولة</div>
          <div className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">{stats.missingSalesCount}</div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-sm min-w-[200px]">
              <Search
                className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="بحث بالمنطقة، السعر، المساحة، الرقم..."
                className="w-full h-9 pr-9 pl-3 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'verified', label: 'بدون وسيط ومطور' },
                  { id: 'owner', label: 'من المالك' },
                  { id: 'resale', label: 'ريسيل' },
                  { id: 'garden', label: 'ارضي بجاردن' },
                  { id: 'needs_sales', label: 'بدون عمولة' },
                ] as Array<{ id: SegmentFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSegment(tab.id);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    segment === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await onDeleteSelected(Array.from(selectedIds));
                  setSelectedIds(new Set());
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>حذف المحدد ({selectedIds.size})</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyTsv}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {copiedTsv ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedTsv ? 'تم النسخ لـ Sheets' : 'نسخ لـ Google Sheets'}</span>
            </button>

            <button
              type="button"
              onClick={onGoToScrape}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>جلب عروض جديدة</span>
            </button>
          </div>
        </div>

        {/* Per-City Filter Bar */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-slate-600 ml-1 shrink-0">عرض حسب المدينة:</span>
          {cityFilters.map((cityItem) => {
            const active = cityFilter === cityItem.id;
            return (
              <button
                key={cityItem.id}
                type="button"
                onClick={() => {
                  setCityFilter(cityItem.id);
                  setCurrentPage(1);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{cityItem.label}</span>
                <span
                  className={`px-1.5 py-0.5 text-[11px] rounded tabular-nums ${
                    active ? 'bg-slate-700 text-slate-100' : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {cityItem.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Per-Website Filter Bar */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-slate-600 ml-1 shrink-0">عرض حسب الموقع:</span>
          {websiteFilters.map((site) => {
            const active = companyFilter === site.id;
            return (
              <button
                key={site.id}
                type="button"
                onClick={() => {
                  setCompanyFilter(site.id);
                  setCurrentPage(1);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{site.label}</span>
                <span
                  className={`px-1.5 py-0.5 text-[11px] rounded tabular-nums ${
                    active ? 'bg-teal-800 text-teal-50' : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {site.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Sales Rep Bar */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="table-sales-rep" className="text-xs font-semibold text-slate-700">
              السيلز النشط:
            </label>
            <select
              id="table-sales-rep"
              value={activeSalesRep}
              onChange={(e) => onChangeActiveSalesRep(e.target.value)}
              className="h-8 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
            >
              {SALES_TEAM.map((member) => (
                <option key={member.name} value={member.name}>
                  {member.phone ? `${member.name} (${member.phone})` : member.name}
                </option>
              ))}
            </select>
            <span className="text-[11px] text-slate-500">
              استخدم قائمة <strong>Owner / Broker</strong> لترحيل الرقم والتفاصيل لشيت الملاك أو الوسطاء، وزر <strong>Done</strong> للترحيل إلى <strong>Sales Landing</strong> بملاحظة <strong>الداتا مشتركة بنسبة 70% و (محمود وعبده 30%)</strong>.
            </span>
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
              sheetsConnected
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            {sheetsConnected ? 'متصل بشيت Shorouk_Data' : 'ربط Sheets اختياري من التبويب العلوي'}
          </span>
        </div>
      </div>

      {/* Main High-Density Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : listings.length === 0 ? (
          <div className="py-16 px-6 text-center max-w-lg mx-auto space-y-3">
            <h2 className="text-base font-bold text-slate-900">لا توجد وحدات مجمعة حتى الآن</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              ابدأ بسحب عروض الشروق ريسيل ومن المالك مباشرة من دوبيزل والمواقع العقارية، أو الصق رابط إعلان محدد أو نص إعلان ليتم تفريغه هنا في 19 عموداً منظماً.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onGoToScrape}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>جلب أول مجموعة عروض</span>
              </button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            لا توجد وحدات مطابقة لمرشحات البحث الحالية.
          </div>
        ) : (
          <div className="overflow-x-auto spreadsheet-scroll">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <th className="py-2.5 px-3 w-10 text-center sticky right-0 bg-slate-50 z-10 border-l border-slate-200">
                    <input
                      type="checkbox"
                      aria-label="تحديد الكل"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-2 w-12 text-center bg-slate-50">عرض</th>
                  <th className="py-2.5 px-3 whitespace-nowrap border-l border-slate-100 min-w-[125px]">
                    فحص المعلن
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap border-l border-slate-100 min-w-[120px]">
                    المصدر
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap border-l border-slate-100 min-w-[130px]">
                    Owner / Broker
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap border-l border-slate-100 min-w-[145px]">
                    Sales Landing
                  </th>
                  {LISTING_COLUMNS.map((col) => (
                    <th
                      key={String(col.key)}
                      className={`py-2.5 px-3 whitespace-nowrap border-l border-slate-100 ${col.widthClass}`}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedRows.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  const isEditingSales = editingSalesId === item.id;
                  const safeSourceUrl = getSafeExternalUrl(item.sourceUrl);
                  const sourceLabel = getCompanyArabicLabel(item.sourceCompany);
                  return (
                    <tr
                      key={item.id}
                      className={`h-[42px] transition-colors ${
                        isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/90'
                      }`}
                    >
                      <td className="py-2 px-3 text-center sticky right-0 bg-white z-10 border-l border-slate-200">
                        <input
                          type="checkbox"
                          aria-label={`تحديد وحدة ${item.المنطقة}`}
                          checked={isSelected}
                          onChange={() => toggleRow(item.id)}
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => onSelectListing(item)}
                          title="تفاصيل وتعديل الوحدة"
                          aria-label="تفاصيل وتعديل الوحدة"
                          className="p-1.5 text-slate-500 hover:text-teal-800 hover:bg-teal-50 rounded transition-colors cursor-pointer"
                        >
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </td>
                      <td
                        className="py-2 px-3 border-l border-slate-100 whitespace-nowrap"
                        title={item.verificationReason || ''}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {renderPublisherCheckText(item.publisherStatus)}
                          {item.isVerifiedListing && (
                            <BadgeCheck
                              className="w-3.5 h-3.5 text-teal-700 shrink-0"
                              aria-label="إعلان موثق"
                            />
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 border-l border-slate-100 whitespace-nowrap">
                        {safeSourceUrl ? (
                          <a
                            href={safeSourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-800 hover:bg-teal-50 hover:text-teal-900 rounded border border-slate-200 transition-colors"
                          >
                            {sourceLabel}
                          </a>
                        ) : (
                          <span className="inline-block px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded border border-slate-200">
                            {sourceLabel}
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 border-l border-slate-100 whitespace-nowrap">
                        <select
                          aria-label={`تصنيف Owner أو Broker للوحدة ${item.المنطقة}`}
                          value={item.salesClassification || ''}
                          onChange={(e) =>
                            onClassifySalesRole(
                              item,
                              e.target.value as 'owner' | 'broker' | ''
                            )
                          }
                          className={`h-7 px-2 text-[11px] font-semibold rounded border focus:outline-none focus:border-teal-700 cursor-pointer ${
                            item.salesClassification === 'owner'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                              : item.salesClassification === 'broker'
                                ? 'bg-amber-50 border-amber-300 text-amber-900'
                                : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <option value="">اختر تصنيف...</option>
                          <option value="owner">Owner (مالك)</option>
                          <option value="broker">Broker (وسيط)</option>
                        </select>
                      </td>
                      <td className="py-1.5 px-2.5 border-l border-slate-100 whitespace-nowrap">
                        {item.doneBySales ? (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded"
                            title={item.doneAt || ''}
                          >
                            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Done · {item.doneBySales}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onMarkSalesDone(item)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded transition-colors cursor-pointer"
                          >
                            Done → Sales Landing
                          </button>
                        )}
                      </td>

                      {LISTING_COLUMNS.map((col) => {
                        const rawVal = item[col.key];
                        const val = typeof rawVal === 'string' ? rawVal : String(rawVal ?? '');

                        if (col.key === 'معلومات السيلز والعمولة') {
                          return (
                            <td
                              key={String(col.key)}
                              className="py-1.5 px-3 border-l border-slate-100"
                            >
                              {isEditingSales ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingSalesValue}
                                  onChange={(e) => setEditingSalesValue(e.target.value)}
                                  onBlur={() => commitSalesEdit(item.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitSalesEdit(item.id);
                                    if (e.key === 'Escape') setEditingSalesId(null);
                                  }}
                                  placeholder="أدخل السيلز والعمولة..."
                                  className="w-full h-7 px-2 text-xs bg-white border border-teal-700 rounded focus:outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingSalesId(item.id);
                                    setEditingSalesValue(val);
                                  }}
                                  className="w-full text-right px-2 py-1 rounded hover:bg-slate-100 transition-colors cursor-text min-h-[28px] block truncate"
                                >
                                  {val ? (
                                    <span className="text-slate-900 font-medium">{val}</span>
                                  ) : (
                                    <span className="text-slate-400 italic">اضغط للإضافة يدوياً...</span>
                                  )}
                                </button>
                              )}
                            </td>
                          );
                        }

                        if (col.triState) {
                          return (
                            <td
                              key={String(col.key)}
                              className="py-2 px-3 border-l border-slate-100 whitespace-nowrap"
                            >
                              {renderTriStateText(val as TriState)}
                            </td>
                          );
                        }

                        if (col.key === 'ملحوظات') {
                          return (
                            <td
                              key={String(col.key)}
                              className="py-2 px-3 border-l border-slate-100 max-w-[380px] truncate text-slate-700"
                              title={val}
                            >
                              {val}
                            </td>
                          );
                        }

                        if (col.key === 'رقم التواصل') {
                          const telHref = getTelHref(val);
                          const waHref = getWhatsappHref(item);
                          return (
                            <td
                              key={String(col.key)}
                              className="py-2 px-3 border-l border-slate-100 whitespace-nowrap"
                            >
                              <div className="inline-flex items-center gap-2">
                                <span className="tabular-nums font-mono text-slate-800">{val}</span>
                                {telHref && (
                                  <a
                                    href={telHref}
                                    title="اتصال مباشر"
                                    aria-label="اتصال مباشر"
                                    className="p-1 text-slate-500 hover:text-teal-800 hover:bg-teal-50 rounded transition-colors"
                                  >
                                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                  </a>
                                )}
                                {waHref && (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="تواصل واتساب مباشر"
                                    aria-label="تواصل واتساب مباشر"
                                    className="p-1 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  </a>
                                )}
                              </div>
                            </td>
                          );
                        }

                        if (col.key === 'السعر النهائي') {
                          return (
                            <td
                              key={String(col.key)}
                              className="py-2 px-3 border-l border-slate-100 whitespace-nowrap font-semibold text-slate-900 tabular-nums"
                              title={item.pricePerMeter ? `سعر المتر: ${item.pricePerMeter}` : undefined}
                            >
                              {val}
                            </td>
                          );
                        }

                        return (
                          <td
                            key={String(col.key)}
                            className={`py-2 px-3 border-l border-slate-100 whitespace-nowrap ${
                              col.numeric ? 'tabular-nums font-mono text-slate-800' : 'text-slate-800'
                            }`}
                          >
                            {val}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && filtered.length > PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div>
              عرض{' '}
              <span className="font-semibold text-slate-900 tabular-nums">
                {(safePage - 1) * PAGE_SIZE + 1}
              </span>{' '}
              –{' '}
              <span className="font-semibold text-slate-900 tabular-nums">
                {Math.min(safePage * PAGE_SIZE, filtered.length)}
              </span>{' '}
              من أصل{' '}
              <span className="font-semibold text-slate-900 tabular-nums">{filtered.length}</span> وحدة
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                السابق
              </button>
              <span className="tabular-nums font-medium text-slate-800">
                صفحة {safePage} من {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                التالي
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
