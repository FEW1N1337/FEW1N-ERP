import { collection, doc, writeBatch } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';
import { addDaysISO, todayISO } from './types';

export async function seedSampleErpData(ownerId: string): Promise<void> {
  const now = Date.now();
  const today = todayISO();
  const batch = writeBatch(db);

  try {
    // 1. Şube ve Depolar
    const branches = [
      {
        code: 'MRK-01',
        name: 'Başakşehir Merkez Şube & Ana Depo',
        type: 'sube',
        city: 'İstanbul',
        manager: 'Ahmet Yılmaz',
        phone: '0212 485 00 10',
        isActive: true,
      },
      {
        code: 'IKT-DEPO',
        name: 'İkitelli OSB Lojistik Depo',
        type: 'depo',
        city: 'İstanbul',
        manager: 'Serkan Demir',
        phone: '0212 485 00 22',
        isActive: true,
      },
      {
        code: 'ANK-02',
        name: 'Ankara Bölge Satış & Teknik Servis',
        type: 'atolye',
        city: 'Ankara',
        manager: 'Elif Kaya',
        phone: '0312 395 40 15',
        isActive: true,
      },
    ];
    for (const b of branches) {
      batch.set(doc(collection(db, 'branches')), {
        ...b,
        ownerId,
        createdAt: now,
        updatedAt: now,
      });
    }

    // 2. Cari Hesaplar
    const c1Ref = doc(collection(db, 'contacts'));
    const c2Ref = doc(collection(db, 'contacts'));
    const c3Ref = doc(collection(db, 'contacts'));

    batch.set(c1Ref, {
      ownerId,
      code: '120.01.001',
      title: 'Marmara Teknoloji ve Otomasyon A.Ş.',
      contactType: 'musteri',
      taxOffice: 'İkitelli VD',
      taxNumber: '6120489123',
      phone: '0212 671 44 00',
      email: 'muhasebe@marmarateknoloji.com.tr',
      city: 'İstanbul',
      address: 'İkitelli OSB Mah. Metal İş San. Sit. 4. Blok No:12 Başakşehir',
      riskLimit: 500000,
      balance: 86400,
      currency: 'TRY',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(c2Ref, {
      ownerId,
      code: '320.01.001',
      title: 'Anadolu Endüstriyel Tedarik San. Tic. Ltd. Şti.',
      contactType: 'tedarikci',
      taxOffice: 'Ostim VD',
      taxNumber: '0680912345',
      phone: '0312 354 88 90',
      email: 'finans@anadolutedarik.com.tr',
      city: 'Ankara',
      address: 'Ostim OSB 100. Yıl Bulvarı No:84 Yenimahalle',
      riskLimit: 350000,
      balance: -42000,
      currency: 'TRY',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(c3Ref, {
      ownerId,
      code: '120.01.002',
      title: 'Kuzey Perakende Mağazacılık A.Ş.',
      contactType: 'her_ikisi',
      taxOffice: 'Maslak VD',
      taxNumber: '5980331122',
      phone: '0212 286 19 00',
      email: 'satinalma@kuzeyperakende.com.tr',
      city: 'İstanbul',
      address: 'Maslak Mah. Büyükdere Cad. No:215 Sarıyer',
      riskLimit: 250000,
      balance: 34800,
      currency: 'TRY',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    // 3. Stok ve Hizmet Kartları
    const p1Ref = doc(collection(db, 'products'));
    const p2Ref = doc(collection(db, 'products'));
    const p3Ref = doc(collection(db, 'products'));
    const p4Ref = doc(collection(db, 'products'));

    batch.set(p1Ref, {
      ownerId,
      code: 'STK-1001',
      barcode: '8690001001001',
      name: 'Endüstriyel Dokunmatik POS Terminali 15.6"',
      category: 'Donanım',
      unit: 'Adet',
      vatRate: 20,
      buyPrice: 14500,
      sellPrice: 21500,
      stockQty: 24,
      criticalQty: 5,
      warehouseCode: 'MRK-01',
      itemType: 'mamul',
      createdAt: now,
      updatedAt: now,
    });

    batch.set(p2Ref, {
      ownerId,
      code: 'STK-1002',
      barcode: '8690001001002',
      name: 'Kablosuz Karekod (2D) Barkod Okuyucu',
      category: 'Çevre Birimleri',
      unit: 'Adet',
      vatRate: 20,
      buyPrice: 1650,
      sellPrice: 2850,
      stockQty: 4,
      criticalQty: 10,
      warehouseCode: 'MRK-01',
      itemType: 'ticari_mal',
      createdAt: now,
      updatedAt: now,
    });

    batch.set(p3Ref, {
      ownerId,
      code: 'HMD-2001',
      barcode: '8690002002001',
      name: 'Alüminyum Kasa Gövde + Anakart Montaj Kiti',
      category: 'Hammadde',
      unit: 'Adet',
      vatRate: 20,
      buyPrice: 6800,
      sellPrice: 9200,
      stockQty: 40,
      criticalQty: 12,
      warehouseCode: 'IKT-DEPO',
      itemType: 'hammadde',
      createdAt: now,
      updatedAt: now,
    });

    batch.set(p4Ref, {
      ownerId,
      code: 'HZM-3001',
      barcode: '8690003003001',
      name: 'Yerinde Kurulum, Entegrasyon ve Bakım Hizmeti',
      category: 'Hizmet',
      unit: 'Saat',
      vatRate: 20,
      buyPrice: 0,
      sellPrice: 1800,
      stockQty: 0,
      criticalQty: 0,
      warehouseCode: 'MRK-01',
      itemType: 'hizmet',
      createdAt: now,
      updatedAt: now,
    });

    // 4. Kasa ve Banka Hesapları
    const kasaRef = doc(collection(db, 'financeAccounts'));
    const bankaRef = doc(collection(db, 'financeAccounts'));
    const posAccRef = doc(collection(db, 'financeAccounts'));

    batch.set(kasaRef, {
      ownerId,
      code: '100.01',
      name: 'Merkez TL Nakit Kasa',
      accountType: 'kasa',
      currency: 'TRY',
      iban: '',
      branchCode: 'MRK-01',
      balance: 68500,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(bankaRef, {
      ownerId,
      code: '102.01',
      name: 'Garanti BBVA Kurumsal Ticari Hesap',
      accountType: 'banka',
      currency: 'TRY',
      iban: 'TR42 0006 2000 4120 0006 2988 10',
      branchCode: 'MRK-01',
      balance: 345200,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(posAccRef, {
      ownerId,
      code: '108.01',
      name: 'İş Bankası Sanal & Fiziki POS Hesabı',
      accountType: 'pos_hesabi',
      currency: 'TRY',
      iban: 'TR19 0006 4000 0011 2400 8877 01',
      branchCode: 'MRK-01',
      balance: 92400,
      createdAt: now,
      updatedAt: now,
    });

    // 5. Ticari Belgeler (Satış Faturası + Alınan Sipariş + Teklif)
    const invItems = JSON.stringify([
      {
        productId: p1Ref.id,
        code: 'STK-1001',
        name: 'Endüstriyel Dokunmatik POS Terminali 15.6"',
        qty: 3,
        unit: 'Adet',
        unitPrice: 21500,
        vatRate: 20,
        discountRate: 0,
        lineTotal: 77400,
      },
      {
        productId: p4Ref.id,
        code: 'HZM-3001',
        name: 'Yerinde Kurulum, Entegrasyon ve Bakım Hizmeti',
        qty: 5,
        unit: 'Saat',
        unitPrice: 1500,
        vatRate: 20,
        discountRate: 0,
        lineTotal: 9000,
      },
    ]);

    batch.set(doc(collection(db, 'documents')), {
      ownerId,
      docNo: 'FAT202600001',
      docType: 'satis_fatura',
      docDate: today,
      dueDate: addDaysISO(30),
      contactId: c1Ref.id,
      contactTitle: 'Marmara Teknoloji ve Otomasyon A.Ş.',
      warehouseCode: 'MRK-01',
      paymentMethod: 'acik_hesap',
      status: 'onaylandi',
      sourceDocNo: '',
      itemsJson: invItems,
      subTotal: 72000,
      vatTotal: 14400,
      discountTotal: 0,
      grandTotal: 86400,
      notes: 'e-Fatura senaryosu: Ticari Fatura - 30 gün vadeli',
      createdAt: now,
      updatedAt: now,
    });

    const orderItems = JSON.stringify([
      {
        productId: p2Ref.id,
        code: 'STK-1002',
        name: 'Kablosuz Karekod (2D) Barkod Okuyucu',
        qty: 10,
        unit: 'Adet',
        unitPrice: 2850,
        vatRate: 20,
        discountRate: 0,
        lineTotal: 34200,
      },
    ]);

    batch.set(doc(collection(db, 'documents')), {
      ownerId,
      docNo: 'SIP202600001',
      docType: 'alinan_siparis',
      docDate: today,
      dueDate: addDaysISO(7),
      contactId: c3Ref.id,
      contactTitle: 'Kuzey Perakende Mağazacılık A.Ş.',
      warehouseCode: 'MRK-01',
      paymentMethod: 'acik_hesap',
      status: 'bekliyor',
      sourceDocNo: 'TEK202600001',
      itemsJson: orderItems,
      subTotal: 28500,
      vatTotal: 5700,
      discountTotal: 0,
      grandTotal: 34200,
      notes: 'Sevkiyat onayı bekliyor - tek tıkla faturaya dönüştürülebilir.',
      createdAt: now,
      updatedAt: now,
    });

    // 6. Finans & Çek/Senet Hareketleri
    batch.set(doc(collection(db, 'financeTransactions')), {
      ownerId,
      voucherNo: 'TAH-2026-001',
      txType: 'tahsilat',
      direction: 'giris',
      txDate: today,
      dueDate: today,
      accountId: bankaRef.id,
      accountName: 'Garanti BBVA Kurumsal Ticari Hesap',
      contactId: c3Ref.id,
      contactTitle: 'Kuzey Perakende Mağazacılık A.Ş.',
      expenseCategory: '',
      amount: 45000,
      currency: 'TRY',
      status: 'tamamlandi',
      serialNo: 'EFT-994120',
      description: 'Cari hesap ara tahsilatı',
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(collection(db, 'financeTransactions')), {
      ownerId,
      voucherNo: 'CEK-2026-014',
      txType: 'alinan_cek',
      direction: 'giris',
      txDate: today,
      dueDate: addDaysISO(21),
      accountId: bankaRef.id,
      accountName: 'Garanti BBVA Kurumsal Ticari Hesap',
      contactId: c1Ref.id,
      contactTitle: 'Marmara Teknoloji ve Otomasyon A.Ş.',
      expenseCategory: '',
      amount: 65000,
      currency: 'TRY',
      status: 'portfoyde',
      serialNo: 'AKBNK-7783210',
      description: 'Müşteri çeki portföyde',
      createdAt: now,
      updatedAt: now,
    });

    // 7. Teknik Servis & Üretim Reçetesi (BOM)
    batch.set(doc(collection(db, 'operations')), {
      ownerId,
      opNo: 'SRV-2026-001',
      opKind: 'teknik_servis',
      title: 'Dokunmatik POS Anakart & Güç Ünitesi Onarımı',
      contactTitle: 'Kuzey Perakende Mağazacılık A.Ş.',
      serialOrProductCode: 'SN-POS15-884920',
      status: 'islemde',
      priority: 'yuksek',
      assignedStaff: 'Murat Özkan',
      branchCode: 'MRK-01',
      componentsJson: JSON.stringify([
        {
          productId: p3Ref.id,
          code: 'HMD-2001',
          name: 'Alüminyum Kasa Gövde + Anakart Montaj Kiti',
          qty: 1,
          unitCost: 6800,
        },
      ]),
      estimatedCost: 6800,
      serviceFee: 9800,
      notes: 'Garanti dışı voltaj kaynaklı arıza; parça değişimi yapılıyor.',
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(collection(db, 'operations')), {
      ownerId,
      opNo: 'BOM-2026-001',
      opKind: 'uretim_recetesi',
      title: '15.6" Endüstriyel POS Terminali Standart Üretim Reçetesi',
      contactTitle: 'İç Üretim / Seri Montaj',
      serialOrProductCode: 'STK-1001',
      status: 'acik',
      priority: 'normal',
      assignedStaff: 'Elif Kaya',
      branchCode: 'ANK-02',
      componentsJson: JSON.stringify([
        {
          productId: p3Ref.id,
          code: 'HMD-2001',
          name: 'Alüminyum Kasa Gövde + Anakart Montaj Kiti',
          qty: 1,
          unitCost: 6800,
        },
      ]),
      estimatedCost: 6800,
      serviceFee: 0,
      notes: '1 adet STK-1001 mamul üretimi için standart reçete.',
      createdAt: now,
      updatedAt: now,
    });

    // 8. Personel Kartları
    batch.set(doc(collection(db, 'employees')), {
      ownerId,
      code: 'PER-001',
      fullName: 'Murat Özkan',
      department: 'Teknik Servis & Üretim',
      roleTitle: 'Kıdemli Sistem Teknisyeni',
      branchCode: 'MRK-01',
      phone: '0532 410 22 33',
      email: 'murat.ozkan@firma.com.tr',
      monthlySalary: 52000,
      startDate: '2024-03-01',
      status: 'aktif',
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(collection(db, 'employees')), {
      ownerId,
      code: 'PER-002',
      fullName: 'Zeynep Karaca',
      department: 'Finans & Ön Muhasebe',
      roleTitle: 'Muhasebe Uzmanı',
      branchCode: 'MRK-01',
      phone: '0533 618 90 12',
      email: 'zeynep.karaca@firma.com.tr',
      monthlySalary: 48500,
      startDate: '2023-09-15',
      status: 'aktif',
      createdAt: now,
      updatedAt: now,
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'batch/seedSampleErpData');
  }
}
