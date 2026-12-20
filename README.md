# <img src="public/favicon.svg" alt="HÜ-TÜFE" width="32" height="32" align="absmiddle" />&nbsp; HÜ-TÜFE — Hacettepe Öğrenci Fiyat Endeksi

Hacettepe Üniversitesi öğrencilerinin barınma, ulaşım, beslenme, spor ve eğitim harcamalarındaki tarihsel fiyat değişimlerini **TÜİK 2026 COICOP-2018** ağırlık yapısına uyumlu biçimde ölçen ve **Web TÜFE** formatında raporlayan açık veri projesi ve web uygulaması.

Resmi tarife geçmişleri (Hacettepe SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO, Ankara dolmuş), kampüs içi işletme gözlemleri ve **webtufe.com** gıda serileri tek bir Laspeyres endeks motorunda birleştirilerek Ocak 2023'ten günümüze dinamik olarak takip edilir.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Recharts](https://img.shields.io/badge/Charts-Recharts-961D29)
![Veri](https://img.shields.io/badge/Kapsam-2023--Güncel_(Otonom)-7C4FE8)
![Lisans](https://img.shields.io/badge/Lisans-MIT-green)

---

## Ekran Görüntüsü

![HÜ-TÜFE Genel Değerlendirme Raporu](docs/screenshot-overview.png)

---

## Neden bu proje?

Çoğu fiyat takibi tek bir ürün üzerinden alım gücü kıyaslaması yapar; HÜ-TÜFE ise bir öğrencinin kampüs içi ve Ankara ölçeğindeki gerçek sepetini **kurumsal enflasyon raporu** disiplininde ölçmeyi amaçlar:

- **Harcama grubu bazlı tarihsel analiz:** Manşet endeksin yanında **9 ana harcama grubunun** (Gıda, Ulaştırma, Konut & Barınma, Yemekhane & Kafe, Giyim & Ayakkabı, Spor & Kültür, Bilgi & İletişim, Alkollü İçecekler & Tütün, Eğitim) tüm aylardaki seyrini, yıllık enflasyona puan katkılarını ve aylık zam şoklarını ayrı ayrı gösterir.
- **Öğrenci Sepeti varsayılan + TÜİK 2026 kıyaslama:** Varsayılan hesaplamada Hacettepe öğrencisinin gerçek bütçe dağılımını yansıtan **Öğrenci Sepeti** ağırlıkları kullanılır; istenirse tek tıkla resmi **TÜİK 2026 COICOP-2018** normalize ağırlıklarıyla kıyaslanabilir.
- **Hacettepe öncelikli + Web TÜFE tamamlayıcı gıda serisi:** Beslenme ve market grubunda birincil veri kaynağı olarak Hacettepe Merkez Yemekhane ve Beytepe ŞOK Market gözlemleri kullanılır; günlük geçmişi kamuya açık olmayan taze gıda kalemleri ve ara aylar `webtufe.com` Gıda ve Alkolsüz İçecekler aylık serisiyle zincirlenir.
- **Sepet Gezgini (Basket Explorer):** Tüm gruplar ve alt kalemler aranabilir bir ağaç yapısında listelenir; seçilen herhangi bir kalemin (ör. *EGO Öğrenci Abonmanı*, *Beytepe 4K Yurt*, *Hacettepe Yemekhane*, *KYK Tip 6*, *Atatepe / Parlar Yurdu*) tarihsel grafiği ve kaynaklı zam tarihçesi sağdaki inceleme panelinde açılır.
- **Şeffaf güven etiketleri:** Her gözlem kaynağına göre sınıflandırılır (`Resmi / Doğrulanmış`, `Web TÜFE`, `Basın / Duyuru`, `Katalog Arşivi`, `Topluluk / Reddit`, `Tahmini Aralık`).

---

## Proje yapısı

```text
hacettepe-price-index/
├── .github/workflows/
│   └── update-prices.yml               # Günlük otonom veri toplama, doğrulama, build ve Vercel deploy
├── scripts/
│   ├── collect_prices.mjs              # Bağımlılıksız Node.js canlı web fiyat & Web TÜFE toplayıcısı
│   ├── sync_snapshots_to_prices.mjs    # prices.json + webtufe_and_weights.json senkronizer & PDF uyarıcısı
│   └── validate_data.mjs               # Yayın öncesi veri şeması ve tutarlılık doğrulayıcısı
├── data/
│   ├── prices.json                     # 17 kategori, 100+ seri, 400+ tarihli fiyat gözlemi
│   ├── webtufe_and_weights.json        # Web TÜFE aylık 4 grup serisi, alt gruplar & TÜİK 2026 ağırlıkları
│   ├── automated_snapshots.json        # Günlük cron işinin ürettiği tarihli anlık görüntüler
│   ├── DATA_SUMMARY.md                 # Tüm resmi tarifeler ve özet tablolar
│   └── CAMPUS_BUSINESSES_REPORT.md     # Kampüs işletmeleri, kantin ve otomat araştırması
├── src/
│   ├── data/
│   │   ├── academicCalibration.ts      # Cengiz & Saruç (2023) kalibrasyonu ve APA 7 kaynakça
│   │   └── indexEngine.ts              # Saf TypeScript dinamik Laspeyres endeks ve katkı motoru
│   ├── components/
│   │   ├── Header.tsx                  # Sabit üst bar, ağırlık profili seçici ve PDF yazdırma
│   │   ├── HeroReportCard.tsx          # Manşet enflasyon kartı ve özet bulgu şeridi
│   │   ├── HeadlineChartSection.tsx    # Bölüm 01: Genel endeks ve Web TÜFE / TÜİK kıyaslaması
│   │   ├── GroupComparisonSection.tsx  # Bölüm 02: Grup karşılaştırma, puan katkısı, zam şokları
│   │   ├── BasketExplorerSection.tsx   # Bölüm 03: 2 sütunlu Sepet Gezgini ve inceleme paneli
│   │   ├── FoodIntegrationSection.tsx  # Bölüm 04: Hacettepe + Web TÜFE gıda entegrasyonu
│   │   ├── MethodologySection.tsx      # Bölüm 05: Akademik kalibrasyon, TÜİK 2026 tablosu ve metodoloji
│   │   ├── ReferencesPage.tsx          # /referanslar: Z kuşağı analizi, kalibrasyon tablosu ve APA 7 kaynakça
│   │   └── Footer.tsx                  # Kaynaklar, son güncelleme tarihi ve yasal uyarı
│   ├── types/index.ts                  # Veri ve endeks şemaları
│   ├── utils/format.ts                 # Türkçe sayı, tarih ve güven etiketi biçimlendiriciler
│   └── App.tsx                         # Ana rapor düzeni
├── docs/
│   └── screenshot-overview.png         # Uygulama ekran görüntüsü
└── package.json
```

---

## Kapsanan harcama grupları ve akademik kalibrasyon ağırlıkları

Kapsanan **9 ana grup**, resmi **TÜİK 2026 COICOP-2018** sepetinin **%83,70**’ini oluşturur. HÜ-TÜFE varsayılan olarak **Cengiz & Saruç (2023)** (*Maliye Çalışmaları Dergisi*, Sayı 69, Tablo 7, `n = 393` lisans öğrencisi; kapsanan 9 COICOP-2018 grubu = **%92,17** → %100 normalize) saha verilerine göre kalibre edilen **Öğrenci Sepeti** ağırlıklarını kullanır; karşılaştırma için TÜİK 2026 ağırlıkları da `%100`’e ölçeklenerek sunulur. Detaylı kalibrasyon dönüşümü ve APA 7 akademik kaynakça uygulamadaki **`/referanslar`** sayfasında yer alır:

| Kod | Harcama Grubu | Öğrenci Sepeti (Cengiz & Saruç, 2023) | TÜİK 2026 Normalize | TÜİK 2026 Orijinal | Başlıca Veri Kaynakları |
|---|---|---:|---:|---:|---|
| `01` | **Gıda ve Alkolsüz İçecekler** | **%17,93** | %29,20 | %24,44 | Beytepe ŞOK Market + Web TÜFE Gıda |
| `02` | **Ulaştırma** | **%9,95** | %19,86 | %16,62 | EGO öğrenci abonman & bilet, Ankara dolmuş, HÜ araç pulu & otopark |
| `03` | **Konut ve Barınma** | **%29,46** | %13,62 | %11,40 | HÜ Yurtları & Öğrenci Evleri, Konukevleri, Beytepe KYK Tip 6, genel KYK, kira |
| `04` | **Yemekhane, Lokanta ve Kafe** | **%15,96** | %13,30 | %11,13 | HÜ Merkez Yemekhane (2021–2026), fakülte kantini, CoffeeLAB, Coffy BAM, 2026 bazları |
| `05` | **Giyim ve Ayakkabı** | **%10,29** | %9,44 | %7,90 | Doğrudan Web TÜFE Giyim & Ayakkabı (kesin + ön veri & TÜİK 2023–24) |
| `06` | **Spor, Dinlence ve Kültür** | **%2,52** | %5,19 | %4,34 | Hacettepe Atletik (Beytepe Olimpik Havuz & Fitness öğrenci paketleri), kütüphane |
| `07` | **Bilgi ve İletişim** | **%2,87** | %3,70 | %3,10 | Turkcell GNÇ, Vodafone FreeZone, TT Selfy öğrenci paketleri, TurkNet, BTK TKÜ, Web TÜFE |
| `08` | **Alkollü İçecekler ve Tütün** | **%6,01** | %3,29 | %2,75 | Sigara (PM/JTI/BAT), Bira 50 cl (Efes/Tuborg), Yeni Rakı 70 cl resmi ÖTV + Web TÜFE |
| `09` | **Eğitim ve Kampüs Hizmetleri** | **%5,01** | %2,41 | %2,02 | SBE tezsiz yüksek lisans, uzatmalı katkı payı, HÜ-TÖMER, Web TÜFE eğitim referansı |
| **Toplam** | **9 Ana Grup** | **%100,00** | **%100,00** | **%83,70** | **Kapsam dışı kalan TÜİK ağırlığı: %16,30** |

---

## Kurulum ve çalıştırma

Gereksinimler: **Node.js 20+** ve **npm**.

```bash
git clone git@github.com:ahasdemir/hacettepe-price-index.git
cd hacettepe-price-index
npm install
npm run dev
```

Uygulama varsayılan olarak `http://localhost:5173` adresinde açılır.

Üretim derlemesi, veri güncelleme ve doğrulama komutları:

```bash
npm run update-data   # Canlı toplama + prices.json & webtufe senkronizasyonu + şema doğrulama
npm run validate-data # Yalnızca veri bütünlüğü ve şema kontrolü
npm run build         # TypeScript tip kontrolü + Vite üretim derlemesi
npm run preview
```

---

## Otonom veri ve site güncelleme mimarisi

[`.github/workflows/update-prices.yml`](.github/workflows/update-prices.yml) her gün **07:00 UTC (10:00 TRT)**'de (veya manuel `workflow_dispatch` ile) uçtan uca otonom boru hattını çalıştırır:

1. **Canlı Veri Toplama (`scripts/collect_prices.mjs`):** Web TÜFE (`webtufe.com/sepet-gezgini` + ana sayfa TÜİK kıyaslaması; ayrıca giyim 5 ve alkol-tütün 4 alt grubunun 13 aylık serisi), ŞOK Market (Next.js RSC canlı ürün fiyatları — 13 kalem), Atatepe Cafe (FineDine QR menüsü — 400+ ürün), Çatı Açık Büfe (`caticafe.com/hacettepe`), Hacettepe SKSDB/Atletik PDF bağlantıları, Atletik canlı üyelik ücret tabloları (11 tablo), ÖSYM resmî sınav kılavuzu PDF erişilebilirlik/ücret kayıt defteri ve OfisGross verilerini toplar.
2. **Zaman Serisi & Endeks Senkronizasyonu (`scripts/sync_snapshots_to_prices.mjs`):**
   - Doğrulanan ve `[0.4x, 2.5x]` anomali filtresinden geçen kampüs/market fiyatlarını `data/prices.json` zaman serisine işler (HacettepeAtletik resmî ücret tablolarındaki 10 paket dahil; manuel girişleri korur, tekrarlı çalışmalarda idempotenttir).
   - Web TÜFE aylık endekslerini, yeni ay açılışlarını (2027+), açıklanan resmi TÜİK değerlerini (`prelim` bayrağını kaldırarak), gıda alt gruplarını ve giyim/alkol-tütün alt grup aylık serilerini `data/webtufe_and_weights.json` dosyasına işler.
3. **Veri & Build Kapısı (`scripts/validate_data.mjs` + `npm run build`):** Tüm JSON şemaları (ÖSYM ücret kategorisi, Web TÜFE alt grup aylık serileri ve yeni anlık görüntü alanları dahil) doğrulanır ve TypeScript + Vite üretim derlemesi geçmeden hiçbir değişiklik `main` dalına gönderilmez.
4. **Otomatik Yayın (Vercel):** Üretim verisinde değişiklik olduğunda (veya `force_deploy=true` verildiğinde) repo gizli anahtarı (`VERCEL_DEPLOY_HOOK_URL` veya `VERCEL_TOKEN`) üzerinden Vercel canlı dağıtımı tetiklenir; aksi halde Vercel Git entegrasyonunun `main` push'u ile yeniden derlemesi beklenir.
5. **Resmî Tarife Uyarısı:** Hacettepe SKSDB / Atletik sayfalarında yeni veya güncellenmiş bir PDF dosyası (ETag / Last-Modified değişikliği) ya da Atletik canlı üyelik ücret tablolarında fiyat/satır değişikliği tespit edildiğinde otomatik olarak bir GitHub Issue açılır.

---

## Tasarım ve metodoloji notları

- **Tek hesaplama kaynağı ve dinamik dönem ufku:** Tüm endeks değerleri, aylık/yıllık değişimler, dönem etiketleri ve grup bazlı puan katkıları `src/data/indexEngine.ts` içindeki saf fonksiyonlarla doğrudan `data/*.json` dosyalarından hesaplanır; yeni bir ay eklendiğinde arayüz kod değişikliği olmadan otomatik genişler.
- **Basamak tarife yaklaşımı:** Resmi yurt, KYK, yemekhane, EGO, dolmuş ve Hacettepe Atletik tarifeleri yürürlük tarihlerinden bir sonraki zamma kadar sabit taşınan basamak seriler (`step`) olarak modellenir.
- **Katkıların tam toplamı:** Her harcama grubunun yıllık enflasyona puan katkısı Laspeyres toplam formülüyle hesaplanır; 9 grubun katkıları toplamı manşet yıllık enflasyona eşittir.
- **2026 baz serilerinin ayrımı:** Geçmiş 3 yıllık arşivi bulunmayan kampüs içi işletmeler (*Atatepe Yurdu*, *Parlar Kız Öğrenci Evi*, *Atatepe Cafe*, *Çatı Açık Büfe*, *Pilavita*, *Queen’s Burger*, *HÜ-TÖMER*) 2023 geriye dönük endeksini bozmamak için endeks dışında **2026 Baz (T0)** olarak Sepet Gezgini’nde sunulur.
- **Ek izleme serileri:** ÖSYM KPSS/ALES/YDS/YKS sınav ücretleri, HacettepeAtletik’in ek öğrenci/personel/mezun paketleri ile Web TÜFE’nin 5 giyim ve 4 alkol-tütün alt grubu, manşet endeksi çift saymayı önlemek için ağırlığı 0 ve `inIndex: false` olan tamamlayıcı **Ek İzleme** serileri olarak gösterilir.
- **Doğrudan yazdırılabilir rapor:** Üst bardaki **Yazdır / PDF** düğmesiyle navigasyon ve filtre kromu gizlenerek temiz PDF çıktısı alınabilir.

---

## Veri kısıtları ve şeffaflık notları

- **Kapsam dışı TÜİK grupları (%16,30):** Ev eşyası/mobilya (%7,92), sağlık (%2,79) ile sigorta/çeşitli mal ve hizmetler (%5,59) kampüse özgü doğrudan tarife bulunmadığı için hariç tutulmuştur.
- **ŞOK Market geçmiş arşivi:** Ne `sokmarket.com.tr` ne de TÜBİTAK `marketfiyati.org.tr` kamuya açık tarihsel fiyat arşivi (time-series API) sunmaktadır. Doğrulanmış aktüel katalog noktaları (`okatalog.com`, `akakce.com`, Ocak 2023 fiyat sabitleme) arasındaki boş aylar Web TÜFE Gıda aylık serisiyle zincirlenmiştir; güncel gözlemler günlük olarak doğrudan `sokmarket.com.tr` üzerinden otomatik işlenir.
- **Özel kampüs yurtları (Atatepe & Parlar):** İki kurum da web sitelerinde ücret tablosu yayınlamamaktadır. Veri setindeki tutarlar `r/Hacettepe` ve `r/UniversityTR` üzerindeki tarihli öğrenci paylaşımlarından derlenmiştir (`community_reported`); 2022–2023 ve 2023–2024 yılları için doğrulanabilir kayıt bulunmadığından tahmini değer uydurulmamıştır.
- **Fakülte kantinleri ve otomatlar:** SKSDB yalnızca merkezi yemekhane ücretlerini yayınlar; fakülte kantinleri ve otomatlar için resmi tavan fiyat listesi web’de bulunmadığından kantin serisi `community_estimate` etiketiyle işaretlenmiştir.
- **Kurumsal bağımsızlık:** Bu çalışma bağımsız bir açık veri ve iktisat projesidir; Hacettepe Üniversitesi ile resmi kurumsal bağı yoktur.

---

## Yol haritası

- [x] GitHub Actions cron işiyle Web TÜFE, Çatı Açık Büfe, Hacettepe SKSDB/Atletik PDF, OfisGross ve ŞOK Market için otomatik fiyat arşivleyici (`scripts/collect_prices.mjs`)
- [x] Toplanan `automated_snapshots.json` verilerinin otomatik olarak `prices.json` ve `webtufe_and_weights.json` dosyalarına işlenmesi (`scripts/sync_snapshots_to_prices.mjs`)
- [x] Yayın öncesi şema doğrulama kapısı, 100% dinamik arayüz ve otonom Vercel dağıtım hattı (`scripts/validate_data.mjs`, `.github/workflows/update-prices.yml`)
- [ ] Kampüs içi fakülte kantini ve otomat fiyatları için doğrulanmış fiş/fotoğraf tabanlı öğrenci katkı formu
- [ ] Harcama grubu bazlı CSV / JSON dışa aktarım ve karşılaştırmalı kişisel enflasyon hesaplayıcısı

---

## Yazar

Ahmet Hasdemir — İktisat öğrencisi (Matematik yandal), Hacettepe Üniversitesi

[GitHub](https://github.com/ahasdemir) · [LinkedIn](https://www.linkedin.com/in/ahasdemir/)

## Lisans

[MIT](LICENSE)
