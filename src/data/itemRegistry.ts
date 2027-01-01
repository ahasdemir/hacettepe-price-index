import pricesJson from '../../data/prices.json';
import webtufeJson from '../../data/webtufe_and_weights.json';
import type { ConfidenceLevel, GroupId, PriceObservation, TrackedItem } from '../types';
import {
  getLatestWebTufeAlctobSubgroupsMonthly,
  getLatestWebTufeApparelSubgroupsMonthly,
  isConfidenceLevel,
  parsePricesDataset,
  parseWebTufeDataset,
  type PricesDataset,
  type RawPriceItem,
  type WebTufeDataset,
  type WebTufeMonthlySubgroup,
} from './schemas';

export type InterpolationMode = 'webtufe_food' | 'log_linear';

export interface ItemDefinition {
  id: string;
  groupId: GroupId;
  name: string;
  shortName: string;
  unit: string;
  sourceLabel: string;
  dataOrigin: TrackedItem['dataOrigin'];
  intraGroupWeight: number;
  inIndex: boolean;
  chainFromPeriod?: string;
  chainWeight?: number;
  weightsByYear?: Record<number, number>;
  seriesMode: TrackedItem['seriesMode'];
  /** Gap-bridging method for `interpolated_chain` items: supermarket food uses Web TÜFE food chain; campus cafes use service-appropriate log-linear interpolation without food coupling */
  interpolationMode?: InterpolationMode;
  confidence: ConfidenceLevel;
  observations: PriceObservation[];
}

export interface WebTufeChainIndices {
  food: Record<string, number>;
  /** Complementary Web TÜFE food chain with overlapping ŞOK subcategories subtracted to avoid double-counting */
  foodComplementary?: Record<string, number>;
  apparel: Record<string, number>;
  comms: Record<string, number>;
  alctob: Record<string, number>;
}

interface RawItemSpec {
  categoryKey: string;
  rawId: string;
  groupId: GroupId;
  shortName: string;
  unit?: string;
  sourceLabel: string;
  dataOrigin: TrackedItem['dataOrigin'];
  intraGroupWeight: number;
  inIndex: boolean;
  chainFromPeriod?: string;
  chainWeight?: number;
  weightsByYear?: Record<number, number>;
  seriesMode: TrackedItem['seriesMode'];
  interpolationMode?: InterpolationMode;
  confidence?: ConfidenceLevel;
  name?: string;
}

const WEBTUFE_SUBGROUP_SLUGS: Record<string, string> = {
  'Kadın ve kız çocuk giysileri': 'kadin_kiz_cocuk_giysileri',
  'Erkek ve erkek çocuk giysileri': 'erkek_erkek_cocuk_giysileri',
  'Erkek ayakkabıları': 'erkek_ayakkabilari',
  'Kadın ayakkabıları': 'kadin_ayakkabilari',
  'Diğer giyim eşyaları': 'diger_giyim_esyalari',
  Sigaralar: 'sigaralar',
  'İçkiler ve likörler': 'ickiler_ve_likorler',
  Biralar: 'biralar',
  'Şarap, üzümden': 'sarap_uzumden',
};

function slugifyTr(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

export function mapObservations(
  raw: ReadonlyArray<{
    date: string;
    price: number;
    period?: string;
    price_min?: number;
    price_max?: number;
    confidence: unknown;
    source?: string;
    note?: string;
  }>
): PriceObservation[] {
  return [...raw]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((o) => {
      if (!isConfidenceLevel(o.confidence)) {
        throw new Error(
          `Invalid observation confidence "${String(o.confidence)}" on ${o.date}`
        );
      }
      return {
        date: o.date,
        price: o.price,
        period: o.period,
        priceMin: o.price_min,
        priceMax: o.price_max,
        confidence: o.confidence,
        source: o.source,
        note: o.note,
      };
    });
}

export function findRawItem(
  pricesDataset: PricesDataset,
  categoryKey: string,
  itemId: string
): RawPriceItem {
  const found = pricesDataset.categories[categoryKey]?.items?.find((i) => i.id === itemId);
  if (!found) {
    throw new Error(`Missing dataset item: ${categoryKey}.${itemId}`);
  }
  return found;
}

function resolveRawSpec(spec: RawItemSpec, pricesDataset: PricesDataset): ItemDefinition {
  const raw = findRawItem(pricesDataset, spec.categoryKey, spec.rawId);
  const observations = mapObservations(raw.observations);
  // Observation-first confidence so latest community_reported / press_reported readings
  // are never masked by a static verified override in the registry.
  const dominantConfidence =
    observations[observations.length - 1]?.confidence ?? spec.confidence ?? 'verified';

  return {
    id: raw.id,
    groupId: spec.groupId,
    name: spec.name ?? raw.name,
    shortName: spec.shortName,
    unit: spec.unit ?? raw.unit ?? 'TRY',
    sourceLabel: spec.sourceLabel,
    dataOrigin: spec.dataOrigin,
    intraGroupWeight: spec.intraGroupWeight,
    inIndex: spec.inIndex,
    ...(spec.chainFromPeriod ? { chainFromPeriod: spec.chainFromPeriod } : {}),
    ...(typeof spec.chainWeight === "number" ? { chainWeight: spec.chainWeight } : {}),
    ...(spec.weightsByYear ? { weightsByYear: { ...spec.weightsByYear } } : {}),
    seriesMode: spec.seriesMode,
    ...(spec.interpolationMode ? { interpolationMode: spec.interpolationMode } : {}),
    confidence: dominantConfidence,
    observations,
  };
}

function buildWebTufeSubgroupObservations(subgroup: WebTufeMonthlySubgroup): PriceObservation[] {
  const monthly = [...(subgroup.monthly ?? [])].sort((a, b) => a.period.localeCompare(b.period));
  let level = 100;
  return monthly.map((row, index) => {
    if (index > 0) {
      level *= 1 + row.mom / 100;
    }
    return {
      date: `${row.period}-24`,
      price: Number(level.toFixed(2)),
      confidence: 'webtufe' as ConfidenceLevel,
      source: 'webtufe.com',
      note: `Web TÜFE alt grup aylık %${row.mom.toFixed(2)}`,
    };
  });
}

function buildWebTufeSubgroupDefinitions(config: {
  subgroups: WebTufeMonthlySubgroup[];
  groupId: GroupId;
  idPrefix: string;
  namePrefix: string;
  shortNamePrefix: string;
  sourceLabel: string;
}): ItemDefinition[] {
  return config.subgroups
    .filter(
      (s) => s && typeof s.name === 'string' && Array.isArray(s.monthly) && s.monthly.length >= 2
    )
    .map((subgroup) => {
      const slug = WEBTUFE_SUBGROUP_SLUGS[subgroup.name] ?? slugifyTr(subgroup.name);
      const observations = buildWebTufeSubgroupObservations(subgroup);
      const latestMomentum = subgroup.monthly[subgroup.monthly.length - 1]?.mom;
      const firstPeriod = [...subgroup.monthly].sort((a, b) => a.period.localeCompare(b.period))[0]
        ?.period;

      return {
        id: `${config.idPrefix}${slug}`,
        groupId: config.groupId,
        name: `${config.namePrefix} · ${subgroup.name}`,
        shortName: `${config.shortNamePrefix} — ${subgroup.name}`,
        unit: firstPeriod ? `Endeks (${firstPeriod}=100)` : 'Endeks (Baz=100)',
        sourceLabel: config.sourceLabel,
        dataOrigin: 'webtufe',
        intraGroupWeight: 0,
        inIndex: false,
        seriesMode: 'step',
        confidence: 'webtufe',
        observations: observations.map((obs, idx) =>
          idx === observations.length - 1 && typeof latestMomentum === 'number'
            ? {
                ...obs,
                note: `${obs.note} · Yıllık %${subgroup.yoy.toFixed(2)} · Ağırlık %${subgroup.weight.toFixed(2)}`,
              }
            : obs
        ),
      };
    });
}

/**
 * Declarative catalog of all price-observed series mapped from `data/prices.json`
 * into the 9 covered COICOP-2018 expenditure groups.
 */
const RAW_ITEM_SPECS: RawItemSpec[] = [
  // =========================================================================
  // 01 · GIDA VE ALKOLSÜZ İÇECEKLER (Hacettepe ŞOK öncelikli + Web TÜFE Gıda)
  // =========================================================================
  {
    categoryKey: 'sok_market',
    rawId: 'sok_evin_aycicek_1l',
    groupId: 'gida',
    shortName: 'Evin Ayçiçek Yağı 1 L (ŞOK)',
    unit: '₺/L',
    sourceLabel: 'Beytepe ŞOK / Katalog Arşivi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 2,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_evin_aycicek_5l',
    groupId: 'gida',
    shortName: 'Evin Ayçiçek Yağı 5 L (ŞOK)',
    unit: '₺/5L',
    sourceLabel: 'Beytepe ŞOK / Katalog & Basın Arşivi (2023–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_deren_harman_cay_1kg',
    groupId: 'gida',
    shortName: 'Deren Harman Çay 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Beytepe ŞOK / okatalog (2024–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 2,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_deren_rize_cay_1kg',
    groupId: 'gida',
    shortName: 'Deren Rize Çay 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Beytepe ŞOK / okatalog (2024–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 3,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_piyale_makarna_500g',
    groupId: 'gida',
    shortName: 'Piyale Makarna 500 g (ŞOK)',
    unit: '₺/paket',
    sourceLabel: 'Beytepe ŞOK / okatalog & akakçe (2023–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 8,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_anadolu_pilavlik_bulgur_1kg',
    groupId: 'gida',
    shortName: 'Anadolu Mutfağı Bulgur 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Beytepe ŞOK / okatalog & akakçe (2023–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 7,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_mis_bakraclik_sut_1l',
    groupId: 'gida',
    shortName: 'Mis Bakraçlık Tam Yağlı Süt 1 L (ŞOK)',
    unit: '₺/L',
    sourceLabel: 'Beytepe ŞOK / okatalog (2025–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 7,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_yumurta_30_m',
    groupId: 'gida',
    shortName: "Anadolu Çiftliği 30'lu M Yumurta (ŞOK)",
    unit: '₺/koli',
    sourceLabel: 'Beytepe ŞOK / Katalog & Basın Arşivi (2023–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 5,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_yumurta_15_l',
    groupId: 'gida',
    shortName: "Anadolu Çiftliği 15'li Yumurta (ŞOK)",
    unit: '₺/koli',
    sourceLabel: 'Beytepe ŞOK / akakçe',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 2,
    inIndex: true,
    seriesMode: 'interpolated_chain',
    confidence: 'catalog_archive',
  },
  // Supplementary ŞOK items (displayed in Basket Explorer once >= 2 dated observations)
  {
    categoryKey: 'sok_market',
    rawId: 'sok_mis_uht_yarim_yagli_sut_1l',
    groupId: 'gida',
    shortName: 'Mis UHT Yarım Yağlı Süt 1 L (ŞOK)',
    unit: '₺/L',
    sourceLabel: 'Beytepe ŞOK / okatalog (2025–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'interpolated_chain',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_mis_uht_tam_yagli_sut_1l',
    groupId: 'gida',
    shortName: 'Mis UHT Tam Yağlı Süt (%3.1) 1 L (ŞOK)',
    unit: '₺/L',
    sourceLabel: 'Beytepe ŞOK / okatalog (2024–26)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'interpolated_chain',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_anadolu_osmancik_pirinc_1kg',
    groupId: 'gida',
    shortName: 'Anadolu Mutfağı Osmancık Pirinç 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 3,
    weightsByYear: { 2025: 0, 2027: 3 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_anadolu_kirmizi_mercimek_1kg',
    groupId: 'gida',
    shortName: 'Anadolu Mutfağı Kırmızı Mercimek 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 2,
    weightsByYear: { 2025: 0, 2027: 2 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_mis_beyaz_peynir_500g',
    groupId: 'gida',
    shortName: 'Mis Tam Yağlı Beyaz Peynir 500 g (ŞOK)',
    unit: '₺/500g',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 4,
    weightsByYear: { 2025: 0, 2027: 4 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_mis_yogurt_1500g',
    groupId: 'gida',
    shortName: 'Mis Yarım Yağlı Yoğurt 1500 g (ŞOK)',
    unit: '₺/1.5kg',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 3,
    weightsByYear: { 2025: 0, 2027: 3 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_uno_tost_ekmegi_550g',
    groupId: 'gida',
    shortName: 'Uno Anadolu Tost Ekmeği 550 g (ŞOK)',
    unit: '₺/550g',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 3,
    weightsByYear: { 2025: 0, 2027: 3 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_pilic_bonfile_kg',
    groupId: 'gida',
    shortName: 'Gedik Piliç Bonfile 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 4,
    weightsByYear: { 2025: 0, 2027: 4 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_domates_kg',
    groupId: 'gida',
    shortName: 'Domates 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 2,
    weightsByYear: { 2025: 0, 2027: 2 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_patates_kg',
    groupId: 'gida',
    shortName: 'Patates 1 kg (ŞOK)',
    unit: '₺/kg',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 2,
    weightsByYear: { 2025: 0, 2027: 2 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'sok_market',
    rawId: 'sok_su_5l',
    groupId: 'gida',
    shortName: 'Saka Su 5 L (ŞOK)',
    unit: '₺/5L',
    sourceLabel: 'Cepte Şok · Otomatik Takip',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 2,
    weightsByYear: { 2025: 0, 2027: 2 },
    seriesMode: 'snapshot_only',
  },

  // =========================================================================
  // 02 · ULAŞTIRMA (EGO, Dolmuş, TCDD YHT & AŞTİ Şehirlerarası, Araç Pulu & Otopark)
  // =========================================================================
  {
    categoryKey: 'ankara_ego',
    rawId: 'ego_ogrenci_abonman',
    groupId: 'ulastirma',
    shortName: 'EGO Aylık Sınırsız Öğrenci Abonmanı',
    unit: '₺/ay',
    sourceLabel: 'ABB / EGO / UKOME',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 33,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_ego',
    rawId: 'ego_ogrenci_tek_binis',
    groupId: 'ulastirma',
    shortName: 'EGO Öğrenci Tek Biniş (Otobüs/Metro)',
    unit: '₺/biniş',
    sourceLabel: 'ABB / EGO / UKOME',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 17,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_dolmus',
    rawId: 'dolmus_ogrenci',
    groupId: 'ulastirma',
    shortName: 'Ankara Dolmuş Öğrenci Tarifesi',
    unit: '₺/biniş',
    sourceLabel: 'Ankara Minibüsçüler Odası',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 13,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_dolmus',
    rawId: 'dolmus_kisa_mesafe',
    groupId: 'ulastirma',
    shortName: 'Ankara Dolmuş Kısa Mesafe (İndi-Bindi)',
    unit: '₺/biniş',
    sourceLabel: 'Ankara Minibüsçüler Odası',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 8,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_ego',
    rawId: 'ego_tam_tek_binis',
    groupId: 'ulastirma',
    shortName: 'EGO Tam Tek Biniş',
    unit: '₺/biniş',
    sourceLabel: 'ABB / EGO / UKOME',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'sehirlerarasi_ulasim',
    rawId: 'tcdd_yht_ankara_istanbul',
    groupId: 'ulastirma',
    shortName: 'TCDD YHT Ankara–İstanbul Ekonomi Bilet',
    unit: '₺/bilet',
    sourceLabel: 'TCDD Taşımacılık Resmi (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 10,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'verified',
  },
  {
    categoryKey: 'sehirlerarasi_ulasim',
    rawId: 'asti_ankara_istanbul_otobus',
    groupId: 'ulastirma',
    shortName: 'AŞTİ Ankara–İstanbul Otobüs Bileti',
    unit: '₺/bilet',
    sourceLabel: 'AŞTİ Resmi Rayiç & Piyasa (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 7,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'press_reported',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_tasit_tanitim_pulu_ogrenci',
    groupId: 'ulastirma',
    shortName: 'Hacettepe Öğrenci Taşıt Tanıtım Pulu (Sticker)',
    unit: '₺/yıl',
    sourceLabel: 'Hacettepe Koruma & Güvenlik',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_sihhiye_otopark_ogrenci',
    groupId: 'ulastirma',
    shortName: 'Sıhhiye 5 Nolu Otopark Öğrenci Aboneliği',
    unit: '₺/yıl',
    sourceLabel: 'Hacettepe SKSDB',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_dolmus',
    rawId: 'dolmus_uzun_mesafe',
    groupId: 'ulastirma',
    shortName: 'Ankara Dolmuş Uzun Mesafe',
    unit: '₺/biniş',
    sourceLabel: 'Ankara Minibüsçüler Odası',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },

  // =========================================================================
  // 03 · KONUT VE BARINMA (HÜ Yurt, KYK, BETAM Kira, EPDK Elektrik, Başkentgaz & ASKİ Su)
  // =========================================================================
  {
    categoryKey: 'hacettepe_yurtlar',
    rawId: 'hu_yurt_4k_standart',
    groupId: 'barinma',
    shortName: 'Beytepe & Sıhhiye Yurtları (4 Kişilik, 18 m²)',
    unit: '₺/ay',
    sourceLabel: 'Hacettepe SKSDB Resmi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 13,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_yurtlar',
    rawId: 'hu_beytepe_oe_2k_14m2',
    groupId: 'barinma',
    shortName: 'Beytepe Öğrenci Evleri (2K, A–J Blok)',
    unit: '₺/ay',
    sourceLabel: 'Hacettepe SKSDB Resmi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 7,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_yurtlar',
    rawId: 'hu_beytepe_oe_2k_19m2',
    groupId: 'barinma',
    shortName: 'Beytepe Öğrenci Evleri (2K, K–L–N Blok)',
    unit: '₺/ay',
    sourceLabel: 'Hacettepe SKSDB Resmi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 5,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_yurtlar',
    rawId: 'hu_beytepe_oe_1k_studyo',
    groupId: 'barinma',
    shortName: 'Beytepe Öğrenci Evleri (1K Stüdyo 1+1)',
    unit: '₺/ay',
    sourceLabel: 'Hacettepe SKSDB Resmi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 3,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_yurtlar',
    rawId: 'hu_sihhiye_oe_2k',
    groupId: 'barinma',
    shortName: 'Sıhhiye Öğrenci Evleri (2 Kişilik)',
    unit: '₺/ay',
    sourceLabel: 'Hacettepe SKSDB Resmi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_konukevleri',
    rawId: 'hu_konukevi1_tek_standart',
    groupId: 'barinma',
    shortName: 'Sıhhiye Konukevi-1 (Standart Tek)',
    unit: '₺/ay',
    sourceLabel: 'Hacettepe SKSDB Resmi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 2,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'genel_kyk',
    rawId: 'kyk_tip_6',
    groupId: 'barinma',
    shortName: 'KYK Tip 6 (Beytepe Alev Alatlı & Emine Şerife)',
    unit: '₺/ay',
    sourceLabel: 'GSB / KYGM',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 9,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'genel_kyk',
    rawId: 'kyk_tip_1',
    groupId: 'barinma',
    shortName: 'Genel KYK Tip 1 (Taban Tarife)',
    unit: '₺/ay',
    sourceLabel: 'GSB / KYGM',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 3,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'genel_kyk',
    rawId: 'kyk_tip_4',
    groupId: 'barinma',
    shortName: 'Genel KYK Tip 4 (Orta Segment)',
    unit: '₺/ay',
    sourceLabel: 'GSB / KYGM',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'betam_ankara_kira_m2',
    groupId: 'barinma',
    shortName: 'Ankara Kiralık Konut İlan Fiyatı (BETAM Sahibindex · Yeni Sözleşme)',
    unit: '₺/m²',
    sourceLabel: 'BETAM / sahibinden.com (İlan Piyasası)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 32,
    weightsByYear: { 2025: 32, 2027: 22 },
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_enerji_faturalar',
    rawId: 'epdk_elektrik_mesken_dusuk',
    groupId: 'barinma',
    shortName: 'EPDK Mesken Elektrik (Düşük Kademe, Vergiler Dahil)',
    unit: '₺/kWh',
    sourceLabel: 'EPDK Resmi Tarife (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 5,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_enerji_faturalar',
    rawId: 'baskentgaz_ankara_dogalgaz_m3',
    groupId: 'barinma',
    shortName: 'Başkentgaz Ankara Konut Doğalgaz (Kademe-1)',
    unit: '₺/m³',
    sourceLabel: 'Başkentgaz Resmi Tarife (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 5,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_enerji_faturalar',
    rawId: 'aski_ankara_su_mesken_k1',
    groupId: 'barinma',
    shortName: 'ASKİ Ankara Mesken Su + Atıksu (1. Kademe)',
    unit: '₺/m³',
    sourceLabel: 'ABB / ASKİ Resmi Tarife (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 2,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'verified',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'endeksa_cankaya_kira_m2',
    groupId: 'barinma',
    shortName: 'Çankaya Kiralık Konut (Beytepe–Yaşamkent–Çayyolu–Koru)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa (2023–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 6,
    weightsByYear: { 2025: 0, 2027: 6 },
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'endeksa_etimesgut_kira_m2',
    groupId: 'barinma',
    shortName: 'Etimesgut Kiralık Konut (Yapracık–Atayurt Aksı)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa (2023–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 4,
    weightsByYear: { 2025: 0, 2027: 4 },
    seriesMode: 'step',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'kira_yasamkent_m2',
    groupId: 'barinma',
    shortName: 'Yaşamkent Kiralık (Çankaya)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa / Emlakjet',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'kira_konutkent_m2',
    groupId: 'barinma',
    shortName: 'Konutkent Kiralık (Çankaya)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa / Emlakjet',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'kira_koru_m2',
    groupId: 'barinma',
    shortName: 'Koru Kiralık (Çankaya)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa / Emlakjet',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'kira_cayyolu_m2',
    groupId: 'barinma',
    shortName: 'Çayyolu Kiralık (Çankaya)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa / Emlakjet',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'kira_beytepe_m2',
    groupId: 'barinma',
    shortName: 'Beytepe Kiralık (Çankaya)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa / Emlakjet',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'kira_bilkent_universiteler_m2',
    groupId: 'barinma',
    shortName: 'Bilkent / Üniversiteler Kiralık (Çankaya)',
    unit: '₺/m²',
    sourceLabel: 'Endeksa / Emlakjet',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'ankara_ogrenci_kira_bolgeleri',
    rawId: 'kira_yapracik_atayurt_m2',
    groupId: 'barinma',
    shortName: 'Yapracık & Atayurt TOKİ Kiralık (Etimesgut)',
    unit: '₺/m²',
    sourceLabel: 'Emlakjet / Hepsiemlak',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_ozel_yurtlar',
    rawId: 'atatepe_2k_yillik',
    groupId: 'barinma',
    shortName: 'Atatepe Özel Kampüs Yurdu (2 Kişilik Taksitli)',
    unit: '₺/ay',
    sourceLabel: 'r/Hacettepe (2024–2026 Arşivi)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 6,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'kampus_ozel_yurtlar',
    rawId: 'atatepe_1k_aylik',
    groupId: 'barinma',
    shortName: 'Atatepe Yurdu (1 Kişilik Taksitli)',
    unit: '₺/ay',
    sourceLabel: 'r/Hacettepe',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_ozel_yurtlar',
    rawId: 'atatepe_3k_aylik',
    groupId: 'barinma',
    shortName: 'Atatepe Yurdu (3 Kişilik, 2024-25)',
    unit: '₺/ay',
    sourceLabel: 'r/Hacettepe (Eyl 2024 Teyitli)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_ozel_yurtlar',
    rawId: 'parlar_2k_aylik',
    groupId: 'barinma',
    shortName: 'Parlar Kız Öğrenci Evi (2 Kişilik)',
    unit: '₺/ay',
    sourceLabel: 'r/Hacettepe',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_ozel_yurtlar',
    rawId: 'parlar_1k_aylik',
    groupId: 'barinma',
    shortName: 'Parlar Kız Öğrenci Evi (1 Kişilik)',
    unit: '₺/ay',
    sourceLabel: 'r/Hacettepe',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },

  // =========================================================================
  // 04 · YEMEKHANE, LOKANTA VE KAFE (HÜ Yemekhane 1. öncelik + Kantin + BAM/City)
  // =========================================================================
  {
    categoryKey: 'hacettepe_yemekhane',
    rawId: 'hu_yemekhane_ogun_ogrenci',
    groupId: 'yemekhane_kafe',
    shortName: 'Hacettepe Yemekhane (Rezervasyonlu Öğün)',
    unit: '₺/öğün',
    sourceLabel: 'Hacettepe SKSDB & r/Hacettepe',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 40,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_yemekhane',
    rawId: 'hu_yemekhane_ogun_rezervasyonsuz',
    groupId: 'yemekhane_kafe',
    shortName: 'Hacettepe Yemekhane (Rezervasyonsuz Öğün)',
    unit: '₺/öğün',
    sourceLabel: 'Hacettepe SKSDB & r/Hacettepe',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 15,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_yemekhane',
    rawId: 'hu_yemekhane_kahvalti_ogrenci',
    groupId: 'yemekhane_kafe',
    shortName: 'Hacettepe Yemekhane (Öğrenci Kahvaltı)',
    unit: '₺/öğün',
    sourceLabel: 'Hacettepe SKSDB',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 10,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'kampus_kantin_ve_otomat',
    rawId: 'kantin_cay',
    groupId: 'yemekhane_kafe',
    shortName: 'Fakülte Kantini (Bardak Çay)',
    unit: '₺/adet',
    sourceLabel: 'Kampüs Gözlemi (Tahmini)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 7,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'kampus_kantin_ve_otomat',
    rawId: 'kantin_tost',
    groupId: 'yemekhane_kafe',
    shortName: 'Fakülte Kantini (Kaşarlı/Karışık Tost)',
    unit: '₺/adet',
    sourceLabel: 'Kampüs Gözlemi (Tahmini)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 8,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'kampus_kafe_zincir',
    rawId: 'coffeelab_filtre_kahve',
    groupId: 'yemekhane_kafe',
    shortName: 'CoffeeLAB Hacettepe (Filtre Kahve)',
    unit: '₺/adet',
    sourceLabel: 'Yemeksepeti / Menü Arşivi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 10,
    weightsByYear: { 2025: 10, 2027: 4 },
    inIndex: true,
    seriesMode: 'interpolated_chain',
    interpolationMode: 'log_linear',
  },
  {
    categoryKey: 'kampus_kafe_zincir',
    rawId: 'coffy_filtre_kahve',
    groupId: 'yemekhane_kafe',
    shortName: 'Coffy Hacettepe BAM (Filtre Kahve)',
    unit: '₺/adet',
    sourceLabel: 'Coffy / Yemeksepeti',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 10,
    weightsByYear: { 2025: 10, 2027: 4 },
    inIndex: true,
    seriesMode: 'interpolated_chain',
    interpolationMode: 'log_linear',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'parlar_cati_acik_bufe_yemek',
    groupId: 'yemekhane_kafe',
    shortName: 'Çatı Açık Büfe — Parlar (100 g Yemek)',
    unit: '₺/100g',
    sourceLabel: 'caticafe.com · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 3,
    weightsByYear: { 2025: 0, 2027: 3 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'pilavita_tavuklu_pilav',
    groupId: 'yemekhane_kafe',
    shortName: 'Pilavita City Center (Tavuklu Pilav)',
    unit: '₺/porsiyon',
    sourceLabel: 'qrdos.tr / Yemeksepeti',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'queens_burger_classic_menu',
    groupId: 'yemekhane_kafe',
    shortName: "Queen's Burger BAM (Classic Menü)",
    unit: '₺/menü',
    sourceLabel: 'Yemeksepeti / TGO',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_ev_yemegi_kg',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Ev Yemekleri / Açık Büfe (Kiloluk)',
    unit: '₺/kg',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 3,
    weightsByYear: { 2025: 0, 2027: 3 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_meze_kg',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Meze & Zeytinyağlı (Kiloluk)',
    unit: '₺/kg',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_izgara_tavuk_kg',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Izgara Tavuk Göğüs (Kiloluk)',
    unit: '₺/kg',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_pilav_ustu_tavuk',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Pilav Üstü Tavuk',
    unit: '₺/tabak',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 2,
    weightsByYear: { 2025: 0, 2027: 2 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_crossfit_menu',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Hacettepe Crossfit Menü',
    unit: '₺/menü',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_hamburger',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Atatepe Hamburger',
    unit: '₺/porsiyon',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_margarita_pizza',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Margarita Pizza',
    unit: '₺/adet',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_kasarli_tost',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Kaşarlı Tost',
    unit: '₺/adet',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 2,
    weightsByYear: { 2025: 0, 2027: 2 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kampus_yeme_icme',
    rawId: 'atatepe_costa_filtre_kahve',
    groupId: 'yemekhane_kafe',
    shortName: 'Atatepe Cafe — Costa Filtre Kahve',
    unit: '₺/fincan',
    sourceLabel: 'FineDine QR Menü · Otomatik Cron',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 2,
    weightsByYear: { 2025: 0, 2027: 2 },
    seriesMode: 'snapshot_only',
  },

  // =========================================================================
  // 06 · SPOR, DİNLENCE VE KÜLTÜR (Hacettepe Atletik + Tiyatro, Sinema, MüzeKart)
  // =========================================================================
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_havuz_12ay',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Havuz 12 Aylık (Öğrenci)',
    unit: '₺/yıl',
    sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 16,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_havuz_3ay',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Havuz 3 Aylık (Öğrenci)',
    unit: '₺/3ay',
    sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 10,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_havuz_gunluk',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Havuz Günübirlik',
    unit: '₺/giriş',
    sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 8,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_fitness_12ay',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Fitness 12 Aylık (Öğrenci)',
    unit: '₺/yıl',
    sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 15,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_kombine_2026',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Havuz+Fitness 12 Ay',
    unit: '₺/yıl',
    sourceLabel: 'Hacettepe Atletik PDF',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 6,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'kultur_sanat_ankara',
    rawId: 'dt_ankara_ogrenci_bilet',
    groupId: 'spor_kultur',
    shortName: 'Devlet Tiyatroları Ankara (Öğrenci Bileti)',
    unit: '₺/bilet',
    sourceLabel: 'Devlet Tiyatroları Resmi (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 20,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'verified',
  },
  {
    categoryKey: 'kultur_sanat_ankara',
    rawId: 'sinema_ankara_aff_ogrenci',
    groupId: 'spor_kultur',
    shortName: 'Büyülü Fener Kızılay — AFF Öğrenci Bileti',
    unit: '₺/bilet',
    sourceLabel: 'Ankara Film Festivali Resmi (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 15,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'verified',
  },
  {
    categoryKey: 'kultur_sanat_ankara',
    rawId: 'muzekart_indirimli_ogrenci',
    groupId: 'spor_kultur',
    shortName: 'MüzeKart İndirimli / Akademi (18+ Öğrenci)',
    unit: '₺/yıl',
    sourceLabel: 'DÖSİMM / MüzeKart Resmi (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 10,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'verified',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_havuz_6ay',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Havuz 6 Aylık (Öğrenci)',
    unit: '₺/6ay',
    sourceLabel: 'HacettepeAtletik Resmî Tarife (Öğrenci)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_fitness_3ay',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Fitness 3 Aylık (Öğrenci)',
    unit: '₺/3ay',
    sourceLabel: 'HacettepeAtletik Resmî Tarife (Öğrenci)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_fitness_6ay',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Fitness 6 Aylık (Öğrenci)',
    unit: '₺/6ay',
    sourceLabel: 'HacettepeAtletik Resmî Tarife (Öğrenci)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_personel_12ay_havuz',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Personel/Emekli Havuz 12 Aylık',
    unit: '₺/yıl',
    sourceLabel: 'HacettepeAtletik Resmî Tarife (Personel/Emekli)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_atletik_ve_otopark',
    rawId: 'hu_atletik_mezun_12ay_havuz',
    groupId: 'spor_kultur',
    shortName: 'Hacettepe Atletik — Mezun Havuz 12 Aylık',
    unit: '₺/yıl',
    sourceLabel: 'HacettepeAtletik Resmî Tarife (Mezun)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_diger_resmi_ucretler',
    rawId: 'hu_kutuphane_gecikme',
    groupId: 'spor_kultur',
    shortName: 'Kütüphane Günlük Kitap Gecikme Bedeli (Öğrenci)',
    unit: '₺/gün',
    sourceLabel: 'Hacettepe Kütüphane (library.hacettepe.edu.tr)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },

  // =========================================================================
  // 09 · EĞİTİM VE KAMPÜS HİZMETLERİ (ÖSYM Sınavları + Katkı Payı + SBE + Kırtasiye)
  // =========================================================================
  {
    categoryKey: 'osym_sinav_ucretleri',
    rawId: 'osym_ales',
    groupId: 'egitim_kampus',
    shortName: 'ÖSYM ALES/1 Sınav Ücreti',
    unit: '₺/sınav',
    sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 28,
    weightsByYear: { 2025: 28, 2027: 16 },
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'osym_sinav_ucretleri',
    rawId: 'osym_yds',
    groupId: 'egitim_kampus',
    shortName: 'ÖSYM YDS/1 Sınav Ücreti',
    unit: '₺/sınav',
    sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 28,
    weightsByYear: { 2025: 28, 2027: 16 },
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'osym_sinav_ucretleri',
    rawId: 'osym_kpss_lisans_gygk',
    groupId: 'egitim_kampus',
    shortName: 'ÖSYM KPSS Lisans — GYGK Oturumu',
    unit: '₺/oturum',
    sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 24,
    weightsByYear: { 2025: 24, 2027: 13 },
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'osym_sinav_ucretleri',
    rawId: 'osym_yks_oturum',
    groupId: 'egitim_kampus',
    shortName: 'ÖSYM YKS Oturum Ücreti (Referans · Sepet Dışı)',
    unit: '₺/oturum',
    sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_diger_resmi_ucretler',
    rawId: 'hu_katki_payi_muhendislik_uzatmali',
    groupId: 'egitim_kampus',
    shortName: 'Katkı Payı Tavanı — Mühendislik (Uzatmalı)',
    unit: '₺/yıl',
    sourceLabel: 'Resmî Gazete Kararları (2022–2026)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 12,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_diger_resmi_ucretler',
    rawId: 'hu_tezsiz_yl_sbe',
    groupId: 'egitim_kampus',
    shortName: 'SBE Tezsiz YL — Bilişim Hukuku (Kredi Başı)',
    unit: '₺/kredi',
    sourceLabel: 'Hacettepe SBE Resmi (2023–2026)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_diger_resmi_ucretler',
    rawId: 'hu_tezsiz_yl_mba',
    groupId: 'egitim_kampus',
    shortName: 'SBE Tezsiz YL — İşletme MBA (Kredi Başı)',
    unit: '₺/kredi',
    sourceLabel: 'Hacettepe SBE Resmi (2023–2026)',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'osym_sinav_ucretleri',
    rawId: 'osym_kpss_lisans_alan',
    groupId: 'egitim_kampus',
    shortName: 'ÖSYM KPSS Lisans — Alan Bilgisi (Her Oturum)',
    unit: '₺/oturum',
    sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'osym_sinav_ucretleri',
    rawId: 'osym_kpss_onlisans',
    groupId: 'egitim_kampus',
    shortName: 'ÖSYM KPSS Ön Lisans Oturumu',
    unit: '₺/oturum',
    sourceLabel: 'ÖSYM Başvuru Kılavuzları (2024–2026)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'step',
  },
  {
    categoryKey: 'hacettepe_diger_resmi_ucretler',
    rawId: 'hu_tomer_sinav_2026',
    groupId: 'egitim_kampus',
    shortName: 'HÜ-TÖMER Türkçe Yeterlilik Sınavı',
    unit: '₺/sınav',
    sourceLabel: 'HÜ-TÖMER Resmi',
    dataOrigin: 'hacettepe',
    intraGroupWeight: 0,
    inIndex: false,
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kirtasiye_ofisgross',
    rawId: 'ofisgross_a4_fotokopi_500lu',
    groupId: 'egitim_kampus',
    shortName: "Navigator A4 Fotokopi Kağıdı 500'lü (OfisGross)",
    unit: '₺/paket',
    sourceLabel: 'OfisGross · Otomatik Takip',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 15,
    weightsByYear: { 2025: 0, 2027: 15 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kirtasiye_ofisgross',
    rawId: 'ofisgross_spiralli_defter_a4',
    groupId: 'egitim_kampus',
    shortName: 'Gıpta TheBook Spiralli A4 Defter 100 Yp (OfisGross)',
    unit: '₺/adet',
    sourceLabel: 'OfisGross · Otomatik Takip',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 12,
    weightsByYear: { 2025: 0, 2027: 12 },
    seriesMode: 'snapshot_only',
  },
  {
    categoryKey: 'kirtasiye_ofisgross',
    rawId: 'ofisgross_tukenmez_kalem',
    groupId: 'egitim_kampus',
    shortName: 'Pentonic 0.7 mm Tükenmez Kalem (OfisGross)',
    unit: '₺/adet',
    sourceLabel: 'OfisGross · Otomatik Takip',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 0,
    inIndex: false,
    chainFromPeriod: '2027-01',
    chainWeight: 8,
    weightsByYear: { 2025: 0, 2027: 8 },
    seriesMode: 'snapshot_only',
  },

  // =========================================================================
  // 07 · BİLGİ VE İLETİŞİM (GNÇ, FreeZone, Selfy + TurkNet + BTK + Dijital Abonelik)
  // =========================================================================
  {
    categoryKey: 'bilgi_iletisim_ogrenci',
    rawId: 'turkcell_gnc_20gb',
    groupId: 'bilgi_iletisim',
    shortName: 'Turkcell GNÇ 20 GB Öğrenci Paketi',
    unit: '₺/ay',
    sourceLabel: 'Turkcell GNÇ (12 Ay Taahhütlü)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 22,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'bilgi_iletisim_ogrenci',
    rawId: 'vodafone_freezone_genclik',
    groupId: 'bilgi_iletisim',
    shortName: 'Vodafone FreeZone Genç 10–20 GB',
    unit: '₺/ay',
    sourceLabel: 'Vodafone FreeZone (Taahhütlü)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 22,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'bilgi_iletisim_ogrenci',
    rawId: 'tt_selfy_genclik',
    groupId: 'bilgi_iletisim',
    shortName: 'Türk Telekom Selfy Genç 20–30 GB',
    unit: '₺/ay',
    sourceLabel: 'Türk Telekom Selfy (Taahhütlü)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 18,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'bilgi_iletisim_ogrenci',
    rawId: 'turknet_ozgur_iletisim',
    groupId: 'bilgi_iletisim',
    shortName: 'TurkNet Özgür İletişim (Ev/Yurt İnterneti)',
    unit: '₺/ay',
    sourceLabel: 'TurkNet Tek Fiyat Resmi',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 14,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'bilgi_iletisim_ogrenci',
    rawId: 'btk_telsiz_kullanim',
    groupId: 'bilgi_iletisim',
    shortName: 'BTK Telsiz Kullanım Ücreti (TKÜ)',
    unit: '₺/ay',
    sourceLabel: 'BTK Resmi Tarife',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 4,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'bilgi_iletisim_ogrenci',
    rawId: 'spotify_premium_ogrenci',
    groupId: 'bilgi_iletisim',
    shortName: 'Spotify Premium Öğrenci Planı (TR)',
    unit: '₺/ay',
    sourceLabel: 'Spotify Türkiye Resmi (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 6,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'verified',
  },
  {
    categoryKey: 'bilgi_iletisim_ogrenci',
    rawId: 'youtube_premium_ogrenci',
    groupId: 'bilgi_iletisim',
    shortName: 'YouTube Premium Öğrenci Planı (TR)',
    unit: '₺/ay',
    sourceLabel: 'YouTube Türkiye Resmi (2023–26)',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 6,
    inIndex: true,
    seriesMode: 'step',
    confidence: 'verified',
  },

  // =========================================================================
  // 08 · ALKOLLÜ İÇECEKLER VE TÜTÜN (Sigara, Bira 50cl, Yeni Rakı 70cl)
  // =========================================================================
  {
    categoryKey: 'alkol_ve_tutun',
    rawId: 'sigara_orta_segment',
    groupId: 'alkol_tutun',
    shortName: 'Sigara Paketi (PM / JTI / BAT Orta Segment)',
    unit: '₺/paket',
    sourceLabel: 'TBYD / Resmi ÖTV Zam Listeleri',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 78,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'alkol_ve_tutun',
    rawId: 'bira_50cl_efes_tuborg',
    groupId: 'alkol_tutun',
    shortName: 'Bira 50 cl (Efes Pilsen & Tuborg Gold)',
    unit: '₺/50cl',
    sourceLabel: 'Anadolu Efes / Türk Tuborg Resmi',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 10,
    inIndex: true,
    seriesMode: 'step',
  },
  {
    categoryKey: 'alkol_ve_tutun',
    rawId: 'raki_70cl_yeni_raki',
    groupId: 'alkol_tutun',
    shortName: 'Yeni Rakı 70 cl (Klasik / 1937)',
    unit: '₺/70cl',
    sourceLabel: 'Mey Diageo Resmi ÖTV Listesi',
    dataOrigin: 'ankara_resmi',
    intraGroupWeight: 10,
    inIndex: true,
    seriesMode: 'step',
  },
];

function buildWebTufeChainDefinitions(
  chains: WebTufeChainIndices,
  webtufeDataset: WebTufeDataset
): ItemDefinition[] {
  const foodChainForSeries = chains.foodComplementary ?? chains.food;
  const wtFoodObs: PriceObservation[] = webtufeDataset.webtufe_monthly.map((row) => ({
    date: `${row.period}-24`,
    price: Number((foodChainForSeries[row.period] ?? 100).toFixed(2)),
    confidence: 'webtufe',
    source: 'webtufe.com',
    note:
      typeof row.food_wt_yoy === 'number'
        ? `Web TÜFE Tamamlayıcı Gıda (ŞOK örtüşmesi arındırılmış) · Ham Gıda Aylık %${row.food_wt_mom?.toFixed(2)} · Yıllık %${row.food_wt_yoy.toFixed(2)}`
        : `Web TÜFE Tamamlayıcı Gıda (ŞOK örtüşmesi arındırılmış) · Ham Gıda Aylık %${row.food_wt_mom?.toFixed(2)}`,
  }));

  const wtApparelObs: PriceObservation[] = webtufeDataset.webtufe_monthly.map((row) => ({
    date: `${row.period}-24`,
    price: Number((chains.apparel[row.period] ?? 100).toFixed(2)),
    confidence: 'webtufe',
    source: 'webtufe.com',
    note:
      typeof row.apparel_wt_yoy === 'number'
        ? `Web TÜFE Giyim Aylık %${row.apparel_wt_mom?.toFixed(2)} · Yıllık %${row.apparel_wt_yoy.toFixed(2)}`
        : `Web TÜFE Giyim Aylık %${row.apparel_wt_mom?.toFixed(2)}`,
  }));

  const wtCommsObs: PriceObservation[] = webtufeDataset.webtufe_monthly.map((row) => ({
    date: `${row.period}-24`,
    price: Number((chains.comms[row.period] ?? 100).toFixed(2)),
    confidence: 'webtufe',
    source: 'webtufe.com',
    note:
      typeof row.comms_wt_yoy === 'number'
        ? `Web TÜFE İletişim Aylık %${row.comms_wt_mom?.toFixed(2)} · Yıllık %${row.comms_wt_yoy.toFixed(2)}`
        : `Web TÜFE İletişim Aylık %${row.comms_wt_mom?.toFixed(2)}`,
  }));

  const wtAlctobObs: PriceObservation[] = webtufeDataset.webtufe_monthly.map((row) => ({
    date: `${row.period}-24`,
    price: Number((chains.alctob[row.period] ?? 100).toFixed(2)),
    confidence: 'webtufe',
    source: 'webtufe.com',
    note:
      typeof row.alctob_wt_yoy === 'number'
        ? `Web TÜFE Alkol-Tütün Aylık %${row.alctob_wt_mom?.toFixed(2)} · Yıllık %${row.alctob_wt_yoy.toFixed(2)}`
        : `Web TÜFE Alkol-Tütün Aylık %${row.alctob_wt_mom?.toFixed(2)}`,
  }));

  return [
    {
      id: 'webtufe_gida_genel',
      groupId: 'gida',
      name: 'Web TÜFE · Tamamlayıcı Gıda Zinciri (ŞOK Sepeti Hariç: Et, Ekmek, Peynir, Taze Sebze-Meyve)',
      shortName: 'Web TÜFE Tamamlayıcı Gıda (ŞOK Hariç)',
      unit: 'Endeks (2025-01=100)',
      sourceLabel: 'webtufe.com (Aylık Seri)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 60,
      weightsByYear: { 2025: 60, 2027: 35 },
      inIndex: true,
      seriesMode: 'webtufe_food_chain',
      confidence: 'webtufe',
      observations: wtFoodObs,
    },
    {
      id: 'webtufe_giyim_ayakkabi',
      groupId: 'giyim',
      name: 'Web TÜFE · Giyim ve Ayakkabı Endeksi (Erkek/Kadın Giyim & Ayakkabı)',
      shortName: 'Web TÜFE Giyim ve Ayakkabı',
      unit: 'Endeks (2025-01=100)',
      sourceLabel: 'webtufe.com (Aylık Seri)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 100,
      inIndex: true,
      seriesMode: 'webtufe_apparel_chain',
      confidence: 'webtufe',
      observations: wtApparelObs,
    },
    {
      id: 'webtufe_bilgi_iletisim',
      groupId: 'bilgi_iletisim',
      name: 'Web TÜFE · Bilgi ve İletişim Endeksi (Tamamlayıcı)',
      shortName: 'Web TÜFE Bilgi ve İletişim',
      unit: 'Endeks (2025-01=100)',
      sourceLabel: 'webtufe.com (Aylık Seri)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 8,
      inIndex: true,
      seriesMode: 'webtufe_comms_chain',
      confidence: 'webtufe',
      observations: wtCommsObs,
    },
    {
      id: 'webtufe_alkol_tutun',
      groupId: 'alkol_tutun',
      name: 'Web TÜFE · Alkollü İçecekler ve Tütün Endeksi (Şarap ve Diğer)',
      shortName: 'Web TÜFE Alkol-Tütün (Şarap & Diğer)',
      unit: 'Endeks (2025-01=100)',
      sourceLabel: 'webtufe.com (Aylık Seri)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 2,
      inIndex: true,
      seriesMode: 'webtufe_alctob_chain',
      confidence: 'webtufe',
      observations: wtAlctobObs,
    },
  ];
}

export interface ItemRegistryDatasetOverrides {
  prices?: unknown;
  webtufe?: unknown;
}

/**
 * Builds all raw + Web TÜFE chain + Web TÜFE subgroup item definitions.
 * Always validates `prices.json` and `webtufe_and_weights.json` via runtime schema guards
 * at entry so malformed JSON never silently enters the index engine.
 * Pre-2025 historical observations from `data/prices.json` are preserved intact.
 */
export function buildAllItemDefinitions(
  chains: WebTufeChainIndices,
  datasets?: ItemRegistryDatasetOverrides
): ItemDefinition[] {
  const validatedPrices = parsePricesDataset(datasets?.prices ?? pricesJson);
  const validatedWebTufe = parseWebTufeDataset(datasets?.webtufe ?? webtufeJson);

  const rawDefs = RAW_ITEM_SPECS.map((spec) => resolveRawSpec(spec, validatedPrices));
  const chainDefs = buildWebTufeChainDefinitions(chains, validatedWebTufe);
  const apparelSubgroupsMonthly = getLatestWebTufeApparelSubgroupsMonthly(validatedWebTufe);
  const alctobSubgroupsMonthly = getLatestWebTufeAlctobSubgroupsMonthly(validatedWebTufe);

  const subgroupDefs = [
    ...buildWebTufeSubgroupDefinitions({
      subgroups: apparelSubgroupsMonthly,
      groupId: 'giyim',
      idPrefix: 'webtufe_giyim_',
      namePrefix: 'Web TÜFE Giyim Alt Grubu',
      shortNamePrefix: 'Web TÜFE Giyim',
      sourceLabel: 'webtufe.com (TÜİK Giyim Alt Grupları, aylık)',
    }),
    ...buildWebTufeSubgroupDefinitions({
      subgroups: alctobSubgroupsMonthly,
      groupId: 'alkol_tutun',
      idPrefix: 'webtufe_alkol_',
      namePrefix: 'Web TÜFE Alkol-Tütün Alt Grubu',
      shortNamePrefix: 'Web TÜFE Alkol',
      sourceLabel: 'webtufe.com (TÜİK Alkol-Tütün Alt Grupları, aylık)',
    }),
  ];

  // Order cleanly by group while keeping original intra-group presentation order
  const groupOrder: GroupId[] = [
    'gida',
    'ulastirma',
    'barinma',
    'yemekhane_kafe',
    'spor_kultur',
    'egitim_kampus',
    'giyim',
    'bilgi_iletisim',
    'alkol_tutun',
  ];

  const allCombined = [...rawDefs, ...chainDefs, ...subgroupDefs];
  return groupOrder.flatMap((gid) => allCombined.filter((item) => item.groupId === gid));
}
