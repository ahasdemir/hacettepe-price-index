/**
 * Single source of truth for tracked retail SKU matchers (ŞOK Market, OfisGross),
 * Beytepe multi-market median specs (marketfiyati.org.tr), unit/gramaj normalization
 * helpers, and the official ÖSYM PDF fee schedule registry.
 *
 * Shared between `scripts/collect_prices.mjs`, `scripts/sync_snapshots_to_prices.mjs`,
 * and `scripts/validate_data.mjs` to eliminate regex drift and avoid duplicating
 * static registries in every daily snapshot run.
 */

function parseDecimal(raw) {
  const num = Number.parseFloat(String(raw).replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Extracts package quantity from a Turkish retail product name in canonical base units:
 * - `unitKind === 'g'`: returns grams (e.g. `1,5 kg` -> 1500, `500 g` -> 500)
 * - `unitKind === 'ml'`: returns milliliters (e.g. `1 L` -> 1000, `400 ml` -> 400)
 * - `unitKind === 'adet'`: returns item count (e.g. `15'li` -> 15, `30 Adet` -> 30)
 */
export function parsePackageQuantity(productName, unitKind) {
  if (typeof productName !== 'string' || !productName.trim()) return null;
  const text = productName.replace(/\s+/g, ' ').trim();

  if (unitKind === 'g') {
    const kgMatch = text.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:kg|kilo(?:gram)?)\b/i);
    if (kgMatch) {
      const val = parseDecimal(kgMatch[1]);
      return val ? Math.round(val * 1000) : null;
    }
    const gMatch = text.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:gr|g|gram)\b/i);
    if (gMatch) {
      const val = parseDecimal(gMatch[1]);
      return val ? Math.round(val) : null;
    }
    // Plain "Kg" suffix (e.g. "Domates Kg", "Piliç Bonfile Kg") means 1000 g
    if (/\bkg\b/i.test(text)) return 1000;
    return null;
  }

  if (unitKind === 'ml') {
    const lMatch = text.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:lt|litre|l)\b/i);
    if (lMatch) {
      const val = parseDecimal(lMatch[1]);
      return val ? Math.round(val * 1000) : null;
    }
    const mlMatch = text.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:ml|cc)\b/i);
    if (mlMatch) {
      const val = parseDecimal(mlMatch[1]);
      return val ? Math.round(val) : null;
    }
    return null;
  }

  if (unitKind === 'adet') {
    const countMatch =
      text.match(/(?<!\d)(\d{1,3})\s*(?:['’]?\s*l[ıiuü]|adet|ad\.?)(?![a-zçğıöşü])/i) ||
      text.match(/\b(\d{1,3})\s*(?:m|l|s|xl)\b/i);
    if (countMatch) {
      const val = Number.parseInt(countMatch[1], 10);
      return Number.isFinite(val) && val > 0 ? val : null;
    }
    return null;
  }

  return null;
}

/**
 * Normalizes a matched product's shelf price to a spec's canonical `targetQty`
 * when pack size differs (e.g. shrinkflation 500g -> 450g, or fallback SKU 600g -> 500g).
 * Only scales when detected quantity is within [0.45x, 2.2x] of `targetQty` to prevent
 * wild pack mismatches (e.g. single vs wholesale multipack) from distorting prices.
 */
export function normalizePriceToTargetQuantity(priceTry, productName, spec) {
  if (typeof priceTry !== 'number' || !Number.isFinite(priceTry) || priceTry <= 0) {
    return null;
  }
  const roundedRaw = Math.round(priceTry * 100) / 100;
  if (!spec?.unitKind || !spec?.targetQty || spec.targetQty <= 0) {
    return {
      price_try: roundedRaw,
      raw_price_try: roundedRaw,
      detected_qty: null,
      target_qty: spec?.targetQty ?? null,
      unit_kind: spec?.unitKind ?? null,
      normalized: false,
    };
  }

  const detected = parsePackageQuantity(productName, spec.unitKind);
  if (detected === null || detected <= 0) {
    return {
      price_try: roundedRaw,
      raw_price_try: roundedRaw,
      detected_qty: null,
      target_qty: spec.targetQty,
      unit_kind: spec.unitKind,
      normalized: false,
    };
  }

  const ratio = detected / spec.targetQty;
  if (ratio < 0.45 || ratio > 2.2) {
    return {
      price_try: roundedRaw,
      raw_price_try: roundedRaw,
      detected_qty: detected,
      target_qty: spec.targetQty,
      unit_kind: spec.unitKind,
      normalized: false,
    };
  }

  const needsScale = Math.abs(ratio - 1) > 0.01;
  const scaled = needsScale
    ? Math.round(priceTry * (spec.targetQty / detected) * 100) / 100
    : roundedRaw;

  return {
    price_try: scaled,
    raw_price_try: roundedRaw,
    detected_qty: detected,
    target_qty: spec.targetQty,
    unit_kind: spec.unitKind,
    normalized: needsScale,
  };
}

/**
 * Matches a tracked spec against a product list:
 * 1. Primary regex (`spec.re`) preferring in-stock items.
 * 2. Ordered fallback equivalent regexes (`spec.fallbackRes`) with automatic
 *    gramaj/unit normalization back to `spec.targetQty` so shrinkflation or
 *    single-SKU stockouts never silently break continuity.
 */
export function matchTrackedSpecProduct(products, spec, normalizeNameFn) {
  const list = Array.isArray(products) ? products : [];
  const norm =
    normalizeNameFn ||
    ((v) =>
      String(v || '')
        .toLocaleLowerCase('tr-TR')
        .replace(/\s+/g, ' ')
        .trim());

  const findInStock = (re, excludeRe) => {
    const matches = list.filter((p) => {
      if (!p || typeof p.name !== 'string') return false;
      const n = norm(p.name);
      return re.test(n) && (!excludeRe || !excludeRe.test(n));
    });
    return matches.find((p) => p.in_stock !== false) ?? null;
  };

  const primary = findInStock(spec.re, spec.excludeRe);
  if (primary) {
    const normPrice = normalizePriceToTargetQuantity(primary.price_try, primary.name, spec);
    if (normPrice) {
      return {
        product: primary,
        ...normPrice,
        matched_via: normPrice.normalized ? 'primary_unit_normalized' : 'primary',
      };
    }
  }

  if (Array.isArray(spec.fallbackRes)) {
    for (const fb of spec.fallbackRes) {
      const fbRe = fb instanceof RegExp ? fb : fb.re;
      const fbExclude = fb instanceof RegExp ? spec.excludeRe : (fb.excludeRe ?? spec.excludeRe);
      const found = findInStock(fbRe, fbExclude);
      if (found) {
        const normPrice = normalizePriceToTargetQuantity(found.price_try, found.name, spec);
        if (normPrice) {
          return {
            product: found,
            ...normPrice,
            matched_via: normPrice.normalized ? 'fallback_unit_normalized' : 'fallback_sku',
          };
        }
      }
    }
  }

  return null;
}

export const SOK_TRACKED_SPECS = [
  {
    itemId: 'sok_evin_aycicek_1l',
    categoryKey: 'sok_market',
    re: /evin.*ay[çc]i[çc]ek.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    fallbackRes: [/ay[çc]i[çc]ek\s+ya[ğg][ıi].*(?<![\d.,])1\s*(?:l|lt|litre)\b/i],
    unitKind: 'ml',
    targetQty: 1000,
    minPrice: 20,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_evin_aycicek_5l',
    categoryKey: 'sok_market',
    re: /evin.*ay[çc]i[çc]ek.*(?<![\d.,])5\s*(?:l|lt|litre)\b/i,
    fallbackRes: [/evin.*ay[çc]i[çc]ek.*(?<![\d.,])[45]\s*(?:l|lt|litre)\b/i],
    unitKind: 'ml',
    targetQty: 5000,
    minPrice: 80,
    maxPrice: 5_000,
  },
  {
    itemId: 'sok_deren_harman_cay_1kg',
    categoryKey: 'sok_market',
    re: /deren.*harman.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    fallbackRes: [/deren.*harman.*(?<![\d.,])(?:500\s*g|1\s*kg|1000\s*g)\b/i],
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 40,
    maxPrice: 2_500,
  },
  {
    itemId: 'sok_deren_rize_cay_1kg',
    categoryKey: 'sok_market',
    re: /deren.*rize.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    fallbackRes: [/deren.*rize.*(?<![\d.,])(?:500\s*g|1\s*kg|1000\s*g)\b/i],
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 40,
    maxPrice: 2_500,
  },
  {
    itemId: 'sok_piyale_makarna_500g',
    categoryKey: 'sok_market',
    re: /piyale.*(?:burgu|spagetti|boncuk|kelebek|fiyonk|y[üu]ks[üu]k|ince\s+uzun|makarna).*(?<![\d.,])500\s*g\b/i,
    fallbackRes: [
      /piyale.*(?:burgu|spagetti|boncuk|kelebek|fiyonk|makarna).*(?<![\d.,])(?:400|450|500)\s*g\b/i,
    ],
    excludeRe: /sos|mac&cheese|haz[ıi]r|bulyon/i,
    unitKind: 'g',
    targetQty: 500,
    minPrice: 5,
    maxPrice: 500,
  },
  {
    itemId: 'sok_mis_bakraclik_sut_1l',
    categoryKey: 'sok_market',
    re: /mis.*bakra[çc]l[ıi]k.*s[üu]t.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    fallbackRes: [/mis.*g[üu]nl[üu]k.*s[üu]t.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i],
    unitKind: 'ml',
    targetQty: 1000,
    minPrice: 15,
    maxPrice: 800,
  },
  {
    itemId: 'sok_mis_uht_yarim_yagli_sut_1l',
    categoryKey: 'sok_market',
    re: /mis.*yar[ıi]m\s+ya[ğg]l[ıi].*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    unitKind: 'ml',
    targetQty: 1000,
    minPrice: 10,
    maxPrice: 800,
  },
  {
    itemId: 'sok_mis_uht_tam_yagli_sut_1l',
    categoryKey: 'sok_market',
    re: /mis.*uht.*(?:tam\s+ya[ğg]l[ıi]|%3[.,]1).*(?<![\d.,])1\s*(?:l|lt|litre)\b/i,
    fallbackRes: [/mis.*tam\s+ya[ğg]l[ıi].*s[üu]t.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i],
    unitKind: 'ml',
    targetQty: 1000,
    minPrice: 10,
    maxPrice: 800,
  },
  {
    itemId: 'sok_anadolu_pilavlik_bulgur_1kg',
    categoryKey: 'sok_market',
    re: /anadolu\s+mutfa[ğg][ıi].*pilavl[ıi]k\s+bulgur.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    fallbackRes: [/pilavl[ıi]k\s+bulgur.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i],
    excludeRe: /esmer|iri/i,
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 10,
    maxPrice: 800,
  },
  {
    itemId: 'sok_anadolu_osmancik_pirinc_1kg',
    categoryKey: 'sok_market',
    re: /anadolu\s+mutfa[ğg][ıi].*osmanc[ıi]k\s+pirin[çc].*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    fallbackRes: [/osmanc[ıi]k\s+pirin[çc].*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i],
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 15,
    maxPrice: 1_200,
  },
  {
    itemId: 'sok_anadolu_kirmizi_mercimek_1kg',
    categoryKey: 'sok_market',
    re: /anadolu\s+mutfa[ğg][ıi].*k[ıi]rm[ıi]z[ıi]\s+mercimek.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i,
    fallbackRes: [/k[ıi]rm[ıi]z[ıi]\s+mercimek.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i],
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 10,
    maxPrice: 1_000,
  },
  {
    itemId: 'sok_yumurta_15_l',
    categoryKey: 'sok_market',
    re: /anadolu\s+[çc]iftli[ğg]i.*yumurta.*(?<!\d)15(?!\d)/i,
    fallbackRes: [
      { re: /yumurta.*(?<!\d)15(?!\d)/i, excludeRe: /organik|gezen|b[ıi]ld[ıi]rc[ıi]n|eri[şs]te|makarna/i },
    ],
    unitKind: 'adet',
    targetQty: 15,
    minPrice: 20,
    maxPrice: 1_200,
  },
  {
    itemId: 'sok_yumurta_30_m',
    categoryKey: 'sok_market',
    re: /anadolu\s+[çc]iftli[ğg]i.*yumurta.*(?<!\d)30(?!\d)/i,
    fallbackRes: [
      { re: /yumurta.*(?<!\d)30(?!\d)/i, excludeRe: /organik|gezen|b[ıi]ld[ıi]rc[ıi]n|eri[şs]te|makarna/i },
    ],
    unitKind: 'adet',
    targetQty: 30,
    minPrice: 35,
    maxPrice: 2_000,
  },
  {
    itemId: 'sok_mis_beyaz_peynir_500g',
    categoryKey: 'sok_market',
    re: /mis.*tam\s+ya[ğg]l[ıi]\s+beyaz\s+peynir.*(?<![\d.,])500\s*g\b/i,
    fallbackRes: [
      {
        re: /mis.*(?:tam\s+ya[ğg]l[ıi]\s+)?beyaz\s+peynir.*(?<![\d.,])(?:450|500|600|750|1000)\s*g\b|mis.*beyaz\s+peynir.*(?<![\d.,])1\s*kg\b/i,
        excludeRe: /dilimli|lor|krem|[üu][çc]gen/i,
      },
      {
        re: /mis.*s[üu]zme\s+beyaz\s+peynir.*(?<![\d.,])500\s*g\b/i,
        excludeRe: /dilimli|lor/i,
      },
      {
        re: /tam\s+ya[ğg]l[ıi]\s+beyaz\s+peynir.*(?<![\d.,])(?:450|500|600)\s*g\b/i,
        excludeRe: /dilimli|lor|ke[çc]i|koyun|ezine/i,
      },
    ],
    excludeRe: /dilimli|s[üu]zme|lor/i,
    unitKind: 'g',
    targetQty: 500,
    minPrice: 30,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_mis_yogurt_1500g',
    categoryKey: 'sok_market',
    re: /mis.*yo[ğg]urt.*yar[ıi]m\s+ya[ğg]l[ıi].*(?<![\d.,])(?:1500\s*g|1[.,]5\s*kg)\b/i,
    fallbackRes: [
      /mis.*yo[ğg]urt.*(?<![\d.,])(?:1500\s*g|1[.,]5\s*kg|2000\s*g|2\s*kg|1000\s*g|1\s*kg)\b/i,
    ],
    excludeRe: /s[üu]zme|tava/i,
    unitKind: 'g',
    targetQty: 1500,
    minPrice: 25,
    maxPrice: 1_200,
  },
  {
    itemId: 'sok_uno_tost_ekmegi_550g',
    categoryKey: 'sok_market',
    re: /uno.*anadolu.*tost\s+ekme[ğg]i.*(?<![\d.,])550\s*g\b/i,
    fallbackRes: [/uno.*tost\s+ekme[ğg]i.*(?<![\d.,])(?:450|500|550|600|670)\s*g\b/i],
    unitKind: 'g',
    targetQty: 550,
    minPrice: 15,
    maxPrice: 800,
  },
  {
    itemId: 'sok_pilic_bonfile_kg',
    categoryKey: 'sok_market',
    re: /gedik.*pili[çc]\s+bonfile.*kg\b/i,
    fallbackRes: [/(?:pili[çc]|tavuk)\s+(?:g[öo][ğg][üu]s\s+)?bonfile.*kg\b/i],
    excludeRe: /soslu|marine|[şs]initzel/i,
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 80,
    maxPrice: 3_500,
  },
  {
    itemId: 'sok_domates_kg',
    categoryKey: 'sok_market',
    re: /^domates\s+(?:1\s*)?kg$/i,
    fallbackRes: [
      {
        re: /^(?:salk[ıi]m\s+)?domates(?:\s+(?:salk[ıi]m|tarla|sera))?\s+(?:1\s*)?kg$/i,
        excludeRe: /sal[çc]a|kurutulmu[şs]|[çc]eri|kokteyl|pembe|sos|p[üu]re|tur[şs]u/i,
      },
    ],
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 10,
    maxPrice: 1_000,
  },
  {
    itemId: 'sok_patates_kg',
    categoryKey: 'sok_market',
    re: /^patates\s+(?:1\s*)?kg$/i,
    unitKind: 'g',
    targetQty: 1000,
    minPrice: 5,
    maxPrice: 600,
  },
  {
    itemId: 'sok_su_5l',
    categoryKey: 'sok_market',
    re: /saka.*su.*(?<![\d.,])5\s*(?:l|lt|litre)\b/i,
    fallbackRes: [/su.*(?<![\d.,])5\s*(?:l|lt|litre)\b/i],
    excludeRe: /maden|soda|meyveli|aromali|bebek/i,
    unitKind: 'ml',
    targetQty: 5000,
    minPrice: 10,
    maxPrice: 500,
  },
  {
    itemId: 'sok_elidor_sampuan_400ml',
    categoryKey: 'kisisel_bakim_temizlik',
    re: /elidor.*an[ıi]nda\s+onar[ıi]c[ıi].*[şs]ampuan.*(?<![\d.,])400\s*ml\b/i,
    fallbackRes: [/elidor.*[şs]ampuan.*(?<![\d.,])(?:350|400|450|500)\s*ml\b/i],
    unitKind: 'ml',
    targetQty: 400,
    minPrice: 40,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_colgate_dis_macunu_75ml',
    categoryKey: 'kisisel_bakim_temizlik',
    re: /colgate.*[üu][çc]l[üu]\s+etki.*di[şs]\s+macunu.*(?<![\d.,])75\s*ml\b/i,
    fallbackRes: [/colgate.*di[şs]\s+macunu.*(?<![\d.,])(?:75|100)\s*ml\b/i],
    unitKind: 'ml',
    targetQty: 75,
    minPrice: 20,
    maxPrice: 800,
  },
  {
    itemId: 'sok_confort_tuvalet_kagidi_16li',
    categoryKey: 'kisisel_bakim_temizlik',
    re: /confort.*tuvalet\s+ka[ğg][ıi]d[ıi].*(?<!\d)16(?!\d)/i,
    fallbackRes: [/confort.*tuvalet\s+ka[ğg][ıi]d[ıi].*(?<!\d)(?:12|16|24|32)(?!\d)/i],
    excludeRe: /geri\s+d[öo]n[üu][şs][üu]m/i,
    unitKind: 'adet',
    targetQty: 16,
    minPrice: 40,
    maxPrice: 1_500,
  },
  {
    itemId: 'sok_mintax_camasir_deterjani_1690ml',
    categoryKey: 'kisisel_bakim_temizlik',
    re: /mintax.*s[ıi]v[ıi]\s+[çc]ama[şs][ıi]r\s+deterjan[ıi].*(?<![\d.,])1690\s*ml\b/i,
    fallbackRes: [/mintax.*s[ıi]v[ıi]\s+[çc]ama[şs][ıi]r\s+deterjan[ıi].*(?<![\d.,])(?:1500|1690|2000|2600|2730)\s*ml\b/i],
    unitKind: 'ml',
    targetQty: 1690,
    minPrice: 40,
    maxPrice: 1_500,
  },
];

/**
 * Beytepe multi-market median food basket specs queried via TÜBİTAK `marketfiyati.org.tr`
 * across nearby Beytepe/Çankaya chains (ŞOK, Migros, A101, BİM, CarrefourSA, Tarım Kredi).
 * Every item records unit-normalized median prices (`TRY/L`, `TRY/kg`, `TRY/adet`) so
 * pack-size drift (shrinkflation) and single-chain stockouts are automatically neutralized.
 */
export const MARKETFIYATI_BASKET_SPECS = [
  {
    itemId: 'mf_beytepe_aycicek_yagi_lt',
    query: 'ayçiçek yağı 1 lt',
    unit: 'TRY/L',
    expectedUnitRe: /₺\/lt|\/l\b/i,
    titleRe: /ay[çc]i[çc]ek\s+ya[ğg][ıi]/i,
    excludeRe: /zeytinya|m[ıi]s[ıi]r|sprey|kanola|f[ıi]nd[ıi]k/i,
    minPrice: 30,
    maxPrice: 1_000,
  },
  {
    itemId: 'mf_beytepe_sut_lt',
    query: 'uht süt 1 lt',
    unit: 'TRY/L',
    expectedUnitRe: /₺\/lt|\/l\b/i,
    titleRe: /s[üu]t/i,
    excludeRe: /badem|yulaf|soya|hindistan|kakaolu|muzlu|[çc]ilekli|laktozsuz|devam|bebek|protein|ke[çc]i|manda/i,
    minPrice: 15,
    maxPrice: 500,
  },
  {
    itemId: 'mf_beytepe_makarna_kg',
    query: 'makarna 500 gr',
    unit: 'TRY/kg',
    expectedUnitRe: /₺\/kg/i,
    titleRe: /makarna|spagetti|burgu|kelebek|fiyonk|boncuk/i,
    excludeRe: /sos|mac&cheese|haz[ıi]r|noodle|glutensiz|organik|lazanya|mant[ıi]/i,
    minPrice: 15,
    maxPrice: 600,
  },
  {
    itemId: 'mf_beytepe_bulgur_kg',
    query: 'pilavlık bulgur 1 kg',
    unit: 'TRY/kg',
    expectedUnitRe: /₺\/kg/i,
    titleRe: /pilavl[ıi]k\s+bulgur/i,
    excludeRe: /organik|siyez|firik|esmer/i,
    minPrice: 15,
    maxPrice: 600,
  },
  {
    itemId: 'mf_beytepe_pirinc_kg',
    query: 'osmancık pirinç 1 kg',
    unit: 'TRY/kg',
    expectedUnitRe: /₺\/kg/i,
    titleRe: /osmanc[ıi]k.*pirin[çc]|pirin[çc].*osmanc[ıi]k/i,
    excludeRe: /organik|esmer|basmati|yasemin/i,
    minPrice: 20,
    maxPrice: 1_000,
  },
  {
    itemId: 'mf_beytepe_kirmizi_mercimek_kg',
    query: 'kırmızı mercimek 1 kg',
    unit: 'TRY/kg',
    expectedUnitRe: /₺\/kg/i,
    titleRe: /k[ıi]rm[ıi]z[ıi]\s+mercimek/i,
    excludeRe: /organik|haz[ıi]r|[çc]orba/i,
    minPrice: 15,
    maxPrice: 800,
  },
  {
    itemId: 'mf_beytepe_yumurta_adet',
    query: 'yumurta 15',
    unit: 'TRY/adet',
    expectedUnitRe: /₺\/ad/i,
    titleRe: /yumurta/i,
    excludeRe: /organik|gezen|serbest|b[ıi]ld[ıi]rc[ıi]n|s[üu]rpriz|[çc]ikolata|eri[şs]te|makarna/i,
    minPrice: 1.5,
    maxPrice: 60,
  },
  {
    itemId: 'mf_beytepe_beyaz_peynir_kg',
    query: 'tam yağlı beyaz peynir 500 gr',
    unit: 'TRY/kg',
    expectedUnitRe: /₺\/kg/i,
    titleRe: /beyaz\s+peynir/i,
    excludeRe: /ke[çc]i|koyun|tulum|lor|krem|ezine|organik|dilimli/i,
    minPrice: 80,
    maxPrice: 3_000,
  },
  {
    itemId: 'mf_beytepe_yogurt_kg',
    query: 'yoğurt 1500 gr',
    unit: 'TRY/kg',
    expectedUnitRe: /₺\/kg/i,
    titleRe: /yo[ğg]urt/i,
    excludeRe: /s[üu]zme|meyveli|probiyotik|laktozsuz|manda|ke[çc]i|organik|tava|protein/i,
    minPrice: 20,
    maxPrice: 800,
  },
  {
    itemId: 'mf_beytepe_pilic_bonfile_kg',
    query: 'piliç bonfile',
    unit: 'TRY/kg',
    expectedUnitRe: /₺\/kg/i,
    titleRe: /(?:pili[çc]|tavuk).*bonfile/i,
    excludeRe: /soslu|marine|[şs]initzel|nugget|pane|d[öo]ner/i,
    minPrice: 80,
    maxPrice: 3_500,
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
