import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { BasketExplorerSection } from './components/BasketExplorerSection';
import { FoodIntegrationSection } from './components/FoodIntegrationSection';
import { Footer } from './components/Footer';
import { GroupComparisonSection } from './components/GroupComparisonSection';
import { Header } from './components/Header';
import { HeadlineChartSection } from './components/HeadlineChartSection';
import { HeroReportCard } from './components/HeroReportCard';
import { MethodologySection } from './components/MethodologySection';
import { computeIndexReport } from './data/indexEngine';
import type { GroupId, WeightProfileId } from './types';

export type AppPage = 'home' | 'references' | 'survey' | 'not_found';
type SurveyAccessState = 'checking' | 'allowed' | 'denied';

const ReferencesPage = lazy(() =>
  import('./components/ReferencesPage').then((m) => ({ default: m.ReferencesPage }))
);

const SurveyPage = lazy(() =>
  import('./components/SurveyPage').then((m) => ({ default: m.SurveyPage }))
);

function detectInitialPage(): AppPage {
  if (typeof window === 'undefined') return 'home';
  const rawPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const hash = window.location.hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (rawPath === '/referanslar' || (rawPath === '/' && hash === 'referanslar')) {
    return 'references';
  }
  if (rawPath === '/anket' || (rawPath === '/' && hash === 'anket')) {
    return 'survey';
  }
  if (rawPath === '/' || rawPath === '/index.html') {
    return 'home';
  }
  return 'not_found';
}

interface ErrorBoundaryProps {
  children: ReactNode;
  onResetHome: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Beklenmeyen bir görüntüleme hatası oluştu.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('hütüfe ErrorBoundary:', error, info.componentStack);
  }

  handleRecoverHome = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onResetHome();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-[680px] px-4 py-16 sm:py-24">
          <div className="zen-card rounded-xl p-6 sm:p-8" role="alert">
            <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#F56665]">
              GÖRÜNTÜLEME HATASI
            </p>
            <h1 className="font-display mt-2 text-[24px] font-medium text-[#FDF5F1] sm:text-[30px]">
              Rapor bölümü yüklenirken bir sorun oluştu.
            </h1>
            <p className="mt-2.5 text-[14px] leading-relaxed text-[#CDC6C1]">
              Sayfayı yenileyebilir veya ana rapora dönebilirsiniz.
            </p>
            {this.state.errorMessage && (
              <p className="mt-3 rounded-lg border border-[#352F2C] bg-[#1A1512] px-3 py-2 font-mono-code text-[11.5px] text-[#A19A96]">
                {this.state.errorMessage}
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={this.handleRecoverHome}
                className="zen-btn-primary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
              >
                Ana Rapora Dön
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
              >
                Sayfayı Yenile
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function RouteFallback() {
  return (
    <div
      className="mx-auto max-w-[1220px] px-3.5 py-14 sm:px-6"
      role="status"
      aria-live="polite"
    >
      <div className="zen-card rounded-xl p-6 sm:p-8">
        <div className="h-3 w-36 animate-pulse rounded bg-white/10" />
        <div className="mt-4 h-8 w-2/3 animate-pulse rounded bg-white/10" />
        <div className="mt-3 h-4 w-1/2 animate-pulse rounded bg-white/10" />
        <p className="mt-5 font-mono-code text-[12px] text-[#A19A96]">Sayfa yükleniyor…</p>
      </div>
    </div>
  );
}

const INLINE_EXTERNAL_LINK_CLASS =
  'font-medium text-[#B497FF] underline decoration-[#B497FF]/45 underline-offset-4 transition-colors hover:text-[#D4C2FF]';

function SurveyCampusOnlyCard({
  isRechecking,
  recheckCount,
  onRecheckAccess,
  onNavigateHome,
  onNavigateReferences,
}: {
  isRechecking: boolean;
  recheckCount: number;
  onRecheckAccess: () => void;
  onNavigateHome: () => void;
  onNavigateReferences: () => void;
}) {
  const handleLink = (e: MouseEvent<HTMLAnchorElement>, fn: () => void) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    fn();
  };

  return (
    <div className="mx-auto max-w-[680px] px-4 py-16 sm:py-24">
      <section className="zen-card rounded-xl p-6 sm:p-8">
        <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
          404 · SAYFA BULUNAMADI (ŞİMDİLİK)
        </p>
        <h1 className="font-display mt-2 text-[28px] font-medium leading-[1.12] tracking-[-0.024em] text-[#FDF5F1] sm:text-[36px]">
          Üzgünüm, böyle bir sayfa yok.
        </h1>
        <p className="mt-3.5 text-[14.5px] leading-[1.68] text-[#CDC6C1]">
          En azından şu an bağlandığın yerden bakınca yok gibi görünüyor. Ama Hacettepe
          öğrencisiysen ve kampüsteki{' '}
          <a
            href="https://eduroam.hacettepe.edu.tr/"
            target="_blank"
            rel="noreferrer"
            className={INLINE_EXTERNAL_LINK_CLASS}
          >
            Eduroam
          </a>{' '}
          ya da{' '}
          <a
            href="https://bidb.hacettepe.edu.tr/tr/kablosuz"
            target="_blank"
            rel="noreferrer"
            className={INLINE_EXTERNAL_LINK_CLASS}
          >
            Hacettepe
          </a>{' '}
          kablosuz ağlarından birine bağlanıp tekrar bakarsan, bu sayfa bir anda gerçekten var
          olabilir.
        </p>

        <div className="mt-4 rounded-lg border border-[#2E2824] bg-[#16120F] p-4 text-[13.5px] leading-[1.65] text-[#B5AEA9]">
          <p>
            <strong className="font-medium text-[#FDF5F1]">Kampüs dışındaysan da bir yolu var:</strong>{' '}
            <a
              href="https://bidb.hacettepe.edu.tr/tr/VPN"
              target="_blank"
              rel="noreferrer"
              className={INLINE_EXTERNAL_LINK_CLASS}
            >
              Hacettepe VPN
            </a>{' '}
            üzerinden kampüs ağına bağlanıp bu sayfayı yenileyebilirsin. Kütüphane erişiminden
            aşina olduğun{' '}
            <a
              href="https://bidb.hacettepe.edu.tr/tr/proxy"
              target="_blank"
              rel="noreferrer"
              className={INLINE_EXTERNAL_LINK_CLASS}
            >
              Hacettepe Proxy
            </a>{' '}
            rehberi de burada; ancak tüm trafiği kampüs IP’sine taşıyan VPN bu sayfa için en kesin
            yöntem.
          </p>
        </div>

        {recheckCount > 0 && !isRechecking && (
          <p
            role="status"
            aria-live="polite"
            className="mt-3.5 font-mono-code text-[11.5px] text-[#F5B971]"
          >
            Hâlâ Hacettepe ağı dışında görünüyorsun — Wi-Fi veya VPN bağlandıktan sonra tekrar
            deneyebilirsin.
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="/"
            onClick={(e) => handleLink(e, onNavigateHome)}
            className="zen-btn-primary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
          >
            Ana Rapora Dön
          </a>
          <button
            type="button"
            onClick={onRecheckAccess}
            disabled={isRechecking}
            className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px] disabled:opacity-60"
          >
            {isRechecking ? 'Kontrol ediliyor…' : 'Tekrar Kontrol Et'}
          </button>
          <a
            href="/referanslar"
            onClick={(e) => handleLink(e, onNavigateReferences)}
            className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
          >
            Referanslar
          </a>
        </div>
      </section>
    </div>
  );
}

function NotFoundCard({
  showSurvey,
  onNavigateHome,
  onNavigateSurvey,
  onNavigateReferences,
}: {
  showSurvey: boolean;
  onNavigateHome: () => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}) {
  const handleLink = (e: MouseEvent<HTMLAnchorElement>, fn: () => void) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    fn();
  };

  return (
    <div className="mx-auto max-w-[680px] px-4 py-16 sm:py-24">
      <section className="zen-card rounded-xl p-6 sm:p-8">
        <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
          404 · SAYFA BULUNAMADI
        </p>
        <h1 className="font-display mt-2 text-[28px] font-medium leading-[1.12] tracking-[-0.024em] text-[#FDF5F1] sm:text-[36px]">
          Aradığınız sayfa bulunamadı.
        </h1>
        <p className="mt-3 text-[14.5px] leading-relaxed text-[#CDC6C1]">
          {showSurvey
            ? 'Bağlantı değişmiş veya hatalı yazılmış olabilir. Ana rapora, öğrenci harcama anketine ya da akademik kaynakça sayfasına doğrudan geçebilirsiniz.'
            : 'Bağlantı değişmiş veya hatalı yazılmış olabilir. Ana rapora ya da akademik kaynakça sayfasına doğrudan geçebilirsiniz.'}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="/"
            onClick={(e) => handleLink(e, onNavigateHome)}
            className="zen-btn-primary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
          >
            Ana Rapora Dön
          </a>
          {showSurvey && (
            <a
              href="/anket"
              onClick={(e) => handleLink(e, onNavigateSurvey)}
              className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
            >
              Harcama Anketi
            </a>
          )}
          <a
            href="/referanslar"
            onClick={(e) => handleLink(e, onNavigateReferences)}
            className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
          >
            Referanslar
          </a>
        </div>
      </section>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<AppPage>(() => detectInitialPage());
  const [surveyAccess, setSurveyAccess] = useState<SurveyAccessState>('checking');
  const [isRecheckingSurvey, setIsRecheckingSurvey] = useState(false);
  const [surveyRecheckCount, setSurveyRecheckCount] = useState(0);
  const [weightProfile, setWeightProfile] = useState<WeightProfileId>('student_budget');
  const [focusedGroup, setFocusedGroup] = useState<{
    groupId: GroupId | null;
    subgroupId: string | null;
    nonce: number;
  }>({ groupId: null, subgroupId: null, nonce: 0 });

  const mainRef = useRef<HTMLElement | null>(null);
  const hasMountedRef = useRef(false);
  const recheckAbortRef = useRef<AbortController | null>(null);

  const showSurvey = surveyAccess === 'allowed';
  const effectivePage: AppPage =
    page === 'survey' && surveyAccess === 'denied' ? 'not_found' : page;

  const report = useMemo(() => computeIndexReport(weightProfile), [weightProfile]);

  const checkSurveyAccess = useCallback(async (signal?: AbortSignal): Promise<boolean> => {
    try {
      const res = await fetch('/api/survey', {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { ok?: unknown; eligible?: unknown };
      return data.ok === true && data.eligible === true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    checkSurveyAccess(controller.signal).then((eligible) => {
      if (!controller.signal.aborted) {
        setSurveyAccess(eligible ? 'allowed' : 'denied');
      }
    });

    return () => {
      controller.abort();
      recheckAbortRef.current?.abort();
    };
  }, [checkSurveyAccess]);

  const handleRecheckSurveyAccess = useCallback(() => {
    recheckAbortRef.current?.abort();
    const controller = new AbortController();
    recheckAbortRef.current = controller;
    setIsRecheckingSurvey(true);

    checkSurveyAccess(controller.signal).then((eligible) => {
      if (controller.signal.aborted) return;
      setSurveyAccess(eligible ? 'allowed' : 'denied');
      setIsRecheckingSurvey(false);
      if (!eligible) {
        setSurveyRecheckCount((c) => c + 1);
      }
    });
  }, [checkSurveyAccess]);

  useEffect(() => {
    const syncFromLocation = () => {
      setPage(detectInitialPage());
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, []);

  useEffect(() => {
    if (page === 'survey' && surveyAccess === 'checking') {
      document.title = 'hütüfe · Hacettepe Öğrenci Fiyat Endeksi';
      return;
    }
    switch (effectivePage) {
      case 'references':
        document.title = 'Referanslar & Akademik Kaynakça · hütüfe';
        break;
      case 'survey':
        document.title = 'Harcama Anketi · hütüfe';
        break;
      case 'not_found':
        document.title = 'Sayfa Bulunamadı · hütüfe';
        break;
      default:
        document.title = 'hütüfe · Hacettepe Öğrenci Fiyat Endeksi';
    }
  }, [effectivePage, page, surveyAccess]);

  // Move keyboard/screen-reader focus to <main> whenever the active route changes
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [effectivePage]);

  const navigateToReferences = useCallback(() => {
    if (window.location.pathname !== '/referanslar') {
      window.history.pushState({ page: 'references' }, '', '/referanslar');
    }
    setPage('references');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToSurvey = useCallback(() => {
    if (!showSurvey) return;
    if (window.location.pathname !== '/anket') {
      window.history.pushState({ page: 'survey' }, '', '/anket');
    }
    setPage('survey');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [showSurvey]);

  const navigateToHome = useCallback((sectionHash?: string) => {
    const targetUrl = sectionHash ? `/${sectionHash}` : '/';
    if (window.location.pathname !== '/' || window.location.hash !== (sectionHash ?? '')) {
      window.history.pushState({ page: 'home' }, '', targetUrl);
    }
    setPage('home');

    if (sectionHash) {
      const id = sectionHash.replace(/^#/, '');
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          const el = document.getElementById(id);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }, 30);
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleSelectGroupInExplorer = useCallback(
    (groupId: GroupId, subgroupId?: string | null) => {
      setFocusedGroup((prev) => ({
        groupId,
        subgroupId: subgroupId ?? null,
        nonce: prev.nonce + 1,
      }));
      const el = document.getElementById('sepet-gezgini');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    []
  );

  return (
    <div className="min-h-screen bg-[#1A1512] text-[#FDF5F1]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-[#7C4FE8] focus:px-4 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-white focus:shadow-lg no-print"
      >
        Ana içeriğe atla
      </a>

      <Header
        activePage={effectivePage}
        latestPeriod={report.latestPeriod}
        weightProfile={weightProfile}
        showSurvey={showSurvey}
        onChangeWeightProfile={setWeightProfile}
        onNavigateHome={navigateToHome}
        onNavigateSurvey={navigateToSurvey}
        onNavigateReferences={navigateToReferences}
      />

      <main id="main-content" ref={mainRef} tabIndex={-1} className="focus:outline-none">
        <ErrorBoundary onResetHome={() => navigateToHome()}>
          {page === 'references' ? (
            <Suspense fallback={<RouteFallback />}>
              <ReferencesPage
                report={report}
                showSurvey={showSurvey}
                onNavigateHome={navigateToHome}
                onNavigateSurvey={navigateToSurvey}
              />
            </Suspense>
          ) : page === 'survey' ? (
            surveyAccess === 'checking' ? (
              <RouteFallback />
            ) : surveyAccess === 'allowed' ? (
              <Suspense fallback={<RouteFallback />}>
                <SurveyPage onNavigateHome={() => navigateToHome()} />
              </Suspense>
            ) : (
              <SurveyCampusOnlyCard
                isRechecking={isRecheckingSurvey}
                recheckCount={surveyRecheckCount}
                onRecheckAccess={handleRecheckSurveyAccess}
                onNavigateHome={() => navigateToHome()}
                onNavigateReferences={navigateToReferences}
              />
            )
          ) : page === 'not_found' ? (
            <NotFoundCard
              showSurvey={showSurvey}
              onNavigateHome={() => navigateToHome()}
              onNavigateSurvey={navigateToSurvey}
              onNavigateReferences={navigateToReferences}
            />
          ) : (
            <div className="mx-auto max-w-[1220px] space-y-12 px-3.5 pb-14 sm:space-y-16 sm:px-6 sm:pb-16">
              <HeroReportCard
                report={report}
                showSurvey={showSurvey}
                onSelectGroupInExplorer={handleSelectGroupInExplorer}
                onNavigateSurvey={navigateToSurvey}
                onNavigateReferences={navigateToReferences}
              />
              <HeadlineChartSection report={report} />
              <GroupComparisonSection
                report={report}
                onSelectGroupInExplorer={handleSelectGroupInExplorer}
              />
              <BasketExplorerSection
                report={report}
                focusedGroupId={focusedGroup.groupId}
                focusedSubgroupId={focusedGroup.subgroupId}
                focusNonce={focusedGroup.nonce}
              />
              <FoodIntegrationSection
                report={report}
                onSelectSubgroupInExplorer={handleSelectGroupInExplorer}
              />
              <MethodologySection
                report={report}
                showSurvey={showSurvey}
                onChangeWeightProfile={setWeightProfile}
                onNavigateSurvey={navigateToSurvey}
                onNavigateReferences={navigateToReferences}
              />
            </div>
          )}
        </ErrorBoundary>
      </main>

      <Footer
        activePage={effectivePage}
        latestPeriod={report.latestPeriod}
        lastDataUpdated={report.lastDataUpdated}
        showSurvey={showSurvey}
        onNavigateHome={navigateToHome}
        onNavigateSurvey={navigateToSurvey}
        onNavigateReferences={navigateToReferences}
      />
    </div>
  );
}
