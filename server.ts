import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { LISTING_COLUMNS, type PropertyListing, type ScrapeSearchRequest } from './src/types/listing.ts';
import {
  buildPriceGuideResponse,
  parseRawListingText,
  scrapeShouroukAcrossWebsites,
  scrapeSpecificUrls,
  warmupStartpageSession,
} from './server/scraper.ts';
import {
  appendListings,
  bulkDeleteListings,
  deleteListingById,
  readListings,
  readSheetsConfig,
  saveSheetsConfig,
  updateListingById,
} from './server/storage.ts';
import { appEvents, type AppRealtimeEvent } from './server/events.ts';
import {
  getScheduleState,
  initScheduler,
  triggerScheduledRunNow,
  updateSchedule,
} from './server/scheduler.ts';

const PORT = Number(process.env.PORT) || 3000;

function escapeCsvCell(value: unknown): string {
  const str = value === undefined || value === null ? '' : String(value);
  const needsQuotes = /[",\n\r]/.test(str);
  const safe = str.replace(/"/g, '""');
  return needsQuotes ? `"${safe}"` : safe;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, freeMode: true });
  });

  app.get('/api/listings', async (_req: Request, res: Response) => {
    try {
      const listings = await readListings();
      res.json({ listings });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر قراءة قائمة العقارات.',
      });
    }
  });

  app.get('/api/price-guide', async (req: Request, res: Response) => {
    try {
      const listings = await readListings();
      const refresh = req.query.refresh === '1';
      const guide = await buildPriceGuideResponse(listings, refresh);
      res.json(guide);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر بناء دليل أسعار المتر.',
      });
    }
  });

  const parseSearchPayload = (body: Partial<ScrapeSearchRequest>): ScrapeSearchRequest => ({
    websites: Array.isArray(body.websites) && body.websites.length > 0 ? body.websites : ['dubizzle', 'aqarmap', 'propertyfinder'],
    city:
      body.city === 'shorouk' || body.city === 'madinaty' || body.city === 'new_heliopolis'
        ? body.city
        : 'all',
    sellerFilter: body.sellerFilter === 'owner' || body.sellerFilter === 'resale' ? body.sellerFilter : 'all',
    district: typeof body.district === 'string' ? body.district : 'الكل',
    unitType: typeof body.unitType === 'string' ? body.unitType : 'الكل',
    maxResults: typeof body.maxResults === 'number' ? body.maxResults : 30,
    maxPages: typeof body.maxPages === 'number' ? Math.min(Math.max(body.maxPages, 1), 100) : 1,
    startPage: typeof body.startPage === 'number' ? Math.min(Math.max(body.startPage, 1), 100) : 1,
    customQuery: typeof body.customQuery === 'string' ? body.customQuery : undefined,
    excludeBrokers: typeof body.excludeBrokers === 'boolean' ? body.excludeBrokers : true,
    excludeDevelopers: typeof body.excludeDevelopers === 'boolean' ? body.excludeDevelopers : true,
    verifiedOnly: Boolean(body.verifiedOnly),
  });

  app.post('/api/scrape/search', async (req: Request, res: Response) => {
    try {
      const requestPayload = parseSearchPayload(req.body as Partial<ScrapeSearchRequest>);
      const scraped = await scrapeShouroukAcrossWebsites(requestPayload);
      const { added, skippedDuplicates } = await appendListings(scraped.added);

      res.json({
        added,
        skippedDuplicates,
        reports: scraped.reports,
        groundedSources: scraped.groundedSources,
        warning: scraped.warning,
      });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode || 500;
      const message = err instanceof Error ? err.message : 'فشلت عملية البحث والتجميع.';
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/scrape/search-stream', async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');

    const writeEvent = (payload: unknown) => {
      if (!res.writableEnded) {
        res.write(JSON.stringify(payload) + '\n');
      }
    };

    try {
      const requestPayload = parseSearchPayload(req.body as Partial<ScrapeSearchRequest>);
      const scraped = await scrapeShouroukAcrossWebsites(requestPayload, (progress) => {
        writeEvent({ type: 'progress', ...progress });
      });
      const { added, skippedDuplicates } = await appendListings(scraped.added);

      writeEvent({
        type: 'done',
        result: {
          added,
          skippedDuplicates,
          reports: scraped.reports,
          groundedSources: scraped.groundedSources,
          warning: scraped.warning,
        },
      });
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشلت عملية البحث والتجميع.';
      writeEvent({ type: 'error', error: message });
      res.end();
    }
  });

  app.post('/api/scrape/url', async (req: Request, res: Response) => {
    try {
      const urls = Array.isArray(req.body?.urls) ? req.body.urls.map(String) : [];
      const excludeBrokers = typeof req.body?.excludeBrokers === 'boolean' ? req.body.excludeBrokers : true;
      const excludeDevelopers = typeof req.body?.excludeDevelopers === 'boolean' ? req.body.excludeDevelopers : true;
      const scraped = await scrapeSpecificUrls(urls, { excludeBrokers, excludeDevelopers });
      const { added, skippedDuplicates } = await appendListings(scraped.added);

      res.json({
        added,
        skippedDuplicates,
        reports: scraped.reports,
        groundedSources: scraped.groundedSources,
        warning: scraped.warning,
      });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode || 400;
      const message = err instanceof Error ? err.message : 'فشل استخراج البيانات من الرابط.';
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/scrape/text', async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
      const sourceCompany = typeof req.body?.sourceCompany === 'string' ? req.body.sourceCompany : undefined;
      const sourceUrl = typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl : undefined;
      const excludeBrokers = typeof req.body?.excludeBrokers === 'boolean' ? req.body.excludeBrokers : true;
      const excludeDevelopers = typeof req.body?.excludeDevelopers === 'boolean' ? req.body.excludeDevelopers : true;

      const { listings: parsedItems, warning } = await parseRawListingText({
        rawText,
        sourceCompany,
        sourceUrl,
        excludeBrokers,
        excludeDevelopers,
      });
      const { added, skippedDuplicates } = await appendListings(parsedItems);

      res.json({
        added,
        skippedDuplicates,
        warning,
        reports: [
          {
            url: sourceUrl || 'إدخال نصي',
            company: sourceCompany || 'تحليل نص إعلان',
            status: parsedItems.length > 0 ? (warning ? 'blocked_or_partial' : 'extracted') : 'blocked_or_partial',
            message:
              parsedItems.length > 0
                ? `تم استخراج ${parsedItems.length} وحدة من النص`
                : warning || 'لم يتم العثور على وحدة صالحة في النص',
          },
        ],
        groundedSources: [],
      });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode || 400;
      const message = err instanceof Error ? err.message : 'تعذر تحليل نص الإعلان.';
      res.status(statusCode).json({ error: message });
    }
  });

  app.patch('/api/listings/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const body = req.body as Partial<PropertyListing>;

      const allowedKeys: Array<keyof PropertyListing> = [
        'المنطقة',
        'الاتجاه',
        'نوع التشطيب',
        'عداد مياه',
        'عداد كهرباء',
        'عداد غاز',
        'اسانسير',
        'جراج',
        'الدور',
        'عدد الغرف',
        'عدد الحمامات',
        'المساحة',
        'السعر النهائي',
        'توكيل بيع',
        'اسم المالك',
        'رقم التواصل',
        'معلومات السيلز والعمولة',
        'ملحوظات',
        'sellerType',
        'publisherStatus',
        'verificationReason',
        'salesClassification',
        'doneBySales',
        'doneAt',
      ];

      const safePatch: Partial<PropertyListing> = {};
      for (const key of allowedKeys) {
        if (key in body && body[key] !== undefined) {
          (safePatch as Record<string, unknown>)[key] = body[key];
        }
      }

      const updated = await updateListingById(id, safePatch);
      if (!updated) {
        res.status(404).json({ error: 'الوحدة غير موجودة.' });
        return;
      }

      res.json({ listing: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تحديث بيانات الوحدة.',
      });
    }
  });

  app.delete('/api/listings/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const deleted = await deleteListingById(id);
      if (!deleted) {
        res.status(404).json({ error: 'الوحدة غير موجودة.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر حذف الوحدة.',
      });
    }
  });

  app.post('/api/listings/bulk-delete', async (req: Request, res: Response) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
      const removed = await bulkDeleteListings(ids);
      res.json({ ok: true, removed });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر حذف الوحدات المحددة.',
      });
    }
  });

  app.get('/api/export/csv', async (_req: Request, res: Response) => {
    try {
      const listings = await readListings();
      const headers = LISTING_COLUMNS.map((col) => col.label);
      const rows = listings.map((item) =>
        LISTING_COLUMNS.map((col) => escapeCsvCell(item[col.key] ?? '')).join(',')
      );

      // UTF-8 BOM ensures Arabic characters open properly in Excel
      const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
      const today = new Date().toISOString().slice(0, 10);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="shorouk-resale-${today}.csv"`);
      res.send(csvContent);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تصدير ملف CSV.',
      });
    }
  });

  app.get('/api/schedule', (_req: Request, res: Response) => {
    res.json(getScheduleState());
  });

  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('retry: 15000\n\n');

    const sendEvent = (event: AppRealtimeEvent) => {
      if (res.writableEnded) return;
      if (event.type === 'schedule') {
        res.write(`event: schedule\ndata: ${JSON.stringify(getScheduleState())}\n\n`);
      } else {
        res.write(`event: listings\ndata: ${JSON.stringify({ timestamp: event.timestamp })}\n\n`);
      }
    };

    const onUpdate = (event: AppRealtimeEvent) => sendEvent(event);
    appEvents.on('update', onUpdate);

    // Send initial schedule snapshot over the stream immediately
    res.write(`event: schedule\ndata: ${JSON.stringify(getScheduleState())}\n\n`);

    const keepalive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepalive);
      appEvents.off('update', onUpdate);
    });
  });

  app.put('/api/schedule', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const patch: Partial<import('./src/types/listing.ts').ScrapeScheduleConfig> = {};
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      if (typeof body.intervalMinutes === 'number') patch.intervalMinutes = body.intervalMinutes;
      if (Array.isArray(body.websites)) {
        patch.websites = body.websites as import('./src/types/listing.ts').TargetWebsiteId[];
      }
      if (
        body.city === 'all' ||
        body.city === 'shorouk' ||
        body.city === 'madinaty' ||
        body.city === 'new_heliopolis'
      ) {
        patch.city = body.city;
      }
      if (body.sellerFilter === 'all' || body.sellerFilter === 'owner' || body.sellerFilter === 'resale') {
        patch.sellerFilter = body.sellerFilter;
      }
      if (typeof body.district === 'string') patch.district = body.district;
      if (typeof body.unitType === 'string') patch.unitType = body.unitType;
      if (typeof body.excludeBrokers === 'boolean') patch.excludeBrokers = body.excludeBrokers;
      if (typeof body.excludeDevelopers === 'boolean') patch.excludeDevelopers = body.excludeDevelopers;
      if (typeof body.verifiedOnly === 'boolean') patch.verifiedOnly = body.verifiedOnly;
      const state = await updateSchedule(patch);
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تحديث إعدادات الجدولة.',
      });
    }
  });

  app.post('/api/schedule/run-now', async (_req: Request, res: Response) => {
    try {
      const state = await triggerScheduledRunNow();
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تشغيل الفحص المجدول.',
      });
    }
  });

  app.get('/api/sheets/config', async (_req: Request, res: Response) => {
    try {
      const config = await readSheetsConfig();
      res.json(config);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر قراءة إعدادات Google Sheets.',
      });
    }
  });

  app.put('/api/sheets/config', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const patch: Partial<import('./src/types/listing.ts').SheetsSyncConfig> = {};
      if (typeof body.spreadsheetId === 'string') {
        const sid = body.spreadsheetId.trim();
        if (sid && !/^[a-zA-Z0-9-_]{10,120}$/.test(sid)) {
          res.status(400).json({ error: 'معرّف Google Sheet غير صالح.' });
          return;
        }
        patch.spreadsheetId = sid;
      }
      if (typeof body.spreadsheetTitle === 'string') {
        patch.spreadsheetTitle = body.spreadsheetTitle.trim().slice(0, 100);
      }
      if (typeof body.spreadsheetUrl === 'string') {
        const rawUrl = body.spreadsheetUrl.trim();
        if (rawUrl && !/^https:\/\/docs\.google\.com\/spreadsheets\//i.test(rawUrl)) {
          res.status(400).json({ error: 'رابط Google Sheets غير صالح.' });
          return;
        }
        patch.spreadsheetUrl = rawUrl;
      }
      if (typeof body.autoSyncEnabled === 'boolean') {
        patch.autoSyncEnabled = body.autoSyncEnabled;
      }
      if (Array.isArray(body.syncedListingIds)) {
        patch.syncedListingIds = body.syncedListingIds.map(String);
      }
      if (Array.isArray(body.ownerSyncedIds)) {
        patch.ownerSyncedIds = body.ownerSyncedIds.map(String);
      }
      if (Array.isArray(body.brokerSyncedIds)) {
        patch.brokerSyncedIds = body.brokerSyncedIds.map(String);
      }
      if (Array.isArray(body.doneSyncedIds)) {
        patch.doneSyncedIds = body.doneSyncedIds.map(String);
      }
      if (typeof body.lastSyncedAt === 'string' || body.lastSyncedAt === null) {
        patch.lastSyncedAt = body.lastSyncedAt;
      }
      if (body.salesFormUrls && typeof body.salesFormUrls === 'object' && !Array.isArray(body.salesFormUrls)) {
        const cleanedForms: Record<string, string> = {};
        for (const [repName, rawFormUrl] of Object.entries(body.salesFormUrls as Record<string, unknown>)) {
          const urlVal = typeof rawFormUrl === 'string' ? rawFormUrl.trim() : '';
          if (
            urlVal &&
            !/^https:\/\/(docs\.google\.com\/forms\/|forms\.gle\/)/i.test(urlVal)
          ) {
            res.status(400).json({
              error: `رابط Google Form غير صالح للسيلز "${repName}". يجب أن يبدأ بـ https://docs.google.com/forms/ أو https://forms.gle/`,
            });
            return;
          }
          cleanedForms[repName] = urlVal;
        }
        patch.salesFormUrls = cleanedForms;
      }
      const next = await saveSheetsConfig(patch);
      res.json(next);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر حفظ إعدادات Google Sheets.',
      });
    }
  });

  const distPath = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distPath, 'index.html');

  if (process.env.DISABLE_HMR === 'true' && !fs.existsSync(distIndexPath)) {
    const { build } = await import('vite');
    await build();
  }

  const useBuiltAssets =
    process.env.NODE_ENV === 'production' ||
    (process.env.DISABLE_HMR === 'true' && fs.existsSync(distIndexPath));

  if (!useBuiltAssets) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Shorouk Pulse server listening on http://0.0.0.0:${PORT}`);
    setTimeout(() => {
      void warmupStartpageSession();
    }, 8_000);
    void initScheduler();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
