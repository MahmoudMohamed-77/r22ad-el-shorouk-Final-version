import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { ExternalLink, Globe, Link2, FileText, Loader2, AlertCircle, CheckCircle2, ShieldCheck, Upload, Clock, Play } from 'lucide-react';
import { ScrapeAttemptReport, ScrapeResponse, ScrapeScheduleState, TargetCityId, TargetWebsiteId } from '../types/listing';

interface ScrapePanelProps {
  mode: 'search' | 'url' | 'text';
  initialDistrict?: string;
  scheduleState: ScrapeScheduleState | null;
  onScheduleStateChange: (next: ScrapeScheduleState) => void;
  onScrapeCompleted: (res: ScrapeResponse) => void;
  onListingsRefresh?: () => void;
  onSwitchToTable: () => void;
}

const ALL_ACTIVE_WEBSITES: Array<Exclude<TargetWebsiteId, 'all'>> = [
  'propertyfinder',
  'bayut',
  'nawy',
  'aqarmap',
  'dubizzle',
  'opensooq',
  'mourjan',
  'facebook',
];

const WEBSITE_CATEGORIES: Array<{
  title: string;
  items: Array<{ id: Exclude<TargetWebsiteId, 'all'>; label: string; domain: string }>;
}> = [
  {
    title: 'البوابات العقارية المتخصصة (بيانات منظمة وريسيل كمبوندات)',
    items: [
      { id: 'propertyfinder', label: 'بروبرتي فايندر', domain: 'propertyfinder.eg' },
      { id: 'bayut', label: 'بيوت مصر', domain: 'bayut.eg' },
      { id: 'nawy', label: 'ناوي (ريسيل)', domain: 'nawy.com' },
      { id: 'aqarmap', label: 'عقارماب', domain: 'aqarmap.com.eg' },
      { id: 'dubizzle', label: 'دوبيزل مصر (OLX)', domain: 'dubizzle.com.eg' },
    ],
  },
  {
    title: 'الإعلانات المبوبة والمنصات المباشرة (من المالك)',
    items: [
      { id: 'opensooq', label: 'السوق المفتوح', domain: 'eg.opensooq.com' },
      { id: 'mourjan', label: 'مرجان', domain: 'eg.mourjan.com' },
    ],
  },
  {
    title: 'قنوات التواصل والمجتمعات المحلية (فرص ولقطة شرق القاهرة)',
    items: [
      { id: 'facebook', label: 'فيسبوك والمجموعات العقارية', domain: 'facebook.com' },
    ],
  },
];

const CITY_OPTIONS: Array<{ id: TargetCityId; label: string }> = [
  { id: 'all', label: 'الكل (الشروق + مدينتي + هليوبوليس الجديدة)' },
  { id: 'shorouk', label: 'مدينة الشروق' },
  { id: 'madinaty', label: 'مدينتي' },
  { id: 'new_heliopolis', label: 'هليوبوليس الجديدة' },
];

const SHOROUK_DISTRICTS = [
  'كمبوند البروج',
  'سوديك إيست',
  'الباتيو 5 إيست',
  'الباتيو كازا',
  'الباتيو برايم',
  'مدينة وصال',
  'ديفينا جاردنز',
  'معادي فيو',
  'الشروق سبرينجز',
  'كمبوند الشروق 2000',
  'مايان الشروق',
  'كليوباترا بالاس',
  'جرين فالي',
  'لايف بارك الشروق',
  'بانوراما الشروق',
  'حي النادي',
  'حي النخيل',
  'المنطقة الأولى',
  'المنطقة الثانية',
  'المنطقة الثالثة',
  'المنطقة الرابعة',
  'المنطقة الخامسة',
  'المنطقة السادسة',
  'المنطقة السابعة',
  'المنطقة الثامنة',
  'المنطقة التاسعة',
  'الحي الأول',
  'الحي الثاني',
  'الحي الثالث',
  'الحي الرابع',
  'الحي الخامس',
  'الحي السادس',
  'الحي السابع',
  'الحي الثامن',
  'الحي التاسع',
  'إسكان الشباب',
  'المستثمر الصغير',
  'دار مصر الشروق',
  'سكن مصر الشروق',
  'جنة الشروق',
];

const MADINATY_DISTRICTS = [
  'بريفادو مدينتي',
  'مدينتي B1',
  'مدينتي B2',
  'مدينتي B3',
  'مدينتي B6',
  'مدينتي B7',
  'مدينتي B8',
  'مدينتي B10',
  'مدينتي B11',
  'مدينتي B12',
  'مدينتي B14',
  'مدينتي B15',
  'فيلات مدينتي',
  'سيليا',
];

const NEW_HELIOPOLIS_DISTRICTS = [
  'سوديك إيست - هليوبوليس الجديدة',
  'كمبوند طلالة - هليوبوليس الجديدة',
  'كورنيش هليوبوليس الجديدة',
  'الحي الأول - هليوبوليس الجديدة',
  'الحي الثاني - هليوبوليس الجديدة',
  'الحي الثالث - هليوبوليس الجديدة',
  'الحي الرابع - هليوبوليس الجديدة',
  'الحي الخامس - هليوبوليس الجديدة',
  'الحي السادس - هليوبوليس الجديدة',
  'الحي السابع - هليوبوليس الجديدة',
  'الحي الثامن - هليوبوليس الجديدة',
];

const ALL_DISTRICTS = [
  'الكل',
  ...SHOROUK_DISTRICTS,
  ...MADINATY_DISTRICTS,
  ...NEW_HELIOPOLIS_DISTRICTS,
];

function getDistrictsForCity(city: TargetCityId): string[] {
  if (city === 'shorouk') return ['الكل', ...SHOROUK_DISTRICTS];
  if (city === 'madinaty') return ['الكل', ...MADINATY_DISTRICTS];
  if (city === 'new_heliopolis') return ['الكل', ...NEW_HELIOPOLIS_DISTRICTS];
  return ALL_DISTRICTS;
}

const UNIT_TYPES = [
  'الكل',
  'شقة',
  'ارضي بجاردن',
  'دوبلكس',
  'تاون هاوس',
  'توين هاوس',
  'فيلا / تاون هاوس',
  'رووف',
  'تجاري / إداري',
];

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

export function ScrapePanel({
  mode,
  initialDistrict,
  scheduleState,
  onScheduleStateChange,
  onScrapeCompleted,
  onListingsRefresh,
  onSwitchToTable,
}: ScrapePanelProps) {
  // Search mode state
  const [selectedWebsites, setSelectedWebsites] = useState<Array<Exclude<TargetWebsiteId, 'all'>>>(
    ALL_ACTIVE_WEBSITES
  );
  const [city, setCity] = useState<TargetCityId>('all');
  const [sellerFilter, setSellerFilter] = useState<'all' | 'owner' | 'resale'>('all');
  const [district, setDistrict] = useState<string>('الكل');
  const [unitType, setUnitType] = useState<string>('الكل');
  const [maxPages, setMaxPages] = useState<number>(100);
  const [startPage, setStartPage] = useState<number>(1);
  const [customQuery, setCustomQuery] = useState<string>('');
  const [excludeBrokers, setExcludeBrokers] = useState<boolean>(true);
  const [excludeDevelopers, setExcludeDevelopers] = useState<boolean>(true);
  const [verifiedOnly, setVerifiedOnly] = useState<boolean>(false);

  const availableDistricts = getDistrictsForCity(city);

  useEffect(() => {
    if (!initialDistrict) return;
    if (initialDistrict === 'مدينة الشروق (عام)') {
      setCity('shorouk');
      setDistrict('الكل');
      return;
    }
    if (initialDistrict === 'مدينتي (عام)') {
      setCity('madinaty');
      setDistrict('الكل');
      return;
    }
    if (initialDistrict === 'هليوبوليس الجديدة (عام)') {
      setCity('new_heliopolis');
      setDistrict('الكل');
      return;
    }
    if (MADINATY_DISTRICTS.some((d) => d === initialDistrict || initialDistrict.includes('مدينتي') || initialDistrict.includes('بريفادو'))) {
      setCity('madinaty');
      if (MADINATY_DISTRICTS.includes(initialDistrict)) {
        setDistrict(initialDistrict);
      } else {
        setDistrict('الكل');
        setCustomQuery(initialDistrict.replace(/\s*-\s*مدينتي/, '').trim());
      }
      return;
    }
    if (NEW_HELIOPOLIS_DISTRICTS.some((d) => d === initialDistrict || initialDistrict.includes('هليوبوليس'))) {
      setCity('new_heliopolis');
      if (NEW_HELIOPOLIS_DISTRICTS.includes(initialDistrict)) {
        setDistrict(initialDistrict);
      } else {
        setDistrict('الكل');
        setCustomQuery(initialDistrict.replace(/\s*-\s*هليوبوليس الجديدة/, '').trim());
      }
      return;
    }
    if (SHOROUK_DISTRICTS.includes(initialDistrict)) {
      setCity('shorouk');
      setDistrict(initialDistrict);
    } else {
      setDistrict('الكل');
      setCustomQuery(initialDistrict);
    }
  }, [initialDistrict]);

  // URL mode state
  const [urlsInput, setUrlsInput] = useState<string>('');

  // Text mode state
  const [rawText, setRawText] = useState<string>('');
  const [sourceCompany, setSourceCompany] = useState<string>('');
  const [sourceUrl, setSourceUrl] = useState<string>('');

  // Execution state
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [progressState, setProgressState] = useState<{
    currentPage: number;
    totalPages: number;
    extractedCount: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ScrapeResponse | null>(null);

  // Scheduled auto-scrape state (synced via App SSE stream)
  const [scheduleBusy, setScheduleBusy] = useState<boolean>(false);

  useEffect(() => {
    if (mode !== 'search' || scheduleState !== null) return;
    let active = true;
    void fetch('/api/schedule')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          onScheduleStateChange(data as ScrapeScheduleState);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode, scheduleState, onScheduleStateChange]);

  const handleUpdateSchedule = async (patch: Record<string, unknown>) => {
    setScheduleBusy(true);
    try {
      const res = await fetch('/api/schedule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        onScheduleStateChange((await res.json()) as ScrapeScheduleState);
      }
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleRunScheduleNow = async () => {
    setScheduleBusy(true);
    try {
      const res = await fetch('/api/schedule/run-now', { method: 'POST' });
      if (res.ok) {
        const next = (await res.json()) as ScrapeScheduleState;
        onScheduleStateChange(next);
        onListingsRefresh?.();
      }
    } finally {
      setScheduleBusy(false);
    }
  };

  const toggleWebsite = (id: Exclude<TargetWebsiteId, 'all'>) => {
    setSelectedWebsites((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSearchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setProgressState(null);
    setErrorMsg(null);
    setLastResult(null);

    const safePages = Math.min(Math.max(Math.floor(maxPages) || 1, 1), 100);
    const safeStart = Math.min(Math.max(Math.floor(startPage) || 1, 1), 100);

    try {
      const response = await fetch('/api/scrape/search-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websites: selectedWebsites.length > 0 ? selectedWebsites : ['all'],
          city,
          sellerFilter,
          district,
          unitType,
          maxResults: safePages * 30,
          maxPages: safePages,
          startPage: safeStart,
          customQuery,
          excludeBrokers,
          excludeDevelopers,
          verifiedOnly,
        }),
      });

      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'حدث خطأ أثناء جلب العروض من المواقع.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalResult: ScrapeResponse | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const event = JSON.parse(trimmed);
          if (event.type === 'progress') {
            setProgressState({
              currentPage: event.currentPage,
              totalPages: event.totalPages,
              extractedCount: event.extractedCount,
            });
          } else if (event.type === 'error') {
            throw new Error(event.error || 'تعذر إتمام عملية الجلب.');
          } else if (event.type === 'done') {
            finalResult = event.result as ScrapeResponse;
          }
        }
      }

      if (buffer.trim()) {
        const event = JSON.parse(buffer.trim());
        if (event.type === 'error') {
          throw new Error(event.error || 'تعذر إتمام عملية الجلب.');
        } else if (event.type === 'done') {
          finalResult = event.result as ScrapeResponse;
        }
      }

      if (!finalResult) {
        throw new Error('لم تكتمل الاستجابة من الخادم.');
      }

      setLastResult(finalResult);
      onScrapeCompleted(finalResult);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إتمام عملية الجلب.');
    } finally {
      setIsLoading(false);
      setProgressState(null);
    }
  };

  const handleUrlSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const urls = urlsInput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (urls.length === 0) {
      setErrorMsg('يرجى إدخال رابط إعلان واحد على الأقل.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    setLastResult(null);

    try {
      const response = await fetch('/api/scrape/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, excludeBrokers, excludeDevelopers }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'فشل استخراج البيانات من الروابط.');
      }
      setLastResult(data as ScrapeResponse);
      onScrapeCompleted(data as ScrapeResponse);
      if ((data as ScrapeResponse).added.length > 0) {
        setUrlsInput('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة الروابط.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setRawText(content);
      const lower = file.name.toLowerCase();
      if (!sourceCompany.trim()) {
        if (lower.includes('dubizzle') || content.includes('dubizzle.com.eg')) {
          setSourceCompany('Dubizzle Egypt');
        } else if (lower.includes('aqarmap') || content.includes('aqarmap.com.eg')) {
          setSourceCompany('Aqarmap');
        } else if (lower.includes('propertyfinder') || content.includes('propertyfinder.eg')) {
          setSourceCompany('Property Finder');
        } else if (lower.includes('bayut') || content.includes('bayut.eg')) {
          setSourceCompany('Bayut Egypt');
        } else if (lower.includes('nawy') || content.includes('nawy.com')) {
          setSourceCompany('Nawy');
        } else if (lower.includes('opensooq') || content.includes('opensooq.com')) {
          setSourceCompany('OpenSooq Egypt');
        } else if (lower.includes('mourjan') || content.includes('mourjan.com')) {
          setSourceCompany('Mourjan');
        } else if (lower.includes('facebook') || content.includes('facebook.com')) {
          setSourceCompany('Facebook');
        }
      }
      setErrorMsg(null);
    } catch {
      setErrorMsg('تعذر قراءة الملف المحدد.');
    } finally {
      e.target.value = '';
    }
  };

  const handleTextSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (rawText.trim().length < 15) {
      setErrorMsg('يرجى لصق نص الإعلان أو رفع صفحة HTML محفوظة ليتم تحليلها.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    setLastResult(null);

    try {
      const response = await fetch('/api/scrape/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText,
          sourceCompany: sourceCompany.trim() || undefined,
          sourceUrl: sourceUrl.trim() || undefined,
          excludeBrokers,
          excludeDevelopers,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحليل نص الإعلان.');
      }
      setLastResult(data as ScrapeResponse);
      onScrapeCompleted(data as ScrapeResponse);
      if ((data as ScrapeResponse).added.length > 0) {
        setRawText('');
        setSourceCompany('');
        setSourceUrl('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء تحليل النص.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Main Form Surface */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        {mode === 'search' && (
          <form onSubmit={handleSearchSubmit} className="space-y-6">
            <div className="border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2.5 text-slate-900">
                <Globe className="w-5 h-5 text-teal-700" aria-hidden="true" />
                <h1 className="text-xl font-bold">جلب عروض الشروق ومدينتي وهليوبوليس الجديدة</h1>
              </div>
              <p className="mt-1.5 text-sm text-slate-600">
                يبحث النظام في المواقع المحددة عن وحدات ريسيل ومن المالك مباشرة في مدينة الشروق ومدينتي وهليوبوليس الجديدة، ويستخرج الحقول الـ 19 بدقة مع ترك غير المعلوم كـ «غير محدد» وترك خانة السيلز فارغة للتعبئة اليدوية.
              </p>
            </div>

            {/* Target Websites */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-sm font-semibold text-slate-800">
                  المواقع والمنصات المستهدفة (8 مصادر)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedWebsites(ALL_ACTIVE_WEBSITES)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                  >
                    تحديد الكل (8 مواقع)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedWebsites(['propertyfinder', 'aqarmap', 'dubizzle'])}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                  >
                    بروبرتي فايندر + عقارماب + دوبيزل فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWebsites(['propertyfinder', 'aqarmap', 'bayut', 'nawy']);
                      setSellerFilter('resale');
                      setExcludeDevelopers(true);
                      setExcludeBrokers(false);
                      setVerifiedOnly(true);
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md transition-colors cursor-pointer"
                  >
                    ريسيل الكمبوندات (بروبرتي فايندر + بيوت + ناوي + عقارماب)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWebsites(['dubizzle', 'opensooq', 'mourjan', 'facebook']);
                      setSellerFilter('owner');
                      setExcludeDevelopers(true);
                      setExcludeBrokers(true);
                      setVerifiedOnly(false);
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                  >
                    من المالك والمجتمعات (دوبيزل + السوق المفتوح + مرجان + فيسبوك)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {WEBSITE_CATEGORIES.map((group) => (
                  <div
                    key={group.title}
                    className="bg-slate-50/70 border border-slate-200 rounded-lg p-3 space-y-2"
                  >
                    <div className="text-[11px] font-semibold text-slate-600">{group.title}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {group.items.map((site) => {
                        const selected = selectedWebsites.includes(site.id);
                        return (
                          <button
                            key={site.id}
                            type="button"
                            onClick={() => toggleWebsite(site.id)}
                            title={site.domain}
                            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              selected
                                ? 'bg-teal-50 border-teal-700 text-teal-900'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {site.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Filters Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label htmlFor="city-select" className="block text-sm font-medium text-slate-700 mb-1.5">
                  المدينة المستهدفة
                </label>
                <select
                  id="city-select"
                  value={city}
                  onChange={(e) => {
                    const nextCity = e.target.value as TargetCityId;
                    setCity(nextCity);
                    const nextList = getDistrictsForCity(nextCity);
                    if (!nextList.includes(district)) {
                      setDistrict('الكل');
                    }
                  }}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                >
                  {CITY_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="seller-filter" className="block text-sm font-medium text-slate-700 mb-1.5">
                  نوع الطرح
                </label>
                <select
                  id="seller-filter"
                  value={sellerFilter}
                  onChange={(e) => setSellerFilter(e.target.value as 'all' | 'owner' | 'resale')}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                >
                  <option value="all">الكل (ريسيل + من المالك)</option>
                  <option value="owner">من المالك مباشرة فقط</option>
                  <option value="resale">ريسيل (إعادة بيع)</option>
                </select>
              </div>

              <div>
                <label htmlFor="district-select" className="block text-sm font-medium text-slate-700 mb-1.5">
                  المنطقة / الكمبوند
                </label>
                <select
                  id="district-select"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                >
                  {availableDistricts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="unit-type-select" className="block text-sm font-medium text-slate-700 mb-1.5">
                  نوع الوحدة
                </label>
                <select
                  id="unit-type-select"
                  value={unitType}
                  onChange={(e) => setUnitType(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                >
                  {UNIT_TYPES.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="max-pages" className="block text-sm font-medium text-slate-700 mb-1.5">
                  عدد الصفحات (حتى 100 صفحة)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="max-pages"
                    type="number"
                    min={1}
                    max={100}
                    value={maxPages}
                    onChange={(e) =>
                      setMaxPages(Math.min(Math.max(Number(e.target.value) || 1, 1), 100))
                    }
                    className="w-20 h-10 px-2.5 text-sm bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:border-teal-700"
                  />
                  <div className="flex items-center gap-1 flex-wrap">
                    {[1, 10, 25, 50, 100].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMaxPages(preset)}
                        className={`px-2 py-1 text-xs font-medium rounded border tabular-nums cursor-pointer transition-colors ${
                          maxPages === preset
                            ? 'bg-teal-50 border-teal-700 text-teal-900'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label htmlFor="start-page" className="block text-sm font-medium text-slate-700 mb-1.5">
                  البداية من صفحة
                </label>
                <input
                  id="start-page"
                  type="number"
                  min={1}
                  max={100}
                  value={startPage}
                  onChange={(e) =>
                    setStartPage(Math.min(Math.max(Number(e.target.value) || 1, 1), 100))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="custom-query" className="block text-sm font-medium text-slate-700 mb-1.5">
                  كلمات بحث إضافية (اختياري)
                </label>
                <input
                  id="custom-query"
                  type="text"
                  value={customQuery}
                  onChange={(e) => setCustomQuery(e.target.value)}
                  placeholder="مثال: بحري صريح، استلام فوري، قسط، سوبر لوكس، مساحة 150 متر"
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>
            </div>

            {isLoading && progressState && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                  <span>
                    جاري سحب الصفحة{' '}
                    <span className="tabular-nums font-bold">{progressState.currentPage}</span> من{' '}
                    <span className="tabular-nums font-bold">{progressState.totalPages}</span>
                  </span>
                  <span className="text-teal-800 font-semibold tabular-nums">
                    تم رصد {progressState.extractedCount} وحدة حتى الآن
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-700 transition-all duration-200"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((progressState.currentPage / Math.max(progressState.totalPages, 1)) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Verification Filters */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <ShieldCheck className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span>فحص هوية المعلن وتصفية الريسيل والوحدات الموثقة</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeDevelopers}
                    onChange={(e) => setExcludeDevelopers(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                  />
                  <span>استبعاد المطورين العقاريين والطرح الأولي (بدون مطور)</span>
                </label>
                <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeBrokers}
                    onChange={(e) => setExcludeBrokers(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                  />
                  <span>استبعاد الوسطاء والشركات (عند التفعيل: من المالك فقط)</span>
                </label>
                <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verifiedOnly}
                    onChange={(e) => setVerifiedOnly(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                  />
                  <span>تفعيل فلتر الوحدات الموثقة في بروبرتي فايندر (Verified)</span>
                </label>
              </div>
              {excludeBrokers && (selectedWebsites.includes('propertyfinder') || selectedWebsites.includes('bayut')) && (
                <p className="text-xs text-amber-800 leading-relaxed pt-1 border-t border-slate-200">
                  ملاحظة: «بروبرتي فايندر» و«بيوت مصر» يعتمدان على شركات الوساطة المعتمدة لوحدات ريسيل الكمبوندات (مثل البروج وسوديك إيست) مع خيارات اتصال/واتساب مباشر وخطط سداد. أوقف خيار استبعاد الوسطاء أو اضغط «ريسيل الكمبوندات» بالأعلى لاستعراضها (مع استمرار استبعاد المطورين).
                </p>
              )}
              {(selectedWebsites.includes('dubizzle') ||
                selectedWebsites.includes('aqarmap') ||
                selectedWebsites.includes('nawy') ||
                selectedWebsites.includes('bayut') ||
                selectedWebsites.includes('opensooq') ||
                selectedWebsites.includes('mourjan') ||
                selectedWebsites.includes('facebook')) && (
                <p className="text-xs text-slate-600 leading-relaxed pt-1 border-t border-slate-200">
                  يعمل البحث التلقائي في جميع المنصات (بروبرتي فايندر، بيوت، ناوي، عقارماب، دوبيزل، السوق المفتوح، مرجان، وفيسبوك) مجاناً بدون Gemini API، مع استخراج خطط السداد وسعر المتر وروابط التواصل المباشر.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              {/* Auto-Schedule Strip */}
              <div className="flex flex-wrap items-center gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2">
                <Clock className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scheduleState?.config.enabled ?? true}
                    disabled={scheduleBusy}
                    onChange={(e) =>
                      void handleUpdateSchedule({
                        enabled: e.target.checked,
                        websites: selectedWebsites.length > 0 ? selectedWebsites : ['all'],
                        city,
                        sellerFilter,
                        district,
                        unitType,
                        excludeBrokers,
                        excludeDevelopers,
                        verifiedOnly,
                      })
                    }
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                  />
                  <span>الجدولة التلقائية</span>
                </label>

                <select
                  aria-label="فترة التكرار"
                  value={scheduleState?.config.intervalMinutes ?? 1}
                  disabled={scheduleBusy}
                  onChange={(e) =>
                    void handleUpdateSchedule({
                      intervalMinutes: Number(e.target.value),
                      websites: selectedWebsites.length > 0 ? selectedWebsites : ['all'],
                      city,
                      sellerFilter,
                      district,
                      unitType,
                      excludeBrokers,
                      excludeDevelopers,
                      verifiedOnly,
                    })
                  }
                  className="h-7 px-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-700"
                >
                  <option value={1}>كل دقيقة</option>
                  <option value={5}>كل 5 دقائق</option>
                  <option value={15}>كل 15 دقيقة</option>
                  <option value={30}>كل 30 دقيقة</option>
                  <option value={60}>كل ساعة</option>
                </select>

                <button
                  type="button"
                  disabled={scheduleBusy || scheduleState?.isRunning}
                  onClick={() => void handleRunScheduleNow()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
                >
                  {scheduleState?.isRunning ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{scheduleState?.isRunning ? 'جاري الفحص...' : 'تشغيل الآن'}</span>
                </button>

                {scheduleState?.lastRunAt && (
                  <span className="text-slate-500 tabular-nums">
                    آخر فحص: {new Date(scheduleState.lastRunAt).toLocaleTimeString('ar-EG')} · أضيف{' '}
                    {scheduleState.lastAddedCount}
                  </span>
                )}
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{isLoading ? 'جاري سحب الصفحات...' : 'بدء التجميع من المواقع'}</span>
              </button>
            </div>
          </form>
        )}

        {mode === 'url' && (
          <form onSubmit={handleUrlSubmit} className="space-y-6">
            <div className="border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2.5 text-slate-900">
                <Link2 className="w-5 h-5 text-teal-700" aria-hidden="true" />
                <h1 className="text-xl font-bold">استخراج بيانات وحدة من رابط مباشر</h1>
              </div>
              <p className="mt-1.5 text-sm text-slate-600">
                ألصق رابط إعلان أو أكثر من دوبيزل أو عقارماب أو بروبرتي فايندر (رابط في كل سطر) لسحب كافة التفاصيل وتنسيقها تلقائياً في الجدول.
              </p>
            </div>

            <div>
              <label htmlFor="urls-textarea" className="block text-sm font-medium text-slate-700 mb-1.5">
                روابط الإعلانات (حتى 10 روابط في المرة الواحدة)
              </label>
              <textarea
                id="urls-textarea"
                rows={5}
                dir="ltr"
                value={urlsInput}
                onChange={(e) => setUrlsInput(e.target.value)}
                placeholder={`https://www.dubizzle.com.eg/ad/...\nhttps://aqarmap.com.eg/en/listing/...`}
                className="w-full p-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeDevelopers}
                  onChange={(e) => setExcludeDevelopers(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                />
                <span>رفض إعلانات المطور العقاري</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeBrokers}
                  onChange={(e) => setExcludeBrokers(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                />
                <span>رفض إعلانات الوسطاء والسماسرة</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{isLoading ? 'جاري فحص واستخراج الروابط...' : 'استخراج وإضافة للجدول'}</span>
              </button>
            </div>
          </form>
        )}

        {mode === 'text' && (
          <form onSubmit={handleTextSubmit} className="space-y-6">
            <div className="border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2.5 text-slate-900">
                <FileText className="w-5 h-5 text-teal-700" aria-hidden="true" />
                <h1 className="text-xl font-bold">تحليل نص إعلان أو صفحة محفوظة (بدون Gemini API)</h1>
              </div>
              <p className="mt-1.5 text-sm text-slate-600">
                افتح صفحة نتائج دوبيزل أو عقارماب في متصفحك ثم انسخ كامل الصفحة (Ctrl+A ثم Ctrl+C) أو احفظها كملف HTML (Ctrl+S) وارفعها هنا لاستخراج جميع الوحدات دفعة واحدة وتفريغها في الأعمدة الـ 19 محلياً بدون أي مفتاح API. كما يدعم لصق إعلانات فيسبوك وواتساب.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <a
                  href="https://www.dubizzle.com.eg/en/properties/apartments-duplex-for-sale/al-shorouk-city/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-teal-800 hover:bg-teal-50 transition-colors"
                >
                  <span>فتح دوبيزل الشروق</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
                <a
                  href="https://aqarmap.com.eg/ar/for-sale/apartment/cairo/el-shorouk-city/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-teal-800 hover:bg-teal-50 transition-colors"
                >
                  <span>فتح عقارماب الشروق</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 border border-teal-200 rounded-lg text-teal-900 font-medium hover:bg-teal-100 transition-colors cursor-pointer">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>رفع ملف HTML / TXT محفوظ</span>
                  <input
                    type="file"
                    accept=".html,.htm,.txt"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="source-company" className="block text-sm font-medium text-slate-700 mb-1.5">
                  اسم الموقع أو المصدر (يُكتب في [المصدر: ...])
                </label>
                <input
                  id="source-company"
                  type="text"
                  value={sourceCompany}
                  onChange={(e) => setSourceCompany(e.target.value)}
                  placeholder="مثال: Dubizzle Egypt أو Aqarmap أو جروب ملاك الشروق"
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>

              <div>
                <label htmlFor="source-url" className="block text-sm font-medium text-slate-700 mb-1.5">
                  رابط الإعلان الأصلي (اختياري)
                </label>
                <input
                  id="source-url"
                  type="url"
                  dir="ltr"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="raw-ad-text" className="block text-sm font-medium text-slate-700 mb-1.5">
                نص الإعلان أو كود HTML / الصفحة المنسوخة
              </label>
              <textarea
                id="raw-ad-text"
                rows={7}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="الصق هنا نص إعلان واحد أو عدة إعلانات منسوخة من دوبيزل / عقارماب / فيسبوك / واتساب، أو ارفع ملف HTML المحفوظ..."
                className="w-full p-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 leading-relaxed"
              />
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeDevelopers}
                  onChange={(e) => setExcludeDevelopers(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                />
                <span>رفض إعلانات المطور العقاري</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeBrokers}
                  onChange={(e) => setExcludeBrokers(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                />
                <span>رفض إعلانات الوسطاء والسماسرة</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{isLoading ? 'جاري التحليل والتفريغ...' : 'تحليل وإضافة للجدول'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Error feedback */}
      {errorMsg && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-4 flex items-start gap-3"
        >
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm">{errorMsg}</div>
        </div>
      )}

      {/* Results Report */}
      {lastResult && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              {lastResult.added.length > 0 ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-700" aria-hidden="true" />
              )}
              <div className="text-sm font-semibold text-slate-900">
                {lastResult.added.length > 0 ? (
                  <>
                    تمت إضافة <span className="tabular-nums">{lastResult.added.length}</span> وحدة جديدة إلى الجدول
                  </>
                ) : (
                  <span>لم تتم إضافة وحدات جديدة بعد الفحص والتصفية</span>
                )}
                {lastResult.skippedDuplicates > 0 && (
                  <span className="text-slate-500 font-normal">
                    {' '}
                    · تم تجاهل <span className="tabular-nums">{lastResult.skippedDuplicates}</span> إعلان مكرر
                  </span>
                )}
              </div>
            </div>

            {lastResult.added.length > 0 && (
              <button
                type="button"
                onClick={onSwitchToTable}
                className="px-4 py-2 text-sm font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors cursor-pointer"
              >
                عرض الوحدات في الجدول
              </button>
            )}
          </div>

          {lastResult.warning && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-3 text-xs leading-relaxed">
              {lastResult.warning}
            </div>
          )}

          {lastResult.reports.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-xs font-semibold text-slate-500">تقرير المصادر المفحوصة</h2>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {lastResult.reports.map((rep: ScrapeAttemptReport, idx: number) => {
                  const safeHref = sanitizeHref(rep.url);
                  return (
                    <div
                      key={`${rep.url}-${idx}`}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-slate-800 shrink-0">{rep.company}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-600 truncate max-w-md">{rep.message}</span>
                      </div>
                      {safeHref && (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-teal-700 hover:underline shrink-0"
                        >
                          <span>فتح المصدر</span>
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {lastResult.groundedSources.length > 0 && (
            <div className="space-y-2 pt-2">
              <h2 className="text-xs font-semibold text-slate-500">روابط البحث المرجعية المكتشفة</h2>
              <ul className="space-y-1.5 text-xs">
                {lastResult.groundedSources.slice(0, 8).map((src, i) => {
                  const safeHref = sanitizeHref(src.url);
                  if (!safeHref) return null;
                  return (
                    <li key={`${src.url}-${i}`} className="flex items-center gap-2">
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-teal-800 hover:underline truncate max-w-2xl"
                      >
                        {src.title || src.url}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
