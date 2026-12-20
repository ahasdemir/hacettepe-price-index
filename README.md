# <img src="public/favicon.svg" alt="HÜ-TÜFE" width="32" height="32" align="absmiddle" />&nbsp; HÜ-TÜFE — Hacettepe Öğrenci Fiyat Endeksi

Hacettepe Üniversitesi öğrencilerinin barınma, ulaşım, beslenme, spor ve eğitim harcamalarındaki tarihsel fiyat değişimlerini **TÜİK 2026 COICOP-2018** ağırlık yapısına uyumlu biçimde ölçen ve **Web TÜFE** formatında raporlayan açık veri projesi ve web uygulaması.

Resmi tarife geçmişleri (Hacettepe SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO, Ankara dolmuş), kampüs içi işletme gözlemleri ve **webtufe.com** gıda serileri tek bir Laspeyres endeks motorunda birleştirilerek Ocak 2023 – Aralık 2026 (48 ay) boyunca takip edilir.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Recharts](https://img.shields.io/badge/Charts-Recharts-961D29)
![Veri](https://img.shields.io/badge/Kapsam-2023--2026_(48_Ay)-D97706)
![Lisans](https://img.shields.io/badge/Lisans-MIT-green)

---

## Ekran Görüntüsü

![HÜ-TÜFE Genel Değerlendirme Raporu](docs/screenshot-overview.png)

---

## Neden bu proje?

Çoğu fiyat takibi tek bir ürün üzerinden alım gücü kıyaslaması yapar; HÜ-TÜFE ise bir öğrencinin kampüs içi ve Ankara ölçeğindeki gerçek sepetini **kurumsal enflasyon raporu** disiplininde ölçmeyi amaçlar:

- **Harcama grubu bazlı tarihsel analiz:** Manşet endeksin yanında **9 ana harcama grubunun** (Gıda, Ulaştırma, Konut & Barınma, Yemekhane & Kafe, Giyim & Ayakkabı, Spor & Kültür, Bilgi & İletişim, Alkollü İçecekler & Tütün, Eğitim) 48 aylık seyrini, yıllık enflasyona puan katkılarını ve aylık zam şoklarını ayrı ayrı gösterir.
- **Öğrenci Sepeti varsayılan + TÜİK 2026 kıyaslama:** Varsayılan hesaplamada Hacettepe öğrencisinin gerçek bütçe dağılımını yansıtan **Öğrenci Sepeti** ağırlıkları kullanılır; istenirse tek tıkla resmi **TÜİK 2026 COICOP-2018** normalize ağırlıklarıyla kıyaslanabilir.
- **Hacettepe öncelikli + Web TÜFE tamamlayıcı gıda serisi:** Beslenme ve market grubunda birincil veri kaynağı olarak Hacettepe Merkez Yemekhane ve Beytepe ŞOK Market gözlemleri kullanılır; günlük geçmişi kamuya açık olmayan taze gıda kalemleri ve ara aylar `webtufe.com` Gıda ve Alkolsüz İçecekler aylık serisiyle zincirlenir.
- **Sepet Gezgini (Basket Explorer):** Tüm gruplar ve alt kalemler aranabilir bir ağaç yapısında listelenir; seçilen herhangi bir kalemin (ör. *EGO Öğrenci Abonmanı*, *Beytepe 4K Yurt*, *Hacettepe Yemekhane*, *KYK Tip 6*, *Atatepe / Parlar Yurdu*) tarihsel grafiği ve kaynaklı zam tarihçesi sağdaki inceleme panelinde açılır.
- **Şeffaf güven etiketleri:** Her gözlem kaynağına göre sınıflandırılır (`Resmi / Doğrulanmış`, `Web TÜFE`, `Basın / Duyuru`, `Katalog Arşivi`, `Topluluk / Reddit`, `Tahmini Aralık`).

---

## Proje yapısı

```text
hacettepe-price-index/
├── .github/workflows/
│   └── update-prices.yml               # Haftalık otomatik fiyat anlık görüntüsü (GitHub Actions cron)
├── scripts/
│   └── collect_prices.mjs              # Bağımlılıksız Node.js canlı web fiyat toplayıcısı
├── data/
│   ├── prices.json                     # 17 kategori, 87 seri, 300+ tarihli fiyat gözlemi
│   ├── webtufe_and_weights.json        # Web TÜFE 2025–2026 4 grup serisi & TÜİK 2026 ağırlıkları
│   ├── automated_snapshots.json        # Cron işinin ürettiği tarihli anlık görüntüler
│   ├── DATA_SUMMARY.md                 # Tüm resmi tarifeler ve özet tablolar
│   └── CAMPUS_BUSINESSES_REPORT.md     # Kampüs işletmeleri, kantin ve otomat araştırması
├── src/
│   ├── data/
│   │   ├── academicCalibration.ts      # Cengiz & Saruç (2023) kalibrasyonu ve APA 7 kaynakça
│   │   └── indexEngine.ts              # Saf TypeScript Laspeyres endeks ve katkı motoru
│   ├── components/
│   │   ├── Header.tsx                  # Sabit üst bar, ağırlık profili seçici ve PDF yazdırma
│   │   ├── HeroReportCard.tsx          # Manşet enflasyon kartı ve özet bulgu şeridi
│   │   ├── HeadlineChartSection.tsx    # Bölüm 01: Genel endeks ve Web TÜFE / TÜİK kıyaslaması
│   │   ├── GroupComparisonSection.tsx  # Bölüm 02: 6 grup karşılaştırma, puan katkısı, zam şokları
│   │   ├── BasketExplorerSection.tsx   # Bölüm 03: 2 sütunlu Sepet Gezgini ve inceleme paneli
│   │   ├── FoodIntegrationSection.tsx  # Bölüm 04: Hacettepe + Web TÜFE gıda entegrasyonu
│   │   ├── MethodologySection.tsx      # Bölüm 05: Akademik kalibrasyon, TÜİK 2026 tablosu ve metodoloji
│   │   ├── ReferencesPage.tsx          # /referanslar: Z kuşağı analizi, kalibrasyon tablosu ve APA 7 kaynakça
│   │   └── Footer.tsx                  # Kaynaklar ve yasal uyarı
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
| `05` | **Giyim ve Ayakkabı** | **%10,29** | %9,44 | %7,90 | Doğrudan Web TÜFE Giyim & Ayakkabı (23 ay kesin + TÜİK 2023–24) |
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

Üretim derlemesi ve tip kontrolü için:

```bash
npm run build
npm run preview
```

---

## Tasarım ve metodoloji notları

- **Tek hesaplama kaynağı:** Tüm endeks değerleri, aylık/yıllık değişimler ve grup bazlı puan katkıları `src/data/indexEngine.ts` içindeki saf fonksiyonlarla doğrudan `data/*.json` dosyalarından hesaplanır; arayüzde sabitlenmiş (hardcoded) grafik sayısı yoktur.
- **Basamak tarife yaklaşımı:** Resmi yurt, KYK, yemekhane, EGO, dolmuş ve Hacettepe Atletik tarifeleri yürürlük tarihlerinden bir sonraki zamma kadar sabit taşınan basamak seriler (`step`) olarak modellenir.
- **Katkıların tam toplamı:** Her harcama grubunun yıllık enflasyona puan katkısı Laspeyres toplam formülüyle hesaplanır; 9 grubun katkıları toplamı manşet yıllık enflasyona eşittir.
- **2026 baz serilerinin ayrımı:** Geçmiş 3 yıllık arşivi bulunmayan kampüs içi işletmeler (*Atatepe Yurdu*, *Parlar Kız Öğrenci Evi*, *Atatepe Cafe*, *Çatı Açık Büfe*, *Pilavita*, *Queen’s Burger*, *HÜ-TÖMER*) 2023 geriye dönük endeksini bozmamak için endeks dışında **2026 Baz (T0)** olarak Sepet Gezgini’nde sunulur.
- **Doğrudan yazdırılabilir rapor:** Üst bardaki **Yazdır / PDF** düğmesiyle navigasyon ve filtre kromu gizlenerek temiz PDF çıktısı alınabilir.

---

## Veri kısıtları ve şeffaflık notları

- **Kapsam dışı TÜİK grupları (%16,30):** Ev eşyası/mobilya (%7,92), sağlık (%2,79) ile sigorta/çeşitli mal ve hizmetler (%5,59) kampüse özgü doğrudan tarife bulunmadığı için hariç tutulmuştur.
- **Otomatik veri toplama (GitHub Actions):** `.github/workflows/update-prices.yml` her Pazartesi ve Perşembe 07:00 UTC’de (veya manuel `workflow_dispatch` ile) `npm run collect` komutunu çalıştırarak Web TÜFE, Atatepe Cafe (FineDine QR menüsü — 29 kategori / 406 ürün), Çatı Açık Büfe, Hacettepe SKSDB/Atletik PDF’leri, Ofiss Kırtasiye ve ŞOK Market kaynaklarından anlık görüntüleri `data/automated_snapshots.json` dosyasına ekler ve değişiklik varsa otomatik commit eder.
- **ŞOK Market geçmiş arşivi:** Ne `sokmarket.com.tr` ne de TÜBİTAK `marketfiyati.org.tr` kamuya açık tarihsel fiyat arşivi (time-series API) sunmaktadır. Doğrulanmış aktüel katalog noktaları (`okatalog.com`, `akakce.com`, Ocak 2023 fiyat sabitleme) arasındaki boş aylar Web TÜFE Gıda aylık serisiyle zincirlenmiştir.
- **Özel kampüs yurtları (Atatepe & Parlar):** İki kurum da web sitelerinde ücret tablosu yayınlamamaktadır. Veri setindeki tutarlar `r/Hacettepe` ve `r/UniversityTR` üzerindeki tarihli öğrenci paylaşımlarından derlenmiştir (`community_reported`); 2022–2023 ve 2023–2024 yılları için doğrulanabilir kayıt bulunmadığından tahmini değer uydurulmamıştır.
- **Fakülte kantinleri ve otomatlar:** SKSDB yalnızca merkezi yemekhane ücretlerini yayınlar; fakülte kantinleri ve otomatlar için resmi tavan fiyat listesi web’de bulunmadığından kantin serisi `community_estimate` etiketiyle işaretlenmiştir.
- **Kurumsal bağımsızlık:** Bu çalışma bağımsız bir açık veri ve iktisat projesidir; Hacettepe Üniversitesi ile resmi kurumsal bağı yoktur.

---

## Yol haritası

- [x] GitHub Actions cron işiyle Web TÜFE, Çatı Açık Büfe, Hacettepe SKSDB/Atletik PDF, Ofiss Kırtasiye ve ŞOK Market için otomatik fiyat arşivleyici (`scripts/collect_prices.mjs`)
- [ ] Toplanan `automated_snapshots.json` verilerinin otomatik olarak ana `prices.json` zaman serisine işlenmesi
- [ ] Kampüs içi fakülte kantini ve otomat fiyatları için doğrulanmış fiş/fotoğraf tabanlı öğrenci katkı formu
- [ ] Harcama grubu bazlı CSV / JSON dışa aktarım ve karşılaştırmalı kişisel enflasyon hesaplayıcısı

---

## Yazar

Ahmet Hasdemir — İktisat öğrencisi (Matematik yandal), Hacettepe Üniversitesi

[GitHub](https://github.com/ahasdemir) · [LinkedIn](https://www.linkedin.com/in/ahasdemir/)

## Lisans

[MIT](LICENSE)
