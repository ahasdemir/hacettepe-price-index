# <img src="public/favicon.svg" alt="hütüfe" width="32" height="32" align="absmiddle" />&nbsp; hütüfe — Hacettepe Öğrenci Fiyat Endeksi

Hacettepe Üniversitesi öğrencilerinin barınma, ulaşım, beslenme, giyim, iletişim, spor ve eğitim harcamalarındaki fiyat değişimlerini **COICOP-2018** sınıflandırmasının **kapsanan 9/13 ana bölümü** (resmi TÜİK 2026 sepetinin **%83,70**'i) üzerinden **`Oca 2025 = 100`** (`2025-01 = 100`) ortak bazında ölçen ve **Web TÜFE / TÜİK** ile kıyaslayarak raporlayan açık veri projesi ve web uygulaması.

Resmi tarife geçmişleri (Hacettepe SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO, Ankara dolmuş, ÖSYM), kampüs içi işletme gözlemleri ve **webtufe.com** aylık grup serileri tek bir Laspeyres endeks motorunda birleştirilir. Arayüzdeki gösterim penceresi **`2025-01 = 100`** bazında sunulurken, `2023–2024` dönemine ait ham tarife arşivi 2025 yılı yıllık enflasyon (YoY) hesaplamaları ve tarihsel denetlenebilirlik için repoda eksiksiz korunur.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Recharts](https://img.shields.io/badge/Charts-Recharts-961D29)
![Vitest](https://img.shields.io/badge/Tests-Vitest-6E9F18?logo=vitest&logoColor=white)
![Baz](https://img.shields.io/badge/Baz-2025--01%3D100-7C4FE8)
![Lisans](https://img.shields.io/badge/Lisans-MIT-green)

> **Metodoloji & Kurulum Belgeleri:** Endeks formülleri, veri kalitesi sınıfları, anomali karantinası ve revizyon politikası için **[`docs/METHODOLOGY.md`](docs/METHODOLOGY.md)**; `/anket` GitHub depolama kurulumu için **[`docs/SURVEY_SETUP.md`](docs/SURVEY_SETUP.md)** belgelerine bakın.

---

## Ekran Görüntüsü

![hütüfe Genel Değerlendirme Raporu](docs/screenshot-overview.png)

---

## Öne çıkan özellikler

- **Ortak `2025-01 = 100` gösterim penceresi + korunan `2023–2024` arşivi:** Tüm manşet ve grup endeksleri `2025-01 = 100,00` bazında Web TÜFE ve TÜİK serileriyle birebir ölçekte sunulur; geçmiş `2023–2024` resmi tarife kayıtları `data/prices.json` içinde korunarak 2025 yılının tüm ayları için gerçek yıllık enflasyon (YoY) hesaplanır.
- **9/13 COICOP-2018 bölümü ve tam toplamlı Laspeyres katkıları:** Kapsanan 9 ana harcama grubunun aylık seyri, kümülatif değişimi ve yıllık manşet enflasyona tam toplamlı puan katkıları ayrı ayrı hesaplanır.
- **Geçici proxy → Hacettepe Öğrenci Harcama Anketi (`/anket`) geçişi:** Varsayılan **Öğrenci Sepeti** profili, Hacettepe anketinde `n ≥ 50` geçerli yanıt toplanana kadar hakemli literatürdeki Kırklareli 2021–22 (Cengiz & Saruç, 2023) ağırlıklarını **geçici proxy** olarak kullanır ve bu durumu açıkça etiketler. `/anket` üzerinden toplanan anonim yanıtlar GitHub reposuna işlenir ve `n ≥ 50` eşiğinde otomatik devreye girer. İstenirse tek tıkla **TÜİK 2026** normalize ağırlıklarıyla kıyaslanabilir.
- **Şeffaf veri kalitesi ölçümü:** Her gözlem 6 güven etiketinden birini taşır (`verified`, `webtufe`, `press_reported`, `catalog_archive`, `community_reported`, `community_estimate`). Endeks motoru manşet ağırlığının ne kadarının doğrudan gözlem, ne kadarının Web TÜFE zinciri ve ne kadarının topluluk verisine dayandığını raporlar.
- **Anomali karantinası ve otomatik doğrulama:** Tek adımda `[0.4x, 2.5x]` veya kalem fiyat sınırları dışına çıkan otomatik okumalar `data/prices.json` dosyasına sessizce yazılmaz; `data/quarantine_anomalies.json` dosyasında `pending_review` kaydıyla karantinaya alınır.
- **Sepet Gezgini (Basket Explorer):** Tüm gruplar, endekse giren kalemler ve endeks dışı (`inIndex: false`) ek izleme serileri aranabilir ağaç yapısında ve tarihli kaynak geçmişiyle incelenebilir.

---

## Proje yapısı

```text
hacettepe-price-index/
├── .github/workflows/
│   ├── update-prices.yml               # Günlük otonom veri toplama, senkronizasyon, doğrulama & deploy
│   └── survey-weights.yml              # /anket yanıtları geldikçe data/survey/weights.json güncellemesi
├── api/
│   └── survey.ts                       # Vercel Serverless Function — POST /api/survey -> GitHub Contents API
├── scripts/
│   ├── collect_prices.mjs              # Bağımlılıksız Node.js canlı web fiyat & Web TÜFE toplayıcısı
│   ├── sync_snapshots_to_prices.mjs    # prices.json + webtufe senkronizer, anomali karantinası & PDF uyarıcısı
│   ├── validate_data.mjs               # Yayın öncesi şema, süreklilik, ağırlık toplamı ve enum doğrulayıcısı
│   └── aggregate_survey_weights.mjs    # Anonim yanıtları %10 kırpılmış ortalama, Student's t %95 GA ve anomali kilidiyle birleştirir
├── tests/
│   ├── indexEngine.test.ts             # Laspeyres değişmezleri, 2025-01=100 baz, formatlayıcı ve kaynakça testleri
│   └── pipeline.test.ts                # Karantina, idempotentlik, Web TÜFE/TÜİK geri dolumu, validator & anket testleri
├── data/
│   ├── prices.json                     # Resmi tarife, market, kampüs ve ÖSYM zaman serileri (2022–güncel ham arşiv)
│   ├── webtufe_and_weights.json        # Web TÜFE aylık 4 grup serisi, alt gruplar & TÜİK 2026 ağırlıkları
│   ├── automated_snapshots.json        # Günlük cron işinin ürettiği tarihli anlık görüntüler
│   ├── survey/
│   │   ├── responses/                  # /anket üzerinden gelen anonim JSON yanıtları (YYYY-MM/<uuid>.json)
│   │   └── weights.json                # Birleştirilmiş anket ağırlıkları ve aktivasyon durumu (collecting/active)
│   ├── DATA_SUMMARY.md                 # Resmi tarifeler ve özet tablolar
│   └── CAMPUS_BUSINESSES_REPORT.md     # Kampüs işletmeleri, kantin ve otomat araştırması
├── src/
│   ├── data/
│   │   ├── academicCalibration.ts      # Geçici proxy kalibrasyonu, dış APA 7 kaynakça & ayrı yazılım atıfı
│   │   ├── itemRegistry.ts             # Kalem tanımları, grup içi ağırlıklar ve seri modları
│   │   └── indexEngine.ts              # Saf TypeScript Laspeyres endeks, kalite ve katkı motoru (2025-01=100)
│   ├── components/
│   │   ├── Header.tsx                  # Üst bar, ağırlık profili seçici, /anket /referanslar gezintisi & PDF
│   │   ├── HeroReportCard.tsx          # Manşet enflasyon kartı, veri kalitesi ve özet bulgular
│   │   ├── HeadlineChartSection.tsx    # Bölüm 01: Genel endeks ve Web TÜFE / TÜİK kıyaslaması
│   │   ├── GroupComparisonSection.tsx  # Bölüm 02: Grup karşılaştırma, puan katkısı, zam şokları
│   │   ├── BasketExplorerSection.tsx   # Bölüm 03: 2 sütunlu Sepet Gezgini ve inceleme paneli
│   │   ├── FoodIntegrationSection.tsx  # Bölüm 04: Hacettepe + Web TÜFE gıda entegrasyonu
│   │   ├── MethodologySection.tsx      # Bölüm 05: Ağırlık kaynağı, TÜİK 2026 tablosu ve metodoloji özeti
│   │   ├── InteractiveChartFrame.tsx   # Etkileşimli grafik çerçevesi
│   │   ├── SurveyPage.tsx              # /anket: Anonim Hacettepe öğrenci harcama payı anketi
│   │   ├── ReferencesPage.tsx          # /referanslar: Kalibrasyon tablosu, dış kaynakça ve yazılım atıfı
│   │   └── Footer.tsx                  # Kaynaklar, son güncelleme tarihi ve bağımsızlık uyarısı
│   ├── types/index.ts                  # Veri ve endeks şemaları
│   ├── utils/format.ts                 # Türkçe sayı, tarih ve güven etiketi biçimlendiriciler
│   └── App.tsx                         # Ana rapor düzeni
├── docs/
│   ├── METHODOLOGY.md                  # Metodoloji belgesi v1.2, kampanya/kalite kuralları ve revizyon günlüğü
│   ├── SURVEY_SETUP.md                 # /anket GitHub PAT + Vercel ortam değişkeni kurulum rehberi
│   └── screenshot-overview.png         # Uygulama ekran görüntüsü
├── vite.config.ts                      # Vite yapılandırması ve vendor chunk ayrıştırması (code-splitting)
└── package.json
```

---

## Kapsanan harcama grupları ve ağırlık yapısı

Kapsanan **9/13 COICOP-2018 bölümü**, resmi **TÜİK 2026** sepetinin **%83,70**'ine karşılık gelir (4 bölüm kapsam dışıdır: Ev eşyası %7,92, Sağlık %2,79, Sigorta ve finansal hizmetler ile Kişisel bakım/Çeşitli mal ve hizmetler toplam %5,59).

Hacettepe Öğrenci Harcama Anketi (`/anket`) `n ≥ 50` geçerli yanıta ulaşana kadar **Öğrenci Sepeti** profili, geçici proxy olarak **Cengiz & Saruç (2023)** (*Maliye Çalışmaları Dergisi*, Sayı 69, Tablo 7, `n = 393` lisans öğrencisi, Kırklareli 2021–22; kapsanan 9 grup = %92,17 → %100,00 normalize) dağılımını kullanır. Detaylı geçiş kuralları [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) ve uygulamadaki **`/referanslar`** sayfasında yer alır.

| Kod | Harcama Grubu | Geçici Proxy Öğrenci Sepeti | TÜİK 2026 Normalize | TÜİK 2026 Orijinal | Başlıca Veri Kaynakları |
|---|---|---:|---:|---:|---|
| `01` | **Gıda ve Alkolsüz İçecekler** | **%17,93** | %29,20 | %24,44 | Beytepe ŞOK Market + Web TÜFE Gıda |
| `02` | **Ulaştırma** | **%9,95** | %19,86 | %16,62 | EGO öğrenci abonman & bilet, Ankara dolmuş, HÜ araç pulu & otopark |
| `03` | **Konut ve Barınma** | **%29,46** | %13,62 | %11,40 | HÜ Yurtları & Öğrenci Evleri, Konukevleri, KYK, Ankara kiralık endeksleri |
| `04` | **Yemekhane, Lokanta ve Kafe** | **%15,96** | %13,30 | %11,13 | HÜ Merkez Yemekhane, fakülte kantini, CoffeeLAB, Coffy BAM, kampüs işletmeleri |
| `05` | **Giyim ve Ayakkabı** | **%10,29** | %9,44 | %7,90 | Web TÜFE Giyim & Ayakkabı aylık serisi |
| `06` | **Spor, Dinlence ve Kültür** | **%2,52** | %5,19 | %4,34 | Hacettepe Atletik (Beytepe Olimpik Havuz & Fitness), kütüphane tarifeleri |
| `07` | **Bilgi ve İletişim** | **%2,87** | %3,70 | %3,10 | Gençlik GSM tarifeleri (GNÇ, FreeZone, Selfy), TurkNet, BTK TKÜ, Web TÜFE |
| `08` | **Alkollü İçecekler ve Tütün** | **%6,01** | %3,29 | %2,75 | Sigara, bira, rakı resmi ÖTV zam tarihçesi + Web TÜFE Alkol-Tütün |
| `09` | **Eğitim ve Kampüs Hizmetleri** | **%5,01** | %2,41 | %2,02 | SBE tezsiz yüksek lisans, uzatmalı katkı payı, HÜ-TÖMER, ÖSYM sınav ücretleri |
| **Toplam** | **9 / 13 COICOP-2018 Bölümü** | **%100,00** | **%100,00** | **%83,70** | **Kapsam dışı 4 bölüm TÜİK ağırlığı: %16,30** |

---

## Kurulum, test ve çalıştırma

Gereksinimler: **Node.js 20+** ve **npm**.

```bash
git clone git@github.com:ahasdemir/hacettepe-price-index.git
cd hacettepe-price-index
npm install
npm run dev
```

Uygulama varsayılan olarak `http://localhost:5173` adresinde açılır.

### Komutlar

```bash
npm test                  # Vitest birim ve veri boru hattı testlerini çalıştırır
npm run test:watch        # Vitest izleme (watch) modu
npm run validate-data     # Veri şeması, ağırlık toplamı, aylık süreklilik ve enum kontrolü
npm run update-data       # Canlı toplama + senkronizasyon + doğrulama
npm run aggregate-survey  # data/survey/responses/ yanıtlarından data/survey/weights.json üretir
npm run build             # TypeScript tip kontrolü + Vite code-split üretim derlemesi
npm run preview           # Üretim derlemesini yerel önizleme
```

---

## Otonom veri, anket ve yayın mimarisi

### 1. Günlük Fiyat Toplama ve Senkronizasyon (`.github/workflows/update-prices.yml`)

Her gün **07:00 UTC (10:00 TRT)**'de (veya manuel `workflow_dispatch` ile) uçtan uca boru hattı çalışır:

1. **Canlı Veri Toplama (`scripts/collect_prices.mjs`):** Web TÜFE (`webtufe.com` + `/sepet-gezgini`), ŞOK Market (izlenen temel gıda ürünleri), Atatepe Cafe (FineDine QR menüsü), Çatı Açık Büfe (`caticafe.com/hacettepe`), Hacettepe SKSDB / Atletik PDF bağlantıları ile canlı üyelik ücret tabloları, ÖSYM resmi kılavuz PDF denetimi ve OfisGross izleme verilerini retry/backoff korumasıyla toplar; atomik yazar ve 365 günü aşan anlık görüntüleri `data/snapshot_archive/YYYY.json` altına arşivler.
2. **Senkronizasyon & Anomali Karantinası (`scripts/sync_snapshots_to_prices.mjs`):**
   - Doğrulanan ve `[0.4x, 2.5x]` tek adım filtresinden geçen fiyatları `data/prices.json`'a idempotent biçimde işler; sınır dışı sıçramaları `data/quarantine_anomalies.json` dosyasına `pending_review` olarak karantinaya alır.
   - Web TÜFE yeni ay açılışlarını (`prelim: true`) ve açıklanan resmi TÜİK değerlerini (`prelim` bayrağını kaldırarak) `data/webtufe_and_weights.json` dosyasına aktarır.
   - SKSDB / Atletik PDF veya canlı ücret tablosu değişikliklerini `detectTariffAlerts` ile yakalayıp otomatik GitHub Issue açar.
3. **Kalite Kapısı (`scripts/validate_data.mjs`, `npm test`, `npm run build`):** Şema/bütünlük doğrulaması ve üretim derlemesi geçmeden `main` dalına değişiklik yazılmaz.

### 2. Anonim Öğrenci Harcama Anketi (`.github/workflows/survey-weights.yml`)

1. Öğrenciler `/anket` sayfası üzerinden anonim aylık harcama paylarını gönderir (`POST /api/survey` → `api/survey.ts`).
2. API sıfır kişisel veri politikasıyla yanıtı doğrudan `data/survey/responses/YYYY-MM/<uuid>.json` dosyasına commit eder.
3. `survey-weights.yml` tetiklenir, `scripts/aggregate_survey_weights.mjs` geçerli yanıtları tekilleştirip demokratik %10 kırpılmış ortalama, plütokratik kıyaslama, kesin Student's *t* %95 güven aralığı, Hamilton yuvarlama ve manipülasyon/patlama anomali kilidiyle `data/survey/weights.json` dosyasını günceller (`n ≥ 50` ve anomali kilidi yokken `status: "active"`). Kurulum ayrıntıları için [`docs/SURVEY_SETUP.md`](docs/SURVEY_SETUP.md) dosyasına bakın.

---

## Veri kısıtları ve şeffaflık notları

- **Kısmi COICOP-2018 kapsamı (9/13 bölüm · %83,70):** Ev eşyası/mobilya (%7,92), sağlık (%2,79), sigorta ve finansal hizmetler ile kişisel bakım/çeşitli mal ve hizmetler (toplam %5,59) kampüse özgü doğrudan tarife bulunmadığından hariç tutulmuştur.
- **Geçici proxy ağırlıkları:** Hacettepe anketinde `n ≥ 50` geçerli yanıta ulaşılana kadar kullanılan Cengiz & Saruç (2023) ağırlıkları Kırklareli (2021–22) örneklemine dayanır ve Ankara/Hacettepe 2025–26 harcama yapısından sapabilir.
- **Doğrudan gözlem vs. Web TÜFE zinciri:** Kampüste giyim mağazası bulunmadığından Giyim & Ayakkabı grubu ile ara ayları seyrek olan market kalemleri Web TÜFE aylık endeksleriyle tamamlanır; ŞOK Market için kamuya açık tarihsel API bulunmadığından geçmiş katalog noktaları arası Web TÜFE Gıda serisiyle köprülenir.
- **Topluluk verisi etiketli kalemler:** Ücret tablosu yayımlamayan özel kampüs yurtları (`community_reported`) ve resmi tavan listesi yayımlanmayan fakülte kantini serisi (`community_estimate`) arayüzde ve veri setinde açıkça işaretlenmiştir.
- **Kurumsal bağımsızlık:** Bu çalışma bağımsız bir açık veri ve iktisat projesidir; Hacettepe Üniversitesi, TÜİK veya Web TÜFE ile resmi kurumsal bağı yoktur.

---

## Yazar

Ahmet Hasdemir — İktisat öğrencisi (Matematik yandal), Hacettepe Üniversitesi

[GitHub](https://github.com/ahasdemir) · [LinkedIn](https://www.linkedin.com/in/ahasdemir/)

## Lisans

[MIT](LICENSE)
