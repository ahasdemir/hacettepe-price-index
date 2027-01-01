/**
 * Single source of truth for tracked retail SKU matchers (ŞOK Market, OfisGross)
 * and the official ÖSYM PDF fee schedule registry.
 *
 * Shared between `scripts/collect_prices.mjs`, `scripts/sync_snapshots_to_prices.mjs`,
 * and `scripts/validate_data.mjs` to eliminate regex drift and avoid duplicating
 * static registries in every daily snapshot run.
 */

export const SOK_TRACKED_SPECS = [
  {
    itemId: 'sok_evin_aycicek_1l',
    categoryKey: 'sok_market',
    productId: '8747',
    re: /evin.*ay[çc]i[çc]ek.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    minPrice: 20,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_evin_aycicek_5l',
    categoryKey: 'sok_market',
    productId: '6486',
    re: /evin.*ay[çc]i[çc]ek.*(?<![\d.,])5\s*(?:l|lt|litre)\b/i,
    minPrice: 80,
    maxPrice: 5_000,
  },
  {
    itemId: 'sok_deren_harman_cay_1kg',
    categoryKey: 'sok_market',
    productId: '8786',
    re: /deren.*harman.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    minPrice: 40,
    maxPrice: 2_500,
  },
  {
    itemId: 'sok_deren_rize_cay_1kg',
    categoryKey: 'sok_market',
    productId: '5924',
    re: /deren.*rize.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    minPrice: 40,
    maxPrice: 2_500,
  },
  {
    itemId: 'sok_piyale_makarna_500g',
    categoryKey: 'sok_market',
    // Accepts any standard 500 g Piyale pasta cut (spagetti, burgu, boncuk, etc.);
    // falls back to canonical Spagetti 500 g PDP (5641) only if search returns none.
    fallbackProductId: '5641',
    re: /piyale.*(?:burgu|spagetti|boncuk|kelebek|fiyonk|y[üu]ks[üu]k|ince\s+uzun|makarna).*(?<![\d.,])500\s*g\b/i,
    excludeRe: /sos|mac&cheese|haz[ıi]r|bulyon/i,
    minPrice: 5,
    maxPrice: 500,
  },
  {
    itemId: 'sok_mis_bakraclik_sut_1l',
    categoryKey: 'sok_market',
    productId: '7501',
    re: /mis.*bakra[çc]l[ıi]k.*s[üu]t.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    minPrice: 15,
    maxPrice: 800,
  },
  {
    itemId: 'sok_mis_uht_yarim_yagli_sut_1l',
    categoryKey: 'sok_market',
    productId: '5834',
    re: /mis.*yar[ıi]m\s+ya[ğg]l[ıi].*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    minPrice: 10,
    maxPrice: 800,
  },
  {
    itemId: 'sok_mis_uht_tam_yagli_sut_1l',
    categoryKey: 'sok_market',
    productId: '8533',
    re: /mis.*uht.*(?:tam\s+ya[ğg]l[ıi]|%3[.,]1).*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    minPrice: 10,
    maxPrice: 800,
  },
  {
    itemId: 'sok_anadolu_pilavlik_bulgur_1kg',
    categoryKey: 'sok_market',
    productId: '5325',
    re: /anadolu\s+mutfa[ğg][ıi].*pilavl[ıi]k\s+bulgur.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    excludeRe: /esmer|iri/i,
    minPrice: 10,
    maxPrice: 800,
  },
  {
    itemId: 'sok_anadolu_osmancik_pirinc_1kg',
    categoryKey: 'sok_market',
    productId: '8374',
    re: /anadolu\s+mutfa[ğg][ıi].*osmanc[ıi]k\s+pirin[çc].*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    minPrice: 15,
    maxPrice: 1_200,
  },
  {
    itemId: 'sok_anadolu_kirmizi_mercimek_1kg',
    categoryKey: 'sok_market',
    productId: '9055',
    re: /anadolu\s+mutfa[ğg][ıi].*k[ıi]rm[ıi]z[ıi]\s+mercimek.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    minPrice: 10,
    maxPrice: 1_000,
  },
  {
    itemId: 'sok_yumurta_15_l',
    categoryKey: 'sok_market',
    productId: '4821',
    re: /anadolu\s+[çc]iftli[ğg]i.*yumurta.*(?<!\d)15(?!\d)/i,
    minPrice: 20,
    maxPrice: 1_200,
  },
  {
    itemId: 'sok_yumurta_30_m',
    categoryKey: 'sok_market',
    productId: '4948',
    re: /anadolu\s+[çc]iftli[ğg]i.*yumurta.*(?<!\d)30(?!\d)/i,
    minPrice: 35,
    maxPrice: 2_000,
  },
  {
    itemId: 'sok_mis_beyaz_peynir_500g',
    categoryKey: 'sok_market',
    productId: '7382',
    re: /mis.*tam\s+ya[ğg]l[ıi]\s+beyaz\s+peynir.*(?<![\d.,])500\s*g\b/i,
    excludeRe: /dilimli|s[üu]zme|lor/i,
    minPrice: 30,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_mis_yogurt_1500g',
    categoryKey: 'sok_market',
    productId: '703',
    re: /mis.*yo[ğg]urt.*yar[ıi]m\s+ya[ğg]l[ıi].*(?<![\d.,])(?:1500\s*g|1[.,]5\s*kg)\b/i,
    excludeRe: /s[üu]zme|tava/i,
    minPrice: 25,
    maxPrice: 1_200,
  },
  {
    itemId: 'sok_uno_tost_ekmegi_550g',
    categoryKey: 'sok_market',
    productId: '6255',
    re: /uno.*anadolu.*tost\s+ekme[ğg]i.*(?<![\d.,])550\s*g\b/i,
    minPrice: 15,
    maxPrice: 800,
  },
  {
    itemId: 'sok_pilic_bonfile_kg',
    categoryKey: 'sok_market',
    productId: '461931',
    re: /gedik.*pili[çc]\s+(?:tavuk\s+)?bonfile.*kg\b/i,
    excludeRe: /parmak|soslu|marine|[şs]initzel/i,
    minPrice: 80,
    maxPrice: 3_500,
  },
  {
    itemId: 'sok_domates_kg',
    categoryKey: 'sok_market',
    productId: '32886',
    re: /^domates\s+(?:1\s*)?kg$/i,
    minPrice: 10,
    maxPrice: 1_000,
  },
  {
    itemId: 'sok_patates_kg',
    categoryKey: 'sok_market',
    productId: '35919',
    re: /^patates\s+(?:1\s*)?kg$/i,
    minPrice: 5,
    maxPrice: 600,
  },
  {
    itemId: 'sok_su_5l',
    categoryKey: 'sok_market',
    productId: '8475',
    re: /saka.*su.*(?<![\d.,])5\s*(?:l|lt|litre)\b/i,
    minPrice: 10,
    maxPrice: 500,
  },
  {
    itemId: 'sok_elidor_sampuan_400ml',
    categoryKey: 'kisisel_bakim_temizlik',
    productId: '2046',
    re: /elidor.*an[ıi]nda\s+onar[ıi]c[ıi].*[şs]ampuan.*(?<![\d.,])400\s*ml\b/i,
    minPrice: 40,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_colgate_dis_macunu_75ml',
    categoryKey: 'kisisel_bakim_temizlik',
    productId: '3949',
    re: /colgate.*[üu][çc]l[üu]\s+etki.*di[şs]\s+macunu.*(?<![\d.,])75\s*ml\b/i,
    minPrice: 20,
    maxPrice: 800,
  },
  {
    itemId: 'sok_confort_tuvalet_kagidi_16li',
    categoryKey: 'kisisel_bakim_temizlik',
    productId: '541856',
    re: /confort.*tuvalet\s+ka[ğg][ıi]d[ıi].*(?<!\d)16(?!\d)/i,
    excludeRe: /geri\s+d[öo]n[üu][şs][üu]m/i,
    minPrice: 40,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_mintax_camasir_deterjani_1690ml',
    categoryKey: 'kisisel_bakim_temizlik',
    productId: '906',
    re: /mintax.*s[ıi]v[ıi]\s+[çc]ama[şs][ıi]r\s+deterjan[ıi].*(?<![\d.,])1690\s*ml\b/i,
    minPrice: 40,
    maxPrice: 1_500,
  },
];

export const OFISGROSS_TRACKED_SPECS = [
  {
    itemId: 'ofisgross_a4_fotokopi_500lu',
    re: /nav[iİı]gator.*a4.*80\s*gr.*500/i,
    minPrice: 60,
    maxPrice: 2_500,
  },
  {
    itemId: 'ofisgross_spiralli_defter_a4',
    re: /g[iıİ]pta.*thebook.*a4.*100/i,
    minPrice: 40,
    maxPrice: 2_000,
  },
  {
    itemId: 'ofisgross_tukenmez_kalem',
    re: /penton[iİı]c.*t[üu]kenmez.*s[iİı]yah.*0[.,]7/i,
    minPrice: 5,
    maxPrice: 300,
  },
];

export const OSYM_FEE_REGISTRY = [
  {
    item_id: 'osym_kpss_lisans_gygk',
    name: 'KPSS Lisans Genel Yetenek–Genel Kültür Oturumu',
    unit: 'TRY/oturum',
    schedule: [
      { date: '2023-07-23', price: 150, guide: 'kpss2023' },
      { date: '2024-07-14', price: 350, guide: 'kpss2024' },
      { date: '2025-09-07', price: 570, guide: 'kpss2025' },
      { date: '2026-09-06', price: 800, guide: 'kpss2026' },
    ],
  },
  {
    item_id: 'osym_kpss_lisans_alan',
    name: 'KPSS Lisans Alan Bilgisi Sınavı (Her Oturum)',
    unit: 'TRY/oturum',
    schedule: [
      { date: '2023-07-29', price: 100, guide: 'kpss2023' },
      { date: '2024-07-20', price: 235, guide: 'kpss2024' },
      { date: '2025-09-13', price: 350, guide: 'kpss2025' },
      { date: '2026-09-12', price: 500, guide: 'kpss2026' },
    ],
  },
  {
    item_id: 'osym_kpss_onlisans',
    name: 'KPSS Ön Lisans Oturumu',
    unit: 'TRY/oturum',
    schedule: [
      { date: '2024-09-01', price: 350, guide: 'kpss_on2024' },
      { date: '2026-10-04', price: 800, guide: 'kpss_on2026' },
    ],
  },
  {
    item_id: 'osym_ales',
    name: 'ALES/1 Sınav Ücreti',
    unit: 'TRY/sınav',
    schedule: [
      { date: '2023-04-16', price: 185, guide: 'ales2023' },
      { date: '2024-04-21', price: 490, guide: 'ales2024' },
      { date: '2025-04-13', price: 750, guide: 'ales2025' },
      { date: '2026-05-10', price: 1200, guide: 'ales2026' },
    ],
  },
  {
    item_id: 'osym_yds',
    name: 'YDS/1 Sınav Ücreti',
    unit: 'TRY/sınav',
    schedule: [
      { date: '2023-04-09', price: 185, guide: 'yds2023' },
      { date: '2024-03-24', price: 490, guide: 'yds2024' },
      { date: '2025-03-09', price: 750, guide: 'yds2025' },
      { date: '2026-04-05', price: 1200, guide: 'yds2026' },
    ],
  },
  {
    item_id: 'osym_yokdil',
    name: 'YÖKDİL/1 Sınav Ücreti',
    unit: 'TRY/sınav',
    schedule: [
      { date: '2023-03-26', price: 185, guide: 'yokdil2023' },
      { date: '2023-08-27', price: 260, guide: 'yokdil2023_2' },
      { date: '2024-02-25', price: 490, guide: 'yokdil2024' },
      { date: '2025-02-16', price: 750, guide: 'yokdil2025' },
      { date: '2026-02-15', price: 1200, guide: 'yokdil2026' },
    ],
  },
  {
    item_id: 'osym_tus',
    name: 'TUS Sınav Ücreti (Tek Oturum)',
    unit: 'TRY/oturum',
    schedule: [
      { date: '2023-04-15', price: 310, guide: 'tus2023' },
      { date: '2024-03-17', price: 950, guide: 'tus2024' },
      { date: '2025-03-23', price: 1750, guide: 'tus2025' },
      { date: '2026-03-15', price: 2500, guide: 'tus2026' },
    ],
  },
  {
    item_id: 'osym_yks_oturum',
    name: 'YKS Oturum Ücreti (TYT / AYT / YDT Her Biri)',
    unit: 'TRY/oturum',
    schedule: [
      { date: '2023-06-17', price: 115, guide: 'yks2023' },
      { date: '2024-06-08', price: 295, guide: 'yks2024' },
      { date: '2025-06-21', price: 450, guide: 'yks2025' },
      { date: '2026-06-20', price: 700, guide: 'yks2026' },
    ],
  },
];

/**
 * International USD-denominated language & professional licensing exams
 * automatically priced in TRY using TCMB official USD ForexSelling (`today.xml`).
 */
export const USD_INDEXED_EXAM_SPECS = [
  {
    itemId: 'toefl_ibt_ets',
    categoryKey: 'mesleki_ve_dil_sinavlari',
    name: 'TOEFL iBT Sınav Ücreti (ETS Türkiye)',
    usdFee: 185,
    sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
    minPrice: 2_500,
    maxPrice: 60_000,
  },
  {
    itemId: 'cfa_level1_early',
    categoryKey: 'mesleki_ve_dil_sinavlari',
    name: 'CFA Level I Sınav Ücreti (Erken Kayıt)',
    usdFee: 1140,
    sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
    minPrice: 15_000,
    maxPrice: 300_000,
  },
  {
    itemId: 'comptia_security_plus',
    categoryKey: 'mesleki_ve_dil_sinavlari',
    name: 'CompTIA Security+ Sertifika Sınavı',
    usdFee: 439,
    sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
    minPrice: 5_000,
    maxPrice: 120_000,
  },
  {
    itemId: 'aws_cloud_practitioner',
    categoryKey: 'mesleki_ve_dil_sinavlari',
    name: 'AWS Certified Cloud Practitioner Sınavı',
    usdFee: 100,
    sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
    minPrice: 1_500,
    maxPrice: 35_000,
  },
];

/**
 * Direct TRY-denominated licensing & international language exams scraped live
 * from official HTML tariff tables (`spl.com.tr`, `ielts.idp.com`).
 */
export const LIVE_EXAM_TARIFF_SPECS = [
  {
    itemId: 'spl_els_modul_ogrenci',
    categoryKey: 'mesleki_ve_dil_sinavlari',
    name: 'SPL e-LS Modül Ücreti (Üniversite Öğrencisi)',
    sourceUrl: 'https://spl.com.tr/ucret-tarifesi/',
    minPrice: 200,
    maxPrice: 10_000,
  },
  {
    itemId: 'spl_els_modul_standart',
    categoryKey: 'mesleki_ve_dil_sinavlari',
    name: 'SPL e-LS Modül Ücreti (Standart)',
    sourceUrl: 'https://spl.com.tr/ucret-tarifesi/',
    minPrice: 250,
    maxPrice: 12_000,
  },
  {
    itemId: 'ielts_academic_tr',
    categoryKey: 'mesleki_ve_dil_sinavlari',
    name: 'IELTS Academic Sınav Ücreti (IDP Türkiye)',
    sourceUrl: 'https://ielts.idp.com/turkey/test-dates',
    minPrice: 2_500,
    maxPrice: 80_000,
  },
];
