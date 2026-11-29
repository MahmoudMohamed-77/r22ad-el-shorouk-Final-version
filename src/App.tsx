import { useCallback, useEffect, useRef, useState } from 'react';
import { TopBar, ActiveTab } from './components/TopBar';
import { ListingsTable } from './components/ListingsTable';
import { ScrapePanel } from './components/ScrapePanel';
import { ListingDetailDrawer } from './components/ListingDetailDrawer';
import { PriceGuidePanel } from './components/PriceGuidePanel';
import { PropertyListing, ScrapeResponse, ScrapeScheduleState } from './types/listing';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('table');
  const [listings, setListings] = useState<PropertyListing[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedListing, setSelectedListing] = useState<PropertyListing | null>(null);
  const [preselectedDistrict, setPreselectedDistrict] = useState<string | undefined>(undefined);
  const [scheduleState, setScheduleState] = useState<ScrapeScheduleState | null>(null);
  const initialMountRef = useRef(true);

  const loadListings = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
      setErrorMsg(null);
    }
    try {
      const response = await fetch('/api/listings');
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحميل الوحدات.');
      }
      const nextList: PropertyListing[] = Array.isArray(data.listings) ? data.listings : [];
      setListings((prev) => {
        if (
          silent &&
          prev.length === nextList.length &&
          prev[0]?.id === nextList[0]?.id
        ) {
          return prev;
        }
        return nextList;
      });
    } catch (err) {
      if (!silent) {
        setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ غير متوقع أثناء التحميل.');
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadListings(false);
  }, [loadListings]);

  useEffect(() => {
    if (initialMountRef.current) {
      initialMountRef.current = false;
      return;
    }
    if (activeTab === 'table') {
      void loadListings(true);
    }
  }, [activeTab, loadListings]);

  useEffect(() => {
    let closed = false;
    const source = new EventSource('/api/events');

    source.addEventListener('listings', () => {
      if (!closed) {
        void loadListings(true);
      }
    });

    source.addEventListener('schedule', (event) => {
      if (closed) return;
      try {
        const next = JSON.parse((event as MessageEvent<string>).data) as ScrapeScheduleState;
        setScheduleState(next);
      } catch {
        // Ignore malformed SSE payload
      }
    });

    return () => {
      closed = true;
      source.close();
    };
  }, [loadListings]);

  const handleScrapeCompleted = (result: ScrapeResponse) => {
    if (result.added.length > 0) {
      setListings((prev) => [...result.added, ...prev]);
    }
  };

  const handleUpdateField = async (id: string, field: keyof PropertyListing, value: string) => {
    const response = await fetch(`/api/listings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: value }),
    });
    const data = await response.json();
    if (!response.ok) {
      setErrorMsg(data.error || 'فشل تحديث الحقل.');
      return;
    }
    if (data.listing) {
      setListings((prev) => prev.map((item) => (item.id === id ? data.listing : item)));
    }
  };

  const handleSaveDrawer = async (id: string, patch: Partial<PropertyListing>) => {
    const response = await fetch(`/api/listings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await response.json();
    if (!response.ok) {
      setErrorMsg(data.error || 'تعذر حفظ التعديلات.');
      return;
    }
    if (data.listing) {
      setListings((prev) => prev.map((item) => (item.id === id ? data.listing : item)));
    }
  };

  const handleDeleteOne = async (id: string) => {
    const response = await fetch(`/api/listings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (response.ok) {
      setListings((prev) => prev.filter((item) => item.id !== id));
    }
  };

  const handleBulkDelete = async (ids: string[]) => {
    const response = await fetch('/api/listings/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (response.ok) {
      const idSet = new Set(ids);
      setListings((prev) => prev.filter((item) => !idSet.has(item.id)));
    }
  };

  const handleExportCsv = () => {
    window.location.href = '/api/export/csv';
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportCsv={handleExportCsv}
        hasListings={listings.length > 0}
      />

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {errorMsg && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-4"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold underline cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}

        {activeTab === 'table' ? (
          <ListingsTable
            listings={listings}
            isLoading={isLoading}
            onUpdateField={handleUpdateField}
            onDeleteSelected={handleBulkDelete}
            onSelectListing={setSelectedListing}
            onGoToScrape={() => setActiveTab('search')}
          />
        ) : activeTab === 'guide' ? (
          <PriceGuidePanel
            onSearchNeighborhood={(neighborhood) => {
              setPreselectedDistrict(neighborhood);
              setActiveTab('search');
            }}
          />
        ) : (
          <ScrapePanel
            mode={activeTab}
            initialDistrict={preselectedDistrict}
            scheduleState={scheduleState}
            onScheduleStateChange={setScheduleState}
            onScrapeCompleted={handleScrapeCompleted}
            onListingsRefresh={() => void loadListings(true)}
            onSwitchToTable={() => setActiveTab('table')}
          />
        )}
      </main>

      <ListingDetailDrawer
        listing={selectedListing}
        onClose={() => setSelectedListing(null)}
        onSave={handleSaveDrawer}
        onDelete={handleDeleteOne}
      />
    </div>
  );
}
