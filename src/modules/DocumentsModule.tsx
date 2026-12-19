import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { collection, deleteDoc, doc, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRightCircle,
  Ban,
  CheckCircle2,
  Download,
  FilePlus2,
  Printer,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { useToast } from '../Toast';
import {
  Branch,
  CommercialDocument,
  Contact,
  DocType,
  DocumentLineItem,
  FinanceAccount,
  Product,
  addDaysISO,
  exportRowsToCsv,
  formatCurrency,
  labelDocStatus,
  labelPaymentMethod,
  todayISO,
} from '../types';

const DOC_TYPE_LABELS: Record<DocType, string> = {
  teklif: 'Verilen Teklif',
  alinan_siparis: 'Alınan Sipariş (Müşteri)',
  verilen_siparis: 'Verilen Sipariş (Tedarikçi)',
  satis_fatura: 'Satış Faturası',
  alis_fatura: 'Alış Faturası',
  pos_satis: 'Perakende POS Fişi',
  irsaliye: 'Sevk İrsaliyesi',
};

function calcLine(item: DocumentLineItem): {
  net: number;
  discount: number;
  vat: number;
  gross: number;
} {
  const raw = item.qty * item.unitPrice;
  const discount = raw * ((item.discountRate || 0) / 100);
  const net = Math.max(0, raw - discount);
  const vat = net * ((item.vatRate || 0) / 100);
  return { net, discount, vat, gross: net + vat };
}

function buildEttn(docNo: string, createdAt: number): string {
  const hex = `${docNo}${createdAt}`
    .split('')
    .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 2166136261)
    .toString(16)
    .padStart(8, '0')
    .toUpperCase();
  const tail = String(createdAt).slice(-12).padStart(12, '0');
  return `${hex}-E202-4F1N-A89C-${tail}`;
}

interface DocumentListProps {
  mode: 'INVOICES' | 'ORDERS_QUOTES';
  documents: CommercialDocument[];
  contacts: Contact[];
  products: Product[];
  branches: Branch[];
  financeAccounts: FinanceAccount[];
  activeBranch: string;
  requireUser: () => Promise<User | null>;
  onOpenNewDocTab: (docType: DocType, sourceDoc?: CommercialDocument) => void;
}

export const DocumentsListModule: React.FC<DocumentListProps> = ({
  mode,
  documents,
  contacts,
  products,
  financeAccounts,
  activeBranch,
  requireUser,
  onOpenNewDocTab,
}) => {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState<string>('ALL');
  const [previewDoc, setPreviewDoc] = useState<CommercialDocument | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [settleDoc, setSettleDoc] = useState<CommercialDocument | null>(null);
  const [settleAccountId, setSettleAccountId] = useState('');
  const [settling, setSettling] = useState(false);

  const allowedTypes: DocType[] =
    mode === 'INVOICES'
      ? ['satis_fatura', 'alis_fatura', 'pos_satis', 'irsaliye']
      : ['teklif', 'alinan_siparis', 'verilen_siparis'];

  const filtered = documents.filter((d) => {
    if (!allowedTypes.includes(d.docType)) return false;
    if (activeBranch !== 'ALL' && d.warehouseCode !== activeBranch) return false;
    if (docTypeFilter !== 'ALL' && d.docType !== docTypeFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        d.docNo.toLowerCase().includes(q) ||
        d.contactTitle.toLowerCase().includes(q) ||
        (d.sourceDocNo || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleConvert = async (src: CommercialDocument, targetType: DocType) => {
    const user = await requireUser();
    if (!user) return;

    setConvertingId(src.id);
    const now = Date.now();
    const today = todayISO();
    const batch = writeBatch(db);

    try {
      const prefix =
        targetType === 'alinan_siparis'
          ? 'SIP'
          : targetType === 'satis_fatura'
          ? 'FAT'
          : 'AFAT';
      const newDocNo = `${prefix}${new Date().getFullYear()}${String(now).slice(-5)}`;
      const newRef = doc(collection(db, 'documents'));

      batch.set(newRef, {
        ownerId: user.uid,
        docNo: newDocNo,
        docType: targetType,
        docDate: today,
        dueDate: addDaysISO(30),
        contactId: src.contactId || '',
        contactTitle: src.contactTitle,
        warehouseCode: src.warehouseCode,
        paymentMethod: src.paymentMethod,
        status:
          targetType === 'satis_fatura' || targetType === 'alis_fatura'
            ? 'onaylandi'
            : 'bekliyor',
        sourceDocNo: src.docNo,
        itemsJson: src.itemsJson,
        subTotal: src.subTotal,
        vatTotal: src.vatTotal,
        discountTotal: src.discountTotal,
        grandTotal: src.grandTotal,
        notes: `${src.docNo} nolu belgeden otomatik dönüştürüldü.`,
        createdAt: now,
        updatedAt: now,
      });

      batch.update(doc(db, 'documents', src.id), {
        status:
          targetType === 'satis_fatura' || targetType === 'alis_fatura'
            ? 'faturalandi'
            : 'onaylandi',
        updatedAt: now,
      });

      // Faturaya dönüştüğünde stok ve cari bakiyeyi otomatik işle
      if (targetType === 'satis_fatura' || targetType === 'alis_fatura') {
        const items: DocumentLineItem[] = JSON.parse(src.itemsJson || '[]');
        for (const line of items) {
          const prod = products.find((p) => p.id === line.productId || p.code === line.code);
          if (prod && prod.itemType !== 'hizmet') {
            const delta = targetType === 'satis_fatura' ? -Number(line.qty) : Number(line.qty);
            batch.update(doc(db, 'products', prod.id), {
              stockQty: prod.stockQty + delta,
              updatedAt: now,
            });
          }
        }

        if (src.paymentMethod === 'acik_hesap') {
          const contact = contacts.find(
            (c) => c.id === src.contactId || c.title === src.contactTitle
          );
          if (contact) {
            const balDelta =
              targetType === 'satis_fatura' ? src.grandTotal : -src.grandTotal;
            batch.update(doc(db, 'contacts', contact.id), {
              balance: contact.balance + balDelta,
              updatedAt: now,
            });
          }
        }
      }

      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'documents');
    } finally {
      setConvertingId(null);
    }
  };

  const handleSettleDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleDoc || settleDoc.grandTotal <= 0) return;
    const user = await requireUser();
    if (!user) return;
    setSettling(true);
    const now = Date.now();
    const batch = writeBatch(db);
    try {
      const isSale = settleDoc.docType === 'satis_fatura';
      const acc = financeAccounts.find((a) => a.id === settleAccountId) || financeAccounts[0];
      batch.update(doc(db, 'documents', settleDoc.id), {
        status: 'odendi',
        updatedAt: now,
      });

      const txRef = doc(collection(db, 'financeTransactions'));
      batch.set(txRef, {
        ownerId: user.uid,
        voucherNo: `KPT-${String(now).slice(-6)}`,
        txType: isSale ? 'tahsilat' : 'tediye',
        direction: isSale ? 'giris' : 'cikis',
        txDate: todayISO(),
        dueDate: todayISO(),
        accountId: acc?.id || '',
        accountName: (acc?.name || 'Merkez Kasa').slice(0, 120),
        contactId: settleDoc.contactId || '',
        contactTitle: settleDoc.contactTitle.slice(0, 160),
        expenseCategory: '',
        amount: Number(settleDoc.grandTotal.toFixed(2)),
        currency: 'TRY',
        status: 'tamamlandi',
        serialNo: settleDoc.docNo.slice(0, 40),
        description: `${settleDoc.docNo} evrak kapama ${isSale ? 'tahsilatı' : 'ödemesi'}`,
        createdAt: now,
        updatedAt: now,
      });

      if (acc) {
        const accDelta = isSale ? settleDoc.grandTotal : -settleDoc.grandTotal;
        batch.update(doc(db, 'financeAccounts', acc.id), {
          balance: Number((acc.balance + accDelta).toFixed(2)),
          updatedAt: now,
        });
      }

      if (settleDoc.contactId) {
        const contact = contacts.find((c) => c.id === settleDoc.contactId);
        if (contact) {
          const balDelta = isSale ? -settleDoc.grandTotal : settleDoc.grandTotal;
          batch.update(doc(db, 'contacts', contact.id), {
            balance: Number((contact.balance + balDelta).toFixed(2)),
            updatedAt: now,
          });
        }
      }

      await batch.commit();
      setSettleDoc(null);
      notify('Evrak kapatıldı; kasa/banka ve cari bakiye güncellendi.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'documents');
    } finally {
      setSettling(false);
    }
  };

  const handleCancelDoc = async (d: CommercialDocument) => {
    if (d.status === 'iptal') return;
    if (
      !window.confirm(
        `${d.docNo} nolu belgeyi İPTAL etmek istiyor musunuz?\nStok ve açık hesap cari bakiye hareketleri otomatik olarak geri alınacaktır.`
      )
    ) {
      return;
    }
    const user = await requireUser();
    if (!user) return;
    setConvertingId(d.id);
    const now = Date.now();
    const batch = writeBatch(db);
    try {
      batch.update(doc(db, 'documents', d.id), {
        status: 'iptal',
        updatedAt: now,
      });

      // Stok hareketlerini ters kayıtla geri al
      if (
        d.docType === 'satis_fatura' ||
        d.docType === 'alis_fatura' ||
        d.docType === 'pos_satis' ||
        d.docType === 'irsaliye'
      ) {
        const items: DocumentLineItem[] = JSON.parse(d.itemsJson || '[]');
        for (const item of items) {
          if (!item.productId) continue;
          const prod = products.find((p) => p.id === item.productId);
          if (prod && prod.itemType !== 'hizmet') {
            const reverseDelta = d.docType === 'alis_fatura' ? -Number(item.qty) : Number(item.qty);
            batch.update(doc(db, 'products', prod.id), {
              stockQty: prod.stockQty + reverseDelta,
              updatedAt: now,
            });
          }
        }
      }

      // Açık hesap onaylı faturanın cari bakiyesini geri al
      if (
        (d.docType === 'satis_fatura' || d.docType === 'alis_fatura') &&
        d.paymentMethod === 'acik_hesap' &&
        d.status === 'onaylandi' &&
        d.contactId
      ) {
        const contact = contacts.find((c) => c.id === d.contactId);
        if (contact) {
          const reverseBal = d.docType === 'satis_fatura' ? -d.grandTotal : d.grandTotal;
          batch.update(doc(db, 'contacts', contact.id), {
            balance: Number((contact.balance + reverseBal).toFixed(2)),
            updatedAt: now,
          });
        }
      }

      await batch.commit();
      notify(`${d.docNo} iptal edildi; stok ve bakiye geri alındı.`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `documents/${d.id}`);
    } finally {
      setConvertingId(null);
    }
  };

  const handleDelete = async (d: CommercialDocument) => {
    if (!window.confirm(`${d.docNo} nolu belgeyi silmek istiyor musunuz?`)) return;
    const user = await requireUser();
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'documents', d.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `documents/${d.id}`);
    }
  };

  const grandSum = filtered
    .filter((d) => d.status !== 'iptal')
    .reduce((s, d) => s + d.grandTotal, 0);

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">{mode === 'INVOICES' ? 'FAT100' : 'SIP100'}</span>
          <div>
            <h2>
              {mode === 'INVOICES'
                ? 'Faturalar, POS Fişleri & Sevk İrsaliyeleri'
                : 'Teklif & Sipariş Yönetimi (Tek Tıkla Faturaya Dönüştürme)'}
            </h2>
            <span className="erp-toolbar-sub">
              {mode === 'INVOICES'
                ? 'Alış/satış faturaları, e-Arşiv önizleme, KDV icmali ve cari/stok entegrasyonu'
                : 'Tekliften siparişe, siparişten tek tıkla stok ve cari işleyen faturaya dönüşüm'}
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button
            className="btn btn-secondary"
            onClick={() =>
              exportRowsToCsv(
                `belgeler-${mode.toLowerCase()}-${todayISO()}.csv`,
                ['Belge No', 'Tür', 'Tarih', 'Cari Ünvanı', 'Depo', 'Ara Toplam', 'KDV', 'Genel Toplam', 'Durum'],
                filtered.map((d) => [
                  d.docNo,
                  DOC_TYPE_LABELS[d.docType],
                  d.docDate,
                  d.contactTitle,
                  d.warehouseCode,
                  d.subTotal,
                  d.vatTotal,
                  d.grandTotal,
                  d.status,
                ])
              )
            }
          >
            <Download size={14} /> CSV İndir
          </button>
          {mode === 'INVOICES' ? (
            <>
              <button
                className="btn btn-secondary"
                onClick={() => onOpenNewDocTab('alis_fatura')}
              >
                <FilePlus2 size={14} /> Yeni Alış Faturası
              </button>
              <button
                className="btn btn-primary"
                onClick={() => onOpenNewDocTab('satis_fatura')}
              >
                <FilePlus2 size={14} /> Yeni Satış Faturası
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-secondary" onClick={() => onOpenNewDocTab('teklif')}>
                <FilePlus2 size={14} /> Yeni Teklif
              </button>
              <button
                className="btn btn-primary"
                onClick={() => onOpenNewDocTab('alinan_siparis')}
              >
                <FilePlus2 size={14} /> Yeni Müşteri Siparişi
              </button>
            </>
          )}
        </div>
      </div>

      <div className="filter-bar">
        <input
          className="input"
          style={{ minWidth: 250 }}
          placeholder="Belge no, cari ünvanı veya kaynak belge ara..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="select"
          value={docTypeFilter}
          onChange={(e) => setDocTypeFilter(e.target.value)}
        >
          <option value="ALL">Tüm Belge Türleri</option>
          {allowedTypes.map((t) => (
            <option key={t} value={t}>
              {DOC_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      <div className="grid-card">
        <div className="table-scroll">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Belge No</th>
                <th>Belge Türü</th>
                <th>Tarih / Vade</th>
                <th>Cari Ünvanı</th>
                <th>Depo</th>
                <th>Ödeme</th>
                <th className="num">KDV</th>
                <th className="num">Genel Toplam</th>
                <th>Durum</th>
                <th>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr key={d.id}>
                  <td className="code-cell">
                    {d.docNo}
                    {d.sourceDocNo && (
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        Kaynak: {d.sourceDocNo}
                      </div>
                    )}
                  </td>
                  <td>{DOC_TYPE_LABELS[d.docType]}</td>
                  <td>
                    {d.docDate}
                    {d.dueDate ? ` · ${d.dueDate}` : ''}
                  </td>
                  <td>
                    <strong>{d.contactTitle}</strong>
                  </td>
                  <td>{d.warehouseCode}</td>
                  <td>{labelPaymentMethod(d.paymentMethod)}</td>
                  <td className="num">{formatCurrency(d.vatTotal)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {formatCurrency(d.grandTotal)}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        d.status === 'faturalandi' || d.status === 'odendi' || d.status === 'onaylandi'
                          ? 'badge-emerald'
                          : d.status === 'iptal'
                          ? 'badge-crimson'
                          : 'badge-amber'
                      }`}
                    >
                      {labelDocStatus(d.status)}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {d.docType === 'teklif' && d.status !== 'onaylandi' && (
                        <button
                          className="btn btn-amber btn-sm"
                          disabled={convertingId === d.id}
                          onClick={() => handleConvert(d, 'alinan_siparis')}
                        >
                          <ArrowRightCircle size={12} /> Siparişe Dönüştür
                        </button>
                      )}
                      {d.docType === 'alinan_siparis' && d.status !== 'faturalandi' && (
                        <button
                          className="btn btn-emerald btn-sm"
                          disabled={convertingId === d.id}
                          onClick={() => handleConvert(d, 'satis_fatura')}
                        >
                          <ArrowRightCircle size={12} /> Faturaya Dönüştür
                        </button>
                      )}
                      {d.docType === 'verilen_siparis' && d.status !== 'faturalandi' && (
                        <button
                          className="btn btn-emerald btn-sm"
                          disabled={convertingId === d.id}
                          onClick={() => handleConvert(d, 'alis_fatura')}
                        >
                          <ArrowRightCircle size={12} /> Alış Faturasına Dönüştür
                        </button>
                      )}
                      {d.docType === 'irsaliye' && d.status !== 'faturalandi' && d.status !== 'iptal' && (
                        <button
                          className="btn btn-emerald btn-sm"
                          disabled={convertingId === d.id}
                          onClick={() => handleConvert(d, 'satis_fatura')}
                        >
                          <ArrowRightCircle size={12} /> Faturala
                        </button>
                      )}
                      {(d.docType === 'satis_fatura' || d.docType === 'alis_fatura') &&
                        d.status === 'onaylandi' &&
                        d.paymentMethod === 'acik_hesap' && (
                          <button
                            className="btn btn-emerald btn-sm"
                            title="Evrak Kapat (Tahsilat / Ödeme)"
                            onClick={() => {
                              setSettleDoc(d);
                              setSettleAccountId(financeAccounts[0]?.id || '');
                            }}
                          >
                            <CheckCircle2 size={12} />{' '}
                            {d.docType === 'satis_fatura' ? 'Tahsil Et' : 'Öde'}
                          </button>
                        )}
                      <button
                        className="btn btn-secondary btn-sm"
                        title="Yazdır / Önizle (F8)"
                        onClick={() => setPreviewDoc(d)}
                      >
                        <Printer size={12} /> Önizle
                      </button>
                      {d.status !== 'iptal' && (
                        <button
                          className="btn btn-secondary btn-sm"
                          title="Belgeyi İptal Et (Stok & Cari Geri Al)"
                          disabled={convertingId === d.id}
                          onClick={() => handleCancelDoc(d)}
                        >
                          <Ban size={12} />
                        </button>
                      )}
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete(d)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-state">
                    <h3>Kayıtlı belge bulunamadı</h3>
                    <p>Sağ üstteki butonlarla yeni teklif, sipariş veya fatura oluşturabilirsiniz.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>{filtered.length} belge listeleniyor</span>
          <span>Belgeler Toplamı: {formatCurrency(grandSum)}</span>
        </div>
      </div>

      {/* Evrak Kapama (Hızlı Tahsilat / Ödeme) Modalı */}
      {settleDoc && (
        <div className="modal-backdrop" onClick={() => setSettleDoc(null)}>
          <div className="modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                Evrak Kapama · {settleDoc.docNo}
              </h3>
              <button type="button" className="erp-menu-toggle" onClick={() => setSettleDoc(null)}>
                <X size={15} />
              </button>
            </div>
            <form onSubmit={handleSettleDoc}>
              <div className="modal-body">
                <div style={{ marginBottom: 12, fontSize: 13 }}>
                  <div><strong>Cari:</strong> {settleDoc.contactTitle}</div>
                  <div>
                    <strong>Kapatılacak Tutar:</strong>{' '}
                    <span style={{ color: 'var(--emerald-600)', fontWeight: 700 }}>
                      {formatCurrency(settleDoc.grandTotal)}
                    </span>
                  </div>
                </div>
                <div className="field">
                  <label>İşlem Yapılacak Kasa / Banka / POS Hesabı</label>
                  <select
                    className="select"
                    value={settleAccountId}
                    onChange={(e) => setSettleAccountId(e.target.value)}
                    required
                  >
                    {financeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name} ({formatCurrency(a.balance, a.currency)})
                      </option>
                    ))}
                  </select>
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
                  Onaylandığında belge <strong>odendi</strong> olarak işaretlenir, kasa/banka ve cari bakiye otomatik güncellenir.
                </p>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setSettleDoc(null)}>
                  Vazgeç
                </button>
                <button type="submit" className="btn btn-emerald" disabled={settling}>
                  <CheckCircle2 size={14} />{' '}
                  {settling
                    ? 'İşleniyor...'
                    : settleDoc.docType === 'satis_fatura'
                    ? 'Tahsilatı Onayla & Kapat'
                    : 'Ödemeyi Onayla & Kapat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Yazdırılabilir A4 e-Fatura / e-Arşiv / Teklif Önizleme Modal */}
      {previewDoc && (() => {
        const previewItems: DocumentLineItem[] = JSON.parse(previewDoc.itemsJson || '[]');
        const vatGroups: Record<number, { matrah: number; kdv: number }> = {};
        for (const it of previewItems) {
          const c = calcLine(it);
          const r = Number(it.vatRate || 0);
          if (!vatGroups[r]) vatGroups[r] = { matrah: 0, kdv: 0 };
          vatGroups[r].matrah += c.net;
          vatGroups[r].kdv += c.vat;
        }
        const previewContact = contacts.find((c) => c.id === previewDoc.contactId);
        return (
          <div className="modal-backdrop">
            <div className="modal-card" style={{ maxWidth: 820 }}>
              <div className="modal-header">
                <h3>
                  {DOC_TYPE_LABELS[previewDoc.docType]} Önizleme · {previewDoc.docNo}
                </h3>
                <button type="button" className="erp-menu-toggle" onClick={() => setPreviewDoc(null)}>
                  <X size={15} />
                </button>
              </div>
              <div className="modal-body">
                <div className="print-sheet">
                  <div className="print-head">
                    <div>
                      <h2 style={{ margin: 0 }}>{DOC_TYPE_LABELS[previewDoc.docType].toUpperCase()}</h2>
                      <div className="erp-toolbar-sub">
                        Belge No: <strong>{previewDoc.docNo}</strong> · Depo:{' '}
                        {previewDoc.warehouseCode}
                      </div>
                      {(previewDoc.docType === 'satis_fatura' || previewDoc.docType === 'alis_fatura') && (
                        <div style={{ fontSize: 11, color: '#475569', marginTop: 4, fontFamily: 'monospace' }}>
                          GİB e-Belge Senaryo: TICARIFATURA · ETTN: {buildEttn(previewDoc.docNo, previewDoc.createdAt)}
                        </div>
                      )}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div>
                        Tarih: <strong>{previewDoc.docDate}</strong>
                      </div>
                      {previewDoc.dueDate && <div>Vade: {previewDoc.dueDate}</div>}
                      <div>Ödeme: {labelPaymentMethod(previewDoc.paymentMethod)}</div>
                    </div>
                  </div>

                  <div style={{ marginBottom: 14, fontSize: 13 }}>
                    <strong>Sayın:</strong> {previewDoc.contactTitle}
                    {previewContact?.taxNumber && (
                      <div style={{ fontSize: 12, color: '#475569' }}>
                        VD / VKN: {previewContact.taxOffice || '-'} / {previewContact.taxNumber}
                        {previewContact.address ? ` · ${previewContact.address}` : ''}
                      </div>
                    )}
                  </div>

                  <table className="erp-table">
                    <thead>
                      <tr>
                        <th>Kod</th>
                        <th>Mal / Hizmet Açıklaması</th>
                        <th className="num">Miktar</th>
                        <th className="num">Birim Fiyat</th>
                        <th className="num">İsk.%</th>
                        <th className="num">KDV%</th>
                        <th className="num">Satır Toplamı</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewItems.map((item, idx) => (
                        <tr key={idx}>
                          <td className="code-cell">{item.code}</td>
                          <td>{item.name}</td>
                          <td className="num">
                            {item.qty} {item.unit}
                          </td>
                          <td className="num">{formatCurrency(item.unitPrice)}</td>
                          <td className="num">%{item.discountRate || 0}</td>
                          <td className="num">%{item.vatRate}</td>
                          <td className="num">{formatCurrency(item.lineTotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div
                    style={{
                      marginTop: 16,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 16,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ maxWidth: 420, fontSize: 12, color: 'var(--text-secondary)' }}>
                      {Object.keys(vatGroups).length > 0 && (
                        <div style={{ marginBottom: 8 }}>
                          <strong>KDV Matrah Dağılımı:</strong>
                          {Object.entries(vatGroups).map(([rate, v]) => (
                            <div key={rate} style={{ fontFamily: 'monospace' }}>
                              %{rate} Matrah: {formatCurrency(v.matrah)} → KDV: {formatCurrency(v.kdv)}
                            </div>
                          ))}
                        </div>
                      )}
                      {previewDoc.notes && (
                        <>
                          <strong>Notlar:</strong> {previewDoc.notes}
                        </>
                      )}
                    </div>
                    <div style={{ minWidth: 240 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                        <span>Ara Toplam:</span>
                        <span className="input-mono">{formatCurrency(previewDoc.subTotal)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                        <span>İskonto Toplamı:</span>
                        <span className="input-mono">{formatCurrency(previewDoc.discountTotal)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                        <span>Hesaplanan KDV:</span>
                        <span className="input-mono">{formatCurrency(previewDoc.vatTotal)}</span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '7px 0',
                          borderTop: '2px solid var(--border-strong)',
                          fontWeight: 700,
                          fontSize: 15,
                        }}
                      >
                        <span>Genel Toplam:</span>
                        <span className="input-mono">{formatCurrency(previewDoc.grandTotal)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => window.print()}>
                  <Printer size={14} /> Yazdır / PDF Kaydet
                </button>
                <button className="btn btn-primary" onClick={() => setPreviewDoc(null)}>
                  Kapat
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

interface DocumentEditorProps {
  initialDocType: DocType;
  contacts: Contact[];
  products: Product[];
  branches: Branch[];
  financeAccounts: FinanceAccount[];
  requireUser: () => Promise<User | null>;
  onSaved: (docType: DocType) => void;
}

export const DocumentEditorModule: React.FC<DocumentEditorProps> = ({
  initialDocType,
  contacts,
  products,
  branches,
  financeAccounts,
  requireUser,
  onSaved,
}) => {
  const { notify } = useToast();
  const [docType, setDocType] = useState<DocType>(initialDocType);
  const [docNo, setDocNo] = useState(() => {
    const pfx =
      initialDocType === 'satis_fatura'
        ? 'FAT'
        : initialDocType === 'alis_fatura'
        ? 'AFAT'
        : initialDocType === 'teklif'
        ? 'TEK'
        : 'SIP';
    return `${pfx}${new Date().getFullYear()}${String(Date.now()).slice(-5)}`;
  });
  const [docDate, setDocDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDaysISO(30));
  const [contactId, setContactId] = useState('');
  const [customContactTitle, setCustomContactTitle] = useState('');
  const [warehouseCode, setWarehouseCode] = useState(branches[0]?.code || 'MRK-01');
  const [paymentMethod, setPaymentMethod] =
    useState<CommercialDocument['paymentMethod']>('acik_hesap');
  const [accountId, setAccountId] = useState(financeAccounts[0]?.id || '');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [lines, setLines] = useState<DocumentLineItem[]>([
    {
      productId: '',
      code: '',
      name: '',
      qty: 1,
      unit: 'Adet',
      unitPrice: 0,
      vatRate: 20,
      discountRate: 0,
      lineTotal: 0,
    },
  ]);

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        productId: '',
        code: '',
        name: '',
        qty: 1,
        unit: 'Adet',
        unitPrice: 0,
        vatRate: 20,
        discountRate: 0,
        lineTotal: 0,
      },
    ]);
  };

  const updateLineProduct = (index: number, prodId: string) => {
    const p = products.find((x) => x.id === prodId);
    setLines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (!p) return { ...row, productId: '' };
        const price =
          docType === 'alis_fatura' || docType === 'verilen_siparis' ? p.buyPrice : p.sellPrice;
        const updated = {
          ...row,
          productId: p.id,
          code: p.code,
          name: p.name,
          unit: p.unit,
          unitPrice: price,
          vatRate: p.vatRate,
        };
        return { ...updated, lineTotal: calcLine(updated).gross };
      })
    );
  };

  const updateLineField = (
    index: number,
    field: keyof DocumentLineItem,
    val: string | number
  ) => {
    setLines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next = { ...row, [field]: val } as DocumentLineItem;
        return { ...next, lineTotal: calcLine(next).gross };
      })
    );
  };

  const removeLine = (index: number) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const totals = lines.reduce(
    (acc, item) => {
      const c = calcLine(item);
      acc.subTotal += c.net;
      acc.discountTotal += c.discount;
      acc.vatTotal += c.vat;
      acc.grandTotal += c.gross;
      return acc;
    },
    { subTotal: 0, discountTotal: 0, vatTotal: 0, grandTotal: 0 }
  );

  const selectedContactObj = contacts.find((c) => c.id === contactId);
  const projectedBalance = (selectedContactObj?.balance || 0) + totals.grandTotal;
  const riskExceeded =
    Boolean(selectedContactObj) &&
    docType === 'satis_fatura' &&
    paymentMethod === 'acik_hesap' &&
    (selectedContactObj?.riskLimit || 0) > 0 &&
    projectedBalance > (selectedContactObj?.riskLimit || 0);

  const handleSaveDocument = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const validLines = lines.filter((l) => l.name.trim() && l.qty > 0);
    if (validLines.length === 0) {
      notify('Lütfen en az bir geçerli stok veya hizmet satırı girin.', 'error');
      return;
    }

    const selectedContact = contacts.find((c) => c.id === contactId);
    const contactTitle = (selectedContact?.title || customContactTitle || 'Genel Cari').trim();

    if (riskExceeded && selectedContact) {
      const ok = window.confirm(
        `RİSK LİMİTİ AŞIMI!\n${selectedContact.title} carisinin risk limiti ${formatCurrency(
          selectedContact.riskLimit
        )}.\nBu fatura sonrası bakiye ${formatCurrency(
          projectedBalance
        )} olacak.\nYine de kaydetmek istiyor musunuz?`
      );
      if (!ok) return;
    }

    const user = await requireUser();
    if (!user) return;

    setSaving(true);
    const now = Date.now();
    const batch = writeBatch(db);

    try {
      const docRef = doc(collection(db, 'documents'));
      const isInvoice = docType === 'satis_fatura' || docType === 'alis_fatura';
      const isImmediatePaid = isInvoice && paymentMethod !== 'acik_hesap';

      batch.set(docRef, {
        ownerId: user.uid,
        docNo: docNo.trim().slice(0, 40),
        docType,
        docDate,
        dueDate: dueDate || docDate,
        contactId: selectedContact?.id || '',
        contactTitle: contactTitle.slice(0, 160),
        warehouseCode: (warehouseCode || 'MRK-01').slice(0, 32),
        paymentMethod,
        status: isImmediatePaid ? 'odendi' : isInvoice ? 'onaylandi' : 'bekliyor',
        sourceDocNo: '',
        itemsJson: JSON.stringify(validLines).slice(0, 15000),
        subTotal: Number(totals.subTotal.toFixed(2)),
        vatTotal: Number(totals.vatTotal.toFixed(2)),
        discountTotal: Number(totals.discountTotal.toFixed(2)),
        grandTotal: Number(totals.grandTotal.toFixed(2)),
        notes: notes.trim().slice(0, 500),
        createdAt: now,
        updatedAt: now,
      });

      // Fatura veya İrsaliye ise stok bakiyelerini güncelle
      if (isInvoice || docType === 'irsaliye') {
        for (const line of validLines) {
          if (!line.productId) continue;
          const prod = products.find((p) => p.id === line.productId);
          if (prod && prod.itemType !== 'hizmet') {
            const qtyDelta = docType === 'alis_fatura' ? Number(line.qty) : -Number(line.qty);
            batch.update(doc(db, 'products', prod.id), {
              stockQty: prod.stockQty + qtyDelta,
              updatedAt: now,
            });
          }
        }
      }

      // Açık hesap faturada cari bakiyeyi güncelle; peşin/kart faturada kasa/banka hareketini işle
      if (isInvoice) {
        if (paymentMethod === 'acik_hesap' && selectedContact) {
          const balDelta =
            docType === 'satis_fatura' ? totals.grandTotal : -totals.grandTotal;
          batch.update(doc(db, 'contacts', selectedContact.id), {
            balance: Number((selectedContact.balance + balDelta).toFixed(2)),
            updatedAt: now,
          });
        } else if (isImmediatePaid && totals.grandTotal > 0) {
          const acc = financeAccounts.find((a) => a.id === accountId) || financeAccounts[0];
          const txRef = doc(collection(db, 'financeTransactions'));
          batch.set(txRef, {
            ownerId: user.uid,
            voucherNo: `FIN-${String(now).slice(-6)}`,
            txType: docType === 'satis_fatura' ? 'tahsilat' : 'tediye',
            direction: docType === 'satis_fatura' ? 'giris' : 'cikis',
            txDate: docDate,
            dueDate: docDate,
            accountId: acc?.id || '',
            accountName: (acc?.name || 'Merkez Kasa').slice(0, 120),
            contactId: selectedContact?.id || '',
            contactTitle: contactTitle.slice(0, 160),
            expenseCategory: '',
            amount: Number(totals.grandTotal.toFixed(2)),
            currency: 'TRY',
            status: 'tamamlandi',
            serialNo: docNo.trim().slice(0, 40),
            description: `${docNo} peşin fatura kapatması`,
            createdAt: now,
            updatedAt: now,
          });
          if (acc) {
            const accDelta =
              docType === 'satis_fatura' ? totals.grandTotal : -totals.grandTotal;
            batch.update(doc(db, 'financeAccounts', acc.id), {
              balance: Number((acc.balance + accDelta).toFixed(2)),
              updatedAt: now,
            });
          }
        }
      }

      await batch.commit();
      onSaved(docType);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'documents');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        handleSaveDocument();
      } else if (e.key === 'F4') {
        e.preventDefault();
        addLine();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <form onSubmit={handleSaveDocument}>
      {riskExceeded && selectedContactObj && (
        <div className="erp-alert erp-alert-error" role="alert" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} />
            <span>
              <strong>Cari Risk Limiti Aşılıyor!</strong> {selectedContactObj.title} — Limit:{' '}
              {formatCurrency(selectedContactObj.riskLimit)} · Fatura Sonrası Bakiye:{' '}
              <strong>{formatCurrency(projectedBalance)}</strong>
            </span>
          </div>
        </div>
      )}
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">FAT201</span>
          <div>
            <h2>{DOC_TYPE_LABELS[docType]} Giriş Fişi</h2>
            <span className="erp-toolbar-sub">
              Çok satırlı belge girişi · Kaydettiğinizde stok ve cari/kasa bakiyeleri otomatik işlenir
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button type="button" className="btn btn-secondary" onClick={addLine}>
            + Satır Ekle <span className="kbd-hint-light">F4</span>
          </button>
          <button type="submit" className="btn btn-amber" disabled={saving}>
            <Save size={14} /> {saving ? 'Kaydediliyor...' : 'Belgeyi Kaydet (F2)'}
          </button>
        </div>
      </div>

      <div className="form-panel">
        <div className="form-grid">
          <div className="field">
            <label>Belge Türü</label>
            <select
              className="select"
              value={docType}
              onChange={(e) => setDocType(e.target.value as DocType)}
            >
              <option value="satis_fatura">Satış Faturası</option>
              <option value="alis_fatura">Alış Faturası</option>
              <option value="teklif">Verilen Teklif</option>
              <option value="alinan_siparis">Alınan Sipariş (Müşteri)</option>
              <option value="verilen_siparis">Verilen Sipariş (Tedarikçi)</option>
              <option value="irsaliye">Sevk İrsaliyesi</option>
            </select>
          </div>
          <div className="field">
            <label>Belge / Seri No *</label>
            <input
              className="input input-mono"
              required
              value={docNo}
              onChange={(e) => setDocNo(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Belge Tarihi *</label>
            <input
              className="input"
              type="date"
              required
              value={docDate}
              onChange={(e) => setDocDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Vade Tarihi</label>
            <input
              className="input"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Kayıtlı Cari Hesap Seç</label>
            <select
              className="select"
              value={contactId}
              onChange={(e) => setContactId(e.target.value)}
            >
              <option value="">-- Manuel Cari Ünvan Gir --</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </select>
          </div>
          {!contactId && (
            <div className="field">
              <label>Cari Ünvanı (Serbest Giriş)</label>
              <input
                className="input"
                placeholder="Örn: Yıldız Mühendislik Ltd. Şti."
                value={customContactTitle}
                onChange={(e) => setCustomContactTitle(e.target.value)}
              />
            </div>
          )}
          <div className="field">
            <label>Çıkış / Giriş Deposu</label>
            <select
              className="select"
              value={warehouseCode}
              onChange={(e) => setWarehouseCode(e.target.value)}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.code}>
                  {b.code} · {b.name}
                </option>
              ))}
              {branches.length === 0 && <option value="MRK-01">MRK-01 · Merkez Depo</option>}
            </select>
          </div>
          <div className="field">
            <label>Ödeme Şekli</label>
            <select
              className="select"
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(e.target.value as CommercialDocument['paymentMethod'])
              }
            >
              <option value="acik_hesap">Açık Hesap (Vadeli Cariye İşle)</option>
              <option value="nakit">Peşin Nakit (Kasaya İşle)</option>
              <option value="kredi_karti">Kredi Kartı / POS</option>
              <option value="havale_eft">Banka Havale / EFT</option>
            </select>
          </div>
          {paymentMethod !== 'acik_hesap' && (
            <div className="field">
              <label>Tahsilat / Ödeme Hesabı</label>
              <select
                className="select"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {financeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
                {financeAccounts.length === 0 && <option value="">Merkez Kasa</option>}
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="grid-card" style={{ marginBottom: 12 }}>
        <div className="table-scroll">
          <table className="erp-table">
            <thead>
              <tr>
                <th style={{ width: 220 }}>Stoktan Seç</th>
                <th>Kalem Açıklaması *</th>
                <th style={{ width: 90 }}>Miktar</th>
                <th style={{ width: 85 }}>Birim</th>
                <th style={{ width: 120 }}>Birim Fiyat</th>
                <th style={{ width: 80 }}>İsk.%</th>
                <th style={{ width: 85 }}>KDV%</th>
                <th className="num" style={{ width: 135 }}>
                  Satır Toplamı
                </th>
                <th style={{ width: 45 }} />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => (
                <tr key={idx}>
                  <td>
                    <select
                      className="select"
                      style={{ width: '100%' }}
                      value={line.productId}
                      onChange={(e) => updateLineProduct(idx, e.target.value)}
                    >
                      <option value="">-- Serbest Kalem --</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.name} ({p.stockQty})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="input"
                      style={{ width: '100%' }}
                      placeholder="Mal veya hizmet adı..."
                      value={line.name}
                      onChange={(e) => updateLineField(idx, 'name', e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      className="input input-mono"
                      style={{ width: '100%' }}
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={line.qty}
                      onChange={(e) => updateLineField(idx, 'qty', Number(e.target.value))}
                    />
                  </td>
                  <td>
                    <input
                      className="input"
                      style={{ width: '100%' }}
                      value={line.unit}
                      onChange={(e) => updateLineField(idx, 'unit', e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      className="input input-mono"
                      style={{ width: '100%' }}
                      type="number"
                      min={0}
                      step="0.01"
                      value={line.unitPrice}
                      onChange={(e) => updateLineField(idx, 'unitPrice', Number(e.target.value))}
                    />
                  </td>
                  <td>
                    <input
                      className="input input-mono"
                      style={{ width: '100%' }}
                      type="number"
                      min={0}
                      max={100}
                      value={line.discountRate}
                      onChange={(e) =>
                        updateLineField(idx, 'discountRate', Number(e.target.value))
                      }
                    />
                  </td>
                  <td>
                    <select
                      className="select"
                      style={{ width: '100%' }}
                      value={line.vatRate}
                      onChange={(e) => updateLineField(idx, 'vatRate', Number(e.target.value))}
                    >
                      <option value={20}>%20</option>
                      <option value={10}>%10</option>
                      <option value={1}>%1</option>
                      <option value={0}>%0</option>
                    </select>
                  </td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {formatCurrency(line.lineTotal)}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => removeLine(idx)}
                      disabled={lines.length <= 1}
                    >
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="split-2">
        <div className="form-panel">
          <div className="field">
            <label>Belge Açıklaması / Sevk &amp; e-Fatura Notu</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="İrsaliye yerine geçer / banka IBAN veya teslimat notu..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="form-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span>Mal / Hizmet Ara Toplamı:</span>
            <strong className="input-mono">{formatCurrency(totals.subTotal)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span>Satır İskontoları Toplamı:</span>
            <strong className="input-mono">{formatCurrency(totals.discountTotal)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <span>Hesaplanan KDV Toplamı:</span>
            <strong className="input-mono">{formatCurrency(totals.vatTotal)}</strong>
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              paddingTop: 10,
              borderTop: '2px solid var(--border-strong)',
              fontSize: 17,
              fontWeight: 700,
            }}
          >
            <span>GENEL TOPLAM:</span>
            <span className="input-mono" style={{ color: 'var(--brand-blue)' }}>
              {formatCurrency(totals.grandTotal)}
            </span>
          </div>
        </div>
      </div>
    </form>
  );
};
