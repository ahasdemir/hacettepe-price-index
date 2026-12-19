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

export function formatPeriodShort(period: string): string {
  const [y, m] = period.split('-');
  const idx = parseInt(m, 10) - 1;
  return `${MONTHS_TR[idx] ?? m} ${y.slice(2)}`;
}

export function formatPeriodFull(period: string): string {
  const [y, m] = period.split('-');
  const idx = parseInt(m, 10) - 1;
  return `${MONTHS_TR_FULL[idx] ?? m} ${y}`;
}

export function formatDateTR(dateStr: string): string {
  const [y, m, d] = dateStr.split('-');
  const idx = parseInt(m, 10) - 1;
  if (!d) return `${MONTHS_TR[idx] ?? m} ${y}`;
  return `${parseInt(d, 10)} ${MONTHS_TR[idx] ?? m} ${y}`;
}

export function formatPct(val: number | null | undefined, digits = 2, signed = false): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const sign = signed && val > 0 ? '+' : '';
  return `${sign}%${val.toLocaleString('tr-TR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatPoints(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toLocaleString('tr-TR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} puan`;
}

export function formatNumber(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return val.toLocaleString('tr-TR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatTRY(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const hasDecimals = Math.abs(val - Math.round(val)) > 0.001;
  return `${val.toLocaleString('tr-TR', {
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
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'webtufe':
      return {
        label: 'Web TÜFE',
        className: 'bg-[#F9EBEB] text-[#961D29] border-[#961D29]/25',
      };
    case 'press_reported':
      return {
        label: 'Basın / Duyuru',
        className: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    case 'catalog_archive':
      return {
        label: 'Katalog Arşivi',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'community_reported':
      return {
        label: 'Topluluk / Reddit',
        className: 'bg-stone-100 text-stone-700 border-stone-300',
      };
    default:
      return {
        label: 'Tahmini Aralık',
        className: 'bg-zinc-100 text-zinc-600 border-zinc-200',
      };
  }
}
