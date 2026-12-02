import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ExternalLink, RefreshCw, Search, TrendingUp } from 'lucide-react';
import { PriceGuideResponse } from '../types/listing';

interface PriceGuidePanelProps {
  onSearchNeighborhood: (district: string) => void;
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

function formatEgp(amount: number): string {
  if (!amount || !Number.isFinite(amount)) return '—';
  return `${amount.toLocaleString('en-US')} ج.م`;
}

export function PriceGuidePanel({ onSearchNeighborhood }: PriceGuidePanelProps) {
  const [guide, setGuide] = useState<PriceGuideResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'count' | 'avgPricePerMeter'>('count');

  const fetchGuide = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setErrorMsg(null);

    try {
      const response = await fetch(`/api/price-guide${refresh ? '?refresh=1' : ''}`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحميل دليل أسعار المتر.');
      }
      setGuide(data as PriceGuideResponse);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل دليل أسعار المتر.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchGuide(false);
  }, [fetchGuide]);

  const sortedStats = useMemo(() => {
    if (!guide) return [];
    return [...guide.neighborhoodStats].sort((a, b) =>
      sortBy === 'avgPricePerMeter'
        ? b.avgPricePerMeter - a.avgPricePerMeter
        : b.count - a.count || b.avgPricePerMeter - a.avgPricePerMeter
    );
  }, [guide, sortBy]);

  return (
    <div className="space-y-6">
      {/* Header & Refresh Action */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 text-slate-900">
            <TrendingUp className="w-5 h-5 text-teal-700" aria-hidden="true" />
            <h1 className="text-xl font-bold">دليل أسعار المتر في الشروق ومدينتي وهليوبوليس الجديدة</h1>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            متوسط سعر المتر المحسوب مباشرة من قاعدة الوحدات المجمعة ومؤشر عقارماب السكني والتجاري لمدن الشروق ومدينتي وهليوبوليس الجديدة.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchGuide(true)}
          disabled={isLoading || isRefreshing}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 disabled:opacity-50 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{isRefreshing ? 'جاري تحديث مؤشر عقارماب...' : 'تحديث مؤشر عقارماب'}</span>
        </button>
      </div>

      {errorMsg && (
        <div role="alert" className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-4 text-sm">
          {errorMsg}
        </div>
      )}

      {/* Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">متوسط سعر المتر العام</div>
          <div className="mt-1 text-2xl font-bold text-teal-800 tabular-nums">
            {guide && guide.overallAvgPricePerMeter > 0
              ? `${guide.overallAvgPricePerMeter.toLocaleString('en-US')} ج.م/م²`
              : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">وحدات صالحة للتحليل السعري</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {guide ? `${guide.analyzedListingsCount} / ${guide.totalListingsCount}` : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">أحياء وكمبوندات مرصودة</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {guide ? guide.neighborhoodStats.length : '—'}
          </div>
          {guide?.aqarmapTotalListingsHint && (
            <div className="mt-1 text-xs text-slate-500">{guide.aqarmapTotalListingsHint}</div>
          )}
        </div>
      </div>

      {/* Neighborhood Stats Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900">متوسط سعر المتر حسب الحي والكمبوند</h2>
          <button
            type="button"
            onClick={() => setSortBy((prev) => (prev === 'count' ? 'avgPricePerMeter' : 'count'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              ترتيب حسب: {sortBy === 'count' ? 'عدد الوحدات' : 'الأعلى سعراً للمتر'}
            </span>
          </button>
        </div>

        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : sortedStats.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            لا توجد وحدات كافية بسعر ومساحة محسوبين حتى الآن.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <th className="py-3 px-4">الحي / الكمبوند</th>
                  <th className="py-3 px-4">عدد الوحدات</th>
                  <th className="py-3 px-4">متوسط سعر المتر</th>
                  <th className="py-3 px-4">النطاق السعري للمتر</th>
                  <th className="py-3 px-4">متوسط السعر الإجمالي</th>
                  <th className="py-3 px-4">متوسط المساحة</th>
                  <th className="py-3 px-4 text-left">بحث مباشر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedStats.map((stat) => (
                  <tr key={stat.neighborhood} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-semibold text-slate-900">{stat.neighborhood}</td>
                    <td className="py-3 px-4 tabular-nums font-mono text-slate-700">{stat.count}</td>
                    <td className="py-3 px-4 tabular-nums font-semibold text-teal-800">
                      {stat.avgPricePerMeter.toLocaleString('en-US')} ج.م/م²
                    </td>
                    <td className="py-3 px-4 tabular-nums font-mono text-slate-600">
                      {stat.minPricePerMeter.toLocaleString('en-US')} –{' '}
                      {stat.maxPricePerMeter.toLocaleString('en-US')} ج.م
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-800">{formatEgp(stat.avgPrice)}</td>
                    <td className="py-3 px-4 tabular-nums font-mono text-slate-700">{stat.avgArea} م²</td>
                    <td className="py-3 px-4 text-left">
                      <button
                        type="button"
                        onClick={() => onSearchNeighborhood(stat.neighborhood)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer"
                      >
                        <Search className="w-3 h-3" aria-hidden="true" />
                        <span>جلب عروض</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Aqarmap Live Neighborhood Price Guide */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">مؤشرات الأسعار المرجعية من عقارماب (الشروق ومدينتي وهليوبوليس الجديدة)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              تُجمع مباشرة من دليل أسعار عقارماب السكني والتجاري في الشروق ومدينتي وهليوبوليس الجديدة.
            </p>
          </div>
          <a
            href="https://aqarmap.com.eg/ar/for-sale/property-type/cairo/el-shorouk-city/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 hover:underline"
          >
            <span>تصفح دليل الشروق على عقارماب</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>

        {guide && guide.aqarmapHighlights.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {guide.aqarmapHighlights.map((item, idx) => {
              const safeHref = sanitizeHref(item.sourceUrl);
              return (
                <div
                  key={`${item.sourceUrl}-${idx}`}
                  className="p-4 border border-slate-200 rounded-lg bg-slate-50/70 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{item.areaName}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{item.category}</div>
                    </div>
                    <div className="text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-md whitespace-nowrap tabular-nums">
                      {item.pricePerMeter}
                    </div>
                  </div>
                  {item.summary && (
                    <p className="text-xs text-slate-600 leading-relaxed">{item.summary}</p>
                  )}
                  {safeHref && (
                    <div>
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                      >
                        <span>فتح مرجع عقارماب</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            اضغط «تحديث مؤشر عقارماب» لجلب أحدث مؤشرات سعر المتر المباشرة من عقارماب.
          </p>
        )}
      </div>
    </div>
  );
}
