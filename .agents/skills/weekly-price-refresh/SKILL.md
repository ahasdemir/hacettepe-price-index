---
name: weekly-price-refresh
description: Run the weekly browser- and web-assisted refresh of non-automated price series in data/prices.json and annual TÜİK weights in data/webtufe_and_weights.json for Hacettepe Price Index (HÜ-TÜFE). Use whenever asked to perform a weekly price update tour, refresh volatile manual series, check due monthly rent/utility updates, update Ankara utility/transport/cafe/telecom/alcohol-tobacco tariffs, check seasonal January/February/September student tariffs, or audit stale manual items.
---

# Weekly Price Refresh (HÜ-TÜFE / Hacettepe Price Index)

Use this skill at least once per week to refresh the **non-automated** price series in `data/prices.json` (and annual TÜİK weights in `data/webtufe_and_weights.json`) using browser automation (`preview_*`) and web search (`search_web` / `read_url_content`). Every weekly run audits all manual items, refreshes the weekly checklist, and checks monthly/seasonal items only when they are due.

## 1. Boundary: What Is Already Automated (Do NOT Manually Scrape)

GitHub Actions (`.github/workflows/update-prices.yml`) runs `scripts/collect_prices.mjs` and `scripts/sync_snapshots_to_prices.mjs` daily (plus extra release-window runs on days 1–6 and weekly slow-moving checks). Do **not** manually collect these unless debugging a broken scraper:

- **Web TÜFE & TÜİK headline:** `webtufe_monthly`, 13 COICOP main groups (`webtufe_main_groups_latest`), food/apparel/alctob/comms subgroups.
- **ŞOK Market (24 items):** `sok_market` (20 food) + 4 `kisisel_bakim_temizlik` items (with gramaj normalization & fallback SKUs).
- **MarketFiyatı Beytepe 6-chain median (10 items):** `marketfiyati_beytepe_medyan.*`.
- **Atatepe Cafe FineDine QR (9 items)** & **Çatı Açık Büfe (2 items)** in `kampus_yeme_icme`.
- **OfisGross Stationery (3 items):** `kirtasiye_ofisgross.*`.
- **HacettepeAtletik (10 items):** `hu_atletik_*` (membership tables).
- **Professional Licensing & International Language Exams (7 items, `professional_exams`):**
  - **USD-indexed via TCMB `today.xml` (4 items):** `toefl_ibt_ets` (`$185`), `cfa_level1_early` (`$1,140`), `comptia_security_plus` (`$439`), `aws_cloud_practitioner` (`$100`). Daily TRY conversion is automated; only audit the underlying USD base fee annually (see Tier 2).
  - **Live HTML tariff tables (3 items):** `spl_els_modul_ogrenci` & `spl_els_modul_standart` (`https://spl.com.tr/ucret-tarifesi/`), `ielts_academic_tr` (`https://ielts.idp.com/turkey/test-dates`).
- **Weekly digital subscriptions (2 items):** `spotify_premium_ogrenci`, `youtube_premium_ogrenci` (plus tariff-change alerts for SKSDB PDFs, SKSDB yemekhane notices, and EPDK tariff links).

## 2. Step 0 — Audit Stale Manual Items Before Opening Any Tabs

Always start each weekly run with this read-only audit to see exact latest dates, prices, and units for every non-automated item:

```bash
node --input-type=module -e "
import { readFileSync } from 'node:fs';
import { SNAPSHOT_MAPPINGS } from './scripts/sync_snapshots_to_prices.mjs';
const prices = JSON.parse(readFileSync('data/prices.json', 'utf8'));
const autoSet = new Set(SNAPSHOT_MAPPINGS.map((m) => m.categoryKey + '.' + m.itemId));
for (const [catKey, cat] of Object.entries(prices.categories)) {
  const manual = (cat.items || []).filter((it) => !autoSet.has(catKey + '.' + it.id));
  if (manual.length === 0) continue;
  console.log('\n[' + catKey + '] (' + manual.length + ')');
  for (const it of manual) {
    const last = (it.observations || []).at(-1);
    console.log('  ' + it.id.padEnd(36) + ' ' + (last?.date || 'NONE') + '  ' + String(last?.price ?? '-').padStart(8) + ' ' + (it.unit || cat.unit || ''));
  }
}
"
```

Inspect the last observation's `note` and `unit` before editing any item so you preserve the **exact same unit and tax basis** (e.g., KDV dahil vs KDV hariç).

Cadence overview for the weekly run:

- **Every week:** campus cafes/dining, intercity transport, alcohol/tobacco, telecom/home internet, and any automated tariff alert.
- **First weekly run of each month (days 1–7) — or when last observation is >31 days old:** BETAM/Endeksa rent indices, ASKİ, Başkentgaz.
- **Quarterly / on alert:** EPDK electricity tariff table.
- **Seasonal windows:** Tier 2 calendar items only during their relevant month.

## 3. Tier 1 — Weekly & Due-Monthly Checklist

### A. Campus Cafes & Dining (`kampus_kafe_zincir` & `kampus_yeme_icme` — 6 items) — Weekly
- `kampus_kafe_zincir`: `coffy_filtre_kahve`, `coffeelab_filtre_kahve`, `coffeelab_latte`, `mackbear_filtre_latte`
- `kampus_yeme_icme`: `pilavita_tavuklu_pilav`, `queens_burger_classic_menu`
- **Method:** Prefer direct campus QR menus (`qrdos.tr`, FineDine, brand app) when accessible via browser. If checking via Yemeksepeti/GetirYemek in the collaborative browser, explicitly verify whether the item matches the prior observation's channel and note any online platform surcharge in `note` (do not silently mix counter prices with 20%-marked-up delivery prices without noting it).

### B. Intercity Transport (`sehirlerarasi_ulasim` — 2 items) — Weekly
- `tcdd_yht_ankara_istanbul` (`TRY/bilet`): Open `https://ebilet.tcddtasimacilik.gov.tr/` in browser and check Ankara Gar -> İstanbul (Söğütlüçeşme/Halkalı) **Ekonomi Standart** adult tariff (young %15 discount ratio stays constant).
- `asti_ankara_istanbul_otobus` (`TRY/bilet`): Open `https://www.obilet.com/` in browser for Ankara (AŞTİ) -> İstanbul (Esenler/Alibeyköy) ~7 days ahead; take the median of major operators (Metro, Pamukkale, Kamil Koç, Ulusoy).

### C. Alcohol & Tobacco (`alkol_ve_tutun` — 3 items) — Weekly
Especially important in **January** and **July** after ÖTV revisions, or whenever distributor price lists change:
- `sigara_orta_segment` (`TRY/paket`): Mid-segment cigarette pack across Philip Morris / JTI / BAT official Turkish price lists (`confidence: "press_reported"`).
- `bira_50cl_efes_tuborg` (`TRY/50cl`): Recommended retail price of 50 cl Efes Pilsen / Tuborg Gold can/bottle.
- `raki_70cl_yeni_raki` (`TRY/70cl`): Recommended retail price of 70 cl Yeni Rakı (Klasik / 1937).

### D. Telecom & Home Internet (`bilgi_iletisim_ogrenci` — 4 items) — Weekly
Check via browser (many operator pages block headless/raw fetches):
- `turkcell_gnc_20gb` (`https://www.turkcell.com.tr/kampanyalar/gnc`) — 12-month contract 20 GB student plan
- `vodafone_freezone_genclik` (`https://www.vodafone.com.tr/freezone`) — 12-month contract 10–20 GB youth plan
- `tt_selfy_genclik` (`https://www.selfy.com.tr/`) — 12-month contract 20–30 GB youth plan
- `turknet_ozgur_iletisim` (`https://turk.net/`) — single-price home fiber/VDSL monthly fee

### E. Housing & Rent (`ankara_ogrenci_kira_bolgeleri` — 17 items) — First weekly run of each month
Run on the first weekly pass of the month (days 1–7) or if the latest observation is older than 31 days. Skip if the current month's observation is already present. Endeksa pages are client-side SPAs that return an empty shell over raw HTTP `fetch`; use the collaborative browser (`preview_open` -> `preview_navigate` -> `preview_snapshot`) or verified Endeksa/BETAM monthly reports.

1. **BETAM Sahibindex Ankara (`betam_ankara_kira_m2`, `TRY/m²`):**
   - Source: `https://betam.bau.edu.tr/` (monthly "sahibindex Kiralık Konut Piyasası Görünümü" report/PDF — Ankara kiralık m² cari fiyat).
   - Use the report month's mid-month or month-end date consistent with existing observations (`YYYY-MM-15` or `YYYY-MM-30`), `confidence: "verified"`.
2. **Endeksa Districts (2 items, `TRY/m²`):**
   - `endeksa_cankaya_kira_m2`: `https://www.endeksa.com/tr/analiz/turkiye/ankara/cankaya/endeks/kiralik/konut`
   - `endeksa_etimesgut_kira_m2`: `https://www.endeksa.com/tr/analiz/turkiye/ankara/etimesgut/endeks/kiralik/konut`
3. **Beytepe-Axis Neighborhoods (7 items, `TRY/m²`):**
   - `kira_yasamkent_m2` (`/cankaya/yasamkent/...`)
   - `kira_konutkent_m2` (`/cankaya/konutkent/...`)
   - `kira_koru_m2` (`/cankaya/koru/...`)
   - `kira_cayyolu_m2` (`/cankaya/cayyolu/...`)
   - `kira_beytepe_m2` (`/cankaya/beytepe/...`)
   - `kira_bilkent_universiteler_m2` (`/cankaya/universiteler/...`)
   - `kira_yapracik_atayurt_m2` (`/etimesgut/yapracik/...` & `/etimesgut/atayurt/...` — record mean + `price_min`/`price_max`)
4. **Sıhhiye-Axis Neighborhoods (7 items, `TRY/m²`):**
   - `kira_cebeci_m2` (`/cankaya/cebeci/...`)
   - `kira_on_cebeci_m2` (`/cankaya/on-cebeci/...`)
   - `kira_fakulteler_kurtulus_m2` (`/cankaya/fakulteler/...`)
   - `kira_kultur_kolej_m2` (`/cankaya/kultur/...`)
   - `kira_seyranbaglari_m2` (`/cankaya/seyranbaglari/...`)
   - `kira_kucukesat_m2` (`/cankaya/kucukesat/...`)
   - `kira_esatoglu_m2` (`/cankaya/esatoglu/...`)

### F. Ankara Utilities (`ankara_enerji_faturalar` — 3 items) — Monthly/Quarterly
- `aski_ankara_su_mesken_k1` (`TRY/m³`): Check `https://www.aski.gov.tr/` (Ücret Tarifesi -> Mesken 1. Kademe 0–15 m³ **Su + Atıksu toplamı, KDV hariç**). Updates monthly via TÜFE indexation — check on the first weekly run of each month.
- `baskentgaz_ankara_dogalgaz_m3` (`TRY/m³`): Check `https://www.baskentdogalgaz.com.tr/` (Fiyat Tarifeleri -> Kademe-1 Konut **ÖTV + KDV dahil** birim fiyat). Check on the 1st of each month (or first weekly run after the 1st).
- `epdk_elektrik_mesken_dusuk` (`TRY/kWh`): Check `https://www.epdk.gov.tr/Detay/Icerik/3-1327/elektrik-faturalarina-esas-tarife-tablolari` (Mesken Alçak Gerilim Tek Zamanlı Düşük Kademe **vergiler ve fonlar dahil**). Changes quarterly/occasionally; check weekly alert output first, and open the table if an alert fires or the latest observation is >90 days old.

## 4. Tier 2 — Calendar & Event-Triggered Checklist

Check only during the relevant month or when an automated tariff alert fires:

- **January (New Year Tariffs):**
  - `bonus_ogrenci_referans.kyk_lisans_burs` (GSB 2027+ undergraduate scholarship/loan amount)
  - `bilgi_iletisim_ogrenci.btk_telsiz_kullanim` (annual BTK monthly radio-usage fee)
  - `kisisel_bakim_temizlik.ankara_berber_sac_kesimi` (Ankara Berberler Odası 2nd-class tariff)
- **Early February (Annual TÜİK Weight Revision):**
  - Add new calendar year key to `tuik_weights_by_year` in `data/webtufe_and_weights.json` (e.g. `"2027": { ... }`) using TÜİK's official January CPI press release COICOP-2018 weights.
  - Ensure `covered_total + sum(excluded_groups.weight)` equals `100.00 ± 0.02`.
- **February–May (Exam Season & Domestic Licensing Tariffs):**
  - `osym_sinav_ucretleri` (8 items: `osym_yks_oturum`, `osym_ales`, `osym_yds`, `osym_yokdil`, `osym_kpss_lisans_gygk`, `osym_kpss_lisans_alan`, `osym_kpss_onlisans`, `osym_tus`).
  - **CRITICAL:** Whenever adding a new ÖSYM fee observation to `data/prices.json`, also update `OSYM_FEE_REGISTRY` in `scripts/lib/tracked_specs.mjs` so the CI registry audit (`0 mismatches`) stays green.
  - `mesleki_ve_dil_sinavlari` (3 manual TRY items not scraped automatically):
    - `segem_tpys` (`TRY/sınav`): Check `https://www.segem.org.tr/sinavlar` and `/duyurular/` for the current year's Teknik Personel Yeterlilik Sınavı first-time candidate fee (KDV dahil).
    - `segem_aktuerlik_seviye2` (`TRY/ders`, reference): Check `https://www.segem.org.tr/sinavlar` for the annual Aktüerlik Sınavları Kılavuzu (2nd-level per-exam fee, KDV dahil).
    - `isg_uzmanlik_sinavi` (`TRY/sınav`): Check `https://gaziodm.gazi.edu.tr/` (transferred from ÖSYM to Gazi Üniversitesi Ölçme ve Değerlendirme Merkezi in 2026) for the current İSG/1 exam application fee.
- **May–July (Annual USD Base Fee Audit for Automated International Exams):**
  - `toefl_ibt_ets`, `cfa_level1_early`, `comptia_security_plus`, `aws_cloud_practitioner` update daily in TRY via TCMB `today.xml`, but their USD base fees are configured in `USD_INDEXED_EXAM_SPECS` inside `scripts/lib/tracked_specs.mjs`.
  - Check **CFA Institute** (April/May window announcements for next year's Early Registration fee), **CompTIA** (July annual Security+ voucher revision), **ETS TOEFL iBT** (Turkey base USD fee), and **AWS** (Cloud Practitioner Foundational fee). If any USD base fee changes, update `USD_INDEXED_EXAM_SPECS` so subsequent automated runs reflect the new tariff.
  - *(Fallback note: if `spl.com.tr/ucret-tarifesi/` or `ielts.idp.com/turkey/test-dates` markup changes and `professional_exams` reports `partial`/`error`, refresh `spl_els_modul_ogrenci`, `spl_els_modul_standart`, or `ielts_academic_tr` via browser and fix the parser in `scripts/collect_prices.mjs`.)*
- **August–September (Academic Year & UKOME Tariffs):**
  - `hacettepe_yurtlar` (9), `hacettepe_konukevleri` (5), `hacettepe_yemekhane` (4), `hacettepe_atletik_ve_otopark` (`hu_sihhiye_otopark_ogrenci`, `hu_tasit_tanitim_pulu_ogrenci`), `hacettepe_diger_resmi_ucretler` (5) — check SKSDB official announcements/PDFs.
  - `genel_kyk` (7 items: Tip 1–6 + KKTC) — GSB September announcement.
  - `kampus_ozel_yurtlar` (5 items: Atatepe 1K/2K/3K, Parlar 1K/2K) — official dorm pages & `r/Hacettepe`.
  - `ankara_ego` (3) & `ankara_dolmus` (3) — ABB UKOME tariff updates.
  - `kultur_sanat_ankara` (3: `dt_ankara_ogrenci_bilet`, `sinema_ankara_aff_ogrenci`, `muzekart_indirimli_ogrenci`).

## 5. Tier 3 — Field-Only Items (Ask User, Never Guess)

- `kampus_kantin_ve_otomat`: `kantin_cay`, `kantin_su_05l`, `kantin_tost`.
- These have no online price page. Ask the user for a campus canteen board photo or quick confirmation when relevant; never invent prices.

## 6. Data Editing Rules

1. **Never fabricate or extrapolate** prices. If a source is unreachable or unchanged and not yet due for a checkpoint, skip it and report it in the summary.
2. **Preserve canonical formatting:** Always write `data/prices.json` via `formatPricesJson` + `writeTextAtomic` from `scripts/sync_snapshots_to_prices.mjs` so each observation remains on one clean line and observations stay sorted chronologically by `date`.
3. **Valid schema fields only:**
   - `date`: `YYYY-MM-DD` (non-future, unique per item).
   - `price`: finite positive number (never string). Use snake_case `price_min` / `price_max` when recording a range.
   - `confidence`: one of `verified`, `press_reported`, `catalog_archive`, `community_reported`, `community_estimate`.
   - `source`: direct domain or URL.
   - `note`: concise Turkish provenance note (e.g., exact tariff period, operator, or tax basis).
4. **Update metadata:** Bump `prices.json` `metadata.generated_at` to the latest observation date and extend `metadata.coverage` end month if a new month was added.
5. **Respect `detectLatestPeriod`:** Remember that `LATEST_PERIOD` in `src/data/indexEngine.ts` is anchored to `webtufe_monthly`, so adding new-month observations to `data/prices.json` on days 1–2 will not prematurely advance the site headline before Web TÜFE opens that month.

## 7. Mandatory Verification Gate

Before finishing any refresh, run all four checks and ensure zero errors:

```bash
node scripts/validate_data.mjs --strict-freshness
npm run typecheck
npm test
npm run build
```

Report back a compact Markdown table listing every updated item (`itemId`, previous price -> new price, % delta, source) plus any skipped/blocked sources or field items needing user input.
