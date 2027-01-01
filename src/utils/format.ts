const MONTHS_TR = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];

const MONTHS_TR_FULL = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

const YEAR_RE = /^\d{4}$/;
const TWO_DIGIT_RE = /^\d{1,2}$/;

export function getPreviousPeriod(period: string | null | undefined): string | null {
  if (!period) return null;
  const parts = period.trim().split('-');
  if (parts.length < 2) return null;
  const [yStr, mStr] = parts;
  if (!YEAR_RE.test(yStr) || !TWO_DIGIT_RE.test(mStr)) return null;
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (month < 1 || month > 12) return null;
  if (month === 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

export function formatPeriodShort(period: string | null | undefined): string {
  if (!period) return '—';
  const parts = period.trim().split('-');
  if (parts.length < 2) return '—';
  const [y, m] = parts;
  if (!YEAR_RE.test(y) || !m) return '—';
  const idx = TWO_DIGIT_RE.test(m) ? parseInt(m, 10) - 1 : -1;
  return `${MONTHS_TR[idx] ?? m} ${y.slice(2)}`;
}

export function formatPeriodFull(period: string | null | undefined): string {
  if (!period) return '—';
  const parts = period.trim().split('-');
  if (parts.length < 2) return '—';
  const [y, m] = parts;
  if (!YEAR_RE.test(y) || !m) return '—';
  const idx = TWO_DIGIT_RE.test(m) ? parseInt(m, 10) - 1 : -1;
  return `${MONTHS_TR_FULL[idx] ?? m} ${y}`;
}

export function formatDateTR(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const parts = dateStr.trim().split('-');
  if (parts.length < 2) return '—';
  const [y, m, d] = parts;
  if (!YEAR_RE.test(y) || !m) return '—';
  const idx = TWO_DIGIT_RE.test(m) ? parseInt(m, 10) - 1 : -1;
  const monthLabel = MONTHS_TR[idx] ?? m;
  if (!d) return `${monthLabel} ${y}`;
  if (!TWO_DIGIT_RE.test(d)) return '—';
  const dayNum = parseInt(d, 10);
  if (dayNum < 1 || dayNum > 31) return '—';
  return `${dayNum} ${monthLabel} ${y}`;
}

export function formatPct(val: number | null | undefined, digits = 2, signed = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const threshold = Math.pow(10, -digits) / 2;
  const normalized = Math.abs(val) < threshold ? 0 : val;
  const prefix = normalized < 0 ? '-%' : signed && normalized > 0 ? '+%' : '%';
  return `${prefix}${Math.abs(normalized).toLocaleString('tr-TR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatPoints(
  val: number | null | undefined,
  digits = 2,
  compact = false
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const threshold = Math.pow(10, -digits) / 2;
  const normalized = Math.abs(val) < threshold ? 0 : val;
  const sign = normalized < 0 ? '-' : normalized > 0 ? '+' : '';
  const unit = compact ? 'p' : 'puan';
  return `${sign}${Math.abs(normalized).toLocaleString('tr-TR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} ${unit}`;
}

export function formatNumber(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const threshold = Math.pow(10, -digits) / 2;
  const normalized = Math.abs(val) < threshold ? 0 : val;
  return normalized.toLocaleString('tr-TR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatAxisPct(val: number | null | undefined, maxDecimals = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const threshold = Math.pow(10, -maxDecimals) / 2;
  const normalized = Math.abs(val) < threshold ? 0 : val;
  const prefix = normalized < 0 ? '-%' : '%';
  return `${prefix}${Math.abs(normalized).toLocaleString('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  })}`;
}

export function formatAxisNumber(val: number | null | undefined, maxDecimals = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const threshold = Math.pow(10, -maxDecimals) / 2;
  const normalized = Math.abs(val) < threshold ? 0 : val;
  return normalized.toLocaleString('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatTRY(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const hasDecimals = Math.abs(val - Math.round(val)) > 0.001;
  const threshold = hasDecimals ? 0.005 : 0.5;
  const normalized = Math.abs(val) < threshold ? 0 : val;
  return `${normalized.toLocaleString('tr-TR', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })} ₺`;
}

export function confidenceBadgeMeta(level: string): {
  label: string;
  className: string;
} {
  switch (level) {
    case 'verified':
      return {
        label: 'Resmi / Doğrulanmış',
        className: 'bg-[#7C4FE8]/15 text-[#B497FF] border-[#B497FF]/30',
      };
    case 'webtufe':
      return {
        label: 'Web TÜFE',
        className: 'bg-[#F56665]/12 text-[#FF8A85] border-[#F56665]/30',
      };
    case 'press_reported':
      return {
        label: 'Basın / Duyuru',
        className: 'bg-[#38BDF8]/12 text-[#7DD3FC] border-[#38BDF8]/30',
      };
    case 'catalog_archive':
      return {
        label: 'Katalog Arşivi',
        className: 'bg-[#F5B971]/12 text-[#F5B971] border-[#F5B971]/30',
      };
    case 'community_reported':
      return {
        label: 'Topluluk / Reddit',
        className: 'bg-white/8 text-[#E7E0DB] border-[#544E4B]',
      };
    default:
      return {
        label: 'Tahmini Aralık',
        className: 'bg-white/5 text-[#A19A96] border-[#352F2C]',
      };
  }
}
