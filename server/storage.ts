import fs from 'node:fs/promises';
import path from 'node:path';
import type { PropertyListing, ScrapeScheduleConfig, SheetsSyncConfig } from '../src/types/listing.ts';
import { appEvents } from './events.ts';
import { resolveConfinedPath } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LISTINGS_FILE = resolveConfinedPath(DATA_DIR, 'listings.json');
const SCHEDULE_FILE = resolveConfinedPath(DATA_DIR, 'schedule.json');
const SHEETS_CONFIG_FILE = resolveConfinedPath(DATA_DIR, 'sheets-config.json');

export const DEFAULT_SHEETS_CONFIG: SheetsSyncConfig = {
  spreadsheetId: '',
  spreadsheetTitle: 'Shorouk_Data',
  spreadsheetUrl: '',
  autoSyncEnabled: false,
  syncedListingIds: [],
  ownerSyncedIds: [],
  brokerSyncedIds: [],
  doneSyncedIds: [],
  lastSyncedAt: null,
  salesFormUrls: {},
};

export const DEFAULT_SCHEDULE_CONFIG: ScrapeScheduleConfig = {
  enabled: true,
  intervalMinutes: 1,
  websites: [
    'dubizzle',
    'aqarmap',
    'propertyfinder',
    'bayut',
    'nawy',
    'opensooq',
    'mourjan',
    'facebook',
  ],
  city: 'all',
  sellerFilter: 'all',
  district: 'الكل',
  unitType: 'الكل',
  excludeBrokers: true,
  excludeDevelopers: true,
  verifiedOnly: false,
};

let writeQueue: Promise<void> = Promise.resolve();

async function ensureDataFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(LISTINGS_FILE);
  } catch {
    await fs.writeFile(LISTINGS_FILE, '[]', 'utf8');
  }
}

export async function readListings(): Promise<PropertyListing[]> {
  await ensureDataFile();
  const raw = await fs.readFile(LISTINGS_FILE, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PropertyListing[]) : [];
  } catch {
    return [];
  }
}

function enqueueWrite(task: () => Promise<void>): Promise<void> {
  writeQueue = writeQueue.then(task, task);
  return writeQueue;
}

export async function saveListings(listings: PropertyListing[]): Promise<void> {
  await enqueueWrite(async () => {
    await ensureDataFile();
    await fs.writeFile(LISTINGS_FILE, JSON.stringify(listings, null, 2), 'utf8');
  });
}

export async function appendListings(
  incoming: PropertyListing[]
): Promise<{ added: PropertyListing[]; skippedDuplicates: number }> {
  let resultAdded: PropertyListing[] = [];
  let skipped = 0;

  await enqueueWrite(async () => {
    const existing = await readListings();
    const existingUrls = new Set(
      existing.map((item) => item.sourceUrl.trim().toLowerCase()).filter(Boolean)
    );
    const existingFingerprints = new Set(
      existing.map(
        (item) =>
          `${item.المنطقة}|${item.المساحة}|${item['السعر النهائي']}|${item['رقم التواصل']}`.trim()
      )
    );

    const toInsert: PropertyListing[] = [];
    for (const item of incoming) {
      const urlKey = item.sourceUrl.trim().toLowerCase();
      const fingerprint = `${item.المنطقة}|${item.المساحة}|${item['السعر النهائي']}|${item['رقم التواصل']}`.trim();

      if ((urlKey && urlKey !== 'غير محدد' && existingUrls.has(urlKey)) || existingFingerprints.has(fingerprint)) {
        skipped += 1;
        continue;
      }

      if (urlKey && urlKey !== 'غير محدد') {
        existingUrls.add(urlKey);
      }
      existingFingerprints.add(fingerprint);
      toInsert.push(item);
    }

    if (toInsert.length > 0) {
      const updated = [...toInsert, ...existing];
      await ensureDataFile();
      await fs.writeFile(LISTINGS_FILE, JSON.stringify(updated, null, 2), 'utf8');
    }

    resultAdded = toInsert;
  });

  if (resultAdded.length > 0) {
    appEvents.emitListingsChanged();
  }

  return { added: resultAdded, skippedDuplicates: skipped };
}

export async function updateListingById(
  id: string,
  patch: Partial<PropertyListing>
): Promise<PropertyListing | null> {
  let updatedItem: PropertyListing | null = null;

  await enqueueWrite(async () => {
    const existing = await readListings();
    const index = existing.findIndex((item) => item.id === id);
    if (index === -1) return;

    const current = existing[index];
    const next: PropertyListing = {
      ...current,
      ...patch,
      id: current.id,
    };
    existing[index] = next;
    await ensureDataFile();
    await fs.writeFile(LISTINGS_FILE, JSON.stringify(existing, null, 2), 'utf8');
    updatedItem = next;
  });

  if (updatedItem) {
    appEvents.emitListingsChanged();
  }

  return updatedItem;
}

export async function deleteListingById(id: string): Promise<boolean> {
  let deleted = false;

  await enqueueWrite(async () => {
    const existing = await readListings();
    const next = existing.filter((item) => item.id !== id);
    if (next.length !== existing.length) {
      deleted = true;
      await ensureDataFile();
      await fs.writeFile(LISTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
    }
  });

  if (deleted) {
    appEvents.emitListingsChanged();
  }

  return deleted;
}

export async function bulkDeleteListings(ids: string[]): Promise<number> {
  const idSet = new Set(ids);
  let removedCount = 0;

  await enqueueWrite(async () => {
    const existing = await readListings();
    const next = existing.filter((item) => !idSet.has(item.id));
    removedCount = existing.length - next.length;
    if (removedCount > 0) {
      await ensureDataFile();
      await fs.writeFile(LISTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
    }
  });

  if (removedCount > 0) {
    appEvents.emitListingsChanged();
  }

  return removedCount;
}

export async function readScheduleConfig(): Promise<ScrapeScheduleConfig> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(SCHEDULE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ScrapeScheduleConfig>;
    return {
      ...DEFAULT_SCHEDULE_CONFIG,
      ...parsed,
      city:
        parsed.city === 'shorouk' || parsed.city === 'madinaty' || parsed.city === 'new_heliopolis'
          ? parsed.city
          : 'all',
      intervalMinutes:
        typeof parsed.intervalMinutes === 'number' && parsed.intervalMinutes >= 1
          ? Math.min(Math.round(parsed.intervalMinutes), 1440)
          : 1,
      websites:
        Array.isArray(parsed.websites) && parsed.websites.length > 0
          ? parsed.websites
          : DEFAULT_SCHEDULE_CONFIG.websites,
    };
  } catch {
    await fs.writeFile(SCHEDULE_FILE, JSON.stringify(DEFAULT_SCHEDULE_CONFIG, null, 2), 'utf8');
    return { ...DEFAULT_SCHEDULE_CONFIG };
  }
}

export async function saveScheduleConfig(config: ScrapeScheduleConfig): Promise<ScrapeScheduleConfig> {
  const safe: ScrapeScheduleConfig = {
    ...DEFAULT_SCHEDULE_CONFIG,
    ...config,
    city:
      config.city === 'shorouk' || config.city === 'madinaty' || config.city === 'new_heliopolis'
        ? config.city
        : 'all',
    intervalMinutes:
      typeof config.intervalMinutes === 'number' && config.intervalMinutes >= 1
        ? Math.min(Math.round(config.intervalMinutes), 1440)
        : 1,
    websites:
      Array.isArray(config.websites) && config.websites.length > 0
        ? config.websites
        : DEFAULT_SCHEDULE_CONFIG.websites,
  };
  await enqueueWrite(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(SCHEDULE_FILE, JSON.stringify(safe, null, 2), 'utf8');
  });
  return safe;
}

export async function readSheetsConfig(): Promise<SheetsSyncConfig> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(SHEETS_CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SheetsSyncConfig>;
    return {
      ...DEFAULT_SHEETS_CONFIG,
      ...parsed,
      spreadsheetId: typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId : '',
      spreadsheetTitle: typeof parsed.spreadsheetTitle === 'string' ? parsed.spreadsheetTitle : 'Shorouk_Data',
      spreadsheetUrl: typeof parsed.spreadsheetUrl === 'string' ? parsed.spreadsheetUrl : '',
      autoSyncEnabled: Boolean(parsed.autoSyncEnabled),
      syncedListingIds: Array.isArray(parsed.syncedListingIds) ? parsed.syncedListingIds.map(String) : [],
      ownerSyncedIds: Array.isArray(parsed.ownerSyncedIds) ? parsed.ownerSyncedIds.map(String) : [],
      brokerSyncedIds: Array.isArray(parsed.brokerSyncedIds) ? parsed.brokerSyncedIds.map(String) : [],
      doneSyncedIds: Array.isArray(parsed.doneSyncedIds) ? parsed.doneSyncedIds.map(String) : [],
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      salesFormUrls:
        parsed.salesFormUrls && typeof parsed.salesFormUrls === 'object' && !Array.isArray(parsed.salesFormUrls)
          ? Object.fromEntries(
              Object.entries(parsed.salesFormUrls).map(([k, v]) => [String(k), typeof v === 'string' ? v.trim() : ''])
            )
          : {},
    };
  } catch {
    await fs.writeFile(SHEETS_CONFIG_FILE, JSON.stringify(DEFAULT_SHEETS_CONFIG, null, 2), 'utf8');
    return { ...DEFAULT_SHEETS_CONFIG };
  }
}

export async function saveSheetsConfig(patch: Partial<SheetsSyncConfig>): Promise<SheetsSyncConfig> {
  const current = await readSheetsConfig();
  const dedupe = (arr: string[]) => Array.from(new Set(arr.filter(Boolean)));
  const next: SheetsSyncConfig = {
    ...current,
    ...patch,
    spreadsheetId:
      typeof patch.spreadsheetId === 'string' ? patch.spreadsheetId.trim() : current.spreadsheetId,
    spreadsheetTitle:
      typeof patch.spreadsheetTitle === 'string' && patch.spreadsheetTitle.trim()
        ? patch.spreadsheetTitle.trim()
        : current.spreadsheetTitle,
    spreadsheetUrl:
      typeof patch.spreadsheetUrl === 'string' ? patch.spreadsheetUrl.trim() : current.spreadsheetUrl,
    autoSyncEnabled:
      typeof patch.autoSyncEnabled === 'boolean' ? patch.autoSyncEnabled : current.autoSyncEnabled,
    syncedListingIds: Array.isArray(patch.syncedListingIds)
      ? dedupe(patch.syncedListingIds.map(String))
      : current.syncedListingIds,
    ownerSyncedIds: Array.isArray(patch.ownerSyncedIds)
      ? dedupe(patch.ownerSyncedIds.map(String))
      : current.ownerSyncedIds,
    brokerSyncedIds: Array.isArray(patch.brokerSyncedIds)
      ? dedupe(patch.brokerSyncedIds.map(String))
      : current.brokerSyncedIds,
    doneSyncedIds: Array.isArray(patch.doneSyncedIds)
      ? dedupe(patch.doneSyncedIds.map(String))
      : current.doneSyncedIds,
    lastSyncedAt:
      patch.lastSyncedAt !== undefined ? patch.lastSyncedAt : current.lastSyncedAt,
    salesFormUrls:
      patch.salesFormUrls && typeof patch.salesFormUrls === 'object' && !Array.isArray(patch.salesFormUrls)
        ? Object.fromEntries(
            Object.entries(patch.salesFormUrls).map(([k, v]) => [String(k), typeof v === 'string' ? v.trim() : ''])
          )
        : current.salesFormUrls,
  };
  await enqueueWrite(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(SHEETS_CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8');
  });
  return next;
}
