import type { MouseEvent } from 'react';
import type { AppPage } from '../App';
import { formatDateTR, formatPeriodFull } from '../utils/format';

interface FooterProps {
  activePage: AppPage;
  latestPeriod: string;
  lastDataUpdated: string;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}

export function Footer({
  activePage,
  latestPeriod,
  lastDataUpdated,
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
      <div className="mx-auto flex max-w-[1220px] flex-col justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="font-display text-[18px] font-semibold tracking-[-0.03em] text-[#FDF5F1]">
            HÜ-<span className="text-[#B497FF]">TÜFE</span>
          </p>
          <p className="mt-2 max-w-2xl leading-relaxed text-[#B5AEA9]">
            Kaynaklar: Cengiz &amp; Saruç (2023) geçici proxy ağırlıkları, Hacettepe Öğrenci
            Harcama Anketi, Web TÜFE (webtufe.com), TÜİK COICOP-2018 (2026), Hacettepe Üniversitesi
            SKSDB, GSB KYK, ABB EGO / UKOME, Ankara Minibüsçüler Odası, Cepte Şok / okatalog ve
            r/Hacettepe tarihli arşivleri.
          </p>
          <nav
            aria-label="Alt menü bağlantıları"
            className="mt-4 flex flex-wrap items-center gap-2.5 text-[12px] no-print"
          >
            <a
              href="/"
              onClick={handleHomeClick}
              aria-current={activePage === 'home' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-medium transition-colors ${
                activePage === 'home'
                  ? 'border-white/35 bg-white/[0.08] text-[#FDF5F1]'
                  : 'border-[#352F2C] text-[#E7E0DB] hover:border-white/35 hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              Genel Rapor
            </a>
            <a
              href="/anket"
              onClick={handleSurveyClick}
              aria-current={activePage === 'survey' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-medium transition-colors ${
                activePage === 'survey'
                  ? 'border-[#B497FF] bg-[#7C4FE8]/25 text-[#FDF5F1]'
                  : 'border-[#7C4FE8]/45 bg-[#7C4FE8]/10 text-[#D4C2FF] hover:border-[#B497FF] hover:bg-[#7C4FE8]/20'
              }`}
            >
              Harcama Anketine Katıl
              <span aria-hidden="true">→</span>
            </a>
            <a
              href="/referanslar"
              onClick={handleReferencesClick}
              aria-current={activePage === 'references' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-medium transition-colors ${
                activePage === 'references'
                  ? 'border-white/35 bg-white/[0.08] text-[#FDF5F1]'
                  : 'border-[#352F2C] text-[#E7E0DB] hover:border-white/35 hover:bg-white/[0.04] hover:text-[#FDF5F1]'
              }`}
            >
              Referanslar &amp; Kaynakça
              <span className="text-[#B497FF]" aria-hidden="true">
                →
              </span>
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
