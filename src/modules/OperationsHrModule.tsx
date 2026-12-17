import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Building2,
  Cog,
  FilePlus2,
  PlayCircle,
  Plus,
  Trash2,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  BomOrPartItem,
  Branch,
  Contact,
  Employee,
  OperationRecord,
  Product,
  addDaysISO,
  formatCurrency,
  todayISO,
} from '../types';

interface OperationsProps {
  operations: OperationRecord[];
  products: Product[];
  contacts: Contact[];
  employees: Employee[];
  branches: Branch[];
  activeBranch: string;
  requireUser: () => Promise<User | null>;
}

export const OperationsModule: React.FC<OperationsProps> = ({
  operations,
  products,
  contacts,
  employees,
  branches,
  activeBranch,
  requireUser,
}) => {
  const [kindFilter, setKindFilter] = useState<'ALL' | OperationRecord['opKind']>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    opNo: `SRV-${String(Date.now()).slice(-5)}`,
    opKind: 'teknik_servis' as OperationRecord['opKind'],
    title: '',
    contactTitle: '',
    serialOrProductCode: '',
    status: 'acik' as OperationRecord['status'],
    priority: 'normal' as OperationRecord['priority'],
    assignedStaff: employees[0]?.fullName || '',
    branchCode: branches[0]?.code || 'MRK-01',
    serviceFee: 0,
    notes: '',
  });
  const [parts, setParts] = useState<BomOrPartItem[]>([]);

  const visibleOps = operations.filter((o) => {
    if (activeBranch !== 'ALL' && o.branchCode !== activeBranch) return false;
    if (kindFilter !== 'ALL' && o.opKind !== kindFilter) return false;
    return true;
  });

  const addPartRow = () => {
    const firstProd = products[0];
    setParts((prev) => [
      ...prev,
      {
        productId: firstProd?.id || '',
        code: firstProd?.code || 'PARCA-01',
        name: firstProd?.name || 'Yedek Parça / Hammadde',
        qty: 1,
        unitCost: firstProd?.buyPrice || 0,
      },
    ]);
  };

  const estimatedCost = parts.reduce((s, p) => s + p.qty * p.unitCost, 0);

  const handleSaveOp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.serialOrProductCode.trim()) return;
    const user = await requireUser();
    if (!user) return;
    setSaving(true);
    const now = Date.now();
    try {
      await setDoc(doc(collection(db, 'operations')), {
        ownerId: user.uid,
        opNo: form.opNo.trim().slice(0, 40),
        opKind: form.opKind,
        title: form.title.trim().slice(0, 160),
        contactTitle: form.contactTitle.trim().slice(0, 160),
        serialOrProductCode: form.serialOrProductCode.trim().slice(0, 80),
        status: form.status,
        priority: form.priority,
        assignedStaff: form.assignedStaff.trim().slice(0, 120),
        branchCode: (form.branchCode || 'MRK-01').slice(0, 32),
        componentsJson: JSON.stringify(parts).slice(0, 10000),
        estimatedCost: Number(estimatedCost.toFixed(2)),
        serviceFee: Math.max(0, Number(form.serviceFee) || 0),
        notes: form.notes.trim().slice(0, 600),
        createdAt: now,
        updatedAt: now,
      });
      setModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'operations');
    } finally {
      setSaving(false);
    }
  };

  const updateOpStatus = async (op: OperationRecord, nextStatus: OperationRecord['status']) => {
    const user = await requireUser();
    if (!user) return;
    try {
      await updateDoc(doc(db, 'operations', op.id), {
        status: nextStatus,
        updatedAt: Date.now(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `operations/${op.id}`);
    }
  };

  // Üretim reçetesini / emrini çalıştır: hammaddeleri stoktan düş, mamulü stoğa ekle
  const executeProductionRun = async (op: OperationRecord) => {
    const user = await requireUser();
    if (!user) return;
    const now = Date.now();
    const batch = writeBatch(db);
    try {
      const comps: BomOrPartItem[] = JSON.parse(op.componentsJson || '[]');
      for (const c of comps) {
        const rawProd = products.find((p) => p.id === c.productId || p.code === c.code);
        if (rawProd && rawProd.itemType !== 'hizmet') {
          batch.update(doc(db, 'products', rawProd.id), {
            stockQty: rawProd.stockQty - Number(c.qty),
            updatedAt: now,
          });
        }
      }
      const targetProd = products.find(
        (p) => p.code.toLowerCase() === op.serialOrProductCode.toLowerCase()
      );
      if (targetProd) {
        batch.update(doc(db, 'products', targetProd.id), {
          stockQty: targetProd.stockQty + 1,
          updatedAt: now,
        });
      }
      batch.update(doc(db, 'operations', op.id), {
        status: 'tamamlandi',
        updatedAt: now,
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'operations/production');
    }
  };

  // Teknik servis iş emrinden tek tıkla satış faturası oluştur
  const billServiceTicket = async (op: OperationRecord) => {
    const user = await requireUser();
    if (!user) return;
    const now = Date.now();
    const fee = op.serviceFee > 0 ? op.serviceFee : op.estimatedCost;
    const vat = Number((fee * 0.2).toFixed(2));
    const grand = Number((fee + vat).toFixed(2));
    const batch = writeBatch(db);
    try {
      batch.set(doc(collection(db, 'documents')), {
        ownerId: user.uid,
        docNo: `SFAT${new Date().getFullYear()}${String(now).slice(-5)}`,
        docType: 'satis_fatura',
        docDate: todayISO(),
        dueDate: addDaysISO(15),
        contactId: '',
        contactTitle: (op.contactTitle || 'Teknik Servis Müşterisi').slice(0, 160),
        warehouseCode: op.branchCode,
        paymentMethod: 'acik_hesap',
        status: 'onaylandi',
        sourceDocNo: op.opNo,
        itemsJson: JSON.stringify([
          {
            productId: '',
            code: op.opNo,
            name: `${op.title} (${op.serialOrProductCode})`,
            qty: 1,
            unit: 'Hizmet',
            unitPrice: fee,
            vatRate: 20,
            discountRate: 0,
            lineTotal: grand,
          },
        ]),
        subTotal: fee,
        vatTotal: vat,
        discountTotal: 0,
        grandTotal: grand,
        notes: `${op.opNo} teknik servis iş emrinden faturalandırıldı.`,
        createdAt: now,
        updatedAt: now,
      });
      batch.update(doc(db, 'operations', op.id), {
        status: 'teslim_edildi',
        updatedAt: now,
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'operations/billing');
    }
  };

  const handleDeleteOp = async (op: OperationRecord) => {
    if (!window.confirm(`${op.opNo} kaydını silmek istiyor musunuz?`)) return;
    const user = await requireUser();
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'operations', op.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `operations/${op.id}`);
    }
  };

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">SRV100</span>
          <div>
            <h2>Teknik Servis İş Emirleri &amp; Üretim Reçeteleri (BOM)</h2>
            <span className="erp-toolbar-sub">
              Arıza/cihaz seri takibi, yedek parça kullanımı, ürün ağacı reçeteleri ve stok entegreli üretim
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button
            className="btn btn-secondary"
            onClick={() => {
              setForm({
                ...form,
                opKind: 'uretim_recetesi',
                opNo: `BOM-${String(Date.now()).slice(-5)}`,
                serialOrProductCode: products[0]?.code || 'STK-1001',
              });
              setParts([]);
              setModalOpen(true);
            }}
          >
            <Cog size={14} /> Yeni Üretim Reçetesi / Emri
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              setForm({
                ...form,
                opKind: 'teknik_servis',
                opNo: `SRV-${String(Date.now()).slice(-5)}`,
                serialOrProductCode: '',
              });
              setParts([]);
              setModalOpen(true);
            }}
          >
            <Wrench size={14} /> Yeni Teknik Servis İş Emri
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <select
          className="select"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
        >
          <option value="ALL">Tüm Kayıtlar (Teknik Servis + Üretim BOM)</option>
          <option value="teknik_servis">Sadece Teknik Servis İş Emirleri</option>
          <option value="uretim_recetesi">Üretim Reçeteleri (BOM)</option>
          <option value="uretim_emri">Aktif Üretim Emirleri</option>
        </select>
      </div>

      <div className="grid-card">
        <div className="table-scroll">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Kayıt No</th>
                <th>Tür</th>
                <th>Başlık / Arıza / Reçete</th>
                <th>Seri No / Mamul Kodu</th>
                <th>Müşteri / Birim</th>
                <th>Sorumlu / Şube</th>
                <th className="num">Parça Maliyeti</th>
                <th className="num">Servis Tutarı</th>
                <th>Durum</th>
                <th>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {visibleOps.map((op) => (
                <tr key={op.id}>
                  <td className="code-cell">{op.opNo}</td>
                  <td>
                    <span
                      className={`badge ${
                        op.opKind === 'teknik_servis' ? 'badge-blue' : 'badge-amber'
                      }`}
                    >
                      {op.opKind.replace('_', ' ')}
                    </span>
                  </td>
                  <td>
                    <strong>{op.title}</strong>
                  </td>
                  <td className="input-mono">{op.serialOrProductCode}</td>
                  <td>{op.contactTitle || '-'}</td>
                  <td>
                    {op.assignedStaff || '-'} ({op.branchCode})
                  </td>
                  <td className="num">{formatCurrency(op.estimatedCost)}</td>
                  <td className="num">{formatCurrency(op.serviceFee)}</td>
                  <td>
                    <select
                      className="select"
                      style={{ height: 26, fontSize: 11.5 }}
                      value={op.status}
                      onChange={(e) =>
                        updateOpStatus(op, e.target.value as OperationRecord['status'])
                      }
                    >
                      <option value="acik">Açık</option>
                      <option value="islemde">İşlemde</option>
                      <option value="parca_bekliyor">Parça Bekliyor</option>
                      <option value="tamamlandi">Tamamlandı</option>
                      <option value="teslim_edildi">Teslim / Faturalandı</option>
                    </select>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {op.opKind === 'teknik_servis' && op.status !== 'teslim_edildi' && (
                        <button
                          className="btn btn-emerald btn-sm"
                          title="Servis Faturası Oluştur"
                          onClick={() => billServiceTicket(op)}
                        >
                          <FilePlus2 size={12} /> Faturala
                        </button>
                      )}
                      {op.opKind !== 'teknik_servis' && (
                        <button
                          className="btn btn-amber btn-sm"
                          title="Hammaddeleri stoktan düş ve 1 adet mamul üret"
                          onClick={() => executeProductionRun(op)}
                        >
                          <PlayCircle size={12} /> Üretimi İşle
                        </button>
                      )}
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDeleteOp(op)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {visibleOps.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-state">
                    <h3>Kayıtlı iş emri veya üretim reçetesi bulunmuyor</h3>
                    <p>Yeni Teknik Servis İş Emri veya Üretim Reçetesi oluşturabilirsiniz.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="modal-backdrop">
          <form className="modal-card" style={{ maxWidth: 740 }} onSubmit={handleSaveOp}>
            <div className="modal-header">
              <h3>
                {form.opKind === 'teknik_servis'
                  ? 'SRV101 · Teknik Servis İş Emri Kartı'
                  : 'URT101 · Üretim Reçetesi (BOM) & Üretim Emri'}
              </h3>
              <button type="button" className="erp-menu-toggle" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>Kayıt Türü</label>
                  <select
                    className="select"
                    value={form.opKind}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        opKind: e.target.value as OperationRecord['opKind'],
                      })
                    }
                  >
                    <option value="teknik_servis">Teknik Servis İş Emri</option>
                    <option value="uretim_recetesi">Üretim Reçetesi (BOM)</option>
                    <option value="uretim_emri">Üretim İş Emri</option>
                  </select>
                </div>
                <div className="field">
                  <label>Evrak No *</label>
                  <input
                    className="input input-mono"
                    required
                    value={form.opNo}
                    onChange={(e) => setForm({ ...form, opNo: e.target.value })}
                  />
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>
                    {form.opKind === 'teknik_servis'
                      ? 'Cihaz & Arıza Tanımı *'
                      : 'Reçete / Mamul Üretim Başlığı *'}
                  </label>
                  <input
                    className="input"
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>
                    {form.opKind === 'teknik_servis'
                      ? 'Cihaz Seri No / IMEI *'
                      : 'Üretilecek Mamul Stok Kodu *'}
                  </label>
                  <input
                    className="input input-mono"
                    required
                    placeholder={form.opKind === 'teknik_servis' ? 'SN-99120' : 'STK-1001'}
                    value={form.serialOrProductCode}
                    onChange={(e) =>
                      setForm({ ...form, serialOrProductCode: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label>Müşteri / Cari</label>
                  <input
                    className="input"
                    list="op-contacts-list"
                    value={form.contactTitle}
                    onChange={(e) => setForm({ ...form, contactTitle: e.target.value })}
                  />
                  <datalist id="op-contacts-list">
                    {contacts.map((c) => (
                      <option key={c.id} value={c.title} />
                    ))}
                  </datalist>
                </div>
                <div className="field">
                  <label>Sorumlu Teknisyen / Personel</label>
                  <input
                    className="input"
                    value={form.assignedStaff}
                    onChange={(e) => setForm({ ...form, assignedStaff: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Servis / İşçilik Ücreti (₺)</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min={0}
                    value={form.serviceFee}
                    onChange={(e) => setForm({ ...form, serviceFee: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div style={{ marginTop: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                  }}
                >
                  <strong>Kullanılan Yedek Parça / Hammadde Bileşenleri (BOM)</strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={addPartRow}
                  >
                    <Plus size={12} /> Bileşen Ekle
                  </button>
                </div>
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Stok Kartı</th>
                      <th style={{ width: 95 }}>Miktar</th>
                      <th className="num" style={{ width: 120 }}>
                        Birim Maliyet
                      </th>
                      <th style={{ width: 40 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((pt, idx) => (
                      <tr key={idx}>
                        <td>
                          <select
                            className="select"
                            style={{ width: '100%' }}
                            value={pt.productId}
                            onChange={(e) => {
                              const found = products.find((x) => x.id === e.target.value);
                              if (!found) return;
                              setParts((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        productId: found.id,
                                        code: found.code,
                                        name: found.name,
                                        unitCost: found.buyPrice,
                                      }
                                    : r
                                )
                              );
                            }}
                          >
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.code} · {p.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            className="input input-mono"
                            style={{ width: '100%' }}
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={pt.qty}
                            onChange={(e) =>
                              setParts((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, qty: Number(e.target.value) } : r
                                )
                              )
                            }
                          />
                        </td>
                        <td className="num">{formatCurrency(pt.unitCost)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => setParts((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 size={11} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ textAlign: 'right', marginTop: 8, fontWeight: 700 }}>
                  Hesaplanan Parça/Hammadde Maliyeti: {formatCurrency(estimatedCost)}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>
                Vazgeç
              </button>
              <button type="submit" className="btn btn-amber" disabled={saving}>
                Kaydet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

interface HrBranchesProps {
  employees: Employee[];
  branches: Branch[];
  requireUser: () => Promise<User | null>;
}

export const HrBranchesModule: React.FC<HrBranchesProps> = ({
  employees,
  branches,
  requireUser,
}) => {
  const [branchModal, setBranchModal] = useState(false);
  const [bForm, setBForm] = useState({
    code: 'SUB-02',
    name: '',
    type: 'sube' as Branch['type'],
    city: 'İstanbul',
    manager: '',
    phone: '',
  });

  const [empModal, setEmpModal] = useState(false);
  const [eForm, setEForm] = useState({
    code: 'PER-003',
    fullName: '',
    department: 'Satış & Pazarlama',
    roleTitle: 'Satış Temsilcisi',
    branchCode: branches[0]?.code || 'MRK-01',
    phone: '',
    email: '',
    monthlySalary: 42000,
    startDate: todayISO(),
    status: 'aktif' as Employee['status'],
  });
  const [saving, setSaving] = useState(false);

  const saveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bForm.code.trim() || !bForm.name.trim()) return;
    const user = await requireUser();
    if (!user) return;
    setSaving(true);
    const now = Date.now();
    try {
      await setDoc(doc(collection(db, 'branches')), {
        ownerId: user.uid,
        code: bForm.code.trim().slice(0, 32),
        name: bForm.name.trim().slice(0, 120),
        type: bForm.type,
        city: bForm.city.trim().slice(0, 60),
        manager: bForm.manager.trim().slice(0, 100),
        phone: bForm.phone.trim().slice(0, 30),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      setBranchModal(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'branches');
    } finally {
      setSaving(false);
    }
  };

  const saveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eForm.fullName.trim()) return;
    const user = await requireUser();
    if (!user) return;
    setSaving(true);
    const now = Date.now();
    try {
      await setDoc(doc(collection(db, 'employees')), {
        ownerId: user.uid,
        code: eForm.code.trim().slice(0, 32),
        fullName: eForm.fullName.trim().slice(0, 120),
        department: eForm.department.trim().slice(0, 80),
        roleTitle: eForm.roleTitle.trim().slice(0, 80),
        branchCode: (eForm.branchCode || 'MRK-01').slice(0, 32),
        phone: eForm.phone.trim().slice(0, 30),
        email: eForm.email.trim().slice(0, 120),
        monthlySalary: Math.max(0, Number(eForm.monthlySalary) || 0),
        startDate: eForm.startDate,
        status: eForm.status,
        createdAt: now,
        updatedAt: now,
      });
      setEmpModal(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'employees');
    } finally {
      setSaving(false);
    }
  };

  const totalPayroll = employees
    .filter((x) => x.status === 'aktif')
    .reduce((s, x) => s + x.monthlySalary, 0);

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">IKP100</span>
          <div>
            <h2>Personel / İK Yönetimi &amp; Çoklu Şube / Depo Organizasyonu</h2>
            <span className="erp-toolbar-sub">
              Şube, mağaza ve depo tanımları · Personel özlük, departman ve aylık maaş tahakkuk özeti
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button
            className="btn btn-secondary"
            onClick={() => {
              setBForm({ ...bForm, code: `SUB-0${branches.length + 1}`, name: '' });
              setBranchModal(true);
            }}
          >
            <Building2 size={14} /> Yeni Şube / Depo Kartı
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              setEForm({
                ...eForm,
                code: `PER-00${employees.length + 1}`,
                fullName: '',
                branchCode: branches[0]?.code || 'MRK-01',
              });
              setEmpModal(true);
            }}
          >
            <UserPlus size={14} /> Yeni Personel Kartı
          </button>
        </div>
      </div>

      <div className="split-2">
        <div className="grid-card">
          <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-light)' }}>
            <strong>Personel &amp; İK Listesi ({employees.length})</strong>
          </div>
          <div className="table-scroll">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Sicil</th>
                  <th>Ad Soyad</th>
                  <th>Departman / Görev</th>
                  <th>Şube</th>
                  <th className="num">Aylık Maaş</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {employees.map((emp) => (
                  <tr key={emp.id}>
                    <td className="code-cell">{emp.code}</td>
                    <td>
                      <strong>{emp.fullName}</strong>
                    </td>
                    <td>
                      {emp.department} · {emp.roleTitle}
                    </td>
                    <td>{emp.branchCode}</td>
                    <td className="num">{formatCurrency(emp.monthlySalary)}</td>
                    <td>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          const u = await requireUser();
                          if (!u) return;
                          try {
                            await deleteDoc(doc(db, 'employees', emp.id));
                          } catch (err) {
                            handleFirestoreError(err, OperationType.DELETE, `employees/${emp.id}`);
                          }
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </td>
                  </tr>
                ))}
                {employees.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                      Kayıtlı personel bulunmuyor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="table-footer">
            <span>Aktif Personel Maaş Yükü:</span>
            <strong>{formatCurrency(totalPayroll)} / Ay</strong>
          </div>
        </div>

        <div className="grid-card">
          <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-light)' }}>
            <strong>Şube, Mağaza &amp; Depo Birimleri ({branches.length})</strong>
          </div>
          <div className="table-scroll">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Birim Kodu</th>
                  <th>Şube / Depo Adı</th>
                  <th>Tür</th>
                  <th>Şehir / Sorumlu</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {branches.map((b) => (
                  <tr key={b.id}>
                    <td className="code-cell">{b.code}</td>
                    <td>
                      <strong>{b.name}</strong>
                    </td>
                    <td>
                      <span className="badge badge-blue">{b.type}</span>
                    </td>
                    <td>
                      {b.city} {b.manager ? `· ${b.manager}` : ''}
                    </td>
                    <td>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          const u = await requireUser();
                          if (!u) return;
                          try {
                            await deleteDoc(doc(db, 'branches', b.id));
                          } catch (err) {
                            handleFirestoreError(err, OperationType.DELETE, `branches/${b.id}`);
                          }
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </td>
                  </tr>
                ))}
                {branches.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                      Kayıtlı şube veya depo bulunmuyor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {branchModal && (
        <div className="modal-backdrop">
          <form className="modal-card" style={{ maxWidth: 480 }} onSubmit={saveBranch}>
            <div className="modal-header">
              <h3>SUB101 · Yeni Şube / Mağaza / Depo Tanımı</h3>
              <button
                type="button"
                className="erp-menu-toggle"
                onClick={() => setBranchModal(false)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>Birim Kodu *</label>
                  <input
                    className="input input-mono"
                    required
                    value={bForm.code}
                    onChange={(e) => setBForm({ ...bForm, code: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Birim Türü</label>
                  <select
                    className="select"
                    value={bForm.type}
                    onChange={(e) =>
                      setBForm({ ...bForm, type: e.target.value as Branch['type'] })
                    }
                  >
                    <option value="sube">Merkez / Şube</option>
                    <option value="depo">Lojistik Depo</option>
                    <option value="magaza">Perakende Mağaza</option>
                    <option value="atolye">Teknik Servis / Üretim Atölyesi</option>
                  </select>
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Şube / Depo Adı *</label>
                  <input
                    className="input"
                    required
                    value={bForm.name}
                    onChange={(e) => setBForm({ ...bForm, name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Şehir *</label>
                  <input
                    className="input"
                    required
                    value={bForm.city}
                    onChange={(e) => setBForm({ ...bForm, city: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Birim Sorumlusu</label>
                  <input
                    className="input"
                    value={bForm.manager}
                    onChange={(e) => setBForm({ ...bForm, manager: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setBranchModal(false)}
              >
                Vazgeç
              </button>
              <button type="submit" className="btn btn-amber" disabled={saving}>
                Kaydet
              </button>
            </div>
          </form>
        </div>
      )}

      {empModal && (
        <div className="modal-backdrop">
          <form className="modal-card" style={{ maxWidth: 520 }} onSubmit={saveEmployee}>
            <div className="modal-header">
              <h3>IKP101 · Yeni Personel Özlük Kartı</h3>
              <button type="button" className="erp-menu-toggle" onClick={() => setEmpModal(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>Sicil Kodu *</label>
                  <input
                    className="input input-mono"
                    required
                    value={eForm.code}
                    onChange={(e) => setEForm({ ...eForm, code: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Bağlı Şube</label>
                  <select
                    className="select"
                    value={eForm.branchCode}
                    onChange={(e) => setEForm({ ...eForm, branchCode: e.target.value })}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.code}>
                        {b.code} · {b.name}
                      </option>
                    ))}
                    {branches.length === 0 && <option value="MRK-01">MRK-01</option>}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Ad Soyad *</label>
                  <input
                    className="input"
                    required
                    value={eForm.fullName}
                    onChange={(e) => setEForm({ ...eForm, fullName: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Departman</label>
                  <input
                    className="input"
                    value={eForm.department}
                    onChange={(e) => setEForm({ ...eForm, department: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Görev / Ünvan</label>
                  <input
                    className="input"
                    value={eForm.roleTitle}
                    onChange={(e) => setEForm({ ...eForm, roleTitle: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Aylık Net Maaş (₺)</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min={0}
                    value={eForm.monthlySalary}
                    onChange={(e) => setEForm({ ...eForm, monthlySalary: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>İşe Giriş Tarihi</label>
                  <input
                    className="input"
                    type="date"
                    value={eForm.startDate}
                    onChange={(e) => setEForm({ ...eForm, startDate: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setEmpModal(false)}>
                Vazgeç
              </button>
              <button type="submit" className="btn btn-amber" disabled={saving}>
                Kaydet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
