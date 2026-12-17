import React, { useEffect, useState } from 'react';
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
  Download,
  FileSpreadsheet,
  HandCoins,
  Pencil,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  CommercialDocument,
  Contact,
  CurrencyCode,
  FinanceAccount,
  FinanceTransaction,
  exportRowsToCsv,
  formatCurrency,
  todayISO,
} from '../types';

interface ContactsProps {
  contacts: Contact[];
  documents: CommercialDocument[];
  financeAccounts: FinanceAccount[];
  financeTransactions: FinanceTransaction[];
  requireUser: () => Promise<User | null>;
}

const emptyForm = {
  code: '120.01.003',
  title: '',
  contactType: 'musteri' as Contact['contactType'],
  taxOffice: '',
  taxNumber: '',
  phone: '',
  email: '',
  city: 'İstanbul',
  address: '',
  riskLimit: 100000,
  balance: 0,
  currency: 'TRY' as CurrencyCode,
  isActive: true,
};

export const ContactsModule: React.FC<ContactsProps> = ({
  contacts,
  documents,
  financeAccounts,
  financeTransactions,
  requireUser,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | Contact['contactType']>('ALL');
  const [balanceFilter, setBalanceFilter] = useState<'ALL' | 'BORCLU' | 'ALACAKLI'>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [statementContact, setStatementContact] = useState<Contact | null>(null);
  const [paymentContact, setPaymentContact] = useState<Contact | null>(null);
  const [payDirection, setPayDirection] = useState<'tahsilat' | 'tediye'>('tahsilat');
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payAccountId, setPayAccountId] = useState<string>('');
  const [payDesc, setPayDesc] = useState<string>('');

  const filtered = contacts.filter((c) => {
    if (typeFilter !== 'ALL' && c.contactType !== typeFilter) return false;
    if (balanceFilter === 'BORCLU' && c.balance <= 0) return false;
    if (balanceFilter === 'ALACAKLI' && c.balance >= 0) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.taxNumber || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openNewModal = () => {
    const nextNum = String(contacts.length + 1).padStart(3, '0');
    setEditingId(null);
    setForm({ ...emptyForm, code: `120.01.${nextNum}` });
    setModalOpen(true);
  };

  const openEditModal = (c: Contact) => {
    setEditingId(c.id);
    setForm({
      code: c.code,
      title: c.title,
      contactType: c.contactType,
      taxOffice: c.taxOffice || '',
      taxNumber: c.taxNumber || '',
      phone: c.phone || '',
      email: c.email || '',
      city: c.city || '',
      address: c.address || '',
      riskLimit: c.riskLimit,
      balance: c.balance,
      currency: c.currency,
      isActive: c.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!form.code.trim() || !form.title.trim()) return;
    const user = await requireUser();
    if (!user) return;

    setSaving(true);
    const now = Date.now();
    const payload = {
      ownerId: user.uid,
      code: form.code.trim().slice(0, 32),
      title: form.title.trim().slice(0, 160),
      contactType: form.contactType,
      taxOffice: form.taxOffice.trim().slice(0, 80),
      taxNumber: form.taxNumber.trim().slice(0, 20),
      phone: form.phone.trim().slice(0, 30),
      email: form.email.trim().slice(0, 120),
      city: form.city.trim().slice(0, 60),
      address: form.address.trim().slice(0, 300),
      riskLimit: Math.max(0, Number(form.riskLimit) || 0),
      balance: Number(form.balance) || 0,
      currency: form.currency,
      isActive: Boolean(form.isActive),
      updatedAt: now,
    };

    try {
      if (editingId) {
        await updateDoc(doc(db, 'contacts', editingId), payload);
      } else {
        const ref = doc(collection(db, 'contacts'));
        await setDoc(ref, { ...payload, createdAt: now });
      }
      setModalOpen(false);
    } catch (err) {
      handleFirestoreError(
        err,
        editingId ? OperationType.UPDATE : OperationType.CREATE,
        editingId ? `contacts/${editingId}` : 'contacts'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (c: Contact) => {
    if (!window.confirm(`"${c.title}" cari kartını silmek istediğinize emin misiniz?`)) return;
    const user = await requireUser();
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'contacts', c.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `contacts/${c.id}`);
    }
  };

  const openPaymentModal = (c: Contact, dir: 'tahsilat' | 'tediye') => {
    setPaymentContact(c);
    setPayDirection(dir);
    setPayAmount(Math.abs(c.balance) > 0 ? Math.abs(c.balance) : 1000);
    setPayAccountId(financeAccounts[0]?.id || '');
    setPayDesc(dir === 'tahsilat' ? 'Cari hesap tahsilatı' : 'Tedarikçi cari ödemesi');
  };

  const handlePostPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentContact || payAmount <= 0) return;
    const user = await requireUser();
    if (!user) return;

    setSaving(true);
    const now = Date.now();
    const today = todayISO();
    const acc = financeAccounts.find((a) => a.id === payAccountId);
    const accountName = acc ? acc.name : 'Merkez Kasa';
    const batch = writeBatch(db);

    try {
      const txRef = doc(collection(db, 'financeTransactions'));
      const prefix = payDirection === 'tahsilat' ? 'TAH' : 'TED';
      batch.set(txRef, {
        ownerId: user.uid,
        voucherNo: `${prefix}-${String(now).slice(-6)}`,
        txType: payDirection,
        direction: payDirection === 'tahsilat' ? 'giris' : 'cikis',
        txDate: today,
        dueDate: today,
        accountId: acc?.id || '',
        accountName: accountName.slice(0, 120),
        contactId: paymentContact.id,
        contactTitle: paymentContact.title.slice(0, 160),
        expenseCategory: '',
        amount: Number(payAmount),
        currency: paymentContact.currency,
        status: 'tamamlandi',
        serialNo: '',
        description: payDesc.trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      });

      // Tahsilat müşterinin borcunu azaltır (-), Tediye tedarikçiye olan borcumuzu kapatır (+)
      const deltaContact = payDirection === 'tahsilat' ? -Number(payAmount) : Number(payAmount);
      batch.update(doc(db, 'contacts', paymentContact.id), {
        balance: paymentContact.balance + deltaContact,
        updatedAt: now,
      });

      if (acc) {
        const deltaAcc = payDirection === 'tahsilat' ? Number(payAmount) : -Number(payAmount);
        batch.update(doc(db, 'financeAccounts', acc.id), {
          balance: acc.balance + deltaAcc,
          updatedAt: now,
        });
      }

      await batch.commit();
      setPaymentContact(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'financeTransactions');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F4' && !modalOpen && !paymentContact && !statementContact) {
        e.preventDefault();
        openNewModal();
      } else if (e.key === 'F2' && modalOpen) {
        e.preventDefault();
        handleSave();
      } else if (e.key === 'Escape') {
        setModalOpen(false);
        setPaymentContact(null);
        setStatementContact(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const totalReceivable = filtered
    .filter((c) => c.balance > 0)
    .reduce((s, c) => s + c.balance, 0);
  const totalPayable = filtered
    .filter((c) => c.balance < 0)
    .reduce((s, c) => s + Math.abs(c.balance), 0);

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">SCF100</span>
          <div>
            <h2>Cari Hesap Kartları &amp; Bakiye Yönetimi</h2>
            <span className="erp-toolbar-sub">
              Müşteri / tedarikçi kartları, risk limitleri, tahsilat-tediye ve cari hesap ekstresi
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          <button
            id="btn-export-contacts"
            className="btn btn-secondary"
            onClick={() =>
              exportRowsToCsv(
                `cari-hesaplar-${todayISO()}.csv`,
                ['Cari Kodu', 'Ünvan', 'Tür', 'Vergi Dairesi', 'Vergi No', 'Şehir', 'Bakiye', 'Döviz'],
                filtered.map((c) => [
                  c.code,
                  c.title,
                  c.contactType,
                  c.taxOffice || '',
                  c.taxNumber || '',
                  c.city || '',
                  c.balance,
                  c.currency,
                ])
              )
            }
          >
            <Download size={14} /> CSV İndir
          </button>
          <button id="btn-new-contact" className="btn btn-primary" onClick={openNewModal}>
            <Plus size={14} /> Yeni Cari Kart <span className="kbd-hint">F4</span>
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <input
          id="input-search-contacts"
          className="input"
          style={{ minWidth: 250 }}
          placeholder="Cari kodu, ünvan, vergi no veya şehir ara..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="select"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
        >
          <option value="ALL">Tüm Cari Türleri</option>
          <option value="musteri">Müşteri (120)</option>
          <option value="tedarikci">Tedarikçi (320)</option>
          <option value="her_ikisi">Alıcı + Satıcı</option>
        </select>
        <select
          className="select"
          value={balanceFilter}
          onChange={(e) => setBalanceFilter(e.target.value as typeof balanceFilter)}
        >
          <option value="ALL">Tüm Bakiyeler</option>
          <option value="BORCLU">Borçlu Cariler (Alacağımız)</option>
          <option value="ALACAKLI">Alacaklı Cariler (Borcumuz)</option>
        </select>
      </div>

      <div className="grid-card">
        <div className="table-scroll">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Cari Kodu</th>
                <th>Cari Ünvanı</th>
                <th>Tür</th>
                <th>Vergi Dairesi / No</th>
                <th>Telefon / Şehir</th>
                <th className="num">Risk Limiti</th>
                <th className="num">Bakiye (B/A)</th>
                <th>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id}>
                  <td className="code-cell">{c.code}</td>
                  <td>
                    <strong>{c.title}</strong>
                  </td>
                  <td>
                    <span className="badge badge-blue">
                      {c.contactType === 'musteri'
                        ? 'Müşteri'
                        : c.contactType === 'tedarikci'
                        ? 'Tedarikçi'
                        : 'Müşteri/Ted.'}
                    </span>
                  </td>
                  <td>
                    {c.taxOffice || '-'} {c.taxNumber ? `· ${c.taxNumber}` : ''}
                  </td>
                  <td>
                    {c.phone || '-'} {c.city ? `(${c.city})` : ''}
                  </td>
                  <td className="num">{formatCurrency(c.riskLimit, c.currency)}</td>
                  <td
                    className="num"
                    style={{
                      fontWeight: 700,
                      color:
                        c.balance > 0
                          ? 'var(--emerald-600)'
                          : c.balance < 0
                          ? 'var(--crimson-600)'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {formatCurrency(Math.abs(c.balance), c.currency)}{' '}
                    {c.balance > 0 ? '(B)' : c.balance < 0 ? '(A)' : ''}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        title="Cari Ekstre"
                        onClick={() => setStatementContact(c)}
                      >
                        <FileSpreadsheet size={12} /> Ekstre
                      </button>
                      <button
                        className="btn btn-emerald btn-sm"
                        title="Tahsilat Al"
                        onClick={() => openPaymentModal(c, 'tahsilat')}
                      >
                        <HandCoins size={12} /> Tahsilat
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        title="Ödeme (Tediye) Yap"
                        onClick={() => openPaymentModal(c, 'tediye')}
                      >
                        Tediye
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => openEditModal(c)}
                        title="Düzenle"
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete(c)}
                        title="Sil"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="empty-state">
                    <h3>Kayıtlı cari hesap bulunamadı</h3>
                    <p>Yeni Cari Kart (F4) butonu ile müşteri veya tedarikçi kartı açabilirsiniz.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>Toplam {filtered.length} cari kart listeleniyor</span>
          <div style={{ display: 'flex', gap: 18 }}>
            <span style={{ color: 'var(--emerald-600)' }}>
              Toplam Borçlu (Alacağımız): {formatCurrency(totalReceivable)}
            </span>
            <span style={{ color: 'var(--crimson-600)' }}>
              Toplam Alacaklı (Borcumuz): {formatCurrency(totalPayable)}
            </span>
          </div>
        </div>
      </div>

      {/* Yeni / Düzenle Cari Modal */}
      {modalOpen && (
        <div className="modal-backdrop">
          <form className="modal-card" onSubmit={handleSave}>
            <div className="modal-header">
              <h3>{editingId ? 'SCF101 · Cari Hesap Kartı Düzenle' : 'SCF101 · Yeni Cari Hesap Kartı'}</h3>
              <button type="button" className="erp-menu-toggle" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>Cari Kodu *</label>
                  <input
                    className="input input-mono"
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Cari Türü *</label>
                  <select
                    className="select"
                    value={form.contactType}
                    onChange={(e) =>
                      setForm({ ...form, contactType: e.target.value as Contact['contactType'] })
                    }
                  >
                    <option value="musteri">Müşteri (Alıcı - 120)</option>
                    <option value="tedarikci">Tedarikçi (Satıcı - 320)</option>
                    <option value="her_ikisi">Alıcı + Satıcı</option>
                  </select>
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Cari Ünvanı / Ad Soyad *</label>
                  <input
                    className="input"
                    required
                    placeholder="Örn: Marmara Teknoloji ve Otomasyon A.Ş."
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Vergi Dairesi</label>
                  <input
                    className="input"
                    value={form.taxOffice}
                    onChange={(e) => setForm({ ...form, taxOffice: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Vergi No / TCKN</label>
                  <input
                    className="input input-mono"
                    maxLength={20}
                    value={form.taxNumber}
                    onChange={(e) => setForm({ ...form, taxNumber: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Telefon</label>
                  <input
                    className="input"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>E-Posta</label>
                  <input
                    className="input"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Şehir</label>
                  <input
                    className="input"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Döviz Birimi</label>
                  <select
                    className="select"
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value as CurrencyCode })}
                  >
                    <option value="TRY">TRY (₺)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Risk Limiti</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.riskLimit}
                    onChange={(e) => setForm({ ...form, riskLimit: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Açılış / Güncel Bakiye (+Borç / -Alacak)</label>
                  <input
                    className="input input-mono"
                    type="number"
                    step="0.01"
                    value={form.balance}
                    onChange={(e) => setForm({ ...form, balance: Number(e.target.value) })}
                  />
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Açık Adres</label>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                  />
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

      {/* Hızlı Tahsilat / Tediye Modal */}
      {paymentContact && (
        <div className="modal-backdrop">
          <form className="modal-card" style={{ maxWidth: 480 }} onSubmit={handlePostPayment}>
            <div className="modal-header">
              <h3>
                {payDirection === 'tahsilat' ? 'Cari Tahsilat Fişi' : 'Cari Tediye (Ödeme) Fişi'} ·{' '}
                {paymentContact.title}
              </h3>
              <button
                type="button"
                className="erp-menu-toggle"
                onClick={() => setPaymentContact(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>İşlenecek Kasa / Banka Hesabı</label>
                  <select
                    className="select"
                    value={payAccountId}
                    onChange={(e) => setPayAccountId(e.target.value)}
                  >
                    {financeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name} ({formatCurrency(a.balance, a.currency)})
                      </option>
                    ))}
                    {financeAccounts.length === 0 && (
                      <option value="">Varsayılan Merkez Kasa</option>
                    )}
                  </select>
                </div>
                <div className="field">
                  <label>Tutar ({paymentContact.currency}) *</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(Number(e.target.value))}
                  />
                </div>
                <div className="field">
                  <label>Güncel Cari Bakiye</label>
                  <input
                    className="input input-mono"
                    disabled
                    value={formatCurrency(paymentContact.balance, paymentContact.currency)}
                  />
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Açıklama</label>
                  <input
                    className="input"
                    value={payDesc}
                    onChange={(e) => setPayDesc(e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPaymentContact(null)}
              >
                Vazgeç
              </button>
              <button type="submit" className="btn btn-emerald" disabled={saving}>
                {saving ? 'İşleniyor...' : 'Fişi Kaydet & Bakiyeyi Güncelle'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cari Hesap Ekstresi Modal */}
      {statementContact && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 820 }}>
            <div className="modal-header">
              <h3>SCF200 · Cari Hesap Ekstresi — {statementContact.title}</h3>
              <button
                type="button"
                className="erp-menu-toggle"
                onClick={() => setStatementContact(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="print-sheet">
                <div className="print-head">
                  <div>
                    <h3 style={{ margin: 0 }}>{statementContact.title}</h3>
                    <div className="erp-toolbar-sub">
                      Cari Kodu: {statementContact.code} · VD/VN: {statementContact.taxOffice || '-'}{' '}
                      {statementContact.taxNumber || ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong>Güncel Net Bakiye</strong>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>
                      {formatCurrency(Math.abs(statementContact.balance), statementContact.currency)}{' '}
                      {statementContact.balance > 0 ? '(Borçlu)' : statementContact.balance < 0 ? '(Alacaklı)' : ''}
                    </div>
                  </div>
                </div>
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Tarih</th>
                      <th>Evrak No</th>
                      <th>İşlem Türü</th>
                      <th>Açıklama</th>
                      <th className="num">Tutar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents
                      .filter(
                        (d) =>
                          d.contactId === statementContact.id ||
                          d.contactTitle === statementContact.title
                      )
                      .map((d) => (
                        <tr key={d.id}>
                          <td>{d.docDate}</td>
                          <td className="code-cell">{d.docNo}</td>
                          <td>{d.docType.toUpperCase()}</td>
                          <td>{d.notes || d.paymentMethod}</td>
                          <td className="num">{formatCurrency(d.grandTotal)}</td>
                        </tr>
                      ))}
                    {financeTransactions
                      .filter(
                        (t) =>
                          t.contactId === statementContact.id ||
                          t.contactTitle === statementContact.title
                      )
                      .map((t) => (
                        <tr key={t.id}>
                          <td>{t.txDate}</td>
                          <td className="code-cell">{t.voucherNo}</td>
                          <td>{t.txType.toUpperCase()}</td>
                          <td>{t.description || t.accountName}</td>
                          <td className="num">{formatCurrency(t.amount, t.currency)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => window.print()}>
                <Printer size={14} /> Yazdır (F8)
              </button>
              <button className="btn btn-primary" onClick={() => setStatementContact(null)}>
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
