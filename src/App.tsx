import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  Unsubscribe,
  collection,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  ExternalLink,
  FileText,
  Landmark,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MoreHorizontal,
  Moon,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  ensureGoogleSignIn,
  getStandaloneSignInUrl,
  handleFirestoreError,
  isEmbeddedPreview,
  normalizeLocalhostIfNeeded,
  signOutUser,
} from './firebase';
import { seedSampleErpData } from './sampleData';
import { useToast } from './Toast';
import {
  Branch,
  CommercialDocument,
  Contact,
  DocType,
  Employee,
  FinanceAccount,
  FinanceTransaction,
  OperationRecord,
  Product,
  SCREEN_CATALOG,
  ScreenDefinition,
  ScreenKey,
  WorkspaceTab,
} from './types';
import { DashboardModule } from './modules/DashboardModule';
import { ContactsModule } from './modules/ContactsModule';
import { ProductsModule } from './modules/ProductsModule';
import { DocumentEditorModule, DocumentsListModule } from './modules/DocumentsModule';
import { PosModule } from './modules/PosModule';
import { FinanceChecksModule } from './modules/FinanceChecksModule';
import { HrBranchesModule, OperationsModule } from './modules/OperationsHrModule';
import { ReportsModule } from './modules/ReportsModule';

const INITIAL_TAB: WorkspaceTab = {
  id: 'tab-dashboard',
  screenKey: 'DASHBOARD',
  code: 'GNL100',
  title: 'Yönetim Özeti',
  closable: false,
};

export const App: React.FC = () => {
  const { notify } = useToast();
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('few1n-erp-theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore storage restrictions
    }
    return 'light';
  });
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBanner, setAuthBanner] = useState<{
    message: string;
    needsExternalBrowser: boolean;
  } | null>(null);

  const MOBILE_QUERY = '(max-width: 860px)';
  const [isMobile, setIsMobile] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [activeBranch, setActiveBranch] = useState('ALL');
  const [seeding, setSeeding] = useState(false);

  // Çoklu Sekme (Modern Multi-Tab Workspace) durumu
  const [tabs, setTabs] = useState<WorkspaceTab[]>([INITIAL_TAB]);
  const [activeTabId, setActiveTabId] = useState<string>(INITIAL_TAB.id);

  // Spotlight Hızlı Ekran Kodu Arama (SCF100, STK100, FAT201...)
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const cmdInputRef = useRef<HTMLInputElement>(null);

  // Firestore canlı koleksiyon durumları (8 koleksiyon)
  const [branches, setBranches] = useState<Branch[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [documents, setDocuments] = useState<CommercialDocument[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);
  const [financeTransactions, setFinanceTransactions] = useState<FinanceTransaction[]>([]);
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('few1n-erp-theme', theme);
    } catch {
      // ignore storage restrictions
    }
  }, [theme]);

  // Mobil / masaüstü kırılım noktası takibi
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const onChange = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) {
        setMobileMenuOpen(false);
        setMobileSearchOpen(false);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const closeMobileUi = () => {
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
  };

  const openSearch = () => {
    if (isMobile) setMobileSearchOpen(true);
    setCmdOpen(true);
    setTimeout(() => cmdInputRef.current?.focus(), 30);
  };

  useEffect(() => {
    if (normalizeLocalhostIfNeeded()) return;

    let unsubs: Unsubscribe[] = [];

    const cleanupListeners = () => {
      for (const fn of unsubs) {
        fn();
      }
      unsubs = [];
    };

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      cleanupListeners();
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setBranches([]);
        setContacts([]);
        setProducts([]);
        setDocuments([]);
        setFinanceAccounts([]);
        setFinanceTransactions([]);
        setOperations([]);
        setEmployees([]);
        return;
      }

      setAuthBanner(null);
      const uid = currentUser.uid;

      const subscribeCollection = <T extends { id: string; createdAt?: number }>(
        colName: string,
        setter: React.Dispatch<React.SetStateAction<T[]>>
      ) => {
        const q = query(collection(db, colName), where('ownerId', '==', uid));
        const unsub = onSnapshot(
          q,
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) }) as T)
              .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
            setter(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, colName)
        );
        unsubs.push(unsub);
      };

      subscribeCollection<Branch>('branches', setBranches);
      subscribeCollection<Contact>('contacts', setContacts);
      subscribeCollection<Product>('products', setProducts);
      subscribeCollection<CommercialDocument>('documents', setDocuments);
      subscribeCollection<FinanceAccount>('financeAccounts', setFinanceAccounts);
      subscribeCollection<FinanceTransaction>('financeTransactions', setFinanceTransactions);
      subscribeCollection<OperationRecord>('operations', setOperations);
      subscribeCollection<Employee>('employees', setEmployees);
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const requireUser = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    const res = await ensureGoogleSignIn();
    if (!res.user) {
      setAuthBanner({
        message:
          res.errorMessage ||
          'Verileri kaydetmek için lütfen Google hesabınızla oturum açın.',
        needsExternalBrowser: Boolean(res.needsExternalBrowser || isEmbeddedPreview()),
      });
      return null;
    }
    setAuthBanner(null);
    return res.user;
  }, []);

  const openScreenTab = useCallback(
    (
      screenKey: ScreenKey,
      docType?: DocType,
      sourceDoc?: CommercialDocument
    ) => {
      if (screenKey === 'DOC_EDITOR') {
        const dt = docType || 'satis_fatura';
        const code =
          dt === 'alis_fatura'
            ? 'FAT202'
            : dt === 'teklif'
            ? 'TEK201'
            : dt === 'alinan_siparis' || dt === 'verilen_siparis'
            ? 'SIP201'
            : 'FAT201';
        const titleMap: Record<DocType, string> = {
          satis_fatura: 'Yeni Satış Faturası',
          alis_fatura: 'Yeni Alış Faturası',
          teklif: 'Yeni Teklif Fişi',
          alinan_siparis: 'Yeni Müşteri Siparişi',
          verilen_siparis: 'Yeni Tedarikçi Siparişi',
          pos_satis: 'POS Satış',
          irsaliye: 'Yeni Sevk İrsaliyesi',
        };
        const newId = `tab-editor-${Date.now()}`;
        const newTab: WorkspaceTab = {
          id: newId,
          screenKey: 'DOC_EDITOR',
          code,
          title: titleMap[dt],
          closable: true,
          payload: { initialDocType: dt, sourceDoc },
        };
        setTabs((prev) => [...prev, newTab]);
        setActiveTabId(newId);
        return;
      }

      const def = SCREEN_CATALOG.find((s) => s.screenKey === screenKey);
      const tabId = `tab-${screenKey.toLowerCase()}`;
      setTabs((prev) => {
        const exists = prev.find((t) => t.id === tabId);
        if (exists) return prev;
        return [
          ...prev,
          {
            id: tabId,
            screenKey,
            code: def?.code || 'ERP100',
            title: def?.title || screenKey,
            closable: screenKey !== 'DASHBOARD',
          },
        ];
      });
      setActiveTabId(tabId);
    },
    []
  );

  const closeTab = (tabId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === tabId);
      if (idx === -1 || !prev[idx].closable) return prev;
      const nextTabs = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) {
        const fallback = nextTabs[Math.max(0, idx - 1)] || INITIAL_TAB;
        setActiveTabId(fallback.id);
      }
      return nextTabs;
    });
  };

  const handleSeedDemo = async () => {
    const u = await requireUser();
    if (!u) return;
    setSeeding(true);
    try {
      await seedSampleErpData(u.uid);
      notify('Örnek veriler çalışma alanınıza yüklendi.');
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        cmdInputRef.current?.focus();
        setCmdOpen(true);
      } else if (e.key === 'F3') {
        e.preventDefault();
        cmdInputRef.current?.focus();
        setCmdOpen(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        window.print();
      } else if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setMobileSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const matchedScreens: ScreenDefinition[] = SCREEN_CATALOG.filter((s) => {
    if (!cmdQuery.trim()) return true;
    const q = cmdQuery.toLowerCase();
    return (
      s.code.toLowerCase().includes(q) ||
      s.title.toLowerCase().includes(q) ||
      s.keywords.toLowerCase().includes(q)
    );
  });

  const activeTab = tabs.find((t) => t.id === activeTabId) || INITIAL_TAB;
  const userInitial = (user?.displayName || user?.email || 'F').trim().charAt(0).toUpperCase();

  const navItems: {
    group: string;
    items: { key: ScreenKey; code: string; label: string; icon: React.ReactNode; docType?: DocType }[];
  }[] = [
    {
      group: 'Genel & Perakende',
      items: [
        { key: 'DASHBOARD', code: 'GNL100', label: 'Yönetim Özeti', icon: <LayoutDashboard size={16} /> },
        { key: 'REPORTS', code: 'RPR100', label: 'Mali Tablolar & KDV', icon: <BarChart3 size={16} /> },
        { key: 'POS', code: 'POS100', label: 'Hızlı Satış (POS)', icon: <ShoppingCart size={16} /> },
      ],
    },
    {
      group: 'Ticari Yönetimi',
      items: [
        { key: 'CONTACTS', code: 'SCF100', label: 'Cari Hesaplar', icon: <Users size={16} /> },
        { key: 'PRODUCTS', code: 'STK100', label: 'Stok & Depolar', icon: <Boxes size={16} /> },
        { key: 'INVOICES', code: 'FAT100', label: 'Faturalar & İrsaliye', icon: <FileText size={16} /> },
        {
          key: 'DOC_EDITOR',
          code: 'FAT201',
          label: 'Yeni Satış Faturası',
          icon: <Receipt size={16} />,
          docType: 'satis_fatura',
        },
        { key: 'ORDERS_QUOTES', code: 'SIP100', label: 'Teklif & Siparişler', icon: <ClipboardList size={16} /> },
      ],
    },
    {
      group: 'Finans & Hazinedarlık',
      items: [
        { key: 'FINANCE', code: 'KSA100', label: 'Kasa, Banka & Masraf', icon: <Landmark size={16} /> },
        { key: 'CHECKS', code: 'CEK100', label: 'Çek / Senet & Vade', icon: <Receipt size={16} /> },
      ],
    },
    {
      group: 'Operasyon & Kurumsal',
      items: [
        { key: 'OPERATIONS', code: 'SRV100', label: 'Servis & Üretim BOM', icon: <Wrench size={16} /> },
        { key: 'HR_BRANCHES', code: 'IKP100', label: 'Personel & Şubeler', icon: <Building2 size={16} /> },
      ],
    },
  ];

  return (
    <div className={`erp-shell ${mobileSearchOpen ? 'mobile-search-open' : ''}`}>
      {/* Modern Frosted Üst Komut Çubuğu */}
      <header className="erp-topbar">
        <div className="erp-brand">
          <button
            id="btn-toggle-sidebar"
            className="erp-menu-toggle"
            title="Menüyü Aç / Kapat"
            onClick={() => (isMobile ? setMobileMenuOpen((p) => !p) : setSidebarOpen((p) => !p))}
          >
            <Menu size={16} />
          </button>
          <div className="erp-logo-mark">FW</div>
          <div className="erp-brand-text">
            <h1>FEW1N ERP</h1>
            <span className="erp-brand-sub">Bulut Ticari &amp; Operasyon</span>
          </div>
        </div>

        {/* Spotlight Ekran Kodu & Hızlı Komut Kutusu */}
        <div className="erp-command-box">
          <div className="erp-command-input-wrap">
            <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              ref={cmdInputRef}
              id="input-screen-launcher"
              className="erp-command-input"
              placeholder="Ekran ara... (ör. Fatura, Cari, Stok, POS, KDV)"
              value={cmdQuery}
              onFocus={() => setCmdOpen(true)}
              onBlur={() =>
                setTimeout(() => {
                  setCmdOpen(false);
                  setMobileSearchOpen(false);
                }, 160)
              }
              onChange={(e) => {
                setCmdQuery(e.target.value);
                setCmdOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matchedScreens.length > 0) {
                  const chosen = matchedScreens[0];
                  openScreenTab(chosen.screenKey, chosen.defaultDocType);
                  setCmdQuery('');
                  setCmdOpen(false);
                  closeMobileUi();
                  cmdInputRef.current?.blur();
                }
              }}
            />
            <span className="kbd-hint">Ctrl+K</span>
          </div>
          {cmdOpen && (
            <div className="erp-command-dropdown">
              {matchedScreens.map((sc) => (
                <button
                  key={`${sc.code}-${sc.title}`}
                  type="button"
                  className="erp-command-item"
                  onMouseDown={() => {
                    openScreenTab(sc.screenKey, sc.defaultDocType);
                    setCmdQuery('');
                    setCmdOpen(false);
                    closeMobileUi();
                  }}
                >
                  <div>
                    <span className="erp-screen-code">{sc.code}</span>
                    <strong>{sc.title}</strong>
                  </div>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{sc.group}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="erp-topbar-actions">
          <button
            id="btn-mobile-search"
            type="button"
            className="erp-menu-toggle mobile-only"
            title="Ekran Ara"
            onClick={openSearch}
          >
            <Search size={16} />
          </button>
          <select
            id="select-active-branch"
            className="erp-branch-select"
            value={activeBranch}
            onChange={(e) => setActiveBranch(e.target.value)}
            title="Aktif Şube / Depo Filtresi"
          >
            <option value="ALL">Tüm Şube &amp; Depolar</option>
            {branches.map((b) => (
              <option key={b.id} value={b.code}>
                {b.code} · {b.name}
              </option>
            ))}
          </select>

          <span className="erp-period-badge">2026 Mali Dönem</span>

          <button
            id="btn-theme-toggle"
            type="button"
            className="erp-menu-toggle"
            title={theme === 'light' ? 'Koyu Temaya Geç' : 'Açık Temaya Geç'}
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          >
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>

          {authReady && user ? (
            <div className="erp-user-pill">
              <span className="erp-avatar-circle">{userInitial}</span>
              <span style={{ maxWidth: 145, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.displayName || user.email}
              </span>
              <button
                id="btn-sign-out"
                className="erp-menu-toggle"
                style={{ width: 27, height: 27, borderRadius: '50%' }}
                title="Çıkış Yap"
                onClick={() => signOutUser()}
              >
                <LogOut size={13} />
              </button>
            </div>
          ) : (
            <button
              id="btn-google-signin"
              className="btn btn-primary btn-sm"
              style={{ height: 34, padding: '0 13px', borderRadius: '999px' }}
              onClick={() => requireUser()}
            >
              <LogIn size={14} /> Google ile Giriş
            </button>
          )}
        </div>
      </header>

      <div className="erp-body">
        {/* Modern Yan Navigasyon */}
        <div
          className={`mobile-overlay ${isMobile && mobileMenuOpen ? 'show' : ''}`}
          onClick={() => setMobileMenuOpen(false)}
        />
        <aside
          className={`erp-sidebar ${!isMobile && !sidebarOpen ? 'collapsed' : ''} ${
            isMobile && mobileMenuOpen ? 'mobile-open' : ''
          }`}
        >
          {navItems.map((grp) => (
            <div key={grp.group} className="erp-nav-group">
              <div className="erp-nav-group-title">{grp.group}</div>
              {grp.items.map((item) => {
                const isActive =
                  activeTab.screenKey === item.key &&
                  (!item.docType || activeTab.payload?.initialDocType === item.docType);
                return (
                  <button
                    key={item.code}
                    id={`nav-${item.code.toLowerCase()}`}
                    className={`erp-nav-btn ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      openScreenTab(item.key, item.docType);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <span className="erp-nav-btn-left">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    <span className="erp-nav-code">{item.code}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        {/* Ana Çalışma Alanı ve Modern Pill Sekme Çubuğu */}
        <main className="erp-main">
          <div className="erp-tabbar" role="tablist">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                role="tab"
                aria-selected={tab.id === activeTabId}
                className={`erp-tab ${tab.id === activeTabId ? 'active' : ''}`}
                onClick={() => setActiveTabId(tab.id)}
                onAuxClick={(e) => {
                  if (e.button === 1 && tab.closable) closeTab(tab.id, e);
                }}
              >
                <span className="erp-tab-code">{tab.code}</span>
                <span>{tab.title}</span>
                {tab.closable && (
                  <button
                    type="button"
                    className="erp-tab-close"
                    title="Sekmeyi Kapat"
                    onClick={(e) => closeTab(tab.id, e)}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="erp-menu-toggle"
              style={{ width: 29, height: 29, flexShrink: 0 }}
              title="Yeni Ekran Aç (Ctrl+K)"
              onClick={openSearch}
            >
              <Plus size={14} />
            </button>
            <div className="erp-tabbar-spacer" />
            {tabs.length > 1 && (
              <button
                type="button"
                className="erp-tabbar-clear"
                onClick={() => {
                  setTabs([INITIAL_TAB]);
                  setActiveTabId(INITIAL_TAB.id);
                }}
              >
                Diğer Sekmeleri Kapat
              </button>
            )}
          </div>

          <div className="erp-workspace">
            {(authBanner || (!user && isEmbeddedPreview())) && (
              <div className="erp-alert erp-alert-amber" role="alert">
                <div>
                  <strong>{authBanner?.message || 'Önizleme penceresi algılandı.'}</strong>{' '}
                  Gömülü pencerede Google oturum açma açılır penceresi engellenebilir.
                </div>
                <a
                  href={getStandaloneSignInUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm"
                >
                  Open in Browser to Sign In <ExternalLink size={12} />
                </a>
              </div>
            )}

            {/* Tüm açık sekmeler DOM'da korunur: sekmeler arası geçişte form verileri kaybolmaz */}
            {tabs.map((tab) => (
              <div
                key={tab.id}
                className={tab.id === activeTabId ? 'erp-tab-pane' : undefined}
                style={{ display: tab.id === activeTabId ? 'block' : 'none' }}
              >
                {tab.screenKey === 'DASHBOARD' && (
                  <DashboardModule
                    user={user}
                    contacts={contacts}
                    products={products}
                    documents={documents}
                    financeAccounts={financeAccounts}
                    financeTransactions={financeTransactions}
                    operations={operations}
                    activeBranch={activeBranch}
                    onOpenScreen={(k, dt) => openScreenTab(k, dt)}
                    onSeedSampleData={handleSeedDemo}
                    seeding={seeding}
                  />
                )}
                {tab.screenKey === 'CONTACTS' && (
                  <ContactsModule
                    contacts={contacts}
                    documents={documents}
                    financeAccounts={financeAccounts}
                    financeTransactions={financeTransactions}
                    requireUser={requireUser}
                  />
                )}
                {tab.screenKey === 'PRODUCTS' && (
                  <ProductsModule
                    products={products}
                    branches={branches}
                    documents={documents}
                    activeBranch={activeBranch}
                    requireUser={requireUser}
                  />
                )}
                {tab.screenKey === 'INVOICES' && (
                  <DocumentsListModule
                    mode="INVOICES"
                    documents={documents}
                    contacts={contacts}
                    products={products}
                    branches={branches}
                    financeAccounts={financeAccounts}
                    activeBranch={activeBranch}
                    requireUser={requireUser}
                    onOpenNewDocTab={(dt, src) => openScreenTab('DOC_EDITOR', dt, src)}
                  />
                )}
                {tab.screenKey === 'ORDERS_QUOTES' && (
                  <DocumentsListModule
                    mode="ORDERS_QUOTES"
                    documents={documents}
                    contacts={contacts}
                    products={products}
                    branches={branches}
                    financeAccounts={financeAccounts}
                    activeBranch={activeBranch}
                    requireUser={requireUser}
                    onOpenNewDocTab={(dt, src) => openScreenTab('DOC_EDITOR', dt, src)}
                  />
                )}
                {tab.screenKey === 'DOC_EDITOR' && (
                  <DocumentEditorModule
                    initialDocType={tab.payload?.initialDocType || 'satis_fatura'}
                    contacts={contacts}
                    products={products}
                    branches={branches}
                    financeAccounts={financeAccounts}
                    requireUser={requireUser}
                    onSaved={(savedType) => {
                      closeTab(tab.id);
                      if (
                        savedType === 'teklif' ||
                        savedType === 'alinan_siparis' ||
                        savedType === 'verilen_siparis'
                      ) {
                        openScreenTab('ORDERS_QUOTES');
                      } else {
                        openScreenTab('INVOICES');
                      }
                    }}
                  />
                )}
                {tab.screenKey === 'POS' && (
                  <PosModule
                    products={products}
                    contacts={contacts}
                    branches={branches}
                    financeAccounts={financeAccounts}
                    activeBranch={activeBranch}
                    requireUser={requireUser}
                  />
                )}
                {tab.screenKey === 'FINANCE' && (
                  <FinanceChecksModule
                    mode="FINANCE"
                    financeAccounts={financeAccounts}
                    financeTransactions={financeTransactions}
                    contacts={contacts}
                    branches={branches}
                    activeBranch={activeBranch}
                    requireUser={requireUser}
                  />
                )}
                {tab.screenKey === 'CHECKS' && (
                  <FinanceChecksModule
                    mode="CHECKS"
                    financeAccounts={financeAccounts}
                    financeTransactions={financeTransactions}
                    contacts={contacts}
                    branches={branches}
                    activeBranch={activeBranch}
                    requireUser={requireUser}
                  />
                )}
                {tab.screenKey === 'OPERATIONS' && (
                  <OperationsModule
                    operations={operations}
                    products={products}
                    contacts={contacts}
                    employees={employees}
                    branches={branches}
                    activeBranch={activeBranch}
                    requireUser={requireUser}
                  />
                )}
                {tab.screenKey === 'HR_BRANCHES' && (
                  <HrBranchesModule
                    employees={employees}
                    branches={branches}
                    requireUser={requireUser}
                  />
                )}
                {tab.screenKey === 'REPORTS' && (
                  <ReportsModule
                    contacts={contacts}
                    products={products}
                    documents={documents}
                    financeAccounts={financeAccounts}
                    financeTransactions={financeTransactions}
                    employees={employees}
                    activeBranch={activeBranch}
                  />
                )}
              </div>
            ))}
          </div>
        </main>
      </div>

      {/* Mobil Alt Gezinme Çubuğu */}
      <nav className="mobile-bottom-nav" aria-label="Mobil gezinme">
        {(
          [
            { key: 'DASHBOARD', label: 'Özet', icon: <LayoutDashboard size={19} /> },
            { key: 'POS', label: 'Satış', icon: <ShoppingCart size={19} /> },
            { key: 'CONTACTS', label: 'Cari', icon: <Users size={19} /> },
            { key: 'INVOICES', label: 'Fatura', icon: <FileText size={19} /> },
          ] as { key: ScreenKey; label: string; icon: React.ReactNode }[]
        ).map((b) => (
          <button
            key={b.key}
            id={`mnav-${b.key.toLowerCase()}`}
            type="button"
            className={activeTab.screenKey === b.key && !mobileMenuOpen ? 'active' : ''}
            onClick={() => {
              openScreenTab(b.key);
              closeMobileUi();
            }}
          >
            {b.icon}
            <span>{b.label}</span>
          </button>
        ))}
        <button
          id="mnav-menu"
          type="button"
          className={mobileMenuOpen ? 'active' : ''}
          onClick={() => setMobileMenuOpen((p) => !p)}
        >
          <MoreHorizontal size={19} />
          <span>Menü</span>
        </button>
      </nav>

      {/* Alt Modern Durum & Kısayol Çubuğu */}
      <footer className="erp-statusbar">
        <div className="erp-statusbar-group">
          <span>
            <span className={`status-dot ${user ? 'online' : 'guest'}`} />
            {user ? `Aktif Oturum: ${user.email}` : 'Misafir Modu (İlk kayıtta oturum açılır)'}
          </span>
          <span>Açık Sekme: {tabs.length}</span>
          <span>
            {contacts.length} Cari · {products.length} Stok · {documents.length} Belge
          </span>
        </div>
        <div className="erp-statusbar-group">
          <span><span className="kbd-hint-light">F2</span> Kaydet</span>
          <span><span className="kbd-hint-light">Ctrl+K</span> Ekran Ara</span>
          <span><span className="kbd-hint-light">F4</span> Yeni Kayıt</span>
          <span><span className="kbd-hint-light">F8</span> Yazdır</span>
        </div>
      </footer>
    </div>
  );
};
