# FEW1N Kurumsal ERP

DİA tarzı çoklu sekme (Multi-Tab Workspace) çalışma alanına ve klavye kısayollarına (`F2`, `F3/Ctrl+K`, `F4`, `F8`) sahip, web tabanlı kurumsal kaynak planlama (ERP) ve ön muhasebe sistemi.

## Kapsanan Modüller ve Ekran Kodları

- **GNL100 · Yönetim Özeti & Mali Mutabakat:** Ciro, alacak/borç (120/320), kasa/banka nakit mevcudu, kritik stoklar ve doğrulanmış net işletme pozisyonu özeti.
- **SCF100 · Cari Hesap Yönetimi:** Müşteri ve tedarikçi kartları, risk limiti, hızlı tahsilat/tediye fişi ve yazdırılabilir cari hesap ekstresi.
- **STK100 · Stok, Hizmet & Depo Envanteri:** Barkod üreticili ürün kartları, alış/satış fiyatları, KDV oranları, depo bazlı stok ve hızlı sayım giriş/çıkışı.
- **FAT100 / FAT201 / FAT202 · Fatura & İrsaliye:** Çok satırlı alış/satış faturası ve sevk irsaliyesi, otomatik stok ve cari/kasa entegrasyonu, A4 belge önizleme ve yazdırma.
- **SIP100 · Teklif & Sipariş Yönetimi:** Tekliften siparişe, siparişten tek tıkla faturaya otomatik dönüşüm.
- **POS100 · Hızlı Satış (Perakende POS):** Barkod okuyucu destekli sepet, kategori filtreleri, tek tuşla Nakit (`F2`) veya Kredi Kartı satış kapama.
- **KSA100 · Kasa, Banka & İşletme Masrafları:** Çoklu döviz kasa/banka/POS hesapları ve gider kategorili masraf fişleri.
- **CEK100 · Çek / Senet & Vade Takibi:** Alınan/verilen çek ve senet portföyü, vade kontrolü, ciro ve banka tahsilat kapama.
- **SRV100 · Teknik Servis & Üretim Reçetesi (BOM):** Arıza/seri no bazlı iş emirleri, servis faturalama, ürün ağacı reçeteleri ve stoktan hammadde düşen üretim emri.
- **IKP100 · Personel, İK & Çoklu Şube/Depo:** Şube/mağaza/depo tanımları ve personel maaş tahakkuk özeti.

## Çalıştırma

```bash
npm install
npm run build
npm start
```
