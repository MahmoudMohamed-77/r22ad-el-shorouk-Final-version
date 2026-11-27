import 'dotenv/config';
import express, { type Request, type Response } from 'express';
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
  updateListingById,
} from './server/storage.ts';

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
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()) });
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Shorouk Resale Radar server listening on http://0.0.0.0:${PORT}`);
    void warmupStartpageSession();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
