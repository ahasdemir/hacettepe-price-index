import { BookOpen, Github, Printer } from 'lucide-react';
import type { AppPage } from '../App';
import type { WeightProfileId } from '../types';

interface HeaderProps {
  activePage: AppPage;
  weightProfile: WeightProfileId;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReferences: () => void;
}

const HOME_NAV_LINKS = [
  { href: '#ozet', label: 'Genel Rapor' },
  { href: '#harcama-gruplari', label: 'Harcama Grupları' },
  { href: '#sepet-gezgini', label: 'Sepet Gezgini' },
  { href: '#gida-webtufe', label: 'Gıda & Web TÜFE' },
  { href: '#metodoloji', label: 'Metodoloji' },
];

export function Header({
  activePage,
  weightProfile,
  onChangeWeightProfile,
  onNavigateHome,
  onNavigateReferences,
}: HeaderProps) {
  const handleHomeLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    sectionHash?: string
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateHome(sectionHash);
  };

  const handleReferencesClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateReferences();
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#352F2C] bg-[#1A1512]/92 backdrop-blur-md no-print">
      <div className="mx-auto flex h-14 max-w-[1220px] items-center justify-between gap-2 px-3.5 sm:h-[72px] sm:gap-3 sm:px-6">
        <a
          href="/"
          onClick={(e) => handleHomeLinkClick(e)}
          className="flex shrink-0 items-center gap-2 focus:outline-none sm:gap-2.5"
          aria-label="HÜ-TÜFE Ana Sayfa"
        >
          <span className="font-display text-[20px] font-bold tracking-[-0.04em] text-[#FDF5F1] sm:text-[22px]">
            hü<span className="text-[#B497FF]">tüfe</span>
          </span>
          <span className="hidden rounded-full border border-[#352F2C] bg-[#221D1A] px-2 py-0.5 font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96] xl:inline-block">
            ARA 2026
          </span>
        </a>

        <nav aria-label="Bölüm gezintisi" className="hidden items-center gap-0.5 lg:flex">
          {HOME_NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={`/${link.href}`}
              onClick={(e) => handleHomeLinkClick(e, link.href)}
              className="whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-[#CDC6C1] transition-colors hover:bg-[#27221E] hover:text-[#FDF5F1] xl:px-3 xl:text-[13px]"
            >
              {link.label}
            </a>
          ))}
          <a
            href="/referanslar"
            onClick={handleReferencesClick}
            aria-current={activePage === 'references' ? 'page' : undefined}
            className={`ml-1 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors xl:text-[13px] ${
              activePage === 'references'
                ? 'border-[#7C4FE8]/70 bg-[#7C4FE8]/20 text-[#D4C2FF]'
                : 'border-[#352F2C] bg-[#221D1A] text-[#E7E0DB] hover:border-[#544E4B] hover:bg-[#27221E] hover:text-[#FDF5F1]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
            Referanslar
          </a>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
            className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-[#544E4B] bg-transparent px-3.5 py-2 text-[12px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E] md:inline-flex"
          >
            <Printer className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
            PDF
          </button>

          <div
            role="group"
            aria-label="Ağırlık profili seçimi"
            className="inline-flex items-center rounded-full border border-[#352F2C] bg-[#221D1A] p-0.5 text-[11.5px] sm:text-[12px]"
          >
            <button
              type="button"
              onClick={() => onChangeWeightProfile('student_budget')}
              aria-pressed={weightProfile === 'student_budget'}
              className={`whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3 sm:py-1.5 ${
                weightProfile === 'student_budget'
                  ? 'bg-[#7C4FE8] text-white'
                  : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
              }`}
            >
              Öğrenci
            </button>
            <button
              type="button"
              onClick={() => onChangeWeightProfile('tuik_2026')}
              aria-pressed={weightProfile === 'tuik_2026'}
              className={`whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3 sm:py-1.5 ${
                weightProfile === 'tuik_2026'
                  ? 'bg-[#7C4FE8] text-white'
                  : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
              }`}
            >
              TÜİK 2026
            </button>
          </div>
        </div>
      </div>

      {/* Mobile horizontal nav with clean fade edge */}
      <div className="relative border-t border-[#2B2521] bg-[#1A1512] lg:hidden">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-3.5 py-2 text-[12px] sm:px-6">
          {HOME_NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={`/${link.href}`}
              onClick={(e) => handleHomeLinkClick(e, link.href)}
              className="shrink-0 whitespace-nowrap rounded-full border border-[#352F2C] bg-[#221D1A] px-3 py-1 font-medium text-[#CDC6C1] transition-colors active:bg-[#2E2824]"
            >
              {link.label}
            </a>
          ))}
          <a
            href="/referanslar"
            onClick={handleReferencesClick}
            aria-current={activePage === 'references' ? 'page' : undefined}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 py-1 font-medium transition-colors ${
              activePage === 'references'
                ? 'border-[#7C4FE8] bg-[#7C4FE8]/25 text-[#D4C2FF]'
                : 'border-[#4A3B73] bg-[#251E2B] text-[#D4C2FF] active:bg-[#31263B]'
            }`}
          >
            <BookOpen className="h-3 w-3" aria-hidden="true" />
            Referanslar
          </a>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#1A1512] to-transparent"
        />
      </div>
    </header>
  );
}
