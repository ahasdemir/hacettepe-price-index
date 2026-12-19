# HÜ-TÜFE — Hacettepe Öğrenci Fiyat Endeksi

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

- **Harcama grubu bazlı tarihsel analiz:** Manşet endeksin yanında 6 ana harcama grubunun (Gıda, Ulaştırma, Konut & Barınma, Yemekhane & Kafe, Spor & Kültür, Eğitim) 48 aylık seyrini, yıllık enflasyona puan katkılarını ve aylık zam şoklarını ayrı ayrı gösterir.
- **TÜİK 2026 COICOP-2018 ağırlık uyumu:** Varsayılan hesaplamada TÜİK’in 2026 resmi sepet ağırlıkları nispi oranları bozulmadan normalize edilir; istenirse tek tıkla alternatif **Öğrenci Sepeti** ağırlık profiliyle kıyaslanabilir.
- **Hacettepe öncelikli + Web TÜFE tamamlayıcı gıda serisi:** Beslenme ve market grubunda birincil veri kaynağı olarak Hacettepe Merkez Yemekhane ve Beytepe ŞOK Market gözlemleri kullanılır; günlük geçmişi kamuya açık olmayan taze gıda kalemleri ve ara aylar `webtufe.com` Gıda ve Alkolsüz İçecekler aylık serisiyle zincirlenir.
- **Sepet Gezgini (Basket Explorer):** Tüm gruplar ve alt kalemler aranabilir bir ağaç yapısında listelenir; seçilen herhangi bir kalemin (ör. *EGO Öğrenci Abonmanı*, *Beytepe 4K Yurt*, *Hacettepe Yemekhane*, *KYK Tip 6*, *Atatepe / Parlar Yurdu*) tarihsel grafiği ve kaynaklı zam tarihçesi sağdaki inceleme panelinde açılır.
- **Şeffaf güven etiketleri:** Her gözlem kaynağına göre sınıflandırılır (`Resmi / Doğrulanmış`, `Web TÜFE`, `Basın / Duyuru`, `Katalog Arşivi`, `Topluluk / Reddit`, `Tahmini Aralık`).

---

## Proje yapısı

```text
hacettepe-price-index/
├── data/
│   ├── prices.json                     # 15 kategori, 79 seri, 257 tarihli fiyat gözlemi
│   ├── webtufe_and_weights.json        # Web TÜFE 2025–2026 aylık serisi & TÜİK 2026 ağırlıkları
│   ├── DATA_SUMMARY.md                 # Tüm resmi tarifeler ve özet tablolar
│   └── CAMPUS_BUSINESSES_REPORT.md     # Kampüs işletmeleri, kantin ve otomat araştırması
├── src/
│   ├── data/
│   │   └── indexEngine.ts              # Saf TypeScript Laspeyres endeks ve katkı motoru
│   ├── components/
│   │   ├── Header.tsx                  # Sabit üst bar, ağırlık profili seçici ve PDF yazdırma
│   │   ├── HeroReportCard.tsx          # Manşet enflasyon kartı ve özet bulgu şeridi
│   │   ├── HeadlineChartSection.tsx    # Bölüm 01: Genel endeks ve Web TÜFE / TÜİK kıyaslaması
│   │   ├── GroupComparisonSection.tsx  # Bölüm 02: 6 grup karşılaştırma, puan katkısı, zam şokları
│   │   ├── BasketExplorerSection.tsx   # Bölüm 03: 2 sütunlu Sepet Gezgini ve inceleme paneli
│   │   ├── FoodIntegrationSection.tsx  # Bölüm 04: Hacettepe + Web TÜFE gıda entegrasyonu
│   │   ├── MethodologySection.tsx      # Bölüm 05: TÜİK 2026 ağırlık tablosu ve metodoloji
│   │   └── Footer.tsx                  # Kaynaklar ve yasal uyarı
│   ├── types/index.ts                  # Veri ve endeks şemaları
│   ├── utils/format.ts                 # Türkçe sayı, tarih ve güven etiketi biçimlendiriciler
│   └── App.tsx                         # Ana rapor düzeni
├── docs/
│   └── screenshot-overview.png         # Uygulama ekran görüntüsü
└── package.json
```

---

## Kapsanan harcama grupları ve ağırlıklar

Kapsanan 6 ana grup, resmi **TÜİK 2026 COICOP-2018** sepetinin **%69,95**’ini oluşturur. Varsayılan HÜ-TÜFE profilinde bu ağırlıklar grup içi oranlar korunarak `%100`’e ölçeklenmiştir:

| Kod | Harcama Grubu | TÜİK 2026 Orijinal | HÜ-TÜFE (Varsayılan) | Öğrenci Sepeti (Alt.) | Başlıca Veri Kaynakları |
|---|---|---:|---:|---:|---|
| `01` | **Gıda ve Alkolsüz İçecekler** | %24,44 | **%34,94** | %22,00 | Beytepe ŞOK Market (Evin, Deren, Piyale, Mis, Anadolu Mutfağı) + Web TÜFE Gıda |
| `02` | **Ulaştırma** | %16,62 | **%23,76** | %12,00 | EGO öğrenci abonman & tek biniş, Ankara dolmuş, HÜ araç pulu & Sıhhiye otopark |
| `03` | **Konut ve Barınma** | %11,40 | **%16,30** | %35,00 | HÜ Yurtları & Öğrenci Evleri, Konukevleri, Beytepe KYK Tip 6, genel KYK, öğrenci kirası |
| `04` | **Yemekhane, Lokanta ve Kafe** | %11,13 | **%15,91** | %22,00 | HÜ Merkez Yemekhane (2021–2026), fakülte kantini, CoffeeLAB, Coffy BAM, 2026 kampüs bazları |
| `05` | **Spor, Dinlence ve Kültür** | %4,34 | **%6,20** | %5,00 | Hacettepe Atletik (Beytepe Olimpik Havuz & Fitness öğrenci paketleri), kütüphane |
| `06` | **Eğitim ve Kampüs Hizmetleri** | %2,02 | **%2,89** | %4,00 | SBE tezsiz yüksek lisans, uzatmalı katkı payı, HÜ-TÖMER, Web TÜFE eğitim referansı |
| **Toplam** | **6 Ana Grup** | **%69,95** | **%100,00** | **%100,00** | **79 ham seri · 257 gözlem** |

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
- **Katkıların tam toplamı:** Her harcama grubunun yıllık enflasyona puan katkısı Laspeyres toplam formülüyle hesaplanır; 6 grubun katkıları toplamı manşet yıllık enflasyona eşittir.
- **2026 baz serilerinin ayrımı:** Geçmiş 3 yıllık arşivi bulunmayan kampüs içi işletmeler (*Atatepe Yurdu*, *Parlar Kız Öğrenci Evi*, *Çatı Açık Büfe*, *Pilavita*, *China Box*, *Queen’s Burger*, *HÜ-TÖMER*) 2023 geriye dönük endeksini bozmamak için endeks dışında **2026 Baz (T0)** olarak Sepet Gezgini’nde sunulur.
- **Doğrudan yazdırılabilir rapor:** Üst bardaki **Yazdır / PDF** düğmesiyle navigasyon ve filtre kromu gizlenerek temiz PDF çıktısı alınabilir.

---

## Veri kısıtları ve şeffaflık notları

- **Kapsam dışı TÜİK grupları (%30,05):** Giyim ve ayakkabı (%7,90), ev eşyası (%7,92), bilgi ve iletişim (%3,10), sağlık (%2,79), alkollü içecekler ve tütün (%2,75) ile sigorta/çeşitli mal ve hizmetler (%5,59) kampüse özgü doğrudan tarife bulunmadığı için ilk fazda hariç tutulmuştur.
- **ŞOK Market geçmiş arşivi:** Ne `sokmarket.com.tr` ne de TÜBİTAK `marketfiyati.org.tr` kamuya açık tarihsel fiyat arşivi (time-series API) sunmaktadır. Doğrulanmış aktüel katalog noktaları (`okatalog.com`, `akakce.com`, Ocak 2023 fiyat sabitleme) arasındaki boş aylar Web TÜFE Gıda aylık serisiyle zincirlenmiştir.
- **Özel kampüs yurtları (Atatepe & Parlar):** İki kurum da web sitelerinde ücret tablosu yayınlamamaktadır. Veri setindeki tutarlar `r/Hacettepe` ve `r/UniversityTR` üzerindeki tarihli öğrenci paylaşımlarından derlenmiştir (`community_reported`); 2022–2023 ve 2023–2024 yılları için doğrulanabilir kayıt bulunmadığından tahmini değer uydurulmamıştır.
- **Fakülte kantinleri ve otomatlar:** SKSDB yalnızca merkezi yemekhane ücretlerini yayınlar; fakülte kantinleri ve otomatlar için resmi tavan fiyat listesi web’de bulunmadığından kantin serisi `community_estimate` etiketiyle işaretlenmiştir.
- **Kurumsal bağımsızlık:** Bu çalışma bağımsız bir açık veri ve iktisat projesidir; Hacettepe Üniversitesi ile resmi kurumsal bağı yoktur.

---

## Yol haritası

- [ ] GitHub Actions cron işiyle ŞOK Market, Coffy BAM, Ofiss Kırtasiye ve Çatı Açık Büfe için günlük otomatik fiyat arşivleyici
- [ ] Aylık Web TÜFE ve TÜİK değerlendirme raporlarının otomatik JSON senkronizasyonu
- [ ] Kampüs içi fakülte kantini ve otomat fiyatları için doğrulanmış fiş/fotoğraf tabanlı öğrenci katkı formu
- [ ] Harcama grubu bazlı CSV / JSON dışa aktarım ve karşılaştırmalı kişisel enflasyon hesaplayıcısı

---

## Yazar

Ahmet Hasdemir — İktisat öğrencisi (Matematik yandal), Hacettepe Üniversitesi

[GitHub](https://github.com/ahasdemir) · [LinkedIn](https://www.linkedin.com/in/ahasdemir/)

## Lisans

[MIT](LICENSE)
