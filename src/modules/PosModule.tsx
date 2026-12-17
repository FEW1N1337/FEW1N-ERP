import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { Barcode, CreditCard, Banknote, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  Branch,
  Contact,
  DocumentLineItem,
  FinanceAccount,
  Product,
  formatCurrency,
  todayISO,
} from '../types';

interface PosProps {
  products: Product[];
  contacts: Contact[];
  branches: Branch[];
  financeAccounts: FinanceAccount[];
  activeBranch: string;
  requireUser: () => Promise<User | null>;
}

export const PosModule: React.FC<PosProps> = ({
  products,
  contacts,
  branches,
  financeAccounts,
  activeBranch,
  requireUser,
}) => {
  const [barcodeInput, setBarcodeInput] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [cart, setCart] = useState<DocumentLineItem[]>([]);
  const [contactId, setContactId] = useState('');
  const [warehouseCode, setWarehouseCode] = useState(
    activeBranch !== 'ALL' ? activeBranch : branches[0]?.code || 'MRK-01'
  );
  const [discountPercent, setDiscountPercent] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [lastReceiptNo, setLastReceiptNo] = useState<string | null>(null);
  const barcodeRef = useRef<HTMLInputElement>(null);

  const categories = Array.from(new Set(products.map((p) => p.category)));

  const visibleProducts = products.filter((p) => {
    if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
    if (barcodeInput.trim()) {
      const q = barcodeInput.toLowerCase();
      return (
        p.barcode.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const addToCart = (p: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === p.id);
      if (existing) {
        const nextQty = existing.qty + 1;
        const gross = nextQty * existing.unitPrice * (1 + existing.vatRate / 100);
        return prev.map((i) =>
          i.productId === p.id ? { ...i, qty: nextQty, lineTotal: gross } : i
        );
      }
      const gross = p.sellPrice * (1 + p.vatRate / 100);
      return [
        ...prev,
        {
          productId: p.id,
          code: p.code,
          name: p.name,
          qty: 1,
          unit: p.unit,
          unitPrice: p.sellPrice,
          vatRate: p.vatRate,
          discountRate: 0,
          lineTotal: gross,
        },
      ];
    });
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = barcodeInput.trim().toLowerCase();
    if (!q) return;
    const exact =
      products.find((p) => p.barcode.toLowerCase() === q || p.code.toLowerCase() === q) ||
      visibleProducts[0];
    if (exact) {
      addToCart(exact);
      setBarcodeInput('');
    }
  };

  const changeQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.qty + delta;
          if (nextQty <= 0) return null;
          return {
            ...item,
            qty: nextQty,
            lineTotal: nextQty * item.unitPrice * (1 + item.vatRate / 100),
          };
        })
        .filter((x): x is DocumentLineItem => x !== null)
    );
  };

  const rawSubTotal = cart.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const discountTotal = rawSubTotal * (Math.min(100, Math.max(0, discountPercent)) / 100);
  const factor = rawSubTotal > 0 ? (rawSubTotal - discountTotal) / rawSubTotal : 1;
  const subTotal = rawSubTotal - discountTotal;
  const vatTotal = cart.reduce(
    (s, i) => s + i.qty * i.unitPrice * factor * (i.vatRate / 100),
    0
  );
  const grandTotal = subTotal + vatTotal;

  const completePosSale = async (method: 'nakit' | 'kredi_karti') => {
    if (cart.length === 0 || processing) return;
    const user = await requireUser();
    if (!user) return;

    setProcessing(true);
    const now = Date.now();
    const today = todayISO();
    const receiptNo = `POS${new Date().getFullYear()}${String(now).slice(-6)}`;
    const selectedContact = contacts.find((c) => c.id === contactId);
    const contactTitle = selectedContact?.title || 'Perakende Müşteri';

    const targetAccount =
      method === 'kredi_karti'
        ? financeAccounts.find((a) => a.accountType === 'pos_hesabi') ||
          financeAccounts.find((a) => a.accountType === 'banka') ||
          financeAccounts[0]
        : financeAccounts.find((a) => a.accountType === 'kasa') || financeAccounts[0];

    const batch = writeBatch(db);
    try {
      batch.set(doc(collection(db, 'documents')), {
        ownerId: user.uid,
        docNo: receiptNo,
        docType: 'pos_satis',
        docDate: today,
        dueDate: today,
        contactId: selectedContact?.id || '',
        contactTitle: contactTitle.slice(0, 160),
        warehouseCode: (warehouseCode || 'MRK-01').slice(0, 32),
        paymentMethod: method,
        status: 'odendi',
        sourceDocNo: '',
        itemsJson: JSON.stringify(cart).slice(0, 15000),
        subTotal: Number(subTotal.toFixed(2)),
        vatTotal: Number(vatTotal.toFixed(2)),
        discountTotal: Number(discountTotal.toFixed(2)),
        grandTotal: Number(grandTotal.toFixed(2)),
        notes: 'Hızlı Satış POS Ekranı üzerinden tahsil edildi.',
        createdAt: now,
        updatedAt: now,
      });

      for (const item of cart) {
        const prod = products.find((p) => p.id === item.productId);
        if (prod && prod.itemType !== 'hizmet') {
          batch.update(doc(db, 'products', prod.id), {
            stockQty: prod.stockQty - item.qty,
            updatedAt: now,
          });
        }
      }

      if (grandTotal > 0) {
        batch.set(doc(collection(db, 'financeTransactions')), {
          ownerId: user.uid,
          voucherNo: receiptNo,
          txType: 'tahsilat',
          direction: 'giris',
          txDate: today,
          dueDate: today,
          accountId: targetAccount?.id || '',
          accountName: (
            targetAccount?.name || (method === 'nakit' ? 'Merkez Nakit Kasa' : 'POS Hesabı')
          ).slice(0, 120),
          contactId: selectedContact?.id || '',
          contactTitle: contactTitle.slice(0, 160),
          expenseCategory: '',
          amount: Number(grandTotal.toFixed(2)),
          currency: 'TRY',
          status: 'tamamlandi',
          serialNo: receiptNo,
          description: `POS hızlı satış (${method === 'nakit' ? 'Nakit' : 'Kredi Kartı'})`,
          createdAt: now,
          updatedAt: now,
        });

        if (targetAccount) {
          batch.update(doc(db, 'financeAccounts', targetAccount.id), {
            balance: Number((targetAccount.balance + grandTotal).toFixed(2)),
            updatedAt: now,
          });
        }
      }

      await batch.commit();
      setCart([]);
      setDiscountPercent(0);
      setLastReceiptNo(receiptNo);
      barcodeRef.current?.focus();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'documents/pos');
    } finally {
      setProcessing(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2' && cart.length > 0) {
        e.preventDefault();
        completePosSale('nakit');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">POS100</span>
          <div>
            <h2>Hızlı Satış / Perakende Kasa Terminali (Barkod Destekli)</h2>
            <span className="erp-toolbar-sub">
              Barkod okuyucu veya dokunmatik ürün kartları ile anında stoktan düşen perakende satış
            </span>
          </div>
        </div>
        {lastReceiptNo && (
          <span className="badge badge-emerald" style={{ fontSize: 12.5, padding: '6px 10px' }}>
            Son Kasa Fişi Onaylandı: {lastReceiptNo}
          </span>
        )}
      </div>

      <div className="pos-layout">
        <div className="form-panel">
          <form onSubmit={handleBarcodeSubmit} style={{ display: 'flex', gap: 8 }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <input
                ref={barcodeRef}
                id="input-pos-barcode"
                className="input input-mono"
                style={{ width: '100%', height: 38, paddingLeft: 34, fontSize: 13.5 }}
                placeholder="Barkod okutun veya stok kodu yazıp Enter'a basın..."
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
              />
              <Barcode
                size={16}
                style={{ position: 'absolute', left: 10, top: 11, color: 'var(--brand-blue)' }}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ height: 38 }}>
              Sepete Ekle
            </button>
          </form>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            <button
              type="button"
              className={`btn btn-sm ${categoryFilter === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCategoryFilter('ALL')}
            >
              Tümü ({products.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`btn btn-sm ${categoryFilter === cat ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="pos-product-grid">
            {visibleProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                className="pos-tile"
                onClick={() => addToCart(p)}
              >
                <div>
                  <div className="code-cell" style={{ fontSize: 11 }}>
                    {p.code}
                  </div>
                  <div className="pos-tile-name">{p.name}</div>
                </div>
                <div className="pos-tile-meta">
                  <span style={{ color: 'var(--text-muted)' }}>
                    {p.itemType === 'hizmet' ? 'Hizmet' : `Stok: ${p.stockQty}`}
                  </span>
                  <strong className="input-mono" style={{ color: 'var(--brand-blue)' }}>
                    {formatCurrency(p.sellPrice)}
                  </strong>
                </div>
              </button>
            ))}
            {visibleProducts.length === 0 && (
              <div style={{ gridColumn: '1 / -1', padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                Ürün bulunamadı. Stok Kartları (STK100) veya Örnek Veri Yükle üzerinden ürün ekleyebilirsiniz.
              </div>
            )}
          </div>
        </div>

        <div className="form-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong>
              <ShoppingCart size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              Aktif Satış Sepeti ({cart.reduce((s, i) => s + i.qty, 0)} ürün)
            </strong>
            {cart.length > 0 && (
              <button className="btn btn-danger btn-sm" onClick={() => setCart([])}>
                Sepeti Temizle
              </button>
            )}
          </div>

          <div className="form-grid" style={{ marginBottom: 10 }}>
            <div className="field">
              <label>Müşteri / Cari</label>
              <select
                className="select"
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
              >
                <option value="">Perakende Müşteri</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Çıkış Deposu</label>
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
                {branches.length === 0 && <option value="MRK-01">MRK-01</option>}
              </select>
            </div>
          </div>

          <div className="grid-card">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Ürün</th>
                  <th style={{ width: 105 }}>Adet</th>
                  <th className="num">Tutar</th>
                  <th style={{ width: 32 }} />
                </tr>
              </thead>
              <tbody>
                {cart.map((item) => (
                  <tr key={item.productId}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {formatCurrency(item.unitPrice)} + %{item.vatRate} KDV
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => changeQty(item.productId, -1)}
                        >
                          <Minus size={11} />
                        </button>
                        <span className="input-mono" style={{ minWidth: 24, textAlign: 'center' }}>
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => changeQty(item.productId, 1)}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                    </td>
                    <td className="num">{formatCurrency(item.lineTotal)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() =>
                          setCart((prev) => prev.filter((x) => x.productId !== item.productId))
                        }
                      >
                        <Trash2 size={11} />
                      </button>
                    </td>
                  </tr>
                ))}
                {cart.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                      Sepet boş. Soldan ürün seçin veya barkod okutun.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>Genel İskonto (%):</label>
            <input
              className="input input-mono"
              style={{ width: 90 }}
              type="number"
              min={0}
              max={100}
              value={discountPercent}
              onChange={(e) => setDiscountPercent(Number(e.target.value))}
            />
          </div>

          <div className="pos-total-box">
            <div>
              <div style={{ fontSize: 11.5, color: '#94a3b8' }}>ÖDENECEK TOPLAM (KDV DAHİL)</div>
              <div style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                KDV: {formatCurrency(vatTotal)} · İskonto: {formatCurrency(discountTotal)}
              </div>
            </div>
            <div className="pos-total-amount">{formatCurrency(grandTotal)}</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button
              id="btn-pos-cash"
              type="button"
              className="btn btn-emerald"
              style={{ height: 42, fontSize: 13.5 }}
              disabled={cart.length === 0 || processing}
              onClick={() => completePosSale('nakit')}
            >
              <Banknote size={16} /> Nakit Tahsilat (F2)
            </button>
            <button
              id="btn-pos-card"
              type="button"
              className="btn btn-primary"
              style={{ height: 42, fontSize: 13.5 }}
              disabled={cart.length === 0 || processing}
              onClick={() => completePosSale('kredi_karti')}
            >
              <CreditCard size={16} /> Kredi Kartı / POS
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
