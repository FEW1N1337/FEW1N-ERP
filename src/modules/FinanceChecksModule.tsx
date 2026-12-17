import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { CheckCircle2, Landmark, Plus, Receipt, Trash2, X } from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  Branch,
  Contact,
  CurrencyCode,
  FinanceAccount,
  FinanceTransaction,
  addDaysISO,
  formatCurrency,
  todayISO,
} from '../types';

interface FinanceProps {
  mode: 'FINANCE' | 'CHECKS';
  financeAccounts: FinanceAccount[];
  financeTransactions: FinanceTransaction[];
  contacts: Contact[];
  branches: Branch[];
  activeBranch: string;
  requireUser: () => Promise<User | null>;
}

export const FinanceChecksModule: React.FC<FinanceProps> = ({
  mode,
  financeAccounts,
  financeTransactions,
  contacts,
  branches,
  activeBranch,
  requireUser,
}) => {
  const [accountModal, setAccountModal] = useState(false);
  const [accForm, setAccForm] = useState({
    code: '100.02',
    name: '',
    accountType: 'kasa' as FinanceAccount['accountType'],
    currency: 'TRY' as CurrencyCode,
    iban: '',
    branchCode: branches[0]?.code || 'MRK-01',
    balance: 0,
  });

  const [txModal, setTxModal] = useState(false);
  const [txForm, setTxForm] = useState({
    voucherNo: `FIN-${String(Date.now()).slice(-6)}`,
    txType: (mode === 'CHECKS' ? 'alinan_cek' : 'tahsilat') as FinanceTransaction['txType'],
    txDate: todayISO(),
    dueDate: mode === 'CHECKS' ? addDaysISO(30) : todayISO(),
    accountId: financeAccounts[0]?.id || '',
    contactId: '',
    expenseCategory: 'Kira & Aidat',
    amount: 0,
    currency: 'TRY' as CurrencyCode,
    serialNo: '',
    description: '',
  });
  const [saving, setSaving] = useState(false);

  const visibleAccounts =
    activeBranch === 'ALL'
      ? financeAccounts
      : financeAccounts.filter((a) => a.branchCode === activeBranch);

  const checkTypes: FinanceTransaction['txType'][] = ['alinan_cek', 'verilen_cek', 'senet'];
  const visibleTxs = financeTransactions.filter((t) =>
    mode === 'CHECKS' ? checkTypes.includes(t.txType) : !checkTypes.includes(t.txType)
  );

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accForm.name.trim()) return;
    const user = await requireUser();
    if (!user) return;
    setSaving(true);
    const now = Date.now();
    try {
      await setDoc(doc(collection(db, 'financeAccounts')), {
        ownerId: user.uid,
        code: accForm.code.trim().slice(0, 32),
        name: accForm.name.trim().slice(0, 120),
        accountType: accForm.accountType,
        currency: accForm.currency,
        iban: accForm.iban.trim().slice(0, 40),
        branchCode: (accForm.branchCode || 'MRK-01').slice(0, 32),
        balance: Number(accForm.balance) || 0,
        createdAt: now,
        updatedAt: now,
      });
      setAccountModal(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'financeAccounts');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (txForm.amount <= 0) return;
    const user = await requireUser();
    if (!user) return;

    setSaving(true);
    const now = Date.now();
    const acc = financeAccounts.find((a) => a.id === txForm.accountId) || financeAccounts[0];
    const contact = contacts.find((c) => c.id === txForm.contactId);
    const isCheck = checkTypes.includes(txForm.txType);
    const direction: 'giris' | 'cikis' =
      txForm.txType === 'tahsilat' || txForm.txType === 'alinan_cek' ? 'giris' : 'cikis';

    const batch = writeBatch(db);
    try {
      batch.set(doc(collection(db, 'financeTransactions')), {
        ownerId: user.uid,
        voucherNo: txForm.voucherNo.trim().slice(0, 40),
        txType: txForm.txType,
        direction,
        txDate: txForm.txDate,
        dueDate: txForm.dueDate || txForm.txDate,
        accountId: acc?.id || '',
        accountName: (acc?.name || 'Merkez Kasa').slice(0, 120),
        contactId: contact?.id || '',
        contactTitle: (contact?.title || '').slice(0, 160),
        expenseCategory: txForm.txType === 'masraf' ? txForm.expenseCategory.slice(0, 80) : '',
        amount: Number(txForm.amount),
        currency: txForm.currency,
        status: isCheck ? 'portfoyde' : 'tamamlandi',
        serialNo: txForm.serialNo.trim().slice(0, 50),
        description: txForm.description.trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      });

      // Kasa/banka nakit hareketlerinde hesap bakiyesini hemen güncelle (çek/senet tahsil edilince işlenir)
      if (!isCheck && acc) {
        const delta = direction === 'giris' ? Number(txForm.amount) : -Number(txForm.amount);
        batch.update(doc(db, 'financeAccounts', acc.id), {
          balance: Number((acc.balance + delta).toFixed(2)),
          updatedAt: now,
        });
      }

      // Cari bağlantısı varsa cari bakiyesini güncelle
      if (contact && txForm.txType !== 'masraf') {
        const cDelta = direction === 'giris' ? -Number(txForm.amount) : Number(txForm.amount);
        batch.update(doc(db, 'contacts', contact.id), {
          balance: Number((contact.balance + cDelta).toFixed(2)),
          updatedAt: now,
        });
      }

      await batch.commit();
      setTxModal(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'financeTransactions');
    } finally {
      setSaving(false);
    }
  };

  const settleCheck = async (
    tx: FinanceTransaction,
    newStatus: FinanceTransaction['status']
  ) => {
    const user = await requireUser();
    if (!user) return;
    const now = Date.now();
    const batch = writeBatch(db);
    try {
      batch.update(doc(db, 'financeTransactions', tx.id), {
        status: newStatus,
        updatedAt: now,
      });

      if (newStatus === 'tahsil_edildi' || newStatus === 'odendi') {
        const acc =
          financeAccounts.find((a) => a.id === tx.accountId) || financeAccounts[0];
        if (acc) {
          const delta = newStatus === 'tahsil_edildi' ? tx.amount : -tx.amount;
          batch.update(doc(db, 'financeAccounts', acc.id), {
            balance: Number((acc.balance + delta).toFixed(2)),
            updatedAt: now,
          });
        }
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `financeTransactions/${tx.id}`);
    }
  };

  const handleDeleteTx = async (tx: FinanceTransaction) => {
    if (!window.confirm(`${tx.voucherNo} kaydını silmek istiyor musunuz?`)) return;
    const user = await requireUser();
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'financeTransactions', tx.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `financeTransactions/${tx.id}`);
    }
  };

  const today = todayISO();
  const overdueChecks = visibleTxs.filter(
    (t) => t.status === 'portfoyde' && t.dueDate < today
  );
  const portfolioIn = visibleTxs
    .filter((t) => t.status === 'portfoyde' && t.direction === 'giris')
    .reduce((s, t) => s + t.amount, 0);
  const portfolioOut = visibleTxs
    .filter((t) => t.status === 'portfoyde' && t.direction === 'cikis')
    .reduce((s, t) => s + t.amount, 0);

  return (
    <div>
      <div className="erp-toolbar">
        <div className="erp-toolbar-title">
          <span className="erp-screen-code">{mode === 'FINANCE' ? 'KSA100' : 'CEK100'}</span>
          <div>
            <h2>
              {mode === 'FINANCE'
                ? 'Kasa, Banka Hesapları & İşletme Masraf Fişleri'
                : 'Çek / Senet Portföyü & Vade Takip Merkezi'}
            </h2>
            <span className="erp-toolbar-sub">
              {mode === 'FINANCE'
                ? 'Nakit kasalar, banka mevduat/POS hesapları, tahsilat, tediye ve gider yönetimi'
                : 'Alınan/verilen çekler, senet vadeleri, ciro ve tek tıkla banka tahsilat kapama'}
            </span>
          </div>
        </div>
        <div className="erp-toolbar-actions">
          {mode === 'FINANCE' && (
            <button
              className="btn btn-secondary"
              onClick={() => {
                setAccForm({
                  ...accForm,
                  code: `102.0${financeAccounts.length + 1}`,
                  name: '',
                });
                setAccountModal(true);
              }}
            >
              <Landmark size={14} /> Yeni Kasa / Banka Kartı
            </button>
          )}
          <button
            className="btn btn-primary"
            onClick={() => {
              setTxForm({
                ...txForm,
                voucherNo: `${mode === 'CHECKS' ? 'CEK' : 'FIN'}-${String(Date.now()).slice(-6)}`,
                txType: mode === 'CHECKS' ? 'alinan_cek' : 'tahsilat',
                accountId: financeAccounts[0]?.id || '',
              });
              setTxModal(true);
            }}
          >
            <Plus size={14} />{' '}
            {mode === 'FINANCE' ? 'Tahsilat / Tediye / Masraf Ekle' : 'Yeni Çek / Senet Girişi'}
          </button>
        </div>
      </div>

      {mode === 'FINANCE' ? (
        <div className="kpi-strip">
          {visibleAccounts.map((acc) => (
            <div key={acc.id} className="kpi-card">
              <div className="kpi-label">
                <span>
                  {acc.code} · {acc.accountType.replace('_', ' ').toUpperCase()}
                </span>
                <span>{acc.branchCode}</span>
              </div>
              <div className="kpi-value">{formatCurrency(acc.balance, acc.currency)}</div>
              <div className="kpi-foot">{acc.name}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="kpi-strip">
          <div className="kpi-card">
            <div className="kpi-label">Portföydeki Müşteri Çek/Senetleri</div>
            <div className="kpi-value" style={{ color: 'var(--emerald-600)' }}>
              {formatCurrency(portfolioIn)}
            </div>
            <div className="kpi-foot">Tahsil bekleyen alacak evrakları</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Ödenecek Firma Çek/Senetleri</div>
            <div className="kpi-value" style={{ color: 'var(--crimson-600)' }}>
              {formatCurrency(portfolioOut)}
            </div>
            <div className="kpi-foot">Vadesi bekleyen borç evrakları</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Vadesi Geçmiş Portföy Evrakı</div>
            <div
              className="kpi-value"
              style={{ color: overdueChecks.length ? 'var(--crimson-600)' : undefined }}
            >
              {overdueChecks.length} Adet
            </div>
            <div className="kpi-foot">Bugün ({today}) itibarıyla vade kontrolü</div>
          </div>
        </div>
      )}

      <div className="grid-card">
        <div className="table-scroll">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Fiş / Bordro No</th>
                <th>Tür</th>
                <th>İşlem Tarihi</th>
                <th>Vade Tarihi</th>
                <th>Kasa / Banka</th>
                <th>Cari / Gider Kalemi</th>
                <th>Seri / Açıklama</th>
                <th className="num">Tutar</th>
                <th>Durum</th>
                <th>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {visibleTxs.map((tx) => (
                <tr key={tx.id}>
                  <td className="code-cell">{tx.voucherNo}</td>
                  <td>
                    <span
                      className={`badge ${
                        tx.direction === 'giris' ? 'badge-emerald' : 'badge-crimson'
                      }`}
                    >
                      {tx.txType.replace('_', ' ').toUpperCase()}
                    </span>
                  </td>
                  <td>{tx.txDate}</td>
                  <td
                    style={{
                      fontWeight: tx.status === 'portfoyde' && tx.dueDate < today ? 700 : 400,
                      color:
                        tx.status === 'portfoyde' && tx.dueDate < today
                          ? 'var(--crimson-600)'
                          : undefined,
                    }}
                  >
                    {tx.dueDate}
                  </td>
                  <td>{tx.accountName}</td>
                  <td>{tx.contactTitle || tx.expenseCategory || '-'}</td>
                  <td>
                    {tx.serialNo ? `[${tx.serialNo}] ` : ''}
                    {tx.description}
                  </td>
                  <td
                    className="num"
                    style={{
                      fontWeight: 700,
                      color:
                        tx.direction === 'giris' ? 'var(--emerald-600)' : 'var(--crimson-600)',
                    }}
                  >
                    {tx.direction === 'giris' ? '+' : '-'}
                    {formatCurrency(tx.amount, tx.currency)}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        tx.status === 'tamamlandi' ||
                        tx.status === 'tahsil_edildi' ||
                        tx.status === 'odendi'
                          ? 'badge-emerald'
                          : tx.status === 'karsiliksiz'
                          ? 'badge-crimson'
                          : 'badge-amber'
                      }`}
                    >
                      {tx.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {mode === 'CHECKS' && tx.status === 'portfoyde' && (
                        <>
                          {tx.direction === 'giris' ? (
                            <>
                              <button
                                className="btn btn-emerald btn-sm"
                                onClick={() => settleCheck(tx, 'tahsil_edildi')}
                              >
                                <CheckCircle2 size={12} /> Tahsil Et
                              </button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => settleCheck(tx, 'cirolandi')}
                              >
                                Cirola
                              </button>
                            </>
                          ) : (
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => settleCheck(tx, 'odendi')}
                            >
                              Ödendi İşle
                            </button>
                          )}
                        </>
                      )}
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDeleteTx(tx)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {visibleTxs.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-state">
                    <h3>Henüz finans hareketi bulunmuyor</h3>
                    <p>Sağ üstteki ekle butonu ile yeni fiş veya çek/senet bordrosu girebilirsiniz.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Yeni Kasa / Banka Kartı Modal */}
      {accountModal && (
        <div className="modal-backdrop">
          <form className="modal-card" style={{ maxWidth: 520 }} onSubmit={handleSaveAccount}>
            <div className="modal-header">
              <h3>KSA101 · Yeni Kasa / Banka / POS Hesap Kartı</h3>
              <button
                type="button"
                className="erp-menu-toggle"
                onClick={() => setAccountModal(false)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>Hesap Kodu *</label>
                  <input
                    className="input input-mono"
                    required
                    value={accForm.code}
                    onChange={(e) => setAccForm({ ...accForm, code: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Hesap Türü</label>
                  <select
                    className="select"
                    value={accForm.accountType}
                    onChange={(e) =>
                      setAccForm({
                        ...accForm,
                        accountType: e.target.value as FinanceAccount['accountType'],
                      })
                    }
                  >
                    <option value="kasa">Nakit Kasa (100)</option>
                    <option value="banka">Banka Ticari Hesap (102)</option>
                    <option value="pos_hesabi">Banka POS Hesabı (108)</option>
                  </select>
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Hesap Adı *</label>
                  <input
                    className="input"
                    required
                    placeholder="Örn: Akbank Ticari TL Hesabı"
                    value={accForm.name}
                    onChange={(e) => setAccForm({ ...accForm, name: e.target.value })}
                  />
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>IBAN (Banka Hesapları İçin)</label>
                  <input
                    className="input input-mono"
                    placeholder="TR00 0000 0000 0000 0000 0000 00"
                    value={accForm.iban}
                    onChange={(e) => setAccForm({ ...accForm, iban: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Döviz</label>
                  <select
                    className="select"
                    value={accForm.currency}
                    onChange={(e) =>
                      setAccForm({ ...accForm, currency: e.target.value as CurrencyCode })
                    }
                  >
                    <option value="TRY">TRY (₺)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Açılış Bakiyesi</label>
                  <input
                    className="input input-mono"
                    type="number"
                    step="0.01"
                    value={accForm.balance}
                    onChange={(e) => setAccForm({ ...accForm, balance: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setAccountModal(false)}
              >
                Vazgeç
              </button>
              <button type="submit" className="btn btn-amber" disabled={saving}>
                Hesabı Kaydet
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Finans / Masraf / Çek-Senet Hareketi Modal */}
      {txModal && (
        <div className="modal-backdrop">
          <form className="modal-card" style={{ maxWidth: 580 }} onSubmit={handleSaveTx}>
            <div className="modal-header">
              <h3>
                <Receipt size={14} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} />
                {mode === 'FINANCE'
                  ? 'Tahsilat / Tediye / Masraf Fişi Girişi'
                  : 'Yeni Çek / Senet Bordro Girişi'}
              </h3>
              <button type="button" className="erp-menu-toggle" onClick={() => setTxModal(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>İşlem Türü</label>
                  <select
                    className="select"
                    value={txForm.txType}
                    onChange={(e) =>
                      setTxForm({
                        ...txForm,
                        txType: e.target.value as FinanceTransaction['txType'],
                      })
                    }
                  >
                    {mode === 'FINANCE' ? (
                      <>
                        <option value="tahsilat">Cari Tahsilat (Para Girişi)</option>
                        <option value="tediye">Cari Tediye / Ödeme (Para Çıkışı)</option>
                        <option value="masraf">İşletme Masraf Fişi (Gider Çıkışı)</option>
                      </>
                    ) : (
                      <>
                        <option value="alinan_cek">Alınan Müşteri Çeki</option>
                        <option value="verilen_cek">Verilen Firma Çeki</option>
                        <option value="senet">Emre Muharrer Senet</option>
                      </>
                    )}
                  </select>
                </div>
                <div className="field">
                  <label>Fiş / Evrak No *</label>
                  <input
                    className="input input-mono"
                    required
                    value={txForm.voucherNo}
                    onChange={(e) => setTxForm({ ...txForm, voucherNo: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>İşlem Tarihi</label>
                  <input
                    className="input"
                    type="date"
                    value={txForm.txDate}
                    onChange={(e) => setTxForm({ ...txForm, txDate: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Vade Tarihi</label>
                  <input
                    className="input"
                    type="date"
                    value={txForm.dueDate}
                    onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>İlgili Kasa / Banka Hesabı</label>
                  <select
                    className="select"
                    value={txForm.accountId}
                    onChange={(e) => setTxForm({ ...txForm, accountId: e.target.value })}
                  >
                    {financeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                    {financeAccounts.length === 0 && <option value="">Merkez Kasa</option>}
                  </select>
                </div>
                {txForm.txType === 'masraf' ? (
                  <div className="field">
                    <label>Masraf Kategorisi</label>
                    <select
                      className="select"
                      value={txForm.expenseCategory}
                      onChange={(e) => setTxForm({ ...txForm, expenseCategory: e.target.value })}
                    >
                      <option value="Kira & Aidat">Kira &amp; Aidat</option>
                      <option value="Elektrik, Su, İnternet">Elektrik, Su, İnternet</option>
                      <option value="Araç Yakıt & Lojistik">Araç Yakıt &amp; Lojistik</option>
                      <option value="Personel Yemek & Ulaşım">Personel Yemek &amp; Ulaşım</option>
                      <option value="Vergi & SGK Ödemesi">Vergi &amp; SGK Ödemesi</option>
                    </select>
                  </div>
                ) : (
                  <div className="field">
                    <label>İlgili Cari Hesap</label>
                    <select
                      className="select"
                      value={txForm.contactId}
                      onChange={(e) => setTxForm({ ...txForm, contactId: e.target.value })}
                    >
                      <option value="">-- Cari Seçiniz --</option>
                      {contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="field">
                  <label>Tutar *</label>
                  <input
                    className="input input-mono"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Çek Seri No / Banka / Dekont No</label>
                  <input
                    className="input input-mono"
                    placeholder="Örn: YKB-884120"
                    value={txForm.serialNo}
                    onChange={(e) => setTxForm({ ...txForm, serialNo: e.target.value })}
                  />
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Açıklama</label>
                  <input
                    className="input"
                    value={txForm.description}
                    onChange={(e) => setTxForm({ ...txForm, description: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setTxModal(false)}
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
    </div>
  );
};
