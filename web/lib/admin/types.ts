export type Role = "owner" | "admin";

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: "active" | "inactive";
  lastLogin?: string;
  password?: string;
};

export type StoreStatus = {
  isOpen: boolean;
  manualOverride: "none" | "force_open" | "force_closed";
  overrideUntil?: string;
  overrideReason?: string;
  statusNote?: string;
  nextOpenText?: string;
  updatedAt: string;
};

export type StatusLogEntry = {
  id: string;
  timestamp: string;
  actorName: string;
  action: string;
  note?: string;
};

export type StoreHour = {
  dayOfWeek: number; // 0 = Minggu, 1 = Senin, ...
  dayName: string;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
};

export type StoreClosure = {
  date: string; // YYYY-MM-DD
  reason: string;
};

export type MenuCategoryType = "Makanan" | "Mie Ayam" | "Topping/Tambahan" | "Minuman";

export type MenuItem = {
  id: number;
  name: string;
  category: MenuCategoryType;
  description?: string;
  price: number;
  isAvailable: boolean;
  aliases: string[];
  imageUrl?: string;
  order: number;
};

export type OrderItem = {
  menuItemId: number | null;
  name: string;
  qty: number;
  price: number;
  note?: string;
  confidence?: number;
};

export type Order = {
  id: string;
  orderNumber: string;
  createdAt: string;
  items: OrderItem[];
  total: number;
  source: "foto" | "manual";
  status: "terkonfirmasi" | "dibatalkan";
  createdBy: string;
  notes?: string;
  photoUrl?: string;
};

export type ExtractionItem = {
  name: string;              // nama menu hasil pencocokan (atau teks mentah bila tak cocok)
  rawText?: string;          // teks mentah baris OCR (mis. "1 MA")
  menuCode?: string | null;  // kode menu resmi (MA/MP/MB/MK/es teh/...)
  qty: number;
  price?: number;
  subtotal?: number;
  paymentMethod?: string;
  note?: string;
  confidence: number;        // 0..1
  matched?: boolean;
  menuItemId: number | null; // null = tidak ada di menu
  rowIndex?: number;
  bbox?: number[];
  qtyBbox?: number[] | null;
  itemBbox?: number[];
  predictedQty?: number;
  predictedItem?: string;
  predictedMenuCode?: string | null;
  qtyConfidence?: number | null;
  itemConfidence?: number | null;
  assistedByGemini?: boolean;
};

export type ExtractionResult = {
  items: ExtractionItem[];
  needsReview: boolean;
  engineUsed?: string;
  rawText?: string;
  totalTunai?: number;
  totalQris?: number;
  grandTotal?: number;
  summary?: string;
  receiptDate?: string;
  extractionId?: string;
  sourcePhotoHash?: string;
  geminiFallbackUsed?: boolean;
  geminiFallbackReason?: string | null;
  geminiQuotaRemaining?: number | null;
  geminiDailyLimit?: number | null;
  geminiCached?: boolean;
};

export type FeedbackSampleStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "archived_out_of_scope"
  | "trained";

export type FeedbackSample = {
  sample_id: string;
  extraction_id: string;
  source_photo_hash: string;
  row_index: number | null;
  created_at: string;
  updated_at: string;
  kind: "qty" | "item" | "unknown_candidate" | string;
  predicted_label: string;
  predicted_conf: number;
  corrected_label: string;
  in_14_classes: boolean;
  crop_path: string;
  status: FeedbackSampleStatus;
  rejection_reason?: string | null;
  model_version?: string | null;
  notes?: string | null;
};

export type FeedbackStagingSummary = {
  pending: number;
  approved: number;
  rejected: number;
  archived_out_of_scope: number;
  trained: number;
  total: number;
  approved_trainable: number;
  unique_photos_approved: number;
  retrain_threshold: number;
  ready_to_retrain: boolean;
};

export type FeedbackCorrectionPayload = {
  action_type: "corrected" | "deleted_noise";
  row_index: number;
  bbox?: number[];
  qty_bbox?: number[] | null;
  item_bbox?: number[];
  predicted_qty?: number;
  predicted_item?: string;
  predicted_menu_code?: string | null;
  ocr_confidence?: number;
  qty_confidence?: number | null;
  item_confidence?: number | null;
  corrected_qty?: number;
  corrected_menu_code?: string | null;
  corrected_menu_name?: string;
  notes?: string;
};

export type JobStatus = "diproses" | "perlu_review" | "terkonfirmasi" | "gagal";

export type ExtractionJob = {
  id: string;
  createdAt: string;
  status: JobStatus;
  photoUrl: string;
  result?: ExtractionResult;
  errorMessage?: string;
};

export type ChatLog = {
  id: string;
  timestamp: string;
  customerPhone: string;
  customerMessage: string;
  botReply: string;
  storeStatusAtTime: "buka" | "tutup";
};

export type Faq = {
  id: string;
  question: string;
  answer: string;
  isActive: boolean;
};

export type AutoReplyTemplate = {
  message: string;
  cooldownMinutes: number;
};

export type GalleryItem = {
  id: string;
  url: string;
  alt: string;
  order: number;
};

export type Testimonial = {
  id: string;
  name: string;
  content: string;
  rating?: number;
  origin?: string;
};

export type SitePerkItem = {
  title: string;
  description: string;
};

export type SiteContent = {
  storeName: string;
  tagline: string;
  description: string;
  story: string;
  establishedYear: number;
  highlights: string[];
  whatsapp: string;
  instagram: string;
  address: string;
  mapsUrl: string;
  mapsEmbedUrl: string;
  gallery: GalleryItem[];
  testimonials: Testimonial[];
  // Extended Company Profile customization fields
  themeAccent?: string;
  logoUrl?: string;
  heroTitleLine1?: string;
  heroTitleLine2?: string;
  heroImageUrl?: string;
  heroRatingScore?: string;
  heroRatingCount?: string;
  heroHoursLabel?: string;
  heroCtaMenu?: string;
  heroCtaWa?: string;
  storyImages?: string[];
  perksHeading?: string;
  perksSubheading?: string;
  perkItems?: SitePerkItem[];
  menuHeading?: string;
  menuSubheading?: string;
  igHighlightUrl?: string;
  orderWaTitle?: string;
  orderWaDesc?: string;
  orderGfTitle?: string;
  orderGfDesc?: string;
  gofoodUrl?: string;
  tiktok?: string;
  tiktokUrl?: string;
  openDaysLabel?: string;
  openHoursLabel?: string;
  closedDayLabel?: string;
  serviceTags?: string[];
};

export type SessionUser = {
  avatarUrl?: string;
  uid: string;
  name: string;
  email: string;
  role: Role;
  exp: number;
};

export type RecommendationPriority = "tinggi" | "sedang" | "rendah" | string;

export type BusinessRecommendationItem = {
  id: string;
  kategori: string;
  prioritas: RecommendationPriority;
  judul: string;
  deskripsi: string;
  dampak: string;
  rekomendasi: string[];
  metrik: Record<string, string | number | null | undefined>;
};

export type BusinessRecommendationResponse = {
  status: string;
  message: string;
  metadata: {
    periode_hari: number;
    jumlah_insight: number;
    generated_at: string;
  };
  data: BusinessRecommendationItem[];
};

