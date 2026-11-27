import crypto from 'node:crypto';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { GoogleGenAI, Type } from '@google/genai';
import * as cheerio from 'cheerio';
import type {
  AqarmapPriceGuideItem,
  ListingCategory,
  NeighborhoodPriceStat,
  PriceGuideResponse,
  PropertyListing,
  PublisherStatus,
  ScrapeAttemptReport,
  ScrapeResponse,
  ScrapeSearchRequest,
  TargetWebsiteId,
  TriState,
} from '../src/types/listing.ts';
import { validatePublicHttpUrl } from './security.ts';

function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'مفتاح GEMINI_API_KEY غير مضبوط. يرجى التأكد من إضافته في إعدادات الأسرار (Settings > Secrets).'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const WEBSITE_DOMAINS: Record<Exclude<TargetWebsiteId, 'all'>, { domain: string; company: string }> = {
  dubizzle: { domain: 'dubizzle.com.eg', company: 'Dubizzle Egypt' },
  aqarmap: { domain: 'aqarmap.com.eg', company: 'Aqarmap' },
  propertyfinder: { domain: 'propertyfinder.eg', company: 'Property Finder' },
  bayut: { domain: 'bayut.eg', company: 'Bayut Egypt' },
  nawy: { domain: 'nawy.com', company: 'Nawy' },
  olx: { domain: 'olx.com.eg', company: 'OLX Egypt' },
};

export function inferCompanyFromUrl(rawUrl: string, fallbackCompany?: string): string {
  if (fallbackCompany && fallbackCompany.trim()) {
    return fallbackCompany.trim();
  }
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
    if (host.includes('dubizzle')) return 'Dubizzle Egypt';
    if (host.includes('aqarmap')) return 'Aqarmap';
    if (host.includes('propertyfinder')) return 'Property Finder';
    if (host.includes('bayut')) return 'Bayut Egypt';
    if (host.includes('nawy')) return 'Nawy';
    if (host.includes('olx')) return 'OLX Egypt';
    if (host.includes('opensooq')) return 'OpenSooq';
    if (host.includes('facebook')) return 'Facebook';
    if (host.includes('hatla2ee') || host.includes('akar')) return host;
    return host || 'مصدر خارجي';
  } catch {
    return fallbackCompany?.trim() || 'إدخال يدوي';
  }
}

interface FetchedPageResult {
  finalUrl: string;
  company: string;
  ok: boolean;
  statusCode?: number;
  title?: string;
  html?: string;
  extractedText?: string;
  nextDataRaw?: string;
  discoveredLinks: string[];
  error?: string;
}

/**
 * Fetches a public web page safely with manual redirect validation against SSRF,
 * then parses HTML, JSON-LD, __NEXT_DATA__, meta tags, and phone links using Cheerio.
 */
async function fetchSafePageContent(rawUrl: string): Promise<FetchedPageResult> {
  let currentUrl = rawUrl;
  const maxRedirects = 3;
  let response: Response | null = null;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const parsed = await validatePublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
      response = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
    } catch (err) {
      clearTimeout(timeout);
      const msg = err instanceof Error ? err.message : 'فشل الاتصال بالرابط';
      return {
        finalUrl: parsed.toString(),
        company: inferCompanyFromUrl(parsed.toString()),
        ok: false,
        discoveredLinks: [],
        error: msg,
      };
    } finally {
      clearTimeout(timeout);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      currentUrl = new URL(location, parsed).toString();
      continue;
    }
    break;
  }

  const company = inferCompanyFromUrl(currentUrl);
  if (!response) {
    return {
      finalUrl: currentUrl,
      company,
      ok: false,
      discoveredLinks: [],
      error: 'لم يتم استلام استجابة من الخادم.',
    };
  }

  if (!response.ok) {
    return {
      finalUrl: currentUrl,
      company,
      ok: false,
      statusCode: response.status,
      discoveredLinks: [],
      error: `HTTP ${response.status}`,
    };
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html') && !contentType.includes('application/json') && !contentType.includes('text/plain')) {
    return {
      finalUrl: currentUrl,
      company,
      ok: false,
      statusCode: response.status,
      discoveredLinks: [],
      error: `نوع محتوى غير مدعوم: ${contentType}`,
    };
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  const title = $('title').first().text().trim() || $('meta[property="og:title"]').attr('content')?.trim() || '';
  const metaDesc =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';

  const jsonLdBlocks: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const content = $(el).html()?.trim();
    if (content && content.length < 15000) {
      jsonLdBlocks.push(content);
    }
  });

  // Extract Next.js hydrated listing payload if available (common on Dubizzle, PropertyFinder, Bayut)
  let nextDataSnippet = '';
  const nextDataRaw = $('#__NEXT_DATA__').html()?.trim();
  if (nextDataRaw) {
    nextDataSnippet = nextDataRaw.slice(0, 12000);
  }

  // Extract tel: links explicitly before stripping elements
  const telLinks: string[] = [];
  $('a[href^="tel:"]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) telLinks.push(href.replace(/^tel:/i, '').trim());
  });

  // Discover individual listing links if this page looks like a search/category page
  const discoveredLinksSet = new Set<string>();
  const baseUrlObj = new URL(currentUrl);
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    try {
      const resolved = new URL(href, baseUrlObj);
      if (resolved.hostname === baseUrlObj.hostname) {
        const p = resolved.pathname.toLowerCase();
        if (
          p.includes('/ad/') ||
          p.includes('/listing/') ||
          p.includes('/property/') ||
          p.includes('/p/') ||
          p.includes('/details/') ||
          /-\d{6,}/.test(p)
        ) {
          discoveredLinksSet.add(resolved.toString());
        }
      }
    } catch {
      // Ignore malformed relative hrefs
    }
  });

  // Remove noisy DOM nodes before extracting readable text
  $('script, style, noscript, svg, iframe, footer, nav').remove();
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 14000);

  const sections = [
    title ? `Title: ${title}` : '',
    metaDesc ? `Meta Description: ${metaDesc}` : '',
    telLinks.length > 0 ? `Phone Links: ${Array.from(new Set(telLinks)).join(', ')}` : '',
    jsonLdBlocks.length > 0 ? `Structured JSON-LD:\n${jsonLdBlocks.join('\n')}` : '',
    nextDataSnippet ? `Page Hydrated Payload:\n${nextDataSnippet}` : '',
    bodyText ? `Visible Text:\n${bodyText}` : '',
  ].filter(Boolean);

  return {
    finalUrl: currentUrl,
    company,
    ok: true,
    statusCode: response.status,
    title,
    html,
    extractedText: sections.join('\n\n'),
    nextDataRaw,
    discoveredLinks: Array.from(discoveredLinksSet).slice(0, 15),
  };
}

function normalizeTriState(value: unknown): TriState {
  if (typeof value !== 'string') return 'غير محدد';
  const trimmed = value.trim();
  if (trimmed === 'نعم' || /^(yes|true|متوفر|موجود|يوجد|بها|يوجد بها)$/i.test(trimmed)) {
    return 'نعم';
  }
  if (trimmed === 'لا' || /^(no|false|غير متوفر|لا يوجد|بدون)$/i.test(trimmed)) {
    return 'لا';
  }
  return 'غير محدد';
}

function normalizeTextField(value: unknown): string {
  if (typeof value === 'number' && !Number.isNaN(value)) {
    return String(value);
  }
  if (typeof value !== 'string') return 'غير محدد';
  const cleaned = value.trim();
  if (!cleaned || /^(null|undefined|n\/a|none|unknown|-)$/i.test(cleaned)) {
    return 'غير محدد';
  }
  return cleaned;
}

function normalizeSellerType(value: unknown): ListingCategory {
  if (typeof value !== 'string') return 'غير محدد';
  const v = value.trim();
  if (v.includes('مالك')) return 'من المالك';
  if (v.includes('ريسيل') || v.toLowerCase().includes('resale')) return 'ريسيل';
  return 'غير محدد';
}

export interface PublisherInspectionResult {
  isDeveloper: boolean;
  isBroker: boolean;
  status: PublisherStatus;
  reason: string;
}

export function inspectBrokerAndDeveloper(params: {
  title?: string;
  description?: string;
  sellerName?: string;
  company?: string;
  hasBrokerObject?: boolean;
  brokerName?: string;
  isDirectFromDeveloper?: boolean;
  isBrokerProjectProperty?: boolean;
  completionStatus?: string;
  aiIsDeveloper?: boolean;
  aiIsBroker?: boolean;
}): PublisherInspectionResult {
  const title = (params.title || '').trim();
  const description = (params.description || '').trim();
  const sellerName = (params.sellerName || '').trim();
  const combinedText = `${title}\n${description}\n${sellerName}`.trim();

  // Strip negated broker phrases (including chained phrases like "بدون وسيط أو سماسرة")
  const brokerNounPattern = '(?:(?:ال)?وسيط|(?:ال)?وسطاء|(?:ال)?سمسار|(?:ال)?سماسرة|(?:ال)?بروكر|(?:ال)?عمولة|(?:ال)?سيلز|(?:ال)?شركات(?:\\s*(?:ال)?تسويق)?)';
  const textWithoutNegatedBrokers = combinedText.replace(
    new RegExp(
      `(?:بدون|لا\\s*يوجد|مفيش|يمتنع|ممنوع|لا\\s*لـ?|غير\\s*مسموح\\s*بـ?)\\s*${brokerNounPattern}(?:\\s*(?:أو|او|و|،|,|\\/)\\s*${brokerNounPattern})*`,
      'gi'
    ),
    ' '
  );

  const hasExplicitOwnerPhrase =
    /(?:من\s+المالك(?:\s+مباشرة)?|المالك\s+الأصلي|المالك\s+الاصلي|بدون\s+وسيط|بدون\s+سماسرة|لا\s+للوسطاء|يمتنع\s+الوسطاء|ممنوع\s+الوسطاء|بدون\s+عمولة)/i.test(
      combinedText
    );
  const hasExplicitResalePhrase =
    /(?:ريسيل|إعادة\s+بيع|اعادة\s+بيع|resale|تنازل)/i.test(combinedText);

  // 1. Check Developer / Primary Launch signals
  if (params.isDirectFromDeveloper === true) {
    return {
      isDeveloper: true,
      isBroker: false,
      status: 'developer',
      reason: 'تم رصد وحدة من المطور العقاري مباشرة (Direct from Developer)',
    };
  }
  if (params.isBrokerProjectProperty === true) {
    return {
      isDeveloper: true,
      isBroker: false,
      status: 'developer',
      reason: 'تم رصد طرح أولي لمشروع مطور عقاري (Primary Project)',
    };
  }
  if (params.completionStatus === 'off_plan' && !hasExplicitResalePhrase && !hasExplicitOwnerPhrase) {
    return {
      isDeveloper: true,
      isBroker: false,
      status: 'developer',
      reason: 'تم رصد وحدة تحت الإنشاء / طرح أولي (Off-Plan) بدون إشارة لكونها ريسيل',
    };
  }

  const developerTextMatch =
    combinedText.match(
      /(?:(?:مباشرة\s+)?من\s+المطور(?:\s+العقاري)?|الشركة\s+المطورة|مطور\s+عقاري|طرح\s+(?:أول|اول|جديد)\s+من\s+(?:شركة|المطور)|بيع\s+مباشر\s+من\s+الشركة|(?:أقساط|تقسيط)\s+(?:مع|من)\s+المطور|تعاقد\s+(?:مباشر\s+)?مع\s+الشركة\s+المالكة|برايمري|direct\s+from\s+developer|developer\s+offer|primary\s+(?:unit|launch|sale)|off[-\s]?plan\s+(?:unit|project))/i
    ) ||
    (!hasExplicitResalePhrase && !hasExplicitOwnerPhrase
      ? combinedText.match(
          /من\s+(?:شركة\s+)?[\u0600-\u06FFa-zA-Z0-9\s]{2,40}\s+(?:للتطوير\s+العقاري|للتنمية\s+العمرانية)/i
        )
      : null) ||
    sellerName.match(
      /(?:للتطوير\s+العقاري|تطوير\s+عقاري|للتنمية\s+العمرانية|developments|developer)/i
    );

  if (developerTextMatch) {
    return {
      isDeveloper: true,
      isBroker: false,
      status: 'developer',
      reason: `تم رصد مؤشر مطور عقاري / طرح أولي: «${developerTextMatch[0].trim()}»`,
    };
  }

  const futureHandoverMatch = combinedText.match(/استلام\s+(202[7-9]|203\d)/i);
  if (futureHandoverMatch && !hasExplicitResalePhrase && !hasExplicitOwnerPhrase) {
    return {
      isDeveloper: true,
      isBroker: false,
      status: 'developer',
      reason: `تم رصد استلام مستقبلي (${futureHandoverMatch[1]}) دون تصريح بكونه ريسيل من المالك`,
    };
  }

  if (params.aiIsDeveloper === true) {
    return {
      isDeveloper: true,
      isBroker: false,
      status: 'developer',
      reason: 'تم تصنيف الإعلان كطرح مطور عقاري أثناء الفحص',
    };
  }

  // 2. Check Broker / Agency signals
  if (params.hasBrokerObject) {
    const label = params.brokerName?.trim() || params.company?.trim() || 'شركة وساطة عقارية';
    return {
      isDeveloper: false,
      isBroker: true,
      status: 'broker',
      reason: `إعلان منشور عبر وسيط / شركة عقارية مسجلة (${label})`,
    };
  }

  const brokerMatch = textWithoutNegatedBrokers.match(
    /(?:وسيط(?:\s+عقاري)?|سمسار|سماسرة|بروكر|شركة\s+(?:عقارات|تسويق\s+عقاري|استثمار\s+عقاري|إدارة\s+عقارات)|للتسويق\s+العقاري|للاستثمار\s+العقاري|مكتب\s+عقارات|الوساطة\s+العقارية|مستشار\s+عقاري|فريق\s+المبيعات|عمولة\s*(?:\d|المكتب|الشركة)|(?:كود\s+(?:الوحدة|الإعلان|العقار)?|رقم\s+المرجع)\s*[:#\-(\s]*\d+|للمزيد\s+من\s+الوحدات|متاح\s+لدينا\s+(?:العديد\s+من\s+)?الوحدات|\b(?:broker|brokerage|realty|real\s+estate|properties|property\s+consultancy|estate\s+agency|remax|coldwell|sales\s+advisor|commission\s*\d*%?|ref\s*(?:code|no|#))\b)/i
  );

  if (brokerMatch) {
    return {
      isDeveloper: false,
      isBroker: true,
      status: 'broker',
      reason: `تم رصد مؤشر وسيط / تسويق عقاري: «${brokerMatch[0].trim()}»`,
    };
  }

  if (params.aiIsBroker === true && !hasExplicitOwnerPhrase) {
    return {
      isDeveloper: false,
      isBroker: true,
      status: 'broker',
      reason: 'تم رصد مؤشرات وسيط أو شركة تسويق عقاري في بيانات المعلن',
    };
  }

  // 3. Verified Owner / Resale
  if (hasExplicitOwnerPhrase) {
    return {
      isDeveloper: false,
      isBroker: false,
      status: 'owner_verified',
      reason: 'مؤكد: إعلان من المالك مباشرة / بدون وسيط',
    };
  }

  if (hasExplicitResalePhrase) {
    return {
      isDeveloper: false,
      isBroker: false,
      status: 'resale_verified',
      reason: 'مؤكد: ريسيل (إعادة بيع) بدون مؤشرات مطور أو وسيط',
    };
  }

  return {
    isDeveloper: false,
    isBroker: false,
    status: 'unknown',
    reason: 'لم تُرصد مؤشرات مطور أو وسيط (يُفضل التأكد من صفة المعلن عند الاتصال)',
  };
}

interface RawExtractedListing {
  المنطقة?: string;
  الاتجاه?: string;
  'نوع التشطيب'?: string;
  'عداد مياه'?: string;
  'عداد كهرباء'?: string;
  'عداد غاز'?: string;
  اسانسير?: string;
  جراج?: string;
  الدور?: string;
  'عدد الغرف'?: string;
  'عدد الحمامات'?: string;
  المساحة?: string;
  'السعر النهائي'?: string;
  'توكيل بيع'?: string;
  'اسم المالك'?: string;
  'رقم التواصل'?: string;
  ملحوظات?: string;
  gardenArea?: string;
  sellerType?: string;
  sourceCompany?: string;
  sourceUrl?: string;
  isBroker?: boolean;
  isDeveloper?: boolean;
  paymentPlan?: string;
  pricePerMeter?: string;
  whatsappUrl?: string;
  isVerifiedListing?: boolean;
  unitCategory?: string;
}

export function parseNumericPriceEgp(rawPrice: string): number | null {
  if (!rawPrice || rawPrice === 'غير محدد') return null;
  const cleaned = rawPrice.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const millionMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*مليون/);
  if (millionMatch?.[1]) {
    const val = Number(millionMatch[1].replace(',', '.')) * 1_000_000;
    return Number.isFinite(val) && val > 50_000 ? Math.round(val) : null;
  }
  const numMatch = cleaned.match(/([\d,]{5,12})/);
  if (numMatch?.[1]) {
    const val = Number(numMatch[1].replace(/,/g, ''));
    return Number.isFinite(val) && val > 50_000 ? Math.round(val) : null;
  }
  return null;
}

export function parseNumericAreaSqm(rawArea: string): number | null {
  if (!rawArea || rawArea === 'غير محدد') return null;
  const cleaned = rawArea.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const m = cleaned.match(/(\d+(?:[.,]\d+)?)/);
  if (!m?.[1]) return null;
  const val = Number(m[1].replace(',', '.'));
  return Number.isFinite(val) && val >= 15 && val <= 5000 ? val : null;
}

function computePricePerMeterText(priceStr: string, areaStr: string): string | undefined {
  const price = parseNumericPriceEgp(priceStr);
  const area = parseNumericAreaSqm(areaStr);
  if (!price || !area || area <= 0) return undefined;
  const ppm = Math.round(price / area);
  if (ppm < 3000 || ppm > 300000) return undefined;
  return `${ppm.toLocaleString('en-US')} ج.م/م²`;
}

function extractPaymentPlanText(text: string, paymentMethods?: string[]): string | undefined {
  const normalized = text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const parts: string[] = [];

  if (Array.isArray(paymentMethods) && paymentMethods.length > 0) {
    const hasCash = paymentMethods.includes('cash');
    const hasInst = paymentMethods.includes('installments');
    if (hasCash && hasInst) parts.push('كاش أو تقسيط');
    else if (hasInst) parts.push('تقسيط');
    else if (hasCash) parts.push('كاش');
  }

  const downMatch = normalized.match(
    /(?:الدفعة\s*المقدّ?مة|مقدم)\s*[:\-]?\s*([\d,.]+\s*(?:%|٪|ج\.م|ألف|مليون)?)/i
  );
  if (downMatch?.[0]) {
    parts.push(downMatch[0].replace(/\s+/g, ' ').trim());
  }

  const instMatch = normalized.match(
    /(?:بالتقسيط(?:\s+(?:على|حتى))?\s+[^\n،.]{2,32}|قسط\s+(?:ثابت|شهري|ربع\s+سنوي)?\s*[\d,.]+\s*[^\n،.]{0,20}|installments?(?:\s+over)?\s+[^\n,.]{2,28})/i
  );
  if (instMatch?.[0]) {
    parts.push(instMatch[0].replace(/\s+/g, ' ').trim());
  }

  const unique = Array.from(new Set(parts.filter(Boolean)));
  return unique.length > 0 ? unique.join(' · ').slice(0, 120) : undefined;
}

function deriveWhatsappUrl(phone: string, explicitUrl?: string): string | undefined {
  if (explicitUrl && /^https:\/\/(?:api\.whatsapp\.com|wa\.me)\//i.test(explicitUrl)) {
    return explicitUrl;
  }
  const cleanDigits = phone.replace(/[^\d]/g, '');
  if (/^01[0125]\d{8}$/.test(cleanDigits)) {
    return `https://wa.me/2${cleanDigits}`;
  }
  if (/^201[0125]\d{8}$/.test(cleanDigits)) {
    return `https://wa.me/${cleanDigits}`;
  }
  return undefined;
}

/**
 * Deterministically enforces all business rules:
 * 1. Unknown yes/no fields -> 'غير محدد' (never guessed).
 * 2. 'معلومات السيلز والعمولة' -> always '' on newly scraped listings.
 * 3. 'ملحوظات' -> includes garden area when floor is 'ارضي بجاردن', and ALWAYS ends with [المصدر: <company> | <url>].
 */
export function normalizeListingRecord(
  raw: RawExtractedListing,
  defaults: {
    company: string;
    url: string;
    publisherStatus?: PublisherStatus;
    verificationReason?: string;
  }
): PropertyListing {
  const company = (raw.sourceCompany && raw.sourceCompany !== 'غير محدد' ? raw.sourceCompany : defaults.company).trim() || 'مصدر خارجي';
  const url = (raw.sourceUrl && raw.sourceUrl !== 'غير محدد' ? raw.sourceUrl : defaults.url).trim() || 'غير محدد';

  let floor = normalizeTextField(raw.الدور);
  const gardenAreaRaw = raw.gardenArea ? raw.gardenArea.trim() : '';
  const isGroundWithGarden =
    /ارضي\s*بجاردن|أرضي\s*بجاردن|ارضي\s*بحديقة|أرضي\s*بحديقة|جاردن|حديقة/i.test(floor) ||
    (gardenAreaRaw !== '' && gardenAreaRaw !== 'غير محدد' && /ارضي|أرضي/i.test(floor));

  if (isGroundWithGarden && !/ارضي بجاردن|أرضي بجاردن/.test(floor)) {
    floor = 'ارضي بجاردن';
  }

  let notes = typeof raw.ملحوظات === 'string' ? raw.ملحوظات.trim() : '';
  // Remove any previously appended [المصدر: ...] suffix to avoid duplicates
  notes = notes.replace(/\[المصدر:[^\]]*\]\s*$/g, '').trim();

  if (isGroundWithGarden) {
    const hasGardenMention = /جاردن|حديقة/i.test(notes);
    if (!hasGardenMention) {
      const gardenNote =
        gardenAreaRaw && gardenAreaRaw !== 'غير محدد'
          ? `مساحة الجاردن: ${gardenAreaRaw}`
          : 'مساحة الجاردن: غير محددة';
      notes = notes ? `${notes} — ${gardenNote}` : gardenNote;
    }
  }

  const paymentPlan = raw.paymentPlan?.trim() || extractPaymentPlanText(notes);
  if (paymentPlan && !notes.includes(paymentPlan) && !/تقسيط|مقدم|الدفعة/.test(notes)) {
    notes = notes ? `${notes} — السداد: ${paymentPlan}` : `السداد: ${paymentPlan}`;
  }

  const sourceTag = `[المصدر: ${company} | ${url}]`;
  const finalNotes = notes ? `${notes} ${sourceTag}` : sourceTag;

  const ownerName = normalizeTextField(raw['اسم المالك']);
  const deterministicCheck = inspectBrokerAndDeveloper({
    description: notes,
    sellerName: ownerName === 'غير محدد' ? '' : ownerName,
    company,
    aiIsBroker: raw.isBroker,
    aiIsDeveloper: raw.isDeveloper,
  });

  const finalStatus = defaults.publisherStatus || deterministicCheck.status;
  const finalReason = defaults.verificationReason || deterministicCheck.reason;

  let sellerType = normalizeSellerType(raw.sellerType);
  if (sellerType === 'غير محدد') {
    if (finalStatus === 'owner_verified') sellerType = 'من المالك';
    else if (finalStatus === 'resale_verified') sellerType = 'ريسيل';
  }

  const normalizedPrice = normalizeTextField(raw['السعر النهائي']);
  const normalizedArea = normalizeTextField(raw.المساحة);
  const normalizedPhone = normalizeTextField(raw['رقم التواصل']);
  const computedPpm =
    raw.pricePerMeter?.trim() || computePricePerMeterText(normalizedPrice, normalizedArea);
  const whatsappUrl = deriveWhatsappUrl(normalizedPhone, raw.whatsappUrl);

  return {
    id: crypto.randomUUID(),
    المنطقة: normalizeTextField(raw.المنطقة),
    الاتجاه: normalizeTextField(raw.الاتجاه),
    'نوع التشطيب': normalizeTextField(raw['نوع التشطيب']),
    'عداد مياه': normalizeTriState(raw['عداد مياه']),
    'عداد كهرباء': normalizeTriState(raw['عداد كهرباء']),
    'عداد غاز': normalizeTriState(raw['عداد غاز']),
    اسانسير: normalizeTriState(raw.اسانسير),
    جراج: normalizeTriState(raw.جراج),
    الدور: floor,
    'عدد الغرف': normalizeTextField(raw['عدد الغرف']),
    'عدد الحمامات': normalizeTextField(raw['عدد الحمامات']),
    المساحة: normalizedArea,
    'السعر النهائي': normalizedPrice,
    'توكيل بيع': normalizeTriState(raw['توكيل بيع']),
    'اسم المالك': ownerName,
    'رقم التواصل': normalizedPhone,
    'معلومات السيلز والعمولة': '',
    ملحوظات: finalNotes,
    'تاريخ التجميع': new Date().toISOString().slice(0, 10),
    sourceCompany: company,
    sourceUrl: url,
    sellerType,
    gardenArea: gardenAreaRaw && gardenAreaRaw !== 'غير محدد' ? gardenAreaRaw : undefined,
    publisherStatus: finalStatus,
    verificationReason: finalReason,
    paymentPlan,
    pricePerMeter: computedPpm,
    whatsappUrl,
    isVerifiedListing: raw.isVerifiedListing,
    unitCategory: raw.unitCategory,
  };
}

const EXTRACTION_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      المنطقة: { type: Type.STRING, description: 'المنطقة أو الكمبوند داخل مدينة الشروق مثل الحي السابع، دار مصر، البروج، إسكان الشباب، إلخ' },
      الاتجاه: { type: Type.STRING, description: 'الاتجاه مثل بحري، قبلي، شرقي، غربي، واجهة، أو غير محدد' },
      'نوع التشطيب': { type: Type.STRING, description: 'نوع التشطيب مثل سوبر لوكس، الترا سوبر لوكس، نصف تشطيب، طوب أحمر، أو غير محدد' },
      'عداد مياه': { type: Type.STRING, description: 'فقط: نعم أو لا أو غير محدد (لا تخمن أبداً)' },
      'عداد كهرباء': { type: Type.STRING, description: 'فقط: نعم أو لا أو غير محدد (لا تخمن أبداً)' },
      'عداد غاز': { type: Type.STRING, description: 'فقط: نعم أو لا أو غير محدد (لا تخمن أبداً)' },
      اسانسير: { type: Type.STRING, description: 'فقط: نعم أو لا أو غير محدد (لا تخمن أبداً)' },
      جراج: { type: Type.STRING, description: 'فقط: نعم أو لا أو غير محدد (لا تخمن أبداً)' },
      الدور: { type: Type.STRING, description: 'الدور مثل ارضي بجاردن، الأول، الثاني، الأخير، أو غير محدد' },
      'عدد الغرف': { type: Type.STRING, description: 'عدد الغرف أو غير محدد' },
      'عدد الحمامات': { type: Type.STRING, description: 'عدد الحمامات أو غير محدد' },
      المساحة: { type: Type.STRING, description: 'المساحة بالمتر المربع مثل 165 م² أو غير محدد' },
      'السعر النهائي': { type: Type.STRING, description: 'السعر النهائي بالعملة مثل 3,800,000 ج.م أو غير محدد' },
      'توكيل بيع': { type: Type.STRING, description: 'هل يوجد توكيل بيع؟ فقط: نعم أو لا أو غير محدد' },
      'اسم المالك': { type: Type.STRING, description: 'اسم المالك أو المعلن كما ورد، أو غير محدد' },
      'رقم التواصل': { type: Type.STRING, description: 'رقم الهاتف أو الواتساب إن وجد حرفياً في النص، وإلا غير محدد' },
      ملحوظات: { type: Type.STRING, description: 'ملخص التفاصيل الإضافية المهمة (شاملة مساحة الجاردن إذا كانت الوحدة ارضي بجاردن، وطريقة السداد/الأقساط إن وجدت)' },
      gardenArea: { type: Type.STRING, description: 'مساحة الجاردن إذا كانت الوحدة ارضي بجاردن، وإلا اتركها فارغة أو غير محدد' },
      sellerType: { type: Type.STRING, description: 'من المالك أو ريسيل أو غير محدد' },
      sourceCompany: { type: Type.STRING, description: 'اسم الموقع أو الشركة المصدر' },
      sourceUrl: { type: Type.STRING, description: 'رابط الإعلان الأصلي' },
      isBroker: { type: Type.BOOLEAN, description: 'true فقط إذا ظهر في النص أن المعلن وسيط أو سمسار أو شركة تسويق عقاري أو يطلب عمولة؛ false إذا كان من المالك أو لم يظهر ذلك' },
      isDeveloper: { type: Type.BOOLEAN, description: 'true فقط إذا كانت الوحدة طرحاً أولياً أو بيعاً مباشراً من المطور العقاري / الشركة المطورة؛ false إذا كانت ريسيل أو من مالك فرد' },
    },
    required: [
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
      'ملحوظات',
    ],
  },
};

const EXTRACTION_SYSTEM_INSTRUCTION = `أنت محلل بيانات عقارية متخصص في مدينة الشروق (مصر) — وحدات الريسيل ومن المالك مباشرة.
مهمتك استخراج بيانات الوحدات بدقة تامة من النصوص والمصادر المرفقة فقط دون أي تخمين أو تأليف، مع فحص هوية المعلن للتأكد أنه ليس وسيطاً/سمساراً وليس مطوراً عقارياً.

القواعد الصارمة:
1. أي حقل نعم/لا (عداد مياه، عداد كهرباء، عداد غاز، اسانسير، جراج، توكيل بيع) إذا لم يُذكر صراحة في النص يجب أن يُكتب حرفياً: "غير محدد" ولا تخمّنه أبداً.
2. لا تخترع أرقام هواتف أو أسماء ملاك غير موجودة في النص؛ إذا لم تُذكر اكتب "غير محدد".
3. إذا كانت الوحدة في الدور الأرضي ولها حديقة/جاردن اكتب الدور "ارضي بجاردن"، واذكر مساحة الجاردن في حقل ملحوظات وحقل gardenArea (وإذا لم تُذكر مساحة الجاردن اكتب "مساحة الجاردن: غير محددة" في ملحوظات).
4. لا تضف أي معلومات سيلز أو عمولة.
5. استخرج فقط الوحدات الموجودة فعلياً في المحتوى المقدم.
6. حدد بدقة حقلي isBroker (وسيط/شركة تسويق) و isDeveloper (طرح مباشر من المطور/الشركة المطورة) بناءً على نص الإعلان فقط.`;

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota') ||
    msg.toLowerCase().includes('rate limit')
  );
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const isTransient = isQuotaError(err) || msg.includes('503') || msg.includes('UNAVAILABLE');
      if (!isTransient || attempt === maxAttempts) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }

  if (isQuotaError(lastError)) {
    const quotaErr = new Error(
      'تم تجاوز حد الاستخدام المتاح (Quota / Rate Limit 429) لمفتاح Gemini API الحالي. يمكنك الانتظار دقيقة والمحاولة مجدداً، أو التحقق من الحصة والترقية إلى مفتاح مدفوع من لوحة Settings > Secrets أو عبر https://ai.dev/rate-limit.'
    );
    (quotaErr as Error & { statusCode?: number }).statusCode = 429;
    throw quotaErr;
  }

  throw lastError;
}

async function extractListingsFromTextPayload(
  ai: GoogleGenAI,
  payloadText: string,
  defaults: { company: string; url: string }
): Promise<PropertyListing[]> {
  const response = await callGeminiWithRetry(() =>
    ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: `استخرج جميع الوحدات العقارية الواردة في المحتوى التالي وحولها إلى JSON مطابق للمخطط المطلوب.
المصدر الافتراضي: ${defaults.company} | الرابط: ${defaults.url}
إذا وردت عدة مصادر أو روابط داخل المحتوى، استخدم اسم الشركة والرابط الخاص بكل وحدة في sourceCompany و sourceUrl.

المحتوى:
${payloadText}`,
      config: {
        systemInstruction: EXTRACTION_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: EXTRACTION_SCHEMA,
      },
    })
  );

  const rawText = (response.text ?? '[]').trim();
  let parsed: RawExtractedListing[] = [];
  try {
    const json = JSON.parse(rawText);
    parsed = Array.isArray(json) ? json : [json];
  } catch {
    return [];
  }

  return parsed.map((item) => normalizeListingRecord(item, defaults));
}

function looksLikeHtmlInput(input: string): boolean {
  return /<(?:!doctype|html|head|body|article|section|main|div|script)\b/i.test(input);
}

function splitCopiedListingsText(rawText: string): string[] {
  const explicitBlocks = rawText
    .split(/\n\s*(?:---+|\*\*\*+|===+)\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 15);

  if (explicitBlocks.length > 1) {
    return explicitBlocks;
  }

  const normalized = rawText.replace(/[\u0660-\u0669]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660)
  );
  const lines = normalized.split(/\r?\n/).map((l) => l.trim());
  if (lines.length < 6) {
    return [rawText.trim()].filter((b) => b.length >= 15);
  }

  // Detect copied search-results pages (Dubizzle, Aqarmap, Facebook) where multiple listings share price lines
  const priceLineRe =
    /^(?:EGP\s*)?[\d,]{5,12}\s*(?:ج\.م|جنيه|EGP)|^(?:\d+(?:[.,]\d+)?)\s*مليون\s*(?:ج\.م|جنيه)?/i;
  const priceLineIndices: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (priceLineRe.test(lines[i])) {
      priceLineIndices.push(i);
    }
  }

  if (priceLineIndices.length >= 2) {
    const chunks: string[] = [];
    for (let idx = 0; idx < priceLineIndices.length; idx += 1) {
      const start = idx === 0 ? Math.max(0, priceLineIndices[0] - 2) : priceLineIndices[idx];
      const end =
        idx + 1 < priceLineIndices.length
          ? priceLineIndices[idx + 1]
          : Math.min(lines.length, priceLineIndices[idx] + 15);
      const block = lines.slice(start, end).filter(Boolean).join('\n').trim();
      if (block.length >= 20) {
        chunks.push(block);
      }
    }
    if (chunks.length >= 2) {
      return chunks;
    }
  }

  return [rawText.trim()].filter((b) => b.length >= 15);
}

function parseSingleTextBlock(
  text: string,
  defaults: { company: string; url: string }
): PropertyListing {
  const normalized = text.replace(/[\u0660-\u0669]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660)
  );

  const areaDistricts = [
    'الحي الأول', 'الحى الاول', 'الحي الثاني', 'الحى الثانى', 'الحي الثالث', 'الحى الثالث',
    'الحي الرابع', 'الحى الرابع', 'الحي الخامس', 'الحى الخامس', 'الحي السادس', 'الحى السادس',
    'الحي السابع', 'الحى السابع', 'الحي الثامن', 'الحى الثامن', 'الحي التاسع', 'الحى التاسع',
    'إسكان الشباب', 'اسكان الشباب', 'دار مصر', 'سكن مصر', 'جنة الشروق', 'جنة',
    'البروج', 'Al Burouj', 'سوديك إيست', 'سوديك ايست', 'SODIC East',
    'الباتيو 5 إيست', 'الباتيو 5 ايست', 'باتيو 5', 'الباتيو كازا', 'الباتيو برايم', 'الباتيو',
    'وصال', 'Wesal', 'مايان الشروق', 'كليوباترا بالاس', 'جرين فالي', 'سراي',
    'الشروق 2000', 'حي النادي', 'حي النخيل', 'بانوراما الشروق', 'جولف سيتي',
    'لايف بارك', 'الأمن القومي', 'المنتزه', 'المستثمر الصغير', 'هليوبوليس الجديدة',
    'المستقبل', 'المركز الطبي', 'مدينة الشروق',
  ];
  let district = 'الشروق';
  for (const d of areaDistricts) {
    if (normalized.toLowerCase().includes(d.toLowerCase())) {
      district = /شروق|shorouk/i.test(d) ? d : `${d} - الشروق`;
      break;
    }
  }
  if (district === 'الشروق' && /el[\s-]*shorouk|shorouk/i.test(normalized)) {
    district = 'مدينة الشروق';
  }
  const districtExplicit = normalized.match(/(?:المنطقة|الموقع|بـ|في)\s*[:\-]?\s*([^\n،.]{4,45})/);
  if (
    district === 'الشروق' &&
    districtExplicit?.[1] &&
    /شروق|حي|حى|كمبوند|دار مصر|سكن مصر/i.test(districtExplicit[1])
  ) {
    district = districtExplicit[1].trim();
  }

  const dirMatch = normalized.match(
    /(?:بحري شرقي|بحري غربي|قبلي شرقي|قبلي غربي|بحري|بحرى|قبلي|قبلى|شرقي|شرقى|غربي|غربى|ناصية|واجهة)/
  );
  const direction = dirMatch ? dirMatch[0] : 'غير محدد';

  const finishMatch = normalized.match(
    /(?:الترا سوبر لوكس|ألترا سوبر لوكس|سوبر لوكس|لوكس|نصف تشطيب|نص تشطيب|بدون تشطيب|طوب أحمر|طوب احمر|على المحارة|محارة|Core\s*&\s*Shell|تشطيب كامل|تشطيب شركة|تشطيب مودرن|متشطب(?:ة)?|Finished|Semi[-\s]?Finished)/i
  );
  const finishing = finishMatch ? finishMatch[0] : 'غير محدد';

  const checkFacility = (positiveRe: RegExp, negativeRe: RegExp): TriState => {
    if (negativeRe.test(normalized)) return 'لا';
    if (positiveRe.test(normalized)) return 'نعم';
    return 'غير محدد';
  };

  const waterMeter = checkFacility(
    /عداد(?:ات)?[^\n.]*(?:مياه|ميه|مية)|بها\s*مياه|(?:ال)?عدادات\s*كاملة|3\s*عدادات/,
    /(?:بدون|لا يوجد|مفيش)\s*عداد\s*(?:مياه|ميه)/
  );
  const elecMeter = checkFacility(
    /عداد(?:ات)?[^\n.]*كهرباء|(?:ال)?عدادات\s*كاملة|3\s*عدادات/,
    /(?:بدون|لا يوجد|مفيش)\s*عداد\s*كهرباء/
  );
  const gasMeter = checkFacility(
    /عداد(?:ات)?[^\n.]*غاز|غاز\s*طبيعي|بها\s*غاز|(?:ال)?عدادات\s*كاملة|3\s*عدادات/,
    /(?:بدون|لا يوجد|مفيش)\s*(?:عداد\s*)?غاز/
  );
  const elevator = checkFacility(
    /اسانسير|أسانسير|مصعد|elevator/i,
    /(?:بدون|لا يوجد|مفيش)\s*(?:اسانسير|أسانسير|مصعد)/
  );
  const garage = checkFacility(
    /جراج|باكية\s*جراج|باركنج|parking|garage/i,
    /(?:بدون|لا يوجد|مفيش)\s*جراج/
  );
  const proxy = checkFacility(
    /توكيل\s*(?:بيع|رسمي|عام|خاص)|بتوكيل/,
    /(?:بدون|لا يوجد)\s*توكيل/
  );

  let floor = 'غير محدد';
  let gardenArea = '';
  const gardenMatch = normalized.match(
    /(?:جاردن|حديقة|حديقه)\s*(?:خاصة|خاصه|خاص)?\s*[:\-]?\s*(\d{2,4})\s*(?:متر|م2|م²|م)?/i
  );
  if (gardenMatch?.[1]) {
    gardenArea = `${gardenMatch[1]} م²`;
  }
  if (
    /ارضي\s*بجاردن|أرضي\s*بجاردن|ارضى\s*بجاردن|أرضى\s*بجاردن|ارضي\s*بحديقة|أرضي\s*بحديقة|ارضي[^\n.]{0,30}(?:\+\s*)?(?:جاردن|حديقة|حديقه)/i.test(
      normalized
    )
  ) {
    floor = 'ارضي بجاردن';
  } else {
    const floorMatch = normalized.match(
      /(?:الدور|دور)\s*[:\-]?\s*(الأرضي|الارضي|الأول|الاول|الثاني|التاني|الثالث|التالت|الرابع|الخامس|السادس|الأخير|الاخير|\d+)/
    );
    if (floorMatch?.[1]) {
      floor = floorMatch[1].trim();
    }
  }

  const roomsMatch =
    normalized.match(/(\d+)\s*(?:غرف(?:ة|ه)?|نوم|bed(?:room)?s?)/i) ||
    normalized.match(/(?:غرف|عدد الغرف)\s*[:\-]?\s*(\d+)/);
  const bathsMatch =
    normalized.match(/(\d+)\s*(?:حمام(?:ات)?|باثروم|bath(?:room)?s?)/i) ||
    normalized.match(/(?:حمامات|عدد الحمامات)\s*[:\-]?\s*(\d+)/);
  const areaMatch =
    normalized.match(/(?:مساحة|المساحة|بمساحة)\s*[:\-]?\s*(\d{2,4})\s*(?:متر|م2|م²|م|sqm|m²)?/i) ||
    normalized.match(/(\d{2,4})\s*(?:متر|م2|م²|sqm|sq\.?\s*m)/i) ||
    normalized.match(/(?:^|[\s،.(+])(\d{2,4})\s*م(?=$|[\s،.,)+])/);

  let price = 'غير محدد';
  const millionMatch = normalized.match(/(\d+(?:[.,]\d+)?)\s*مليون/);
  const numericPriceMatch =
    normalized.match(/(?:السعر|مطلوب|سعر نهائي|بـ)\s*[:\-]?\s*([\d,]{5,12})\s*(?:جنيه|ج\.م|جم|ج|EGP)?/i) ||
    normalized.match(/(?:^|[.\s؛;·])([\d]{1,3}(?:,\d{3}){2})(?=\s*(?:[.;·]|$))/m) ||
    normalized.match(/([\d,]{6,12})\s*(?:ج\.م|جنيه|EGP)/i) ||
    normalized.match(/EGP\s*([\d,]{6,12})/i);
  if (millionMatch?.[1]) {
    price = `${millionMatch[1]} مليون ج.م`;
  } else if (numericPriceMatch?.[1]) {
    price = `${numericPriceMatch[1]} ج.م`;
  }

  const phoneMatch = normalized.match(/(?:\+?2)?(01[0125]\d{8})/);
  const phone = phoneMatch?.[1] || 'غير محدد';

  const ownerMatch = normalized.match(
    /(?:اسم المالك|المالك|للتواصل مع|أ\/|ا\/|م\/)\s*[:\-]?\s*([^\n،\d]{3,35})/
  );
  const ownerName = ownerMatch?.[1] ? ownerMatch[1].trim() : 'غير محدد';

  const sellerType = /من المالك|المالك مباشرة|بدون وسيط/.test(normalized)
    ? 'من المالك'
    : /ريسيل|اعادة بيع|إعادة بيع|resale/i.test(normalized)
    ? 'ريسيل'
    : 'غير محدد';

  const urlInTextMatch = normalized.match(/https?:\/\/[^\s"'<>]+/i);
  const resolvedUrl =
    defaults.url !== 'غير محدد' ? defaults.url : urlInTextMatch?.[0] || defaults.url;
  const resolvedCompany = inferCompanyFromUrl(resolvedUrl, defaults.company);

  const unitCategory = /تاون\s*هاوس|townhouse/i.test(normalized)
    ? 'تاون هاوس'
    : /توين\s*هاوس|twin\s*house/i.test(normalized)
    ? 'توين هاوس'
    : /فيلا|villa/i.test(normalized)
    ? 'فيلا'
    : /دوبلكس|duplex/i.test(normalized)
    ? 'دوبلكس'
    : /محل|تجاري|إداري|عيادة|commercial|office|clinic/i.test(normalized)
    ? 'تجاري / إداري'
    : /رووف|بنتهاوس|penthouse/i.test(normalized)
    ? 'رووف'
    : /شقة|شقه|apartment/i.test(normalized)
    ? 'شقة'
    : undefined;

  const snippet = normalized
    .replace(/^(?:\d{1,2}\s+(?:hours?|days?|months?)\s+ago|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|قبل\s+[^\n.]{2,25})\s*\.\.\.\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  return normalizeListingRecord(
    {
      المنطقة: district,
      الاتجاه: direction,
      'نوع التشطيب': finishing,
      'عداد مياه': waterMeter,
      'عداد كهرباء': elecMeter,
      'عداد غاز': gasMeter,
      اسانسير: elevator,
      جراج: garage,
      الدور: floor,
      'عدد الغرف': roomsMatch?.[1] || 'غير محدد',
      'عدد الحمامات': bathsMatch?.[1] || 'غير محدد',
      المساحة: areaMatch?.[1] ? `${areaMatch[1]} م²` : 'غير محدد',
      'السعر النهائي': price,
      'توكيل بيع': proxy,
      'اسم المالك': ownerName,
      'رقم التواصل': phone,
      ملحوظات: snippet,
      gardenArea,
      sellerType,
      sourceCompany: resolvedCompany,
      sourceUrl: resolvedUrl,
      paymentPlan: extractPaymentPlanText(normalized),
      unitCategory,
    },
    { company: resolvedCompany, url: resolvedUrl }
  );
}

/**
 * 100% local, zero-API-key HTML extractor for saved or fetched pages from Dubizzle, Aqarmap,
 * Property Finder, Bayut, Nawy, and general real estate sites.
 */
export function extractStructuredListingsFromHtml(
  html: string,
  defaults: { company: string; url: string }
): PropertyListing[] {
  const $ = cheerio.load(html);
  const results: PropertyListing[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (listing: PropertyListing) => {
    const key = `${listing.sourceUrl}|${listing.المساحة}|${listing['السعر النهائي']}|${listing.ملحوظات.slice(0, 50)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(listing);
  };

  // 1. Property Finder __NEXT_DATA__
  const nextDataRaw = $('#__NEXT_DATA__').html()?.trim();
  if (nextDataRaw) {
    try {
      const parsed = JSON.parse(nextDataRaw);
      const pp = parsed?.props?.pageProps;
      const pfList = pp?.searchResult?.listings;
      if (Array.isArray(pfList)) {
        for (const entry of pfList) {
          if (entry?.property?.title) {
            pushUnique(mapPropertyFinderNodeToListing(entry.property));
          }
        }
      }
      const pfSingle: PfPropertyNode | undefined =
        pp?.propertyResult?.property || pp?.property || pp?.listing?.property;
      if (pfSingle && pfSingle.title) {
        pushUnique(
          mapPropertyFinderNodeToListing({
            ...pfSingle,
            share_url: pfSingle.share_url || defaults.url,
          })
        );
      }
    } catch {
      // Ignore JSON parse errors and continue to JSON-LD / DOM extraction
    }
  }

  // 2. JSON-LD structured listings (Dubizzle, Aqarmap, Bayut, Nawy)
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html()?.trim();
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      const candidates: Array<Record<string, unknown>> = [];
      const collect = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach(collect);
          return;
        }
        const obj = node as Record<string, unknown>;
        if (Array.isArray(obj.itemListElement)) {
          collect(obj.itemListElement);
        }
        if (obj.item && typeof obj.item === 'object') {
          collect(obj.item);
        }
        const typeStr = String(obj['@type'] || '');
        if (
          /Apartment|House|Residence|RealEstateListing|Product|Offer|Place/i.test(typeStr) ||
          (typeof obj.name === 'string' && (obj.offers || obj.floorSize || obj.numberOfRooms))
        ) {
          candidates.push(obj);
        }
      };
      collect(data);

      for (const item of candidates) {
        const title = String(item.name || item.headline || '').trim();
        const desc = String(item.description || '').trim();
        if (!title && !desc) continue;

        const offers = (item.offers as Record<string, unknown>) || {};
        const rawPrice = offers.price ?? (item as Record<string, unknown>).price;
        const priceNum = Number(String(rawPrice ?? '').replace(/,/g, ''));
        const priceText =
          Number.isFinite(priceNum) && priceNum > 0
            ? `${priceNum.toLocaleString('en-US')} ج.م`
            : undefined;

        const itemUrl =
          typeof item.url === 'string' && item.url.startsWith('http')
            ? item.url
            : typeof offers.url === 'string' && offers.url.startsWith('http')
            ? offers.url
            : defaults.url;

        const parsedText = parseSingleTextBlock(`${title}\n${desc}`, {
          company: inferCompanyFromUrl(itemUrl, defaults.company),
          url: itemUrl,
        });

        const floorSize = item.floorSize as Record<string, unknown> | undefined;
        const sizeVal = floorSize?.value ?? item.floorSize;
        const areaText =
          typeof sizeVal === 'number' || (typeof sizeVal === 'string' && /^\d+$/.test(sizeVal))
            ? `${sizeVal} م²`
            : parsedText.المساحة;

        const addrObj = item.address as Record<string, unknown> | string | undefined;
        const addrText =
          typeof addrObj === 'string'
            ? addrObj
            : addrObj && typeof addrObj === 'object'
            ? [addrObj.streetAddress, addrObj.addressLocality, addrObj.addressRegion]
                .filter(Boolean)
                .join('، ')
            : '';

        pushUnique(
          normalizeListingRecord(
            {
              ...parsedText,
              المنطقة: addrText || parsedText.المنطقة,
              'السعر النهائي': priceText || parsedText['السعر النهائي'],
              المساحة: areaText,
              'عدد الغرف':
                item.numberOfRooms !== undefined
                  ? String(item.numberOfRooms)
                  : item.numberOfBedrooms !== undefined
                  ? String(item.numberOfBedrooms)
                  : parsedText['عدد الغرف'],
              'عدد الحمامات':
                item.numberOfBathroomsTotal !== undefined
                  ? String(item.numberOfBathroomsTotal)
                  : parsedText['عدد الحمامات'],
              ملحوظات: `${title}${desc ? ` — ${desc}` : ''}`.replace(/\s+/g, ' ').slice(0, 180),
              sourceCompany: inferCompanyFromUrl(itemUrl, defaults.company),
              sourceUrl: itemUrl,
            },
            {
              company: inferCompanyFromUrl(itemUrl, defaults.company),
              url: itemUrl,
            }
          )
        );
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  });

  if (results.length > 0) {
    return results;
  }

  // 3. DOM card extraction (Dubizzle, Aqarmap, Bayut, Nawy, etc.)
  const baseOrigin = (() => {
    try {
      return new URL(defaults.url).origin;
    } catch {
      if (/dubizzle/i.test(defaults.company)) return 'https://www.dubizzle.com.eg';
      if (/aqarmap/i.test(defaults.company)) return 'https://aqarmap.com.eg';
      return '';
    }
  })();

  const cardSelectors = [
    'li[aria-label="Listing"]',
    'article',
    '[data-testid*="listing"]',
    '[class*="listing-card"]',
    '[class*="ListingCard"]',
    'li:has(a[href*="/ad/"])',
    'div:has(> a[href*="/listing/"])',
  ].join(', ');

  $(cardSelectors).each((_, el) => {
    const cardText = $(el).text().replace(/\s+/g, ' ').trim();
    if (cardText.length < 25 || cardText.length > 2500) return;
    if (!/(?:ج\.م|جنيه|EGP|مليون|م²|متر)/i.test(cardText)) return;

    const href =
      $(el)
        .find('a[href*="/ad/"], a[href*="/listing/"], a[href*="/property/"], a[href]')
        .first()
        .attr('href') || '';

    let resolvedUrl = defaults.url;
    if (href) {
      try {
        resolvedUrl = href.startsWith('http')
          ? href
          : baseOrigin
          ? new URL(href, baseOrigin).toString()
          : defaults.url;
      } catch {
        resolvedUrl = defaults.url;
      }
    }

    const parsed = parseSingleTextBlock(cardText, {
      company: inferCompanyFromUrl(resolvedUrl, defaults.company),
      url: resolvedUrl,
    });
    if (
      parsed['السعر النهائي'] !== 'غير محدد' ||
      parsed.المساحة !== 'غير محدد' ||
      parsed['عدد الغرف'] !== 'غير محدد'
    ) {
      pushUnique(parsed);
    }
  });

  if (results.length > 0) {
    return results;
  }

  // 4. Fallback: clean visible text and run multi-block parser
  $('script, style, noscript, svg, iframe, footer, nav').remove();
  const visibleText = $('body')
    .text()
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (visibleText.length >= 15) {
    return deterministicParseArabicListing(visibleText, defaults);
  }

  return [];
}

function deterministicParseArabicListing(
  rawText: string,
  defaults: { company: string; url: string }
): PropertyListing[] {
  if (looksLikeHtmlInput(rawText)) {
    const fromHtml = extractStructuredListingsFromHtml(rawText, defaults);
    if (fromHtml.length > 0) {
      return fromHtml;
    }
  }

  const chunks = splitCopiedListingsText(rawText);
  const parsed = chunks.map((text) => parseSingleTextBlock(text, defaults));

  if (parsed.length > 1) {
    const meaningful = parsed.filter(
      (item) =>
        item['السعر النهائي'] !== 'غير محدد' ||
        item.المساحة !== 'غير محدد' ||
        item['رقم التواصل'] !== 'غير محدد' ||
        item['عدد الغرف'] !== 'غير محدد'
    );
    if (meaningful.length > 0) {
      return meaningful;
    }
  }

  return parsed;
}

interface PfPropertyNode {
  title?: string;
  description?: string;
  property_type?: string;
  price?: { value?: number; currency?: string; is_hidden?: boolean };
  location?: { full_name?: string; name?: string };
  bedrooms?: string | number;
  bathrooms?: string | number;
  size?: { value?: number; unit?: string };
  share_url?: string;
  details_path?: string;
  broker?: { name?: string; phone?: string };
  client?: { name?: string };
  agent?: { name?: string };
  contact_options?: Array<{ type?: string; value?: string; link?: string }>;
  amenity_names?: string[];
  is_direct_from_developer?: boolean;
  is_broker_project_property?: boolean;
  is_verified?: boolean;
  payment_method?: string[];
  price_per_area?: { price?: number; unit?: string };
  completion_status?: string;
  furnished?: string;
}

function inspectPfPropertyNode(prop: PfPropertyNode): PublisherInspectionResult {
  const brokerName = prop.broker?.name?.trim() || prop.client?.name?.trim() || '';
  return inspectBrokerAndDeveloper({
    title: prop.title,
    description: prop.description,
    sellerName: prop.agent?.name || brokerName,
    company: 'Property Finder',
    hasBrokerObject: Boolean(brokerName),
    brokerName,
    isDirectFromDeveloper: prop.is_direct_from_developer,
    isBrokerProjectProperty: prop.is_broker_project_property,
    completionStatus: prop.completion_status,
  });
}

function mapPropertyFinderNodeToListing(
  prop: PfPropertyNode,
  inspection?: PublisherInspectionResult
): PropertyListing {
  const shareUrl =
    prop.share_url ||
    (prop.details_path ? `https://www.propertyfinder.eg${prop.details_path}` : 'https://www.propertyfinder.eg');
  const combinedText = `${prop.title || ''}\n${prop.description || ''}`;
  const parsedFromText = deterministicParseArabicListing(combinedText, {
    company: 'Property Finder',
    url: shareUrl,
  })[0];

  const locationText = prop.location?.full_name || prop.location?.name || parsedFromText.المنطقة;
  const priceText =
    prop.price && !prop.price.is_hidden && typeof prop.price.value === 'number' && prop.price.value > 0
      ? `${prop.price.value.toLocaleString('en-US')} ج.م`
      : parsedFromText['السعر النهائي'];
  const areaText =
    prop.size && typeof prop.size.value === 'number' && prop.size.value > 0
      ? `${prop.size.value} م²`
      : parsedFromText.المساحة;
  const roomsText =
    prop.bedrooms !== undefined && prop.bedrooms !== null && String(prop.bedrooms).trim() !== ''
      ? String(prop.bedrooms)
      : parsedFromText['عدد الغرف'];
  const bathsText =
    prop.bathrooms !== undefined && prop.bathrooms !== null && String(prop.bathrooms).trim() !== ''
      ? String(prop.bathrooms)
      : parsedFromText['عدد الحمامات'];

  let contactPhone = parsedFromText['رقم التواصل'];
  const phoneOpt = prop.contact_options?.find((c) => c.type === 'phone' && c.value)?.value;
  const whatsappOpt = prop.contact_options?.find((c) => c.type === 'whatsapp');
  const rawPhone = phoneOpt || prop.broker?.phone || whatsappOpt?.value;
  if (rawPhone && rawPhone.trim()) {
    contactPhone = rawPhone.replace(/^\+2/, '').trim();
  }

  const ownerOrAgent =
    prop.agent?.name?.trim() ||
    prop.broker?.name?.trim() ||
    prop.client?.name?.trim() ||
    parsedFromText['اسم المالك'];

  const amenities = Array.isArray(prop.amenity_names) ? prop.amenity_names : [];
  let garage: TriState = parsedFromText.جراج;
  if (amenities.some((a) => /موقف|جراج|parking/i.test(a))) {
    garage = 'نعم';
  }

  let sellerType: ListingCategory = parsedFromText.sellerType;
  if (sellerType === 'غير محدد' && prop.is_direct_from_developer === false) {
    sellerType = 'ريسيل';
  }

  const paymentPlan = extractPaymentPlanText(combinedText, prop.payment_method);
  const pricePerMeter =
    prop.price_per_area?.price && prop.price_per_area.price > 0
      ? `${Math.round(prop.price_per_area.price).toLocaleString('en-US')} ج.م/م²`
      : computePricePerMeterText(priceText, areaText);

  const cleanSummary = (prop.title || prop.description || '').replace(/\s+/g, ' ').trim().slice(0, 180);
  const pfInspection = inspection || inspectPfPropertyNode(prop);

  return normalizeListingRecord(
    {
      المنطقة: locationText,
      الاتجاه: parsedFromText.الاتجاه,
      'نوع التشطيب': parsedFromText['نوع التشطيب'],
      'عداد مياه': parsedFromText['عداد مياه'],
      'عداد كهرباء': parsedFromText['عداد كهرباء'],
      'عداد غاز': parsedFromText['عداد غاز'],
      اسانسير: parsedFromText.اسانسير,
      جراج: garage,
      الدور: parsedFromText.الدور,
      'عدد الغرف': roomsText,
      'عدد الحمامات': bathsText,
      المساحة: areaText,
      'السعر النهائي': priceText,
      'توكيل بيع': parsedFromText['توكيل بيع'],
      'اسم المالك': ownerOrAgent,
      'رقم التواصل': contactPhone,
      ملحوظات: cleanSummary,
      gardenArea: parsedFromText.gardenArea,
      sellerType,
      sourceCompany: 'Property Finder',
      sourceUrl: shareUrl,
      paymentPlan,
      pricePerMeter,
      whatsappUrl: whatsappOpt?.link,
      isVerifiedListing: prop.is_verified === true,
      unitCategory: prop.property_type || parsedFromText.unitCategory,
    },
    {
      company: 'Property Finder',
      url: shareUrl,
      publisherStatus: pfInspection.status,
      verificationReason: pfInspection.reason,
    }
  );
}

export interface ScrapeProgressEvent {
  currentPage: number;
  totalPages: number;
  extractedCount: number;
}

async function scrapePropertyFinderDirect(
  req: ScrapeSearchRequest,
  onProgress?: (progress: ScrapeProgressEvent) => void
): Promise<{
  listings: PropertyListing[];
  reports: ScrapeAttemptReport[];
  sources: Array<{ title: string; url: string }>;
  warning?: string;
}> {
  const startPage = Math.min(Math.max(Math.floor(Number(req.startPage) || 1), 1), 100);
  const maxPages = Math.min(Math.max(Math.floor(Number(req.maxPages) || 1), 1), 100);
  const maxResults =
    req.maxPages && req.maxPages > 1
      ? maxPages * 30
      : Math.min(Math.max(Number(req.maxResults) || 30, 1), 3000);

  const excludeDevelopers = req.excludeDevelopers !== false;
  const excludeBrokers = req.excludeBrokers !== false;

  const kwParts: string[] = [];
  if (req.sellerFilter === 'owner') kwParts.push('المالك');
  else if (req.sellerFilter === 'resale') kwParts.push('ريسيل');
  if (req.district && req.district !== 'الكل') {
    kwParts.push(req.district.replace(/^كمبوند\s+/, ''));
  }
  if (req.unitType === 'ارضي بجاردن') kwParts.push('جاردن');
  if (req.unitType === 'توين هاوس') kwParts.push('توين هاوس');
  if (req.customQuery?.trim()) kwParts.push(req.customQuery.trim());

  const typeParam =
    req.unitType === 'شقة' || req.unitType === 'ارضي بجاردن'
      ? '&t=1'
      : req.unitType === 'تاون هاوس'
      ? '&t=22'
      : req.unitType === 'دوبلكس'
      ? '&t=24'
      : req.unitType === 'رووف'
      ? '&t=29'
      : req.unitType === 'فيلا / تاون هاوس' || req.unitType === 'فيلا' || req.unitType === 'توين هاوس'
      ? '&t=35'
      : '';

  const completionParam = excludeDevelopers || req.sellerFilter === 'resale' ? '&cs=completed' : '';
  const verifiedParam = req.verifiedOnly ? '&vf=1' : '';
  const commercialCategory = req.unitType === 'تجاري / إداري' ? '3' : '1';

  const buildUrl = (kw: string, pageNum: number) =>
    `https://www.propertyfinder.eg/ar/search?c=${commercialCategory}&l=10359${typeParam}${completionParam}${verifiedParam}${
      kw ? `&kw=${encodeURIComponent(kw)}` : ''
    }&ob=nd&page=${pageNum}`;

  const fetchPageProps = async (
    url: string
  ): Promise<{ props: PfPropertyNode[]; pageCount: number; finalUrl: string }> => {
    const fetched = await fetchSafePageContent(url);
    if (!fetched.ok || !fetched.nextDataRaw) {
      return { props: [], pageCount: 0, finalUrl: url };
    }
    try {
      const parsed = JSON.parse(fetched.nextDataRaw);
      const sr = parsed?.props?.pageProps?.searchResult;
      const rawList = sr?.listings;
      const pageCount = Number(sr?.meta?.page_count) || 1;
      if (!Array.isArray(rawList)) {
        return { props: [], pageCount: 0, finalUrl: fetched.finalUrl };
      }
      const props = rawList
        .map((entry: { property?: PfPropertyNode }) => entry?.property)
        .filter((p): p is PfPropertyNode => Boolean(p && p.title));
      return { props, pageCount, finalUrl: fetched.finalUrl };
    } catch {
      return { props: [], pageCount: 0, finalUrl: url };
    }
  };

  // Probe the first page (trying keyword query first, falling back to full Shorouk feed if 0)
  let activeKw = kwParts.join(' ');
  let firstRes = await fetchPageProps(buildUrl(activeKw, startPage));
  let fellBackToUnfiltered = false;

  if (firstRes.props.length === 0 && activeKw !== '') {
    activeKw = '';
    firstRes = await fetchPageProps(buildUrl('', startPage));
    fellBackToUnfiltered = true;
  }

  const availablePageCount = Math.min(firstRes.pageCount || 1, 100);
  const lastPage = Math.min(startPage + maxPages - 1, availablePageCount, 100);
  const totalPagesToFetch = Math.max(lastPage - startPage + 1, 1);

  const seenPropertyKeys = new Set<string>();
  const collectedProps: PfPropertyNode[] = [];

  const addBatchProps = (props: PfPropertyNode[]) => {
    for (const p of props) {
      const key = String(p.share_url || p.details_path || p.title || '');
      if (!key || seenPropertyKeys.has(key)) continue;
      seenPropertyKeys.add(key);
      collectedProps.push(p);
    }
  };

  addBatchProps(firstRes.props);
  onProgress?.({
    currentPage: 1,
    totalPages: totalPagesToFetch,
    extractedCount: collectedProps.length,
  });

  // Fetch remaining pages in controlled batches of 4 concurrent requests
  const remainingPages: number[] = [];
  for (let p = startPage + 1; p <= lastPage; p += 1) {
    remainingPages.push(p);
  }

  const CONCURRENCY = 4;
  for (let i = 0; i < remainingPages.length; i += CONCURRENCY) {
    if (collectedProps.length >= maxResults) break;
    const chunk = remainingPages.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(
      chunk.map((pageNum) => fetchPageProps(buildUrl(activeKw, pageNum)))
    );

    let batchAdded = 0;
    for (const res of batchResults) {
      const before = collectedProps.length;
      addBatchProps(res.props);
      batchAdded += collectedProps.length - before;
    }

    const pagesDone = Math.min(1 + i + chunk.length, totalPagesToFetch);
    onProgress?.({
      currentPage: pagesDone,
      totalPages: totalPagesToFetch,
      extractedCount: collectedProps.length,
    });

    // Stop early if consecutive pages returned zero new properties
    if (batchAdded === 0 && batchResults.every((r) => r.props.length === 0)) {
      break;
    }
  }

  let matchedProps = collectedProps;

  // Apply local filtering if we fell back to the unfiltered El Shorouk feed
  if (matchedProps.length > 0 && kwParts.length > 0 && fellBackToUnfiltered) {
    const districtTokens =
      req.district && req.district !== 'الكل'
        ? req.district.replace(/كمبوند|مدينة الشروق|الشروق/g, '').trim().split(/\s+/).filter(Boolean)
        : [];
    const locallyFiltered = matchedProps.filter((p) => {
      const hay = `${p.title || ''} ${p.description || ''} ${p.location?.full_name || ''}`;
      if (districtTokens.length > 0 && !districtTokens.some((tok) => hay.includes(tok))) {
        return false;
      }
      if (req.unitType === 'ارضي بجاردن' && !/جاردن|حديقة/.test(hay)) {
        return false;
      }
      if (req.unitType === 'تاون هاوس' && !/تاون\s*هاوس|townhouse/i.test(`${p.property_type || ''} ${hay}`)) {
        return false;
      }
      if (req.sellerFilter === 'owner' && !/مالك/.test(hay)) {
        return false;
      }
      return true;
    });
    if (locallyFiltered.length > 0) {
      matchedProps = locallyFiltered;
    }
  }

  if (req.verifiedOnly) {
    const verifiedSubset = matchedProps.filter((p) => p.is_verified === true);
    if (verifiedSubset.length > 0) {
      matchedProps = verifiedSubset;
    }
  }

  // Enforce non-developer & non-broker verification checks
  const totalInspected = matchedProps.length;
  let excludedDevelopers = 0;
  let excludedBrokers = 0;
  const acceptedPairs: Array<{ prop: PfPropertyNode; inspection: PublisherInspectionResult }> = [];

  for (const prop of matchedProps) {
    const inspection = inspectPfPropertyNode(prop);
    if (excludeDevelopers && inspection.isDeveloper) {
      excludedDevelopers += 1;
      continue;
    }
    if (excludeBrokers && inspection.isBroker) {
      excludedBrokers += 1;
      continue;
    }
    acceptedPairs.push({ prop, inspection });
    if (acceptedPairs.length >= maxResults) break;
  }

  const listings = acceptedPairs.map(({ prop, inspection }) =>
    mapPropertyFinderNodeToListing(prop, inspection)
  );
  const sources = acceptedPairs.slice(0, 20).map(({ prop }) => ({
    title: prop.title || 'Property Finder',
    url:
      prop.share_url ||
      (prop.details_path ? `https://www.propertyfinder.eg${prop.details_path}` : firstRes.finalUrl),
  }));

  const exclusionParts: string[] = [];
  if (excludedDevelopers > 0) exclusionParts.push(`استبعاد ${excludedDevelopers} وحدة مطور`);
  if (excludedBrokers > 0) exclusionParts.push(`استبعاد ${excludedBrokers} إعلان وسيط/شركة`);
  const exclusionSummary = exclusionParts.length > 0 ? ` (${exclusionParts.join(' · ')})` : '';

  let warning: string | undefined;
  if (listings.length === 0 && excludeBrokers && excludedBrokers > 0) {
    warning = `تم فحص ${totalInspected} إعلان في بروبرتي فايندر واستبعاد ${excludedBrokers} إعلان وسيط/شركة عقارية${
      excludedDevelopers > 0 ? ` و ${excludedDevelopers} وحدة مطور` : ''
    }. موقع بروبرتي فايندر يقتصر على شركات الوساطة العقارية المسجلة؛ لاستعراض وحدات ريسيل الكمبوندات الموثقة مع خطط السداد في بروبرتي فايندر أوقف خيار استبعاد الوسطاء (مع إبقاء استبعاد المطورين).`;
  }

  return {
    listings,
    sources,
    warning,
    reports: [
      {
        url: firstRes.finalUrl,
        company: 'Property Finder',
        status: listings.length > 0 ? 'extracted' : 'blocked_or_partial',
        message:
          listings.length > 0
            ? `تم قبول ${listings.length} وحدة من أصل ${totalInspected} مفحوصة عبر ${totalPagesToFetch} صفحة${exclusionSummary}`
            : totalInspected > 0
            ? `تم فحص ${totalInspected} وحدة ولم يتبقَ أي إعلان بعد التصفية${exclusionSummary}`
            : 'لم يتم العثور على وحدات مطابقة في بروبرتي فايندر',
      },
    ],
  };
}

function filterExtractedListings(
  items: PropertyListing[],
  options: { excludeBrokers: boolean; excludeDevelopers: boolean }
): {
  accepted: PropertyListing[];
  excludedBrokers: number;
  excludedDevelopers: number;
  rejectedReasons: string[];
} {
  const accepted: PropertyListing[] = [];
  let excludedBrokers = 0;
  let excludedDevelopers = 0;
  const rejectedReasons: string[] = [];

  for (const item of items) {
    const check = inspectBrokerAndDeveloper({
      title: item.المنطقة,
      description: item.ملحوظات,
      sellerName: item['اسم المالك'],
      company: item.sourceCompany,
    });
    const isDev = item.publisherStatus === 'developer' || check.isDeveloper;
    const isBrok = item.publisherStatus === 'broker' || check.isBroker;

    if (options.excludeDevelopers && isDev) {
      excludedDevelopers += 1;
      rejectedReasons.push(item.verificationReason || check.reason);
      continue;
    }
    if (options.excludeBrokers && isBrok) {
      excludedBrokers += 1;
      rejectedReasons.push(item.verificationReason || check.reason);
      continue;
    }
    accepted.push(item);
  }

  return { accepted, excludedBrokers, excludedDevelopers, rejectedReasons };
}

const STARTPAGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
let startpageSessionCache: { cookie: string; acquiredAt: number } | null = null;
let startpageCookiePromise: Promise<string> | null = null;

function solveAnubisWithWorkers(
  randomData: string,
  difficulty: number
): Promise<{ nonce: number; hash: string }> {
  return new Promise((resolve, reject) => {
    const numWorkers = Math.min(os.cpus().length || 2, 4);
    const workerCode = `
      import { parentPort, workerData } from 'node:worker_threads';
      import crypto from 'node:crypto';
      const { randomData, difficulty, startNonce, step } = workerData;
      const fullBytes = Math.floor(difficulty / 2);
      const hasHalf = difficulty % 2 === 1;
      for (let nonce = startNonce; nonce < 90_000_000; nonce += step) {
        const buf = crypto.createHash('sha256').update(randomData + nonce).digest();
        let ok = true;
        for (let i = 0; i < fullBytes; i += 1) {
          if (buf[i] !== 0) { ok = false; break; }
        }
        if (ok && hasHalf && (buf[fullBytes] & 0xf0) !== 0) ok = false;
        if (ok) {
          parentPort.postMessage({ nonce, hash: buf.toString('hex') });
          break;
        }
      }
    `;
    const dataUrl = new URL(`data:text/javascript;base64,${Buffer.from(workerCode).toString('base64')}`);
    const workers: Worker[] = [];
    let settled = false;
    let exited = 0;

    for (let i = 0; i < numWorkers; i += 1) {
      const w = new Worker(dataUrl, {
        workerData: { randomData, difficulty, startNonce: i, step: numWorkers },
      });
      workers.push(w);
      w.on('message', (msg: { nonce: number; hash: string }) => {
        if (!settled) {
          settled = true;
          workers.forEach((wk) => void wk.terminate());
          resolve(msg);
        }
      });
      w.on('error', (err) => {
        if (!settled) {
          settled = true;
          workers.forEach((wk) => void wk.terminate());
          reject(err);
        }
      });
      w.on('exit', () => {
        exited += 1;
        if (!settled && exited === numWorkers) {
          settled = true;
          reject(new Error('تعذر إتمام التحقق الحسابي للبحث الحي.'));
        }
      });
    }
  });
}

async function acquireStartpageCookie(): Promise<string> {
  if (startpageCookiePromise) {
    return startpageCookiePromise;
  }
  startpageCookiePromise = (async () => {
    const probeUrl = 'https://www.startpage.com/sp/search?query=shorouk';
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, attempt * 400));
      }

      const controller1 = new AbortController();
      const t1 = setTimeout(() => controller1.abort(), 12000);
      let res1: Response;
      try {
        res1 = await fetch(probeUrl, {
          redirect: 'manual',
          signal: controller1.signal,
          headers: {
            'User-Agent': STARTPAGE_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
          },
        });
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        continue;
      } finally {
        clearTimeout(t1);
      }

      if (res1.status >= 300) {
        lastError = new Error(`Startpage challenge probe returned HTTP ${res1.status}`);
        continue;
      }

      const cookies1 = typeof res1.headers.getSetCookie === 'function' ? res1.headers.getSetCookie() : [];
      const html1 = await res1.text();
      const $ = cheerio.load(html1);
      const challengeJson = $('#anubis_challenge').html()?.trim();

      if (!challengeJson) {
        const simpleCookie = cookies1.map((c) => c.split(';')[0]).join('; ');
        if (simpleCookie) {
          startpageSessionCache = { cookie: simpleCookie, acquiredAt: Date.now() };
        }
        return simpleCookie;
      }

      const ch = JSON.parse(challengeJson) as {
        challenge?: { id?: string; randomData?: string };
        rules?: { difficulty?: number };
      };
      const challengeId = ch.challenge?.id || '';
      const randomData = ch.challenge?.randomData || '';
      const difficulty = Math.min(Math.max(Number(ch.rules?.difficulty) || 4, 1), 7);

      const startMs = Date.now();
      const { nonce, hash } = await solveAnubisWithWorkers(randomData, difficulty);
      const elapsedMs = Math.max(Date.now() - startMs, 150);

      const cookieHeader1 = cookies1.map((c) => c.split(';')[0]).join('; ');
      const passUrl = `https://www.startpage.com/.within.website/x/cmd/anubis/api/pass-challenge?id=${encodeURIComponent(
        challengeId
      )}&response=${hash}&nonce=${nonce}&redir=${encodeURIComponent(probeUrl)}&elapsedTime=${elapsedMs}`;

      const controller2 = new AbortController();
      const t2 = setTimeout(() => controller2.abort(), 12000);
      let res2: Response;
      try {
        res2 = await fetch(passUrl, {
          redirect: 'manual',
          signal: controller2.signal,
          headers: {
            'User-Agent': STARTPAGE_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
            Referer: probeUrl,
            Cookie: cookieHeader1,
          },
        });
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        continue;
      } finally {
        clearTimeout(t2);
      }

      const cookies2 = typeof res2.headers.getSetCookie === 'function' ? res2.headers.getSetCookie() : [];
      const hasAuthCookie = cookies2.some((c) => c.trim().startsWith('spchal-auth='));
      if (!hasAuthCookie) {
        lastError = new Error(
          `تعذر إتمام التحقق الأمني لمحرك البحث (HTTP ${res2.status})`
        );
        continue;
      }

      const merged = new Map<string, string>();
      for (const c of [...cookies1, ...cookies2]) {
        const kv = c.split(';')[0];
        const eq = kv.indexOf('=');
        if (eq > 0) merged.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim());
      }
      const finalCookie = Array.from(merged.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      startpageSessionCache = { cookie: finalCookie, acquiredAt: Date.now() };
      return finalCookie;
    }

    throw lastError || new Error('تعذر تهيئة جلسة البحث الحي عبر الإنترنت.');
  })();

  try {
    return await startpageCookiePromise;
  } finally {
    startpageCookiePromise = null;
  }
}

async function getStartpageCookie(forceRefresh = false): Promise<string> {
  // Startpage spchal-auth JWT expires after 5 minutes; refresh proactively at 4 minutes
  if (!forceRefresh && startpageSessionCache && Date.now() - startpageSessionCache.acquiredAt < 4 * 60 * 1000) {
    return startpageSessionCache.cookie;
  }
  return acquireStartpageCookie();
}

export async function warmupStartpageSession(): Promise<void> {
  try {
    await getStartpageCookie(false);
  } catch {
    // Non-fatal background warmup
  }
}

interface StartpageHit {
  url: string;
  title: string;
  snippet: string;
}

async function fetchStartpageResultsPage(query: string, page: number): Promise<StartpageHit[]> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, attempt * 350));
    }

    const cookie = await getStartpageCookie(attempt > 0);
    const searchUrl = `https://www.startpage.com/sp/search?query=${encodeURIComponent(query)}&page=${page}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    try {
      response = await fetch(searchUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': STARTPAGE_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
          Referer: 'https://www.startpage.com/',
          Cookie: cookie,
        },
      });
    } catch {
      startpageSessionCache = null;
      continue;
    } finally {
      clearTimeout(timeout);
    }

    // Never follow redirects to localhost/127.0.0.1 tarpits; refresh session instead
    if (response.status >= 300 && response.status < 400) {
      startpageSessionCache = null;
      continue;
    }

    const html = await response.text();
    if (html.includes('id="anubis_challenge"') || response.status === 403 || response.status === 429) {
      startpageSessionCache = null;
      continue;
    }

    if (!response.ok) {
      return [];
    }

    const $ = cheerio.load(html);
    const hits: StartpageHit[] = [];
    $('.result').each((_, el) => {
      const node = $(el).clone();
      // Strip inline Emotion CSS <style> and <script> tags before extracting text
      node.find('style, script').remove();
      const href = node.find('a[href^="http"]').first().attr('href') || '';
      if (!href || href.includes('/clev')) return;
      const title = node.find('.w-gl__result-title, h2, h3').first().text().replace(/\s+/g, ' ').trim();
      const snippet = node.find('.w-gl__description, p').first().text().replace(/\s+/g, ' ').trim();
      if (title || snippet) {
        hits.push({ url: href, title, snippet });
      }
    });
    return hits;
  }
  return [];
}

function isRelevantShoroukSaleHit(
  hit: StartpageHit,
  expectedDomain: string,
  requestedUnitType = 'الكل'
): boolean {
  let host = '';
  let pathname = '';
  let decodedUrl = hit.url;
  try {
    const u = new URL(hit.url);
    host = u.hostname.toLowerCase();
    pathname = u.pathname.toLowerCase();
    decodedUrl = decodeURIComponent(hit.url).toLowerCase();
  } catch {
    return false;
  }

  if (!host.includes(expectedDomain.replace(/^www\./, ''))) {
    return false;
  }

  const titleLower = hit.title.toLowerCase();
  const combined = `${hit.title}\n${hit.snippet}\n${decodedUrl}`;

  // Reject rental pages/ads when not clearly a sale ad
  if (
    pathname.includes('/for-rent') ||
    pathname.includes('-for-rent-') ||
    decodedUrl.includes('للايجار') ||
    decodedUrl.includes('للإيجار')
  ) {
    return false;
  }
  if (
    /(?:للإيجار|للايجار|إيجار\s+(?:شهري|سنوي|جديد)|مفروش\s+للإيجار|\bfor\s+rent\b)/i.test(hit.title) &&
    !/(?:للبيع|تمليك|ريسيل|\bfor\s+sale\b)/i.test(hit.title)
  ) {
    return false;
  }

  // Reject job/vehicle spam
  if (/(?:مطلوب\s+(?:بنت|موظفة|موظف|شاب|سائق|للعمل)|فرصة\s+عمل|وظائف)/i.test(combined)) {
    return false;
  }

  // Only reject commercial shops/clinics when the user explicitly filtered for residential unit types
  const residentialOnly =
    requestedUnitType !== 'الكل' && requestedUnitType !== 'تجاري / إداري';
  if (
    residentialOnly &&
    /^(?:محل|عيادة|مكتب\s+إداري|أرض\s+تجارية)/i.test(hit.title.trim()) &&
    !/(?:شقة|فيلا|دوبلكس|توين|تاون)/i.test(hit.title)
  ) {
    return false;
  }

  // Reject Aqarmap pure project overview pages lacking unit specifics
  if (expectedDomain === 'aqarmap.com.eg' && /-\d+-projects-/i.test(pathname) && !/\d{2,4}\s*(?:متر|م²)/.test(hit.title)) {
    return false;
  }

  // Reject homonyms of "الشروق" in other cities (Nasr City, Ismailia, etc.) while accepting El Shorouk compounds incl. SODIC East / Al Burouj
  const hasExplicitElShoroukCity =
    /(?:مدينة\s+الشروق|بمدينة\s+الشروق|بمدينه\s+الشروق|el[\s-]*shorouk|shorouk\s+city|البروج|al[\s-]*burouj|الباتيو\s*5|الباتيو\s*كازا|الباتيو\s*برايم|patio\s*5|وصال|wesal|الشروق\s*2000|دار\s+مصر\s+الشروق|سكن\s+مصر\s+الشروق|جنة\s+الشروق|سوديك\s+إيست|سوديك\s+ايست|sodic\s+east|المستثمر\s+الصغير|اسكان\s+الشباب\s+الشروق|إسكان\s+الشباب\s+الشروق|جرين\s+فالي|مايان\s+الشروق|كليوباترا\s+بالاس|الجار\s+الشروق)/i.test(
      `${hit.title}\n${decodedUrl}\n${hit.snippet}`
    );

  if (
    !hasExplicitElShoroukCity &&
    /(?:مدينة\s+نصر|الإسماعيلية|الاسماعيلية|مساكن\s+الشروق|برج\s+الشروق|عمارات\s+الشروق\s+(?:ب)?مدينة\s+نصر|مدينه\s+بدر)/i.test(
      `${hit.title}\n${hit.snippet}`
    )
  ) {
    return false;
  }

  if (titleLower.includes('وظيفة') || titleLower.includes('سيارة')) {
    return false;
  }

  return true;
}

function buildStartpagePortalQueries(
  siteId: Exclude<TargetWebsiteId, 'all' | 'propertyfinder'>,
  req: ScrapeSearchRequest
): string[] {
  const district =
    req.district && req.district !== 'الكل'
      ? `"${req.district.replace(/^كمبوند\s+/, '')}"`
      : '"مدينة الشروق"';

  const unitClause =
    req.unitType === 'شقة'
      ? 'شقة'
      : req.unitType === 'ارضي بجاردن'
      ? 'ارضي (جاردن OR حديقة)'
      : req.unitType === 'دوبلكس'
      ? 'دوبلكس'
      : req.unitType === 'تاون هاوس'
      ? '("تاون هاوس" OR townhouse)'
      : req.unitType === 'توين هاوس'
      ? '("توين هاوس" OR "twin house")'
      : req.unitType === 'فيلا / تاون هاوس'
      ? '(فيلا OR "تاون هاوس" OR "توين هاوس")'
      : req.unitType === 'تجاري / إداري'
      ? '(محل OR تجاري OR إداري OR عيادة)'
      : req.unitType === 'رووف'
      ? 'رووف'
      : '(شقة OR فيلا OR دوبلكس)';

  const extra = req.customQuery?.trim() ? ` ${req.customQuery.trim()}` : '';

  switch (siteId) {
    case 'dubizzle':
    case 'olx': {
      const sellerMod =
        req.sellerFilter === 'owner'
          ? '("من المالك" OR "بدون وسيط")'
          : req.sellerFilter === 'resale'
          ? '(ريسيل OR "إعادة بيع" OR للبيع)'
          : 'للبيع';
      return [
        `site:dubizzle.com.eg/ad/ ${district} ${unitClause} ${sellerMod}${extra}`,
        `site:dubizzle.com.eg/ad/ "الشروق" ("من المالك" OR "بدون وسيط" OR "مليون")${extra}`,
      ];
    }
    case 'aqarmap': {
      const sellerMod =
        req.sellerFilter === 'owner'
          ? '("من المالك" OR "بدون وسيط")'
          : req.sellerFilter === 'resale'
          ? '(ريسيل OR للبيع)'
          : '';
      if (req.unitType === 'تجاري / إداري') {
        return [
          `site:aqarmap.com.eg/ar/listing/ ${district} (محل OR تجاري OR إداري OR عيادة) ${sellerMod}${extra}`.trim(),
        ];
      }
      return [
        `site:aqarmap.com.eg/ar/listing/ ${district} ${unitClause} ${sellerMod}${extra}`.trim(),
        `site:aqarmap.com.eg/ar/listing/ "مدينة الشروق" (شقة OR فيلا OR دوبلكس OR محل)${extra}`,
      ];
    }
    case 'nawy': {
      const districtNawy =
        req.district && req.district !== 'الكل'
          ? `"${req.district.replace(/^كمبوند\s+/, '')}"`
          : '"الشروق"';
      const resaleMod = req.sellerFilter === 'resale' ? 'ريسيل' : '(ريسيل OR للبيع)';
      return [
        `site:nawy.com/ar/compound/ property ${districtNawy} ${resaleMod}${extra}`,
        `site:nawy.com/compound/ property "El Shorouk" resale${extra}`,
      ];
    }
    case 'bayut': {
      if (req.district && req.district !== 'الكل') {
        return [
          `site:bayut.eg ${district} ${unitClause} للبيع${extra}`,
          `site:bayut.eg ${district} (للبيع OR "for sale")${extra}`,
        ];
      }
      return [
        `site:bayut.eg ("البروج" OR "سوديك إيست" OR "سوديك ايست") الشروق للبيع${extra}`,
        `site:bayut.eg ${district} ${unitClause} للبيع${extra}`,
      ];
    }
  }
}

async function scrapePortalViaStartpage(params: {
  siteId: Exclude<TargetWebsiteId, 'all' | 'propertyfinder'>;
  req: ScrapeSearchRequest;
  excludeBrokers: boolean;
  excludeDevelopers: boolean;
  maxPages: number;
  startPage: number;
}): Promise<{
  listings: PropertyListing[];
  report: ScrapeAttemptReport;
  sources: Array<{ title: string; url: string }>;
  inspectedCount: number;
  excludedBrokers: number;
  excludedDevelopers: number;
}> {
  const { siteId, req, excludeBrokers, excludeDevelopers, maxPages, startPage } = params;
  const portalInfo = WEBSITE_DOMAINS[siteId];
  const queries = buildStartpagePortalQueries(siteId, req);
  const pagesPerQuery = Math.min(Math.max(maxPages, 1), 4);
  const basePage = Math.min(Math.max(startPage, 1), 10);

  const seenUrls = new Set<string>();
  const rawHits: StartpageHit[] = [];

  for (const q of queries) {
    for (let offset = 0; offset < pagesPerQuery; offset += 1) {
      const pageNum = basePage + offset;
      let hits: StartpageHit[] = [];
      try {
        hits = await fetchStartpageResultsPage(q, pageNum);
      } catch {
        break;
      }
      if (hits.length === 0) break;
      for (const h of hits) {
        if (seenUrls.has(h.url)) continue;
        seenUrls.add(h.url);
        rawHits.push(h);
      }
      if (rawHits.length >= Math.min(pagesPerQuery * 15, 60)) break;
    }
    if (rawHits.length >= Math.min(pagesPerQuery * 15, 60)) break;
  }

  const relevantHits = rawHits.filter((h) =>
    isRelevantShoroukSaleHit(h, portalInfo.domain, req.unitType || 'الكل')
  );
  const parsedListings: PropertyListing[] = [];
  const sources: Array<{ title: string; url: string }> = [];

  for (const hit of relevantHits) {
    sources.push({ title: hit.title || portalInfo.company, url: hit.url });
    const cleanSnippet = hit.snippet
      .replace(/^(?:\d{1,2}\s+(?:hours?|days?|months?)\s+ago|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|قبل\s+[^\n.]{2,25})\s*\.\.\.\s*/i, '')
      .trim();

    // Bayut category snippets sometimes pack multiple units separated by ";"
    const semiSegments = cleanSnippet.split(/\s*;\s*/).filter((s) => /\d{3,}/.test(s));
    if (siteId === 'bayut' && semiSegments.length >= 2) {
      for (const seg of semiSegments) {
        const block = parseSingleTextBlock(`${hit.title}\n${seg}`, {
          company: portalInfo.company,
          url: hit.url,
        });
        if (block['السعر النهائي'] !== 'غير محدد' || block.المساحة !== 'غير محدد') {
          parsedListings.push(block);
        }
      }
      continue;
    }

    // Isolate the primary listing description before Dubizzle's "related ads" footer if present
    const mainSnippet = cleanSnippet.split(/(?:\d+\.\s+[\d,]+\s*ج\.م\s*·|شقه للبيع في كمبوند بمدينه بدر)/)[0] || cleanSnippet;
    const combinedBlock = `${hit.title}\n${mainSnippet}`;
    const item = parseSingleTextBlock(combinedBlock, {
      company: portalInfo.company,
      url: hit.url,
    });

    // Respect explicit developer cues on Aqarmap/Nawy titles/snippets that may appear in title
    const titleInspection = inspectBrokerAndDeveloper({
      title: hit.title,
      description: mainSnippet,
      sellerName: item['اسم المالك'] === 'غير محدد' ? '' : item['اسم المالك'],
      company: portalInfo.company,
    });

    parsedListings.push({
      ...item,
      publisherStatus: titleInspection.status,
      verificationReason: titleInspection.reason,
      sellerType:
        item.sellerType !== 'غير محدد'
          ? item.sellerType
          : titleInspection.status === 'owner_verified'
          ? 'من المالك'
          : titleInspection.status === 'resale_verified'
          ? 'ريسيل'
          : 'غير محدد',
    });
  }

  // Apply sellerFilter locally as well if owner-only was explicitly requested and non-owner generic hits appeared
  let candidateListings = parsedListings;
  if (req.sellerFilter === 'owner') {
    const ownerOnly = candidateListings.filter((l) => l.sellerType === 'من المالك' || l.publisherStatus === 'owner_verified');
    if (ownerOnly.length > 0) {
      candidateListings = ownerOnly;
    }
  } else if (req.sellerFilter === 'resale') {
    const resaleOnly = candidateListings.filter((l) => l.sellerType === 'ريسيل' || l.publisherStatus === 'resale_verified');
    if (resaleOnly.length > 0) {
      candidateListings = resaleOnly;
    }
  }

  const filtered = filterExtractedListings(candidateListings, {
    excludeBrokers,
    excludeDevelopers,
  });

  const exclusionParts: string[] = [];
  if (filtered.excludedDevelopers > 0) exclusionParts.push(`استبعاد ${filtered.excludedDevelopers} مطور`);
  if (filtered.excludedBrokers > 0) exclusionParts.push(`استبعاد ${filtered.excludedBrokers} وسيط/شركة`);
  const exclusionNote = exclusionParts.length > 0 ? ` (${exclusionParts.join(' · ')})` : '';

  const fallbackPortalUrl: Record<Exclude<TargetWebsiteId, 'all' | 'propertyfinder'>, string> = {
    dubizzle: 'https://www.dubizzle.com.eg/en/properties/apartments-duplex-for-sale/al-shorouk-city/',
    aqarmap: 'https://aqarmap.com.eg/ar/for-sale/apartment/cairo/el-shorouk-city/',
    bayut: 'https://www.bayut.eg/ar/cairo/al-shorouk-city/properties-for-sale/',
    nawy: 'https://www.nawy.com/search?category=resale',
    olx: 'https://www.dubizzle.com.eg/en/properties/apartments-duplex-for-sale/al-shorouk-city/',
  };

  return {
    listings: filtered.accepted,
    sources: sources.slice(0, 15),
    inspectedCount: candidateListings.length,
    excludedBrokers: filtered.excludedBrokers,
    excludedDevelopers: filtered.excludedDevelopers,
    report: {
      url: sources[0]?.url || fallbackPortalUrl[siteId],
      company: portalInfo.company,
      status: filtered.accepted.length > 0 ? 'extracted' : 'blocked_or_partial',
      message:
        filtered.accepted.length > 0
          ? `تم جلب ${filtered.accepted.length} وحدة من أصل ${candidateListings.length} نتيجة مفحوصة بدون Gemini API${exclusionNote}`
          : candidateListings.length > 0
          ? `تم فحص ${candidateListings.length} نتيجة ولم يتبقَ وحدات بعد التصفية${exclusionNote}`
          : 'لم يتم العثور على نتائج مطابقة في محرك البحث حالياً',
    },
  };
}

/**
 * Mode A: Discover & scrape live listings across Property Finder (direct) and Dubizzle/Aqarmap/Nawy/Bayut (direct search bridge, zero Gemini API required).
 */
export async function scrapeShouroukAcrossWebsites(
  req: ScrapeSearchRequest,
  onProgress?: (progress: ScrapeProgressEvent) => void
): Promise<Omit<ScrapeResponse, 'skippedDuplicates'>> {
  const startPage = Math.min(Math.max(Math.floor(Number(req.startPage) || 1), 1), 100);
  const maxPages = Math.min(Math.max(Math.floor(Number(req.maxPages) || 1), 1), 100);
  const maxResults =
    req.maxPages && req.maxPages > 1
      ? maxPages * 30
      : Math.min(Math.max(Number(req.maxResults) || 30, 1), 3000);

  const excludeBrokers = req.excludeBrokers !== false;
  const excludeDevelopers = req.excludeDevelopers !== false;

  const selectedSites = req.websites.includes('all')
    ? (Object.keys(WEBSITE_DOMAINS) as Array<Exclude<TargetWebsiteId, 'all'>>)
    : req.websites.filter((w): w is Exclude<TargetWebsiteId, 'all'> => w !== 'all');

  const includePropertyFinder =
    req.websites.includes('all') || selectedSites.includes('propertyfinder');
  const otherSites = selectedSites.filter(
    (id): id is Exclude<TargetWebsiteId, 'all' | 'propertyfinder'> => id !== 'propertyfinder'
  );

  const reports: ScrapeAttemptReport[] = [];
  const extractedListings: PropertyListing[] = [];
  const groundedSources: Array<{ title: string; url: string }> = [];
  const seenSourceUrls = new Set<string>();
  let warning: string | undefined;

  const portalBuckets: PropertyListing[][] = [];

  // 1. Direct zero-quota Property Finder El Shorouk City scraper (1..100 pages)
  if (includePropertyFinder) {
    try {
      const pf = await scrapePropertyFinderDirect(
        { ...req, excludeBrokers, excludeDevelopers },
        onProgress
      );
      if (pf.listings.length > 0) portalBuckets.push(pf.listings);
      extractedListings.push(...pf.listings);
      reports.push(...pf.reports);
      for (const s of pf.sources) {
        if (!seenSourceUrls.has(s.url)) {
          seenSourceUrls.add(s.url);
          groundedSources.push(s);
        }
      }
      if (pf.warning) warning = pf.warning;
    } catch (err) {
      reports.push({
        url: 'https://www.propertyfinder.eg/ar/search?c=1&l=10359',
        company: 'Property Finder',
        status: 'failed',
        message: err instanceof Error ? err.message : 'تعذر السحب المباشر من بروبرتي فايندر',
      });
    }
  }

  // 2. Live zero-Gemini extraction for Dubizzle, Aqarmap, Nawy, Bayut via Startpage PoW search bridge
  if (otherSites.length > 0) {
    const portalNotices: string[] = [];
    const totalPortals = otherSites.length;

    for (let i = 0; i < totalPortals; i += 1) {
      const siteId = otherSites[i];

      try {
        const res = await scrapePortalViaStartpage({
          siteId,
          req,
          excludeBrokers,
          excludeDevelopers,
          maxPages,
          startPage,
        });

        if (res.listings.length > 0) portalBuckets.push(res.listings);
        extractedListings.push(...res.listings);
        reports.push(res.report);
        for (const s of res.sources) {
          if (!seenSourceUrls.has(s.url)) {
            seenSourceUrls.add(s.url);
            groundedSources.push(s);
          }
        }

        if (!includePropertyFinder) {
          onProgress?.({
            currentPage: i + 1,
            totalPages: totalPortals,
            extractedCount: extractedListings.length,
          });
        }

        if (res.listings.length === 0 && res.inspectedCount > 0) {
          portalNotices.push(
            `${WEBSITE_DOMAINS[siteId].company}: فُحصت ${res.inspectedCount} نتيجة واستُبعد ${res.excludedBrokers} وسيط و ${res.excludedDevelopers} مطور`
          );
        }
      } catch (err) {
        reports.push({
          url: `https://${WEBSITE_DOMAINS[siteId].domain}`,
          company: WEBSITE_DOMAINS[siteId].company,
          status: 'failed',
          message:
            err instanceof Error
              ? err.message
              : 'تعذر البحث في الموقع حالياً — يمكنك استخدام تبويب «تحليل نص أو صفحة» كبديل.',
        });
      }
    }

    if (portalNotices.length > 0) {
      const extraNote = portalNotices.join(' · ');
      warning = warning ? `${warning} — ${extraNote}` : extraNote;
    }
  }

  // Interleave across portals so multi-portal searches don't get truncated by the first portal's volume
  const balancedAdded: PropertyListing[] = [];
  if (portalBuckets.length > 1) {
    let idx = 0;
    while (balancedAdded.length < maxResults) {
      let pushedAny = false;
      for (const bucket of portalBuckets) {
        if (idx < bucket.length && balancedAdded.length < maxResults) {
          balancedAdded.push(bucket[idx]);
          pushedAny = true;
        }
      }
      if (!pushedAny) break;
      idx += 1;
    }
  } else {
    balancedAdded.push(...extractedListings.slice(0, maxResults));
  }

  return {
    added: balancedAdded,
    reports,
    groundedSources,
    warning,
  };
}

/**
 * Mode B: Scrape one or more specific listing URLs directly (Dubizzle, Aqarmap, Property Finder, etc.)
 */
export async function scrapeSpecificUrls(
  urls: string[],
  options?: { excludeBrokers?: boolean; excludeDevelopers?: boolean }
): Promise<Omit<ScrapeResponse, 'skippedDuplicates'>> {
  const cleanUrls = urls
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 10);

  if (cleanUrls.length === 0) {
    throw new Error('يرجى إدخال رابط واحد على الأقل.');
  }

  const excludeBrokers = options?.excludeBrokers !== false;
  const excludeDevelopers = options?.excludeDevelopers !== false;

  const added: PropertyListing[] = [];
  const reports: ScrapeAttemptReport[] = [];
  const groundedSources: Array<{ title: string; url: string }> = [];
  const rejectionNotes: string[] = [];

  for (const rawUrl of cleanUrls) {
    let validatedUrl: URL;
    try {
      validatedUrl = await validatePublicHttpUrl(rawUrl);
    } catch (err) {
      reports.push({
        url: rawUrl,
        company: inferCompanyFromUrl(rawUrl),
        status: 'failed',
        message: err instanceof Error ? err.message : 'رابط غير صالح',
      });
      continue;
    }

    const urlStr = validatedUrl.toString();
    const company = inferCompanyFromUrl(urlStr);
    const fetched = await fetchSafePageContent(urlStr);

    // Direct zero-quota extraction for Property Finder listing or search URLs
    if (fetched.ok && fetched.nextDataRaw && company === 'Property Finder') {
      try {
        const parsed = JSON.parse(fetched.nextDataRaw);
        const pp = parsed?.props?.pageProps;
        const directNode: PfPropertyNode | undefined =
          pp?.propertyResult?.property || pp?.property || pp?.listing?.property;
        if (directNode && directNode.title) {
          const inspection = inspectPfPropertyNode(directNode);
          if ((excludeDevelopers && inspection.isDeveloper) || (excludeBrokers && inspection.isBroker)) {
            rejectionNotes.push(inspection.reason);
            reports.push({
              url: fetched.finalUrl,
              company: 'Property Finder',
              status: 'blocked_or_partial',
              message: `تم رفض الرابط: ${inspection.reason}`,
            });
            continue;
          }
          added.push(
            mapPropertyFinderNodeToListing({ ...directNode, share_url: fetched.finalUrl }, inspection)
          );
          groundedSources.push({ title: directNode.title, url: fetched.finalUrl });
          reports.push({
            url: fetched.finalUrl,
            company: 'Property Finder',
            status: 'extracted',
            message: `تم سحب بيانات الوحدة (${inspection.reason})`,
          });
          continue;
        }
        const rawList = pp?.searchResult?.listings;
        if (Array.isArray(rawList) && rawList.length > 0) {
          const nodes = rawList
            .map((e: { property?: PfPropertyNode }) => e?.property)
            .filter((p): p is PfPropertyNode => Boolean(p && p.title));
          let rejBrokers = 0;
          let rejDevs = 0;
          const items: PropertyListing[] = [];
          for (const node of nodes) {
            const inspection = inspectPfPropertyNode(node);
            if (excludeDevelopers && inspection.isDeveloper) {
              rejDevs += 1;
              continue;
            }
            if (excludeBrokers && inspection.isBroker) {
              rejBrokers += 1;
              continue;
            }
            items.push(mapPropertyFinderNodeToListing(node, inspection));
            if (items.length >= 10) break;
          }
          if (items.length > 0) {
            added.push(...items);
            groundedSources.push({ title: fetched.title || 'Property Finder', url: fetched.finalUrl });
            reports.push({
              url: fetched.finalUrl,
              company: 'Property Finder',
              status: 'extracted',
              message: `تم سحب ${items.length} وحدة (استبعاد ${rejBrokers} وسيط و ${rejDevs} مطور)`,
            });
            continue;
          } else if (rejBrokers > 0 || rejDevs > 0) {
            rejectionNotes.push(`تم استبعاد ${rejBrokers} وسيط و ${rejDevs} مطور من هذا الرابط`);
            reports.push({
              url: fetched.finalUrl,
              company: 'Property Finder',
              status: 'blocked_or_partial',
              message: `تم استبعاد جميع الإعلانات (${rejBrokers} وسيط/شركة و ${rejDevs} مطور)`,
            });
            continue;
          }
        }
      } catch {
        // Fall through to general extraction
      }
    }

    if (fetched.ok && fetched.extractedText && fetched.extractedText.length > 100) {
      if (isGeminiConfigured()) {
        try {
          const ai = getGeminiClient();
          const items = await extractListingsFromTextPayload(ai, fetched.extractedText, {
            company: fetched.company,
            url: fetched.finalUrl,
          });
          if (items.length > 0) {
            const filtered = filterExtractedListings(items, { excludeBrokers, excludeDevelopers });
            if (filtered.accepted.length > 0) {
              added.push(...filtered.accepted);
              groundedSources.push({ title: fetched.title || fetched.company, url: fetched.finalUrl });
              reports.push({
                url: fetched.finalUrl,
                company: fetched.company,
                status: 'extracted',
                message: `تم سحب ${filtered.accepted.length} وحدة${
                  filtered.excludedBrokers + filtered.excludedDevelopers > 0
                    ? ` (استبعاد ${filtered.excludedBrokers} وسيط و ${filtered.excludedDevelopers} مطور)`
                    : ''
                }`,
              });
            } else {
              rejectionNotes.push(...filtered.rejectedReasons);
              reports.push({
                url: fetched.finalUrl,
                company: fetched.company,
                status: 'blocked_or_partial',
                message: `تم رفض الرابط: ${filtered.rejectedReasons[0] || 'تم رصد وسيط أو مطور عقاري'}`,
              });
            }
            continue;
          }
        } catch {
          // Fall through to zero-Gemini local HTML/text parser
        }
      }

      const localItems = fetched.html
        ? extractStructuredListingsFromHtml(fetched.html, {
            company: fetched.company,
            url: fetched.finalUrl,
          })
        : deterministicParseArabicListing(fetched.extractedText, {
            company: fetched.company,
            url: fetched.finalUrl,
          });

      const filtered = filterExtractedListings(localItems, {
        excludeBrokers,
        excludeDevelopers,
      });
      if (filtered.accepted.length > 0) {
        added.push(...filtered.accepted);
        groundedSources.push({ title: fetched.title || fetched.company, url: fetched.finalUrl });
        reports.push({
          url: fetched.finalUrl,
          company: fetched.company,
          status: 'extracted',
          message: `تم السحب والتحليل محلياً (${filtered.accepted.length} وحدة بدون Gemini API)`,
        });
      } else {
        rejectionNotes.push(...filtered.rejectedReasons);
        reports.push({
          url: fetched.finalUrl,
          company: fetched.company,
          status: 'blocked_or_partial',
          message:
            filtered.rejectedReasons[0]
              ? `تم رفض الرابط: ${filtered.rejectedReasons[0]}`
              : 'لم يتم العثور على بيانات وحدة كافية في الصفحة',
        });
      }
      continue;
    }

    // Fallback: try Gemini urlContext only when GEMINI_API_KEY is configured
    if (!isGeminiConfigured()) {
      reports.push({
        url: urlStr,
        company,
        status: 'failed',
        message: `الموقع منع القراءة المباشرة من الخادم (${fetched.error || 'حماية ضد الروبوتات'}). افتح الرابط في متصفحك وانسخ الصفحة أو احفظها HTML ثم أضفها من تبويب «تحليل نص أو صفحة» بدون الحاجة لـ Gemini API.`,
      });
      continue;
    }

    try {
      const ai = getGeminiClient();
      const ctxRes = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `استخرج جميع بيانات العقار المنشور في هذا الرابط بدقة (المنطقة، الاتجاه، التشطيب، العدادات، الاسانسير، الجراج، الدور، الغرف، الحمامات، المساحة، السعر، توكيل البيع، اسم المالك، رقم التواصل، الملاحظات، وهل المعلن مالك أم وسيط/سمسار أم مطور عقاري): ${urlStr}`,
          config: {
            tools: [{ urlContext: {} }],
          },
        })
      );

      const ctxText = (ctxRes.text ?? '').trim();
      if (ctxText.length > 60) {
        const items = await extractListingsFromTextPayload(ai, ctxText, {
          company,
          url: urlStr,
        });
        if (items.length > 0) {
          const filtered = filterExtractedListings(items, { excludeBrokers, excludeDevelopers });
          if (filtered.accepted.length > 0) {
            added.push(...filtered.accepted);
            groundedSources.push({ title: company, url: urlStr });
            reports.push({
              url: urlStr,
              company,
              status: 'blocked_or_partial',
              message: `تم الاستخلاص عبر قراءة سياق الرابط (${fetched.error || 'حماية الموقع'})`,
            });
          } else {
            rejectionNotes.push(...filtered.rejectedReasons);
            reports.push({
              url: urlStr,
              company,
              status: 'blocked_or_partial',
              message: `تم رفض الرابط: ${filtered.rejectedReasons[0] || 'تم رصد وسيط أو مطور عقاري'}`,
            });
          }
          continue;
        }
      }

      reports.push({
        url: urlStr,
        company,
        status: 'failed',
        message: `الموقع منع القراءة الآلية (${fetched.error || 'حماية ضد الروبوتات'}). يمكنك نسخ نص الإعلان ولصقه في تبويب «تحليل نص أو صفحة».`,
      });
    } catch (err) {
      reports.push({
        url: urlStr,
        company,
        status: 'failed',
        message: err instanceof Error ? err.message : 'تعذر قراءة الرابط',
      });
    }
  }

  const warning =
    added.length === 0 && rejectionNotes.length > 0
      ? `تم استبعاد الروابط لوجود مؤشرات وسيط أو مطور عقاري: ${rejectionNotes[0]}`
      : undefined;

  return { added, reports, groundedSources, warning };
}

/**
 * Mode C: Parse raw Arabic/English ad text or saved HTML page (from Dubizzle, Aqarmap, Facebook, WhatsApp)
 * Works 100% locally without Gemini API, or optionally uses Gemini when configured for plain single-ad text.
 */
export async function parseRawListingText(params: {
  rawText: string;
  sourceCompany?: string;
  sourceUrl?: string;
  excludeBrokers?: boolean;
  excludeDevelopers?: boolean;
}): Promise<{ listings: PropertyListing[]; warning?: string }> {
  const text = params.rawText.trim();
  if (!text || text.length < 15) {
    throw new Error('يرجى إدخال نص الإعلان أو محتوى الصفحة بالكامل.');
  }

  const excludeBrokers = params.excludeBrokers !== false;
  const excludeDevelopers = params.excludeDevelopers !== false;

  const company = inferCompanyFromUrl(
    params.sourceUrl || '',
    params.sourceCompany || 'استيراد نص / صفحة'
  );
  const url = params.sourceUrl?.trim() || 'غير محدد';

  if (url !== 'غير محدد') {
    await validatePublicHttpUrl(url);
  }

  const isHtml = looksLikeHtmlInput(text);

  // Run deterministic inspection on plain text so we don't lose cues
  const rawTextCheck = !isHtml
    ? inspectBrokerAndDeveloper({
        description: text,
        company,
      })
    : null;

  let parsedListings: PropertyListing[];
  let quotaWarning: string | undefined;

  if (isHtml || !isGeminiConfigured()) {
    parsedListings = isHtml
      ? extractStructuredListingsFromHtml(text, { company, url })
      : deterministicParseArabicListing(text, { company, url });
  } else {
    try {
      const ai = getGeminiClient();
      parsedListings = await extractListingsFromTextPayload(ai, text.slice(0, 20000), {
        company,
        url,
      });
    } catch {
      parsedListings = deterministicParseArabicListing(text, { company, url });
    }
  }

  // Enrich single-ad result with rawTextCheck when full text revealed developer/broker/owner cues
  const enriched = parsedListings.map((item) => {
    if (
      rawTextCheck &&
      parsedListings.length === 1 &&
      (rawTextCheck.isDeveloper ||
        rawTextCheck.isBroker ||
        (item.publisherStatus === 'unknown' && rawTextCheck.status !== 'unknown'))
    ) {
      return {
        ...item,
        publisherStatus: rawTextCheck.status,
        verificationReason: rawTextCheck.reason,
      };
    }
    return item;
  });

  const filtered = filterExtractedListings(enriched, { excludeBrokers, excludeDevelopers });

  if (
    filtered.accepted.length === 0 &&
    (filtered.excludedBrokers > 0 || filtered.excludedDevelopers > 0)
  ) {
    const rejectWarning = `تم رفض الإعلان لأن الفحص رصد أنه ${
      filtered.excludedDevelopers > 0 ? 'من مطور عقاري / طرح أولي' : 'من وسيط أو شركة عقارية'
    }: ${filtered.rejectedReasons[0] || ''}`.trim();
    return {
      listings: [],
      warning: quotaWarning ? `${rejectWarning} (${quotaWarning})` : rejectWarning,
    };
  }

  const filterNote =
    filtered.excludedBrokers > 0 || filtered.excludedDevelopers > 0
      ? `تم استبعاد ${filtered.excludedBrokers} إعلان وسيط و ${filtered.excludedDevelopers} إعلان مطور.`
      : undefined;

  const warnings = [filterNote, quotaWarning].filter(Boolean);
  return {
    listings: filtered.accepted,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
  };
}

function canonicalizeShoroukNeighborhood(rawArea: string): string {
  const s = (rawArea || '').trim();
  if (!s || s === 'غير محدد') return 'مدينة الشروق (عام)';

  const rules: Array<[RegExp, string]> = [
    [/البروج|al[\s-]*burouj/i, 'كمبوند البروج'],
    [/سوديك|sodic/i, 'سوديك إيست'],
    [/الباتيو\s*5|patio\s*5/i, 'الباتيو 5 إيست'],
    [/الباتيو\s*كازا|patio\s*casa/i, 'الباتيو كازا'],
    [/الباتيو\s*برايم|patio\s*prime/i, 'الباتيو برايم'],
    [/الباتيو|el\s*patio|patio/i, 'كمبوند الباتيو'],
    [/وصال|wesal/i, 'مدينة وصال'],
    [/الشروق\s*2000/i, 'كمبوند الشروق 2000'],
    [/مايان/i, 'مايان الشروق'],
    [/كليوباترا/i, 'كليوباترا بالاس'],
    [/جرين\s*فالي|green\s*valley/i, 'جرين فالي'],
    [/لايف\s*بارك/i, 'لايف بارك الشروق'],
    [/بانوراما/i, 'بانوراما الشروق'],
    [/دار\s*مصر/i, 'دار مصر الشروق'],
    [/سكن\s*مصر/i, 'سكن مصر الشروق'],
    [/جنة/i, 'جنة الشروق'],
    [/[إا]سكان\s*الشباب/i, 'إسكان الشباب'],
    [/المستثمر\s*الصغير/i, 'المستثمر الصغير'],
    [/حي\s*النادي|حى\s*النادى/i, 'حي النادي'],
    [/حي\s*النخيل|حى\s*النخيل/i, 'حي النخيل'],
    [/الحي\s*الأول|الحى\s*الاول|المنطقة\s*الأولى|حي\s*الأوركيد/i, 'الحي الأول'],
    [/الحي\s*الثاني|الحى\s*الثانى|المنطقة\s*الثانية/i, 'الحي الثاني'],
    [/الحي\s*الثالث|الحى\s*الثالث|المنطقة\s*الثالثة/i, 'الحي الثالث'],
    [/الحي\s*الرابع|الحى\s*الرابع|المنطقة\s*الرابعة/i, 'الحي الرابع'],
    [/الحي\s*الخامس|الحى\s*الخامس|المنطقة\s*الخامسة/i, 'الحي الخامس'],
    [/الحي\s*السادس|الحى\s*السادس|المنطقة\s*السادسة/i, 'الحي السادس'],
    [/الحي\s*السابع|الحى\s*السابع|المنطقة\s*السابعة/i, 'الحي السابع'],
    [/الحي\s*الثامن|الحى\s*الثامن|المنطقة\s*الثامنة/i, 'الحي الثامن'],
    [/الحي\s*التاسع|الحى\s*التاسع|المنطقة\s*التاسعة/i, 'الحي التاسع'],
    [/جولف\s*سيتي|golf/i, 'جولف سيتي'],
    [/المنتزه/i, 'المنتزه - الشروق'],
    [/المستقبل/i, 'المستقبل - الشروق'],
    [/المركز\s*الطبي/i, 'المركز الطبي - الشروق'],
    [/هليوبوليس\s*الجديدة|new\s*heliopolis/i, 'هليوبوليس الجديدة'],
  ];

  for (const [pattern, label] of rules) {
    if (pattern.test(s)) return label;
  }
  if (/^(?:مدينة\s*)?الشروق$/i.test(s)) return 'مدينة الشروق (عام)';
  return s.replace(/\s*-\s*الشروق$/i, '').trim() || 'مدينة الشروق (عام)';
}

interface AqarmapLiveGuideCache {
  highlights: AqarmapPriceGuideItem[];
  totalListingsHint?: string;
  fetchedAt: number;
}

let aqarmapGuideCache: AqarmapLiveGuideCache | null = null;

async function fetchAqarmapLiveGuide(): Promise<AqarmapLiveGuideCache> {
  const highlights: AqarmapPriceGuideItem[] = [];
  let totalListingsHint: string | undefined;

  const queries = [
    'site:aqarmap.com.eg "سعر المتر" "الشروق"',
    'site:aqarmap.com.eg "عدد العقارات" "الشروق"',
  ];

  const seenUrls = new Set<string>();
  const hitsList = await Promise.all(
    queries.map((q) => fetchStartpageResultsPage(q, 1).catch(() => [] as StartpageHit[]))
  );

  for (const hits of hitsList) {
    for (const hit of hits) {
      if (seenUrls.has(hit.url)) continue;
      seenUrls.add(hit.url);

      const text = `${hit.title} — ${hit.snippet}`.replace(/[\u0660-\u0669]/g, (d) =>
        String(d.charCodeAt(0) - 0x0660)
      );

      if (!totalListingsHint) {
        const countMatch = text.match(/عدد\s+العقارات[^\d]{0,40}([\d,]{3,6})\s*(?:إعلان|اعلان|عقار|وحدة)/i);
        if (countMatch?.[1]) {
          totalListingsHint = `${countMatch[1]} إعلان سكني وتجاري في الشروق (عقارماب)`;
        }
      }

      const ppmMatch = text.match(
        /(?:متوسط\s*)?سعر\s*المتر[^\d]{0,45}([\d,]{4,7})\s*(?:جنيه|ج\.م)/i
      );
      if (ppmMatch?.[1]) {
        const areaMatch = text.match(
          /(?:في|بـ|لـ)?\s*((?:الحي\s+[^\s،.]+(?:\s+[^\s،.]+)?|المنطقة\s+[^\s،.]+(?:\s*-\s*[^\s،.]+)?|كمبوند\s+[^\s،.]+|البروج|سوديك\s+إيست|إسكان\s+الشباب|مدينة\s+الشروق|الشروق))/i
        );
        const category = /تجاري|محلات|محل/i.test(text)
          ? 'تجاري'
          : /فيلات|فيلا/i.test(text)
          ? 'فيلات'
          : 'شقق وسكني';

        highlights.push({
          areaName: areaMatch?.[1]?.trim() || hit.title.slice(0, 48),
          pricePerMeter: `${ppmMatch[1]} ج.م/م²`,
          category,
          summary: hit.snippet.slice(0, 180),
          sourceUrl: hit.url,
        });
      } else if (/أسعار\s*العقارات|دليل\s*الأسعار|مدينة\s*الشروق/i.test(text) && highlights.length < 6) {
        highlights.push({
          areaName: hit.title.replace(/\s*\|\s*عقارماب.*$/i, '').slice(0, 56),
          pricePerMeter: 'مرجع عقارماب',
          category: /تجاري/i.test(text) ? 'سكني وتجاري' : 'سكني',
          summary: hit.snippet.slice(0, 180),
          sourceUrl: hit.url,
        });
      }
    }
  }

  return {
    highlights: highlights.slice(0, 10),
    totalListingsHint,
    fetchedAt: Date.now(),
  };
}

export async function buildPriceGuideResponse(
  listings: PropertyListing[],
  refresh = false
): Promise<PriceGuideResponse> {
  const buckets = new Map<
    string,
    {
      count: number;
      ppms: number[];
      prices: number[];
      areas: number[];
    }
  >();

  let overallPpmSum = 0;
  let overallPpmCount = 0;

  for (const item of listings) {
    const price = parseNumericPriceEgp(item['السعر النهائي']);
    const area = parseNumericAreaSqm(item.المساحة);
    if (!price || !area || area <= 0) continue;

    const ppm = Math.round(price / area);
    if (ppm < 3000 || ppm > 300000) continue;

    const key = canonicalizeShoroukNeighborhood(item.المنطقة);
    const bucket = buckets.get(key) || { count: 0, ppms: [], prices: [], areas: [] };
    bucket.count += 1;
    bucket.ppms.push(ppm);
    bucket.prices.push(price);
    bucket.areas.push(area);
    buckets.set(key, bucket);

    overallPpmSum += ppm;
    overallPpmCount += 1;
  }

  const neighborhoodStats: NeighborhoodPriceStat[] = Array.from(buckets.entries())
    .map(([neighborhood, b]) => ({
      neighborhood,
      count: b.count,
      avgPricePerMeter: Math.round(b.ppms.reduce((a, c) => a + c, 0) / b.ppms.length),
      minPricePerMeter: Math.min(...b.ppms),
      maxPricePerMeter: Math.max(...b.ppms),
      avgPrice: Math.round(b.prices.reduce((a, c) => a + c, 0) / b.prices.length),
      avgArea: Math.round(b.areas.reduce((a, c) => a + c, 0) / b.areas.length),
    }))
    .sort((a, b) => b.count - a.count || b.avgPricePerMeter - a.avgPricePerMeter);

  const cacheExpired =
    !aqarmapGuideCache || Date.now() - aqarmapGuideCache.fetchedAt > 6 * 60 * 60 * 1000;

  if (refresh || cacheExpired) {
    try {
      const live = await Promise.race([
        fetchAqarmapLiveGuide(),
        new Promise<AqarmapLiveGuideCache>((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), 10000)
        ),
      ]);
      if (live.highlights.length > 0 || !aqarmapGuideCache) {
        aqarmapGuideCache = live;
      }
    } catch {
      // Keep existing cache or fallback gracefully to local neighborhood statistics
    }
  }

  return {
    totalListingsCount: listings.length,
    analyzedListingsCount: overallPpmCount,
    overallAvgPricePerMeter:
      overallPpmCount > 0 ? Math.round(overallPpmSum / overallPpmCount) : 0,
    neighborhoodStats,
    aqarmapHighlights: aqarmapGuideCache?.highlights || [],
    aqarmapTotalListingsHint: aqarmapGuideCache?.totalListingsHint,
    updatedAt: new Date(aqarmapGuideCache?.fetchedAt || Date.now()).toISOString(),
  };
}

