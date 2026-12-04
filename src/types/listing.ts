export type TriState = 'نعم' | 'لا' | 'غير محدد';

export type ListingCategory = 'من المالك' | 'ريسيل' | 'غير محدد';

export type PublisherStatus =
  | 'owner_verified'
  | 'resale_verified'
  | 'broker'
  | 'developer'
  | 'unknown';

export interface PropertyListing {
  id: string;
  المنطقة: string;
  الاتجاه: string;
  'نوع التشطيب': string;
  'عداد مياه': TriState;
  'عداد كهرباء': TriState;
  'عداد غاز': TriState;
  اسانسير: TriState;
  جراج: TriState;
  الدور: string;
  'عدد الغرف': string;
  'عدد الحمامات': string;
  المساحة: string;
  'السعر النهائي': string;
  'توكيل بيع': TriState;
  'اسم المالك': string;
  'رقم التواصل': string;
  'معلومات السيلز والعمولة': string;
  ملحوظات: string;
  'تاريخ التجميع': string;
  // Internal metadata used for filtering, verification & deduplication
  sourceCompany: string;
  sourceUrl: string;
  sellerType: ListingCategory;
  gardenArea?: string;
  publisherStatus?: PublisherStatus;
  verificationReason?: string;
  paymentPlan?: string;
  pricePerMeter?: string;
  whatsappUrl?: string;
  isVerifiedListing?: boolean;
  unitCategory?: string;
  salesClassification?: 'owner' | 'broker' | '';
  doneBySales?: string;
  doneAt?: string;
}

export const LISTING_COLUMNS: Array<{
  key: keyof PropertyListing;
  label: string;
  numeric?: boolean;
  triState?: boolean;
  editable?: boolean;
  widthClass: string;
}> = [
  { key: 'المنطقة', label: 'المنطقة', editable: true, widthClass: 'min-w-[160px]' },
  { key: 'الاتجاه', label: 'الاتجاه', editable: true, widthClass: 'min-w-[110px]' },
  { key: 'نوع التشطيب', label: 'نوع التشطيب', editable: true, widthClass: 'min-w-[130px]' },
  { key: 'عداد مياه', label: 'عداد مياه', triState: true, editable: true, widthClass: 'min-w-[96px]' },
  { key: 'عداد كهرباء', label: 'عداد كهرباء', triState: true, editable: true, widthClass: 'min-w-[104px]' },
  { key: 'عداد غاز', label: 'عداد غاز', triState: true, editable: true, widthClass: 'min-w-[96px]' },
  { key: 'اسانسير', label: 'اسانسير', triState: true, editable: true, widthClass: 'min-w-[90px]' },
  { key: 'جراج', label: 'جراج', triState: true, editable: true, widthClass: 'min-w-[85px]' },
  { key: 'الدور', label: 'الدور', editable: true, widthClass: 'min-w-[120px]' },
  { key: 'عدد الغرف', label: 'عدد الغرف', numeric: true, editable: true, widthClass: 'min-w-[90px]' },
  { key: 'عدد الحمامات', label: 'عدد الحمامات', numeric: true, editable: true, widthClass: 'min-w-[98px]' },
  { key: 'المساحة', label: 'المساحة', numeric: true, editable: true, widthClass: 'min-w-[105px]' },
  { key: 'السعر النهائي', label: 'السعر النهائي', numeric: true, editable: true, widthClass: 'min-w-[140px]' },
  { key: 'توكيل بيع', label: 'توكيل بيع', triState: true, editable: true, widthClass: 'min-w-[96px]' },
  { key: 'اسم المالك', label: 'اسم المالك', editable: true, widthClass: 'min-w-[140px]' },
  { key: 'رقم التواصل', label: 'رقم التواصل', numeric: true, editable: true, widthClass: 'min-w-[135px]' },
  { key: 'معلومات السيلز والعمولة', label: 'معلومات السيلز والعمولة', editable: true, widthClass: 'min-w-[200px]' },
  { key: 'ملحوظات', label: 'ملحوظات', editable: true, widthClass: 'min-w-[340px]' },
  { key: 'تاريخ التجميع', label: 'تاريخ التجميع', numeric: true, editable: false, widthClass: 'min-w-[115px]' },
];

export type TargetWebsiteId =
  | 'dubizzle'
  | 'aqarmap'
  | 'propertyfinder'
  | 'bayut'
  | 'nawy'
  | 'opensooq'
  | 'mourjan'
  | 'facebook'
  | 'olx'
  | 'all';

export type TargetCityId = 'all' | 'shorouk' | 'madinaty' | 'new_heliopolis';

export interface ScrapeSearchRequest {
  websites: TargetWebsiteId[];
  city?: TargetCityId;
  sellerFilter: 'all' | 'owner' | 'resale';
  district: string;
  unitType: string;
  maxResults: number;
  maxPages?: number;
  startPage?: number;
  customQuery?: string;
  excludeBrokers?: boolean;
  excludeDevelopers?: boolean;
  verifiedOnly?: boolean;
}

export interface ScrapeUrlRequest {
  urls: string[];
  excludeBrokers?: boolean;
  excludeDevelopers?: boolean;
}

export interface ScrapeTextRequest {
  rawText: string;
  sourceCompany?: string;
  sourceUrl?: string;
  excludeBrokers?: boolean;
  excludeDevelopers?: boolean;
}

export interface ScrapeAttemptReport {
  url: string;
  company: string;
  status: 'extracted' | 'blocked_or_partial' | 'failed';
  message?: string;
}

export interface ScrapeResponse {
  added: PropertyListing[];
  skippedDuplicates: number;
  reports: ScrapeAttemptReport[];
  groundedSources: Array<{ title: string; url: string }>;
  warning?: string;
  excludedBrokers?: number;
  excludedDevelopers?: number;
  totalInspected?: number;
}

export interface NeighborhoodPriceStat {
  neighborhood: string;
  count: number;
  avgPricePerMeter: number;
  minPricePerMeter: number;
  maxPricePerMeter: number;
  avgPrice: number;
  avgArea: number;
}

export interface AqarmapPriceGuideItem {
  areaName: string;
  pricePerMeter: string;
  category: string;
  summary: string;
  sourceUrl: string;
}

export interface PriceGuideResponse {
  totalListingsCount: number;
  analyzedListingsCount: number;
  overallAvgPricePerMeter: number;
  neighborhoodStats: NeighborhoodPriceStat[];
  aqarmapHighlights: AqarmapPriceGuideItem[];
  aqarmapTotalListingsHint?: string;
  updatedAt: string;
}

export interface ScrapeScheduleConfig {
  enabled: boolean;
  intervalMinutes: number;
  websites: TargetWebsiteId[];
  city?: TargetCityId;
  sellerFilter: 'all' | 'owner' | 'resale';
  district: string;
  unitType: string;
  excludeBrokers: boolean;
  excludeDevelopers: boolean;
  verifiedOnly: boolean;
}

export interface ScrapeScheduleState {
  config: ScrapeScheduleConfig;
  isRunning: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastAddedCount: number;
  lastSkippedDuplicates: number;
  totalAutoAdded: number;
  lastError: string | null;
}

export interface SheetsSyncConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  autoSyncEnabled: boolean;
  syncedListingIds: string[];
  ownerSyncedIds: string[];
  brokerSyncedIds: string[];
  doneSyncedIds: string[];
  lastSyncedAt: string | null;
  salesFormUrls: Record<string, string>;
}

