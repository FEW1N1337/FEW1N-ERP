import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { collection, deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { ArrowDownUp, Barcode, Download, Pencil, Plus, Trash2, X } from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { Branch, Product, exportRowsToCsv, formatCurrency, todayISO } from '../types';

interface ProductsProps {
  products: Product[];
  branches: Branch[];
  activeBranch: string;
  requireUser: () => Promise<User | null>;
}

const defaultProductForm = {
  code: 'STK-1005',
  barcode: '8690001001005',
  name: '',
  category: 'Genel Ticari',
  unit: 'Adet' as Product['unit'],
  vatRate: 20 as Product['vatRate'],
  buyPrice: 0,
  sellPrice: 0,
  stockQty: 0,
  criticalQty: 5,
  warehouseCode: 'MRK-01',
  itemType: 'ticari_mal' as Product['itemType'],
};

export const ProductsModule: React.FC<ProductsProps> = ({
  products,
  branches,
  activeBranch,
  requireUser,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | Product['itemType']>('ALL');
  const [onlyCritical, setOnlyCritical] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(defaultProductForm);
  const [saving, setSaving] = useState(false);

  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<number>(10);

  const filtered = products.filter((p) => {
    if (activeBranch !== 'ALL' && p.warehouseCode !== activeBranch) return false;
    if (typeFilter !== 'ALL' && p.itemType !== typeFilter) return false;
    if (onlyCritical && (p.itemType === 'hizmet' || p.stockQty > p.criticalQty)) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.code.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const generateBarcode = () => {
    const rnd = Math.floor(100000000 + Math.random() * 899999999);
    setForm((prev) => ({ ...prev, barcode: `8690${rnd}` }));
  };

  const openNewModal = () => {
    const seq = String(products.length + 1001);
    setEditingId(null);
    setForm({
      ...defaultProductForm,
      code: `STK-${seq}`,
      barcode: `869000100${seq}`,
      warehouseCode:
        activeBranch !== 'ALL' ? activeBranch : branches[0]?.code || 'MRK-01',
    });
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingId(p.id);
    setForm({
      code: p.code,
      barcode: p.barcode,
      name: p.name,
      category: p.category,
      unit: p.unit,
      vatRate: p.vatRate,
      buyPrice: p.buyPrice,
      sellPrice: p.sellPrice,
      stockQty: p.stockQty,
      criticalQty: p.criticalQty,
      warehouseCode: p.warehouseCode,
      itemType: p.itemType,
    });
    setModalOpen(true);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!form.code.trim() || !form.name.trim()) return;
    const user = await requireUser();
    if (!user) return;

    setSaving(true);
    const now = Date.now();
    const payload = {
      ownerId: user.uid,
      code: form.code.trim().slice(0, 40),
      barcode: (form.barcode.trim() || form.code.trim()).slice(0, 64),
      name: form.name.trim().slice(0, 160),
      category: (form.category.trim() || 'Genel').slice(0, 80),
      unit: form.unit,
      vatRate: Number(form.vatRate) as Product['vatRate'],
      buyPrice: Math.max(0, Number(form.buyPrice) || 0),
      sellPrice: Math.max(0, Number(form.sellPrice) || 0),
      stockQty: Number(form.stockQty) || 0,
      criticalQty: Math.max(0, Number(form.criticalQty) || 0),
      warehouseCode: (form.warehouseCode.trim() || 'MRK-01').slice(0, 32),
      itemType: form.itemType,
      updatedAt: now,
    };

    try {
      if (editingId) {
        await updateDoc(doc(db, 'products', editingId), payload);
      } else {
        const ref = doc(collection(db, 'products'));
        await setDoc(ref, { ...payload, createdAt: now });
      }
      setModalOpen(false);
    } catch (err) {
      handleFirestoreError(
        err,
        editingId ? OperationType.UPDATE : OperationType.CREATE,
        editingId ? `products/${editingId}` : 'products'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStockAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    const user = await requireUser();
    if (!user) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'products', adjustProduct.id), {
        stockQty: adjustProduct.stockQty + Number(adjustDelta),
        updatedAt: Date.now(),
      });
      setAdjustProduct(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${adjustProduct.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Product) => {
    if (!window.confirm(`"${p.name}" stok kartını silmek istiyor musunuz?`)) return;
    const user = await requireUser();
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'products', p.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${p.id}`);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F4' && !modalOpen && !adjustProduct) {
        e.preventDefault();
        openNewModal();
      } else if (e.key === 'F2' && modalOpen) {
        e.preventDefault();
        handleSave();
      } else if (e.key === 'Escape') {
        setModalOpen(false);
        setAdjustProduct(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const totalCostValue = filtered.reduce(
    (s, p) => s + (p.stockQty > 0 ? p.stockQty * p.buyPrice : 0),
    0
  );
  const totalSellValue = filtered.reduce(
    (s, p) => s + (p.stockQty > 0 ? p.stockQty * p.sellPrice : 0),
    0
  );

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">STK100</span>
          <div>
            <h2>Stok, Hizmet &amp; Depo Envanter Kartları</h2>
            <span className="erp-toolbar-sub">
              Barkodlu stok takibi, depo miktarları, kritik stok uyarıları ve alış/satış fiyatlandırma
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button
            className="btn btn-secondary"
            onClick={() =>
              exportRowsToCsv(
                `stok-envanter-${todayISO()}.csv`,
                ['Stok Kodu', 'Barkod', 'Ürün Adı', 'Kategori', 'Depo', 'Miktar', 'Birim', 'Alış', 'Satış', 'KDV%'],
                filtered.map((p) => [
                  p.code,
                  p.barcode,
                  p.name,
                  p.category,
                  p.warehouseCode,
                  p.stockQty,
                  p.unit,
                  p.buyPrice,
                  p.sellPrice,
                  p.vatRate,
                ])
              )
            }
          >
            <Download size={14} /> CSV İndir
          </button>
          <button id="btn-new-product" className="btn btn-primary" onClick={openNewModal}>
            <Plus size={14} /> Yeni Stok Kartı <span className="kbd-hint">F4</span>
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <input
          id="input-search-products"
          className="input"
          style={{ minWidth: 260 }}
          placeholder="Stok kodu, barkod, ürün adı veya kategori ara..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="select"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
        >
          <option value="ALL">Tüm Stok Türleri</option>
          <option value="ticari_mal">Ticari Mal (153)</option>
          <option value="mamul">Mamul (152)</option>
          <option value="hammadde">Hammadde (150)</option>
          <option value="hizmet">Hizmet Kartı</option>
        </select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={onlyCritical}
            onChange={(e) => setOnlyCritical(e.target.checked)}
          />
          Sadece Kritik Stok Altındakiler
        </label>
      </div>

      <div className="grid-card">
        <div className="table-scroll">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Stok Kodu</th>
                <th>Barkod</th>
                <th>Stok / Hizmet Adı</th>
                <th>Tür / Kategori</th>
                <th>Depo</th>
                <th className="num">Alış Fiyatı</th>
                <th className="num">Satış Fiyatı</th>
                <th className="num">KDV</th>
                <th className="num">Mevcut Miktar</th>
                <th>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const isCritical = p.itemType !== 'hizmet' && p.stockQty <= p.criticalQty;
                return (
                  <tr key={p.id}>
                    <td className="code-cell">{p.code}</td>
                    <td className="input-mono" style={{ fontSize: 11.5 }}>
                      {p.barcode}
                    </td>
                    <td>
                      <strong>{p.name}</strong>
                    </td>
                    <td>
                      <span className="badge badge-neutral" style={{ marginRight: 4 }}>
                        {p.itemType.replace('_', ' ')}
                      </span>
                      {p.category}
                    </td>
                    <td>{p.warehouseCode}</td>
                    <td className="num">{formatCurrency(p.buyPrice)}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatCurrency(p.sellPrice)}
                    </td>
                    <td className="num">%{p.vatRate}</td>
                    <td
                      className="num"
                      style={{
                        fontWeight: 700,
                        color: isCritical ? 'var(--crimson-600)' : 'var(--emerald-600)',
                      }}
                    >
                      {p.itemType === 'hizmet' ? 'Hizmet' : `${p.stockQty} ${p.unit}`}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {p.itemType !== 'hizmet' && (
                          <button
                            className="btn btn-secondary btn-sm"
                            title="Hızlı Stok Giriş / Çıkış Fiși"
                            onClick={() => {
                              setAdjustProduct(p);
                              setAdjustDelta(10);
                            }}
                          >
                            <ArrowDownUp size={12} /> Giriş/Çıkış
                          </button>
                        )}
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditModal(p)}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(p)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-state">
                    <h3>Kayıtlı stok veya hizmet kartı yok</h3>
                    <p>Yeni Stok Kartı (F4) butonu ile barkodlu ürün tanımlayabilirsiniz.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>Toplam {filtered.length} kart</span>
          <div style={{ display: 'flex', gap: 18 }}>
            <span>Envanter Maliyet Değeri: {formatCurrency(totalCostValue)}</span>
            <span style={{ color: 'var(--brand-blue)' }}>
              Potansiyel Satış Değeri: {formatCurrency(totalSellValue)}
            </span>
          </div>
        </div>
      </div>

      {/* Yeni / Düzenle Stok Modal */}
      {modalOpen && (
        <div className="modal-backdrop">
          <form className="modal-card" onSubmit={handleSave}>
            <div className="modal-header">
              <h3>{editingId ? 'STK101 · Stok Kartı Düzenle' : 'STK101 · Yeni Stok / Hizmet Kartı'}</h3>
              <button type="button" className="erp-menu-toggle" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>Stok Kodu *</label>
                  <input
                    className="input input-mono"
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Barkod (EAN-13 / QR)</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input input-mono"
                      value={form.barcode}
                      onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      title="Otomatik Barkod Üret"
                      onClick={generateBarcode}
                    >
                      <Barcode size={14} />
                    </button>
                  </div>
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Stok / Hizmet Adı *</label>
                  <input
                    className="input"
                    required
                    placeholder="Örn: Endüstriyel Dokunmatik POS Terminali"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Kart Türü</label>
                  <select
                    className="select"
                    value={form.itemType}
                    onChange={(e) =>
                      setForm({ ...form, itemType: e.target.value as Product['itemType'] })
                    }
                  >
                    <option value="ticari_mal">Ticari Mal</option>
                    <option value="mamul">Üretilen Mamul</option>
                    <option value="hammadde">Hammadde / Yarı Mamul</option>
                    <option value="hizmet">Hizmet / İşçilik</option>
                  </select>
                </div>
                <div className="field">
                  <label>Kategori</label>
                  <input
                    className="input"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Birim</label>
                  <select
                    className="select"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value as Product['unit'] })}
                  >
                    <option value="Adet">Adet</option>
                    <option value="Koli">Koli</option>
                    <option value="Paket">Paket</option>
                    <option value="Kg">Kg</option>
                    <option value="Metre">Metre</option>
                    <option value="Saat">Saat</option>
                    <option value="Hizmet">Hizmet</option>
                  </select>
                </div>
                <div className="field">
                  <label>KDV Oranı (%)</label>
                  <select
                    className="select"
                    value={form.vatRate}
                    onChange={(e) =>
                      setForm({ ...form, vatRate: Number(e.target.value) as Product['vatRate'] })
                    }
                  >
                    <option value={20}>%20</option>
                    <option value={10}>%10</option>
                    <option value={1}>%1</option>
                    <option value={0}>%0 (İstisna)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Birim Alış Fiyatı (₺)</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.buyPrice}
                    onChange={(e) => setForm({ ...form, buyPrice: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Birim Satış Fiyatı (₺)</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.sellPrice}
                    onChange={(e) => setForm({ ...form, sellPrice: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Mevcut Stok Miktarı</label>
                  <input
                    className="input input-mono"
                    type="number"
                    step="0.01"
                    value={form.stockQty}
                    onChange={(e) => setForm({ ...form, stockQty: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Kritik Stok Seviyesi</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min={0}
                    value={form.criticalQty}
                    onChange={(e) => setForm({ ...form, criticalQty: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Depo / Şube Kodu</label>
                  <select
                    className="select"
                    value={form.warehouseCode}
                    onChange={(e) => setForm({ ...form, warehouseCode: e.target.value })}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.code}>
                        {b.code} · {b.name}
                      </option>
                    ))}
                    {branches.length === 0 && <option value="MRK-01">MRK-01 · Merkez Depo</option>}
                  </select>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>
                Vazgeç (Esc)
              </button>
              <button type="submit" className="btn btn-amber" disabled={saving}>
                {saving ? 'Kaydediliyor...' : 'Kaydet (F2)'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Hızlı Stok Giriş / Çıkış Modal */}
      {adjustProduct && (
        <div className="modal-backdrop">
          <form className="modal-card" style={{ maxWidth: 420 }} onSubmit={handleStockAdjustment}>
            <div className="modal-header">
              <h3>Depo Sayım / Hızlı Stok Giriş-Çıkış</h3>
              <button
                type="button"
                className="erp-menu-toggle"
                onClick={() => setAdjustProduct(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ marginTop: 0 }}>
                <strong>{adjustProduct.name}</strong> (Mevcut: {adjustProduct.stockQty}{' '}
                {adjustProduct.unit})
              </p>
              <div className="field">
                <label>Eklenecek / Düşülecek Miktar (Çıkış için eksi değer girin, örn: -5)</label>
                <input
                  className="input input-mono"
                  type="number"
                  step="0.01"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setAdjustProduct(null)}
              >
                Vazgeç
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                Stok Miktarını Güncelle
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
