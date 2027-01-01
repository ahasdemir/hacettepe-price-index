import {
  academic_student_weights as DEFAULT_ACADEMIC_WEIGHTS_BLOCK,
  tuik_2026_weights as DEFAULT_TUIK_2026_WEIGHTS,
} from '../../data/webtufe_and_weights.json';
import {
  GROUP_IDS,
  readRequiredWebTufeGroupWeights,
} from '../../shared/groups';
import { normalizeHamiltonRecordTo100, round2 } from '../../shared/math.js';
import { MIN_SURVEY_RESPONSES } from '../../shared/surveyContract';
import type { GroupId } from '../types';
import { isPlainRecord } from './schemas';

export interface CalibrationMappingRow {
  groupId: GroupId;
  sourceLabel: string;
  rawTry: number;
  rawSharePct: number;
  normalizedWeight: number;
  divergenceNote: string;
}

export interface AcademicReference {
  id: string;
  category: 'calibration' | 'data_benchmark' | 'literature';
  badge: string;
  authorsAndYear: string;
  title: string;
  /** Journal, platform, or publisher name (italicized in APA 7 for journals/datasets) */
  publication: string;
  /** Volume (italicized in APA 7), issue, pages, or dataset descriptor */
  publicationDetail?: string;
  /** Full APA 7 plain-text string for one-click clipboard copy */
  apaPlainText: string;
  /** DOI or canonical URL */
  url?: string;
  urlLabel?: string;
  /** How this source informs hütüfe */
  usageNote: string;
  /** Key empirical metric or highlight tag */
  highlightTag?: string;
}

export interface SoftwareDatasetCitation {
  authorsAndYear: string;
  title: string;
  descriptor: string;
  repository: string;
  url: string;
  apaPlainText: string;
  note: string;
}

/**
 * Temporary proxy academic calibration dataset (active until Hacettepe student survey reaches n >= 50):
 * Cengiz, Y., & Saruç, N. T. (2023). Kırklareli Üniversitesi'nin kent ekonomisine katkısı.
 * Maliye Çalışmaları Dergisi (Journal of Public Finance Studies), (69), 31–47.
 * https://doi.org/10.26650/mcd2023-1269186
 *
 * Table 7 reports monthly average expenditure (TRY) across 14 categories for n = 393
 * Turkish undergraduate students (2021–2022 cohort, 1st–4th year Gen Z students;
 * 38.9% rental housing, 34.9% state KYK dormitories, 91.9% out-of-province).
 * Sum of 14 rounded category means = 3,141 TRY (reported rounded total = 3,144 TRY).
 * Covered 9/13 COICOP-2018 divisions sum to 2,895 TRY (92.17% of the Kırklareli student basket;
 * the same 9 groups represent 83.70% of the TÜİK 2026 headline CPI basket).
 * Proportional normalization of the 9 covered groups yields exact sum = 100.00%.
 */
/**
 * Resolves the canonical 9-group academic proxy student weights directly from a
 * `webtufe_and_weights.json`-shaped dataset's `academic_student_weights.normalized_weights`,
 * normalized to exact 100.00 via Hamilton largest-remainder rounding.
 *
 * When a caller passes a custom test dataset that omits `academic_student_weights`,
 * falls back cleanly to the repository's default `data/webtufe_and_weights.json` block.
 */
export function resolveAcademicCalibrationWeights(
  dataset?: unknown
): Record<GroupId, number> {
  const candidateBlock =
    isPlainRecord(dataset) && isPlainRecord(dataset.academic_student_weights)
      ? dataset.academic_student_weights
      : DEFAULT_ACADEMIC_WEIGHTS_BLOCK;

  const normalizedRaw =
    isPlainRecord(candidateBlock) && isPlainRecord(candidateBlock.normalized_weights)
      ? candidateBlock.normalized_weights
      : DEFAULT_ACADEMIC_WEIGHTS_BLOCK.normalized_weights;

  const mapped = readRequiredWebTufeGroupWeights(
    normalizedRaw,
    'academic_student_weights.normalized_weights'
  );
  return normalizeHamiltonRecordTo100(GROUP_IDS, mapped, { onNonPositive: 'throw' });
}

export const CALIBRATION_WEIGHT_BY_GROUP: Record<GroupId, number> = Object.freeze(
  resolveAcademicCalibrationWeights()
);

const ACADEMIC_DOI = DEFAULT_ACADEMIC_WEIGHTS_BLOCK.doi;
const ACADEMIC_SUM_OF_ITEMS_TRY = DEFAULT_ACADEMIC_WEIGHTS_BLOCK.total_items_try;
const ACADEMIC_COVERED_SUBTOTAL_TRY = DEFAULT_ACADEMIC_WEIGHTS_BLOCK.covered_raw_try;
const ACADEMIC_COVERED_SHARE_PCT = DEFAULT_ACADEMIC_WEIGHTS_BLOCK.covered_share_pct;

export const ACADEMIC_CALIBRATION_META = {
  shortCitation: 'Cengiz & Saruç (2023)',
  journal: 'Maliye Çalışmaları Dergisi (Journal of Public Finance Studies), Sayı 69, ss. 31–47',
  doi: ACADEMIC_DOI,
  doiUrl: `https://doi.org/${ACADEMIC_DOI}`,
  sampleSize: DEFAULT_ACADEMIC_WEIGHTS_BLOCK.sample_size,
  academicYear: '2021–2022',
  reportedTotalTry: 3144,
  sumOfItemsTry: ACADEMIC_SUM_OF_ITEMS_TRY,
  coveredSubtotalTry: ACADEMIC_COVERED_SUBTOTAL_TRY,
  coveredSharePct: ACADEMIC_COVERED_SHARE_PCT,
  excludedSubtotalTry: ACADEMIC_SUM_OF_ITEMS_TRY - ACADEMIC_COVERED_SUBTOTAL_TRY,
  excludedSharePct: round2(100 - ACADEMIC_COVERED_SHARE_PCT),
  coveredGroupCount: GROUP_IDS.length,
  totalCoicopGroupCount: 13,
  tuikCoveredSharePct: DEFAULT_TUIK_2026_WEIGHTS.covered_total,
  isTemporaryProxy: true,
  minHacettepeSurveyResponses: MIN_SURVEY_RESPONSES,
  proxyNote:
    `Hacettepe öğrenci harcama anketinde n ≥ ${MIN_SURVEY_RESPONSES} geçerli yanıt toplanana kadar Kırklareli 2021–22 literatür ağırlıkları geçici proxy olarak kullanılmaktadır.`,
} as const;

interface CalibrationNarrativeRow {
  groupId: GroupId;
  sourceLabel: string;
  rawTry: number;
  rawSharePct: number;
  divergenceNote: string;
}

const CALIBRATION_NARRATIVE_ROWS: readonly CalibrationNarrativeRow[] = [
  {
    groupId: 'barinma',
    sourceLabel: 'Barınma (yurt, kira + aidat: 677 ₺) + Enerji (elektrik, su, doğalgaz: 176 ₺)',
    rawTry: 853,
    rawSharePct: 27.16,
    divergenceNote:
      'Genel TÜFE ev sahibi haneleri de içerdiğinden konut ağırlığı düşüktür; üniversite öğrencilerinin neredeyse tamamı kira veya yurt bedeli ödediğinden barınma + enerji bütçenin en büyük kalemidir (+15,84 puan fark).',
  },
  {
    groupId: 'gida',
    sourceLabel: 'Barınılan yerde gıda harcaması (evde, yurtta market vb.)',
    rawTry: 519,
    rawSharePct: 16.52,
    divergenceNote:
      'Klasik hane sepetinde market/ev içi gıda ağırlığı çok yüksekken, Z kuşağı üniversite öğrencileri beslenme bütçesinin önemli kısmını dışarıda yeme-içmeye ve yemekhaneye kaydırır (-11,27 puan fark).',
  },
  {
    groupId: 'yemekhane_kafe',
    sourceLabel: 'Dışarıda yapılan gıda harcaması (yemekhane, kantin, kafe, lokanta)',
    rawTry: 462,
    rawSharePct: 14.71,
    divergenceNote:
      'Kampüs yemekhanesi, fakülte kantini ve üçüncü nesil kahve/kafe sosyalleşmesi nedeniyle dışarıda yeme-içme payı klasik TÜFE’nin üzerindedir; toplam gıda harcamasının %47’sini oluşturur (+2,66 puan fark).',
  },
  {
    groupId: 'giyim',
    sourceLabel: 'Giyim harcaması (ayakkabı, kıyafet vb.)',
    rawTry: 298,
    rawSharePct: 9.49,
    divergenceNote:
      'Z kuşağı genç tüketicilerde giyim-ayakkabı bütçe payı yaş ilerledikçe düşen genel hane ortalamasının üzerinde seyreder (Koçer & Aysel, 2019; Karaca vd., 2018 bulgularıyla uyumlu).',
  },
  {
    groupId: 'ulastirma',
    sourceLabel: 'Ulaşım harcamaları (şehiriçi / şehirlerarası)',
    rawTry: 288,
    rawSharePct: 9.17,
    divergenceNote:
      'Klasik TÜFE otomobil satın alımı, akaryakıt ve araç bakımını içerirken öğrenciler ağırlıklı olarak indirimli toplu taşıma (EGO abonman, dolmuş) kullandığından ulaştırma payı yarı yarıya düşüktür (-9,91 puan fark).',
  },
  {
    groupId: 'alkol_tutun',
    sourceLabel: 'Tütün ve sigara harcamaları (alkol harcaması kaynak tabloda ayrı raporlanmamıştır)',
    rawTry: 174,
    rawSharePct: 5.54,
    divergenceNote:
      'Kırklareli kaynak tablosu (Cengiz & Saruç, 2023) yalnızca tütün/sigarayı raporladığı için alkollü içecek harcamaları grup payında eksik temsil edilebilir; grup içi dağılım COICOP-2018 02.1–02.2 ile uyumlu biçimde (%78 sigara, %10 bira, %10 distile, %2 şarap/diğer) dengelenmiştir. Birincil Hacettepe anketi (n ≥ 50) bu kısıtı doğrudan ölçecektir.',
  },
  {
    groupId: 'egitim_kampus',
    sourceLabel: 'Eğitim harcamaları (kitap, kırtasiye, fotokopi ve kurs vb.)',
    rawTry: 145,
    rawSharePct: 4.62,
    divergenceNote:
      'Aktif yükseköğretim öğrencisi için kitap, kırtasiye, fotokopi, kurs ve kampüs/harç giderlerinin payı klasik hanehalkı sepetinin iki katından fazladır (+2,60 puan fark).',
  },
  {
    groupId: 'bilgi_iletisim',
    sourceLabel: 'Haberleşme harcamaları (mobil paket, internet vb.)',
    rawTry: 83,
    rawSharePct: 2.64,
    divergenceNote:
      'Öğrenci odaklı gençlik GSM tarifeleri (GNÇ, FreeZone, Selfy) ve paylaşımlı yurt/ev interneti sabit fatura payını sınırlı tutar; ancak gençlik tarifelerindeki yıllık fiyat artış hızı yüksektir.',
  },
  {
    groupId: 'spor_kultur',
    sourceLabel: 'Sportif aktivite (37 ₺) + Kültürel aktivite (sinema, tiyatro vb.: 36 ₺)',
    rawTry: 73,
    rawSharePct: 2.32,
    divergenceNote:
      'Engel eğrisi çalışmalarında (Karaca vd., 2018) eğlence ve sosyo-kültürel giderler öğrenci için lüks harcama sınıfında yer alır; enflasyonist dönemlerde bütçe zorunlu kalemlere kaydırılır (-2,66 puan fark).',
  },
];

export const CALIBRATION_MAPPING: CalibrationMappingRow[] = CALIBRATION_NARRATIVE_ROWS.map(
  (row) => ({
    ...row,
    normalizedWeight: CALIBRATION_WEIGHT_BY_GROUP[row.groupId],
  })
);

const EXCLUDED_ITEM_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  'Kişisel bakım harcamaları': 'Kişisel bakım harcamaları (kozmetik, kuaför, berber vb.)',
  Diğer: 'Diğer harcamalar',
  'Sağlık harcamaları': 'Sağlık harcamaları',
};

export const EXCLUDED_CALIBRATION_ITEMS = DEFAULT_ACADEMIC_WEIGHTS_BLOCK.excluded_items.map(
  (item) => ({
    name: EXCLUDED_ITEM_DISPLAY_LABELS[item.name] ?? item.name,
    rawTry: item.raw_try,
    rawSharePct: item.raw_share_pct,
  })
);

export const STRUCTURAL_DIVERGENCE_HIGHLIGHTS = [
  {
    id: 'housing',
    eyebrow: 'BARINMA & ENERJİ',
    delta: '+15,84 puan',
    deltaTone: 'text-[#5EEAD4]',
    title: 'Ev Sahipliği Yok: Bütçenin ~%30’u Barınmaya Gidiyor',
    studentPct: '%29,46',
    tuikPct: '%13,62',
    summary:
      'Klasik TÜFE tüm haneleri (ev sahipleri dâhil) ortaladığı için konut ağırlığını bastırır. Geçici proxy olarak kullanılan Cengiz & Saruç (2023) Kırklareli 2021–22 örnekleminde öğrencilerin %73,8’i kiralık evde veya yurtta kalmakta; barınma ve enerji giderleri toplam bütçenin lider kalemini oluşturmaktadır.',
  },
  {
    id: 'food_split',
    eyebrow: 'BESLENME KOMPOZİSYONU',
    delta: '-11,27 / +2,66 puan',
    deltaTone: 'text-[#F56665]',
    title: 'Evde Mutfak Yerine Yemekhane, Kantin ve Kafe',
    studentPct: '%17,93 + %15,96',
    tuikPct: '%29,20 + %13,30',
    summary:
      'Genel hanelerde gıda bütçesinin üçte ikisinden fazlası market alışverişine giderken, Z kuşağı öğrencilerinde ev/yurt içi gıda (%17,93) ile yemekhane-kafe-lokanta (%15,96) neredeyse dengelenmiştir.',
  },
  {
    id: 'transport',
    eyebrow: 'ULAŞIM YAPISI',
    delta: '-9,91 puan',
    deltaTone: 'text-[#F5B971]',
    title: 'Özel Otomobil Yerine İndirimli Toplu Taşıma',
    studentPct: '%9,95',
    tuikPct: '%19,86',
    summary:
      'TÜİK 2026 ulaştırma grubunun büyük bölümü özel araç satın alımı, akaryakıt ve bakım giderlerinden oluşur. Üniversite öğrencisi sepeti ise ağırlıklı olarak EGO abonmanı ve dolmuş gibi toplu taşıma tarifelerine duyarlıdır.',
  },
  {
    id: 'genz_profile',
    eyebrow: 'EĞİTİM, GİYİM & ÖTV',
    delta: '+6,17 puan toplam',
    deltaTone: 'text-[#B497FF]',
    title: 'İki Kat Eğitim Payı ve Genç Kuşak Harcama Profili',
    studentPct: '%21,31 toplam',
    tuikPct: '%15,14 toplam',
    summary:
      'Eğitim (%5,01 vs %2,41), giyim-ayakkabı (%10,29 vs %9,44) ve tütün/alkol (%6,01 vs %3,29) gruplarının toplam ağırlığı klasik sepetin belirgin biçimde üzerindedir; bu durum kuşaklar arası tüketim literatürüyle (Koçer & Aysel, 2019) örtüşür.',
  },
] as const;

export const MEPI_COLLEGIAL_NOTE = {
  eyebrow: 'KOMŞU KAMPÜSTEN SELAM · ODTÜ MEPI ÜZERİNE SAMİMİ BİR NOT',
  title: 'Aynı derdi farklı yöntemlerle ölçmek: ODTÜ MEPI (METU SOS) ile yolların kesişmesi',
  paragraphs: [
    'Açık söylemek gerekirse hütüfe fikri ilk aklıma geldiğinde ve ilk verileri toplamaya başladığımda komşu kampüsteki MEPI (METU Price Index) projesinden haberim yoktu. Sepet ağırlıklarını akademik temele oturtmak için literatür taraması yaparken ODTÜ Araştırma ve Organizasyon Topluluğu (METU SOS) Enflasyon Araştırma Ekibi’nin 2023’ten bu yana çok benzer bir motivasyonla sahaya inip İktisat ve Toplum dergisinde düzenli kampüs enflasyonu raporları yayımladığını görmek beni gerçekten çok sevindirdi.',
    'İki proje aynı sorunun peşinde olsa da yöntem açısından birbirini güzel biçimde tamamlayan farklı yollardan ilerliyor. ODTÜ’deki arkadaşlar kampüs içi gıda işletmelerini bizzat saha ekibiyle dolaşıyor ve doğrudan öğrencilere uyguladıkları tüketim alışkanlığı anketleriyle (anket usulü) kampüs içi yemekhane, kantin ve kafe ağırlıklarını yerinde ölçüyorlar.',
    'hütüfe ise bu noktada iki açıdan ayrışıyor: Birincisi, Hacettepe öğrenci harcama anketinde n ≥ 50 geçerli yanıta ulaşana kadar hakemli literatürdeki Kırklareli 2021–22 ağırlıklarını (Cengiz & Saruç, 2023) geçici proxy olarak kullanıyor; fiyat takibini ise resmi tarife arşivleri, Web TÜFE entegrasyonu ve otomatik web kazıma (GitHub Actions) üzerine kuruyor. İkincisi, kapsamı kampüs içi yeme-içmeyle sınırlı tutmayıp 13 COICOP-2018 ana bölümünün 9’unu (TÜİK 2026 sepetinin %83,70’i; Kırklareli 2021–22 öğrenci sepetinin %92,17’si — ev eşyası, sağlık, sigorta/finansal hizmetler ve kişisel bakım/çeşitli mal-hizmetler hariç) Oca 2025 = 100 bazında canlı olarak raporluyor.',
  ],
  closing:
    'Komşu kampüsten ODTÜ SOS Enflasyon Araştırma Ekibi’nin emeğine sağlık — Ankara’nın iki yan yana kampüsünde öğrenci enflasyonunu görünür kılan bu iki bağımsız çalışmanın birbirini beslemesi ve ilham vermesi dileğiyle.',
  highlights: [
    {
      label: 'ODTÜ MEPI (METU SOS)',
      detail: 'Doğrudan öğrenci anketi + saha fiyat toplamasıyla kampüs içi yeme-içme enflasyonu (2023–2026, İktisat ve Toplum).',
    },
    {
      label: 'hütüfe (Hacettepe)',
      detail: 'Kırklareli 2021–22 geçici proxy ağırlıkları (Hacettepe anketi n ≥ 50 olana dek) + resmi tarifeler + Web TÜFE ile 9/13 COICOP-2018 bölümlü (%83,70 TÜİK / %92,17 öğrenci kapsamı) endeks.',
    },
  ],
} as const;

/**
 * External peer-reviewed studies and official/independent benchmark data sources.
 * NOTE: hütüfe's own software/dataset citation is intentionally kept separate in
 * `SOFTWARE_DATASET_CITATION` so this list remains strictly external literature & sources.
 */
export const ACADEMIC_REFERENCES: AcademicReference[] = [
  {
    id: 'cengiz-saruc-2023',
    category: 'calibration',
    badge: 'Geçici Proxy Kalibrasyon Kaynağı',
    authorsAndYear: 'Cengiz, Y., & Saruç, N. T. (2023).',
    title: 'Kırklareli Üniversitesi’nin kent ekonomisine katkısı.',
    publication: 'Maliye Çalışmaları Dergisi (Journal of Public Finance Studies)',
    publicationDetail: '(69), 31–47.',
    apaPlainText:
      "Cengiz, Y., & Saruç, N. T. (2023). Kırklareli Üniversitesi'nin kent ekonomisine katkısı. Maliye Çalışmaları Dergisi (Journal of Public Finance Studies), (69), 31–47. https://doi.org/10.26650/mcd2023-1269186",
    url: 'https://doi.org/10.26650/mcd2023-1269186',
    urlLabel: 'DOI: 10.26650/mcd2023-1269186',
    usageNote:
      'Hacettepe öğrenci harcama anketinde n ≥ 50 geçerli yanıt toplanana kadar Öğrenci Sepeti için geçici proxy ağırlık seti olarak kullanılmaktadır. Tablo 7’deki (n = 393 lisans öğrencisi, 2021–2022) 14 harcama kaleminin kapsanan 9/13 COICOP-2018 bölümüne eşleştirilip (%92,17 öğrenci sepeti kapsaması → %100,00) oranlanmasıyla elde edilmiştir; iki çalışma farklı iller/yıllar içerdiğinden dışlanan kalemler birebir örtüşmez.',
    highlightTag: 'Geçici Proxy · n = 393 · 9/13 Bölüm (%92,17)',
  },
  {
    id: 'webtufe-kaya-2026',
    category: 'data_benchmark',
    badge: 'Fiyat Endeksi & Kıyaslama Platformu',
    authorsAndYear: 'Kaya, B. (2025–2026).',
    title: 'Web TÜFE: Türkiye’nin web tabanlı tüketici fiyat endeksi [Veri seti ve günlük enflasyon platformu].',
    publication: 'Web TÜFE',
    publicationDetail: 'COICOP-2018 (2025=100) zincirleme Laspeyres endeks serisi.',
    apaPlainText:
      "Kaya, B. (2025–2026). Web TÜFE: Türkiye'nin web tabanlı tüketici fiyat endeksi [Veri seti ve günlük enflasyon platformu]. https://www.webtufe.com",
    url: 'https://www.webtufe.com',
    urlLabel: 'https://www.webtufe.com',
    usageNote:
      'Bora Kaya tarafından yürütülen bağımsız, yüksek frekanslı web kazıma tabanlı TÜFE projesi (382 madde, 13 ana grup, her ayın 24’ünde kesinleşen zincirleme Laspeyres metodolojisi). hütüfe’de hem Oca 2025 = 100 ortak tabanına yeniden bazlanmış manşet kıyaslama ölçütü hem de Gıda, Giyim & Ayakkabı, Bilgi & İletişim ve Alkol-Tütün gruplarında tamamlayıcı aylık fiyat zinciri olarak kullanılmaktadır.',
    highlightTag: '382 Madde · Günlük Web Kazıma · 2025=100',
  },
  {
    id: 'tuik-2026',
    category: 'data_benchmark',
    badge: 'Resmi İstatistik & Sınıflama',
    authorsAndYear: 'Türkiye İstatistik Kurumu [TÜİK]. (2026).',
    title: 'Tüketici Fiyat Endeksi (TÜFE) ana harcama grupları ağırlıkları ve COICOP-2018 metodolojik çerçevesi (2025=100) [Veri seti].',
    publication: 'Türkiye İstatistik Kurumu',
    publicationDetail: 'Ankara.',
    apaPlainText:
      'Türkiye İstatistik Kurumu [TÜİK]. (2026). Tüketici Fiyat Endeksi (TÜFE) ana harcama grupları ağırlıkları ve COICOP-2018 metodolojik çerçevesi (2025=100) [Veri seti]. https://www.tuik.gov.tr',
    url: 'https://www.tuik.gov.tr',
    urlLabel: 'https://www.tuik.gov.tr',
    usageNote:
      'Klasik hanehalkı sepeti karşılaştırma profili (“TÜİK 2026” sekmesi, 13 COICOP-2018 bölümünden kapsanan 9 bölüm = %83,70 → %100,00 normalize; 4 bölüm kapsam dışıdır: ev eşyası %7,92, sağlık %2,79, sigorta/finansal hizmetler ile kişisel bakım ve çeşitli mal/hizmetler toplam %5,59), COICOP-2018 grup sınıflaması ve 2023–2024 geriye zincirleme referans oranları için temel alınmıştır.',
    highlightTag: 'COICOP-2018 · 2025=100 · 9/13 Bölüm (%83,70)',
  },
  {
    id: 'mepi-odtu-2026',
    category: 'literature',
    badge: 'Komşu Kampüs Emsali · MEPI (2026)',
    authorsAndYear:
      'ODTÜ Araştırma ve Organizasyon Topluluğu Enflasyon Araştırma Ekibi. (2026).',
    title: 'MEPI üzerinden öğrenci tüketim sepeti ve kampüs enflasyonu analizi: ODTÜ’de bir araştırma.',
    publication: 'İktisat ve Toplum Dergisi',
    publicationDetail: '(184), 112–131.',
    apaPlainText:
      "ODTÜ Araştırma ve Organizasyon Topluluğu Enflasyon Araştırma Ekibi. (2026). MEPI üzerinden öğrenci tüketim sepeti ve kampüs enflasyonu analizi: ODTÜ'de bir araştırma. İktisat ve Toplum Dergisi, (184), 112–131.",
    url: 'https://www.iktisatvetoplum.com',
    urlLabel: 'İktisat ve Toplum · Sayı 184',
    usageNote:
      'hütüfe fikri doğduğunda henüz haberdar olunmamakla birlikte literatür taramasında keşfedilen, komşu ODTÜ kampüsünde doğrudan öğrenci anketleriyle kampüs gıda enflasyonunu ve burs alım gücünü ölçen değerli emsal serinin güncel halkasıdır. hütüfe, Hacettepe anketi n ≥ 50 eşiğine ulaşana kadar Kırklareli 2021–22 literatür ağırlıklarını geçici proxy olarak kullanır ve 13 COICOP-2018 bölümünün 9’unu (TÜİK sepetinin %83,70’i, Kırklareli öğrenci sepetinin %92,17’si) takip eder.',
    highlightTag: 'ODTÜ METU SOS · Anket Usulü · Sayı 184',
  },
  {
    id: 'mepi-odtu-2024',
    category: 'literature',
    badge: 'Komşu Kampüs Emsali · MEPI (2024)',
    authorsAndYear:
      'ODTÜ Araştırma ve Organizasyon Topluluğu Enflasyon Araştırma Ekibi. (2024).',
    title: 'ODTÜ kampüsündeki 2023–2024 eğitim yılı gıda enflasyonunun MEPI üzerinden incelenmesi: ODTÜ’de bir araştırma.',
    publication: 'İktisat ve Toplum Dergisi',
    publicationDetail: '(170), 107–123.',
    apaPlainText:
      "ODTÜ Araştırma ve Organizasyon Topluluğu Enflasyon Araştırma Ekibi. (2024). ODTÜ kampüsündeki 2023–2024 eğitim yılı gıda enflasyonunun MEPI üzerinden incelenmesi: ODTÜ'de bir araştırma. İktisat ve Toplum Dergisi, (170), 107–123.",
    url: 'https://www.iktisatvetoplum.com',
    urlLabel: 'İktisat ve Toplum · Sayı 170',
    usageNote:
      '32 kampüs gıda işletmesinden toplanan fiyatlar ve 143 lisans öğrencisiyle yapılan anket üzerinden 2023–2024 ODTÜ kampüs gıda enflasyonunu (%38,52) raporlayan çalışma; kampüs içi yemekhane-kafe fiyat dinamikleri için Ankara ölçeğinde tamamlayıcı referans sunar.',
    highlightTag: 'n = 143 Anket · 32 İşletme · %38,52 Gıda Enf.',
  },
  {
    id: 'mepi-odtu-2023',
    category: 'literature',
    badge: 'Komşu Kampüs Emsali · MEPI (2023)',
    authorsAndYear:
      'Açıl, D., Aydemir, M., Kısa, L., Özbek, A. M., Özyünlü, İ., Tekin, N. E., Topal, G., Yıldız, A. H., & Yüksel, S. (2023).',
    title: 'MEPI üzerinden enflasyonun üniversite öğrencilerinin hayatı üzerindeki etkisini anlamak: ODTÜ’de bir araştırma.',
    publication: 'İktisat ve Toplum Dergisi',
    publicationDetail: '(158), 87–98.',
    apaPlainText:
      "Açıl, D., Aydemir, M., Kısa, L., Özbek, A. M., Özyünlü, İ., Tekin, N. E., Topal, G., Yıldız, A. H., & Yüksel, S. (2023). MEPI üzerinden enflasyonun üniversite öğrencilerinin hayatı üzerindeki etkisini anlamak: ODTÜ'de bir araştırma. İktisat ve Toplum Dergisi, (158), 87–98.",
    url: 'https://www.iktisatvetoplum.com',
    urlLabel: 'İktisat ve Toplum · Sayı 158',
    usageNote:
      'MEPI (METU Price Index) serisinin kurucu makalesi; 2022–2023 döneminde anket tabanlı öğrenci beslenme ağırlıklarıyla %45,82 kampüs gıda enflasyonu hesaplayarak Türkiye’de üniversite temelli bağımsız fiyat endeksi geleneğine öncülük etmiştir.',
    highlightTag: 'MEPI Kurucu Makale · %45,82 Gıda Enf.',
  },
  {
    id: 'kocer-aysel-2019',
    category: 'literature',
    badge: 'Z Kuşağı Tüketim Farklılıkları',
    authorsAndYear: 'Koçer, S., & Aysel, A. (2019).',
    title: 'Kuşakların tüketim davranışlarındaki farklılıklar üzerine bir inceleme.',
    publication: 'Kocaeli Üniversitesi İletişim Fakültesi Araştırma Dergisi (KİLAD)',
    publicationDetail: '(14), 77–105.',
    apaPlainText:
      'Koçer, S., & Aysel, A. (2019). Kuşakların tüketim davranışlarındaki farklılıklar üzerine bir inceleme. Kocaeli Üniversitesi İletişim Fakültesi Araştırma Dergisi (KİLAD), (14), 77–105. https://izlik.org/JA86GC97MU',
    url: 'https://izlik.org/JA86GC97MU',
    urlLabel: 'DergiPark / İzlik: JA86GC97MU',
    usageNote:
      '463 katılımcı üzerinde kuşaklar arası harcama önceliklerini karşılaştıran çalışma; gıda, giyim, eğlence ve eğitim dağılımlarında kuşaklar arası istatistiksel olarak anlamlı farklılıklar bulunduğunu ve Z kuşağının gıda-giyim-barınma öncelik sıralamasının klasik kuşaklardan ayrıştığını ortaya koyar.',
    highlightTag: 'n = 463 · Kuşaklar Arası Karşılaştırma',
  },
  {
    id: 'karaca-calmasur-dastan-2018',
    category: 'literature',
    badge: 'Engel Eğrisi & Gelir Esnekliği',
    authorsAndYear: 'Karaca, Z., Çalmaşur, G., & Daştan, H. (2018).',
    title: 'Üniversite öğrencilerinin gelir-harcama ilişkisi (Erzurum ili üzerine bir uygulama).',
    publication: 'Atatürk Üniversitesi İktisadi ve İdari Bilimler Dergisi',
    publicationDetail: '32(4), 1155–1170.',
    apaPlainText:
      'Karaca, Z., Çalmaşur, G., & Daştan, H. (2018). Üniversite öğrencilerinin gelir-harcama ilişkisi (Erzurum ili üzerine bir uygulama). Atatürk Üniversitesi İktisadi ve İdari Bilimler Dergisi, 32(4), 1155–1170. https://izlik.org/JA37WK52UE',
    url: 'https://izlik.org/JA37WK52UE',
    urlLabel: 'DergiPark / İzlik: JA37WK52UE',
    usageNote:
      '815 üniversite öğrencisiyle yapılan Engel fonksiyonu analizinde ortalama tüketim eğilimi %97,6 bulunmuş; barınma (%20,5), gıda (%19,4), giyim (%10,9), ulaşım (%10,6) ve eğitim (%7,9) zorunlu harcama, eğlence ve sosyo-kültürel giderler ise lüks harcama olarak sınıflandırılmıştır.',
    highlightTag: 'n = 815 · APC %97,6 · Engel Analizi',
  },
  {
    id: 'atilgan-yasa-bakirtas-2020',
    category: 'literature',
    badge: 'Kampüs & Dışarıda Beslenme',
    authorsAndYear: 'Atılgan Yaşa, A., & Bakırtaş, D. (2020).',
    title: 'Üniversite öğrencilerinin harcama analizi: Manisa-Salihli örneği.',
    publication: 'İnsan ve Toplum Bilimleri Araştırmaları Dergisi (itobiad)',
    publicationDetail: '9(3), 2237–2261.',
    apaPlainText:
      'Atılgan Yaşa, A., & Bakırtaş, D. (2020). Üniversite öğrencilerinin harcama analizi: Manisa-Salihli örneği. İnsan ve Toplum Bilimleri Araştırmaları Dergisi (itobiad), 9(3), 2237–2261. https://doi.org/10.15869/itobiad.759066',
    url: 'https://doi.org/10.15869/itobiad.759066',
    urlLabel: 'DOI: 10.15869/itobiad.759066',
    usageNote:
      '750 öğrenci üzerinde yürütülen alan araştırmasında barınma (%27,64), elektrik/su/yakıt (%11,33) ve dışarıda yiyecek/içecek (%11,80) kalemlerinin toplam harcamaların %50,77’sini oluşturduğu; kafe (%4,83) ve üniversite yemekhanesi/kantininin (%4,58) öğrenci bütçesinde belirleyici olduğu gösterilmiştir.',
    highlightTag: 'n = 750 · İlk 3 Kalem %50,77',
  },
  {
    id: 'cetinkaya-yener-2026',
    category: 'literature',
    badge: 'Güncel Yaşam Maliyeti & Enflasyon',
    authorsAndYear: 'Çetinkaya, R., & Yener, E. (2026).',
    title: 'Türkiye yükseköğretiminde yaşam maliyetleri için gelire dayalı borçlanma modeli önerisi.',
    publication: 'İnsan ve Toplum Bilimleri Araştırmaları Dergisi (itobiad)',
    publicationDetail: '15(1), 440–466.',
    apaPlainText:
      'Çetinkaya, R., & Yener, E. (2026). Türkiye yükseköğretiminde yaşam maliyetleri için gelire dayalı borçlanma modeli önerisi. İnsan ve Toplum Bilimleri Araştırmaları Dergisi (itobiad), 15(1), 440–466. https://doi.org/10.15869/itobiad.1764081',
    url: 'https://doi.org/10.15869/itobiad.1764081',
    urlLabel: 'DOI: 10.15869/itobiad.1764081',
    usageNote:
      '2021 sonrası yüksek enflasyon ortamında Ankara, İstanbul ve İzmir gibi yüksek maliyetli metropollerde barınma ve beslenme kalemlerinin öğrenci bütçesindeki payının %75–85 bandına kadar tırmandığını belgeleyerek metropol öğrenci maliyet dinamiklerini teyit eder.',
    highlightTag: '2024–2025 Metropol Maliyet Analizi',
  },
  {
    id: 'akkoc-kizilirmak-2021',
    category: 'literature',
    badge: 'Heterojen Enflasyon Teorisi',
    authorsAndYear: 'Akkoç, U., & Kızılırmak, B. (2021).',
    title: 'Household level inflation rates and inflation inequality in Turkey.',
    publication: 'Business and Economics Research Journal',
    publicationDetail: '12(1), 17–32.',
    apaPlainText:
      'Akkoç, U., & Kızılırmak, B. (2021). Household level inflation rates and inflation inequality in Turkey. Business and Economics Research Journal, 12(1), 17–32. https://doi.org/10.20409/berj.2021.308',
    url: 'https://doi.org/10.20409/berj.2021.308',
    urlLabel: 'DOI: 10.20409/berj.2021.308',
    usageNote:
      'Türkiye’de farklı demografik ve gelir gruplarının sepet ağırlıkları farklılaştığı için aynı makroekonomik ortamda belirgin ölçüde farklı enflasyon oranlarına maruz kaldığını (enflasyon eşitsizliği) ortaya koyarak öğrenciye özgü TÜFE inşasının teorik temelini destekler.',
    highlightTag: 'Enflasyon Eşitsizliği · Demokratik Endeks',
  },
];

/**
 * Software & open-dataset citation for hütüfe itself (strictly separate from peer-reviewed references).
 */
export const SOFTWARE_DATASET_CITATION: SoftwareDatasetCitation = {
  authorsAndYear: 'Hasdemir, A. (2026).',
  title: 'hütüfe: Hacettepe Öğrenci Fiyat Endeksi (Oca 2025 = 100; 2023–2026 ham arşiv).',
  descriptor: 'Açık veri seti ve web uygulaması',
  repository: 'GitHub',
  url: 'https://github.com/ahasdemir/hacettepe-price-index',
  apaPlainText:
    'Hasdemir, A. (2026). hütüfe: Hacettepe Öğrenci Fiyat Endeksi [Açık veri seti ve web uygulaması]. GitHub. https://github.com/ahasdemir/hacettepe-price-index',
  note:
    'Bu kayıt hakemli bir akademik makale değil; hütüfe açık veri deposu ve web uygulaması için önerilen yazılım/veri seti kaynak gösterimidir.',
};

