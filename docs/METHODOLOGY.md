# HÜ-TÜFE Metodoloji Belgesi (v1.0) ve Revizyon Politikası

Bu belge, **HÜ-TÜFE (Hacettepe Öğrenci Fiyat Endeksi)** endeks motorunun matematiksel tanımını, gösterim penceresi ve arşiv politikasını, sepet ağırlığı geçiş protokolünü, veri kalitesi sınıflandırmasını, anomali karantinasını ve revizyon kurallarını tanımlar.

---

## 1. Kapsam ve Sınıflandırma Sınırları

HÜ-TÜFE, **COICOP-2018** uluslararası harcama sınıflandırmasının **12 ana grubundan 9'unu** kapsar. Bu 9 grup, resmi **TÜİK 2026 TÜFE** sepetinin **%83,70**'ine (ve geçici proxy olarak kullanılan Cengiz & Saruç 2023 Kırklareli öğrenci sepetinin **%92,17**'sine) karşılık gelir.

### Kapsanan 9 Ana Grup

| Kod | Grup ID | Harcama Grubu | Geçici Proxy Öğrenci Ağırlığı (%) | TÜİK 2026 Normalize (%) | TÜİK 2026 Orijinal (%) |
|---|---|---|---:|---:|---:|
| `01` | `gida` | Gıda ve Alkolsüz İçecekler | 17,93 | 29,20 | 24,44 |
| `02` | `ulastirma` | Ulaştırma | 9,95 | 19,86 | 16,62 |
| `03` | `barinma` | Konut ve Barınma | 29,46 | 13,62 | 11,40 |
| `04` | `yemekhane_kafe` | Yemekhane, Lokanta ve Kafe | 15,96 | 13,30 | 11,13 |
| `05` | `giyim` | Giyim ve Ayakkabı | 10,29 | 9,44 | 7,90 |
| `06` | `spor_kultur` | Spor, Dinlence ve Kültür | 2,52 | 5,19 | 4,34 |
| `07` | `bilgi_iletisim` | Bilgi ve İletişim | 2,87 | 3,70 | 3,10 |
| `08` | `alkol_tutun` | Alkollü İçecekler ve Tütün | 6,01 | 3,29 | 2,75 |
| `09` | `egitim_kampus` | Eğitim ve Kampüs Hizmetleri | 5,01 | 2,41 | 2,02 |
| **Toplam** | — | **9 / 12 COICOP-2018 Grubu** | **100,00** | **100,00** | **83,70** |

### Kapsam Dışı Tutulan 3 TÜİK Grubu (%16,30)

Kampüse özgü doğrudan ve düzenli takip edilebilir tarife kaynağı bulunmadığı için aşağıdaki 3 ana grup endeks dışında tutulmuştur:

- **Ev eşyası / Mobilya:** %7,92
- **Sağlık:** %2,79
- **Çeşitli mal ve hizmetler + Sigorta ve finansal hizmetler:** %5,59

Bu nedenle HÜ-TÜFE "tam 12 gruplu COICOP-2018 TÜFE" değil, **kapsanan 9 ana grup üzerinden %100,00'e ölçeklenmiş kısmi COICOP-2018 öğrenci fiyat endeksi** olarak yorumlanmalıdır.

---

## 2. Gösterim Penceresi (`2025-01 = 100`) ve 2023–2024 Arşivinin Rolü

Uygulamada ve dışa aktarılan raporlarda kamuya açık gösterim penceresi **`2025-01 = 100,00`** bazıyla başlar (`DISPLAY_START_PERIOD = '2025-01'`).

### Neden `2025-01 = 100`?

1. **Ortak kıyaslama tabanı:** Resmi TÜİK 2026 serileri ve bağımsız Web TÜFE platformu `2025=100` bazında raporlanır. HÜ-TÜFE'nin de `2025-01 = 100` tabanında sunulması, manşet endeksin doğrudan TÜİK ve Web TÜFE ile birebir ölçekte karşılaştırılmasını sağlar.
2. **Baz tutarlılığı (A1 kuralı):** Hem manşet endeks hem tüm 9 grup `2025-01` ayında tam `100,00` değerini alır; kümülatif değişim her zaman $\text{Kümülatif Değişim}_t = \text{Endeks}_t - 100$ özdeşliğini sağlar.

### Neden 2023–2024 Ham Verileri Repoda Korunuyor?

`data/prices.json` içinde 2022–2024 dönemine ait doğrulanmış resmi tarife gözlemleri (SKSDB yurt, yemekhane, EGO, dolmuş, KYK, ÖSYM) silinmez ve iki amaçla repoda saklanır:

1. **Kesintisiz 2025 yıllık enflasyonu (YoY):** Endeks motoru (`src/data/indexEngine.ts`) iç hesaplama ufkunu (`INTERNAL_PERIODS`) `2023-01` ayından başlatır. Bu sayede `2025-01` ve sonrasındaki her ay için 12 ay öncesine ($t - 12$) göre gerçek yıllık enflasyon (YoY) ve grup puan katkısı hesaplanabilir; ardından yalnızca $t \ge \text{2025-01}$ dönemi kamuya açık rapora aktarılır.
2. **Tarihsel tarife arşivi ve tekrarlanabilirlik:** Akademik inceleme, geçmiş zam şoklarının analizi ve açık veri denetimi için tüm tarihsel gözlemler `rawObservations` ve `data/prices.json` içinde bozulmadan korunur.

---

## 3. Endeks Hesaplama Kuralları

### 3.1. Kalem Düzeyi Fiyat Serisi Oluşturma Modları

Her izlenen kalem, veri kaynağının doğasına uygun tek bir seri oluşturma modu (`seriesMode`) ile aylık seriye dönüştürülür:

| Mod | Kullanıldığı Kalemler | Hesaplama Kuralı |
|---|---|---|
| `step` | SKSDB yurt, yemekhane, Atletik, KYK, EGO, dolmuş, katkı payı, ÖSYM, ÖTV tarifeleri | Resmi tarife, yürürlüğe girdiği aydan bir sonraki resmi güncellemeye kadar sabit taşınır ($P_{i,t} = P_{i,\text{son geçerli}}$). |
| `webtufe_*_chain` | Giyim (`webtufe_apparel_chain`), Gıda tamamlayıcı (`webtufe_food_chain`), İletişim (`webtufe_comms_chain`), Alkol-Tütün (`webtufe_alctob_chain`) | `webtufe.com` aylık grup değişim oranları (`*_wt_mom`) çarpımsal zincirlenir. Web TÜFE'nin Şubat 2025 başlangıcından önceki `2023–2024` iç dönemi yalnızca 2025 YoY hesabı için TÜİK yıllık referans oranlarıyla geriye köprülenir ve seri `2025-01 = 100` olarak yeniden bazlanır. |
| `interpolated_chain` | Beytepe ŞOK Market temel gıda ürünleri | Kesin tarihli katalog/canlı gözlemler çapa olarak korunur; ara boş aylar Web TÜFE Gıda aylık yörüngesiyle orantılı köprülenir. |
| `snapshot_only` / `inIndex: false` | 2025 sonrası takibe alınan işletmeler ve tamamlayıcı alt gruplar | Geçmiş baz serisini bozmamak ve çift saymayı önlemek için `intraGroupWeight = 0` ve `inIndex = false` ile yalnızca ek izleme serisi olarak sunulur. |

### 3.2. Ağırlıklı Laspeyres Formülü

Endekse giren her kalem $i$ için `2025-01 = 100` bazlı fiyat akrabası:

$$I_{i,t} = \frac{P_{i,t}}{P_{i,\text{2025-01}}} \times 100$$

Her harcama grubu $g \in \{1, \dots, 9\}$ için grup içi ağırlıkların toplamı $100$ olacak biçimde ($w_{i|g}$):

$$I_{g,t} = \sum_{i \in g,\;\text{inIndex}} \frac{w_{i|g}}{\sum_{j \in g} w_{j|g}} \cdot I_{i,t}$$

9 ana grubun normalize ağırlıkları $W_g$ (Hamilton / en büyük kalan yöntemiyle yuvarlanmış toplamı kesin $\sum_{g=1}^{9} W_g = 100{,}00$) üzerinden manşet endeks:

$$I_t = \sum_{g=1}^{9} \frac{W_g}{100} \cdot I_{g,t}$$

### 3.3. Aylık, Yıllık Değişim ve Tam Toplamlı Puan Katkısı

- **Aylık değişim (MoM):** $\text{MoM}_t = \left(\frac{I_t}{I_{t-1}} - 1\right) \times 100$
- **Yıllık değişim (YoY):** $\text{YoY}_t = \left(\frac{I_t}{I_{t-12}} - 1\right) \times 100$
- **Laspeyres yıllık puan katkısı:**

$$C_{g,t} = \frac{(W_g / 100) \cdot (I_{g,t} - I_{g,t-12})}{I_{t-12}} \times 100$$

Bu formül cebirsel olarak tam toplamlıdır: $\sum_{g=1}^{9} C_{g,t} = \text{YoY}_t$ (yuvarlama kaynaklı tolerans $\pm 0{,}05$ puan içinde).

---

## 4. Sepet Ağırlıkları ve Anket Geçiş Protokolü

HÜ-TÜFE iki ağırlık profili sunar: varsayılan **Öğrenci Sepeti** (`student_budget`) ve kıyaslama amaçlı **TÜİK 2026** (`tuik_2026`).

### 4.1. Geçici Proxy Ağırlık Seti (Cengiz & Saruç, 2023)

Hacettepe öğrencilerine özel birincil harcama anketi yeterli örneklem büyüklüğüne ulaşana kadar geçici proxy olarak şu hakemli çalışma kullanılır:

> Cengiz, Y., & Saruç, N. T. (2023). Kırklareli Üniversitesi'nin kent ekonomisine katkısı. *Maliye Çalışmaları Dergisi*, (69), 31–47. `https://doi.org/10.26650/mcd2023-1269186` (Tablo 7, $n = 393$ lisans öğrencisi, 2021–2022).

**Bilinen kısıtlar:** Örneklem farklı bir il (Kırklareli vs. Ankara) ve farklı bir dönem (2021–22 vs. 2025–26) yansıtmaktadır. Bu durum arayüzde (`weightSource.isProxy === true`) ve rapor notlarında açıkça etiketlenir.

### 4.2. Hacettepe Öğrenci Harcama Anketi (`/anket`) Geçiş Kuralları

Birincil Hacettepe öğrenci ağırlıklarının toplanması ve devreye alınması tam otomatik ve denetlenebilir bir boru hattıyla yürütülür (kurulum ayrıntıları: [`docs/SURVEY_SETUP.md`](./SURVEY_SETUP.md)):

1. **Anonim veri toplama (`/anket` → `api/survey.ts`):** Yalnızca 9 harcama grubunun yüzde payları, toplam aylık harcama tutarı (TL), UTC saatine yuvarlanmış zaman damgası ve isteğe bağlı anonim demografik etiketler `data/survey/responses/YYYY-MM/<uuid>.json` yoluna kaydedilir. Ad, e-posta, öğrenci numarası veya IP adresi saklanmaz.
2. **Doğrulama ve birleştirme (`scripts/aggregate_survey_weights.mjs`):**
   - Bozuk JSON dosyaları atlanır; yanıt ID'si üzerinden tekilleştirme yapılır.
   - Aylık bütçe `[500, 250.000]` TL aralığında, en az 3 grup sıfırdan büyük ve pay toplamı `100 ± 0,5` bandında olmalıdır.
   - Her grup için ortalama, medyan, örneklem standart sapması ($s$), standart hata ($SE = s/\sqrt{n}$) ve **%95 güven aralığı** ($\bar{x} \pm 1{,}96 \cdot SE$, `[0, 100]` aralığına kırpılmış) hesaplanır.
   - Ağırlıklar kesin `100,00` toplamına normalize edilir ve `data/survey/weights.json` dosyasına atomik olarak yazılır.
3. **Otomatik aktivasyon eşiği (`n ≥ 50`):**
   - `response_count < 50`: `status: "collecting"`, `weights: null` (ön hesap `preliminary_weights` altında tutulur; endeks motoru Kırklareli 2021–22 proxy ağırlıklarını kullanmayı sürdürür).
   - `response_count ≥ 50`: `status: "active"`, `weights` kesin 9 grup ağırlığını içerir; `src/data/indexEngine.ts` kod değişikliği gerektirmeden otomatik olarak Hacettepe anket ağırlıklarına geçer (`weightSource.isProxy = false`).

---

## 5. Veri Kalitesi Sınıflandırması ve Anomali Karantinası

### 5.1. Güven Etiketleri ve Ağırlık Kalitesi Ayrıştırması

`data/prices.json` içindeki her gözlem `scripts/validate_data.mjs` tarafından denetlenen 6 kanonik güven sınıfından birini taşır:

| `confidence` | Arayüz Etiketi | Kalite Kovası |
|---|---|---|
| `verified` | Resmi / Doğrulanmış | Doğrudan Gözlem (`directObservedWeightPct`) |
| `press_reported` | Basın / Duyuru | Doğrudan Gözlem (`directObservedWeightPct`) |
| `catalog_archive` | Katalog Arşivi | Doğrudan Gözlem (`directObservedWeightPct`) |
| `webtufe` | Web TÜFE | Proxy / Zincir (`proxyWeightPct`) |
| `community_reported` | Topluluk / Reddit | Topluluk Verisi (`communityWeightPct`) |
| `community_estimate` | Tahmini Aralık | Topluluk Verisi (`communityWeightPct`) |

Endeks motoru her raporda bu üç kovanın manşet ağırlığı içindeki payını (`directObservedWeightPct + proxyWeightPct + communityWeightPct = 100%`), `2025+` penceresinde 2 veya daha az gözleme sahip seyrek kalem sayısını (`sparseItemsCount`) ve cari ayın ön veri olup olmadığını (`isPreliminary`) dinamik hesaplar.

### 5.2. Anomali Karantinası (`data/quarantine_anomalies.json`)

Otomatik web kazıma sırasında hatalı eşleşme veya site şablon değişikliğinin üretim verilerini bozmasını engellemek için `scripts/sync_snapshots_to_prices.mjs` iki katmanlı koruma uygular:

1. **Mutlak fiyat sınırları (`[minPrice, maxPrice]`):** Her kalem için tanımlı makul TL aralığı dışındaki değerler reddedilir (`kind: "out_of_bounds"`).
2. **Tek adım sıçrama süzgeci (`[0,4x, 2,5x]`):** Bir önceki doğrulanmış gözleme göre 2,5 katından fazla artış veya %60'tan fazla düşüş gösteren okumalar `data/prices.json` dosyasına **yazılmaz** (`kind: "single_step_ratio"`).

Reddedilen tüm okumalar `data/quarantine_anomalies.json` dosyasında `(date, itemId, nextPrice)` anahtarıyla tekilleştirilerek `status: "pending_review"` biçiminde saklanır. Gerçek bir zam şoku teyit edildiğinde kayıt manuel inceleme sonrası onaylanarak ana veri setine işlenir.

### 5.3. Veri Bütünlüğü ve Atomik Yazım Kuralları

- Tüm JSON yazımları geçici dosya + `rename` yöntemiyle atomik yapılır ve `.bak` yedeği oluşturulur.
- `loadSnapshotStore` bozuk veya şema dışı JSON gördüğünde geçmişi sessizce sıfırlamaz; işlemi hata ile durdurur.
- Aynı gün içinde yapılan ek toplama koşularında mevcut `ok` kaynaklar başarısız (`error`/`partial`/`blocked`) çıktılarla ezilmez; 365 gün sınırını aşan eski anlık görüntüler silinmez, `data/snapshot_archive/YYYY.json` altına arşivlenir.
- Her güncelleme öncesinde `scripts/validate_data.mjs` (ağırlık toplamı `100,00 ± 0,02`, aylık süreklilik, benzersiz ID, pozitif sonlu fiyat, geçerli `confidence` enum) ve `npm test` (Vitest) kapısından geçer.

---

## 6. Vintaj ve Revizyon Politikası

1. **Ön veri (`prelim: true`) → Kesin veri dönüşümü:** Cari ayın Web TÜFE değerleri ay içinde günlük güncellenebilir ve resmi TÜİK verisi açıklanana kadar `prelim: true` (öncü veri) etiketiyle gösterilir. Resmi TÜİK aylık/yıllık enflasyonu yayımlandığında `sync_snapshots_to_prices.mjs` ilgili aya `tuik_mom` ve `tuik_yoy` alanlarını geri doldurur ve `prelim` bayrağını otomatik kaldırır.
2. **Kapanmış dönemlerin korunması:** Resmi TÜİK verisi kesinleşmiş geçmiş dönemlerin Web TÜFE değerleri üzerine yazılmaz; manuel kürasyonla girilen gözlemler otomatik kazıma tarafından ezilmez (`manual_conflicts` raporlanır).
3. **Resmi tarife değişikliği uyarıları:** Hacettepe SKSDB ve HacettepeAtletik sayfalarındaki PDF bağlantılarında yeni dosya, ETag, `Last-Modified`, dosya boyutu veya canlı üyelik tablosu değişikliği saptandığında `detectTariffAlerts` otomatik bildirim üretir ve CI üzerinden GitHub Issue açılır.
4. **Düzeltme izlenebilirliği:** Karantinadan onaylanan fiyat sıçramaları, geçmişe dönük resmi tarife düzeltmeleri veya ağırlık geçişi (`collecting` → `active`) tümüyle Git commit geçmişi üzerinden versiyonlanır ve denetlenebilir tutulur.

---

## 7. Kurumsal Bağımsızlık

HÜ-TÜFE bağımsız, açık kaynaklı ve açık verili bir öğrenci iktisat projesidir; Hacettepe Üniversitesi, TÜİK veya Web TÜFE ile resmi kurumsal bağı bulunmamaktadır.
