import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp({
        projectId: firebaseConfig.projectId,
      });

const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    period: new Date().getFullYear(),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/executive-report', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Yetkisiz erişim: Oturum belirteci eksik.' });
      return;
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    const decoded = await adminAuth.verifyIdToken(idToken);
    const uid = decoded.uid;

    const [contactsSnap, productsSnap, docsSnap, accountsSnap, txSnap] = await Promise.all([
      adminDb.collection('contacts').where('ownerId', '==', uid).get(),
      adminDb.collection('products').where('ownerId', '==', uid).get(),
      adminDb.collection('documents').where('ownerId', '==', uid).get(),
      adminDb.collection('financeAccounts').where('ownerId', '==', uid).get(),
      adminDb.collection('financeTransactions').where('ownerId', '==', uid).get(),
    ]);

    let totalReceivables = 0;
    let totalPayables = 0;
    contactsSnap.forEach((d) => {
      const bal = Number(d.data().balance || 0);
      if (bal > 0) totalReceivables += bal;
      if (bal < 0) totalPayables += Math.abs(bal);
    });

    let inventoryValue = 0;
    let criticalStockCount = 0;
    productsSnap.forEach((d) => {
      const p = d.data();
      const qty = Number(p.stockQty || 0);
      const buy = Number(p.buyPrice || 0);
      if (qty > 0) inventoryValue += qty * buy;
      if (p.itemType !== 'hizmet' && qty <= Number(p.criticalQty || 0)) {
        criticalStockCount += 1;
      }
    });

    let salesTurnover = 0;
    let purchaseTotal = 0;
    docsSnap.forEach((d) => {
      const docData = d.data();
      if (docData.status === 'iptal') return;
      const gt = Number(docData.grandTotal || 0);
      if (docData.docType === 'satis_fatura' || docData.docType === 'pos_satis') {
        salesTurnover += gt;
      } else if (docData.docType === 'alis_fatura') {
        purchaseTotal += gt;
      }
    });

    let liquidAssets = 0;
    accountsSnap.forEach((d) => {
      const acc = d.data();
      if (acc.currency === 'TRY') {
        liquidAssets += Number(acc.balance || 0);
      }
    });

    let pendingChecksIn = 0;
    let pendingChecksOut = 0;
    txSnap.forEach((d) => {
      const t = d.data();
      if (t.status === 'portfoyde') {
        if (t.txType === 'alinan_cek' || (t.txType === 'senet' && t.direction === 'giris')) {
          pendingChecksIn += Number(t.amount || 0);
        } else if (t.txType === 'verilen_cek' || (t.txType === 'senet' && t.direction === 'cikis')) {
          pendingChecksOut += Number(t.amount || 0);
        }
      }
    });

    res.json({
      generatedAt: new Date().toISOString(),
      accountEmail: decoded.email || null,
      counts: {
        contacts: contactsSnap.size,
        products: productsSnap.size,
        documents: docsSnap.size,
        financeAccounts: accountsSnap.size,
        financeTransactions: txSnap.size,
      },
      financials: {
        salesTurnover,
        purchaseTotal,
        totalReceivables,
        totalPayables,
        inventoryValue,
        criticalStockCount,
        liquidAssets,
        pendingChecksIn,
        pendingChecksOut,
        netWorkingPosition:
          liquidAssets + totalReceivables + inventoryValue + pendingChecksIn - totalPayables - pendingChecksOut,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sunucu doğrulama hatası';
    res.status(401).json({ error: message });
  }
});

const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

app.get('*', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`FEW1N Kurumsal ERP sunucusu hazır: http://localhost:${port}`);
});
