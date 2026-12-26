# hütüfe Metodoloji Belgesi (v1.1) ve Revizyon Politikası

Bu belge, **hütüfe (Hacettepe Öğrenci Fiyat Endeksi)** endeks motorunun matematiksel tanımını, gösterim penceresi ve arşiv politikasını, sepet ağırlığı ve grup içi (`intraGroupWeight`) ağırlık gerekçelerini, 4 kovaya ayrıştırılmış veri kalitesi ve bayat taşıma (carry-forward) sınırlarını, anomali karantinasını ve revizyon kurallarını tanımlar.

---

## 1. Kapsam ve Sınıflandırma Sınırları

hütüfe, **COICOP-2018** uluslararası harcama sınıflandırmasının **12 ana grubundan 9'unu** kapsar. Bu 9 grup, resmi **TÜİK 2026 TÜFE** sepetinin **%83,70**'ine (ve geçici proxy olarak kullanılan Cengiz & Saruç 2023 Kırklareli öğrenci sepetinin **%92,17**'sine) karşılık gelir.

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

Bu nedenle hütüfe "tam 12 gruplu COICOP-2018 TÜFE" değil, **kapsanan 9 ana grup üzerinden %100,00'e ölçeklenmiş kısmi COICOP-2018 öğrenci fiyat endeksi** olarak yorumlanmalıdır.

---

## 2. Gösterim Penceresi (`2025-01 = 100`) ve 2023–2024 Arşivinin Rolü

Uygulamada ve dışa aktarılan raporlarda kamuya açık gösterim penceresi **`2025-01 = 100,00`** bazıyla başlar (`DISPLAY_START_PERIOD = '2025-01'`).

### Neden `2025-01 = 100`?

1. **Ortak kıyaslama tabanı:** Resmi TÜİK 2026 serileri ve bağımsız Web TÜFE platformu `2025=100` bazında raporlanır. hütüfe'nin de `2025-01 = 100` tabanında sunulması, manşet endeksin doğrudan TÜİK ve Web TÜFE ile birebir ölçekte karşılaştırılmasını sağlar.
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
| `step` | SKSDB yurt, yemekhane, Atletik, KYK, özel yurt, EGO, dolmuş, katkı payı, ÖSYM, ÖTV tarifeleri, BETAM kira | Gözlenen tarife veya gösterge, yürürlüğe girdiği aydan bir sonraki güncellemeye kadar sabit taşınır ($P_{i,t} = P_{i,\text{son geçerli}}$). Bayat taşıma sınırları Bölüm 5.2'de raporlanır. |
| `webtufe_*_chain` | Giyim (`webtufe_apparel_chain`), Gıda tamamlayıcı (`webtufe_food_chain`), İletişim (`webtufe_comms_chain`), Alkol-Tütün (`webtufe_alctob_chain`) | `webtufe.com` aylık grup değişim oranları (`*_wt_mom`) çarpımsal zincirlenir. Web TÜFE'nin Şubat 2025 başlangıcından önceki `2023–2024` iç dönemi yalnızca 2025 YoY hesabı için TÜİK yıllık referans oranlarıyla geriye köprülenir ve seri `2025-01 = 100` olarak yeniden bazlanır. |
| `interpolated_chain` | Beytepe ŞOK Market temel gıda ürünleri ve kampüs kafe zincirleri | Kesin tarihli katalog/canlı gözlemler çapa olarak korunur; ara boş aylar ham Web TÜFE Gıda aylık yörüngesiyle orantılı köprülenir. Köprülenen ara aylar veri kalitesinde ayrı kova (`interpolatedWeightPct`) olarak raporlanır. |
| `snapshot_only` / `inIndex: false` | 2025 sonrası takibe alınan işletmeler ve referans seriler | Geçmiş baz serisini bozmamak için `intraGroupWeight = 0` ve `inIndex = false` tutulur; `chainFromPeriod: '2027-01'` etiketli seriler yıllık Aralık zincirlemesiyle sepete dahil olur. |

### 3.2. Gıda Grubunda Çift Sayımın Arındırılması (Ex-ŞOK Tamamlayıcı Zincir)

`01 · Gıda ve Alkolsüz İçecekler` grubunda Beytepe ŞOK Market temel ürünleri (%40) ile tamamlayıcı Web TÜFE Gıda zinciri (`webtufe_gida_genel`, %60) bir arada kullanılır. ŞOK sepetindeki 9 temel ürün, Web TÜFE Gıda genel endeksi içinde zaten yer alan 5 alt grupla örtüşmektedir:

- **Bitkisel sıvı yağlar** (1,04), **Çay ve demlenerek hazırlanan bitkisel ürünler** (0,73), **Yumurtalar** (0,63), **Çiğ ve tam yağlı süt** (0,60) ve **Tahıllar** (0,49) → toplam örtüşme payı $s = 3{,}49 / 24{,}44 \approx 0{,}1428$ (%14,28).

Çift sayımı önlemek için `webtufe_gida_genel` serisinde ham Web TÜFE Gıda yerine örtüşen 5 alt grubun ŞOK çekirdek endeksinden arındırıldığı tamamlayıcı aylık değişim oranı kullanılır:

$$r_{\text{tamamlayıcı}, t} = \frac{r_{\text{WebTÜFE Gıda}, t} - s \cdot r_{\text{ŞOK Çekirdek}, t}}{1 - s}$$

Döngüselliği önlemek amacıyla ŞOK ürünlerinin kendi ara-ay enterpolasyonunda ham `WEB_TUFE_CHAINS.food` zinciri korunur; arındırma yalnızca `webtufe_gida_genel` serisine uygulanır.

### 3.3. Ağırlıklı Laspeyres Formülü ve Yıllık Aralık Zincirleme (2027+)

Endekse giren her kalem $i$ için `2025-01 = 100` bazlı fiyat akrabası:

$$I_{i,t} = \frac{P_{i,t}}{P_{i,\text{2025-01}}} \times 100$$

Her harcama grubu $g \in \{1, \dots, 9\}$ için grup içi ağırlıkların toplamı $100$ olacak biçimde ($w_{i|g}$):

$$I_{g,t} = \sum_{i \in g,\;\text{inIndex}} \frac{w_{i|g}}{\sum_{j \in g} w_{j|g}} \cdot I_{i,t}$$

9 ana grubun normalize ağırlıkları $W_g$ (Hamilton / en büyük kalan yöntemiyle yuvarlanmış toplamı kesin $\sum_{g=1}^{9} W_g = 100{,}00$) üzerinden manşet endeks:

$$I_t = \sum_{g=1}^{9} \frac{W_g}{100} \cdot I_{g,t}$$

#### 3.3.1. 2027+ Yıllık Aralık Zincirleme Algoritması ve Açık Yıllık Hedef Ağırlık Takvimi (`weightsByYear`)

2027 yılından itibaren yeni canlı serilerin (`chainFromPeriod: '2027-01'`) mevcut 100 çekirdek ağırlığın üstüne yığılarak ilgisiz alt kategorileri sessizce seyreltmesini önlemek amacıyla her kalem için **açık yıllık hedef ağırlık takvimi (`weightsByYear`)** tanımlanır. Her $Y \ge 2027$ zincirleme yılı için aktif sepet $B_{g,Y}$ ağırlıkları `resolveItemWeightForYear(item, Y)` ile çözülür ve her grupta kesin $\sum_{i \in B_{g,Y}} w_{i|g,Y} = 100$ sağlanır:

$$I_{g,t} = I_{g,L_Y} \cdot \sum_{i \in B_{g,Y}} \frac{w_{i|g,Y}}{\sum_{j \in B_{g,Y}} w_{j|g,Y}} \cdot \frac{P_{i,t}}{P_{i,L_Y}}, \qquad L_Y = (Y - 1)\text{-}12$$

- **`01 · Gıda` (2027 toplam = 100):** 9 yeni Cepte Şok ürünü (toplam **25**: pirinç 3, mercimek 2, peynir 4, yoğurt 3, tost ekmeği 3, piliç bonfile 4, domates 2, patates 2, 5 L su 2) doğrudan `webtufe_gida_genel` vekil payından (**60 → 35**) karşılanır; mevcut 9 ŞOK temel gıda kaleminin (**40**: yağlar 6, çay 5, makarna/bulgur 15, süt/yumurta 14) payı hiç seyreltilmez.
- **`03 · Konut ve Barınma` (2027 toplam = 100):** Kiralık konut bütçesi kesin **%32** korunur (`betam_ankara_kira_m2` 32 → 22, `endeksa_cankaya_kira_m2` 0 → 6, `endeksa_etimesgut_kira_m2` 0 → 4); HÜ Yurt (%34), KYK (%16), Özel Kampüs Yurdu (%6) ve Enerji & Su (%12) bütçeleri birebir korunur.
- **`04 · Yemekhane & Kafe` (2027 toplam = 100):** Merkez Yemekhane (**%65**) ve Fakülte Kantinleri (**%15**) bütçeleri korunur; Kampüs Kafe & İşletmeler bütçesi kesin **%20** içinde yeniden dağıtılır (`coffeelab` 10 → 4, `coffy` 10 → 4, Çatı Açık Büfe 3, Atatepe Ev Yemeği 3, Pilav Üstü Tavuk 2, Kaşarlı Tost 2, Costa Filtre Kahve 2).
- **`09 · Eğitim & Kampüs` (2027 toplam = 100):** Uzatmalı katkı payı (**%12**) ve SBE tezsiz YL (**%8**) toplam %20 bütçesi korunur; yeni OfisGross kırtasiye alt grubunun (**%35**: fotokopi kâğıdı 15, defter 12, kalem 8) katılımı ÖSYM sınavları ağırlığının **80 → 45** (ALES 16, YDS 16, KPSS 13) olarak açıkça güncellenmesiyle karşılanır.

#### 3.3.2. Hiyerarşik Alt Grup – Ana Grup Toplama Tutarlılığı (Consistency-in-Aggregation)

Bir ana harcama grubu $g$, $Y \ge 2027$ yılında $L_Y = (Y - 1)\text{-}12$ bağlama ayı üzerinden zincirlendiğinde, o gruba ait tüm alt gruplar $s \in g$ de aynı bağlama yıllarında (`forceChainYears`) eşzamanlı olarak zincirlenir. Önceden çekirdek ağırlığı sıfır olan yeni alt gruplar (ör. `09.5 · Kırtasiye Malzemeleri`) ilk bağlama ayında $I_{s,L_Y} = 100$ (`basePeriod = '2026-12'`) olarak çıpalanır. Böylece her $t \in Y$ döneminde alt grup hareketleri ana grup endeksini cebirsel olarak tam yeniden üretir (`reconstructGroupIndexFromSubgroups`):

$$I_{g,t} = I_{g,L_Y} \cdot \sum_{s \in g} \frac{W_{s|g,Y}}{100} \cdot \frac{I_{s,t}}{I_{s,L_Y}}$$

### 3.4. Aylık, Yıllık Değişim ve Tam Toplamlı Puan Katkısı (Laspeyres & Ribe)

- **Aylık değişim (MoM):** $\text{MoM}_t = \left(\frac{I_t}{I_{t-1}} - 1\right) \times 100$
- **Yıllık değişim (YoY):** $\text{YoY}_t = \left(\frac{I_t}{I_{t-12}} - 1\right) \times 100$
- **Sabit bazlı dönemlerde (2025–2026 veya zincirsiz gruplar) Laspeyres yıllık puan katkısı:**

$$C_{g,t} = \frac{(W_g / 100) \cdot (I_{g,t} - I_{g,t-12})}{I_{t-12}} \times 100$$

- **Zincirleme geçişini kapsayan dönemlerde (2027+) Eurostat HICP / Ribe (1999) İki Parçalı Yıllık Katkı Ayrıştırması (`computeRibeYoYContribution`):**

Bir alt grubun $s \in g$ yıllık grup enflasyonuna puan katkısı, $t - 12$ ile bağlama ayı $L_y = (y - 1)\text{-}12$ arasındaki eski ağırlıklı dönem ($w_{s,y-1}$) ve $L_y$ ile $t$ arasındaki yeni ağırlıklı dönem ($w_{s,y}$) olmak üzere iki parçada hesaplanır:

$$C_{s|g,t} = \left[ w_{s,y-1} \cdot \frac{I_{g,L_{y-1}}}{I_{s,L_{y-1}}} \cdot \frac{I_{s,L_y} - I_{s,t-12}}{I_{g,t-12}} + w_{s,y} \cdot \frac{I_{g,L_y}}{I_{g,t-12}} \cdot \frac{I_{s,t} - I_{s,L_y}}{I_{s,L_y}} \right] \times 100$$

$y - 1$ yılı sabit bazlı Laspeyres olduğunda (ör. 2027 vs. 2026) $I_{g,L_{y-1}} = I_{s,L_{y-1}} = 100$ olduğundan oran $1$'e sadeleşir:

$$C_{s|g,t} = \left[ w_{s,y-1} \cdot \frac{I_{s,y-1,12} - I_{s,t-12}}{I_{g,t-12}} + w_{s,y} \cdot \frac{I_{g,y-1,12}}{I_{g,t-12}} \cdot \frac{I_{s,t} - I_{s,y-1,12}}{I_{s,y-1,12}} \right] \times 100$$

Alt grubun manşet yıllık enflasyona katkısı $C^{\text{manşet}}_{s,t} = (W_g / 100) \cdot (I_{g,t-12} / I_{t-12}) \cdot C_{s|g,t}$ ile ölçeklenir. Bu ayrıştırma 2027 ağırlık geçişlerinde ve yeni alt grup girişlerinde ($w_{s,y-1} = 0$) dahi cebirsel olarak tam toplamlıdır: $\sum_{s \in g} C^{\text{manşet}}_{s,t} = C^{\text{manşet}}_{g,t}$ ve $\sum_{g=1}^{9} C_{g,t} = \text{YoY}_t$ (yuvarlama kaynaklı tolerans $\pm 0{,}05$ puan içinde).

### 3.5. Alt Grup Baz Dönemi Tutarlılığı (`05 · Giyim` `2025-12 = 100` Kuralı)

`05 · Giyim ve Ayakkabı` grubunun kamuya açık 5 COICOP alt grubu (`webtufe_apparel_subgroups_monthly_*`), Web TÜFE alt grup aylık serilerinin başlangıç noktası olan **`2025-12 = 100`** tabanında başlar (2025-01 tarihine geri zincirlenemez). Benzer biçimde 2027 yılında ilk kez sepete giren yeni alt gruplar (`09.5 · Kırtasiye`) `2026-12 = 100` tabanında başlar. Farklı uzunluktaki pencerelerin (ör. 12 aylık `2025-12 = 100` değişimi ile 23 aylık `2025-01 = 100` kümülatif değişiminin) aynı sütunda yanıltıcı biçimde kıyaslanmasını önlemek amacıyla:

- `basePeriod !== '2025-01'` olan tüm alt gruplarda `cumulativeChange` alanı kesin olarak **`null`** raporlanır.
- Bu alt gruplarda `basePeriod` (`'2025-12'` veya `'2026-12'`), baz-dönemli `latestIndex`, `latestMoM`, `latestYoY` ve `headlineYoYContrib` alanları tam doğrulukla sunulmaya devam eder.

---

## 4. Sepet Ağırlıkları, Grup İçi Ağırlık Gerekçeleri ve Anket Geçiş Protokolü

hütüfe iki ağırlık profili sunar: varsayılan **Öğrenci Sepeti** (`student_budget`) ve kıyaslama amaçlı **TÜİK 2026** (`tuik_2026`).

### 4.1. Geçici Proxy Ağırlık Seti (Cengiz & Saruç, 2023)

Hacettepe öğrencilerine özel birincil harcama anketi yeterli örneklem büyüklüğüne ulaşana kadar geçici proxy olarak şu hakemli çalışma kullanılır:

> Cengiz, Y., & Saruç, N. T. (2023). Kırklareli Üniversitesi'nin kent ekonomisine katkısı. *Maliye Çalışmaları Dergisi*, (69), 31–47. `https://doi.org/10.26650/mcd2023-1269186` (Tablo 7, $n = 393$ lisans öğrencisi, 2021–2022).

**Bilinen kısıtlar:**
1. Örneklem farklı bir il (Kırklareli vs. Ankara) ve farklı bir dönem (2021–22 vs. 2025–26) yansıtmaktadır.
2. Kaynak tablo `08 · Alkollü İçecekler ve Tütün` grubu için yalnızca *"Tütün ve sigara harcamaları"* satırını raporlar; alkollü içecek harcamaları ayrı ölçülmediğinden grup toplam payı alkol tüketimini eksik temsil edebilir. Bu nedenle arayüzde (`weightSource.isProxy === true`) ve akademik kalibrasyon tablosunda bu kısıt açıkça belirtilir.

### 4.2. Grup İçi Ağırlık (`intraGroupWeight`) Dağılımı ve Metodolojik Gerekçeler

Aşağıdaki tablo 9 ana grup içindeki kalem ağırlıklarının (`src/data/itemRegistry.ts`) ekonomik ve COICOP-2018 gerekçelerini belgeler:

| Grup | Grup İçi Dağılım (2025–2026 Çekirdek = 100) | Gerekçe ve Bilinen Temsil Notu |
|---|---|---|
| `01 · Gıda` | ŞOK temel ürünler **%40** (makarna 8, bulgur 7, süt 7, yumurta 7, yağ 6, çay 5) + ŞOK hariç tamamlayıcı Web TÜFE Gıda **%60** | Kampüs içi doğrudan gözlenen temel gıda ile taze et/sebze/ekmek/peynir dengesi; örtüşen 5 alt grup tamamlayıcı zincirden arındırılır. 2027-01 zincirinde 9 yeni Cepte Şok kalemi eklenir. |
| `02 · Ulaştırma` | EGO (%54: abonman 33, öğrenci tek biniş 17, tam 4), Dolmuş (%21: öğrenci 13, kısa mesafe 8), Şehirlerarası (%17: YHT 10, AŞTİ 7), Kampüs araç pulu & otopark (%8) | Beytepe–Kızılay/Sıhhiye günlük toplu taşıma ağırlıklı öğrenci seyahat profili ile memleket arası tren/otobüs yolculuğu dengelenir. |
| `03 · Konut ve Barınma` | HÜ Yurt & Öğrenci Evleri **%34**, KYK **%16**, Özel Kampüs Yurdu (`atatepe_2k_yillik`) **%6**, BETAM Ankara Kiralık Konut İlan Göstergesi **%32**, Enerji & Su **%12** (elektrik 5, doğalgaz 5, su 2) | Yurt/kira ağırlığı öğrenci barınma profiline (yaklaşık yarı yurt, yarı kiralık ev + özel yurt) ve enerji/kira oranına (12/32 ≈ %37,5) göre dengelenmiştir. **İlan kirası uyarısı:** BETAM Sahibindex serisi mevcut kiracı sözleşme yenilemesini değil, yeni kiralık ilan (asking-rent) piyasasını ölçer. |
| `04 · Yemekhane & Kafe` | HÜ Merkez Yemekhane **%65** (rezervasyonlu 40, rezervasyonsuz 15, kahvaltı 10), Kampüs Kafe Zincirleri **%20** (CoffeeLAB 10, Coffy 10), Fakülte Kantini **%15** (çay 7, tost 8) | Yemekhane öğrencinin ana dışarıda beslenme kanalıdır; topluluk tahmini kantin ağırlığı ≤ %15 ile sınırlandırılır. 2027-01 zincirinde Çatı Açık Büfe ve Atatepe Cafe canlı QR menüleri katılır. |
| `05 · Giyim` | Web TÜFE Giyim ve Ayakkabı **%100** (5 COICOP alt grubu ayrı raporlanır) | Kampüs içi giyim perakendesi bulunmadığından ulusal COICOP-2018 aylık zinciri doğrudan kullanılır. |
| `06 · Spor & Kültür` | Hacettepe Atletik **%55** (havuz 34, fitness 15, kombine 6) + Ankara Kültür-Sanat **%45** (Devlet Tiyatroları 20, sinema/AFF 15, MüzeKart 10) | Kampüs spor tesisleri ile Ankara'daki öğrenci indirimli kültür-sanat tarifeleri dengelenir. |
| `07 · Bilgi & İletişim` | Gençlik Mobil GSM **%62** (Turkcell GNÇ 22, Vodafone FreeZone 22, TT Selfy 18), Sabit İnternet **%14** (TurkNet), Dijital Abonelik **%12** (Spotify 6, YouTube 6), BTK TKÜ **%4**, Web TÜFE Tamamlayıcı **%8** | Üç operatörün gençlik tarifeleri, ortak ev/yurt interneti ve öğrenci dijital abonelikleri kapsanır. |
| `08 · Alkol & Tütün` | Sigara **%78**, Bira **%10**, Yüksek Alkollü İçki **%10**, Web TÜFE Alkol-Tütün (Şarap/Diğer) **%2** | TÜİK / Web TÜFE COICOP 02.1–02.2 iç dağılımına (Sigaralar %78,4, İçkiler %10,1, Biralar %9,8, Şarap %1,7) birebir hizalanmıştır. |
| `09 · Eğitim & Kampüs` | 2025–2026: ÖSYM Aktif Öğrenci Sınavları **%80** (ALES 28, YDS 28, KPSS Lisans 24), Uzatmalı Katkı Payı **%12**, SBE Tezsiz YL **%8**; **YKS sepet dışıdır** (`inIndex: false`). 2027 açık hedef takvimi (`weightsByYear`, toplam **100**): ÖSYM **%45** (16/16/13), Katkı Payı & Tezsiz YL **%20** (12/4/4), OfisGross Kırtasiye **%35** (15/12/8) | YKS lise mezunlarının üniversiteye giriş sınavı olduğundan kayıtlı Hacettepe öğrencisi sepetinden çıkarılmıştır; normal sürede mezun olan birinci öğretim öğrencilerinin katkı payı ödememesi dikkate alınarak uzatmalı katkı payı ve tezsiz YL payı 2025–2027 boyunca kesin %20 olarak korunmuş, 2027 açık hedef takvimiyle kırtasiye ağırlığı seyreltmesiz %35'e yerleştirilmiştir. |

### 4.3. Hacettepe Öğrenci Harcama Anketi (`/anket`) Geçiş Kuralları

Birincil Hacettepe öğrenci ağırlıklarının toplanması ve devreye alınması tam otomatik ve denetlenebilir bir boru hattıyla yürütülür (kurulum ayrıntıları: [`docs/SURVEY_SETUP.md`](./SURVEY_SETUP.md)):

1. **Anonim veri toplama (`/anket` → `api/survey.ts`):** Yalnızca 9 harcama grubunun yüzde payları, toplam aylık harcama tutarı (TL), UTC saatine yuvarlanmış zaman damgası ve isteğe bağlı anonim demografik etiketler `data/survey/responses/YYYY-MM/<uuid>.json` yoluna kaydedilir. Ad, e-posta, öğrenci numarası veya IP adresi saklanmaz.
2. **Doğrulama, idempotency ve birleştirme (`scripts/aggregate_survey_weights.mjs`):**
   - Bozuk yanıt JSON dosyaları atlanır; yanıt ID'si üzerinden tekilleştirme yapılır. Mevcut `data/survey/weights.json` bozuksa varsayılana düşülmez, hata fırlatılır.
   - Aylık bütçe `[500, 250.000]` TL aralığında, en az 3 grup sıfırdan büyük ve pay toplamı `100 ± 0,5` bandında olmalıdır.
   - Anlamsal içerik (`response_count`, `status`, `weights`, `preliminary_weights`, `uncertainty`) değişmemişse `data/survey/weights.json` yeniden yazılmaz (`generated_at` korunur; gerçek idempotency).
3. **Otomatik aktivasyon eşiği (`n ≥ 50`):**
   - `response_count < 50`: `status: "collecting"`, `weights: null` (endeks motoru geçici Kırklareli proxy ağırlıklarını kullanır).
   - `response_count ≥ 50`: `status: "active"`, `weights` kesin 9 grup ağırlığını içerir ve `src/data/indexEngine.ts` otomatik olarak Hacettepe anket ağırlıklarına geçer (`weightSource.isProxy = false`).

---

## 5. Veri Kalitesi Sınıflandırması, Bayat Taşıma ve Anomali Karantinası

### 5.1. Gözlem Öncelikli Güven Etiketi ve 4 Kovalı Kalite Ayrıştırması

`data/prices.json` içindeki her gözlem `scripts/validate_data.mjs` tarafından denetlenen 6 kanonik güven sınıfından birini taşır (`verified`, `press_reported`, `catalog_archive`, `webtufe`, `community_reported`, `community_estimate`).

Endeks motoru (`src/data/itemRegistry.ts` → `resolveRawSpec`) kalem düzeyinde **gözlem öncelikli (`observations[last].confidence`)** kuralını uygular; böylece son gözlemi `community_reported` olan bir seri (ör. Hacettepe yemekhane 2026-09 tarife bildirimi veya özel yurt) statik bir `verified` etiketiyle maskelenemez.

Her raporda manşet ağırlığı toplamı kesin **%100,0** olan **4 ayrı kalite kovasına** ayrılır:

1. **`directObservedWeightPct` (Doğrudan Gözlem):** Resmi tarife (`step`), basın veya katalog gözlemi bulunan aktif kalemlerin gerçekten gözlenen payı.
2. **`interpolatedWeightPct` (Enterpolasyonlu Ara Aylar):** `interpolated_chain` serilerinde (ŞOK Market ve kampüs kafeleri) `2025+` penceresinde doğrudan gözlem bulunmayan ve Web TÜFE Gıda yörüngesiyle köprülenen ara ayların ağırlık payı (`(1 - gözlenenAy / toplamAy)`).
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

Reddedilen okumalar `data/quarantine_anomalies.json` dosyasında **`(itemId, prevPrice, nextPrice)`** anahtarıyla tekilleştirilerek `status: "pending_review"` biçiminde saklanır (aynı anomali her gün yeni kayıt veya yeni CI issue spam'i üretmez). Gerçek bir fiyat sıçraması manuel incelemeyle doğrulandığında ilgili kaydın durumu `"status": "approved"` yapıldığında `sync_snapshots_to_prices.mjs` hem `out_of_bounds` hem `single_step_ratio` eşiklerini yalnızca o onaylı `(itemId, prevPrice, nextPrice)` geçişi için aşarak ana veri setine işler.

### 5.4. Veri Bütünlüğü, Atomik Yazım ve Arşivleme Kuralları

- Tüm JSON yazımları geçici dosya + `rename` yöntemiyle atomik yapılır ve başarılı `rename` sonrasında geçici `.bak` dosyası temizlenir.
- `loadSnapshotStore` bozuk veya şema dışı JSON gördüğünde geçmişi sessizce sıfırlamaz; işlemi hata ile durdurur.
- Aynı gün içinde yapılan ek toplama koşularında kaynaklar durum sırasına göre (`ok > partial > blocked > error`) birleştirilir; `partial` çıktılar `blocked`/`error` tarafından ezilmez ve iki `partial` koşunun `tracked_items` alanları birleşimle korunur.
- Ana `data/automated_snapshots.json` dosyası son **60 koşu** (`MAX_RUNS = 60`) ile sınırlandırılır; eşiği aşan eski anlık görüntüler aylık **`data/snapshot_archive/YYYY-MM.json`** dosyalarına arşivlenir.
- Her güncelleme öncesinde `scripts/validate_data.mjs` ve `npm test` (Vitest) kapısından geçer.

---

## 6. Vintaj ve Revizyon Politikası

1. **Ön veri (`prelim: true`) → Kesin veri dönüşümü:** Cari ayın Web TÜFE değerleri ay içinde günlük güncellenebilir ve resmi TÜİK verisi açıklanana kadar `prelim: true` (öncü veri) etiketiyle gösterilir. Ay geçişinde (özellikle ayın 1–3'ü arasında) resmi TÜİK verisi henüz açıklanmamışken önceki ay `prelim: true` (veya `tuik_mom === null`) olarak kaldığı sürece güncellenebilir kalır; `prelim` bayrağı yalnızca resmi `tuik_mom !== null` geldiğinde kaldırılır.
2. **Dönem bağımsız şema anahtarları:** `data/webtufe_and_weights.json` içinde güncel alt grup dizileri dönem bağımsız `*_latest` anahtarlarıyla (`metadata.latest_subgroups_period` ile birlikte) yazılır; geriye dönük uyumluluk için mevcut `*_dec_2026` alanları eşzamanlı tutulur.
3. **Kapanmış dönemlerin korunması:** Resmi TÜİK verisi kesinleşmiş geçmiş dönemlerin Web TÜFE değerleri üzerine yazılmaz; manuel kürasyonla girilen gözlemler otomatik kazıma tarafından ezilmez (`manual_conflicts` raporlanır).
4. **Resmi tarife değişikliği uyarıları:** Hacettepe SKSDB ve HacettepeAtletik sayfalarındaki PDF bağlantılarında yeni dosya, ETag, `Last-Modified`, dosya boyutu veya canlı üyelik tablosu değişikliği saptandığında `detectTariffAlerts` otomatik bildirim üretir ve CI üzerinden GitHub Issue açılır.
5. **Düzeltme izlenebilirliği:** Karantinadan onaylanan fiyat sıçramaları, geçmişe dönük resmi tarife düzeltmeleri veya ağırlık geçişi (`collecting` → `active`) tümüyle Git commit geçmişi üzerinden versiyonlanır ve denetlenebilir tutulur.

---

## 7. Kurumsal Bağımsızlık

hütüfe bağımsız, açık kaynaklı ve açık verili bir öğrenci iktisat projesidir; Hacettepe Üniversitesi, TÜİK veya Web TÜFE ile resmi kurumsal bağı bulunmamaktadır.
