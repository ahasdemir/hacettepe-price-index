import type { MouseEvent, SVGProps } from 'react';
import type { AppPage } from '../App';
import { formatDateTR, formatPeriodFull } from '../utils/format';

function GithubIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

function LinkedInIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77Z" />
    </svg>
  );
}

function XTwitterIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

const SOCIAL_LINKS = [
  {
    name: 'GitHub',
    href: 'https://github.com/ahasdemir',
    ariaLabel: 'Ahmet Hasdemir GitHub profili (@ahasdemir)',
    Icon: GithubIcon,
  },
  {
    name: 'LinkedIn',
    href: 'https://www.linkedin.com/in/ahasdemir/',
    ariaLabel: 'Ahmet Hasdemir LinkedIn profili (@ahasdemir)',
    Icon: LinkedInIcon,
  },
  {
    name: 'X (Twitter)',
    href: 'https://x.com/ahmethsdemir',
    ariaLabel: 'Ahmet Hasdemir X (Twitter) profili (@ahmethsdemir)',
    Icon: XTwitterIcon,
  },
] as const;

interface FooterProps {
  activePage: AppPage;
  latestPeriod: string;
  lastDataUpdated: string;
  showSurvey: boolean;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReports: () => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}

export function Footer({
  activePage,
  latestPeriod,
  lastDataUpdated,
  showSurvey,
  onNavigateHome,
  onNavigateReports,
  onNavigateSurvey,
  onNavigateReferences,
}: FooterProps) {
  const handleHomeClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateHome();
  };

  const handleReportsClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateReports();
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
    <footer className="mt-16 border-t border-[#352F2C] bg-[#1A1512] py-9 text-[12px] text-[#A19A96]">
      <div className="mx-auto flex max-w-[1220px] flex-col justify-between gap-6 px-4 sm:flex-row sm:items-end sm:px-6">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="font-display text-[17px] font-bold tracking-[-0.04em] text-[#FDF5F1]">
              hü<span className="text-[#B497FF]">tüfe</span>
            </span>
            <span className="text-[#544E4B]" aria-hidden="true">
              ·
            </span>
            <p className="text-[12.5px] leading-snug text-[#CDC6C1]">
              <strong className="font-medium text-[#FDF5F1]">Ahmet Hasdemir</strong> — Hacettepe
              Üniversitesi, İktisat &amp; Matematik
            </p>
          </div>

          <nav
            aria-label="Alt menü bağlantıları"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] no-print"
          >
            <a
              href="/"
              onClick={handleHomeClick}
              aria-current={activePage === 'home' ? 'page' : undefined}
              className={`inline-flex min-h-[36px] items-center py-1 font-medium transition-colors sm:min-h-0 sm:py-0 ${
                activePage === 'home'
                  ? 'text-[#FDF5F1] underline decoration-[#B497FF] underline-offset-4'
                  : 'text-[#B5AEA9] hover:text-[#FDF5F1]'
              }`}
            >
              Genel Rapor
            </a>
            <a
              href="/rapor"
              onClick={handleReportsClick}
              aria-current={activePage === 'reports' ? 'page' : undefined}
              className={`inline-flex min-h-[36px] items-center py-1 font-medium transition-colors sm:min-h-0 sm:py-0 ${
                activePage === 'reports'
                  ? 'text-[#FDF5F1] underline decoration-[#B497FF] underline-offset-4'
                  : 'text-[#B5AEA9] hover:text-[#FDF5F1]'
              }`}
            >
              Aylık Raporlar
            </a>
            {showSurvey && (
              <a
                href="/anket"
                onClick={handleSurveyClick}
                aria-current={activePage === 'survey' ? 'page' : undefined}
                className={`inline-flex min-h-[36px] items-center py-1 font-medium transition-colors sm:min-h-0 sm:py-0 ${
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
              className={`inline-flex min-h-[36px] items-center py-1 font-medium transition-colors sm:min-h-0 sm:py-0 ${
                activePage === 'references'
                  ? 'text-[#FDF5F1] underline decoration-[#B497FF] underline-offset-4'
                  : 'text-[#B5AEA9] hover:text-[#FDF5F1]'
              }`}
            >
              Referanslar &amp; Kaynakça
            </a>
          </nav>
        </div>

        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          <nav className="flex items-center gap-2 no-print" aria-label="Sosyal bağlantılar">
            {SOCIAL_LINKS.map(({ name, href, ariaLabel, Icon }) => (
              <a
                key={name}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={ariaLabel}
                title={name}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#352F2C] bg-[#211C19] text-[#B5AEA9] transition-colors hover:border-[#544E4B] hover:text-[#FDF5F1] sm:h-8 sm:w-8"
              >
                <Icon className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </a>
            ))}
          </nav>

          <div className="font-data text-[11px] leading-relaxed text-left sm:text-right">
            <p className="text-[#CDC6C1]">
              <a
                href="https://github.com/ahasdemir/hacettepe-price-index/blob/main/LICENSE"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[#544E4B] underline-offset-2 transition-colors hover:text-[#FDF5F1] hover:decoration-[#B497FF]"
              >
                MIT Lisansı
              </a>
              <span className="mx-1.5 text-[#544E4B]" aria-hidden="true">
                ·
              </span>
              {formatPeriodFull(latestPeriod)}
              <span className="mx-1.5 text-[#544E4B]" aria-hidden="true">
                ·
              </span>
              Güncelleme: {formatDateTR(lastDataUpdated)}
            </p>
            <p className="text-[#A19A96]">
              Bağımsız açık veri projesi · Hacettepe Üniversitesi ile resmi bağı yoktur.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
