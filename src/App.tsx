import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { TopBar, ActiveTab } from './components/TopBar';
import { ListingsTable } from './components/ListingsTable';
import { ScrapePanel } from './components/ScrapePanel';
import { ListingDetailDrawer } from './components/ListingDetailDrawer';
import { PriceGuidePanel } from './components/PriceGuidePanel';
import { SheetsWorkspacePanel } from './components/SheetsWorkspacePanel';
import { ConfirmDialog, ConfirmDialogState } from './components/ConfirmDialog';
import { FormRegistrationModal, FormRegistrationState } from './components/FormRegistrationModal';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logoutGoogle,
} from './services/googleAuth';
import {
  BROKER_SHEET_NAME,
  DEAL_COMMISSION_NOTE,
  MAIN_SHEET_NAME,
  OWNER_SHEET_NAME,
  SALES_LANDING_SHEET_NAME,
  SALES_TEAM,
  appendListingsToMainSheet,
  appendUnitToRoleSheet,
  appendUnitToSalesLanding,
  buildCommissionNote,
  createShoroukSpreadsheet,
  ensureSpreadsheetStructure,
} from './services/googleSheets';
import type {
  PropertyListing,
  ScrapeResponse,
  ScrapeScheduleState,
  SheetsSyncConfig,
} from './types/listing';

const EMPTY_SHEETS_CONFIG: SheetsSyncConfig = {
  spreadsheetId: '',
  spreadsheetTitle: MAIN_SHEET_NAME,
  spreadsheetUrl: '',
  autoSyncEnabled: false,
  syncedListingIds: [],
  ownerSyncedIds: [],
  brokerSyncedIds: [],
  doneSyncedIds: [],
  lastSyncedAt: null,
  salesFormUrls: {},
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('table');
  const [listings, setListings] = useState<PropertyListing[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedListing, setSelectedListing] = useState<PropertyListing | null>(null);
  const [preselectedDistrict, setPreselectedDistrict] = useState<string | undefined>(undefined);
  const [scheduleState, setScheduleState] = useState<ScrapeScheduleState | null>(null);
  const initialMountRef = useRef(true);

  // Google Sheets & Sales Workflow State
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState<boolean>(true);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [sheetsConfig, setSheetsConfig] = useState<SheetsSyncConfig>(EMPTY_SHEETS_CONFIG);
  const [activeSalesRep, setActiveSalesRep] = useState<string>(SALES_TEAM[0].name);
  const [isSyncingSheets, setIsSyncingSheets] = useState<boolean>(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [isDialogSubmitting, setIsDialogSubmitting] = useState<boolean>(false);
  const [formRegModal, setFormRegModal] = useState<FormRegistrationState | null>(null);
  const autoSyncBusyRef = useRef<boolean>(false);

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
          prev[0]?.id === nextList[0]?.id &&
          prev[0]?.salesClassification === nextList[0]?.salesClassification &&
          prev[0]?.doneBySales === nextList[0]?.doneBySales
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

  const loadSheetsConfig = useCallback(async () => {
    try {
      const response = await fetch('/api/sheets/config');
      if (response.ok) {
        const cfg = (await response.json()) as SheetsSyncConfig;
        setSheetsConfig(cfg);
      }
    } catch {
      // Non-blocking config read
    }
  }, []);

  const persistSheetsConfig = useCallback(async (patch: Partial<SheetsSyncConfig>) => {
    const response = await fetch('/api/sheets/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'تعذر حفظ إعدادات Google Sheets.');
    }
    setSheetsConfig(data as SheetsSyncConfig);
    return data as SheetsSyncConfig;
  }, []);

  useEffect(() => {
    void loadListings(false);
    void loadSheetsConfig();
  }, [loadListings, loadSheetsConfig]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setGoogleUser(user);
        setNeedsAuth(false);
      },
      (user) => {
        setGoogleUser(user);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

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

  // Keep selected drawer item synchronized with latest list state
  useEffect(() => {
    if (!selectedListing) return;
    const updated = listings.find((l) => l.id === selectedListing.id);
    if (updated && updated !== selectedListing) {
      setSelectedListing(updated);
    }
  }, [listings, selectedListing]);

  const handleSheetsApiError = useCallback((err: unknown) => {
    const status = (err as { status?: number })?.status;
    if (status === 401) {
      clearAccessToken();
      setNeedsAuth(true);
      setSyncFeedback('انتهت صلاحية جلسة Google، يرجى تسجيل الدخول مرة أخرى للمتابعة.');
      return;
    }
    setErrorMsg(err instanceof Error ? err.message : 'تعذر تنفيذ العملية في Google Sheets.');
  }, []);

  const syncNewRowsToMainSheet = useCallback(
    async (explicitSpreadsheetId?: string) => {
      const token = getAccessToken();
      const targetId = explicitSpreadsheetId || sheetsConfig.spreadsheetId;
      if (!token || !targetId || listings.length === 0) return;

      const syncedSet = new Set(sheetsConfig.syncedListingIds);
      const unsynced = listings.filter((item) => !syncedSet.has(item.id));
      if (unsynced.length === 0 && !explicitSpreadsheetId) {
        setSyncFeedback('جميع الصفوف الحالية متزامنة بالفعل مع Shorouk_Data.');
        return;
      }

      setIsSyncingSheets(true);
      try {
        const result = await appendListingsToMainSheet(token, targetId, listings);
        const mergedIds = Array.from(new Set([...sheetsConfig.syncedListingIds, ...result.remoteIds]));
        await persistSheetsConfig({
          syncedListingIds: mergedIds,
          lastSyncedAt: new Date().toISOString(),
        });
        setSyncFeedback(
          result.appendedCount > 0
            ? `تمت مزامنة ${result.appendedCount} صف جديد بنجاح إلى ${MAIN_SHEET_NAME}.`
            : `جميع الصفوف (${listings.length}) موجودة بالفعل داخل ${MAIN_SHEET_NAME}.`
        );
      } catch (err) {
        handleSheetsApiError(err);
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [
      listings,
      sheetsConfig.spreadsheetId,
      sheetsConfig.syncedListingIds,
      persistSheetsConfig,
      handleSheetsApiError,
    ]
  );

  // Async background auto-sync whenever new rows arrive in listings
  useEffect(() => {
    const token = getAccessToken();
    if (
      !sheetsConfig.autoSyncEnabled ||
      !sheetsConfig.spreadsheetId ||
      !token ||
      needsAuth ||
      listings.length === 0 ||
      autoSyncBusyRef.current
    ) {
      return;
    }

    const syncedSet = new Set(sheetsConfig.syncedListingIds);
    const hasPending = listings.some((item) => !syncedSet.has(item.id));
    if (!hasPending) return;

    autoSyncBusyRef.current = true;
    const runAsyncSync = async () => {
      try {
        const result = await appendListingsToMainSheet(token, sheetsConfig.spreadsheetId, listings);
        const mergedIds = Array.from(
          new Set([...sheetsConfig.syncedListingIds, ...result.remoteIds])
        );
        await persistSheetsConfig({
          syncedListingIds: mergedIds,
          lastSyncedAt: new Date().toISOString(),
        });
        if (result.appendedCount > 0) {
          setSyncFeedback(
            `مزامنة تلقائية: تم إضافة ${result.appendedCount} صف جديد إلى ${MAIN_SHEET_NAME}.`
          );
        }
      } catch (err) {
        handleSheetsApiError(err);
      } finally {
        autoSyncBusyRef.current = false;
      }
    };

    void runAsyncSync();
  }, [
    listings,
    needsAuth,
    sheetsConfig.autoSyncEnabled,
    sheetsConfig.spreadsheetId,
    sheetsConfig.syncedListingIds,
    persistSheetsConfig,
    handleSheetsApiError,
  ]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMsg(null);
    try {
      const result = await googleSignIn();
      setGoogleUser(result.user);
      setNeedsAuth(false);
      setSyncFeedback('تم تسجيل الدخول بحساب Google بنجاح.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل تسجيل الدخول بحساب Google.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogle();
    setGoogleUser(null);
    setNeedsAuth(true);
    setSyncFeedback(null);
  };

  const handleCreateSpreadsheet = async () => {
    const token = getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setIsSyncingSheets(true);
    try {
      const created = await createShoroukSpreadsheet(token, MAIN_SHEET_NAME);
      await persistSheetsConfig({
        spreadsheetId: created.spreadsheetId,
        spreadsheetTitle: created.spreadsheetTitle,
        spreadsheetUrl: created.spreadsheetUrl,
        syncedListingIds: [],
        ownerSyncedIds: [],
        brokerSyncedIds: [],
        doneSyncedIds: [],
        lastSyncedAt: null,
      });
      setSyncFeedback(`تم إنشاء جدول ${created.spreadsheetTitle} وتهيئة كافة التبويبات بنجاح.`);
    } catch (err) {
      handleSheetsApiError(err);
    } finally {
      setIsSyncingSheets(false);
    }
  };

  const handleLinkSpreadsheet = async (spreadsheetId: string) => {
    const token = getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setIsSyncingSheets(true);
    try {
      const info = await ensureSpreadsheetStructure(token, spreadsheetId);
      await persistSheetsConfig({
        spreadsheetId: info.spreadsheetId,
        spreadsheetTitle: info.spreadsheetTitle,
        spreadsheetUrl: info.spreadsheetUrl,
        syncedListingIds:
          sheetsConfig.spreadsheetId === info.spreadsheetId ? sheetsConfig.syncedListingIds : [],
      });
      setSyncFeedback(`تم ربط شيت "${info.spreadsheetTitle}" وتجهيز تبويبات العمل بنجاح.`);
    } catch (err) {
      handleSheetsApiError(err);
    } finally {
      setIsSyncingSheets(false);
    }
  };

  const handleToggleAutoSync = async (nextEnabled: boolean) => {
    try {
      await persistSheetsConfig({ autoSyncEnabled: nextEnabled });
      setSyncFeedback(
        nextEnabled
          ? `تم تفعيل المزامنة التلقائية غير المتزامنة مع ${MAIN_SHEET_NAME}.`
          : 'تم إيقاف المزامنة التلقائية.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث إعداد المزامنة.');
    }
  };

  const handleSaveSalesFormUrls = async (salesFormUrls: Record<string, string>) => {
    await persistSheetsConfig({ salesFormUrls });
    setSyncFeedback('تم حفظ روابط Google Forms لفريق السيلز ودمجها في كود Code.gs.');
  };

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

  const handleClassifySalesRole = async (
    listing: PropertyListing,
    role: 'owner' | 'broker' | ''
  ) => {
    await handleSaveDrawer(listing.id, { salesClassification: role });
    if (role !== 'owner' && role !== 'broker') {
      return;
    }

    const token = getAccessToken();
    if (!token || !sheetsConfig.spreadsheetId || needsAuth) {
      return;
    }

    const roleTab = role === 'owner' ? OWNER_SHEET_NAME : BROKER_SHEET_NAME;
    setConfirmDialog({
      title: `ترحيل إلى شيت ${roleTab}`,
      description: `سيتم إضافة رقم التواصل (${listing['رقم التواصل'] || 'غير محدد'}) وتفاصيل وحدة "${listing.المنطقة}" إلى تبويب ${roleTab} داخل Google Sheet (${sheetsConfig.spreadsheetTitle}) باسم السيلز ${activeSalesRep}. هل تريد المتابعة؟`,
      confirmLabel: `إضافة إلى ${roleTab}`,
      onConfirm: async () => {
        const activeToken = getAccessToken();
        if (!activeToken) {
          setNeedsAuth(true);
          return;
        }
        try {
          const updatedItem: PropertyListing = { ...listing, salesClassification: role };
          const res = await appendUnitToRoleSheet(
            activeToken,
            sheetsConfig.spreadsheetId,
            roleTab,
            updatedItem,
            activeSalesRep
          );
          if (role === 'owner') {
            await persistSheetsConfig({
              ownerSyncedIds: Array.from(new Set([...sheetsConfig.ownerSyncedIds, listing.id])),
              lastSyncedAt: new Date().toISOString(),
            });
          } else {
            await persistSheetsConfig({
              brokerSyncedIds: Array.from(new Set([...sheetsConfig.brokerSyncedIds, listing.id])),
              lastSyncedAt: new Date().toISOString(),
            });
          }
          setSyncFeedback(
            res.appended
              ? `تمت إضافة الرقم والتفاصيل إلى تبويب ${roleTab} بنجاح.`
              : `الوحدة موجودة بالفعل في تبويب ${roleTab}.`
          );
        } catch (err) {
          handleSheetsApiError(err);
        }
      },
    });
  };

  const handleMarkSalesDone = (listing: PropertyListing, customNote?: string) => {
    const repObj = SALES_TEAM.find((m) => m.name === activeSalesRep);
    const repPhone = repObj?.phone || '';
    const updatedNotes = buildCommissionNote(listing.ملحوظات, customNote);
    const doneAtStr = new Date().toLocaleString('ar-EG');
    const token = getAccessToken();
    const canSyncToSheets = Boolean(token && sheetsConfig.spreadsheetId && !needsAuth);

    setConfirmDialog({
      title: `تأكيد إغلاق الوحدة — ${SALES_LANDING_SHEET_NAME}`,
      description: canSyncToSheets
        ? `سيتم تسجيل الوحدة "${listing.المنطقة}" كـ Done بواسطة السيلز "${activeSalesRep}" وإرسال تفاصيلها إلى تبويب ${SALES_LANDING_SHEET_NAME} مع كتابة "${DEAL_COMMISSION_NOTE}" في عمود ملحوظات. هل تريد المتابعة؟`
        : `سيتم تسجيل الوحدة "${listing.المنطقة}" كـ Done محلياً بواسطة "${activeSalesRep}" مع كتابة "${DEAL_COMMISSION_NOTE}" في عمود ملحوظات (يمكنك ربط Google Sheets من التبويب العلوي لترحيلها إلى ${SALES_LANDING_SHEET_NAME}). هل تريد المتابعة؟`,
      confirmLabel: 'تأكيد Done',
      onConfirm: async () => {
        await handleSaveDrawer(listing.id, {
          doneBySales: activeSalesRep,
          doneAt: doneAtStr,
          ملحوظات: updatedNotes,
        });

        if (canSyncToSheets && token) {
          try {
            const updatedListing: PropertyListing = {
              ...listing,
              doneBySales: activeSalesRep,
              doneAt: doneAtStr,
              ملحوظات: updatedNotes,
            };
            const res = await appendUnitToSalesLanding(
              token,
              sheetsConfig.spreadsheetId,
              updatedListing,
              activeSalesRep,
              repPhone,
              customNote
            );
            await persistSheetsConfig({
              doneSyncedIds: Array.from(new Set([...sheetsConfig.doneSyncedIds, listing.id])),
              lastSyncedAt: new Date().toISOString(),
            });
            setSyncFeedback(
              res.appended
                ? `تم ترحيل الوحدة إلى ${SALES_LANDING_SHEET_NAME} مع ملاحظة ${DEAL_COMMISSION_NOTE}.`
                : `الوحدة مسجلة بالفعل في ${SALES_LANDING_SHEET_NAME}.`
            );
          } catch (err) {
            handleSheetsApiError(err);
          }
        }

        const repFormUrl = (sheetsConfig.salesFormUrls || {})[activeSalesRep] || '';
        setFormRegModal({
          listing: {
            ...listing,
            doneBySales: activeSalesRep,
            doneAt: doneAtStr,
            ملحوظات: updatedNotes,
          },
          salesName: activeSalesRep,
          salesPhone: repPhone,
          formUrl: repFormUrl,
          notes: updatedNotes,
        });
      },
    });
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

  const handleConfirmModalAccept = async () => {
    if (!confirmDialog) return;
    setIsDialogSubmitting(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } finally {
      setIsDialogSubmitting(false);
    }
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
            activeSalesRep={activeSalesRep}
            onChangeActiveSalesRep={setActiveSalesRep}
            onClassifySalesRole={handleClassifySalesRole}
            onMarkSalesDone={(item) => handleMarkSalesDone(item)}
            sheetsConnected={Boolean(sheetsConfig.spreadsheetId && !needsAuth)}
          />
        ) : activeTab === 'guide' ? (
          <PriceGuidePanel
            onSearchNeighborhood={(neighborhood) => {
              setPreselectedDistrict(neighborhood);
              setActiveTab('search');
            }}
          />
        ) : activeTab === 'sheets' ? (
          <SheetsWorkspacePanel
            user={googleUser}
            needsAuth={needsAuth}
            isLoggingIn={isLoggingIn}
            onGoogleLogin={() => void handleGoogleLogin()}
            onGoogleLogout={() => void handleGoogleLogout()}
            sheetsConfig={sheetsConfig}
            listings={listings}
            activeSalesRep={activeSalesRep}
            onSelectActiveSalesRep={setActiveSalesRep}
            isSyncing={isSyncingSheets}
            syncFeedback={syncFeedback}
            onCreateSpreadsheet={() => handleCreateSpreadsheet()}
            onLinkSpreadsheet={(id) => handleLinkSpreadsheet(id)}
            onSyncNow={() => syncNewRowsToMainSheet()}
            onToggleAutoSync={(nextVal) => void handleToggleAutoSync(nextVal)}
            onSaveSalesFormUrls={handleSaveSalesFormUrls}
            requestConfirm={setConfirmDialog}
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
        activeSalesRep={activeSalesRep}
        onClose={() => setSelectedListing(null)}
        onSave={handleSaveDrawer}
        onDelete={handleDeleteOne}
        onClassifySalesRole={handleClassifySalesRole}
        onMarkSalesDone={handleMarkSalesDone}
      />

      <ConfirmDialog
        dialog={confirmDialog}
        isSubmitting={isDialogSubmitting}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => void handleConfirmModalAccept()}
      />

      <FormRegistrationModal
        state={formRegModal}
        onClose={() => setFormRegModal(null)}
      />
    </div>
  );
}
