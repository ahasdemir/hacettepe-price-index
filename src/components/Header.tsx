import { Printer, TrendingUp } from 'lucide-react';
import type { WeightProfileId } from '../types';

interface HeaderProps {
  weightProfile: WeightProfileId;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
}

const NAV_LINKS = [
  { href: '#ozet', label: 'Genel Rapor' },
  { href: '#harcama-gruplari', label: 'Harcama Grupları' },
  { href: '#sepet-gezgini', label: 'Sepet Gezgini' },
  { href: '#gida-webtufe', label: 'Gıda & Web TÜFE' },
  { href: '#metodoloji', label: 'Ağırlıklar & Metodoloji' },
];

export function Header({ weightProfile, onChangeWeightProfile }: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[#E8E3DB] bg-white/95 backdrop-blur-sm no-print">
      <div className="mx-auto flex max-w-[1220px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <a href="#top" className="flex items-center gap-2.5 focus:outline-none">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#961D29] text-white">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="leading-tight">
            <span className="block text-[15px] font-bold tracking-tight text-[#18181B]">
              HÜ-TÜFE
            </span>
            <span className="hidden text-[11px] font-medium text-[#71717A] sm:block">
              Hacettepe Fiyat Endeksi
            </span>
          </div>
        </a>

        <nav aria-label="Bölüm gezintisi" className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-md px-3 py-1.5 text-[13px] font-medium text-[#52525B] transition-colors hover:bg-[#F3F0EA] hover:text-[#18181B]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Ağırlık profili seçimi"
            className="flex items-center rounded-lg border border-[#E8E3DB] bg-[#FAF8F5] p-0.5 text-[12px]"
          >
            <button
              type="button"
              onClick={() => onChangeWeightProfile('tuik_2026')}
              aria-pressed={weightProfile === 'tuik_2026'}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                weightProfile === 'tuik_2026'
                  ? 'bg-[#961D29] text-white'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              TÜİK 2026
            </button>
            <button
              type="button"
              onClick={() => onChangeWeightProfile('student_budget')}
              aria-pressed={weightProfile === 'student_budget'}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                weightProfile === 'student_budget'
                  ? 'bg-[#961D29] text-white'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Öğrenci Sepeti
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="hidden items-center gap-1.5 rounded-lg border border-[#E8E3DB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#3F3F46] transition-colors hover:bg-[#F3F0EA] sm:inline-flex"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Yazdır / PDF
          </button>
        </div>
      </div>

      {/* Mobile compact section ribbon */}
      <div className="border-t border-[#F0ECE4] bg-[#FAF8F5] px-4 py-1.5 lg:hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto text-[12px]">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="shrink-0 rounded-full border border-[#E8E3DB] bg-white px-2.5 py-1 font-medium text-[#52525B]"
            >
              {link.label}
            </a>
          ))}
        </div>
      </div>
    </header>
  );
}
