import { Github, Printer } from 'lucide-react';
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
  { href: '#metodoloji', label: 'Metodoloji' },
];

export function Header({ weightProfile, onChangeWeightProfile }: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[#352F2C] bg-[#1A1512]/90 backdrop-blur-md no-print">
      <div className="mx-auto flex h-[72px] max-w-[1220px] items-center justify-between gap-4 px-4 sm:px-6">
        <a
          href="#top"
          className="flex items-center gap-2.5 focus:outline-none"
          aria-label="HÜ-TÜFE Ana Sayfa"
        >
          <span className="font-display text-[22px] font-bold tracking-[-0.04em] text-[#FDF5F1]">
            hü<span className="text-[#7ADAE6]">tüfe</span>
          </span>
          <span className="hidden rounded-full border border-[#352F2C] bg-[#221D1A] px-2 py-0.5 font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96] sm:inline-block">
            ARA 2026
          </span>
        </a>

        <nav aria-label="Bölüm gezintisi" className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-full px-3.5 py-1.5 text-[13.5px] font-medium text-[#CDC6C1] transition-colors hover:bg-[#27221E] hover:text-[#FDF5F1]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <a
            href="https://github.com/ahasdemir/hacettepe-price-index"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub Deposu"
            className="hidden h-9 w-9 items-center justify-center rounded-full text-[#CDC6C1] transition-colors hover:bg-[#27221E] hover:text-[#FDF5F1] sm:inline-flex"
          >
            <Github className="h-4 w-4" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="hidden items-center gap-1.5 rounded-full border border-[#544E4B] bg-transparent px-4 py-2 text-[12.5px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E] md:inline-flex"
          >
            <Printer className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
            PDF
          </button>

          <div
            role="group"
            aria-label="Ağırlık profili seçimi"
            className="inline-flex items-center rounded-full border border-[#352F2C] bg-[#221D1A] p-0.5 text-[12px]"
          >
            <button
              type="button"
              onClick={() => onChangeWeightProfile('tuik_2026')}
              aria-pressed={weightProfile === 'tuik_2026'}
              className={`rounded-full px-3 py-1.5 font-semibold transition-colors ${
                weightProfile === 'tuik_2026'
                  ? 'bg-[#7ADAE6] text-[#1D1612]'
                  : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
              }`}
            >
              TÜİK 2026
            </button>
            <button
              type="button"
              onClick={() => onChangeWeightProfile('student_budget')}
              aria-pressed={weightProfile === 'student_budget'}
              className={`rounded-full px-3 py-1.5 font-semibold transition-colors ${
                weightProfile === 'student_budget'
                  ? 'bg-[#7ADAE6] text-[#1D1612]'
                  : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
              }`}
            >
              Öğrenci
            </button>
          </div>
        </div>
      </div>

      {/* Mobile horizontal nav */}
      <div className="border-t border-[#2B2521] bg-[#1A1512] px-4 py-2 lg:hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto text-[12px]">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="shrink-0 rounded-full border border-[#352F2C] bg-[#221D1A] px-3 py-1 font-medium text-[#CDC6C1]"
            >
              {link.label}
            </a>
          ))}
        </div>
      </div>
    </header>
  );
}
