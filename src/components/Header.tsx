import { useEffect, useState, type MouseEvent } from 'react';
import { Github, Menu, Printer, X } from 'lucide-react';
import type { AppPage } from '../App';
import type { WeightProfileId } from '../types';
import { formatPeriodShort } from '../utils/format';

interface HeaderProps {
  activePage: AppPage;
  latestPeriod: string;
  weightProfile: WeightProfileId;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}

const HOME_SECTION_LINKS = [
  { hash: '#ozet', label: 'Özet' },
  { hash: '#harcama-gruplari', label: 'Gruplar' },
  { hash: '#sepet-gezgini', label: 'Sepet' },
  { hash: '#gida-webtufe', label: 'Gıda' },
  { hash: '#metodoloji', label: 'Metodoloji' },
] as const;

export function Header({
  activePage,
  latestPeriod,
  weightProfile,
  onChangeWeightProfile,
  onNavigateHome,
  onNavigateSurvey,
  onNavigateReferences,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [activePage]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const handleHomeLinkClick = (
    e: MouseEvent<HTMLAnchorElement>,
    sectionHash?: string
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setMobileMenuOpen(false);
    onNavigateHome(sectionHash);
  };

  const handleSurveyClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setMobileMenuOpen(false);
    onNavigateSurvey();
  };

  const handleReferencesClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setMobileMenuOpen(false);
    onNavigateReferences();
  };

  const periodBadge = formatPeriodShort(latestPeriod).toLocaleUpperCase('tr-TR');

  return (
    <header className="sticky top-0 z-40 border-b border-[#352F2C] bg-[#1A1512]/90 backdrop-blur-md no-print">
      {/* Main single-row bar (compact 56px on mobile, 68px on desktop) */}
      <div className="mx-auto flex h-14 max-w-[1220px] items-center justify-between gap-2 px-3.5 sm:h-[68px] sm:gap-3 sm:px-6">
        <a
          href="/"
          onClick={(e) => handleHomeLinkClick(e)}
          className="flex shrink-0 items-center gap-2 rounded-md py-0.5 sm:gap-3"
          aria-label="HÜ-TÜFE Ana Sayfa"
        >
          <span className="font-display text-[19px] font-semibold tracking-[-0.03em] text-[#FDF5F1] sm:text-[21px]">
            HÜ-<span className="text-[#B497FF]">TÜFE</span>
          </span>
          <span className="hidden items-center gap-1.5 rounded-full border border-[#352F2C] bg-white/[0.03] px-2.5 py-1 font-mono-code text-[10.5px] uppercase tracking-[0.04em] text-[#B6AFAB] sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B497FF]" aria-hidden="true" />
            {periodBadge}
          </span>
        </a>

        {/* Desktop primary page navigation */}
        <nav aria-label="Sayfa gezintisi" className="hidden items-center gap-1 md:flex">
          <a
            href="/"
            onClick={(e) => handleHomeLinkClick(e)}
            aria-current={activePage === 'home' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'home'
                ? 'bg-white/[0.09] text-[#FDF5F1]'
                : 'text-[#CDC6C1] hover:bg-white/[0.05] hover:text-[#FDF5F1]'
            }`}
          >
            Genel Rapor
          </a>
          <a
            href="/anket"
            onClick={handleSurveyClick}
            aria-current={activePage === 'survey' ? 'page' : undefined}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'survey'
                ? 'bg-[#7C4FE8]/25 text-[#FDF5F1] ring-1 ring-[#B497FF]/45'
                : 'text-[#CDC6C1] hover:bg-white/[0.05] hover:text-[#FDF5F1]'
            }`}
          >
            <span>Harcama Anketi</span>
            <span className="rounded-full bg-[#7C4FE8]/25 px-1.5 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.04em] text-[#D4C2FF]">
              Katıl
            </span>
          </a>
          <a
            href="/referanslar"
            onClick={handleReferencesClick}
            aria-current={activePage === 'references' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'references'
                ? 'bg-white/[0.09] text-[#FDF5F1]'
                : 'text-[#CDC6C1] hover:bg-white/[0.05] hover:text-[#FDF5F1]'
            }`}
          >
            Referanslar
          </a>
        </nav>

        {/* Right controls */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <a
            href="https://github.com/ahasdemir/hacettepe-price-index"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub Deposu"
            className="hidden h-9 w-9 items-center justify-center rounded-full text-[#CDC6C1] transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1] sm:inline-flex"
          >
            <Github className="h-4 w-4" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="zen-btn-secondary hidden h-9 items-center gap-1.5 whitespace-nowrap px-3.5 text-[12.5px] lg:inline-flex"
          >
            <Printer className="h-3.5 w-3.5 text-[#B6AFAB]" aria-hidden="true" />
            PDF
          </button>

          {activePage === 'home' && (
            <div
              role="group"
              aria-label="Ağırlık profili seçimi"
              className="zen-seg inline-flex items-center gap-0.5 text-[11px] sm:text-[12px]"
            >
              <button
                type="button"
                onClick={() => onChangeWeightProfile('student_budget')}
                aria-pressed={weightProfile === 'student_budget'}
                className={`whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3 sm:py-1.5 ${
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
                className={`whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3 sm:py-1.5 ${
                  weightProfile === 'tuik_2026'
                    ? 'bg-white text-[#1D1612]'
                    : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                }`}
              >
                TÜİK 2026
              </button>
            </div>
          )}

          {/* Mobile collapsible menu toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-menu"
            aria-label={mobileMenuOpen ? 'Gezinti menüsünü kapat' : 'Gezinti menüsünü aç'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#352F2C] bg-white/[0.03] text-[#FDF5F1] transition-colors hover:border-white/30 hover:bg-white/[0.07] md:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Desktop lightweight in-page jump bar (only on home) */}
      {activePage === 'home' && (
        <nav
          aria-label="Rapor içi hızlı geçiş"
          className="hidden border-t border-[#2A2420] bg-[#1A1512]/70 lg:block"
        >
          <div className="mx-auto flex h-9 max-w-[1220px] items-center justify-between px-6">
            <div className="flex items-center gap-1">
              <span className="mr-2 font-mono-code text-[10px] uppercase tracking-[0.08em] text-[#A19A96]">
                Bölümler:
              </span>
              {HOME_SECTION_LINKS.map((item) => (
                <a
                  key={item.hash}
                  href={`/${item.hash}`}
                  onClick={(e) => handleHomeLinkClick(e, item.hash)}
                  className="rounded-full px-2.5 py-1 text-[12px] font-medium text-[#B6AFAB] transition-colors hover:bg-white/[0.05] hover:text-[#FDF5F1]"
                >
                  {item.label}
                </a>
              ))}
            </div>
            <span className="font-mono-code text-[10.5px] text-[#A19A96]">
              Baz: Oca 2025 = 100 · Profil:{' '}
              <span className="text-[#D4C2FF]">
                {weightProfile === 'student_budget' ? 'Öğrenci Sepeti' : 'TÜİK 2026 Norm.'}
              </span>
            </span>
          </div>
        </nav>
      )}

      {/* Collapsible mobile menu panel */}
      {mobileMenuOpen && (
        <nav
          id="mobile-nav-menu"
          aria-label="Mobil gezinti menüsü"
          className="border-t border-[#2E2824] bg-[#1D1815] px-3.5 py-3 shadow-xl md:hidden"
        >
          <div className="space-y-1">
            <a
              href="/"
              onClick={(e) => handleHomeLinkClick(e)}
              aria-current={activePage === 'home' ? 'page' : undefined}
              className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors ${
                activePage === 'home'
                  ? 'bg-white/[0.08] text-[#FDF5F1]'
                  : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              <span>Genel Rapor</span>
              <span className="font-mono-code text-[10.5px] text-[#A19A96]">{periodBadge}</span>
            </a>
            <a
              href="/anket"
              onClick={handleSurveyClick}
              aria-current={activePage === 'survey' ? 'page' : undefined}
              className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors ${
                activePage === 'survey'
                  ? 'bg-[#7C4FE8]/25 text-[#FDF5F1]'
                  : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              <span>Harcama Anketi</span>
              <span className="rounded-full bg-[#7C4FE8]/25 px-2 py-0.5 font-mono-code text-[10px] font-semibold text-[#D4C2FF]">
                Katıl
              </span>
            </a>
            <a
              href="/referanslar"
              onClick={handleReferencesClick}
              aria-current={activePage === 'references' ? 'page' : undefined}
              className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors ${
                activePage === 'references'
                  ? 'bg-white/[0.08] text-[#FDF5F1]'
                  : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              <span>Referanslar &amp; Kaynakça</span>
            </a>
          </div>

          {activePage === 'home' && (
            <div className="mt-3 border-t border-[#2E2824] pt-3">
              <p className="mb-2 px-1 font-mono-code text-[10px] uppercase tracking-[0.08em] text-[#A19A96]">
                Rapor Bölümleri
              </p>
              <div className="flex flex-wrap gap-1.5">
                {HOME_SECTION_LINKS.map((item) => (
                  <a
                    key={item.hash}
                    href={`/${item.hash}`}
                    onClick={(e) => handleHomeLinkClick(e, item.hash)}
                    className="rounded-full border border-[#352F2C] bg-[#1A1512] px-3 py-1.5 text-[12px] font-medium text-[#CDC6C1] hover:border-white/30 hover:text-[#FDF5F1]"
                  >
                    {item.label}
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="mt-3 flex items-center gap-2 border-t border-[#2E2824] pt-3">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                window.print();
              }}
              className="zen-btn-secondary inline-flex h-9 flex-1 items-center justify-center gap-1.5 text-[12.5px]"
            >
              <Printer className="h-3.5 w-3.5 text-[#B6AFAB]" aria-hidden="true" />
              PDF Yazdır
            </button>
            <a
              href="https://github.com/ahasdemir/hacettepe-price-index"
              target="_blank"
              rel="noreferrer"
              className="zen-btn-secondary inline-flex h-9 flex-1 items-center justify-center gap-1.5 text-[12.5px]"
            >
              <Github className="h-3.5 w-3.5 text-[#B6AFAB]" aria-hidden="true" />
              GitHub
            </a>
          </div>
        </nav>
      )}
    </header>
  );
}
