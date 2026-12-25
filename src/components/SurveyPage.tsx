import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  RotateCcw,
  Send,
} from 'lucide-react';
import surveyWeightsRaw from '../../data/survey/weights.json';
import {
  ACADEMIC_CALIBRATION_META,
  CALIBRATION_WEIGHT_BY_GROUP,
} from '../data/academicCalibration';
import { formatPct, formatPoints, formatTRY } from '../utils/format';

export interface SurveyPageProps {
  onNavigateHome: () => void;
}

type SurveyGroupKey =
  | 'gida'
  | 'ulastirma'
  | 'barinma'
  | 'yemekhane_kafe'
  | 'giyim'
  | 'spor_kultur'
  | 'iletisim'
  | 'alkol_tutun'
  | 'egitim';

type CampusOption = 'beytepe' | 'sihhiye' | 'diger';
type HousingOption = 'hu_yurt' | 'kyk' | 'ozel_yurt' | 'ev_kira' | 'aile_yani';
type DegreeOption = 'lisans' | 'yuksek_lisans' | 'doktora';
type GradeOption = 'hazirlik' | '1' | '2' | '3' | '4' | '5+' | 'lisansustu';

interface SurveyGroupMeta {
  key: SurveyGroupKey;
  code: string;
  label: string;
  shortLabel: string;
  hint: string;
  placeholder: string;
  color: string;
  proxyWeight: number;
}

interface SurveyWeightsSummary {
  response_count: number;
  min_responses: number;
  status: 'collecting' | 'active';
}

interface SubmitSuccessState {
  id: string | null;
  submittedAt: string | null;
  totalTry: number;
  shares: Record<SurveyGroupKey, number>;
}

interface SubmitErrorState {
  code: string;
  message: string;
  showManualFallback: boolean;
}

const MIN_ACTIVE_GROUPS = 3;
const MIN_TOTAL_TRY = 500;
const MAX_TOTAL_TRY = 250_000;
const GITHUB_CONTRIBUTE_URL =
  'https://github.com/ahasdemir/hacettepe-price-index/issues/new?title=Anonim+Ogrenci+Harcama+Anketi+Katkisi';

const SURVEY_GROUPS: SurveyGroupMeta[] = [
  {
    key: 'barinma',
    code: '03',
    label: 'Konut ve Barınma',
    shortLabel: 'Barınma & Yurt',
    hint: 'Yurt ücreti, kira, aidat, elektrik, su, doğalgaz',
    placeholder: '6500',
    color: '#5EEAD4',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.barinma,
  },
  {
    key: 'gida',
    code: '01',
    label: 'Gıda ve Market',
    shortLabel: 'Gıda & Market',
    hint: 'Ev/yurt içi market alışverişi, temel gıda, su',
    placeholder: '4000',
    color: '#B497FF',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.gida,
  },
  {
    key: 'yemekhane_kafe',
    code: '04',
    label: 'Yemekhane, Lokanta ve Kafe',
    shortLabel: 'Yemekhane & Kafe',
    hint: 'Merkez yemekhane, fakülte kantini, kahve, dışarıda yemek',
    placeholder: '3500',
    color: '#F56665',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.yemekhane_kafe,
  },
  {
    key: 'ulastirma',
    code: '02',
    label: 'Ulaştırma',
    shortLabel: 'Ulaştırma',
    hint: 'EGO öğrenci abonmanı, dolmuş, şehir içi ve şehirlerarası ulaşım',
    placeholder: '1200',
    color: '#F5B971',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.ulastirma,
  },
  {
    key: 'giyim',
    code: '05',
    label: 'Giyim ve Ayakkabı',
    shortLabel: 'Giyim & Ayakkabı',
    hint: 'Kıyafet, ayakkabı (yıllık harcamayı 12’ye bölerek girebilirsin)',
    placeholder: '1800',
    color: '#38BDF8',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.giyim,
  },
  {
    key: 'egitim',
    code: '09',
    label: 'Eğitim ve Kampüs Hizmetleri',
    shortLabel: 'Eğitim',
    hint: 'Kitap, fotokopi, kırtasiye, sınav ücretleri, kurs',
    placeholder: '900',
    color: '#A19A96',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.egitim_kampus,
  },
  {
    key: 'iletisim',
    code: '07',
    label: 'Bilgi ve İletişim',
    shortLabel: 'İletişim & GSM',
    hint: 'Mobil hat (GNÇ / FreeZone / Selfy), ev veya yurt interneti',
    placeholder: '600',
    color: '#34D399',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.bilgi_iletisim,
  },
  {
    key: 'spor_kultur',
    code: '06',
    label: 'Spor, Dinlence ve Kültür',
    shortLabel: 'Spor & Kültür',
    hint: 'Hacettepe Atletik, spor salonu, sinema, konser, müze',
    placeholder: '700',
    color: '#E879F9',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.spor_kultur,
  },
  {
    key: 'alkol_tutun',
    code: '08',
    label: 'Alkollü İçecekler ve Tütün',
    shortLabel: 'Alkol & Tütün',
    hint: 'Sigara, tütün ve alkollü içecekler (harcaman yoksa 0 bırak)',
    placeholder: '0',
    color: '#FB923C',
    proxyWeight: CALIBRATION_WEIGHT_BY_GROUP.alkol_tutun,
  },
];

const CAMPUS_OPTIONS: Array<{ value: CampusOption; label: string }> = [
  { value: 'beytepe', label: 'Beytepe' },
  { value: 'sihhiye', label: 'Sıhhiye' },
  { value: 'diger', label: 'Diğer' },
];

const HOUSING_OPTIONS: Array<{ value: HousingOption; label: string }> = [
  { value: 'hu_yurt', label: 'HÜ Yurt' },
  { value: 'kyk', label: 'KYK Yurdu' },
  { value: 'ozel_yurt', label: 'Özel Yurt' },
  { value: 'ev_kira', label: 'Kiralık Ev' },
  { value: 'aile_yani', label: 'Aile Yanı' },
];

const DEGREE_OPTIONS: Array<{ value: DegreeOption; label: string }> = [
  { value: 'lisans', label: 'Lisans' },
  { value: 'yuksek_lisans', label: 'Yüksek Lisans' },
  { value: 'doktora', label: 'Doktora' },
];

const GRADE_OPTIONS: Array<{ value: GradeOption; label: string }> = [
  { value: 'hazirlik', label: 'Hazırlık' },
  { value: '1', label: '1. Sınıf' },
  { value: '2', label: '2. Sınıf' },
  { value: '3', label: '3. Sınıf' },
  { value: '4', label: '4. Sınıf' },
  { value: '5+', label: '5+ Sınıf' },
  { value: 'lisansustu', label: 'Lisansüstü' },
];

const INITIAL_INPUTS: Record<SurveyGroupKey, string> = {
  barinma: '',
  gida: '',
  yemekhane_kafe: '',
  ulastirma: '',
  giyim: '',
  egitim: '',
  iletisim: '',
  spor_kultur: '',
  alkol_tutun: '',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Parses Turkish and plain numeric TRY monthly amounts safely:
 * - "6.500" / "12.500" / "6 500" -> 6500 (Turkish thousands separator)
 * - "6.500,50" / "6500,5"        -> 6500.5 (Turkish thousands + decimal comma)
 * - "150.50"                     -> 150.5 (explicit 1-2 decimal digits when no comma)
 * - "6." / "1.2.3" / "-10"       -> NaN
 */
export function parseAmountInput(raw: string): number {
  const compact = raw.trim().replace(/\s+/g, '');
  if (!compact) return 0;

  let normalized: string;
  if (compact.includes(',')) {
    const parts = compact.split(',');
    if (parts.length !== 2) return Number.NaN;
    const [intPart, decPart] = parts;
    if (!/^\d{0,2}$/.test(decPart)) return Number.NaN;
    if (intPart.includes('.')) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(intPart)) return Number.NaN;
      normalized = `${intPart.replace(/\./g, '')}.${decPart || '0'}`;
    } else if (/^\d+$/.test(intPart)) {
      normalized = `${intPart}.${decPart || '0'}`;
    } else {
      return Number.NaN;
    }
  } else if (compact.includes('.')) {
    if (/^\d{1,3}(\.\d{3})+$/.test(compact)) {
      normalized = compact.replace(/\./g, '');
    } else if (/^\d+\.\d{1,2}$/.test(compact)) {
      normalized = compact;
    } else {
      return Number.NaN;
    }
  } else if (/^\d+$/.test(compact)) {
    normalized = compact;
  } else {
    return Number.NaN;
  }

  const val = Number(normalized);
  if (!Number.isFinite(val) || val < 0) return Number.NaN;
  return round2(val);
}

export function formatAmountInputDisplay(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const hasDecimals = Math.abs(value - Math.round(value)) > 0.001;
  return value.toLocaleString('tr-TR', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
}

function normalizeClientShares(
  amounts: Record<SurveyGroupKey, number>,
  totalTry: number
): Record<SurveyGroupKey, number> {
  const shares = {} as Record<SurveyGroupKey, number>;
  if (totalTry <= 0) {
    for (const g of SURVEY_GROUPS) {
      shares[g.key] = 0;
    }
    return shares;
  }

  let sum = 0;
  let largestKey: SurveyGroupKey = SURVEY_GROUPS[0].key;
  let largestVal = -1;

  for (const g of SURVEY_GROUPS) {
    const share = round2((amounts[g.key] / totalTry) * 100);
    shares[g.key] = share;
    sum += share;
    if (amounts[g.key] > largestVal) {
      largestVal = amounts[g.key];
      largestKey = g.key;
    }
  }

  const residual = round2(100 - sum);
  if (residual !== 0) {
    shares[largestKey] = round2(shares[largestKey] + residual);
  }
  return shares;
}

function generateLocalUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function SurveyPage({ onNavigateHome }: SurveyPageProps) {
  const weightsMeta: SurveyWeightsSummary = {
    response_count:
      typeof surveyWeightsRaw.response_count === 'number'
        ? surveyWeightsRaw.response_count
        : 0,
    min_responses:
      typeof surveyWeightsRaw.min_responses === 'number' &&
      surveyWeightsRaw.min_responses > 0
        ? surveyWeightsRaw.min_responses
        : 50,
    status: surveyWeightsRaw.status === 'active' ? 'active' : 'collecting',
  };

  const progressPct = Math.min(
    100,
    Math.round((weightsMeta.response_count / weightsMeta.min_responses) * 100)
  );

  const [inputs, setInputs] = useState<Record<SurveyGroupKey, string>>(INITIAL_INPUTS);
  const [campus, setCampus] = useState<CampusOption | null>(null);
  const [housing, setHousing] = useState<HousingOption | null>(null);
  const [degree, setDegree] = useState<DegreeOption | null>(null);
  const [grade, setGrade] = useState<GradeOption | null>(null);
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<SubmitSuccessState | null>(null);
  const [submitError, setSubmitError] = useState<SubmitErrorState | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const successHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (submitSuccess) {
      successHeadingRef.current?.focus();
    }
  }, [submitSuccess]);

  const parsedStats = useMemo(() => {
    const amounts = {} as Record<SurveyGroupKey, number>;
    const invalidFields = {} as Record<SurveyGroupKey, boolean>;
    let hasInvalidNumber = false;
    let activeGroups = 0;
    let totalTry = 0;

    for (const g of SURVEY_GROUPS) {
      const val = parseAmountInput(inputs[g.key]);
      if (Number.isNaN(val)) {
        hasInvalidNumber = true;
        invalidFields[g.key] = true;
        amounts[g.key] = 0;
      } else {
        invalidFields[g.key] = false;
        amounts[g.key] = val;
        if (val > 0) activeGroups += 1;
        totalTry += val;
      }
    }

    totalTry = round2(totalTry);
    const shares = normalizeClientShares(amounts, totalTry);

    // Find largest positive/negative divergence vs Kırklareli proxy
    let topDiffGroup: SurveyGroupMeta | null = null;
    let topDiffVal = 0;
    if (totalTry > 0) {
      for (const g of SURVEY_GROUPS) {
        const diff = round2(shares[g.key] - g.proxyWeight);
        if (Math.abs(diff) > Math.abs(topDiffVal)) {
          topDiffVal = diff;
          topDiffGroup = g;
        }
      }
    }

    const totalInRange = totalTry >= MIN_TOTAL_TRY && totalTry <= MAX_TOTAL_TRY;
    const enoughGroups = activeGroups >= MIN_ACTIVE_GROUPS;

    return {
      amounts,
      invalidFields,
      shares,
      totalTry,
      activeGroups,
      hasInvalidNumber,
      totalInRange,
      enoughGroups,
      isBasketValid: !hasInvalidNumber && totalInRange && enoughGroups,
      topDiffGroup,
      topDiffVal,
    };
  }, [inputs]);

  const maxComparisonScale = useMemo(() => {
    const peak = Math.max(
      45,
      ...SURVEY_GROUPS.map((g) => Math.max(parsedStats.shares[g.key], g.proxyWeight))
    );
    return Math.ceil(peak / 5) * 5;
  }, [parsedStats.shares]);

  const canSubmit = parsedStats.isBasketValid && consent && !isSubmitting;

  const manualExportJson = useMemo(() => {
    const now = new Date();
    const record = {
      schema_version: 1,
      id: generateLocalUuid(),
      submitted_at: `${now.toISOString().slice(0, 13)}:00:00Z`,
      total_try: parsedStats.totalTry,
      shares: parsedStats.shares,
      demographics: {
        campus,
        housing,
        degree,
        grade,
      },
    };
    return JSON.stringify(record, null, 2);
  }, [parsedStats.totalTry, parsedStats.shares, campus, housing, degree, grade]);

  const handleInputChange = (key: SurveyGroupKey, value: string) => {
    // Allow Turkish thousands separators (dots/spaces) and optional decimal comma (up to 2 digits)
    if (value !== '' && !/^[\d.\s]*(,\d{0,2})?$/.test(value)) {
      return;
    }
    setInputs((prev) => ({ ...prev, [key]: value }));
    if (submitError) setSubmitError(null);
  };

  const handleInputBlur = (key: SurveyGroupKey) => {
    const raw = inputs[key];
    if (!raw.trim()) return;
    const parsed = parseAmountInput(raw);
    if (!Number.isNaN(parsed) && parsed > 0) {
      setInputs((prev) => ({ ...prev, [key]: formatAmountInputDisplay(parsed) }));
    }
  };

  const handleReset = () => {
    setInputs(INITIAL_INPUTS);
    setCampus(null);
    setHousing(null);
    setDegree(null);
    setGrade(null);
    setConsent(false);
    setSubmitError(null);
    setSubmitSuccess(null);
    setCopiedJson(false);
    setCopyFeedback(null);
  };

  const handleCopyJson = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(manualExportJson);
      setCopiedJson(true);
      setCopyFeedback({ ok: true, message: 'Anonim JSON çıktısı panoya kopyalandı.' });
      window.setTimeout(() => setCopiedJson(false), 2500);
    } catch {
      setCopiedJson(false);
      setCopyFeedback({
        ok: false,
        message:
          'Tarayıcı panoya kopyalamaya izin vermedi. Aşağıdaki "Anonim JSON önizlemesini göster" alanından metni manuel olarak seçip kopyalayabilirsiniz.',
      });
    }
  };

  const focusSurveyField = (elementId: string) => {
    window.requestAnimationFrame(() => {
      const el = document.getElementById(elementId);
      el?.focus();
    });
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError(null);

    if (parsedStats.hasInvalidNumber) {
      const firstInvalid = SURVEY_GROUPS.find((g) => parsedStats.invalidFields[g.key]);
      setSubmitError({
        code: 'INVALID_AMOUNT_VALUE',
        message:
          'Lütfen tüm alanlara negatif olmayan geçerli TL tutarları girin (binlik için nokta, kuruş için virgül kullanabilirsiniz).',
        showManualFallback: false,
      });
      if (firstInvalid) focusSurveyField(`survey-input-${firstInvalid.key}`);
      return;
    }

    if (!parsedStats.enoughGroups) {
      const firstEmpty = SURVEY_GROUPS.find((g) => parsedStats.amounts[g.key] <= 0);
      setSubmitError({
        code: 'MIN_GROUPS_REQUIRED',
        message: `En az ${MIN_ACTIVE_GROUPS} farklı harcama grubunda 0 ₺’den büyük bir tutar girmelisiniz.`,
        showManualFallback: false,
      });
      if (firstEmpty) focusSurveyField(`survey-input-${firstEmpty.key}`);
      return;
    }

    if (!parsedStats.totalInRange) {
      const firstNonZero =
        SURVEY_GROUPS.find((g) => parsedStats.amounts[g.key] > 0) ?? SURVEY_GROUPS[0];
      setSubmitError({
        code: 'TOTAL_OUT_OF_RANGE',
        message: `Toplam aylık harcama ${formatTRY(MIN_TOTAL_TRY)} ile ${formatTRY(MAX_TOTAL_TRY)} arasında olmalıdır.`,
        showManualFallback: false,
      });
      focusSurveyField(`survey-input-${firstNonZero.key}`);
      return;
    }

    if (!consent) {
      setSubmitError({
        code: 'CONSENT_REQUIRED',
        message: 'Devam etmek için anonim veri paylaşımı onay kutusunu işaretlemelisiniz.',
        showManualFallback: false,
      });
      focusSurveyField('survey-consent-checkbox');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/survey', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amounts: parsedStats.amounts,
          demographics: {
            campus,
            housing,
            degree,
            grade,
          },
          consent: true,
          website,
        }),
      });

      let data: Record<string, unknown> = {};
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch {
        data = {};
      }

      if (res.ok && data.ok === true) {
        const returnedShares =
          data.shares && typeof data.shares === 'object'
            ? (data.shares as Record<SurveyGroupKey, number>)
            : parsedStats.shares;

        setSubmitSuccess({
          id: typeof data.id === 'string' ? data.id : null,
          submittedAt:
            typeof data.submitted_at === 'string' ? data.submitted_at : null,
          totalTry: parsedStats.totalTry,
          shares: returnedShares,
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const errCode =
        typeof data.code === 'string' ? data.code : `HTTP_${res.status}`;
      const isStorageUnavailable =
        res.status === 503 ||
        res.status === 502 ||
        res.status === 404 ||
        errCode === 'STORAGE_NOT_CONFIGURED' ||
        errCode === 'STORAGE_WRITE_FAILED';

      setSubmitError({
        code: errCode,
        message:
          typeof data.message === 'string' && data.message.trim().length > 0
            ? data.message
            : isStorageUnavailable
              ? 'Anket kayıt servisi şu anda aktif değil. Aşağıdan anonim JSON çıktınızı tek tıkla kopyalayarak projeye katkıda bulunabilirsiniz.'
              : 'Yanıtınız gönderilirken beklenmeyen bir hata oluştu. Lütfen alanları kontrol edip tekrar deneyin.',
        showManualFallback: isStorageUnavailable,
      });
    } catch {
      setSubmitError({
        code: 'NETWORK_ERROR',
        message:
          'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edebilir veya aşağıdaki anonim JSON çıktısını kopyalayıp GitHub üzerinden paylaşabilirsiniz.',
        showManualFallback: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Success confirmation view
  if (submitSuccess) {
    return (
      <div className="mx-auto max-w-[920px] space-y-8 px-3.5 pt-7 pb-16 sm:px-6 sm:pt-14">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] sm:text-[11px]">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1 text-[#A19A96] transition-colors hover:text-[#FDF5F1]"
          >
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
            Genel Rapor
          </button>
          <span className="text-[#544E4B]" aria-hidden="true">
            /
          </span>
          <span className="text-[#5EEAD4]">Anket Kaydedildi</span>
        </div>

        <section className="zen-card rounded-xl p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2.5">
              <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#5EEAD4]">
                Anonim Katkı Alındı
              </p>
              <h1 ref={successHeadingRef} tabIndex={-1} className="font-display text-[28px] font-medium leading-[1.1] tracking-[-0.025em] text-[#FDF5F1] focus:outline-none sm:text-[36px]">
                Katkın için teşekkürler.
              </h1>
              <p className="max-w-[540px] text-[14.5px] leading-[1.6] text-[#CDC6C1]">
                Aylık harcama tutarların yalnızca yüzdelik sepet paylarına dönüştürülerek
                kişisel veri içermeden açık veri deposuna kaydedildi. Örneklem{' '}
                <strong className="font-semibold text-[#FDF5F1]">
                  {weightsMeta.min_responses} yanıta
                </strong>{' '}
                ulaştığında Hacettepe öğrenci ağırlıkları endekste otomatik olarak devreye
                girecek.
              </p>
            </div>

            {submitSuccess.id && (
              <div className="shrink-0 rounded-lg border border-[#352F2C] bg-[#1A1512] px-3.5 py-2.5 font-mono-code text-[11.5px]">
                <div className="text-[10px] uppercase tracking-wider text-[#A19A96]">
                  Anonim Kayıt Kodu
                </div>
                <div className="mt-0.5 text-[#FDF5F1]">
                  #{submitSuccess.id.slice(0, 8)}
                </div>
              </div>
            )}
          </div>

          <div className="mt-7 border-t border-[#2E2824] pt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#B6AFAB]">
                Kaydedilen Sepet Dağılımın vs Mevcut Ağırlıklar
              </h2>
              <span className="font-mono-code text-[12px] text-[#CDC6C1]">
                Toplam: {formatTRY(submitSuccess.totalTry)}
              </span>
            </div>

            <div className="mb-4 flex h-2.5 w-full overflow-hidden rounded-sm bg-[#27221E]">
              {SURVEY_GROUPS.map((g) => {
                const share = submitSuccess.shares[g.key] ?? 0;
                if (share <= 0) return null;
                return (
                  <div
                    key={g.key}
                    style={{ width: `${share}%`, backgroundColor: g.color }}
                    title={`${g.shortLabel}: ${formatPct(share, 2)}`}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-x-6 divide-y divide-[#292320] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">
              {SURVEY_GROUPS.map((g) => {
                const userShare = submitSuccess.shares[g.key] ?? 0;
                const diff = round2(userShare - g.proxyWeight);
                return (
                  <div
                    key={g.key}
                    className="flex items-center justify-between border-b border-[#292320] py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: g.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[12.5px] text-[#FDF5F1]">
                        {g.shortLabel}
                      </span>
                    </div>
                    <div className="ml-2 shrink-0 text-right font-mono-code text-[12px]">
                      <span className="font-medium text-[#FDF5F1]">
                        {formatPct(userShare, 1)}
                      </span>
                      <span
                        className={`ml-2 text-[11px] ${
                          diff > 0.5
                            ? 'text-[#B497FF]'
                            : diff < -0.5
                              ? 'text-[#F5B971]'
                              : 'text-[#A19A96]'
                        }`}
                      >
                        {formatPoints(diff, 1).replace(' puan', 'p')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onNavigateHome}
              className="zen-btn-primary inline-flex h-10 items-center justify-center gap-2 px-5 text-[13.5px]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Rapor Sayfasına Dön
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="zen-btn-secondary inline-flex h-10 items-center justify-center gap-2 px-5 text-[13.5px]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Yeni Yanıt Gönder
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1220px] space-y-10 px-3.5 pt-7 pb-16 sm:space-y-12 sm:px-6 sm:pt-12">
      {/* Header & Progress Section */}
      <section>
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-end lg:gap-10">
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] sm:text-[11px]">
              <button
                type="button"
                onClick={onNavigateHome}
                className="inline-flex items-center gap-1 text-[#A19A96] transition-colors hover:text-[#FDF5F1]"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                Genel Rapor
              </button>
              <span className="text-[#544E4B]" aria-hidden="true">
                /
              </span>
              <span className="text-[#B497FF]">Hacettepe Öğrenci Harcama Anketi</span>
            </div>

            <h1 className="font-display mt-3.5 text-[30px] font-medium leading-[1.08] tracking-[-0.028em] text-[#FDF5F1] sm:text-[44px] lg:text-[48px]">
              Hacettepe öğrenci sepetini birlikte ölçelim.
            </h1>

            <p className="mt-3.5 max-w-[580px] text-[14.5px] leading-[1.6] text-[#CDC6C1] sm:text-[15.5px]">
              Aylık tahmini harcama tutarlarını 9 COICOP grubunda paylaş; sistem yalnızca
              anonim yüzdelik ağırlıkları hesaplar. Kendi sepetinin{' '}
              <strong className="font-semibold text-[#FDF5F1]">
                {ACADEMIC_CALIBRATION_META.shortCitation} Kırklareli proxy
              </strong>{' '}
              ağırlıklarından nasıl ayrıştığını anında görebilirsin.
            </p>
          </div>

          {/* Sample Collection Progress Card */}
          <div className="lg:col-span-5">
            <div className="zen-card rounded-xl p-5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  {weightsMeta.status === 'active'
                    ? 'Hacettepe Ağırlıkları Aktif'
                    : 'Örneklem Toplama İlerlemesi'}
                </span>
                <span className="font-mono-code text-[12px] font-semibold text-[#FDF5F1] tabular-nums">
                  {weightsMeta.response_count} / {weightsMeta.min_responses} yanıt
                </span>
              </div>

              <div
                className="mt-3 h-2 w-full overflow-hidden rounded-sm bg-[#27221E]"
                role="progressbar"
                aria-valuenow={weightsMeta.response_count}
                aria-valuemin={0}
                aria-valuemax={weightsMeta.min_responses}
                aria-label="Hacettepe anket örneklem ilerlemesi"
              >
                <div
                  className="h-full rounded-sm bg-[#7C4FE8] transition-all duration-300"
                  style={{ width: `${Math.max(progressPct, weightsMeta.response_count > 0 ? 4 : 0)}%` }}
                />
              </div>

              <p className="mt-3 text-[12.5px] leading-[1.55] text-[#B5AEA9]">
                {weightsMeta.status === 'active' ? (
                  <>
                    Yeterli örneklem eşiğine ulaşıldı; Hacettepe öğrenci ağırlıkları
                    endekste aktif. Yeni yanıtlar ağırlıkları düzenli olarak günceller.
                  </>
                ) : (
                  <>
                    Yeterli örneklem eşiğine ({weightsMeta.min_responses} yanıt) ulaşana kadar
                    Kırklareli 2021–22 proxy ağırlıkları kullanılıyor.
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main Two-Column Survey Layout */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start lg:gap-8"
      >
        {/* Left Column: 9 Expenditure Inputs + Demographics + Consent */}
        <div className="space-y-6 lg:col-span-7">
          {/* Expenditure Inputs Table/List Card */}
          <section className="zen-card overflow-hidden rounded-xl">
            <div className="zen-panel-bar flex flex-wrap items-start justify-between gap-3 px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-[18px] font-medium tracking-[-0.015em] text-[#FDF5F1] sm:text-[20px]">
                  1. Aylık Harcama Tutarları (₺)
                </h2>
                <p className="mt-1 text-[13px] text-[#B5AEA9]">
                  Son 1–2 aydaki ortalama aylık harcamanı gir. Harcama yapmadığın
                  grupları boş veya <span className="font-mono-code text-[#FDF5F1]">0</span>{' '}
                  bırakabilirsin (en az {MIN_ACTIVE_GROUPS} grup dolu olmalı).
                </p>
              </div>
              {parsedStats.totalTry > 0 && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#352F2C] px-2.5 py-1.5 text-[12px] text-[#CDC6C1] transition-colors hover:border-[#544E4B] hover:text-[#FDF5F1]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Temizle
                </button>
              )}
            </div>

            <div className="divide-y divide-[#292320]">
              {SURVEY_GROUPS.map((group) => {
                const inputId = `survey-group-${group.key}`;
                const share = parsedStats.shares[group.key];
                const amountVal = parsedStats.amounts[group.key];
                const isActive = amountVal > 0;

                return (
                  <div
                    key={group.key}
                    className={`flex flex-col gap-2.5 px-5 py-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 ${
                      isActive ? 'bg-white/[0.025]' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor={inputId}
                        className="flex cursor-pointer items-center gap-2 text-[14px] font-medium text-[#FDF5F1]"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: group.color }}
                          aria-hidden="true"
                        />
                        <span>{group.label}</span>
                      </label>
                      <p
                        id={`${inputId}-hint`}
                        className="mt-0.5 pl-4 text-[12px] leading-[1.45] text-[#A19A96]"
                      >
                        {group.hint}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 pl-4 sm:justify-end sm:pl-0">
                      <span
                        className={`w-[86px] text-left font-mono-code text-[11px] tabular-nums sm:text-right ${
                          isActive ? 'font-medium text-[#D4C2FF]' : 'text-[#8C8580]'
                        }`}
                      >
                        {parsedStats.totalTry > 0
                          ? formatPct(share, 1)
                          : `Mevcut ${formatPct(group.proxyWeight, 1)}`}
                      </span>

                      <div className="relative w-36 sm:w-32">
                        <input
                          id={inputId}
                          name={`amount_${group.key}`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder={`ör. ${group.placeholder}`}
                          value={inputs[group.key]}
                          onChange={(e) => handleInputChange(group.key, e.target.value)}
                          onBlur={() => handleInputBlur(group.key)}
                          aria-describedby={`${inputId}-hint`}
                          aria-invalid={parsedStats.invalidFields[group.key] ? 'true' : undefined}
                          className={`font-mono-code h-10 w-full rounded-lg border bg-[#16120F] pr-8 pl-3 text-right text-[14px] text-[#FDF5F1] placeholder-[#716A66] transition-colors focus:border-[#B497FF] focus-visible:ring-2 focus-visible:ring-[#B497FF]/50 focus-visible:outline-none ${
                            parsedStats.invalidFields[group.key]
                              ? 'border-[#F5B971]'
                              : 'border-[#352F2C]'
                          }`}
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center font-mono-code text-[13px] text-[#A19A96]"
                        >
                          ₺
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Inline basket validation footer strip */}
            <div role="status" aria-live="polite" aria-atomic="true" className="flex flex-wrap items-center justify-between gap-3 border-t border-[#352F2C] bg-[#1A1512] px-5 py-3.5 sm:px-6">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-code text-[11.5px]">
                <span
                  className={parsedStats.enoughGroups ? 'text-[#5EEAD4]' : 'text-[#A19A96]'}
                >
                  {parsedStats.enoughGroups ? '✓ ' : ''}
                  {parsedStats.activeGroups}/9 grup (min {MIN_ACTIVE_GROUPS})
                </span>
                <span
                  className={
                    parsedStats.totalInRange
                      ? 'text-[#5EEAD4]'
                      : parsedStats.totalTry > 0
                        ? 'text-[#F5B971]'
                        : 'text-[#A19A96]'
                  }
                >
                  {parsedStats.totalInRange ? '✓ ' : ''}
                  Aralık: 500 ₺ – 250.000 ₺
                </span>
              </div>

              <div className="font-mono-code text-[14px] font-semibold text-[#FDF5F1] tabular-nums">
                Toplam:{' '}
                <span className="text-[#B497FF]">
                  {formatTRY(parsedStats.totalTry)}
                </span>
              </div>
            </div>
          </section>

          {/* Optional Anonymous Demographics Card */}
          <section className="zen-card rounded-xl p-5 sm:p-6">
            <div className="border-b border-[#2E2824] pb-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-[18px] font-medium tracking-[-0.015em] text-[#FDF5F1] sm:text-[20px]">
                  2. Anonim Demografik Bilgiler
                </h2>
                <span className="font-mono-code text-[11px] text-[#A19A96]">
                  İsteğe bağlı
                </span>
              </div>
              <p className="mt-1 text-[13px] text-[#B5AEA9]">
                Yurt vs kira veya Beytepe vs Sıhhiye harcama farklarını analiz edebilmek
                için yalnızca genel kategoriler (tekrar tıklayarak kaldırabilirsin).
              </p>
            </div>

            <div className="mt-5 space-y-5">
              {/* Campus */}
              <div>
                <span className="block font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Kampüs
                </span>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Kampüs seçimi">
                  {CAMPUS_OPTIONS.map((opt) => {
                    const active = campus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setCampus(active ? null : opt.value)}
                        className={`rounded-md border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-[#FDF5F1] bg-[#FDF5F1] text-[#1A1512]'
                            : 'border-[#352F2C] bg-[#16120F] text-[#CDC6C1] hover:border-[#544E4B] hover:text-[#FDF5F1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Housing */}
              <div>
                <span className="block font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Barınma Türü
                </span>
                <div
                  className="mt-2 flex flex-wrap gap-2"
                  role="group"
                  aria-label="Barınma türü seçimi"
                >
                  {HOUSING_OPTIONS.map((opt) => {
                    const active = housing === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setHousing(active ? null : opt.value)}
                        className={`rounded-md border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-[#FDF5F1] bg-[#FDF5F1] text-[#1A1512]'
                            : 'border-[#352F2C] bg-[#16120F] text-[#CDC6C1] hover:border-[#544E4B] hover:text-[#FDF5F1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Degree */}
              <div>
                <span className="block font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Eğitim Düzeyi
                </span>
                <div
                  className="mt-2 flex flex-wrap gap-2"
                  role="group"
                  aria-label="Eğitim düzeyi seçimi"
                >
                  {DEGREE_OPTIONS.map((opt) => {
                    const active = degree === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDegree(active ? null : opt.value)}
                        className={`rounded-md border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-[#FDF5F1] bg-[#FDF5F1] text-[#1A1512]'
                            : 'border-[#352F2C] bg-[#16120F] text-[#CDC6C1] hover:border-[#544E4B] hover:text-[#FDF5F1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Grade */}
              <div>
                <span className="block font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Sınıf
                </span>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Sınıf seçimi">
                  {GRADE_OPTIONS.map((opt) => {
                    const active = grade === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setGrade(active ? null : opt.value)}
                        className={`rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-[#FDF5F1] bg-[#FDF5F1] text-[#1A1512]'
                            : 'border-[#352F2C] bg-[#16120F] text-[#CDC6C1] hover:border-[#544E4B] hover:text-[#FDF5F1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Hidden Honeypot (anti-spam, hidden from screen readers and keyboard navigation) */}
          <div
            aria-hidden="true"
            className="sr-only"
            style={{
              position: 'absolute',
              left: '-9999px',
              width: '1px',
              height: '1px',
              overflow: 'hidden',
            }}
          >
            <label htmlFor="survey-website-field">Website</label>
            <input
              id="survey-website-field"
              type="text"
              name="website"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
            />
          </div>

          {/* Privacy Notice, Consent & Submit */}
          <section className="zen-card rounded-xl p-5 sm:p-6">
            <div className="border-l-2 border-[#463F3B] pl-3.5 text-[13px] leading-[1.6] text-[#B5AEA9]">
              <p className="font-medium text-[#FDF5F1]">
                Sıfır Kişisel Veri &amp; Açık Bilim İlkesi
              </p>
              <p className="mt-1">
                Kişisel veri, ad-soyad, e-posta, öğrenci numarası veya IP adresi toplanmaz ve
                sunucu günlüklerinde saklanmaz. Yalnızca 9 harcama grubuna normalize edilmiş
                anonim yüzdelik paylar, saat yuvarlamalı gönderim tarihi ve isteğe bağlı
                demografik etiketler açık veri reposunda paylaşılır.
              </p>
            </div>

            <label
              htmlFor="survey-consent-checkbox"
              className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border border-[#352F2C] bg-[#16120F] p-4 transition-colors hover:border-[#544E4B]"
            >
              <input
                id="survey-consent-checkbox"
                type="checkbox"
                required
                aria-required="true"
                aria-invalid={submitError?.code === 'CONSENT_REQUIRED' ? 'true' : undefined}
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  if (submitError) setSubmitError(null);
                }}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-[#544E4B] bg-[#1D1815] accent-[#7C4FE8]"
              />
              <span className="text-[13px] leading-[1.55] text-[#EFE9E4]">
                Kişisel veri, öğrenci numarası veya IP adresi toplanmadığını anladım;
                anonim harcama paylarımın akademik ve açık veri kapsamında{' '}
                <span className="font-mono-code text-[#B497FF]">
                  hacettepe-price-index
                </span>{' '}
                deposunda paylaşılmasına onay veriyorum.
              </span>
            </label>

            {/* Error & Manual JSON Fallback */}
            {submitError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-[#F5B971]/40 bg-[#F5B971]/[0.06] p-4 text-[13px]"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#F5B971]"
                    aria-hidden="true"
                  />
                  <div className="space-y-2.5">
                    <p className="leading-[1.55] text-[#FDF5F1]">
                      {submitError.message}
                    </p>

                    {submitError.showManualFallback && parsedStats.isBasketValid && (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={handleCopyJson}
                            className="zen-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px]"
                          >
                            {copiedJson ? (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Anonim JSON Kopyalandı
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Anonim JSON Çıktısını Kopyala
                              </>
                            )}
                          </button>

                          <a
                            href={GITHUB_CONTRIBUTE_URL}
                            target="_blank"
                            rel="noreferrer"
                            className="zen-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px]"
                          >
                            GitHub ile Paylaş
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </div>

                        {copyFeedback && (
                          <p
                            role="status"
                            aria-live="polite"
                            className={`text-[12px] leading-snug ${
                              copyFeedback.ok ? 'text-[#5EEAD4]' : 'text-[#F5B971]'
                            }`}
                          >
                            {copyFeedback.message}
                          </p>
                        )}

                        <details className="rounded-lg border border-[#352F2C] bg-[#16120F] p-3">
                          <summary className="cursor-pointer font-mono-code text-[11.5px] text-[#B6AFAB] hover:text-[#FDF5F1]">
                            Anonim JSON önizlemesini göster
                          </summary>
                          <pre className="mt-2.5 max-h-56 overflow-auto font-mono-code text-[11px] leading-relaxed text-[#CDC6C1]">
                            {manualExportJson}
                          </pre>
                        </details>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="submit"
                disabled={isSubmitting}
                aria-disabled={!canSubmit ? 'true' : undefined}
                className={`zen-btn-primary inline-flex h-11 w-full items-center justify-center gap-2 px-6 text-[14px] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto ${
                  !canSubmit && !isSubmitting ? 'opacity-75' : ''
                }`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Anonim Kayıt Gönderiliyor…
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Anonim Yanıtı Gönder
                  </>
                )}
              </button>

              <span className="inline-flex items-center gap-1.5 font-mono-code text-[11px] text-[#A19A96]">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Yalnızca normalize % paylar kaydedilir
              </span>
            </div>
          </section>
        </div>

        {/* Right Column: Sticky Live Distribution & Kırklareli Proxy Comparison */}
        <aside className="space-y-5 lg:sticky lg:top-24 lg:col-span-5">
          <div className="zen-card rounded-xl p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Sepet Kıyaslaması
                </p>
                <h2 className="font-display mt-1 text-[19px] font-medium tracking-[-0.015em] text-[#FDF5F1]">
                  Mevcut Ağırlıklar vs Senin Sepetin
                </h2>
              </div>
              <div className="text-right font-mono-code">
                <div className="text-[10px] uppercase tracking-wider text-[#A19A96]">
                  Aylık Toplam
                </div>
                <div className="text-[16px] font-semibold text-[#FDF5F1] tabular-nums">
                  {formatTRY(parsedStats.totalTry)}
                </div>
              </div>
            </div>

            {/* Live Stacked Composition Bar */}
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between font-mono-code text-[11px] text-[#B6AFAB]">
                <span>
                  {parsedStats.totalTry > 0
                    ? 'Senin anlık harcama dağılımın (%100)'
                    : 'Örnek görünüm: Mevcut Ağırlık Dağılımı (%100)'}
                </span>
                <span className="tabular-nums">
                  {parsedStats.totalTry > 0 ? '%100,0' : 'Başlamak için tutar gir'}
                </span>
              </div>

              <div className="flex h-3 w-full overflow-hidden rounded-sm bg-[#27221E] ring-1 ring-[#352F2C]">
                {SURVEY_GROUPS.map((g) => {
                  const pct =
                    parsedStats.totalTry > 0
                      ? parsedStats.shares[g.key]
                      : g.proxyWeight;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={g.key}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: g.color,
                        opacity: parsedStats.totalTry > 0 ? 1 : 0.45,
                      }}
                      title={`${g.shortLabel}: ${formatPct(pct, 1)}`}
                      className="transition-all duration-200"
                    />
                  );
                })}
              </div>
            </div>

            {/* Legend */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-[#2E2824] pb-3 font-mono-code text-[11px] text-[#B6AFAB]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-flex h-2 w-4 overflow-hidden rounded-sm"
                    aria-hidden="true"
                  >
                    <span className="h-full w-1/3 bg-[#5EEAD4]" />
                    <span className="h-full w-1/3 bg-[#B497FF]" />
                    <span className="h-full w-1/3 bg-[#F5B971]" />
                  </span>
                  Senin Sepetin (grup rengi)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-3.5 rounded-sm bg-[#8C8580]" aria-hidden="true" />
                  Mevcut Referans (Cengiz &amp; Saruç, 2023)
                </span>
              </div>
              <span className="text-[10px] text-[#A19A96]">
                Ölçek: %0–%{maxComparisonScale}
              </span>
            </div>

            {/* Group-by-group comparison bars */}
            <div className="mt-4 space-y-3">
              {SURVEY_GROUPS.map((g) => {
                const userShare = parsedStats.shares[g.key];
                const hasUserData = parsedStats.totalTry > 0;
                const diff = round2(userShare - g.proxyWeight);
                const userBarW = Math.min(100, (userShare / maxComparisonScale) * 100);
                const proxyBarW = Math.min(100, (g.proxyWeight / maxComparisonScale) * 100);

                return (
                  <div key={g.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: g.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate text-[#EFE9E4]">{g.shortLabel}</span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 font-mono-code text-[11.5px] tabular-nums">
                        <span className="text-[#FDF5F1]">
                          {hasUserData ? formatPct(userShare, 1) : '—'}
                        </span>
                        <span className="text-[#716A66]">/</span>
                        <span className="text-[#A19A96]">
                          {formatPct(g.proxyWeight, 1)}
                        </span>
                        {hasUserData && (
                          <span
                            className={`w-[58px] text-right text-[11px] ${
                              diff > 1
                                ? 'text-[#B497FF]'
                                : diff < -1
                                  ? 'text-[#F5B971]'
                                  : 'text-[#A19A96]'
                            }`}
                          >
                            {diff > 0 ? '+' : ''}
                            {diff.toLocaleString('tr-TR', {
                              minimumFractionDigits: 1,
                              maximumFractionDigits: 1,
                            })}
                            p
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[#27221E]">
                        <div
                          className="h-full rounded-sm transition-all duration-200"
                          style={{
                            width: `${hasUserData ? userBarW : 0}%`,
                            backgroundColor: g.color,
                          }}
                        />
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-sm bg-[#27221E]/80">
                        <div
                          className="h-full rounded-sm bg-[#8C8580]"
                          style={{ width: `${proxyBarW}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quiet Editorial Divergence Note */}
            {parsedStats.totalTry > 0 && parsedStats.topDiffGroup && (
              <p className="mt-5 border-t border-[#2E2824] pt-3.5 text-[12.5px] leading-[1.55] text-[#CDC6C1]">
                En belirgin ayrışma{' '}
                <strong className="font-semibold text-[#FDF5F1]">
                  {parsedStats.topDiffGroup.shortLabel}
                </strong>{' '}
                kaleminde: mevcut referans ortalamasına kıyasla{' '}
                <strong className="font-mono-code font-semibold text-[#FDF5F1]">
                  {formatPoints(parsedStats.topDiffVal, 1)}
                </strong>{' '}
                fark.
              </p>
            )}
          </div>
        </aside>
      </form>
    </div>
  );
}
