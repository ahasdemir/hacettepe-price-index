# hütüfe Metodoloji Belgesi (v1.2) ve Revizyon Politikası

Bu belge, **hütüfe (Hacettepe Öğrenci Fiyat Endeksi)** endeks motorunun matematiksel tanımını, gösterim penceresi (`Oca 2025 = 100`) ve arşiv politikasını, sepet ağırlığı ve grup içi (`intraGroupWeight`) ağırlık gerekçelerini, temel düzey Jevons toplulaştırmasını, kampanya/kalite-gramaj düzeltme kurallarını, anket ağırlık istatistiğini (demokratik eşit-öğrenci ağırlıklandırması, Student's $t$, %10 kırpılmış ortalama, anomali kilidi ve bilinen kısıtlar), 4 kovaya ayrıştırılmış veri kalitesi ile bayat taşıma (carry-forward) sınırlarını ve revizyon günlüğünü tanımlar.

---

## 1. Kapsam ve Sınıflandırma Sınırları

hütüfe, **COICOP-2018** uluslararası harcama sınıflandırmasının **13 ana bölümünden 9'unu** kapsar. Bu 9 bölüm, resmi **TÜİK 2026 TÜFE** sepetinin **%83,70**'ine (ve geçici proxy olarak kullanılan Cengiz & Saruç 2023 Kırklareli öğrenci sepetinin **%92,17**'sine) karşılık gelir.

### Kapsanan 9 Ana Bölüm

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
| **Toplam** | — | **9 / 13 COICOP-2018 Bölümü** | **100,00** | **100,00** | **83,70** |

### Kapsam Dışı Tutulan 4 COICOP-2018 Bölümü (%16,30)

Kampüse özgü doğrudan ve düzenli takip edilebilir tarife kaynağı bulunmadığı için COICOP-2018 sınıflamasındaki aşağıdaki **4 ana bölüm** (veri dosyasında Sigorta/Finans ile Kişisel Bakım/Çeşitli birleşik 3 özet satırda raporlanır) endeks dışında tutulmuştur:

1. **Ev eşyası, ev aletleri ve rutin ev bakımı (COICOP 05):** %7,92
2. **Sağlık (COICOP 06):** %2,79
3. **Sigorta ve finansal hizmetler (COICOP 12)** + **4. Kişisel bakım, sosyal koruma ve çeşitli mal/hizmetler (COICOP 13):** toplam %5,59

Bu nedenle hütüfe "tam 13 bölümlü COICOP-2018 TÜFE" değil, **kapsanan 9 ana bölüm üzerinden %100,00'e ölçeklenmiş kısmi COICOP-2018 öğrenci fiyat endeksi** olarak yorumlanmalıdır.

---

## 2. Gösterim Penceresi (`Oca 2025 = 100`) ve 2023–2024 Arşivinin Rolü

Uygulamada ve dışa aktarılan açık veri raporlarında kamuya açık gösterim penceresi **`Oca 2025 = 100,00`** (`DISPLAY_START_PERIOD = '2025-01'`) tek-ay bazıyla başlar.

### Neden `Oca 2025 = 100` (ve TÜİK `2025 = 100` ile Farkı)?

1. **Tek-ay baz vs. yıllık ortalama baz ayrımı:** Resmi TÜİK 2026 serisi ve Web TÜFE, `2025 yıl ortalaması = 100` bazını kullanır; hütüfe ise tüm manşet, grup ve karşılaştırma serilerini **`Oca 2025 = 100` (`2025-01 = 100`)** tek-ay başlangıç bazına yeniden ölçekler. Böylece manşet endeks, Web TÜFE ve TÜİK aynı başlangıç noktasından (`100,00`) birebir kıyaslanır. Açık veri JSON dışa aktarımları (`buildOpenDataJsonPayload`) `basePeriod: '2025-01'` ve `baseLabel: 'Oca 2025 = 100'` alanlarını açıkça taşır ve yanıltıcı eski `index2023` takma adını dışlar.
2. **Baz tutarlılığı (A1 kuralı):** Hem manşet endeks hem tüm 9 grup `2025-01` ayında tam `100,00` değerini alır; kümülatif değişim her zaman $\text{Kümülatif Değişim}_t = \text{Endeks}_t - 100$ özdeşliğini sağlar.

### Neden 2023–2024 Ham Verileri Repoda Korunuyor?

`data/prices.json` içinde 2022–2024 dönemine ait doğrulanmış resmi tarife gözlemleri (SKSDB yurt, yemekhane, EGO, dolmuş, KYK, ÖSYM) silinmez ve iki amaçla repoda saklanır:

1. **Kesintisiz 2025 yıllık enflasyonu (YoY):** Endeks motoru (`src/data/indexEngine.ts`) iç hesaplama ufkunu (`INTERNAL_PERIODS`) `2023-01` ayından başlatır. Bu sayede `2025-01` ve sonrasındaki her ay için 12 ay öncesine ($t - 12$) göre gerçek yıllık enflasyon (YoY) ve grup puan katkısı hesaplanır; ardından yalnızca $t \ge \text{2025-01}$ dönemi kamuya açık rapora aktarılır.
2. **Kıyaslama serileri başlangıç sınırları (TÜİK Resmi & Web TÜFE):** `data/webtufe_and_weights.json` içindeki resmi TÜİK manşet aylık ve yıllık enflasyon serileri (`tuik_mom`, `tuik_yoy`) `2025-01`'den itibaren (Ocak 2025: aylık `%5,03`, yıllık `%42,12`) kesintisiz olarak yer alır. Web TÜFE ise çevrim içi fiyat toplamaya **31 Aralık 2024** tarihinde başladığından (`webtufe.com` aylık değerlendirme raporları `2025-02`'den başlar), gerçek 12 aylık Web TÜFE yıllık enflasyon (`wt_yoy`) serisi yalnızca ilk 12 aylık gözlem dönemi olan **`2025-12`** (`%33,20`) ve sonrası için yayımlanır; öncesindeki `2025-01..2025-11` ayları geriye dönük tahmin veya yapay doldurma yapılmaksızın `null` tutulur.
3. **Tarihsel tarife arşivi ve tekrarlanabilirlik:** Akademik inceleme, geçmiş zam şoklarının analizi ve açık veri denetimi için tüm tarihsel gözlemler `rawObservations` ve `data/prices.json` içinde bozulmadan korunur.

---

## 3. Endeks Hesaplama Kuralları

### 3.1. Temel Düzey Aylık Toplulaştırma (Jevons Geometrik Ortalaması) ve Geriye Sabit Doldurma Yasağı

IMF/ILO CPI Manual ve Eurostat HICP standartları uyarınca temel düzey (elementary aggregate) aylık fiyat oluşumunda iki kritik koruma uygulanır:

1. **Çoklu gözlem içeren aylarda Jevons geometrik ortalaması (`computeJevonsGeometricMean`):** Aynı takvim ayı içinde bir kalem için birden fazla fiyat gözlemi kaydedildiğinde (ör. günlük ŞOK Market çekimleri), son gözlemin tüm ayı ezmesi ("last-observation-wins") yerine aylık temsil fiyatı gözlemlerin geometrik ortalaması olarak hesaplanır:
   $$P_{i,m} = \left(\prod_{k=1}^{K_m} p_{i,m,k}\right)^{1 / K_m} = \exp\!\left(\frac{1}{K_m} \sum_{k=1}^{K_m} \ln p_{i,m,k}\right)$$
   İzleyen gözlemsiz aylara ileri taşıma (`step` / `snapshot_only`) yapılırken ilgili ayın son yürürlükteki tarifesi taşınır.
2. **Geriye sabit doldurma / geriye ekstrapolasyon yasağı (Class-Mean Renormalization):** İlk gözlemi $t_0 > \text{2023-01}$ olan geç başlangıçlı seriler (ör. 2024 ortasında başlayan spor/kafe/özel yurt serileri veya `2025-07`'de başlayan süt serisi) ilk gözlem öncesindeki aylara **asla** ilk fiyatıyla sabit geri doldurulmaz (`internalPrice[p] = undefined`). Böylece 2024→2025 geçişinde yapay `%0 YoY` aşağı yönlü yanlılık üretilmez:
   - $t < t_0$ aylarında ilgili kalem hem paydan hem paydadan düşülerek **aktif kalem ağırlıkları dinamik olarak yeniden normalize edilir** (sınıf-ortalaması emsal tamamlama / class-mean imputation).
   - `2025-01` sonrasında sepete giren çekirdek kalemler (ör. `sok_mis_bakraclik_sut_1l`, ilk gözlem `2025-07`), giriş ayında kendi temel alt grubunun aktif emsal endeksine (`lateEntryLinkIndex`) zincirlenerek hem sıfır giriş sıçraması hem tam alt grup–ana grup toplama tutarlılığı korunur.

### 3.2. Kalem Düzeyi Fiyat Serisi Oluşturma Modları

Her izlenen kalem, veri kaynağının doğasına uygun tek bir seri oluşturma modu (`seriesMode`) ve gerekirse `interpolationMode` ile aylık seriye dönüştürülür:

| Mod | Kullanıldığı Kalemler | Hesaplama Kuralı |
|---|---|---|
| `step` | SKSDB yurt, yemekhane, Atletik, KYK, özel yurt, EGO, dolmuş, katkı payı, ÖSYM, ÖTV tarifeleri, BETAM kira | Gözlenen tarife veya gösterge yürürlüğe girdiği aydan bir sonraki güncellemeye kadar ileri taşınır; aynı aydaki çoklu gözlemler Jevons ile birleştirilir. İlk gözlem öncesindeki aylar boş (`undefined`) bırakılır. |
| `webtufe_*_chain` | Giyim (`webtufe_apparel_chain`), Gıda tamamlayıcı (`webtufe_food_chain`), İletişim (`webtufe_comms_chain`), Alkol-Tütün (`webtufe_alctob_chain`) | `2025-01 = 100` çıpasından itibaren `2025-02` sonrası doğrulanmış aylık `*_wt_mom` oranlarıyla ileri zincirlenir. `2024-02..2024-12` dönem düzeyleri, keyfi köprü katsayısı kullanılmaksızın doğrudan `data/webtufe_and_weights.json` içindeki doğrulanmış resmi `*_tuik_yoy` (`2025-02..2025-12`) oranlarından türetilir: $I_{\text{2024-}m} = I_{\text{2025-}m} / (1 + \text{YoY}^{\text{TÜİK}}_{\text{2025-}m}/100)$. Yalnızca `2024-02` öncesi arşiv sürekliliği (`2023-01..2024-01`) için `PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE` sabitindeki resmi 2023–2024 Aralık TÜİK yıllık oranları ve `2024-01` için log-doğrusal orta nokta kullanılır. |
| `interpolated_chain` (`webtufe_food`) | Beytepe ŞOK Market temel gıda ürünleri | Kesin tarihli katalog/canlı gözlemler çapa olarak korunur (aynı ay içi çoklu gözlemler Jevons ile birleştirilir); ilk çapa öncesi geriye ekstrapolasyon yapılmaz. İki çapa arasındaki boş aylar ham Web TÜFE Gıda aylık yörüngesiyle orantılı köprülenir. |
| `interpolated_chain` (`log_linear`) | Kampüs kafe zincirleri (`coffeelab_filtre_kahve`, `coffy_filtre_kahve`) | Market gıda zincirinden tamamen bağımsızdır. İki gözlenen menü çapası arasındaki ara aylar saf log-doğrusal (sabit aylık geometrik büyüme) enterpolasyonla hesaplanır: $P_t = P_{t_1} \cdot (P_{t_2} / P_{t_1})^{(t - t_1)/(t_2 - t_1)}$. İlk çapa öncesi boş (`undefined`), son çapa sonrası ise dış ekstrapolasyon yapılmaksızın düz ileri taşınır. |
| `snapshot_only` / `inIndex: false` | 2025 sonrası takibe alınan işletmeler ve referans seriler | Geçmiş baz serisini bozmamak için `intraGroupWeight = 0` ve `inIndex = false` tutulur; `chainFromPeriod: '2027-01'` etiketli seriler yıllık Aralık zincirlemesiyle sepete dahil olur. |

### 3.3. Gıda Grubunda Çift Sayımın Arındırılması (Ex-ŞOK Tamamlayıcı Zincir)

`01 · Gıda ve Alkolsüz İçecekler` grubunda Beytepe ŞOK Market temel ürünleri (%40) ile tamamlayıcı Web TÜFE Gıda zinciri (`webtufe_gida_genel`, %60) bir arada kullanılır. ŞOK sepetindeki 9 temel ürün, Web TÜFE Gıda genel endeksi içinde zaten yer alan 5 alt grupla örtüşmektedir:

- **Bitkisel sıvı yağlar** (1,04), **Çay ve demlenerek hazırlanan bitkisel ürünler** (0,73), **Yumurtalar** (0,63), **Çiğ ve tam yağlı süt** (0,60) ve **Tahıllar** (0,49) → toplam örtüşme payı $s = 3{,}49 / 24{,}44 \approx 0{,}1428$ (%14,28).

Çift sayımı önlemek için `webtufe_gida_genel` serisinde ham Web TÜFE Gıda yerine örtüşen 5 alt grubun ŞOK çekirdek endeksinden arındırıldığı tamamlayıcı aylık değişim oranı kullanılır:

$$r_{\text{tamamlayıcı}, t} = \frac{r_{\text{WebTÜFE Gıda}, t} - s \cdot r_{\text{ŞOK Çekirdek}, t}}{1 - s}$$

Döngüselliği önlemek amacıyla ŞOK ürünlerinin kendi ara-ay enterpolasyonunda ham `WEB_TUFE_CHAINS.food` zinciri korunur; arındırma yalnızca `webtufe_gida_genel` serisine uygulanır.

### 3.4. Kampanya ve İndirim Politikası (Promotion & Discount Policy)

IMF/ILO CPI Manual (Bölüm 6) ve Eurostat HICP kuralları doğrultusunda indirim ve kampanya fiyatları şu ilkelere göre işlenir:

1. **Koşulsuz ve herkese açık raf/menü indirimleri dahil edilir:** Tüm tüketicilerin ek üyelik, kupon veya kredi kartı şartı olmaksızın erişebildiği perakende raf indirimleri (ör. ŞOK Market standart indirimli etiket fiyatları, kamuya açık öğrenci tarife indirimleri) gözlem olarak kaydedilir. Aynı ay içinde hem kampanya hem normal fiyat görüldüğünde aylık değer **Jevons geometrik ortalaması** (`computeJevonsGeometricMean`) ile dengelenerek tek günlük geçici şokların son-gözlem etkisi azaltılır.
2. **Koşullu, sadakat kartlı ve kuponlu indirimler hariç tutulur:** Yalnızca belirli banka kartı, mobil uygulama kuponu, "25 TL üzeri alışverişe özel" kasa arkası promosyonu, son kullanma tarihi yaklaşmış stok eritme veya kişiye özel kampanyalar fiyat gözlemi olarak alınmaz.
3. **Öğrenci tarifeleri ayrı ürün spesifikasyonudur:** EGO öğrenci abonmanı, Devlet Tiyatroları öğrenci bileti, MüzeKart İndirimli, Spotify/YouTube Öğrenci ve Hacettepe SKSDB öğrenci tarifeleri, hedef kitle (aktif üniversite öğrencisi) için standart yürürlükteki liste fiyatı olarak izlenir.

### 3.5. Kalite, Gramaj (Shrinkflation) ve Paket/Kota Düzeltmesi

Ürün gramajı, adet sayısı veya telekomünikasyon/abonelik kotası değiştiğinde gizli enflasyonun ("shrinkflation") veya yapay fiyat düşüşünün endeksi bozmaması için şu kurallar uygulanır:

1. **Birim-fiyat (ağırlık/hacim/adet) normalizasyonu:** Aynı marka/ürün ailesinde paket boyutu değiştiğinde (ör. 1 kg makarna → 500 g, 30'lu yumurta → 15'li yumurta, 400 ml şampuan → 350 ml) fiyat eski spesifikasyonun referans birimine (kg, L, adet veya 100 g) oranlanarak normalize edilir: $P_{\text{düzeltilmiş}} = P_{\text{yeni}} \cdot (Q_{\text{baz}} / Q_{\text{yeni}})$.
2. **Birim normalizasyonunun mümkün olmadığı kalite/kota değişimleri:** GSM gençlik paketlerinde (Turkcell GNÇ, Vodafone FreeZone, Türk Telekom Selfy) GB kotası veya abonelik kapsamı kalıcı olarak değiştiğinde, ilgili tarife yeni spesifikasyonuyla kayıt altına alınır; eski ve yeni tarifenin aynı ayda birlikte gözlemlenebildiği durumlarda **örtüşmeli bağlantı (overlap linking)**, yalnızca yeni spesifikasyon mevcutsa yıllık Aralık zincirlemesi (`chainFromPeriod`) kullanılır.
3. **SKU değişimi ve stok yokluğu (matched-sample Jevons):** Çoklu-SKU market alt sepetlerinde (`scripts/collect_prices.mjs` → `computeJevonsElementaryIndex`) iki ardışık çekim arasında yalnızca her iki günde de stokta bulunan eşleşmiş SKU'ların geometrik fiyat akrabası hesaplanır; stoktan düşen ucuz/pahalı SKU'lar sepet ortalamasında sahte sıçrama yaratmaz.

### 3.6. Ağırlıklı Laspeyres Formülü ve 2027+ Yıllık Aralık Zincirleme

Endekse giren her kalem $i$ için `Oca 2025 = 100` bazlı fiyat akrabası:

$$I_{i,t} = \frac{P_{i,t}}{P_{i,\text{2025-01}}} \times 100$$

Sabit bazlı dönemlerde ($Y < 2027$) her harcama grubu $g \in \{1, \dots, 9\}$ için o ayda aktif gözlemi bulunan kalemler $A_{g,t}$ üzerinden dinamik ağırlıklı Laspeyres endeksi:

$$I_{g,t} = \sum_{i \in A_{g,t}} \frac{w_{i|g}}{\sum_{j \in A_{g,t}} w_{j|g}} \cdot \tilde{I}_{i,t}$$

9 ana bölümün normalize ağırlıkları $W_g$ (Hamilton / en büyük kalan yöntemiyle yuvarlanmış toplamı kesin $\sum_{g=1}^{9} W_g = 100{,}00$) üzerinden manşet endeks:

$$I_t = \sum_{g=1}^{9} \frac{W_g}{100} \cdot I_{g,t}$$

#### 3.6.1. 2027+ Yıllık Aralık Zincirleme Formülü ve Açık Yıllık Hedef Ağırlık Takvimi (`weightsByYear`)

2027 yılından itibaren yeni canlı serilerin (`chainFromPeriod: '2027-01'`) mevcut 100 çekirdek ağırlığın üstüne yığılarak ilgisiz alt kategorileri sessizce seyreltmesini önlemek amacıyla her kalem için **açık yıllık hedef ağırlık takvimi (`weightsByYear`)** tanımlanır. Her $Y \ge 2027$ zincirleme yılı için aktif sepet $B_{g,Y}$ ağırlıkları `resolveItemWeightForYear(item, Y)` ile çözülür ve her grupta kesin $\sum_{i \in B_{g,Y}} w_{i|g,Y} = 100$ sağlanır:

$$I_{g,t} = I_{g,L_Y} \cdot \sum_{i \in B_{g,Y}} \frac{w_{i|g,Y}}{\sum_{j \in B_{g,Y}} w_{j|g,Y}} \cdot \frac{P_{i,t}}{P_{i,L_Y}}, \qquad L_Y = (Y - 1)\text{-}12$$

- **`01 · Gıda` (2027 toplam = 100):** 9 yeni Cepte Şok ürünü (toplam **25**: pirinç 3, mercimek 2, peynir 4, yoğurt 3, tost ekmeği 3, piliç bonfile 4, domates 2, patates 2, 5 L su 2) doğrudan `webtufe_gida_genel` vekil payından (**60 → 35**) karşılanır; mevcut 9 ŞOK temel gıda kaleminin (**40**: yağlar 6, çay 5, makarna/bulgur 15, süt/yumurta 14) payı hiç seyreltilmez.
- **`03 · Konut ve Barınma` (2027 toplam = 100):** Kiralık konut bütçesi kesin **%32** korunur (`betam_ankara_kira_m2` 32 → 22, `endeksa_cankaya_kira_m2` 0 → 6, `endeksa_etimesgut_kira_m2` 0 → 4); HÜ Yurt (%34), KYK (%16), Özel Kampüs Yurdu (%6) ve Enerji & Su (%12) bütçeleri birebir korunur.
- **`04 · Yemekhane & Kafe` (2027 toplam = 100):** Merkez Yemekhane (**%65**) ve Fakülte Kantinleri (**%15**) bütçeleri korunur; Kampüs Kafe & İşletmeler bütçesi kesin **%20** içinde yeniden dağıtılır (`coffeelab` 10 → 4, `coffy` 10 → 4, Çatı Açık Büfe 3, Atatepe Ev Yemeği 3, Pilav Üstü Tavuk 2, Kaşarlı Tost 2, Costa Filtre Kahve 2).
- **`09 · Eğitim & Kampüs` (2027 toplam = 100):** Uzatmalı katkı payı (**%12**) ve SBE tezsiz YL (**%8**) toplam %20 bütçesi korunur; yeni OfisGross kırtasiye alt grubunun (**%35**: fotokopi kâğıdı 15, defter 12, kalem 8) katılımı ÖSYM sınavları ağırlığının **80 → 45** (ALES 16, YDS 16, KPSS 13) olarak açıkça güncellenmesiyle karşılanır.

#### 3.6.2. Hiyerarşik Alt Grup – Ana Grup Toplama Tutarlılığı (Consistency-in-Aggregation)

Bir ana harcama grubu $g$, $Y \ge 2027$ yılında $L_Y = (Y - 1)\text{-}12$ bağlama ayı üzerinden zincirlendiğinde, o gruba ait tüm alt gruplar $s \in g$ de aynı bağlama yıllarında (`forceChainYears`) eşzamanlı olarak zincirlenir. Önceden çekirdek ağırlığı sıfır olan yeni alt gruplar (ör. `09.5 · Kırtasiye Malzemeleri`) ilk bağlama ayında $I_{s,L_Y} = 100$ (`basePeriod = '2026-12'`) olarak çıpalanır. Böylece her $t \in Y$ döneminde alt grup hareketleri ana grup endeksini cebirsel olarak tam yeniden üretir (`reconstructGroupIndexFromSubgroups`):

$$I_{g,t} = I_{g,L_Y} \cdot \sum_{s \in g} \frac{W_{s|g,Y}}{100} \cdot \frac{I_{s,t}}{I_{s,L_Y}}$$

### 3.7. Aylık, Yıllık Değişim ve Tam Toplamlı Puan Katkısı (Laspeyres & Ribe)

- **Aylık değişim (MoM):** $\text{MoM}_t = \left(\frac{I_t}{I_{t-1}} - 1\right) \times 100$
- **Yıllık değişim (YoY):** $\text{YoY}_t = \left(\frac{I_t}{I_{t-12}} - 1\right) \times 100$
- **Sabit bazlı dönemlerde (2025–2026 veya zincirsiz gruplar) Laspeyres yıllık puan katkısı:**

$$C_{g,t} = \frac{(W_g / 100) \cdot (I_{g,t} - I_{g,t-12})}{I_{t-12}} \times 100$$

- **Zincirleme geçişini kapsayan dönemlerde (2027+) Eurostat HICP / Ribe (1999) İki Parçalı Yıllık Katkı Ayrıştırması (`computeRibeYoYContribution`):**

$$C_{s|g,t} = \left[ w_{s,y-1} \cdot \frac{I_{g,L_{y-1}}}{I_{s,L_{y-1}}} \cdot \frac{I_{s,L_y} - I_{s,t-12}}{I_{g,t-12}} + w_{s,y} \cdot \frac{I_{g,L_y}}{I_{g,t-12}} \cdot \frac{I_{s,t} - I_{s,L_y}}{I_{s,L_y}} \right] \times 100$$

Alt grubun manşet yıllık enflasyona katkısı $C^{\text{manşet}}_{s,t} = (W_g / 100) \cdot (I_{g,t-12} / I_{t-12}) \cdot C_{s|g,t}$ ile ölçeklenir ve her dönemde cebirsel olarak tam toplamlıdır ($\sum_{s \in g} C^{\text{manşet}}_{s,t} = C^{\text{manşet}}_{g,t}$, $\sum_{g=1}^{9} C_{g,t} = \text{YoY}_t$, yuvarlama toleransı $\pm 0{,}05$ puan).

### 3.8. Alt Grup Baz Dönemi Tutarlılığı (`05 · Giyim` `2025-12 = 100` Kuralı)

`05 · Giyim ve Ayakkabı` grubunun kamuya açık 5 COICOP alt grubu (`webtufe_apparel_subgroups_monthly_*`), Web TÜFE alt grup aylık serilerinin başlangıç noktası olan **`2025-12 = 100`** tabanında başlar (2025-01 tarihine geri zincirlenemez). Benzer biçimde 2027 yılında ilk kez sepete giren yeni alt gruplar (`09.5 · Kırtasiye`) `2026-12 = 100` tabanında başlar. Farklı uzunluktaki pencerelerin aynı sütunda yanıltıcı biçimde kıyaslanmasını önlemek amacıyla `basePeriod !== '2025-01'` olan tüm alt gruplarda `cumulativeChange` kesin olarak **`null`** raporlanır.

---

## 4. Sepet Ağırlıkları, Belirsizlik ve Anket Ağırlıklandırma Politikası

hütüfe iki ağırlık profili sunar: varsayılan **Öğrenci Sepeti** (`student_budget`) ve kıyaslama amaçlı **TÜİK 2026** (`tuik_2026`).

### 4.1. Geçici Proxy Ağırlık Seti (Cengiz & Saruç, 2023)

Hacettepe öğrencilerine özel birincil harcama anketi yeterli örneklem büyüklüğüne ulaşana kadar geçici proxy olarak şu hakemli çalışma kullanılır:

> Cengiz, Y., & Saruç, N. T. (2023). Kırklareli Üniversitesi'nin kent ekonomisine katkısı. *Maliye Çalışmaları Dergisi*, (69), 31–47. `https://doi.org/10.26650/mcd2023-1269186` (Tablo 7, $n = 393$ lisans öğrencisi, 2021–2022).

**Bilinen kısıtlar:**
1. Örneklem farklı bir il (Kırklareli vs. Ankara) ve farklı bir dönem (2021–22 vs. 2025–26) yansıtmaktadır.
2. Kaynak tablo `08 · Alkollü İçecekler ve Tütün` grubu için yalnızca *"Tütün ve sigara harcamaları"* satırını raporlar; alkollü içecek harcamaları ayrı ölçülmediğinden grup toplam payı alkol tüketimini eksik temsil edebilir.

### 4.2. Grup İçi Ağırlık (`intraGroupWeight`) Dağılımı ve Metodolojik Gerekçeler

Aşağıdaki tablo 9 ana bölüm içindeki kalem ağırlıklarının (`src/data/itemRegistry.ts`) ekonomik ve COICOP-2018 gerekçelerini belgeler:

| Grup | Grup İçi Dağılım (2025–2026 Çekirdek = 100) | Gerekçe ve Bilinen Temsil Notu |
|---|---|---|
| `01 · Gıda` | ŞOK temel ürünler **%40** (makarna 8, bulgur 7, süt 7, yumurta 7, yağ 6, çay 5) + ŞOK hariç tamamlayıcı Web TÜFE Gıda **%60** | Kampüs içi doğrudan gözlenen temel gıda ile taze et/sebze/ekmek/peynir dengesi; örtüşen 5 alt grup tamamlayıcı zincirden arındırılır. 2027-01 zincirinde 9 yeni Cepte Şok kalemi eklenir. |
| `02 · Ulaştırma` | EGO (%54: abonman 33, öğrenci tek biniş 17, tam 4), Dolmuş (%21: öğrenci 13, kısa mesafe 8), Şehirlerarası (%17: YHT 10, AŞTİ 7), Kampüs araç pulu & otopark (%8) | Beytepe–Kızılay/Sıhhiye günlük toplu taşıma ağırlıklı öğrenci seyahat profili ile memleket arası tren/otobüs yolculuğu dengelenir. |
| `03 · Konut ve Barınma` | HÜ Yurt & Öğrenci Evleri **%34**, KYK **%16**, Özel Kampüs Yurdu (`atatepe_2k_yillik`) **%6**, BETAM Ankara Kiralık Konut İlan Göstergesi **%32**, Enerji & Su **%12** (elektrik 5, doğalgaz 5, su 2) | Yurt/kira ağırlığı öğrenci barınma profiline ve enerji/kira oranına göre dengelenmiştir. **İlan kirası uyarısı:** BETAM Sahibindex serisi mevcut kiracı sözleşme yenilemesini değil, yeni kiralık ilan (asking-rent) piyasasını ölçer. |
| `04 · Yemekhane & Kafe` | HÜ Merkez Yemekhane **%65** (rezervasyonlu 40, rezervasyonsuz 15, kahvaltı 10), Kampüs Kafe Zincirleri **%20** (CoffeeLAB 10, Coffy 10; `log_linear`), Fakülte Kantini **%15** (çay 7, tost 8) | Yemekhane öğrencinin ana dışarıda beslenme kanalıdır; topluluk tahmini kantin ağırlığı ≤ %15 ile sınırlandırılır. 2027-01 zincirinde Çatı Açık Büfe ve Atatepe Cafe canlı QR menüleri katılır. |
| `05 · Giyim` | Web TÜFE Giyim ve Ayakkabı **%100** (5 COICOP alt grubu ayrı raporlanır) | Kampüs içi giyim perakendesi bulunmadığından ulusal COICOP-2018 aylık zinciri doğrudan kullanılır. |
| `06 · Spor & Kültür` | Hacettepe Atletik **%55** (havuz 34, fitness 15, kombine 6) + Ankara Kültür-Sanat **%45** (Devlet Tiyatroları 20, sinema/AFF 15, MüzeKart 10) | Kampüs spor tesisleri ile Ankara'daki öğrenci indirimli kültür-sanat tarifeleri dengelenir. |
| `07 · Bilgi & İletişim` | Gençlik Mobil GSM **%62** (Turkcell GNÇ 22, Vodafone FreeZone 22, TT Selfy 18), Sabit İnternet **%14** (TurkNet), Dijital Abonelik **%12** (Spotify 6, YouTube 6), BTK TKÜ **%4**, Web TÜFE Tamamlayıcı **%8** | Üç operatörün gençlik tarifeleri, ortak ev/yurt interneti ve öğrenci dijital abonelikleri kapsanır. |
| `08 · Alkol & Tütün` | Sigara **%78**, Bira **%10**, Yüksek Alkollü İçki **%10**, Web TÜFE Alkol-Tütün (Şarap/Diğer) **%2** | TÜİK / Web TÜFE COICOP 02.1–02.2 iç dağılımına (Sigaralar %78,4, İçkiler %10,1, Biralar %9,8, Şarap %1,7) birebir hizalanmıştır. |
| `09 · Eğitim & Kampüs` | 2025–2026: ÖSYM Aktif Öğrenci Sınavları **%80** (ALES 28, YDS 28, KPSS Lisans 24), Uzatmalı Katkı Payı **%12**, SBE Tezsiz YL **%8**; **YKS sepet dışıdır** (`inIndex: false`). 2027 açık hedef takvimi (`weightsByYear`, toplam **100**): ÖSYM **%45** (16/16/13), Katkı Payı & Tezsiz YL **%20** (12/4/4), OfisGross Kırtasiye **%35** (15/12/8) | YKS lise mezunlarının üniversiteye giriş sınavı olduğundan kayıtlı Hacettepe öğrencisi sepetinden çıkarılmıştır; 2027 açık hedef takvimiyle kırtasiye ağırlığı seyreltmesiz %35'e yerleştirilmiştir. |

### 4.3. Hacettepe Öğrenci Harcama Anketi (`/anket`), Belirsizlik ve Manipülasyon Koruması

Birincil Hacettepe öğrenci ağırlıklarının toplanması, istatistiksel tahmini ve devreye alınması `scripts/aggregate_survey_weights.mjs` üzerinden yürütülür (kurulum ayrıntıları: [`docs/SURVEY_SETUP.md`](./SURVEY_SETUP.md)):

1. **Demokratik (eşit-öğrenci) birincil ağırlıklandırma:**
   - Her öğrencinin 9 harcama grubundaki bütçe payı vektörü eşit ağırlık taşır; böylece tipik öğrencinin yaşadığı yaşam maliyeti enflasyonu temsil edilir (Prais, 1958; Akkoç & Kızılırmak, 2021). KVKK veri minimizasyonu gereği ham aylık toplam harcama (`total_try`) kalıcı yanıtlarda saklanmaz; bu nedenle tüm ağırlık tahminleri yalnızca demokratik bütçe payları üzerinden yürütülür.
2. **Aykırı değer direnci (%10 simetrik kırpılmış ortalama) ve kesin Student's $t$ güven aralığı:**
   - $n \ge 10$ olduğunda her harcama grubunun pay dağılımında alt ve üst uçlardan $k = \lfloor 0{,}10 \cdot n \rfloor$ gözlem kırpılır (**%10 simetrik kırpılmış ortalama**, `computeTrimmedMean`); $n < 10$ için $k = 0$ ile klasik aritmetik ortalamaya kesintisiz geçilir.
   - Standart hata, Tukey-McLaughlin / Wilcox Winsorize edilmiş örneklem standart sapmasıyla hesaplanır: $\text{SE}_{\text{trim}} = \frac{s_W}{(1 - 2k/n)\sqrt{n}}$ ve serbestlik derecesi $\nu = n - 2k - 1$ ($k = 0$ iken birebir $s/\sqrt{n}$ ve $\nu = n - 1$'e indirgenir).
   - Sabit normal yaklaşım ($z = 1{,}96$) yerine kesin iki kuyruklu %95 **Student's $t$ kritik değeri** $t_{0{,}975,\nu}$ (`getStudentTCritical95`: $\nu = 1\dots 30$ kesin tablo, $\nu > 30$ üç terimli Cornish-Fisher açılımı) kullanılır.
   - Yuvarlama, baz puan düzeyinde **Hamilton (en büyük kalan)** yöntemiyle yapılır (`normalizeWeightsTo100`), böylece 9 grubun toplamı daima kesin `100,00` olur.
3. **Manipülasyon ve koordineli gönderim koruması (`detectSurveyAnomalies`):**
   - **Aşırı tek-grup baskınlığı:** Herhangi bir grubu $\ge \%85$ olan yanıtların sayısı $\ge 3$ ve payı $\ge \%20$ ise alarm verilir.
   - **Özdeş profil kümesi:** Farklı yanıt ID'leriyle gönderilmiş birebir aynı yuvarlanmış pay profiline sahip küme $\ge 5$ yanıt ve $\ge \%25$ paya ulaşırsa alarm verilir.
   - **Saatlik gönderim patlaması:** Tek bir UTC saat diliminde $\ge 15$ yanıt ve toplamın $\ge \%35$'i (veya aşırı/özdeş profillerle birlikte $\ge 10$ yanıt ve $\ge \%35$) toplandığında koordineli saldırı/spam şüphesi işaretlenir.
   - Şiddetli anomali durumunda (`anomaly_report.held_for_review === true`), yanıt sayısı $n \ge 50$ eşiğini aşsa dahi otomatik aktivasyon **durdurulur** (`status: "collecting"`, `weights: null`, `preliminary_weights` korunur) ve manuel inceleme istenir.
4. **Sınırlamalar / Bilinen Kısıtlar (Erişim, Örneklem, Altyapı) ve Geriye Dönük Revizyon Yasağı:**
   - **Kampüs IP kısıtı ve seçim yanlılığı:** `/anket` erişiminin Hacettepe Üniversitesi kampüs ağı (AS24922) ile sınırlandırılması; kampüs dışında yaşayan, ağırlıklı olarak mobil veri kullanan veya kurumsal VPN kurmayan öğrencileri dışlamakta ve gönüllü/olasılıksız (*non-probability*) örnekleme kaynaklı seçim yanlılığını (*selection bias*) artırmaktadır. Raporlanan %95 Student's $t$ güven aralıkları yalnızca gözlenen örneklem içi varyansı ölçer; fakülte, kampüs veya yurt/kira seçilim yanlılığını kapsamaz.
   - **`n ≥ 50` aktivasyon eşiğinin istatistiksel kırılganlığı:** 9 harcama grubunun eşzamanlı ve dar güven aralıklarıyla tahmini için `n ≥ 50` eşiği istatistiksel olarak kırılgan bir alt sınırdır (mevcut durum: `8 / 50` yanıt); yüksek temsil gücü için 300–400 yanıt ve tabakalı/kota kalibrasyonu hedeflenmektedir.
   - **Süreç içi hız sınırı ve GitHub Contents API ölçeklenebilirliği:** `api/survey.ts` içindeki bellek içi (*in-memory*) hız sınırlaması Vercel'in çoklu serverless instance ve soğuk başlatma (*cold start*) mimarisinde instance'lar arasında paylaşılmadığından dağıtık trafikte etkisiz kalabilir. Ayrıca her yanıtın GitHub Contents API üzerinden tekil commit olarak kaydedilmesi eşzamanlı yüksek katılım altında commit çakışması ve API hız limiti riski taşır ve büyük ölçekli anket dalgalarına ölçeklenmez.
   - **Geriye dönük revizyon yasağı:** Ağırlık güncellemeleri (`collecting` → `active` geçişi veya ilerleyen yıllardaki yeni anket dalgaları) geçmiş endeks serisini geriye dönük yeniden yazmaz; yıllık **Aralık zincirleme (chain-linking)** kuralıyla ileriye dönük uygulanır.

---

## 5. Veri Kalitesi Sınıflandırması, Bayat Taşıma ve Anomali Karantinası

### 5.1. Gözlem Öncelikli Güven Etiketi ve 4 Kovalı Kalite Ayrıştırması

`data/prices.json` içindeki her gözlem `scripts/validate_data.mjs` tarafından denetlenen 6 kanonik güven sınıfından birini taşır (`verified`, `press_reported`, `catalog_archive`, `webtufe`, `community_reported`, `community_estimate`).

Endeks motoru (`src/data/itemRegistry.ts` → `resolveRawSpec`) kalem düzeyinde **gözlem öncelikli (`observations[last].confidence`)** kuralını uygular. Her raporda manşet ağırlığı toplamı kesin **%100,0** olan **4 ayrı kalite kovasına** ayrılır:

1. **`directObservedWeightPct` (Doğrudan Gözlem):** Resmi tarife (`step`), basın veya katalog gözlemi bulunan aktif kalemlerin gerçekten gözlenen payı.
2. **`interpolatedWeightPct` (Enterpolasyonlu Ara Aylar):** `interpolated_chain` serilerinde (ŞOK Market ve kampüs kafeleri) `2025+` penceresinde doğrudan gözlem bulunmayan ve köprülenen ara ayların ağırlık payı (`(1 - gözlenenAy / toplamAy)`).
3. **`proxyWeightPct` (Web TÜFE / Dolaylı Zincir):** Doğrudan Web TÜFE aylık endeks zincirlerinden beslenen kalemler.
4. **`communityWeightPct` (Topluluk / Tahmini Aralık):** Son gözlemi veya ilgili dönem gözlemi `community_reported` / `community_estimate` olan kalemlerin ağırlık payı.

### 5.2. Bayat Taşıma (Carry-Forward Staleness) Sınırları

Sabit taşıma (`step`) veya seyrek piyasa serilerinde son gözlemin eskiyip fiyat değişimini gizlemesini görünür kılmak için her raporda bayat kalem sayısı (`staleItemsCount`), toplam ağırlığı (`staleWeightPct`) ve kalem listesi (`staleItemIds`) raporlanır:

- **Piyasa / kira / perakende serileri** (`betam_*`, `endeksa_*`, `kira_*`, `sok_*`, `ofisgross_*`, `interpolated_chain`): Son gözlem cari dönemden **≥ 2 ay** gerideyse bayat olarak işaretlenir.
- **İdari / yıllık tarifeler** (yurt, yemekhane, EGO, KYK, ÖSYM, EPDK, GSM, ÖTV): Son gözlem cari dönemden **≥ 12 ay** gerideyse bayat olarak işaretlenir.

### 5.3. Anomali Karantinası (`data/quarantine_anomalies.json`)

Otomatik web kazıma sırasında hatalı eşleşme veya site şablon değişikliğinin üretim verilerini bozmasını engellemek için `scripts/sync_snapshots_to_prices.mjs` iki katmanlı koruma uygular:

1. **Mutlak fiyat sınırları (`[minPrice, maxPrice]`):** Her kalem için tanımlı makul TL aralığı dışındaki değerler reddedilir (`kind: "out_of_bounds"`).
2. **Tek adım sıçrama süzgeci (`[0,4x, 2,5x]`):** Bir önceki doğrulanmış gözleme göre 2,5 katından fazla artış veya %60'tan fazla düşüş gösteren okumalar `data/prices.json` dosyasına **yazılmaz** (`kind: "single_step_ratio"`).

Reddedilen okumalar `data/quarantine_anomalies.json` dosyasında **`(itemId, prevPrice, nextPrice)`** anahtarıyla tekilleştirilerek `status: "pending_review"` biçiminde saklanır. Manuel incelemeyle doğrulanan gerçek fiyat sıçramaları `"status": "approved"` yapıldığında yalnızca ilgili geçiş için karantinadan çıkarılarak ana veri setine işlenir.

### 5.4. Veri Bütünlüğü, Atomik Yazım ve Arşivleme Kuralları

- Tüm JSON yazımları geçici dosya + `rename` yöntemiyle atomik yapılır.
- `loadSnapshotStore` bozuk veya şema dışı JSON gördüğünde geçmişi sessizce sıfırlamaz; işlemi hata ile durdurur.
- Aynı gün içinde yapılan ek toplama koşularında kaynaklar durum sırasına göre (`ok > partial > blocked > error`) birleştirilir.
- Ana `data/automated_snapshots.json` dosyası son **60 koşu** (`MAX_RUNS = 60`) ile sınırlandırılır; eşiği aşan eski anlık görüntüler aylık **`data/snapshot_archive/YYYY-MM.json`** dosyalarına arşivlenir.
- Her güncelleme öncesinde `scripts/validate_data.mjs` ve `npm test` (Vitest) kapısından geçer.

---

## 6. Vintaj ve Revizyon Politikası

1. **Ön veri (`prelim: true`) → Kesin veri dönüşümü:** Cari ayın Web TÜFE değerleri resmi TÜİK verisi açıklanana kadar `prelim: true` (öncü veri) etiketiyle gösterilir ve yalnızca resmi `tuik_mom !== null` geldiğinde kesinleşir.
2. **Dönem bağımsız şema anahtarları:** `data/webtufe_and_weights.json` içinde güncel alt grup dizileri dönem bağımsız `*_latest` anahtarlarıyla (`metadata.latest_subgroups_period` ile birlikte) yazılır.
3. **Kapanmış dönemlerin korunması:** Resmi TÜİK verisi kesinleşmiş geçmiş dönemlerin Web TÜFE değerleri üzerine yazılmaz; manuel kürasyonla girilen gözlemler otomatik kazıma tarafından ezilmez (`manual_conflicts` raporlanır).
4. **Resmi tarife değişikliği uyarıları:** Hacettepe SKSDB ve HacettepeAtletik sayfalarındaki PDF bağlantılarında veya canlı üyelik tablolarında değişiklik saptandığında `detectTariffAlerts` otomatik bildirim üretir.
5. **Düzeltme izlenebilirliği:** Tüm veri ve metodoloji güncellemeleri Git commit geçmişi ve aşağıdaki sürüm günlüğü üzerinden izlenebilir tutulur.

---

## 7. Sürüm ve Revizyon Günlüğü (Revision Log)

| Sürüm | Tarih | Temel Değişiklikler |
|---|---|---|
| **v1.2** | 2026-12 | **Endeks Doğruluğu, Anket İstatistiği ve Terminoloji Güncellemesi (Issues #14, #21, #32, #1):** Aynı ay içi çoklu gözlemler için Jevons geometrik ortalaması; geç başlayan serilerde geriye sabit doldurma/ekstrapolasyonun kaldırılması (dinamik aktif-ağırlık normalizasyonu ve 2025-01 sonrası girişlerde alt grup emsal zincirlemesi); kampüs kafelerinin Web TÜFE Gıda'dan koparılıp `log_linear` enterpolasyona geçirilmesi; 2024 Web TÜFE köprüsünün keyfi Ocak 2025 sabitleri yerine doğrulanmış `*_tuik_yoy` verilerine bağlanması; anket ağırlık birleştiricisinde demokratik ağırlıklandırma, kesin Student's $t$ %95 GA, %10 kırpılmış ortalama, Hamilton yuvarlama ve manipülasyon aktivasyon kilidi; COICOP-2018 kapsamının tüm belge ve arayüzde `9/13` bölüm olarak standartlaştırılması, `Oca 2025 = 100` baz etiketlemesi, JSON dışa aktarımından `index2023` alanının çıkarılması, kampanya ve kalite/gramaj politikalarının eklenmesi. |
| **v1.1** | 2026-12 | 2027+ yıllık Aralık zincirleme açık hedef ağırlık takvimi (`weightsByYear`), hiyerarşik alt grup–ana grup toplama tutarlılığı (`forceChainYears`), Eurostat HICP / Ribe (1999) iki parçalı yıllık katkı ayrıştırması, `05 · Giyim` `2025-12 = 100` alt grup baz kuralı, 4 kovalı veri kalitesi ve bayat taşıma izleme. |
| **v1.0** | 2026-12 | İlk kamuya açık `2025-01 = 100` Laspeyres endeks motoru, ex-ŞOK tamamlayıcı Web TÜFE Gıda zinciri, Cengiz & Saruç (2023) geçici proxy ağırlıkları, `/anket` boru hattı ve anomali karantinası. |

---

## 8. Kurumsal Bağımsızlık

hütüfe bağımsız, açık kaynaklı ve açık verili bir öğrenci iktisat projesidir; Hacettepe Üniversitesi, TÜİK veya Web TÜFE ile resmi kurumsal bağı bulunmamaktadır.
