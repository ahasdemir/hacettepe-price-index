# <img src="public/favicon.svg" alt="hütüfe" width="32" height="32" align="absmiddle" />&nbsp; hütüfe — Hacettepe Öğrenci Fiyat Endeksi

Hacettepe Üniversitesi öğrencilerinin barınma, ulaşım, beslenme, giyim, iletişim, spor ve eğitim harcamalarındaki fiyat değişimlerini **COICOP-2018** sınıflandırmasının **kapsanan 9/13 ana bölümü** (resmi TÜİK 2026 sepetinin **%83,70**'i) üzerinden **`Oca 2025 = 100`** (`2025-01 = 100`) ortak bazında ölçen ve **Web TÜFE / TÜİK** ile kıyaslayarak raporlayan bağımsız açık veri projesi ve web uygulaması.

Resmi tarife geçmişleri (Hacettepe SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO, Ankara dolmuş, ÖSYM), kampüs içi işletme gözlemleri ve **webtufe.com** aylık grup serileri tek bir Laspeyres endeks motorunda birleştirilir. Arayüzdeki gösterim penceresi **`Oca 2025 = 100`** bazında sunulurken, `2023–2024` dönemine ait ham tarife arşivi 2025 yılı yıllık enflasyon (YoY) hesaplamaları ve tarihsel denetlenebilirlik için repoda eksiksiz korunur.

[![CI Quality Gate](https://github.com/ahasdemir/hacettepe-price-index/actions/workflows/ci.yml/badge.svg)](https://github.com/ahasdemir/hacettepe-price-index/actions/workflows/ci.yml)
[![Canlı Site](https://img.shields.io/badge/Canl%C4%B1-hutufe.hasdemir.me-7C4FE8)](https://hutufe.hasdemir.me)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Recharts](https://img.shields.io/badge/Charts-Recharts_3-961D29)
![Vitest](https://img.shields.io/badge/Tests-Vitest_5-6E9F18?logo=vitest&logoColor=white)
![Baz](https://img.shields.io/badge/Baz-Oca_2025%3D100-7C4FE8)
![Lisans](https://img.shields.io/badge/Lisans-MIT-green)

> **Metodoloji & Kurulum Belgeleri:** Endeks formülleri, Jevons toplulaştırması, 2027+ zincirleme, veri kalitesi sınıfları, anomali karantinası ve revizyon politikası için **[`docs/METHODOLOGY.md`](docs/METHODOLOGY.md)** (v1.2); `/anket` API güvenliği ve Vercel/GitHub kurulumu için **[`docs/SURVEY_SETUP.md`](docs/SURVEY_SETUP.md)** belgelerine bakın.

---

## Ekran Görüntüsü

![hütüfe Genel Değerlendirme Raporu](docs/screenshot-overview.png)

---

## Metodoloji ve öne çıkan özellikler

- **Ortak `Oca 2025 = 100` baz dönemi + korunan `2023–2024` arşivi:** Tüm manşet, grup ve alt grup endeksleri `2025-01 = 100,00` ortak bazında Web TÜFE ve TÜİK serileriyle birebir ölçekte sunulur (`Oca 2025 = 100`, TÜİK'in yıllık ortalama `2025 = 100` bazından ayrı olarak açıkça etiketlenir). `2023–2024` resmi tarife kayıtları `data/prices.json` içinde korunarak 2025 yılının tüm ayları için gerçek yıllık enflasyon (YoY) hesaplanır.
- **Temel düzey Jevons geometrik ortalaması ve geriye doldurma yasağı:** Aynı takvim ayında birden fazla gözlem düşen seriler (ör. günlük ŞOK Market okumaları) son-gözlem yerine log-uzayında **Jevons geometrik ortalamasıyla** toplulaştırılır. İlk gözleminden önceki aylar geriye sabit doldurulmaz; geç başlayan seriler sabit baz döneminde aktif-ağırlık renormalizasyonu ve `2025-01` sonrası girişlerde alt grup akran zincirlemesiyle sıçramasız bağlanır.
- **Çift sayımsız Gıda entegrasyonu & bağımsız kafe enterpolasyonu:** Gıda grubunda yerel ŞOK Market ürünleriyle çakışan alt gruplar arındırılarak **Ex-ŞOK** tamamlayıcı Web TÜFE zinciri üretilir; kampüs kafeleri (`coffeelab`, `coffy`) Web TÜFE Gıda'dan ayrıştırılıp hizmete özgü saf `log_linear` enterpolasyonla hesaplanır. `2025-02` öncesi Web TÜFE köprüsü doğrulanmış 2025 resmi `*_tuik_yoy` verilerinden türetilir.
- **9/13 COICOP-2018 bölümü, tam toplamlı Laspeyres katkıları & 2027+ zincirleme:** Kapsanan 9 ana harcama grubunun ve alt gruplarının aylık seyri, kümülatif değişimi ve yıllık manşet enflasyona tam toplamlı puan katkıları alt grup–ana grup toplama tutarlılığıyla (*consistency-in-aggregation*) hesaplanır. `2027+` yılları için açık yıllık ağırlık takvimi (`weightsByYear`) ile Aralık zincirleme (chain-linking) altyapısı hazırdır.
- **Geçici proxy → Hacettepe Öğrenci Harcama Anketi (`/anket`) geçişi:** Varsayılan **Öğrenci Sepeti** profili, Hacettepe anketinde `n ≥ 50` geçerli yanıt toplanana kadar hakemli literatürdeki Kırklareli 2021–22 (Cengiz & Saruç, 2023) ağırlıklarını **geçici proxy** olarak kullanır. Anket yanıtları demokratik (eşit-öğrenci) **%10 simetrik kırpılmış ortalama** (`n ≥ 10`), kesin iki kuyruklu **Student's *t* %95 güven aralığı** (Winsorized SE), Hamilton yuvarlama ve manipülasyon/patlama anomali kilidi (`held_for_review`) ile işlenir; tek tıkla **TÜİK 2026** normalize ağırlıklarıyla kıyaslanabilir.
- **4 kovalı veri kalitesi, bayat taşıma sınırları ve anomali karantinası:** Her gözlem 6 güven etiketinden birini taşır (`verified`, `webtufe`, `press_reported`, `catalog_archive`, `community_reported`, `community_estimate`). Tek adımda `[0.4x, 2.5x]` veya kalem fiyat sınırları dışına çıkan otomatik okumalar `data/prices.json`'a yazılmaz; `data/quarantine_anomalies.json` dosyasında `pending_review` kaydıyla karantinaya alınır.
- **Sepet Gezgini, açık veri dışa aktarımı ve yazdırma desteği:** Tüm gruplar, alt gruplar ve endeks dışı (`inIndex: false`) ek izleme serileri Türkçe arama, sıralama (yıllık/aylık/ağırlık, artan/azalan) ve tarihli kaynak geçmişiyle incelenebilir; CSV/JSON açık veri indirilebilir ve yüksek kontrastlı `@media print` paletiyle PDF alınabilir.
- **Gizlilik ve güvenlik sertleştirmesi:** Sıfır dış font/izleyici isteği (sistem/yerel font yığını), `vercel.json` üzerinde sıkı CSP/HSTS/XFO/Permissions-Policy başlıkları, `/anket` için KVKK veri minimizasyonu (`total_try` yalnızca bellekte doğrulanır, kalıcı kayıtta saklanmaz; paylar 1 ondalığa yuvarlanır), sıkı CORS/Origin/CSRF koruması ve günlük dönen geçici tuzlu `HMAC-SHA256` hız sınırlaması uygulanır.

---

## Proje yapısı

```text
hacettepe-price-index/
├── .github/
│   ├── dependabot.yml                      # Haftalık npm & GitHub Actions bağımlılık güncellemeleri
│   └── workflows/
│       ├── ci.yml                          # CI Quality Gate: validate-data, typecheck, test:coverage & build
│       ├── update-prices.yml               # Günlük otonom toplama, senkronizasyon, sağlık uyarısı & deploy
│       └── survey-weights.yml              # /anket yanıtları geldikçe data/survey/weights.json güncellemesi
├── api/
│   └── survey.ts                           # Vercel Serverless Function — GET/POST /api/survey (CORS, CSRF, HMAC rate limit, KVKK)
├── public/
│   ├── favicon.svg                         # Yeni hütüfe `ht` marka logosu
│   ├── og-image.png                        # OpenGraph / Twitter sosyal paylaşım görseli (1200×630)
│   ├── robots.txt                          # Arama motoru tarama kuralları
│   └── sitemap.xml                         # Site haritası (/, /referanslar)
├── shared/
│   └── survey_rules.json                   # Tek kaynak anket iş kuralları (gruplar, limitler, demografik seçenekler)
├── scripts/
│   ├── lib/
│   │   ├── io_utils.mjs                    # Paylaşılan atomik JSON/metin yazma ve sayı yuvarlama yardımcıları
│   │   └── tracked_specs.mjs               # Paylaşılan ŞOK Market ürün regex & izleme tanımları
│   ├── collect_prices.mjs                  # Bağımlılıksız Node.js canlı web fiyat & Web TÜFE toplayıcısı (sağlık raporu + aylık arşiv)
│   ├── sync_snapshots_to_prices.mjs        # prices.json + webtufe senkronizer, anomali karantinası & PDF/tarife uyarıcısı
│   ├── validate_data.mjs                   # Şema, süreklilik, ağırlık toplamı, sağlık/tazelik ve PII-siz anket doğrulayıcısı
│   └── aggregate_survey_weights.mjs        # Demokratik %10 kırpılmış ortalama, Student's t %95 GA, Hamilton yuvarlama & anomali kilidi
├── data/
│   ├── prices.json                         # 24 kategoride resmi tarife, market, kampüs ve ÖSYM zaman serileri (2022–güncel ham arşiv)
│   ├── webtufe_and_weights.json            # Şema v2: Web TÜFE aylık 4 grup serisi, *_latest alt gruplar & TÜİK 2026 ağırlıkları
│   ├── automated_snapshots.json            # Günlük cron işinin ürettiği tarihli anlık görüntüler (eski koşular aylık arşivlenir)
│   ├── survey/
│   │   ├── responses/                      # /anket anonim JSON yanıtları (YYYY-MM/<uuid>.json, total_try içermez)
│   │   └── weights.json                    # Birleştirilmiş anket ağırlıkları, Student's t belirsizliği, metodoloji & anomali raporu
│   ├── DATA_SUMMARY.md                     # Resmi tarifeler ve özet tablolar
│   └── CAMPUS_BUSINESSES_REPORT.md         # Kampüs işletmeleri, kantin ve otomat araştırması
├── src/
│   ├── data/
│   │   ├── schemas.ts                      # Sıfır bağımlılıklı runtime tip koruyucuları (prices, webtufe, survey, GroupId)
│   │   ├── academicCalibration.ts          # Geçici proxy kalibrasyonu, dış APA 7 kaynakça & ayrı yazılım atıfı
│   │   ├── itemRegistry.ts                 # Kalem tanımları, grup içi ağırlıklar, seri ve enterpolasyon modları
│   │   ├── subgroupCatalog.ts              # COICOP / Web TÜFE alt grup kataloğu ve eşleştirmeleri
│   │   └── indexEngine.ts                  # Saf TypeScript Jevons + Laspeyres + 2027 zincirleme endeks motoru (Oca 2025 = 100)
│   ├── components/
│   │   ├── Header.tsx                      # Üst bar, ağırlık profili seçici, /anket /referanslar gezintisi & PDF
│   │   ├── HeroReportCard.tsx              # Manşet enflasyon kartı, %83,70 kısmi kapsam notu, veri kalitesi ve özet bulgular
│   │   ├── HeadlineChartSection.tsx        # Bölüm 01: Genel endeks (LineChart, baz=100) ve Web TÜFE / TÜİK kıyaslaması
│   │   ├── GroupComparisonSection.tsx      # Bölüm 02: Grup karşılaştırma, iki yönlü puan katkısı, %4 şok eşiği
│   │   ├── BasketExplorerSection.tsx       # Bölüm 03: 2 sütunlu Sepet Gezgini (Türkçe arama, sıralama, detay paneli)
│   │   ├── FoodIntegrationSection.tsx      # Bölüm 04: Hacettepe + Web TÜFE Ex-ŞOK gıda entegrasyonu
│   │   ├── MethodologySection.tsx          # Bölüm 05: Ağırlık kaynağı, TÜİK 2026 tablosu, açık veri JSON/CSV indirici
│   │   ├── InteractiveChartFrame.tsx       # Etkileşimli grafik çerçevesi ve yazdırma uyumlu gösterge
│   │   ├── SurveyPage.tsx                  # /anket: Kampüs ağı doğrulamalı, KVKK aydınlatmalı anonim harcama anketi
│   │   ├── ReferencesPage.tsx              # /referanslar: Kalibrasyon tablosu, dış kaynakça ve yazılım atıfı
│   │   └── Footer.tsx                      # Kompakt geliştirici bilgisi, sosyal bağlantılar, MIT lisansı ve veri durumu
│   ├── types/index.ts                      # Temiz veri, grup, alt grup ve endeks raporu tip tanımları
│   ├── utils/format.ts                     # Türkçe sayı, eksen yüzdesi, puan, tarih ve güven etiketi biçimlendiricileri
│   ├── index.css                           # Koyu tema + yüksek kontrastlı @media print renk değişkenleri ve yerel font yığını
│   ├── main.tsx                            # React 19 giriş noktası
│   └── App.tsx                             # Ana uygulama yönlendiricisi ve sayfa düzeni
├── tests/
│   ├── setup.ts                            # Vitest / jsdom test ortamı ve @testing-library/jest-dom matcher kurulumu
│   ├── components/                         # React bileşen testleri (App, AppDataError, Header, BasketExplorerSection, SurveyPage)
│   ├── indexEngine.test.ts                 # Laspeyres değişmezleri, Oca 2025 = 100 baz ve grup tutarlılığı testleri
│   ├── methodology.test.ts                 # Jevons, geriye doldurma yasağı, kafe enterpolasyonu, Student's t, anomali ve export testleri
│   ├── chaining2027.test.ts                # 2027+ yıllık Aralık zincirleme ve alt grup tutarlılığı testleri
│   ├── surveyApi.test.ts                   # CORS, CSRF, 413 UTF-8 stream abort, IP zinciri, HMAC rate limit, KVKK ve vercel.json testleri
│   ├── validateDataGate.test.ts            # Şema, aralık, anomali, PII allowlist ve arşiv doğrulama kapısı testleri
│   ├── pipelineHealth.test.ts              # Toplayıcı sağlık eşikleri, tazelik ve html_fallback uyarı testleri
│   ├── pipeline.test.ts                    # Uçtan uca karantina, idempotentlik, Web TÜFE/TÜİK senkron ve arşiv testleri
│   ├── collectors.test.ts                  # HTML/API ayrıştırıcı ve toplayıcı birim testleri
│   ├── sync.test.ts                        # Snapshot senkronizasyonu ve runtime schema guard testleri
│   ├── validators.test.ts                  # Anket yanıt doğrulama ve ağırlık birleştirme testleri
│   └── format.test.ts                      # Türkçe sayı, eksen, puan ve tarih biçimlendirme testleri
├── docs/
│   ├── METHODOLOGY.md                      # Metodoloji belgesi v1.2, kampanya/kalite kuralları ve revizyon günlüğü
│   ├── SURVEY_SETUP.md                     # /anket API güvenlik parametreleri, GitHub PAT ve Vercel kurulum rehberi
│   └── screenshot-overview.png             # Uygulama ekran görüntüsü
├── index.html                              # SEO meta etiketleri, OpenGraph/Twitter kartları, JSON-LD (sıfır dış font)
├── vercel.json                             # CSP/HSTS/XFO/Permissions-Policy/COOP güvenlik başlıkları ve SPA rewrite kuralları
├── tsconfig.json                           # Project references kökü (`tsconfig.app.json`, `tsconfig.node.json`, `tsconfig.test.json`)
├── vite.config.ts                          # Vite 8 (Rolldown) yapılandırması ve vendor chunk ayrıştırması
├── vitest.config.ts                        # Vitest 5 + v8 kapsam raporu ve klasör bazlı coverage eşikleri
└── package.json
```

---

## Kapsanan harcama grupları ve ağırlık yapısı

Kapsanan **9/13 COICOP-2018 bölümü**, resmi **TÜİK 2026** sepetinin **%83,70**'ine karşılık gelir (4 bölüm kapsam dışıdır: Ev eşyası %7,92, Sağlık %2,79, Sigorta ve finansal hizmetler ile Kişisel bakım/Çeşitli mal ve hizmetler toplam %5,59).

Hacettepe Öğrenci Harcama Anketi (`/anket`) `n ≥ 50` geçerli yanıta ulaşana kadar **Öğrenci Sepeti** profili, geçici proxy olarak **Cengiz & Saruç (2023)** (*Maliye Çalışmaları Dergisi*, Sayı 69, Tablo 7, `n = 393` lisans öğrencisi, Kırklareli 2021–22; kapsanan 9 grup = %92,17 → %100,00 normalize) dağılımını kullanır. Detaylı geçiş kuralları [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) ve uygulamadaki **`/referanslar`** sayfasında yer alır.

| Kod | Harcama Grubu | Geçici Proxy Öğrenci Sepeti | TÜİK 2026 Normalize | TÜİK 2026 Orijinal | Başlıca Veri Kaynakları |
|---|---|---:|---:|---:|---|
| `01` | **Gıda ve Alkolsüz İçecekler** | **%17,93** | %29,20 | %24,44 | Beytepe ŞOK Market + Web TÜFE Ex-ŞOK Gıda |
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

Gereksinimler: **Node.js 22+** (CI ortamı: Node 22; 20+ uyumlu) ve **npm**.

```bash
git clone git@github.com:ahasdemir/hacettepe-price-index.git
cd hacettepe-price-index
npm ci
npm run dev
```

Uygulama varsayılan olarak `http://localhost:5173` adresinde açılır.

### Komutlar

```bash
npm run validate-data     # Veri şeması, ağırlık toplamı, aylık süreklilik, sağlık/tazelik ve PII kontrolü
npm run typecheck         # Tüm TypeScript hedeflerini (src, api, tests, configs) `tsc -b` ile denetler
npm test                  # Vitest birim, entegrasyon ve bileşen testlerini çalıştırır (16 dosya, 357 test)
npm run test:coverage     # v8 kapsam raporu + klasör bazlı minimum coverage eşik kontrolü
npm run test:watch        # Vitest izleme (watch) modu
npm run collect           # Canlı kaynaklardan fiyat ve Web TÜFE anlık görüntüsü toplar
npm run sync-prices       # Anlık görüntüleri prices.json / webtufe_and_weights.json ile senkronize eder
npm run update-data       # collect + sync-prices + validate-data uçtan uca veri güncelleme akışı
npm run aggregate-survey  # data/survey/responses/ yanıtlarından data/survey/weights.json üretir
npm run build             # TypeScript tip kontrolü (`tsc -b`) + Vite 8 üretim derlemesi
npm run preview           # Üretim derlemesini yerel önizleme
```

---

## Otonom veri, kalite kapısı ve anket mimarisi

### 1. CI Kalite Kapısı (`.github/workflows/ci.yml`)

`main` dalına yapılan her push ve pull request üzerinde otomatik olarak **validate-data → typecheck (`tsc -b`) → test:coverage (v8 eşikleri) → build** adımları çalıştırılır. Bağımlılıklar `.github/dependabot.yml` ile haftalık olarak takip edilir.

### 2. Günlük Fiyat Toplama ve Senkronizasyon (`.github/workflows/update-prices.yml`)

Her gün **07:00 UTC (10:00 TRT)**'de (veya manuel `workflow_dispatch` ile) uçtan uca boru hattı çalışır:

1. **Canlı Veri Toplama (`scripts/collect_prices.mjs`):** Web TÜFE (`webtufe.com` + `/sepet-gezgini`), ŞOK Market (izlenen temel gıda ürünleri), Atatepe Cafe (FineDine QR menüsü), Çatı Açık Büfe (`caticafe.com/hacettepe`), Hacettepe SKSDB / Atletik PDF bağlantıları ile canlı üyelik ücret tabloları, ÖSYM resmi kılavuz PDF denetimi ve OfisGross izleme verilerini retry/backoff korumasıyla toplar; atomik yazar ve 365 günü aşan anlık görüntüleri aylık `data/snapshot_archive/YYYY-MM.json` dosyalarına arşivler.
2. **Senkronizasyon, Anomali Karantinası & Sağlık Alarmları (`scripts/sync_snapshots_to_prices.mjs`, `scripts/validate_data.mjs`):**
   - Doğrulanan ve `[0.4x, 2.5x]` tek adım filtresinden geçen fiyatları `data/prices.json`'a idempotent biçimde işler; sınır dışı sıçramaları `data/quarantine_anomalies.json` dosyasına `pending_review` olarak karantinaya alır.
   - Web TÜFE yeni ay açılışlarını (`prelim: true`) ve açıklanan resmi TÜİK değerlerini (`prelim` bayrağını kaldırarak) `data/webtufe_and_weights.json` (şema v2) dosyasına aktarır.
   - SKSDB / Atletik PDF veya canlı ücret tablosu değişikliklerini (`detectTariffAlerts`) ve ardışık bozuk/bayat kaynak durumlarını otomatik GitHub Issue uyarısıyla bildirir.
3. **Yayın Kapısı:** Şema/bütünlük doğrulaması, tip kontrolü, testler ve üretim derlemesi geçmeden `main` dalına değişiklik yazılmaz; başarılı yayın sonrası Vercel deploy hook tetiklenir.

### 3. Anonim Öğrenci Harcama Anketi (`.github/workflows/survey-weights.yml` & `api/survey.ts`)

1. Hacettepe kampüs ağındaki (AS24922) öğrenciler `/anket` sayfası üzerinden aylık harcama paylarını gönderir (`GET/POST /api/survey` → `api/survey.ts`).
2. API sıkı Origin / `Sec-Fetch-Site` / `Content-Type: application/json` kontrolü, UTF-8 bayt-doğru 16 KiB sınır ve günlük dönen geçici tuzlu `HMAC-SHA256` hız sınırlaması uygular; `total_try` değerini yalnızca bellekte doğrulayıp kalıcı kayıttan çıkarır, payları 1 ondalığa yuvarlayarak nötr bot kimliğiyle `data/survey/responses/YYYY-MM/<uuid>.json` dosyasına commit eder. GitHub Contents API çağrıları 10 sn zaman aşımı, sınırlı üstel geri çekilme (*retry/backoff*) ve opsiyonel `request_id` UUID'siyle idempotent yeniden deneme koruması altındadır.
3. `survey-weights.yml` tetiklenir; `scripts/aggregate_survey_weights.mjs` geçerli yanıtları tekilleştirip demokratik %10 kırpılmış ortalama (`n ≥ 10`), kesin Student's *t* %95 güven aralığı, Hamilton yuvarlama ve manipülasyon/patlama anomali kilidiyle `data/survey/weights.json` dosyasını günceller (`n ≥ 50` ve anomali kilidi yokken `status: "active"`). Ayrıntılı kurulum ve ortam değişkenleri için [`docs/SURVEY_SETUP.md`](docs/SURVEY_SETUP.md) dosyasına bakın.

---

## Veri kısıtları, bilinen sınırlamalar ve şeffaflık notları

- **Kısmi COICOP-2018 kapsamı (9/13 bölüm · %83,70):** Ev eşyası/mobilya (%7,92), sağlık (%2,79), sigorta ve finansal hizmetler ile kişisel bakım/çeşitli mal ve hizmetler (toplam %5,59) kampüse özgü doğrudan tarife bulunmadığından hariç tutulmuştur.
- **Geçici proxy ağırlıkları:** Hacettepe anketinde `n ≥ 50` geçerli yanıta ulaşılana kadar kullanılan Cengiz & Saruç (2023) ağırlıkları Kırklareli (2021–22) örneklemine dayanır ve Ankara/Hacettepe 2025–26 harcama yapısından sapabilir.
- **Anket erişim kısıtı ve seçim yanlılığı:** `/anket` erişiminin Hacettepe Üniversitesi kampüs IP bloklarıyla (AS24922) sınırlandırılması; kampüs dışında yaşayan, mobil veri kullanan veya kurumsal VPN kullanmayan öğrencileri dışlayarak sistematik seçim yanlılığı (*selection bias*) oluşturur.
- **Örneklem eşiğinin istatistiksel kırılganlığı:** `n ≥ 50` aktivasyon eşiği 9 harcama grubunun eşzamanlı ve dar güven aralıklarıyla tahmini için istatistiksel olarak kırılgan bir alt sınırdır (mevcut durum: `8 / 50` yanıt).
- **Anket altyapısı ölçeklenebilirlik sınırları:** `api/survey.ts` içindeki süreç içi (*in-memory*) hız sınırlaması Vercel'in çoklu serverless instance ve soğuk başlatma (*cold start*) mimarisinde instance'lar arasında paylaşılmadığı için dağıtık yük altında etkisiz kalabilir; ayrıca her anket yanıtının GitHub Contents API üzerinden tekil commit olarak yazılması yüksek eşzamanlı katılımda çakışma ve API limit riski nedeniyle ölçeklenmemektedir.
- **Doğrudan gözlem vs. Web TÜFE zinciri:** Kampüste giyim mağazası bulunmadığından Giyim & Ayakkabı grubu (%100) ile Gıda tamamlayıcı serisi (%60) ve ara ayları seyrek olan market kalemleri Web TÜFE aylık endeksleriyle tamamlanır; ŞOK Market için kamuya açık tarihsel API bulunmadığından geçmiş katalog noktaları arası Web TÜFE Gıda serisiyle köprülenir.
- **Topluluk verisi etiketli kalemler:** Ücret tablosu yayımlamayan özel kampüs yurtları (`community_reported`) ve resmi tavan listesi yayımlanmayan fakülte kantini serisi (`community_estimate`) arayüzde ve veri setinde açıkça işaretlenmiştir.
- **Kurumsal bağımsızlık:** Bu çalışma bağımsız bir açık veri ve iktisat projesidir; Hacettepe Üniversitesi, TÜİK veya Web TÜFE ile resmi kurumsal bağı yoktur.

---

## Gelecekte Yapılacaklar / Yol Haritası

### Kısa Vadede Planlananlar

- [ ] **Web TÜFE bağımsızlığı ve yedek/alternatif veri kaynağı planı:** Giyim & Ayakkabı (%100), Gıda tamamlayıcı zinciri (%60) ve Alkol-Tütün/İletişim tamamlayıcı serilerindeki tek-kaynak Web TÜFE bağımlılığını azaltmak için çoklu perakende toplayıcıları (ek zincir market/e-ticaret SKU'ları) ve doğrudan TÜİK/alternatif açık kaynak geri dönüş (*fallback*) stratejisi oluşturmak.
- [ ] **Veri kaynakları kullanım şartları ve veri lisansı dokümantasyonu:** Web TÜFE (`webtufe.com`), BETAM, Endeksa ve kamu tarife kaynakları için kullanım koşulları, atıf politikası ve açık veri yeniden dağıtım sınırlarını netleştiren lisans/atıf çerçevesi yayımlamak.
- [ ] **Anket altyapısını ölçeklenebilir hale getirmek:** `api/survey.ts` hız sınırlamasını dağıtık bir depoya (Upstash Redis / Vercel KV) taşımak ve yüksek eşzamanlılıkta her yanıt için GitHub Contents API commit'i yerine toplu/kuyruklu kayıt mimarisine geçmek.
- [ ] **Kapsam genişletme — 10. harcama grubu (Kişisel Bakım ve Hijyen):** `data/prices.json` içinde hazırlanan berber tavan tarifesi ve Cepte Şok hijyen SKU'larını (`kisisel_bakim_temizlik`) yıllık zincirleme ile 10. ana grup olarak endekse dahil etmek.
- [ ] **E2E ve erişilebilirlik (a11y) test otomasyonu:** Mevcut Vitest bileşen testlerini Playwright uçtan uca akış testleri ve `axe-core` otomatik WCAG 2.1 AA erişilebilirlik denetimleriyle genişletmek.

### Uzun Vadede Planlananlar

- [ ] **Anket örneklem genişletme ve temsil gücü (n = 300–400):** Minimum `n ≥ 50` eşiğini uzun vadede 300–400 yanıt hedefine yükseltmek; kampüs dışı/mobil öğrenciler için anonimleştirilmiş güvenli erişim mekanizması, fakülte/kampüs/barınma kotası ve *raking* (post-stratification) ağırlık kalibrasyonu uygulamak.
- [ ] **Kira ölçümünü iyileştirmek:** İlan kirası (*asking rent*, BETAM/Endeksa) ile mevcut kiracı sözleşme yenileme artışı ayrımını modellemek ve Beytepe–Çayyolu–Ümitköy–Etimesgut öğrenci konut aksına özel mahalle ağırlıkları geliştirmek.
- [ ] **Duyarlılık ve kuyruk (tail) analizi:** Ağırlık profili (yurt vs. kiralık ev öğrencisi, Öğrenci vs. TÜİK) ve kaynak bağımlılığı duyarlılık bantları ile medyan/kırpılmış çekirdek öğrenci enflasyonu ve uç grup şoku raporlaması eklemek.
- [ ] **Kapsam dışı kalan diğer COICOP bölümlerinin fizibilitesi:** Sağlık ve ev eşyası harcamaları için sürdürülebilir, doğrulanabilir öğrenci fiyat göstergeleri araştırmak.

---

## Yazar

**Ahmet Hasdemir** — Hacettepe Üniversitesi, İktisat & Matematik

[GitHub](https://github.com/ahasdemir) · [LinkedIn](https://www.linkedin.com/in/ahasdemir/) · [X (Twitter)](https://x.com/ahmethsdemir)

## Lisans

[MIT](LICENSE)
