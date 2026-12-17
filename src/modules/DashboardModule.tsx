import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowUpRight,
  Database,
  FileCheck2,
  FilePlus2,
  Landmark,
  Printer,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  CommercialDocument,
  Contact,
  DocType,
  FinanceAccount,
  FinanceTransaction,
  OperationRecord,
  Product,
  ScreenKey,
  formatCurrency,
} from '../types';

interface DashboardProps {
  user: User | null;
  contacts: Contact[];
  products: Product[];
  documents: CommercialDocument[];
  financeAccounts: FinanceAccount[];
  financeTransactions: FinanceTransaction[];
  operations: OperationRecord[];
  activeBranch: string;
  onOpenScreen: (key: ScreenKey, docType?: DocType) => void;
  onSeedSampleData: () => Promise<void>;
  seeding: boolean;
}

interface ExecutiveReportResponse {
  generatedAt: string;
  accountEmail: string | null;
  counts: {
    contacts: number;
    products: number;
    documents: number;
    financeAccounts: number;
    financeTransactions: number;
  };
  financials: {
    salesTurnover: number;
    purchaseTotal: number;
    totalReceivables: number;
    totalPayables: number;
    inventoryValue: number;
    criticalStockCount: number;
    liquidAssets: number;
    pendingChecksIn: number;
    pendingChecksOut: number;
    netWorkingPosition: number;
  };
}

export const DashboardModule: React.FC<DashboardProps> = ({
  user,
  contacts,
  products,
  documents,
  financeAccounts,
  financeTransactions,
  operations,
  activeBranch,
  onOpenScreen,
  onSeedSampleData,
  seeding,
}) => {
  const [execReport, setExecReport] = useState<ExecutiveReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const filteredProducts =
    activeBranch === 'ALL' ? products : products.filter((p) => p.warehouseCode === activeBranch);
  const filteredDocs =
    activeBranch === 'ALL' ? documents : documents.filter((d) => d.warehouseCode === activeBranch);
  const filteredAccounts =
    activeBranch === 'ALL' ? financeAccounts : financeAccounts.filter((a) => a.branchCode === activeBranch);

  const salesDocs = filteredDocs.filter(
    (d) => (d.docType === 'satis_fatura' || d.docType === 'pos_satis') && d.status !== 'iptal'
  );
  const totalSales = salesDocs.reduce((acc, d) => acc + d.grandTotal, 0);

  const totalReceivables = contacts
    .filter((c) => c.balance > 0)
    .reduce((acc, c) => acc + c.balance, 0);
  const totalPayables = contacts
    .filter((c) => c.balance < 0)
    .reduce((acc, c) => acc + Math.abs(c.balance), 0);

  const totalCashAndBank = filteredAccounts
    .filter((a) => a.currency === 'TRY')
    .reduce((acc, a) => acc + a.balance, 0);

  const criticalProducts = filteredProducts.filter(
    (p) => p.itemType !== 'hizmet' && p.stockQty <= p.criticalQty
  );

  const portfolioChecks = financeTransactions.filter(
    (t) =>
      (t.txType === 'alinan_cek' || t.txType === 'verilen_cek' || t.txType === 'senet') &&
      t.status === 'portfoyde'
  );

  const pendingOrders = filteredDocs.filter(
    (d) =>
      (d.docType === 'teklif' || d.docType === 'alinan_siparis' || d.docType === 'verilen_siparis') &&
      d.status !== 'faturalandi' &&
      d.status !== 'iptal'
  );

  const openOps = operations.filter(
    (o) => o.status !== 'tamamlandi' && o.status !== 'teslim_edildi'
  );

  const fetchServerReconciliation = async () => {
    if (!user) return;
    setReportLoading(true);
    setReportError(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/executive-report', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Mutabakat raporu alınamadı');
      }
      setExecReport(data);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : String(err));
    } finally {
      setReportLoading(false);
    }
  };

  const isEmptyWorkspace =
    contacts.length === 0 && products.length === 0 && documents.length === 0;

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">GNL100</span>
          <div>
            <h2>Yönetim Özeti &amp; Hızlı İşlem Merkezi</h2>
            <span className="erp-toolbar-sub">
              Ticari hareketler, nakit akışı, kritik stoklar ve bekleyen operasyonlar
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button
            id="btn-quick-pos"
            className="btn btn-amber"
            onClick={() => onOpenScreen('POS')}
          >
            <ShoppingCart size={14} /> Hızlı Satış POS
          </button>
          <button
            id="btn-quick-sales-invoice"
            className="btn btn-primary"
            onClick={() => onOpenScreen('DOC_EDITOR', 'satis_fatura')}
          >
            <FilePlus2 size={14} /> Yeni Satış Faturası
          </button>
          {user && (
            <button
              id="btn-exec-report"
              className="btn btn-secondary"
              onClick={fetchServerReconciliation}
              disabled={reportLoading}
            >
              <FileCheck2 size={14} />
              {reportLoading ? 'Hesaplanıyor...' : 'Mali Mutabakat Özeti'}
            </button>
          )}
          <button
            id="btn-seed-demo"
            className="btn btn-secondary"
            onClick={onSeedSampleData}
            disabled={seeding}
          >
            <Database size={14} />
            {seeding ? 'Yükleniyor...' : 'Örnek Ticari Veri Yükle'}
          </button>
        </div>
      </div>

      {isEmptyWorkspace && (
        <div className="erp-alert erp-alert-info">
          <div>
            <strong>Çalışma alanınız hazır.</strong> Yeni cari, stok veya fatura ekleyerek hemen
            başlayabilir ya da tüm modülleri dolu görmek için sağ üstteki{' '}
            <strong>Örnek Ticari Veri Yükle</strong> butonuna tıklayabilirsiniz. (İlk kayıt işleminde
            Google hesabınızla güvenli oturum açılır.)
          </div>
          <button
            id="btn-banner-seed"
            className="btn btn-primary btn-sm"
            onClick={onSeedSampleData}
            disabled={seeding}
          >
            Örnek Verileri Yükle
          </button>
        </div>
      )}

      {reportError && (
        <div className="erp-alert erp-alert-error" role="alert">
          <span>Mutabakat raporu hatası: {reportError}</span>
        </div>
      )}

      {execReport && (
        <div className="form-panel">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <div>
              <strong>Doğrulanmış Mali Mutabakat &amp; Net İşletme Sermayesi Raporu</strong>
              <div className="erp-toolbar-sub">
                Üretim zamanı: {new Date(execReport.generatedAt).toLocaleString('tr-TR')} · Hesap:{' '}
                {execReport.accountEmail}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
                <Printer size={13} /> Yazdır
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setExecReport(null)}>
                Kapat
              </button>
            </div>
          </div>
          <div className="kpi-strip" style={{ marginBottom: 0 }}>
            <div className="kpi-card">
              <div className="kpi-label">Envanter Maliyet Değeri</div>
              <div className="kpi-value">{formatCurrency(execReport.financials.inventoryValue)}</div>
              <div className="kpi-foot">{execReport.counts.products} stok/hizmet kartı</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Portföy Alınan Çekler</div>
              <div className="kpi-value">
                {formatCurrency(execReport.financials.pendingChecksIn)}
              </div>
              <div className="kpi-foot">
                Borç Çek/Senet: {formatCurrency(execReport.financials.pendingChecksOut)}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Alış Faturaları Toplamı</div>
              <div className="kpi-value">{formatCurrency(execReport.financials.purchaseTotal)}</div>
              <div className="kpi-foot">{execReport.counts.documents} toplam ticari belge</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Net İşletme Pozisyonu</div>
              <div className="kpi-value" style={{ color: 'var(--emerald-600)' }}>
                {formatCurrency(execReport.financials.netWorkingPosition)}
              </div>
              <div className="kpi-foot">Nakit + Alacak + Stok + Çek - Borçlar</div>
            </div>
          </div>
        </div>
      )}

      <div className="kpi-strip">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Toplam Satış Cirosu</span>
            <TrendingUp size={15} color="var(--brand-blue)" />
          </div>
          <div className="kpi-value">{formatCurrency(totalSales)}</div>
          <div className="kpi-foot">{salesDocs.length} onaylı satış &amp; POS belgesi</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Müşteri Alacakları (120)</span>
            <Users size={15} color="var(--emerald-600)" />
          </div>
          <div className="kpi-value" style={{ color: 'var(--emerald-600)' }}>
            {formatCurrency(totalReceivables)}
          </div>
          <div className="kpi-foot">
            Tedarikçi Borcu (320):{' '}
            <strong style={{ color: 'var(--crimson-600)' }}>{formatCurrency(totalPayables)}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Kasa &amp; Banka Mevcudu</span>
            <Landmark size={15} color="var(--brand-amber)" />
          </div>
          <div className="kpi-value">{formatCurrency(totalCashAndBank)}</div>
          <div className="kpi-foot">
            Portföyde {portfolioChecks.length} çek/senet · {pendingOrders.length} açık sipariş/teklif
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Kritik Stok &amp; Operasyon</span>
            <AlertTriangle size={15} color="var(--crimson-600)" />
          </div>
          <div className="kpi-value" style={{ color: criticalProducts.length ? 'var(--crimson-600)' : undefined }}>
            {criticalProducts.length} Ürün
          </div>
          <div className="kpi-foot">{openOps.length} aktif teknik servis / üretim kaydı</div>
        </div>
      </div>

      <div className="split-2">
        <div className="grid-card">
          <div
            style={{
              padding: '10px 12px',
              borderBottom: '1px solid var(--border-light)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <strong>Son Ticari Belgeler (Fatura / Sipariş / POS)</strong>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenScreen('INVOICES')}
            >
              Tüm Faturalar <ArrowUpRight size={12} />
            </button>
          </div>
          <div className="table-scroll">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Belge No</th>
                  <th>Tür</th>
                  <th>Cari Ünvanı</th>
                  <th>Tarih</th>
                  <th className="num">Genel Toplam</th>
                  <th>Durum</th>
                </tr>
              </thead>
              <tbody>
                {filteredDocs.slice(0, 7).map((d) => (
                  <tr key={d.id}>
                    <td className="code-cell">{d.docNo}</td>
                    <td>{d.docType.replace('_', ' ').toUpperCase()}</td>
                    <td>{d.contactTitle}</td>
                    <td>{d.docDate}</td>
                    <td className="num">{formatCurrency(d.grandTotal)}</td>
                    <td>
                      <span
                        className={`badge ${
                          d.status === 'odendi' || d.status === 'faturalandi' || d.status === 'onaylandi'
                            ? 'badge-emerald'
                            : d.status === 'iptal'
                            ? 'badge-crimson'
                            : 'badge-amber'
                        }`}
                      >
                        {d.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredDocs.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                      Henüz kayıtlı ticari belge bulunmuyor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid-card">
          <div
            style={{
              padding: '10px 12px',
              borderBottom: '1px solid var(--border-light)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <strong>Kritik Stok Uyarıları &amp; Portföy Vadeleri</strong>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenScreen('PRODUCTS')}
            >
              Stok Kartları <RefreshCw size={12} />
            </button>
          </div>
          <div className="table-scroll">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Kod / Evrak</th>
                  <th>Açıklama</th>
                  <th>Depo / Vade</th>
                  <th className="num">Miktar / Tutar</th>
                </tr>
              </thead>
              <tbody>
                {criticalProducts.slice(0, 4).map((p) => (
                  <tr key={p.id}>
                    <td className="code-cell">{p.code}</td>
                    <td>
                      <span className="badge badge-crimson" style={{ marginRight: 6 }}>
                        Kritik Stok
                      </span>
                      {p.name}
                    </td>
                    <td>{p.warehouseCode}</td>
                    <td className="num" style={{ color: 'var(--crimson-600)', fontWeight: 700 }}>
                      {p.stockQty} / {p.criticalQty} {p.unit}
                    </td>
                  </tr>
                ))}
                {portfolioChecks.slice(0, 4).map((c) => (
                  <tr key={c.id}>
                    <td className="code-cell">{c.voucherNo}</td>
                    <td>
                      <span className="badge badge-amber" style={{ marginRight: 6 }}>
                        {c.txType === 'alinan_cek' ? 'Müşteri Çeki' : 'Çek/Senet'}
                      </span>
                      {c.contactTitle || c.accountName}
                    </td>
                    <td>Vade: {c.dueDate}</td>
                    <td className="num">{formatCurrency(c.amount, c.currency)}</td>
                  </tr>
                ))}
                {criticalProducts.length === 0 && portfolioChecks.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                      Kritik stok uyarısı veya bekleyen çek/senet vadesi yok.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
