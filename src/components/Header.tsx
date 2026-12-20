import { Github, Printer } from 'lucide-react';
import type { AppPage } from '../App';
import type { WeightProfileId } from '../types';

interface HeaderProps {
  activePage: AppPage;
  weightProfile: WeightProfileId;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReferences: () => void;
}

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
    <header className="sticky top-0 z-40 border-b border-[#352F2C] bg-[#1A1512]/88 backdrop-blur-md no-print">
      <div className="mx-auto flex h-14 max-w-[1220px] items-center justify-between gap-2 px-3.5 sm:h-[72px] sm:gap-3 sm:px-6">
        <a
          href="/"
          onClick={(e) => handleHomeLinkClick(e)}
          className="flex shrink-0 items-center gap-2 focus:outline-none sm:gap-3"
          aria-label="HÜ-TÜFE Ana Sayfa"
        >
          <span className="font-display text-[20px] font-semibold tracking-[-0.04em] text-[#FDF5F1] sm:text-[22px]">
            hü<span className="text-[#B497FF]">tüfe</span>
          </span>
          <span className="hidden items-center gap-1.5 rounded-full border border-[#352F2C] bg-white/[0.03] px-2.5 py-1 font-mono-code text-[10.5px] uppercase tracking-[0.04em] text-[#B6AFAB] sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B497FF]" aria-hidden="true" />
            ARA 2026
          </span>
        </a>

        <nav aria-label="Sayfa gezintisi" className="hidden items-center gap-1 md:flex">
          <a
            href="/"
            onClick={(e) => handleHomeLinkClick(e)}
            aria-current={activePage === 'home' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'home'
                ? 'bg-white/[0.08] text-[#FDF5F1]'
                : 'text-white/75 hover:bg-white/[0.05] hover:text-[#FDF5F1]'
            }`}
          >
            Genel Rapor
          </a>
          <a
            href="/referanslar"
            onClick={handleReferencesClick}
            aria-current={activePage === 'references' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'references'
                ? 'bg-white/[0.08] text-[#FDF5F1]'
                : 'text-white/75 hover:bg-white/[0.05] hover:text-[#FDF5F1]'
            }`}
          >
            Referanslar
          </a>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <a
            href="https://github.com/ahasdemir/hacettepe-price-index"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub Deposu"
            className="hidden h-9 w-9 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1] sm:inline-flex"
          >
            <Github className="h-4 w-4" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="zen-btn-secondary hidden h-9 items-center gap-1.5 whitespace-nowrap px-4 text-[12.5px] md:inline-flex"
          >
            <Printer className="h-3.5 w-3.5 text-[#B6AFAB]" aria-hidden="true" />
            PDF
          </button>

          <div
            role="group"
            aria-label="Ağırlık profili seçimi"
            className="zen-seg inline-flex items-center gap-0.5 text-[11.5px] sm:text-[12px]"
          >
            <button
              type="button"
              onClick={() => onChangeWeightProfile('student_budget')}
              aria-pressed={weightProfile === 'student_budget'}
              className={`whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3.5 sm:py-1.5 ${
                weightProfile === 'student_budget'
                  ? 'bg-white text-[#1D1612]'
                  : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
              }`}
            >
              Öğrenci
            </button>
            <button
              type="button"
              onClick={() => onChangeWeightProfile('tuik_2026')}
              aria-pressed={weightProfile === 'tuik_2026'}
              className={`whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3.5 sm:py-1.5 ${
                weightProfile === 'tuik_2026'
                  ? 'bg-white text-[#1D1612]'
                  : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
              }`}
            >
              TÜİK 2026
            </button>
          </div>
        </div>
      </div>

      {/* Mobile page switcher */}
      <nav
        aria-label="Mobil sayfa gezintisi"
        className="border-t border-[#2B2521] bg-[#1A1512] md:hidden"
      >
        <div className="flex items-center gap-1 px-3.5 py-1.5 text-[12px] sm:px-6">
          <a
            href="/"
            onClick={(e) => handleHomeLinkClick(e)}
            aria-current={activePage === 'home' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-full px-3 py-1 font-medium transition-colors ${
              activePage === 'home'
                ? 'bg-white/[0.08] text-[#FDF5F1]'
                : 'text-[#A19A96] active:bg-white/[0.06] active:text-[#FDF5F1]'
            }`}
          >
            Genel Rapor
          </a>
          <a
            href="/referanslar"
            onClick={handleReferencesClick}
            aria-current={activePage === 'references' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-full px-3 py-1 font-medium transition-colors ${
              activePage === 'references'
                ? 'bg-white/[0.08] text-[#FDF5F1]'
                : 'text-[#A19A96] active:bg-white/[0.06] active:text-[#FDF5F1]'
            }`}
          >
            Referanslar
          </a>
        </div>
      </nav>
    </header>
  );
}
