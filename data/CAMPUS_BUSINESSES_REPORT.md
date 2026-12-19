# Hacettepe Kampüs İşletmeleri, Kantin ve Otomat Fiyat Raporu

> Derleme tarihi: **19 Aralık 2026**  
> Yapılandırılmış veri: [prices.json](./prices.json)

---

## Özet Tablo: İnternette Fiyat Verisi Durumu

| İşletme / Kurum | Konum | Güncel Online Menü | 1–3 Yıllık Geçmiş Arşiv | Kaynak / Platform |
|---|---|---:|---:|---|
| **Atatepe Cafe** | Atatepe Yaşam Merkezi | ✅ Resmi QR Menü (406 ürün) | 🔄 Cron takibi başladı | `qr.finedinemenu.com/atatepe-or-cafe/...` |
| **Çatı Açık Büfe (Parlar)** | Parlar Yurdu Girişi | ✅ Resmi site | ❌ Yok | `caticafe.com` |
| **Pilavita (Hacettepe)** | City Center AVM 32/2 | ✅ QR Menü + YS/MY | ❌ Yok | `qrdos.tr`, Yemeksepeti, Migros Yemek |
| **CoffeeLAB** | Beytepe 1596. Cad. 27/9 | ✅ YS + menü siteleri | ⚠️ Kısmi (2024–26) | Yemeksepeti, `menufiyati.com.tr` |
| **Coffy** | Beytepe BAM 35c | ✅ App + YS/MY | ⚠️ Kısmi (2024–26) | `coffy.com.tr`, Yemeksepeti |
| **Mackbear Coffee** | Beytepe BAM No:19 | ✅ YS + MY | ❌ Yok | Yemeksepeti, Migros Yemek |
| **Juicy / Cusy Burger** | BAM & City Center | ❌ Birebir kayıt yok* | ❌ Yok | *En yakın eşleşmeler: **Queen's Burger** (BAM) & **Bam Burger** (`qrdos.tr`)* |
| **Hacettepe Kantinleri** | Beytepe & Sıhhiye | ❌ SKSDB listesi yok | ⚠️ Yalnızca öğrenci tahmini | Yalnızca ana yemekhane resmi (`sksdb.hacettepe.edu.tr`) |
| **Hacettepe Otomatları** | Fakülte / Kütüphane / Yurt | ❌ Resmi liste yok | ❌ Yok | Özel firmalara ihale ile kiralı *(H2O su üniteleri ücretsiz)* |

---

## 1. Atatepe Cafe — Resmi FineDine QR Menüsü (29 Kategori, 406 Ürün)
*Kaynak: `https://qr.finedinemenu.com/atatepe-or-cafe/menu/611e6a2a4559c2001720b5ab` — **19 Aralık 2026 canlı çekim** (`scripts/collect_prices.mjs` üzerinden GitHub Actions cron ile haftada 2 kez otomatik takip edilir)*
- **Kiloluk / Tartı Usulü (`₺/kg`) Birim Fiyatları (doğrudan gramaj kademelerinden hesaplanır):**
  - **Ev Yemekleri / Açık Büfe (26 yemek):** **700 TL/kg** *(200 g = 140 TL · 300 g = 210 TL · 400 g = 280 TL · 70 TL/100 g)*; kızartma/piliç yan kalemleri **600 TL/kg** *(200 g = 120 TL)*; Mercimek / Mısır Çorbası **100 TL**
  - **Meze & Zeytinyağlılar (24 meze):** **600 TL/kg** *(100 g = 60 TL · 200 g = 120 TL · 300 g = 180 TL)*; meyveler **200 TL/kg** *(200 g = 40 TL)*
  - **Sporcu Izgara Etler (Gramajlı):** Izgara Tavuk Göğüs 500 g = 350 TL (**700 TL/kg**, 200 g = 170 TL); Izgara Hindi Göğüs 450 g = 440 TL (**978 TL/kg**, 150 g = 200 TL)
- **Pilav Üstü Menüler:** Kuru Fasulye / Nohut / Yeşil Fasulye **240 TL** · Tavuk **250 TL** · Tavuk Sote **270 TL** · Piliç Çevirme **280 TL** · Kavurma Et **590 TL**
- **Sporcu Menüleri:** Izgara Tavuk Göğüs (200 g) **170 TL** · Tavuk Izgara Sporcu Menü (150 g) **300 TL** · Hindi Izgara Sporcu Menü (150 g) **350 TL** · **Hacettepe Crossfit Menü 360 TL**
- **Burgerler (Homemade):** Tavuk Burger **270 TL** · Fingers Burger **300 TL** · **Atatepe Hamburger 370 TL** · Cheeseburger **400 TL** · Double Hamburger **600 TL**
- **Pizza, Pide & Lahmacun:** Lahmacun **195 TL** · Tavuklu Pide **240 TL** · Kaşarlı Pide **250 TL** · Kıymalı Pide **330 TL** · **Margarita Pizza 330 TL** · Sucuklu Pizza **400 TL**
- **Kahvaltı, Tost & Gözleme:** Sandviç Ekmeğinde Kaşarlı Tost **150 TL** · **Kaşarlı Tost 230 TL** · Karışık Tost **280 TL** · Patatesli/Ispanaklı Gözleme **260 TL** · Menemen Kahvaltı **300 TL**
- **Costa Coffee & İçecekler:** Su 0,5 L **20 TL** · Küçük Ayran **35 TL** · Double Çay **60 TL** · Coca-Cola **75 TL** · Türk Kahvesi **80 TL** · **Filtre Kahve 150 TL** · Americano **190 TL** · Caffé Latte **225 TL**

---

## 2. Parlar'ın Menü Fiyatları — Çatı Açık Büfe (Parlar Yurdu Girişi)
*Kaynak: `caticafe.com` (Resmi gram usulü fiyatlandırma — dijital terazi tartımı)*
- **Açık Büfe Yemek (11:25–20:30):** **67,50 TL / 100 g** *(400–500 g ortalama tabak ≈ 270–337,50 TL)*
- **Açık Büfe Brunch / Kahvaltı (07:45–11:10):** **70,50 TL / 100 g**
- *Değerlendirme:* Tek bir standart birim (`TL / 100 g`) yayınlandığı için endeks takibi açısından kampüsteki en temiz ticari göstergelerden biri.

---

## 3. Pilavita (Hacettepe City Center AVM 32/2)
*Kaynak: `qrdos.tr` (QR Menü), Yemeksepeti, Migros Yemek — Aralık 2026 güncel:*
- **Nohutlu Pilav (250–300 g):** 336 – 375 TL
- **Tavuklu / Tiftik Tavuklu Pilav:** 390 – 490 TL
- **Köri / Barbekü Soslu Tavuklu Pilav:** 420 – 500 TL
- **Sporcu Pilavı (Bol Tavuklu):** 462 – 575 TL
- **Pilav Üstü Kuru Fasulye:** 340 – 450 TL
- **Pilav Üstü Kavurma / Bol Kavurmalı:** 637 – 850 TL
- **İçecekler:** Kutu içecek 100–150 TL · Ayran 100–140 TL · Su (20 cl) 45–60 TL
- *Not:* Online sipariş platformlarında komisyon farkı olabileceğinden şube içi QR menü (`qrdos.tr`) üzerinden periyodik takip daha tutarlıdır.

---

## 4. "Juicy / Cusy Burger" (BAM & City Center) Kontrolü
- İnternette **Juicy Burger** veya **Cusy Burger** adıyla Hacettepe BAM ve City Center'da iki şubesi bulunan ayrı bir işletme kaydı veya online menü bulunamamıştır.
- Kampüs içindeki en yakın burger eşleşmeleri:
  1. **Queen's Burger (Hacettepe BAM — Yemeksepeti / TGO Yemek, Ara 2026):**
     - Tavuk Burger Menü: **350 – 400 TL**
     - Classic Burger Menü: **360 – 410 TL**
     - Cheese / Acılı Mexico Burger Menü: **400 – 500 TL**
     - Queen's / Dana Tandırlı Menü: **490 – 560 TL**
     - 3'lü Classic Menü: **860 – 1.080 TL**
  2. **Bam Burger (Hacettepe BAM):** Dijital menüsü `qrdos.tr` üzerinde barındırılıyor (fiziki masadaki QR kod ile erişilebilir).
- *Eğer işletmenin tam tabela adı farklıysa (ör. yeni açılmış yerel bir marka), tabela adını/QR linkini paylaşırsan doğrudan ekleyebiliriz.*

---

## 5. Kampüs Kahve Zincirleri: CoffeeLAB, Coffy ve Mackbear

### CoffeeLAB (Hacettepe Beytepe)
- **Geçmiş seyir:** 2024 başı/ortası temel kahveler ~**50–70 TL** → 2024 sonu **100+ TL** → 2025 Americano/Filtre **150–180 TL**, Latte **180–220 TL**
- **Aralık 2026 Güncel:** Filtre **165–195 TL** (L: 175–240) · Americano **175–208 TL** · Latte **200–240 TL** (L: 210–255) · Mocha **245–305 TL** · Sandviç **255–270 TL** · Tatlılar **275–385 TL**

### Coffy (Hacettepe BAM)
- **Geçmiş seyir:** İlk yıllarda "tek fiyat" modeliyle ~30–50 TL bandında → 2024 sonu temel kahveler **100–140 TL**
- **Aralık 2026 Güncel:** Filtre **160–175 TL** *(online 175–218 TL)* · Americano **165–180 TL** *(online 180–225 TL)* · Latte/Cappuccino **180–195 TL** *(online 195–243 TL)* · Mocha **225 TL** · Sandviç **200–245 TL**

### Mackbear Coffee (Hacettepe BAM)
- **Aralık 2026 Güncel:** Filtre (12/16 oz) **145–180 / 165–200 TL** · Americano **165–200 / 180–225 TL** · Latte **185–230 / 210–260 TL** · Espresso **95–115 TL** · Mocha **220–275 TL**

---

## 6. Hacettepe Kantin Fiyatları & SKSDB Kontrolü
- **Resmi SKSDB Yayını:** `sksdb.hacettepe.edu.tr` üzerinde **fakülte kantinlerinin ürün bazlı tavan fiyat listesi yayınlanmamaktadır.** SKSDB yalnızca **merkezi yemekhane / kafeterya öğün ücretlerini** resmi olarak yayınlar:
  - Ağu 2023: Kahvaltı 12 TL / Yemek 15 TL
  - Şub 2025: Kahvaltı 28 TL / Yemek 35 TL *(Misafir kahvaltı 95 TL, misafir yemek 150 TL)*
  - Eki 2025 – 2026: Kahvaltı 32 TL / Rezervasyonlu Yemek **40 TL** / Rezervasyonsuz **50 TL**
- **Fakülte Kantinleri Yaklaşık Yıllık Fiyat Seyri (`community_estimate`):**

| Ürün | 2023 | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| Su (0,5 L) | 3–5 TL | 7,5–10 TL | 10–15 TL | 15–20 TL |
| Çay (Bardak) | 5–7,5 TL | 10–15 TL | 15–20 TL | 20–30 TL |
| Tost (Kaşarlı/Karışık) | 30–50 TL | 50–75 TL | 75–100 TL | 100–130 TL |
| Nescafe / Türk Kahvesi | 15–30 TL | 30–50 TL | 50–75 TL | 60–100 TL |

---

## 7. Hacettepe Otomat Fiyatları
- **Resmi Liste Yok:** Kampüs içindeki çay/kahve/atıştırmalık otomatları 2886 sayılı kanun kapsamında özel firmalara ihale ile kiraya verildiği için `hacettepe.edu.tr` veya `sksdb.hacettepe.edu.tr` üzerinde ürün bazlı otomat fiyat listesi yayınlanmamaktadır.
- **H2O Ücretsiz Su Projesi:** Üniversite, kütüphaneler, fakülteler ve yurtlara yerleştirilen arıtmalı su dağıtım ünitelerinden soğuk ve sıcak içme suyunu **ücretsiz (0 TL)** sağlamaktadır.
- **Öneri (Tantuni Endeksi modeli):** Kantin (çay/tost) ve otomat (çay/kahve/su) kalemleri için kampüste haftalık/aylık 1 dakikalık fotoğraf/fiş kaydı tutmak, ileride Türkiye'nin tek gerçek "Hacettepe Kantin & Otomat Enflasyonu" serisini oluşturacaktır.
