import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  FileCheck2,
  Printer,
  Scale,
  TrendingUp,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  CommercialDocument,
  Contact,
  DocumentLineItem,
  Employee,
  FinanceAccount,
  FinanceTransaction,
  Product,
  exportRowsToCsv,
  formatCurrency,
  todayISO,
} from '../types';

interface ReportsProps {
  contacts: Contact[];
  products: Product[];
  documents: CommercialDocument[];
  financeAccounts: FinanceAccount[];
  financeTransactions: FinanceTransaction[];
  employees: Employee[];
  activeBranch: string;
}

type ReportTab = 'kdv' | 'pnl' | 'mizan' | 'aging' | 'babs';

function parseLines(json: string): DocumentLineItem[] {
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export const ReportsModule: React.FC<ReportsProps> = ({
  contacts,
  products,
  documents,
  financeAccounts,
  financeTransactions,
  employees,
  activeBranch,
}) => {
  const [tab, setTab] = useState<ReportTab>('kdv');
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [dateTo, setDateTo] = useState(todayISO());
  const [mutabakatRow, setMutabakatRow] = useState<{
    kind: 'BA' | 'BS';
    contactTitle: string;
    taxNumber?: string;
    taxOffice?: string;
    docCount: number;
    netAmount: number;
    grossAmount: number;
    balance: number;
  } | null>(null);

  const branchDocs = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.status !== 'iptal' &&
          (activeBranch === 'ALL' || d.warehouseCode === activeBranch) &&
          (!dateFrom || d.docDate >= dateFrom) &&
          (!dateTo || d.docDate <= dateTo)
      ),
    [documents, activeBranch, dateFrom, dateTo]
  );

  const periodTx = useMemo(
    () =>
      financeTransactions.filter(
        (t) =>
          (!dateFrom || t.txDate >= dateFrom) &&
          (!dateTo || t.txDate <= dateTo)
      ),
    [financeTransactions, dateFrom, dateTo]
  );

  // 1) KDV İcmal (Oran Bazlı %0, %1, %10, %20)
  const kdvSummary = useMemo(() => {
    const rates = [0, 1, 10, 20];
    const salesByRate: Record<number, { matrah: number; kdv: number }> = {};
    const buyByRate: Record<number, { matrah: number; kdv: number }> = {};
    rates.forEach((r) => {
      salesByRate[r] = { matrah: 0, kdv: 0 };
      buyByRate[r] = { matrah: 0, kdv: 0 };
    });

    for (const d of branchDocs) {
      const isSale = d.docType === 'satis_fatura' || d.docType === 'pos_satis';
      const isBuy = d.docType === 'alis_fatura';
      if (!isSale && !isBuy) continue;
      const lines = parseLines(d.itemsJson);
      for (const l of lines) {
        const rate = rates.includes(Number(l.vatRate)) ? Number(l.vatRate) : 20;
        const gross = Number(l.qty || 0) * Number(l.unitPrice || 0);
        const disc = gross * (Number(l.discountRate || 0) / 100);
        const matrah = Math.max(0, gross - disc);
        const kdv = matrah * (rate / 100);
        const bucket = isSale ? salesByRate[rate] : buyByRate[rate];
        bucket.matrah += matrah;
        bucket.kdv += kdv;
      }
    }

    const totalCalcKdv = Object.values(salesByRate).reduce((s, x) => s + x.kdv, 0);
    const totalDeductKdv = Object.values(buyByRate).reduce((s, x) => s + x.kdv, 0);
    const totalSalesMatrah = Object.values(salesByRate).reduce((s, x) => s + x.matrah, 0);
    const totalBuyMatrah = Object.values(buyByRate).reduce((s, x) => s + x.matrah, 0);

    return {
      rates,
      salesByRate,
      buyByRate,
      totalCalcKdv,
      totalDeductKdv,
      totalSalesMatrah,
      totalBuyMatrah,
      netPayable: totalCalcKdv - totalDeductKdv,
    };
  }, [branchDocs]);

  // 2) Gelir Tablosu (Kâr / Zarar) & Ürün Kârlılık
  const pnl = useMemo(() => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    let netSales = 0;
    let cogs = 0;
    const prodStats: Record<
      string,
      { code: string; name: string; qty: number; revenue: number; cost: number }
    > = {};

    for (const d of branchDocs) {
      if (d.docType !== 'satis_fatura' && d.docType !== 'pos_satis') continue;
      netSales += d.subTotal;
      for (const l of parseLines(d.itemsJson)) {
        const prod = productMap.get(l.productId);
        const unitCost = prod ? prod.buyPrice : l.unitPrice * 0.65;
        const lineRev = Math.max(
          0,
          l.qty * l.unitPrice * (1 - (l.discountRate || 0) / 100)
        );
        const lineCost = l.qty * unitCost;
        cogs += lineCost;
        const key = l.productId || l.code || l.name;
        if (!prodStats[key]) {
          prodStats[key] = { code: l.code || '-', name: l.name, qty: 0, revenue: 0, cost: 0 };
        }
        prodStats[key].qty += l.qty;
        prodStats[key].revenue += lineRev;
        prodStats[key].cost += lineCost;
      }
    }

    const expenses = periodTx
      .filter((t) => t.txType === 'masraf')
      .reduce((s, t) => s + t.amount, 0);
    const activePayroll = employees
      .filter((e) => e.status === 'aktif' && (activeBranch === 'ALL' || e.branchCode === activeBranch))
      .reduce((s, e) => s + e.monthlySalary, 0);
    const grossProfit = netSales - cogs;
    const netProfit = grossProfit - expenses - activePayroll;
    const grossMargin = netSales > 0 ? (grossProfit / netSales) * 100 : 0;

    const topProducts = Object.values(prodStats)
      .map((p) => ({ ...p, profit: p.revenue - p.cost }))
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 12);

    return { netSales, cogs, grossProfit, grossMargin, expenses, activePayroll, netProfit, topProducts };
  }, [branchDocs, products, periodTx, employees, activeBranch]);

  // 3) Tek Düzen Hesap Planı (TDHP) Otomatik Mizan
  const mizanRows = useMemo(() => {
    const kasaBal = financeAccounts
      .filter((a) => a.accountType === 'kasa')
      .reduce((s, a) => s + a.balance, 0);
    const bankaBal = financeAccounts
      .filter((a) => a.accountType === 'banka' || a.accountType === 'pos_hesabi')
      .reduce((s, a) => s + a.balance, 0);
    const alinanCek = financeTransactions
      .filter((t) => (t.txType === 'alinan_cek' || t.txType === 'senet') && t.status === 'portfoyde')
      .reduce((s, t) => s + t.amount, 0);
    const verilenCek = financeTransactions
      .filter((t) => t.txType === 'verilen_cek' && t.status === 'portfoyde')
      .reduce((s, t) => s + t.amount, 0);
    const alicilar = contacts.filter((c) => c.balance > 0).reduce((s, c) => s + c.balance, 0);
    const saticilar = contacts.filter((c) => c.balance < 0).reduce((s, c) => s + Math.abs(c.balance), 0);
    const stokDegeri = products
      .filter((p) => p.itemType !== 'hizmet')
      .reduce((s, p) => s + Math.max(0, p.stockQty) * p.buyPrice, 0);

    const rows = [
      { code: '100', name: 'KASA', borc: Math.max(0, kasaBal), alacak: Math.max(0, -kasaBal) },
      { code: '101', name: 'ALINAN ÇEKLER & SENETLER', borc: alinanCek, alacak: 0 },
      { code: '102', name: 'BANKALAR & POS HESAPLARI', borc: Math.max(0, bankaBal), alacak: Math.max(0, -bankaBal) },
      { code: '103', name: 'VERİLEN ÇEKLER VE ÖDEME EMİRLERİ (-)', borc: 0, alacak: verilenCek },
      { code: '120', name: 'ALICILAR (MÜŞTERİ CARİLERİ)', borc: alicilar, alacak: 0 },
      { code: '153', name: 'TİCARİ MALLAR (STOK ENVANTERİ)', borc: stokDegeri, alacak: 0 },
      { code: '191', name: 'İNDİRİLECEK KDV', borc: kdvSummary.totalDeductKdv, alacak: 0 },
      { code: '320', name: 'SATICILAR (TEDARİKÇİ CARİLERİ)', borc: 0, alacak: saticilar },
      { code: '391', name: 'HESAPLANAN KDV', borc: 0, alacak: kdvSummary.totalCalcKdv },
      { code: '600', name: 'YURTİÇİ SATIŞLAR', borc: 0, alacak: pnl.netSales },
      { code: '621', name: 'SATILAN TİCARİ MALLAR MALİYETİ', borc: pnl.cogs, alacak: 0 },
      { code: '770', name: 'GENEL YÖNETİM GİDERLERİ & PERSONEL', borc: pnl.expenses + pnl.activePayroll, alacak: 0 },
    ];
    return rows.map((r) => ({
      ...r,
      borcBakiye: r.borc > r.alacak ? r.borc - r.alacak : 0,
      alacakBakiye: r.alacak > r.borc ? r.alacak - r.borc : 0,
    }));
  }, [financeAccounts, financeTransactions, contacts, products, kdvSummary, pnl]);

  // 4) Cari Yaşlandırma (Açık Faturaların Vade Dağılımı)
  const agingRows = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const map: Record<
      string,
      {
        title: string;
        current: number;
        d30: number;
        d60: number;
        d90: number;
        d90plus: number;
        total: number;
      }
    > = {};

    for (const d of documents) {
      if (d.status !== 'onaylandi' || d.paymentMethod !== 'acik_hesap') continue;
      if (d.docType !== 'satis_fatura') continue;
      const due = new Date(d.dueDate || d.docDate);
      const diffDays = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
      const key = d.contactId || d.contactTitle;
      if (!map[key]) {
        map[key] = { title: d.contactTitle, current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0, total: 0 };
      }
      if (diffDays <= 0) map[key].current += d.grandTotal;
      else if (diffDays <= 30) map[key].d30 += d.grandTotal;
      else if (diffDays <= 60) map[key].d60 += d.grandTotal;
      else if (diffDays <= 90) map[key].d90 += d.grandTotal;
      else map[key].d90plus += d.grandTotal;
      map[key].total += d.grandTotal;
    }

    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [documents]);

  // 5) BA / BS Mutabakat Listesi
  const baBsRows = useMemo(() => {
    const contactMap = new Map(contacts.map((c) => [c.id, c]));
    const agg: Record<
      string,
      {
        kind: 'BA' | 'BS';
        contactTitle: string;
        taxNumber?: string;
        taxOffice?: string;
        docCount: number;
        netAmount: number;
        grossAmount: number;
        balance: number;
      }
    > = {};

    for (const d of branchDocs) {
      const kind: 'BA' | 'BS' | null =
        d.docType === 'satis_fatura' || d.docType === 'pos_satis'
          ? 'BS'
          : d.docType === 'alis_fatura'
          ? 'BA'
          : null;
      if (!kind) continue;
      const key = `${kind}-${d.contactId || d.contactTitle}`;
      const c = d.contactId ? contactMap.get(d.contactId) : undefined;
      if (!agg[key]) {
        agg[key] = {
          kind,
          contactTitle: d.contactTitle,
          taxNumber: c?.taxNumber,
          taxOffice: c?.taxOffice,
          docCount: 0,
          netAmount: 0,
          grossAmount: 0,
          balance: c?.balance || 0,
        };
      }
      agg[key].docCount += 1;
      agg[key].netAmount += d.subTotal;
      agg[key].grossAmount += d.grandTotal;
    }

    return Object.values(agg).sort((a, b) => b.netAmount - a.netAmount);
  }, [branchDocs, contacts]);

  const handleExportCurrent = () => {
    if (tab === 'mizan') {
      exportRowsToCsv(
        `tdhp-mizan-${dateFrom}-${dateTo}.csv`,
        ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak', 'Borç Bakiye', 'Alacak Bakiye'],
        mizanRows.map((r) => [
          r.code,
          r.name,
          r.borc.toFixed(2),
          r.alacak.toFixed(2),
          r.borcBakiye.toFixed(2),
          r.alacakBakiye.toFixed(2),
        ])
      );
    } else if (tab === 'aging') {
      exportRowsToCsv(
        `cari-yaslandirma-${todayISO()}.csv`,
        ['Cari', 'Vadesi Gelmemiş', '1-30 Gün', '31-60 Gün', '61-90 Gün', '90+ Gün', 'Toplam'],
        agingRows.map((r) => [
          r.title,
          r.current.toFixed(2),
          r.d30.toFixed(2),
          r.d60.toFixed(2),
          r.d90.toFixed(2),
          r.d90plus.toFixed(2),
          r.total.toFixed(2),
        ])
      );
    } else if (tab === 'babs') {
      exportRowsToCsv(
        `ba-bs-mutabakat-${dateFrom}-${dateTo}.csv`,
        ['Form', 'Cari Ünvan', 'VKN/TCKN', 'Belge Adedi', 'KDV Hariç Tutar', 'KDV Dahil Toplam'],
        baBsRows.map((r) => [
          r.kind,
          r.contactTitle,
          r.taxNumber || '',
          r.docCount,
          r.netAmount.toFixed(2),
          r.grossAmount.toFixed(2),
        ])
      );
    } else {
      exportRowsToCsv(
        `kdv-icmal-${dateFrom}-${dateTo}.csv`,
        ['KDV Oranı', 'Satış Matrahı', 'Hesaplanan KDV', 'Alış Matrahı', 'İndirilecek KDV'],
        kdvSummary.rates.map((r) => [
          `%${r}`,
          kdvSummary.salesByRate[r].matrah.toFixed(2),
          kdvSummary.salesByRate[r].kdv.toFixed(2),
          kdvSummary.buyByRate[r].matrah.toFixed(2),
          kdvSummary.buyByRate[r].kdv.toFixed(2),
        ])
      );
    }
  };

  const totalOverdue = agingRows.reduce((s, r) => s + r.d30 + r.d60 + r.d90 + r.d90plus, 0);

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">RPR100</span>
          <div>
            <h2>Mali Tablolar, KDV Beyanı, TDHP Mizan &amp; BA/BS Mutabakat</h2>
            <span className="erp-toolbar-sub">
              Dönem bazlı KDV icmal, kâr/zarar analizi, tek düzen mizan, alacak yaşlandırma ve mutabakat mektupları
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button className="btn btn-secondary" onClick={handleExportCurrent}>
            <Download size={15} /> Excel (CSV)
          </button>
          <button className="btn btn-primary" onClick={() => window.print()}>
            <Printer size={15} /> Raporu Yazdır
          </button>
        </div>
      </div>

      <div className="filter-bar" style={{ marginBottom: 14, borderRadius: 'var(--radius-md)' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'kdv', label: 'KDV Beyan İcmali', icon: <Scale size={14} /> },
              { id: 'pnl', label: 'Gelir Tablosu & Kârlılık', icon: <TrendingUp size={14} /> },
              { id: 'mizan', label: 'TDHP Mizan', icon: <BarChart3 size={14} /> },
              { id: 'aging', label: 'Alacak Yaşlandırma', icon: <AlertTriangle size={14} /> },
              { id: 'babs', label: 'BA / BS Mutabakat', icon: <FileCheck2 size={14} /> },
            ] as { id: ReportTab; label: string; icon: React.ReactNode }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              className={`btn btn-sm ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTab(t.id)}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="date"
            className="input"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            title="Başlangıç Tarihi"
          />
          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>—</span>
          <input
            type="date"
            className="input"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            title="Bitiş Tarihi"
          />
        </div>
      </div>

      {/* 1) KDV BEYANNAME İCMALİ */}
      {tab === 'kdv' && (
        <div>
          <div className="kpi-strip">
            <div className="kpi-card">
              <div className="kpi-label">Hesaplanan KDV (391)</div>
              <div className="kpi-value">{formatCurrency(kdvSummary.totalCalcKdv)}</div>
              <div className="kpi-foot">Satış Matrahı: {formatCurrency(kdvSummary.totalSalesMatrah)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">İndirilecek KDV (191)</div>
              <div className="kpi-value" style={{ color: 'var(--emerald-600)' }}>
                {formatCurrency(kdvSummary.totalDeductKdv)}
              </div>
              <div className="kpi-foot">Alış Matrahı: {formatCurrency(kdvSummary.totalBuyMatrah)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">
                {kdvSummary.netPayable >= 0 ? 'Ödenecek Net KDV' : 'Sonraki Döneme Devreden KDV'}
              </div>
              <div
                className="kpi-value"
                style={{ color: kdvSummary.netPayable >= 0 ? 'var(--rose-600)' : 'var(--emerald-600)' }}
              >
                {formatCurrency(Math.abs(kdvSummary.netPayable))}
              </div>
              <div className="kpi-foot">
                {dateFrom} / {dateTo} dönemi
              </div>
            </div>
          </div>

          <div className="grid-card">
            <div className="card-section-header">
              <strong>Oran Bazlı KDV Matrah Dağılımı (%0 · %1 · %10 · %20)</strong>
            </div>
            <div className="table-scroll">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>KDV Oranı</th>
                    <th className="num">Satış Matrahı</th>
                    <th className="num">Hesaplanan KDV (391)</th>
                    <th className="num">Alış Matrahı</th>
                    <th className="num">İndirilecek KDV (191)</th>
                    <th className="num">Net KDV Farkı</th>
                  </tr>
                </thead>
                <tbody>
                  {kdvSummary.rates.map((r) => {
                    const s = kdvSummary.salesByRate[r];
                    const b = kdvSummary.buyByRate[r];
                    return (
                      <tr key={r}>
                        <td><span className="badge badge-blue">%{r}</span></td>
                        <td className="num">{formatCurrency(s.matrah)}</td>
                        <td className="num">{formatCurrency(s.kdv)}</td>
                        <td className="num">{formatCurrency(b.matrah)}</td>
                        <td className="num">{formatCurrency(b.kdv)}</td>
                        <td className="num" style={{ fontWeight: 700 }}>
                          {formatCurrency(s.kdv - b.kdv)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2) GELİR TABLOSU & KÂRLILIK */}
      {tab === 'pnl' && (
        <div>
          <div className="kpi-strip">
            <div className="kpi-card">
              <div className="kpi-label">Net Satış Hasılatı</div>
              <div className="kpi-value">{formatCurrency(pnl.netSales)}</div>
              <div className="kpi-foot">KDV hariç onaylı satış &amp; POS</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Brüt Satış Kârı</div>
              <div className="kpi-value" style={{ color: 'var(--emerald-600)' }}>
                {formatCurrency(pnl.grossProfit)}
              </div>
              <div className="kpi-foot">Brüt Marj: %{pnl.grossMargin.toFixed(1)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Masraf + Personel Yükü</div>
              <div className="kpi-value" style={{ color: 'var(--amber-600)' }}>
                {formatCurrency(pnl.expenses + pnl.activePayroll)}
              </div>
              <div className="kpi-foot">
                Masraf {formatCurrency(pnl.expenses)} · Maaş {formatCurrency(pnl.activePayroll)}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Net Faaliyet Kârı / Zararı</div>
              <div
                className="kpi-value"
                style={{ color: pnl.netProfit >= 0 ? 'var(--emerald-600)' : 'var(--rose-600)' }}
              >
                {formatCurrency(pnl.netProfit)}
              </div>
              <div className="kpi-foot">SMM: {formatCurrency(pnl.cogs)}</div>
            </div>
          </div>

          <div className="grid-card">
            <div className="card-section-header">
              <strong>Ürün Bazlı Satış &amp; Brüt Kârlılık Analizi (İlk 12)</strong>
            </div>
            <div className="table-scroll">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Stok Kodu</th>
                    <th>Ürün / Hizmet</th>
                    <th className="num">Satılan Miktar</th>
                    <th className="num">Net Ciro</th>
                    <th className="num">Tahmini Maliyet</th>
                    <th className="num">Brüt Kâr</th>
                    <th className="num">Marj %</th>
                  </tr>
                </thead>
                <tbody>
                  {pnl.topProducts.map((p) => {
                    const margin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : 0;
                    return (
                      <tr key={`${p.code}-${p.name}`}>
                        <td className="mono">{p.code}</td>
                        <td><strong>{p.name}</strong></td>
                        <td className="num">{p.qty}</td>
                        <td className="num">{formatCurrency(p.revenue)}</td>
                        <td className="num">{formatCurrency(p.cost)}</td>
                        <td className="num" style={{ fontWeight: 700, color: p.profit >= 0 ? 'var(--emerald-600)' : 'var(--rose-600)' }}>
                          {formatCurrency(p.profit)}
                        </td>
                        <td className="num">
                          <span className={`badge ${margin >= 20 ? 'badge-green' : 'badge-amber'}`}>
                            %{margin.toFixed(1)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {pnl.topProducts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="empty-state">
                        Seçili tarih aralığında satış hareketi bulunamadı.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3) TDHP MİZAN */}
      {tab === 'mizan' && (
        <div className="grid-card">
          <div className="card-section-header">
            <strong>Tek Düzen Hesap Planı (TDHP) Canlı Mizan Önizleme</strong>
            <span className="badge badge-blue">Otomatik Entegre</span>
          </div>
          <div className="table-scroll">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Hesap Kodu</th>
                  <th>Hesap Adı</th>
                  <th className="num">Borç Toplamı</th>
                  <th className="num">Alacak Toplamı</th>
                  <th className="num">Borç Bakiye</th>
                  <th className="num">Alacak Bakiye</th>
                </tr>
              </thead>
              <tbody>
                {mizanRows.map((r) => (
                  <tr key={r.code}>
                    <td className="mono" style={{ fontWeight: 700 }}>{r.code}</td>
                    <td>{r.name}</td>
                    <td className="num">{formatCurrency(r.borc)}</td>
                    <td className="num">{formatCurrency(r.alacak)}</td>
                    <td className="num" style={{ color: r.borcBakiye > 0 ? 'var(--brand-blue)' : 'var(--text-muted)' }}>
                      {formatCurrency(r.borcBakiye)}
                    </td>
                    <td className="num" style={{ color: r.alacakBakiye > 0 ? 'var(--emerald-600)' : 'var(--text-muted)' }}>
                      {formatCurrency(r.alacakBakiye)}
                    </td>
                  </tr>
                ))}
                <tr style={{ background: 'var(--bg-subtle)', fontWeight: 700 }}>
                  <td colSpan={2}>GENEL MİZAN TOPLAMI</td>
                  <td className="num">{formatCurrency(mizanRows.reduce((s, r) => s + r.borc, 0))}</td>
                  <td className="num">{formatCurrency(mizanRows.reduce((s, r) => s + r.alacak, 0))}</td>
                  <td className="num">{formatCurrency(mizanRows.reduce((s, r) => s + r.borcBakiye, 0))}</td>
                  <td className="num">{formatCurrency(mizanRows.reduce((s, r) => s + r.alacakBakiye, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4) CARİ YAŞLANDIRMA */}
      {tab === 'aging' && (
        <div>
          <div className="kpi-strip">
            <div className="kpi-card">
              <div className="kpi-label">Toplam Açık Satış Faturası</div>
              <div className="kpi-value">
                {formatCurrency(agingRows.reduce((s, r) => s + r.total, 0))}
              </div>
              <div className="kpi-foot">{agingRows.length} cari hesapta açık fatura</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Vadesi Geçmiş Alacaklar</div>
              <div className="kpi-value" style={{ color: totalOverdue > 0 ? 'var(--rose-600)' : 'var(--emerald-600)' }}>
                {formatCurrency(totalOverdue)}
              </div>
              <div className="kpi-foot">1+ gün gecikmiş faturalar</div>
            </div>
          </div>

          <div className="grid-card">
            <div className="card-section-header">
              <strong>Cari Alacak Yaşlandırma Tablosu (Vade Gecikme Günleri)</strong>
            </div>
            <div className="table-scroll">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Cari Ünvanı</th>
                    <th className="num">Vadesi Gelmemiş</th>
                    <th className="num">1–30 Gün</th>
                    <th className="num">31–60 Gün</th>
                    <th className="num">61–90 Gün</th>
                    <th className="num">90+ Gün</th>
                    <th className="num">Toplam Açık</th>
                  </tr>
                </thead>
                <tbody>
                  {agingRows.map((r) => (
                    <tr key={r.title}>
                      <td><strong>{r.title}</strong></td>
                      <td className="num">{formatCurrency(r.current)}</td>
                      <td className="num">{formatCurrency(r.d30)}</td>
                      <td className="num" style={{ color: r.d60 > 0 ? 'var(--amber-600)' : undefined }}>
                        {formatCurrency(r.d60)}
                      </td>
                      <td className="num" style={{ color: r.d90 > 0 ? 'var(--rose-600)' : undefined }}>
                        {formatCurrency(r.d90)}
                      </td>
                      <td className="num" style={{ fontWeight: 700, color: r.d90plus > 0 ? 'var(--rose-600)' : undefined }}>
                        {formatCurrency(r.d90plus)}
                      </td>
                      <td className="num" style={{ fontWeight: 700 }}>{formatCurrency(r.total)}</td>
                    </tr>
                  ))}
                  {agingRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="empty-state">
                        Açık hesap bekleyen satış faturası bulunmuyor.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5) BA / BS MUTABAKAT */}
      {tab === 'babs' && (
        <div className="grid-card">
          <div className="card-section-header">
            <strong>Dönemlik BA (Alış) / BS (Satış) Mutabakat Listesi</strong>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {dateFrom} — {dateTo}
            </span>
          </div>
          <div className="table-scroll">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Form</th>
                  <th>Cari Ünvanı</th>
                  <th>VKN / TCKN</th>
                  <th className="num">Belge Adedi</th>
                  <th className="num">KDV Hariç Tutar</th>
                  <th className="num">KDV Dahil Toplam</th>
                  <th>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {baBsRows.map((r) => (
                  <tr key={`${r.kind}-${r.contactTitle}`}>
                    <td>
                      <span className={`badge ${r.kind === 'BS' ? 'badge-blue' : 'badge-amber'}`}>
                        Form {r.kind}
                      </span>
                    </td>
                    <td><strong>{r.contactTitle}</strong></td>
                    <td className="mono">{r.taxNumber || '-'}</td>
                    <td className="num">{r.docCount}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{formatCurrency(r.netAmount)}</td>
                    <td className="num">{formatCurrency(r.grossAmount)}</td>
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => setMutabakatRow(r)}
                      >
                        <Printer size={13} /> Mutabakat Mektubu
                      </button>
                    </td>
                  </tr>
                ))}
                {baBsRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty-state">
                      Seçili dönemde BA/BS mutabakatına konu fatura bulunamadı.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mutabakat Mektubu Yazdırma Modalı */}
      {mutabakatRow && (
        <div className="modal-backdrop" onClick={() => setMutabakatRow(null)}>
          <div className="modal-card" style={{ maxWidth: 740 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Form {mutabakatRow.kind} &amp; Cari Bakiye Mutabakat Mektubu</h3>
              <button className="erp-menu-toggle" onClick={() => setMutabakatRow(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="print-sheet">
                <div className="print-head">
                  <div>
                    <h2 style={{ margin: 0, fontSize: 18 }}>FEW1N KURUMSAL ERP</h2>
                    <div style={{ fontSize: 12, color: '#475569' }}>
                      Cari Hesap &amp; Form {mutabakatRow.kind} Mutabakat Mektubu
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: 12 }}>
                    <div><strong>Tarih:</strong> {todayISO()}</div>
                    <div><strong>Dönem:</strong> {dateFrom} / {dateTo}</div>
                  </div>
                </div>
                <p style={{ fontSize: 13.5, lineHeight: 1.6 }}>
                  Sayın <strong>{mutabakatRow.contactTitle}</strong>{' '}
                  {mutabakatRow.taxNumber ? `(VKN/TCKN: ${mutabakatRow.taxNumber})` : ''},
                </p>
                <p style={{ fontSize: 13, lineHeight: 1.6 }}>
                  Yukarıda belirtilen dönem itibarıyla şirketimiz kayıtlarında firmanıza ait{' '}
                  <strong>Form {mutabakatRow.kind}</strong> ve güncel cari bakiye bilgileri aşağıdadır.
                  Mutabık olup olmadığınızı onaylayarak tarafımıza bildirmenizi rica ederiz.
                </p>
                <table className="erp-table" style={{ margin: '14px 0', border: '1px solid #cbd5e1' }}>
                  <thead>
                    <tr>
                      <th>Mutabakat Kalemi</th>
                      <th className="num">Belge Adedi</th>
                      <th className="num">KDV Hariç Tutar</th>
                      <th className="num">KDV Dahil Toplam</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Form {mutabakatRow.kind} ({mutabakatRow.kind === 'BS' ? 'Satış' : 'Alış'} Faturaları)</td>
                      <td className="num">{mutabakatRow.docCount}</td>
                      <td className="num"><strong>{formatCurrency(mutabakatRow.netAmount)}</strong></td>
                      <td className="num">{formatCurrency(mutabakatRow.grossAmount)}</td>
                    </tr>
                    <tr>
                      <td colSpan={3}><strong>Güncel Cari Bakiye ({mutabakatRow.balance >= 0 ? 'Borçlu' : 'Alacaklı'})</strong></td>
                      <td className="num"><strong>{formatCurrency(Math.abs(mutabakatRow.balance))}</strong></td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 28, fontSize: 12.5 }}>
                  <div>
                    <strong>DÜZENLEYEN FİRMA</strong>
                    <div style={{ marginTop: 32, borderTop: '1px solid #94a3b8', paddingTop: 4 }}>
                      Kaşe / İmza
                    </div>
                  </div>
                  <div>
                    <strong>MUTABIKIZ / MUTABIK DEĞİLİZ</strong>
                    <div style={{ marginTop: 32, borderTop: '1px solid #94a3b8', paddingTop: 4 }}>
                      Cari Firma Kaşe / İmza
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setMutabakatRow(null)}>
                Kapat
              </button>
              <button className="btn btn-primary" onClick={() => window.print()}>
                <Printer size={15} /> Yazdır / PDF Kaydet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
