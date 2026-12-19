import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  ClipboardList,
  Database,
  FileCheck2,
  FilePlus2,
  Landmark,
  Printer,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Users,
  Wrench,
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
  labelDocStatus,
  labelDocType,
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
  const purchaseDocs = filteredDocs.filter(
    (d) => d.docType === 'alis_fatura' && d.status !== 'iptal'
  );
  const totalSales = salesDocs.reduce((acc, d) => acc + d.grandTotal, 0);
  const totalPurchases = purchaseDocs.reduce((acc, d) => acc + d.grandTotal, 0);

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

  const maxBar = Math.max(
    1,
    totalCashAndBank,
    totalSales,
    totalReceivables,
    totalPayables,
    totalPurchases
  );

  const physicalProducts = filteredProducts.filter((p) => p.itemType !== 'hizmet');
  const healthyStockRatio =
    physicalProducts.length > 0
      ? Math.round(
          ((physicalProducts.length - criticalProducts.length) / physicalProducts.length) * 100
        )
      : 100;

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

  const todayLabel = new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    weekday: 'long',
  }).format(new Date());

  return (
    <div>
      <div className="erp-hero">
        <div className="erp-hero-title">
          <div className="erp-hero-eyebrow">
            <span className="erp-screen-code" style={{ background: 'rgba(255,255,255,0.14)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }}>
              GNL100
            </span>
            <span>{todayLabel}</span>
            <span>· {activeBranch === 'ALL' ? 'Tüm Şube & Depolar' : `Şube: ${activeBranch}`}</span>
          </div>
          <h2>
            {user?.displayName ? `Hoş geldiniz, ${user.displayName.split(' ')[0]}` : 'Finansal & Operasyonel Yönetim Özeti'}
          </h2>
          <div className="erp-hero-sub">
            Gerçek zamanlı ciro, nakit varlıklar, cari risk dengesi ve depo durumu tek ekranda
          </div>
        </div>
        <div className="erp-hero-actions">
          <button
            id="btn-quick-pos"
            className="btn btn-amber"
            onClick={() => onOpenScreen('POS')}
          >
            <ShoppingCart size={15} /> Hızlı Satış POS
          </button>
          <button
            id="btn-quick-sales-invoice"
            className="btn btn-primary"
            onClick={() => onOpenScreen('DOC_EDITOR', 'satis_fatura')}
          >
            <FilePlus2 size={15} /> Yeni Satış Faturası
          </button>
          <button
            id="btn-quick-reports"
            className="btn btn-secondary"
            onClick={() => onOpenScreen('REPORTS')}
          >
            <TrendingUp size={15} /> Mali Tablolar &amp; KDV
          </button>
          {user && (
            <button
              id="btn-exec-report"
              className="btn btn-secondary"
              onClick={fetchServerReconciliation}
              disabled={reportLoading}
            >
              <FileCheck2 size={15} />
              {reportLoading ? 'Hesaplanıyor...' : 'Mutabakat'}
            </button>
          )}
          <button
            id="btn-seed-demo"
            className="btn btn-secondary"
            onClick={onSeedSampleData}
            disabled={seeding}
          >
            <Database size={15} />
            {seeding ? 'Yükleniyor...' : 'Örnek Veri'}
          </button>
        </div>
      </div>

      {isEmptyWorkspace && (
        <div className="erp-alert erp-alert-info">
          <div>
            <strong>Modern bulut ERP çalışma alanınız hazır.</strong> Tüm modülleri gerçekçi ticari
            kayıtlarla incelemek için <strong>Örnek Veri Yükle</strong> butonuna tıklayabilir veya
            doğrudan kendi cari/stok kartlarınızı oluşturabilirsiniz.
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

      {/* Modern Metrik Kartları */}
      <div className="kpi-strip">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Toplam Satış Cirosu</span>
            <span
              className="kpi-icon-well"
              style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
            >
              <TrendingUp size={17} />
            </span>
          </div>
          <div className="kpi-value">{formatCurrency(totalSales)}</div>
          <div className="kpi-foot">{salesDocs.length} onaylı satış &amp; POS belgesi</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Müşteri Alacakları (120)</span>
            <span
              className="kpi-icon-well"
              style={{ background: 'var(--emerald-bg)', color: 'var(--emerald-600)' }}
            >
              <Users size={17} />
            </span>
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
            <span
              className="kpi-icon-well"
              style={{ background: 'var(--amber-bg)', color: 'var(--amber-700)' }}
            >
              <Landmark size={17} />
            </span>
          </div>
          <div className="kpi-value">{formatCurrency(totalCashAndBank)}</div>
          <div className="kpi-foot">
            Portföyde {portfolioChecks.length} çek/senet · {pendingOrders.length} açık sipariş
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Envanter &amp; Servis Sağlığı</span>
            <span
              className="kpi-icon-well"
              style={{
                background: criticalProducts.length ? 'var(--crimson-bg)' : 'var(--emerald-bg)',
                color: criticalProducts.length ? 'var(--crimson-600)' : 'var(--emerald-600)',
              }}
            >
              <AlertTriangle size={17} />
            </span>
          </div>
          <div
            className="kpi-value"
            style={{ color: criticalProducts.length ? 'var(--crimson-600)' : undefined }}
          >
            {criticalProducts.length} Kritik Stok
          </div>
          <div className="kpi-foot">
            Stok yeterliliği %{healthyStockRatio} · {openOps.length} aktif servis/üretim
          </div>
        </div>
      </div>

      {/* Hızlı İşlem Başlatıcıları */}
      <div className="quick-actions-grid">
        <button
          type="button"
          className="quick-action-tile"
          onClick={() => onOpenScreen('CONTACTS')}
        >
          <span className="quick-action-icon">
            <Users size={17} />
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>Cari &amp; Ekstre</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>SCF100 · {contacts.length} kayıt</div>
          </div>
        </button>

        <button
          type="button"
          className="quick-action-tile"
          onClick={() => onOpenScreen('PRODUCTS')}
        >
          <span className="quick-action-icon">
            <Boxes size={17} />
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>Stok &amp; Barkod</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>STK100 · {products.length} ürün</div>
          </div>
        </button>

        <button
          type="button"
          className="quick-action-tile"
          onClick={() => onOpenScreen('ORDERS_QUOTES')}
        >
          <span className="quick-action-icon">
            <ClipboardList size={17} />
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>Teklif &amp; Sipariş</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>SIP100 · Tek tık fatura</div>
          </div>
        </button>

        <button
          type="button"
          className="quick-action-tile"
          onClick={() => onOpenScreen('FINANCE')}
        >
          <span className="quick-action-icon">
            <Landmark size={17} />
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>Kasa &amp; Banka</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>KSA100 · Tahsilat &amp; gider</div>
          </div>
        </button>

        <button
          type="button"
          className="quick-action-tile"
          onClick={() => onOpenScreen('OPERATIONS')}
        >
          <span className="quick-action-icon">
            <Wrench size={17} />
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>Servis &amp; Üretim</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>SRV100 · İş emri &amp; BOM</div>
          </div>
        </button>
      </div>

      {/* Görsel Finansal Denge Çubukları */}
      <div className="form-panel" style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div>
            <strong style={{ fontSize: 14.5 }}>Canlı Finansal Bilanço &amp; Likidite Dağılımı</strong>
            <span className="erp-toolbar-sub">
              Kasa/Banka varlıkları, satış hacmi ve cari alacak-borç dengesinin karşılaştırmalı görünümü
            </span>
          </div>
          <span className="badge badge-blue">Canlı Veri Senkronizasyonu</span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 16,
          }}
        >
          {[
            { label: 'Kasa & Banka Hazır Değerler', val: totalCashAndBank, color: 'var(--brand-blue)' },
            { label: 'Dönem Satış Hacmi', val: totalSales, color: 'var(--emerald-600)' },
            { label: 'Ticari Alacaklar (120)', val: totalReceivables, color: 'hsl(200, 82%, 44%)' },
            { label: 'Ticari Borçlar & Alış (320)', val: totalPayables + totalPurchases, color: 'var(--crimson-600)' },
          ].map((row) => (
            <div key={row.label}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 12.5,
                  marginBottom: 6,
                }}
              >
                <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{row.label}</span>
                <strong className="input-mono">{formatCurrency(row.val)}</strong>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.max(4, Math.round((row.val / maxBar) * 100))}%`,
                    background: row.color,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {execReport && (
        <div className="form-panel">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <div>
              <strong>Doğrulanmış Mali Mutabakat &amp; Net İşletme Sermayesi Raporu</strong>
              <span className="erp-toolbar-sub">
                Üretim zamanı: {new Date(execReport.generatedAt).toLocaleString('tr-TR')} · Hesap:{' '}
                {execReport.accountEmail}
              </span>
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

      <div className="split-2">
        <div className="grid-card">
          <div className="card-section-header">
            <strong>Son Ticari Belgeler (Fatura / Sipariş / POS)</strong>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenScreen('INVOICES')}
            >
              Tüm Belgeler <ArrowUpRight size={13} />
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
                    <td>{labelDocType(d.docType)}</td>
                    <td>
                      <strong>{d.contactTitle}</strong>
                    </td>
                    <td>{d.docDate}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatCurrency(d.grandTotal)}
                    </td>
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
                        {labelDocStatus(d.status)}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredDocs.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 26, color: 'var(--text-muted)' }}>
                      Henüz kayıtlı ticari belge bulunmuyor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid-card">
          <div className="card-section-header">
            <strong>Kritik Stok Uyarıları &amp; Portföy Vadeleri</strong>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenScreen('PRODUCTS')}
            >
              Stok Yönetimi <RefreshCw size={12} />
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
                        Kritik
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
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatCurrency(c.amount, c.currency)}
                    </td>
                  </tr>
                ))}
                {criticalProducts.length === 0 && portfolioChecks.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 26, color: 'var(--text-muted)' }}>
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
