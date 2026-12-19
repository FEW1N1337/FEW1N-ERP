export type CurrencyCode = 'TRY' | 'USD' | 'EUR';

export interface Branch {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  type: 'sube' | 'depo' | 'magaza' | 'atolye';
  city: string;
  manager?: string;
  phone?: string;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Contact {
  id: string;
  ownerId: string;
  code: string;
  title: string;
  contactType: 'musteri' | 'tedarikci' | 'her_ikisi';
  taxOffice?: string;
  taxNumber?: string;
  phone?: string;
  email?: string;
  city?: string;
  address?: string;
  riskLimit: number;
  balance: number; // + Müşteri Borcu (Alacağımız), - Tedarikçi Alacağı (Borcumuz)
  currency: CurrencyCode;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Product {
  id: string;
  ownerId: string;
  code: string;
  barcode: string;
  name: string;
  category: string;
  unit: 'Adet' | 'Kg' | 'Koli' | 'Paket' | 'Metre' | 'Saat' | 'Hizmet';
  vatRate: 0 | 1 | 10 | 20;
  buyPrice: number;
  sellPrice: number;
  stockQty: number;
  criticalQty: number;
  warehouseCode: string;
  itemType: 'ticari_mal' | 'hammadde' | 'mamul' | 'hizmet';
  createdAt: number;
  updatedAt: number;
}

export interface DocumentLineItem {
  productId: string;
  code: string;
  name: string;
  qty: number;
  unit: string;
  unitPrice: number;
  vatRate: number;
  discountRate: number;
  lineTotal: number;
}

export type DocType =
  | 'teklif'
  | 'alinan_siparis'
  | 'verilen_siparis'
  | 'satis_fatura'
  | 'alis_fatura'
  | 'pos_satis'
  | 'irsaliye';

export interface CommercialDocument {
  id: string;
  ownerId: string;
  docNo: string;
  docType: DocType;
  docDate: string;
  dueDate?: string;
  contactId?: string;
  contactTitle: string;
  warehouseCode: string;
  paymentMethod: 'acik_hesap' | 'nakit' | 'kredi_karti' | 'havale_eft';
  status: 'bekliyor' | 'onaylandi' | 'faturalandi' | 'odendi' | 'iptal';
  sourceDocNo?: string;
  itemsJson: string;
  subTotal: number;
  vatTotal: number;
  discountTotal: number;
  grandTotal: number;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceAccount {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  accountType: 'kasa' | 'banka' | 'pos_hesabi';
  currency: CurrencyCode;
  iban?: string;
  branchCode: string;
  balance: number;
  createdAt: number;
  updatedAt: number;
}

export interface FinanceTransaction {
  id: string;
  ownerId: string;
  voucherNo: string;
  txType: 'tahsilat' | 'tediye' | 'alinan_cek' | 'verilen_cek' | 'senet' | 'masraf';
  direction: 'giris' | 'cikis';
  txDate: string;
  dueDate: string;
  accountId?: string;
  accountName: string;
  contactId?: string;
  contactTitle?: string;
  expenseCategory?: string;
  amount: number;
  currency: CurrencyCode;
  status: 'tamamlandi' | 'portfoyde' | 'tahsil_edildi' | 'odendi' | 'cirolandi' | 'karsiliksiz';
  serialNo?: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export interface BomOrPartItem {
  productId: string;
  code: string;
  name: string;
  qty: number;
  unitCost: number;
}

export interface OperationRecord {
  id: string;
  ownerId: string;
  opNo: string;
  opKind: 'teknik_servis' | 'uretim_recetesi' | 'uretim_emri';
  title: string;
  contactTitle?: string;
  serialOrProductCode: string;
  status: 'acik' | 'islemde' | 'parca_bekliyor' | 'tamamlandi' | 'teslim_edildi';
  priority: 'normal' | 'yuksek' | 'acil';
  assignedStaff?: string;
  branchCode: string;
  componentsJson: string;
  estimatedCost: number;
  serviceFee: number;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Employee {
  id: string;
  ownerId: string;
  code: string;
  fullName: string;
  department: string;
  roleTitle: string;
  branchCode: string;
  phone?: string;
  email?: string;
  monthlySalary: number;
  startDate: string;
  status: 'aktif' | 'izinli' | 'ayrildi';
  createdAt: number;
  updatedAt: number;
}

export type ScreenKey =
  | 'DASHBOARD'
  | 'CONTACTS'
  | 'PRODUCTS'
  | 'INVOICES'
  | 'DOC_EDITOR'
  | 'ORDERS_QUOTES'
  | 'POS'
  | 'FINANCE'
  | 'CHECKS'
  | 'OPERATIONS'
  | 'HR_BRANCHES'
  | 'REPORTS';

export interface WorkspaceTab {
  id: string;
  screenKey: ScreenKey;
  code: string;
  title: string;
  closable: boolean;
  payload?: {
    initialDocType?: DocType;
    sourceDoc?: CommercialDocument;
  };
}

export interface ScreenDefinition {
  screenKey: ScreenKey;
  code: string;
  title: string;
  group: string;
  keywords: string;
  defaultDocType?: DocType;
}

export const SCREEN_CATALOG: ScreenDefinition[] = [
  { screenKey: 'DASHBOARD', code: 'GNL100', title: 'Yönetim Özeti & Raporlar', group: 'Genel', keywords: 'dashboard özet rapor mutabakat analiz' },
  { screenKey: 'REPORTS', code: 'RPR100', title: 'Mali Tablolar, KDV & Mizan', group: 'Genel', keywords: 'rapor kdv mizan gelir tablosu kar zarar yaşlandırma babs mutabakat muhasebe rpr' },
  { screenKey: 'CONTACTS', code: 'SCF100', title: 'Cari Hesap Kartları', group: 'Ticari', keywords: 'cari müşteri tedarikçi bakiye ekstre tahsilat scf' },
  { screenKey: 'PRODUCTS', code: 'STK100', title: 'Stok & Depo Kartları', group: 'Ticari', keywords: 'stok ürün barkod depo envanter fiyat karteks transfer stk' },
  { screenKey: 'INVOICES', code: 'FAT100', title: 'Faturalar & İrsaliyeler', group: 'Ticari', keywords: 'fatura satış alış irsaliye efatura earşiv fat' },
  { screenKey: 'DOC_EDITOR', code: 'FAT201', title: 'Yeni Satış Faturası', group: 'Ticari', keywords: 'yeni satış faturası kes fat201', defaultDocType: 'satis_fatura' },
  { screenKey: 'DOC_EDITOR', code: 'FAT202', title: 'Yeni Alış Faturası', group: 'Ticari', keywords: 'yeni alış faturası giriş fat202', defaultDocType: 'alis_fatura' },
  { screenKey: 'ORDERS_QUOTES', code: 'SIP100', title: 'Teklif & Sipariş Yönetimi', group: 'Ticari', keywords: 'teklif sipariş alınan verilen dönüştür sip' },
  { screenKey: 'POS', code: 'POS100', title: 'Hızlı Satış (Perakende POS)', group: 'Perakende', keywords: 'pos hızlı satış barkod kasa perakende market' },
  { screenKey: 'FINANCE', code: 'KSA100', title: 'Kasa, Banka, Virman & Masraf', group: 'Finans', keywords: 'kasa banka virman transfer döviz tahsilat tediye masraf iban finans' },
  { screenKey: 'CHECKS', code: 'CEK100', title: 'Çek / Senet & Vade Takibi', group: 'Finans', keywords: 'çek senet vade portföy ciro tahsil' },
  { screenKey: 'OPERATIONS', code: 'SRV100', title: 'Teknik Servis & Üretim (BOM)', group: 'Operasyon', keywords: 'teknik servis iş emri arıza üretim reçete bom imalat' },
  { screenKey: 'HR_BRANCHES', code: 'IKP100', title: 'Personel, İK & Şube/Depo', group: 'Kurumsal', keywords: 'personel maaş ik şube depo mağaza organizasyon' },
];

export function formatCurrency(amount: number, currency: CurrencyCode = 'TRY'): string {
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₺';
  const formatted = new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
  return `${symbol}${formatted}`;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCsv = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCsv).join(';'), ...rows.map((r) => r.map(escapeCsv).join(';'))].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/* ============ İnsan Okunur Türkçe Etiket Yardımcıları ============ */
const DOC_TYPE_TR: Record<string, string> = {
  teklif: 'Teklif',
  alinan_siparis: 'Müşteri Siparişi',
  verilen_siparis: 'Tedarikçi Siparişi',
  satis_fatura: 'Satış Faturası',
  alis_fatura: 'Alış Faturası',
  pos_satis: 'POS Satış',
  irsaliye: 'Sevk İrsaliyesi',
};

const DOC_STATUS_TR: Record<string, string> = {
  bekliyor: 'Bekliyor',
  onaylandi: 'Onaylandı',
  faturalandi: 'Faturalandı',
  odendi: 'Ödendi',
  iptal: 'İptal',
};

const PAYMENT_METHOD_TR: Record<string, string> = {
  acik_hesap: 'Açık Hesap',
  nakit: 'Nakit',
  kredi_karti: 'Kredi Kartı',
  havale_eft: 'Havale / EFT',
};

const ITEM_TYPE_TR: Record<string, string> = {
  ticari_mal: 'Ticari Mal',
  hammadde: 'Hammadde',
  mamul: 'Mamul',
  hizmet: 'Hizmet',
};

const ACCOUNT_TYPE_TR: Record<string, string> = {
  kasa: 'Kasa',
  banka: 'Banka',
  pos_hesabi: 'POS Hesabı',
};

const TX_TYPE_TR: Record<string, string> = {
  tahsilat: 'Tahsilat',
  tediye: 'Ödeme',
  alinan_cek: 'Alınan Çek',
  verilen_cek: 'Verilen Çek',
  senet: 'Senet',
  masraf: 'Masraf',
};

const TX_STATUS_TR: Record<string, string> = {
  tamamlandi: 'Tamamlandı',
  portfoyde: 'Portföyde',
  tahsil_edildi: 'Tahsil Edildi',
  odendi: 'Ödendi',
  cirolandi: 'Cirolandı',
  karsiliksiz: 'Karşılıksız',
};

const OP_KIND_TR: Record<string, string> = {
  teknik_servis: 'Teknik Servis',
  uretim_recetesi: 'Üretim Reçetesi',
  uretim_emri: 'Üretim Emri',
};

export const labelDocType = (v: string): string => DOC_TYPE_TR[v] || v;
export const labelDocStatus = (v: string): string => DOC_STATUS_TR[v] || v;
export const labelPaymentMethod = (v: string): string => PAYMENT_METHOD_TR[v] || v;
export const labelItemType = (v: string): string => ITEM_TYPE_TR[v] || v;
export const labelAccountType = (v: string): string => ACCOUNT_TYPE_TR[v] || v;
export const labelTxType = (v: string): string => TX_TYPE_TR[v] || v;
export const labelTxStatus = (v: string): string => TX_STATUS_TR[v] || v;
export const labelOpKind = (v: string): string => OP_KIND_TR[v] || v;

