import { useEffect, useRef, useState, type MouseEvent, type SVGProps } from 'react';
import { Menu, Printer, X } from 'lucide-react';
import type { AppPage } from '../App';
import type { WeightProfileId } from '../types';
import { formatPeriodShort } from '../utils/format';

function GithubIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}

interface HeaderProps {
  activePage: AppPage;
  latestPeriod: string;
  weightProfile: WeightProfileId;
  showSurvey: boolean;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReports: () => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
  onPrintReport?: () => void;
}

const HOME_SECTION_LINKS = [
  { hash: '#ozet', label: 'Özet' },
  { hash: '#aylik-enflasyon', label: 'Aylık' },
  { hash: '#harcama-gruplari', label: 'Gruplar' },
  { hash: '#sepet-gezgini', label: 'Sepet' },
  { hash: '#gida-webtufe', label: 'Gıda' },
  { hash: '#metodoloji', label: 'Metodoloji' },
] as const;

export function Header({
  activePage,
  latestPeriod,
  weightProfile,
  showSurvey,
  onChangeWeightProfile,
  onNavigateHome,
  onNavigateReports,
  onNavigateSurvey,
  onNavigateReferences,
  onPrintReport,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [activePage]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        window.requestAnimationFrame(() => {
          mobileMenuButtonRef.current?.focus();
        });
      }
    };
    const onOutsideClick = (event: globalThis.MouseEvent) => {
      const path = event.composedPath();
      if (mobileNavRef.current && path.includes(mobileNavRef.current)) return;
      if (mobileMenuButtonRef.current && path.includes(mobileMenuButtonRef.current)) return;
      setMobileMenuOpen(false);
    };
    const desktop = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileMenuOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    document.addEventListener('click', onOutsideClick, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      document.removeEventListener('click', onOutsideClick, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleHomeLinkClick = (
    e: MouseEvent<HTMLAnchorElement>,
    sectionHash?: string
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setMobileMenuOpen(false);
    onNavigateHome(sectionHash);
    if (sectionHash) {
      const targetId = sectionHash.replace(/^#/, '');
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          const el = document.getElementById(targetId);
          if (el) {
            if (!el.hasAttribute('tabindex')) {
              el.setAttribute('tabindex', '-1');
            }
            el.focus({ preventScroll: true });
          }
        }, 50);
      });
    }
  };

  const handleReportsClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setMobileMenuOpen(false);
    onNavigateReports();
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

  const periodBadge = formatPeriodShort(latestPeriod);

  return (
    <header className="sticky top-0 z-40 border-b border-[#352F2C] bg-[#1A1512]/95 backdrop-blur-sm no-print">
      {/* Main single-row bar */}
      <div className="mx-auto flex h-14 max-w-[1220px] items-center justify-between gap-2 px-3.5 sm:h-16 sm:gap-3 sm:px-6">
        <a
          href="/"
          onClick={(e) => handleHomeLinkClick(e)}
          className="flex shrink-0 items-center gap-2.5 rounded py-0.5 sm:gap-3"
          aria-label="hütüfe Ana Sayfa"
        >
          <span className="font-display text-[20px] font-bold tracking-[-0.04em] text-[#FDF5F1] sm:text-[22px]">
            hü<span className="text-[#B497FF]">tüfe</span>
          </span>
          <span className="hidden border-l border-[#352F2C] pl-3 font-data text-[11px] text-[#A19A96] sm:inline">
            {periodBadge}
          </span>
        </a>

        {/* Desktop primary page navigation */}
        <nav aria-label="Sayfa gezintisi" className="hidden items-center gap-1 md:flex">
          <a
            href="/"
            onClick={(e) => handleHomeLinkClick(e)}
            aria-current={activePage === 'home' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'home'
                ? 'bg-white/[0.08] text-[#FDF5F1]'
                : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
            }`}
          >
            Genel Rapor
          </a>
          <a
            href="/rapor"
            onClick={handleReportsClick}
            aria-current={activePage === 'reports' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'reports'
                ? 'bg-white/[0.08] text-[#FDF5F1]'
                : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
            }`}
          >
            Aylık Raporlar
          </a>
          {showSurvey && (
            <a
              href="/anket"
              onClick={handleSurveyClick}
              aria-current={activePage === 'survey' ? 'page' : undefined}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                activePage === 'survey'
                  ? 'bg-white/[0.08] text-[#FDF5F1]'
                  : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              Harcama Anketi
            </a>
          )}
          <a
            href="/referanslar"
            onClick={handleReferencesClick}
            aria-current={activePage === 'references' ? 'page' : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
              activePage === 'references'
                ? 'bg-white/[0.08] text-[#FDF5F1]'
                : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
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
            className="hidden h-8 w-8 items-center justify-center rounded-md text-[#B6AFAB] transition-colors hover:bg-white/[0.05] hover:text-[#FDF5F1] sm:inline-flex"
          >
            <GithubIcon className="h-4 w-4" />
          </a>

          <button
            type="button"
            onClick={() => (onPrintReport ? onPrintReport() : window.print())}
            aria-label="Editoryal PDF Raporu Yazdır"
            title="Bağımsız editoryal bülten formatında PDF yazdır"
            className="zen-btn-secondary hidden h-8 items-center gap-1.5 whitespace-nowrap px-3 text-[12px] lg:inline-flex"
          >
            <Printer className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
            PDF Rapor
          </button>

          {(activePage === 'home' || activePage === 'reports') && (
            <div className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="hidden font-data text-[11px] text-[#A19A96] sm:inline"
              >
                Ağırlık:
              </span>
              <span id="header-weight-profile-desc" className="sr-only">
                Ağırlık: Sepet ağırlık profilini Öğrenci Sepeti veya TÜİK 2026 arasında değiştirir.
              </span>
              <div
                role="group"
                aria-label="Ağırlık profili seçimi"
                aria-describedby="header-weight-profile-desc"
                className="zen-seg inline-flex items-center gap-0.5 text-[11px] sm:text-[12px]"
              >
                <button
                  type="button"
                  onClick={() => onChangeWeightProfile('student_budget')}
                  aria-pressed={weightProfile === 'student_budget'}
                  className={`min-h-[32px] whitespace-nowrap rounded-[5px] px-2.5 py-1.5 font-semibold transition-colors sm:min-h-0 sm:px-3 sm:py-1 ${
                    weightProfile === 'student_budget'
                      ? 'bg-[#FDF5F1] text-[#1A1512]'
                      : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                  }`}
                >
                  Öğrenci
                </button>
                <button
                  type="button"
                  onClick={() => onChangeWeightProfile('tuik_2026')}
                  aria-pressed={weightProfile === 'tuik_2026'}
                  className={`min-h-[32px] whitespace-nowrap rounded-[5px] px-2.5 py-1.5 font-semibold transition-colors sm:min-h-0 sm:px-3 sm:py-1 ${
                    weightProfile === 'tuik_2026'
                      ? 'bg-[#FDF5F1] text-[#1A1512]'
                      : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                  }`}
                >
                  TÜİK 2026
                </button>
              </div>
            </div>
          )}

          {/* Mobile collapsible menu toggle */}
          <button
            ref={mobileMenuButtonRef}
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-menu"
            aria-label={mobileMenuOpen ? 'Gezinti menüsünü kapat' : 'Gezinti menüsünü aç'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#352F2C] bg-white/[0.02] text-[#FDF5F1] transition-colors hover:border-white/30 hover:bg-white/[0.06] sm:h-9 sm:w-9 md:hidden"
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
          className="hidden border-t border-[#292320] bg-[#1A1512] lg:block"
        >
          <div className="mx-auto flex h-9 max-w-[1220px] items-center justify-between px-6">
            <div className="flex items-center gap-4">
              {HOME_SECTION_LINKS.map((item) => (
                <a
                  key={item.hash}
                  href={`/${item.hash}`}
                  onClick={(e) => handleHomeLinkClick(e, item.hash)}
                  className="text-[12px] font-medium text-[#A19A96] transition-colors hover:text-[#FDF5F1]"
                >
                  {item.label}
                </a>
              ))}
            </div>
            <span className="font-data text-[11px] text-[#A19A96]">
              Oca 2025 = 100 ·{' '}
              <span className="text-[#CDC6C1]">
                {weightProfile === 'student_budget' ? 'Öğrenci Sepeti' : 'TÜİK 2026 Norm.'}
              </span>
            </span>
          </div>
        </nav>
      )}

      {/* Collapsible mobile menu panel */}
      {mobileMenuOpen && (
        <nav
          ref={mobileNavRef}
          id="mobile-nav-menu"
          aria-label="Mobil gezinti menüsü"
          className="border-t border-[#2E2824] bg-[#1D1815] px-3.5 py-3 shadow-xl md:hidden"
        >
          <div className="space-y-1">
            <a
              href="/"
              onClick={(e) => handleHomeLinkClick(e)}
              aria-current={activePage === 'home' ? 'page' : undefined}
              className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-[14px] font-medium transition-colors ${
                activePage === 'home'
                  ? 'bg-white/[0.08] text-[#FDF5F1]'
                  : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              <span>Genel Rapor</span>
              <span className="font-data text-[11px] text-[#A19A96]">{periodBadge}</span>
            </a>
            <a
              href="/rapor"
              onClick={handleReportsClick}
              aria-current={activePage === 'reports' ? 'page' : undefined}
              className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-[14px] font-medium transition-colors ${
                activePage === 'reports'
                  ? 'bg-white/[0.08] text-[#FDF5F1]'
                  : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              <span>Aylık Raporlar</span>
            </a>
            {showSurvey && (
              <a
                href="/anket"
                onClick={handleSurveyClick}
                aria-current={activePage === 'survey' ? 'page' : undefined}
                className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-[14px] font-medium transition-colors ${
                  activePage === 'survey'
                    ? 'bg-white/[0.08] text-[#FDF5F1]'
                    : 'text-[#CDC6C1] hover:bg-white/[0.04] hover:text-[#FDF5F1]'
                }`}
              >
                <span>Harcama Anketi</span>
              </a>
            )}
            <a
              href="/referanslar"
              onClick={handleReferencesClick}
              aria-current={activePage === 'references' ? 'page' : undefined}
              className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-[14px] font-medium transition-colors ${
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
              <p className="mb-2 px-1 font-data text-[10px] uppercase tracking-[0.08em] text-[#A19A96]">
                Rapor Bölümleri
              </p>
              <div className="flex flex-wrap gap-1.5">
                {HOME_SECTION_LINKS.map((item) => (
                  <a
                    key={item.hash}
                    href={`/${item.hash}`}
                    onClick={(e) => handleHomeLinkClick(e, item.hash)}
                    className="inline-flex min-h-[36px] items-center rounded-md border border-[#352F2C] bg-[#1A1512] px-3 py-1.5 text-[12px] font-medium text-[#CDC6C1] hover:border-white/30 hover:text-[#FDF5F1]"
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
                if (onPrintReport) {
                  onPrintReport();
                } else {
                  window.print();
                }
              }}
              className="zen-btn-secondary inline-flex h-10 flex-1 items-center justify-center gap-1.5 text-[12.5px]"
            >
              <Printer className="h-3.5 w-3.5 text-[#B6AFAB]" aria-hidden="true" />
              PDF Yazdır
            </button>
            <a
              href="https://github.com/ahasdemir/hacettepe-price-index"
              target="_blank"
              rel="noreferrer"
              className="zen-btn-secondary inline-flex h-10 flex-1 items-center justify-center gap-1.5 text-[12.5px]"
            >
              <GithubIcon className="h-3.5 w-3.5 text-[#B6AFAB]" />
              GitHub
            </a>
          </div>
        </nav>
      )}
    </header>
  );
}
