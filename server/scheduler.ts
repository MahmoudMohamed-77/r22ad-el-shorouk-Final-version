import type { ScrapeScheduleConfig, ScrapeScheduleState } from '../src/types/listing.ts';
import { appEvents } from './events.ts';
import { scrapeShouroukAcrossWebsites } from './scraper.ts';
import {
  appendListings,
  DEFAULT_SCHEDULE_CONFIG,
  readScheduleConfig,
  saveScheduleConfig,
} from './storage.ts';

let currentConfig: ScrapeScheduleConfig = { ...DEFAULT_SCHEDULE_CONFIG };
let timerHandle: ReturnType<typeof setTimeout> | null = null;
let isRunning = false;
let lastRunAt: string | null = null;
let nextRunAt: string | null = null;
let lastAddedCount = 0;
let lastSkippedDuplicates = 0;
let totalAutoAdded = 0;
let lastError: string | null = null;
let rollingPage = 2;
let portalCursor = 0;

function clearScheduledTimer() {
  if (timerHandle) {
    clearTimeout(timerHandle);
    timerHandle = null;
  }
}

function scheduleNextTick(customDelayMs?: number) {
  clearScheduledTimer();
  if (!currentConfig.enabled) {
    nextRunAt = null;
    return;
  }
  const delayMs =
    typeof customDelayMs === 'number'
      ? customDelayMs
      : Math.max(currentConfig.intervalMinutes, 1) * 60_000;
  nextRunAt = new Date(Date.now() + delayMs).toISOString();
  timerHandle = setTimeout(() => {
    void executeScheduledRun(false);
  }, delayMs);
}

function selectWebsitesForTick(allWebsites: ScrapeScheduleConfig['websites'], fullScan: boolean): ScrapeScheduleConfig['websites'] {
  if (fullScan || allWebsites.includes('all') || allWebsites.length <= 4) {
    return allWebsites;
  }
  const hasPf = allWebsites.includes('propertyfinder');
  const hasOpenSooq = allWebsites.includes('opensooq');
  const startpageSites = allWebsites.filter((w) => w !== 'propertyfinder' && w !== 'opensooq');
  if (startpageSites.length <= 2) {
    return allWebsites;
  }
  const batch: ScrapeScheduleConfig['websites'] = [];
  if (hasPf) batch.push('propertyfinder');
  if (hasOpenSooq) batch.push('opensooq');
  for (let i = 0; i < 2; i += 1) {
    batch.push(startpageSites[(portalCursor + i) % startpageSites.length]);
  }
  portalCursor = (portalCursor + 2) % startpageSites.length;
  return batch;
}

async function executeScheduledRun(fullScan = false): Promise<void> {
  if (isRunning) {
    return;
  }

  isRunning = true;
  lastError = null;
  clearScheduledTimer();
  appEvents.emitScheduleChanged();

  try {
    const tickWebsites = selectWebsitesForTick(currentConfig.websites, fullScan);

    // 1. Scan page 1 for the freshest listings on the selected portals
    const firstPass = await scrapeShouroukAcrossWebsites({
      websites: tickWebsites,
      city: currentConfig.city || 'all',
      sellerFilter: currentConfig.sellerFilter,
      district: currentConfig.district,
      unitType: currentConfig.unitType,
      maxResults: 60,
      maxPages: 1,
      startPage: 1,
      excludeBrokers: currentConfig.excludeBrokers,
      excludeDevelopers: currentConfig.excludeDevelopers,
      verifiedOnly: currentConfig.verifiedOnly,
    });

    const firstAppend = await appendListings(firstPass.added);
    let addedTotal = firstAppend.added.length;
    let skippedTotal = firstAppend.skippedDuplicates;

    // 2. If page 1 only had already-saved listings, explore deeper pages up to page 100
    if (addedTotal === 0) {
      const deeperPass = await scrapeShouroukAcrossWebsites({
        websites: tickWebsites,
        city: currentConfig.city || 'all',
        sellerFilter: currentConfig.sellerFilter,
        district: currentConfig.district,
        unitType: currentConfig.unitType,
        maxResults: 60,
        maxPages: 1,
        startPage: rollingPage,
        excludeBrokers: currentConfig.excludeBrokers,
        excludeDevelopers: currentConfig.excludeDevelopers,
        verifiedOnly: currentConfig.verifiedOnly,
      });
      const deeperAppend = await appendListings(deeperPass.added);
      addedTotal += deeperAppend.added.length;
      skippedTotal += deeperAppend.skippedDuplicates;
      rollingPage = rollingPage >= 100 ? 2 : rollingPage + 1;
    }

    lastRunAt = new Date().toISOString();
    lastAddedCount = addedTotal;
    lastSkippedDuplicates = skippedTotal;
    totalAutoAdded += addedTotal;
  } catch (err) {
    lastRunAt = new Date().toISOString();
    lastError = err instanceof Error ? err.message : 'تعذر تنفيذ الفحص المجدول.';
  } finally {
    isRunning = false;
    scheduleNextTick();
    appEvents.emitScheduleChanged();
  }
}

export async function initScheduler(): Promise<void> {
  currentConfig = await readScheduleConfig();
  if (currentConfig.enabled) {
    // Wait 20s after boot so initial page load & Vite prebundling finish uncontested
    scheduleNextTick(20_000);
    console.log(
      `[Scheduler] Auto-scrape active every ${currentConfig.intervalMinutes} min (first auto-run in 20s)`
    );
  }
}

export function getScheduleState(): ScrapeScheduleState {
  return {
    config: { ...currentConfig },
    isRunning,
    lastRunAt,
    nextRunAt,
    lastAddedCount,
    lastSkippedDuplicates,
    totalAutoAdded,
    lastError,
  };
}

export async function updateSchedule(
  patch: Partial<ScrapeScheduleConfig>
): Promise<ScrapeScheduleState> {
  const wasDisabled = !currentConfig.enabled;
  const merged: ScrapeScheduleConfig = {
    ...currentConfig,
    ...patch,
    intervalMinutes:
      typeof patch.intervalMinutes === 'number' && patch.intervalMinutes >= 1
        ? Math.min(Math.round(patch.intervalMinutes), 1440)
        : currentConfig.intervalMinutes,
    websites:
      Array.isArray(patch.websites) && patch.websites.length > 0
        ? patch.websites
        : currentConfig.websites,
  };

  currentConfig = await saveScheduleConfig(merged);
  if (currentConfig.enabled) {
    scheduleNextTick(wasDisabled ? 1_500 : undefined);
  } else {
    scheduleNextTick();
  }
  appEvents.emitScheduleChanged();
  return getScheduleState();
}

export async function triggerScheduledRunNow(): Promise<ScrapeScheduleState> {
  if (!isRunning) {
    await executeScheduledRun(true);
  }
  return getScheduleState();
}
