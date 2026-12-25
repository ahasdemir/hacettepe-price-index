import type { MouseEvent } from 'react';
import type { AppPage } from '../App';
import { formatDateTR, formatPeriodFull } from '../utils/format';

interface FooterProps {
  activePage: AppPage;
  latestPeriod: string;
  lastDataUpdated: string;
  showSurvey: boolean;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}

export function Footer({
  activePage,
  latestPeriod,
  lastDataUpdated,
  showSurvey,
  onNavigateHome,
  onNavigateSurvey,
  onNavigateReferences,
}: FooterProps) {
  const handleHomeClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateHome();
  };

  const handleSurveyClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateSurvey();
  };

  const handleReferencesClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateReferences();
  };

  return (
    <footer className="mt-20 border-t border-[#352F2C] bg-[#1A1512] py-12 text-[12.5px] text-[#A19A96]">
      <div className="mx-auto flex max-w-[1220px] flex-col justify-between gap-6 px-4 sm:flex-row sm:items-end sm:px-6">
        <div>
          <p className="font-display text-[17px] font-semibold tracking-[-0.03em] text-[#FDF5F1]">
            hü<span className="text-[#B497FF]">tüfe</span>
          </p>
          <p className="mt-2 max-w-2xl leading-relaxed text-[#B5AEA9]">
            Kaynaklar: Hacettepe Üniversitesi SKSDB, GSB KYK, ABB EGO / UKOME, Ankara Minibüsçüler
            Odası, Web TÜFE (webtufe.com), TÜİK COICOP-2018 (2026), Cepte Şok / okatalog, Hacettepe
            Öğrenci Harcama Anketi ve r/Hacettepe tarihli arşivleri.
          </p>
          <nav
            aria-label="Alt menü bağlantıları"
            className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] no-print"
          >
            <a
              href="/"
              onClick={handleHomeClick}
              aria-current={activePage === 'home' ? 'page' : undefined}
              className={`font-medium transition-colors ${
                activePage === 'home'
                  ? 'text-[#FDF5F1] underline decoration-[#B497FF] underline-offset-4'
                  : 'text-[#B5AEA9] hover:text-[#FDF5F1]'
              }`}
            >
              Genel Rapor
            </a>
            {showSurvey && (
              <a
                href="/anket"
                onClick={handleSurveyClick}
                aria-current={activePage === 'survey' ? 'page' : undefined}
                className={`font-medium transition-colors ${
                  activePage === 'survey'
                    ? 'text-[#FDF5F1] underline decoration-[#B497FF] underline-offset-4'
                    : 'text-[#B5AEA9] hover:text-[#FDF5F1]'
                }`}
              >
                Harcama Anketi
              </a>
            )}
            <a
              href="/referanslar"
              onClick={handleReferencesClick}
              aria-current={activePage === 'references' ? 'page' : undefined}
              className={`font-medium transition-colors ${
                activePage === 'references'
                  ? 'text-[#FDF5F1] underline decoration-[#B497FF] underline-offset-4'
                  : 'text-[#B5AEA9] hover:text-[#FDF5F1]'
              }`}
            >
              Referanslar &amp; Kaynakça
            </a>
          </nav>
        </div>

        <div className="shrink-0 font-mono-code text-[11px] text-left sm:text-right">
          <p className="text-[#CDC6C1]">
            Bağımsız açık veri projesi · {formatPeriodFull(latestPeriod)} · Son güncelleme:{' '}
            {formatDateTR(lastDataUpdated)}
          </p>
          <p className="mt-1 text-[#A19A96]">
            Hacettepe Üniversitesi ile resmi kurumsal bağı yoktur.
          </p>
        </div>
      </div>
    </footer>
  );
}
