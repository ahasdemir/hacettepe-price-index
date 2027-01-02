import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ErrorInfo,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import type { EditorialPrintReportProps } from './components/EditorialPrintReport';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import {
  getCachedPublicReport,
  getCachedReportMeta,
  loadPublicReport,
  loadReportMeta,
  prefetchPublicReport,
} from './data/reportClient';
import type {
  GroupId,
  PublicIndexReport,
  ReportMeta,
  WeightProfileId,
} from './types';
import { formatPct, formatPeriodFull } from './utils/format';
import {
  buildEditorialPdfFilename,
  buildEditorialPdfPath,
  buildReportPath,
} from './utils/pdfRoute';

export type AppPage = 'home' | 'reports' | 'report_pdf' | 'references' | 'survey' | 'not_found';
type SurveyAccessState = 'checking' | 'allowed' | 'denied' | 'error';

const WEIGHT_PROFILE_STORAGE_KEY = 'hutufe_weight_profile';
const ROUTE_HASHES = new Set(['rapor', 'referanslar', 'anket']);

const HomePage = lazy(() =>
  import('./components/HomePage').then((m) => ({ default: m.HomePage }))
);

const EditorialPdfPage = lazy(() =>
  import('./components/EditorialPdfPage').then((m) => ({ default: m.EditorialPdfPage }))
);

const ReportsPage = lazy(() =>
  import('./components/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);

const ReferencesPage = lazy(() =>
  import('./components/ReferencesPage').then((m) => ({ default: m.ReferencesPage }))
);

const SurveyPage = lazy(() =>
  import('./components/SurveyPage').then((m) => ({ default: m.SurveyPage }))
);

let cachedEditorialPrintComponent: ComponentType<EditorialPrintReportProps> | null = null;
let editorialPrintComponentPromise: Promise<ComponentType<EditorialPrintReportProps>> | null = null;

function loadEditorialPrintComponent(): Promise<ComponentType<EditorialPrintReportProps>> {
  if (cachedEditorialPrintComponent) {
    return Promise.resolve(cachedEditorialPrintComponent);
  }
  if (!editorialPrintComponentPromise) {
    editorialPrintComponentPromise = import('./components/EditorialPrintReport')
      .then((m) => {
        cachedEditorialPrintComponent = m.EditorialPrintReport;
        return m.EditorialPrintReport;
      })
      .finally(() => {
        editorialPrintComponentPromise = null;
      });
  }
  return editorialPrintComponentPromise;
}

function getAlternateWeightProfile(profile: WeightProfileId): WeightProfileId {
  return profile === 'student_budget' ? 'tuik_2026' : 'student_budget';
}

function isValidWeightProfile(val: string | null): val is WeightProfileId {
  return val === 'student_budget' || val === 'tuik_2026';
}

function readWeightProfileFromUrl(): WeightProfileId | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('agirlik');
  return isValidWeightProfile(param) ? param : null;
}

function detectInitialWeightProfile(initialPage: AppPage): WeightProfileId {
  if (typeof window === 'undefined') return 'student_budget';
  if (initialPage === 'home') {
    const fromUrl = readWeightProfileFromUrl();
    if (fromUrl) return fromUrl;
  }
  try {
    const stored = window.localStorage.getItem(WEIGHT_PROFILE_STORAGE_KEY);
    if (isValidWeightProfile(stored)) return stored;
  } catch {
    // Ignore storage access errors in restricted/private contexts
  }
  return 'student_budget';
}

interface RouteState {
  page: AppPage;
  reportPeriod: string | null;
}

function extractSectionHashId(rawHash: string): string | null {
  const cleaned = rawHash.replace(/^#\/?/, '').replace(/\/+$/, '').trim();
  if (!cleaned || ROUTE_HASHES.has(cleaned) || cleaned.startsWith('rapor/')) return null;
  return cleaned;
}

function parseReportSubpath(rawRest: string): RouteState {
  if (rawRest === 'pdf') {
    return { page: 'report_pdf', reportPeriod: null };
  }
  if (rawRest.endsWith('/pdf')) {
    const periodPart = rawRest.slice(0, -'/pdf'.length);
    if (!periodPart || periodPart.includes('/')) {
      return { page: 'not_found', reportPeriod: null };
    }
    try {
      return { page: 'report_pdf', reportPeriod: decodeURIComponent(periodPart) };
    } catch {
      return { page: 'not_found', reportPeriod: null };
    }
  }
  if (rawRest.includes('/')) {
    return { page: 'not_found', reportPeriod: null };
  }
  try {
    return { page: 'reports', reportPeriod: decodeURIComponent(rawRest) || null };
  } catch {
    return { page: 'not_found', reportPeriod: null };
  }
}

function detectInitialRoute(): RouteState {
  if (typeof window === 'undefined') return { page: 'home', reportPeriod: null };
  const rawPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const hash = window.location.hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (rawPath === '/rapor' || (rawPath === '/' && hash === 'rapor')) {
    return { page: 'reports', reportPeriod: null };
  }
  if (rawPath.startsWith('/rapor/')) {
    return parseReportSubpath(rawPath.slice('/rapor/'.length));
  }
  if (rawPath === '/' && hash.startsWith('rapor/')) {
    return parseReportSubpath(hash.slice('rapor/'.length));
  }
  if (rawPath === '/referanslar' || (rawPath === '/' && hash === 'referanslar')) {
    return { page: 'references', reportPeriod: null };
  }
  if (rawPath === '/anket' || (rawPath === '/' && hash === 'anket')) {
    return { page: 'survey', reportPeriod: null };
  }
  if (rawPath === '/' || rawPath === '/index.html') {
    return { page: 'home', reportPeriod: null };
  }
  return { page: 'not_found', reportPeriod: null };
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
            <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#F56665]">
              GÖRÜNTÜLEME HATASI
            </p>
            <h1 className="font-display mt-2 text-[24px] font-medium text-[#FDF5F1] sm:text-[30px]">
              Rapor bölümü yüklenirken bir sorun oluştu.
            </h1>
            <p className="mt-2.5 text-[14px] leading-relaxed text-[#CDC6C1]">
              Sayfayı yenileyebilir veya ana rapora dönebilirsiniz.
            </p>
            {this.state.errorMessage && (
              <p className="mt-3 rounded-lg border border-[#352F2C] bg-[#1A1512] px-3 py-2 font-data text-[11.5px] text-[#A19A96]">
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
        <p className="mt-5 font-data text-[12px] text-[#A19A96]">Sayfa yükleniyor…</p>
      </div>
    </div>
  );
}

function DataValidationErrorCard({ errorMessage }: { errorMessage: string }) {
  return (
    <div className="mx-auto max-w-[680px] px-4 py-16 sm:py-24">
      <div className="zen-card rounded-xl p-6 sm:p-8" role="alert">
        <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#F56665]">
          VERİ DOĞRULAMA HATASI
        </p>
        <h1 className="font-display mt-2 text-[24px] font-medium text-[#FDF5F1] sm:text-[30px]">
          Rapor verisi doğrulanamadı.
        </h1>
        <p className="mt-2.5 text-[14px] leading-relaxed text-[#CDC6C1]">
          Veri dosyaları beklenen şemayla uyuşmuyor veya eksik görünüyor. Lütfen sayfayı
          yenileyin; sorun sürerse veri güncelleme hattının son çalışmasını kontrol edin.
        </p>
        {errorMessage && (
          <p className="mt-3 rounded-lg border border-[#352F2C] bg-[#1A1512] px-3 py-2 font-data text-[11.5px] break-words text-[#A19A96]">
            {errorMessage}
          </p>
        )}
        <div className="mt-6">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="zen-btn-primary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
          >
            Sayfayı Yenile
          </button>
        </div>
      </div>
    </div>
  );
}

const INLINE_EXTERNAL_LINK_CLASS =
  'font-medium text-[#B497FF] underline decoration-[#B497FF]/45 underline-offset-4 transition-colors hover:text-[#D4C2FF]';

function SurveyCampusOnlyCard({
  accessState,
  isRechecking,
  recheckCount,
  onRecheckAccess,
  onNavigateHome,
  onNavigateReferences,
}: {
  accessState: 'denied' | 'error';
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

  if (accessState === 'error') {
    return (
      <div className="mx-auto max-w-[680px] px-4 py-16 sm:py-24">
        <section className="zen-card rounded-xl p-6 sm:p-8" role="alert">
          <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#F5B971]">
            GEÇİCİ BAĞLANTI HATASI
          </p>
          <h1 className="font-display mt-2 text-[28px] font-medium leading-[1.12] tracking-[-0.024em] text-[#FDF5F1] sm:text-[34px]">
            Kampüs doğrulaması şu an yapılamıyor.
          </h1>
          <p className="mt-3.5 text-[14.5px] leading-[1.68] text-[#CDC6C1]">
            Kampüs ağı doğrulama servisine geçici olarak ulaşılamadığı için erişim durumunuz
            kontrol edilemedi. Hacettepe kampüs ağında veya VPN üzerindeyseniz lütfen bağlantınızı
            kontrol edip tekrar deneyiniz.
          </p>

          {recheckCount > 0 && !isRechecking && (
            <p
              role="status"
              aria-live="polite"
              className="mt-3.5 font-data text-[11.5px] text-[#F5B971]"
            >
              Kampüs doğrulaması hâlâ tamamlanamıyor — lütfen kısa bir süre sonra tekrar deneyiniz.
            </p>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onRecheckAccess}
              disabled={isRechecking}
              className="zen-btn-primary inline-flex h-10 items-center justify-center px-5 text-[13.5px] disabled:opacity-60"
            >
              {isRechecking ? 'Kontrol ediliyor…' : 'Tekrar Dene'}
            </button>
            <a
              href="/"
              onClick={(e) => handleLink(e, onNavigateHome)}
              className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
            >
              Ana Rapora Dön
            </a>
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

  return (
    <div className="mx-auto max-w-[680px] px-4 py-16 sm:py-24">
      <section className="zen-card rounded-xl p-6 sm:p-8">
        <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
          KAMPÜS AĞI GEREKLİ · ERİŞİM KISITLI
        </p>
        <h1 className="font-display mt-2 text-[28px] font-medium leading-[1.12] tracking-[-0.024em] text-[#FDF5F1] sm:text-[34px]">
          Bu anket yalnızca Hacettepe kampüs ağından doldurulabilir.
        </h1>
        <p className="mt-3.5 text-[14.5px] leading-[1.68] text-[#CDC6C1]">
          Anket verilerinin yalnızca Hacettepe Üniversitesi öğrencilerine ait olmasını doğrulamak
          amacıyla erişim kampüs ağıyla sınırlandırılmıştır. Kampüste bulunuyorsanız{' '}
          <a
            href="https://eduroam.hacettepe.edu.tr/"
            target="_blank"
            rel="noreferrer"
            className={INLINE_EXTERNAL_LINK_CLASS}
          >
            eduroam
          </a>{' '}
          veya{' '}
          <a
            href="https://bidb.hacettepe.edu.tr/tr/kablosuz"
            target="_blank"
            rel="noreferrer"
            className={INLINE_EXTERNAL_LINK_CLASS}
          >
            HACETTEPE
          </a>{' '}
          kablosuz ağlarından birine bağlanarak tekrar deneyebilirsiniz.
        </p>

        <div className="mt-4 rounded-lg border border-[#2E2824] bg-[#16120F] p-4 text-[13.5px] leading-[1.65] text-[#B5AEA9]">
          <p>
            <strong className="font-medium text-[#FDF5F1]">Kampüs dışındaysanız:</strong>{' '}
            <a
              href="https://bidb.hacettepe.edu.tr/tr/VPN"
              target="_blank"
              rel="noreferrer"
              className={INLINE_EXTERNAL_LINK_CLASS}
            >
              Hacettepe VPN
            </a>{' '}
            üzerinden kampüs ağına bağlanıp bu sayfayı yenileyebilir veya erişimi yeniden kontrol
            edebilirsiniz. Kütüphane erişiminde kullanılan{' '}
            <a
              href="https://bidb.hacettepe.edu.tr/tr/proxy"
              target="_blank"
              rel="noreferrer"
              className={INLINE_EXTERNAL_LINK_CLASS}
            >
              Hacettepe Proxy
            </a>{' '}
            rehberi de mevcuttur; ancak tüm trafiği kampüs IP’sine yönlendiren VPN bu sayfa için en
            güvenilir yöntemdir.
          </p>
        </div>

        {recheckCount > 0 && !isRechecking && (
          <p
            role="status"
            aria-live="polite"
            className="mt-3.5 font-data text-[11.5px] text-[#F5B971]"
          >
            Bağlantınız hâlâ Hacettepe kampüs ağı dışında görünmektedir — Wi-Fi veya VPN
            bağlantınızı doğruladıktan sonra tekrar deneyebilirsiniz.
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
  onNavigateReports,
  onNavigateSurvey,
  onNavigateReferences,
}: {
  showSurvey: boolean;
  onNavigateHome: () => void;
  onNavigateReports: () => void;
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
        <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
          404 · SAYFA BULUNAMADI
        </p>
        <h1 className="font-display mt-2 text-[28px] font-medium leading-[1.12] tracking-[-0.024em] text-[#FDF5F1] sm:text-[36px]">
          Aradığınız sayfa bulunamadı.
        </h1>
        <p className="mt-3 text-[14.5px] leading-relaxed text-[#CDC6C1]">
          {showSurvey
            ? 'Bağlantı değişmiş veya hatalı yazılmış olabilir. Ana rapora, aylık rapor arşivine, öğrenci harcama anketine ya da akademik kaynakça sayfasına doğrudan geçebilirsiniz.'
            : 'Bağlantı değişmiş veya hatalı yazılmış olabilir. Ana rapora, aylık rapor arşivine ya da akademik kaynakça sayfasına doğrudan geçebilirsiniz.'}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="/"
            onClick={(e) => handleLink(e, onNavigateHome)}
            className="zen-btn-primary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
          >
            Ana Rapora Dön
          </a>
          <a
            href="/rapor"
            onClick={(e) => handleLink(e, onNavigateReports)}
            className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
          >
            Aylık Raporlar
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

interface EditorialPrintState {
  active: boolean;
  period: string | null;
  primaryReport: PublicIndexReport | null;
  alternateReport: PublicIndexReport | null;
  Component: ComponentType<EditorialPrintReportProps> | null;
}

const INACTIVE_PRINT_STATE: EditorialPrintState = {
  active: false,
  period: null,
  primaryReport: null,
  alternateReport: null,
  Component: null,
};

export default function App() {
  const [route, setRoute] = useState<RouteState>(() => detectInitialRoute());
  const [surveyAccess, setSurveyAccess] = useState<SurveyAccessState>('checking');
  const [isRecheckingSurvey, setIsRecheckingSurvey] = useState(false);
  const [surveyRecheckCount, setSurveyRecheckCount] = useState(0);
  const [weightProfile, setWeightProfile] = useState<WeightProfileId>(() =>
    detectInitialWeightProfile(route.page)
  );
  const [weightAnnouncement, setWeightAnnouncement] = useState('');
  const [hashScrollNonce, setHashScrollNonce] = useState(0);
  const [focusedGroup, setFocusedGroup] = useState<{
    groupId: GroupId | null;
    subgroupId: string | null;
    nonce: number;
  }>({ groupId: null, subgroupId: null, nonce: 0 });

  const initialPrimaryProfile: WeightProfileId =
    route.page === 'home' ? weightProfile : 'student_budget';
  const [report, setReport] = useState<PublicIndexReport | null>(() =>
    getCachedPublicReport(initialPrimaryProfile)
  );
  const [alternateReport, setAlternateReport] = useState<PublicIndexReport | null>(() =>
    getCachedPublicReport(getAlternateWeightProfile(initialPrimaryProfile))
  );
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportMeta, setReportMeta] = useState<ReportMeta | null>(() => getCachedReportMeta());
  const [metaError, setMetaError] = useState<string | null>(null);
  const [printState, setPrintState] = useState<EditorialPrintState>(INACTIVE_PRINT_STATE);

  const page = route.page;
  const reportPeriod = route.reportPeriod;
  const needsFullReport = page === 'home' || page === 'reports' || page === 'report_pdf';
  const needsAlternateReport = page === 'report_pdf';
  const needsMetaOnly = page === 'references';

  // Reports (/rapor, /rapor/:period) and editorial PDF bulletins (/rapor/:period/pdf)
  // always load student_budget as primary (and tuik_2026 as alternate for side-by-side comparison).
  const routePrimaryProfile: WeightProfileId =
    page === 'home' ? weightProfile : 'student_budget';
  const routeAlternateProfile: WeightProfileId =
    getAlternateWeightProfile(routePrimaryProfile);
  const activeReport =
    report?.weightProfile === routePrimaryProfile
      ? report
      : getCachedPublicReport(routePrimaryProfile);
  const activeAlternateReport =
    alternateReport?.weightProfile === routeAlternateProfile
      ? alternateReport
      : getCachedPublicReport(routeAlternateProfile);

  const mainRef = useRef<HTMLElement | null>(null);
  const hasMountedRef = useRef(false);
  const prevWeightProfileRef = useRef<WeightProfileId>(weightProfile);
  const recheckAbortRef = useRef<AbortController | null>(null);
  const scrollObserverRef = useRef<{ disconnect: () => void } | null>(null);
  const savedPrintTitleRef = useRef<string | null>(null);

  const showSurvey = surveyAccess === 'allowed';
  const effectivePage: AppPage = page;

  // Load precomputed report ONLY on routes that render report data (`/`, `/rapor`, `/rapor/.../pdf`).
  useEffect(() => {
    if (!needsFullReport) return;

    const cached = getCachedPublicReport(routePrimaryProfile);
    if (cached) {
      setReport(cached);
      setReportError(null);
      return;
    }

    let cancelled = false;
    setReportError(null);

    loadPublicReport(routePrimaryProfile)
      .then((loaded) => {
        if (cancelled) return;
        setReport(loaded);
        setReportMeta(getCachedReportMeta());
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setReport(null);
        setReportError(
          error instanceof Error && error.message
            ? error.message
            : 'Veri seti doğrulanırken beklenmeyen bir hata oluştu.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [needsFullReport, routePrimaryProfile]);

  // Load alternate precomputed profile when standalone PDF bulletin view needs both profiles side by side.
  useEffect(() => {
    if (!needsAlternateReport) return;

    const cached = getCachedPublicReport(routeAlternateProfile);
    if (cached) {
      setAlternateReport(cached);
      return;
    }

    let cancelled = false;

    loadPublicReport(routeAlternateProfile)
      .then((loaded) => {
        if (cancelled) return;
        setAlternateReport(loaded);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setAlternateReport(null);
        setReportError(
          error instanceof Error && error.message
            ? error.message
            : 'Karşılaştırmalı rapor verisi doğrulanırken beklenmeyen bir hata oluştu.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [needsAlternateReport, routeAlternateProfile]);

  // Warm up alternate profile + editorial print module only on report routes once primary data is ready
  // so profile switching is instant and native Ctrl+P `beforeprint` can mount synchronously.
  useEffect(() => {
    if (!needsFullReport || !activeReport) return;

    prefetchPublicReport(routeAlternateProfile);
    void loadEditorialPrintComponent().catch(() => {});
  }, [needsFullReport, activeReport, routeAlternateProfile]);

  // Load lightweight calibration metadata ONLY on `/referanslar`.
  useEffect(() => {
    if (!needsMetaOnly) return;

    const cached = getCachedReportMeta();
    if (cached) {
      setReportMeta(cached);
      setMetaError(null);
      return;
    }

    let cancelled = false;
    setMetaError(null);

    loadReportMeta()
      .then((loaded) => {
        if (cancelled) return;
        setReportMeta(loaded);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMetaError(
          error instanceof Error && error.message
            ? error.message
            : 'Referans meta verisi doğrulanırken beklenmeyen bir hata oluştu.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [needsMetaOnly]);

  const scrollToSectionById = useCallback((targetId: string) => {
    scrollObserverRef.current?.disconnect();
    scrollObserverRef.current = null;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

    const tryScroll = (): boolean => {
      const el = document.getElementById(targetId);
      if (!el || el.dataset.lazyFallback === 'true') return false;
      el.scrollIntoView({ behavior, block: 'start' });
      return true;
    };

    if (tryScroll()) return;

    const root = mainRef.current ?? document.body;
    let settled = false;
    let timerId = 0;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timerId);
      if (scrollObserverRef.current?.disconnect === cleanup) {
        scrollObserverRef.current = null;
      }
    };

    const observer = new MutationObserver(() => {
      window.requestAnimationFrame(() => {
        if (!settled && tryScroll()) {
          cleanup();
        }
      });
    });

    observer.observe(root, { childList: true, subtree: true });
    timerId = window.setTimeout(() => {
      if (!settled) {
        const fallbackEl = document.getElementById(targetId);
        fallbackEl?.scrollIntoView({ behavior, block: 'start' });
        cleanup();
      }
    }, 4000);

    scrollObserverRef.current = { disconnect: cleanup };
  }, []);

  const checkSurveyAccess = useCallback(
    async (signal?: AbortSignal): Promise<'allowed' | 'denied' | 'error'> => {
      try {
        const res = await fetch('/api/survey', {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          signal,
        });
        if (!res.ok) return 'error';
        const data = (await res.json()) as { ok?: unknown; eligible?: unknown };
        if (data.ok !== true || typeof data.eligible !== 'boolean') return 'error';
        return data.eligible ? 'allowed' : 'denied';
      } catch {
        return 'error';
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();

    checkSurveyAccess(controller.signal).then((access) => {
      if (!controller.signal.aborted) {
        setSurveyAccess(access);
      }
    });

    return () => {
      controller.abort();
      recheckAbortRef.current?.abort();
      scrollObserverRef.current?.disconnect();
    };
  }, [checkSurveyAccess]);

  const handleRecheckSurveyAccess = useCallback(() => {
    recheckAbortRef.current?.abort();
    const controller = new AbortController();
    recheckAbortRef.current = controller;
    setIsRecheckingSurvey(true);

    checkSurveyAccess(controller.signal).then((access) => {
      if (controller.signal.aborted) return;
      setSurveyAccess(access);
      setIsRecheckingSurvey(false);
      if (access !== 'allowed') {
        setSurveyRecheckCount((c) => c + 1);
      }
    });
  }, [checkSurveyAccess]);

  // Persist homepage weight profile to localStorage and sync ?agirlik=... strictly on `/`.
  // On /rapor and /rapor/.../pdf, strip any stale ?agirlik= query param without altering localStorage.
  useEffect(() => {
    if (page === 'home') {
      try {
        window.localStorage.setItem(WEIGHT_PROFILE_STORAGE_KEY, weightProfile);
      } catch {
        // Ignore storage access errors in restricted/private contexts
      }

      const url = new URL(window.location.href);
      if (weightProfile === 'tuik_2026') {
        url.searchParams.set('agirlik', 'tuik_2026');
      } else {
        url.searchParams.delete('agirlik');
      }
      const nextRelative = `${url.pathname}${url.search}${url.hash}`;
      const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextRelative !== currentRelative) {
        window.history.replaceState(window.history.state, '', nextRelative);
      }
      return;
    }

    if (page === 'reports' || page === 'report_pdf') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('agirlik')) {
        url.searchParams.delete('agirlik');
        const nextRelative = `${url.pathname}${url.search}${url.hash}`;
        const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (nextRelative !== currentRelative) {
          window.history.replaceState(window.history.state, '', nextRelative);
        }
      }
    }
  }, [weightProfile, page]);

  // Announce updated annual inflation politely when user switches weight profile on home
  useEffect(() => {
    if (page !== 'home' || !activeReport) return;
    if (prevWeightProfileRef.current === weightProfile) return;
    prevWeightProfileRef.current = weightProfile;
    const profileLabel =
      weightProfile === 'student_budget' ? 'Öğrenci Sepeti' : 'TÜİK 2026';
    setWeightAnnouncement(
      `Ağırlık profili ${profileLabel} olarak güncellendi. Yıllık enflasyon ${formatPct(
        activeReport.latestHeadline.yoy,
        2
      )}.`
    );
  }, [page, weightProfile, activeReport]);

  useEffect(() => {
    const syncFromLocation = () => {
      const nextRoute = detectInitialRoute();
      setRoute(nextRoute);
      if (nextRoute.page === 'home') {
        const urlProfile = readWeightProfileFromUrl();
        if (urlProfile) {
          setWeightProfile(urlProfile);
        }
      }
      if (extractSectionHashId(window.location.hash)) {
        setHashScrollNonce((n) => n + 1);
      }
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, []);

  // Scroll to deep-linked hash targets (e.g. #sepet-gezgini) on mount, reload, and popstate
  useEffect(() => {
    const sectionId = extractSectionHashId(window.location.hash);
    if (!sectionId) return;
    const raf = window.requestAnimationFrame(() => {
      scrollToSectionById(sectionId);
    });
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [page, hashScrollNonce, scrollToSectionById]);

  useEffect(() => {
    savedPrintTitleRef.current = null;
    if (page === 'survey' && surveyAccess === 'checking') {
      document.title = 'hütüfe · Hacettepe Öğrenci Fiyat Endeksi';
      return;
    }
    switch (effectivePage) {
      case 'reports':
        document.title = reportPeriod
          ? `${formatPeriodFull(reportPeriod)} Raporu · hütüfe`
          : 'Aylık Enflasyon Raporları · hütüfe';
        break;
      case 'report_pdf': {
        const effectivePdfPeriod =
          reportPeriod && activeReport?.periods.includes(reportPeriod)
            ? reportPeriod
            : (reportPeriod ?? activeReport?.latestPeriod ?? null);
        document.title = effectivePdfPeriod
          ? `${formatPeriodFull(effectivePdfPeriod)} PDF Bülteni · hütüfe`
          : 'Editoryal PDF Bülteni · hütüfe';
        break;
      }
      case 'references':
        document.title = 'Referanslar & Akademik Kaynakça · hütüfe';
        break;
      case 'survey':
        document.title =
          surveyAccess === 'allowed'
            ? 'Harcama Anketi · hütüfe'
            : surveyAccess === 'error'
              ? 'Kampüs Doğrulaması Yapılamıyor · hütüfe'
              : 'Kampüs Erişimi Gerekli · hütüfe';
        break;
      case 'not_found':
        document.title = 'Sayfa Bulunamadı · hütüfe';
        break;
      default:
        document.title = 'hütüfe · Hacettepe Öğrenci Fiyat Endeksi';
    }
  }, [effectivePage, page, reportPeriod, surveyAccess, activeReport?.periods, activeReport?.latestPeriod]);

  // Move keyboard/screen-reader focus to <main> whenever the active route changes
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [effectivePage, reportPeriod]);

  const navigateToReports = useCallback((period?: string | null) => {
    const cleanPeriod = period ?? null;
    const targetUrl = buildReportPath(cleanPeriod);
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentUrl !== targetUrl) {
      window.history.pushState({ page: 'reports', reportPeriod: cleanPeriod }, '', targetUrl);
    }
    setRoute({ page: 'reports', reportPeriod: cleanPeriod });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToReportPdf = useCallback(
    (period?: string | null) => {
      const resolvedPeriod =
        period !== undefined
          ? period
          : effectivePage === 'reports' && reportPeriod
            ? reportPeriod
            : (activeReport?.latestPeriod ?? reportMeta?.latestPeriod ?? null);
      const cleanPeriod = resolvedPeriod ?? null;
      const targetUrl = buildEditorialPdfPath(cleanPeriod);
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (currentUrl !== targetUrl) {
        window.history.pushState({ page: 'report_pdf', reportPeriod: cleanPeriod }, '', targetUrl);
      }
      setRoute({ page: 'report_pdf', reportPeriod: cleanPeriod });
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [effectivePage, reportPeriod, activeReport?.latestPeriod, reportMeta?.latestPeriod]
  );

  const navigateToReferences = useCallback(() => {
    if (window.location.pathname !== '/referanslar') {
      window.history.pushState({ page: 'references' }, '', '/referanslar');
    }
    setRoute({ page: 'references', reportPeriod: null });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToSurvey = useCallback(() => {
    if (!showSurvey) return;
    if (window.location.pathname !== '/anket') {
      window.history.pushState({ page: 'survey' }, '', '/anket');
    }
    setRoute({ page: 'survey', reportPeriod: null });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [showSurvey]);

  const navigateToHome = useCallback(
    (sectionHash?: string) => {
      const query = weightProfile === 'tuik_2026' ? '?agirlik=tuik_2026' : '';
      const normalizedHash = sectionHash ?? '';
      const targetUrl = `/${query}${normalizedHash}`;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (currentUrl !== targetUrl) {
        window.history.pushState({ page: 'home' }, '', targetUrl);
      }
      setRoute({ page: 'home', reportPeriod: null });

      if (normalizedHash) {
        const id = extractSectionHashId(normalizedHash);
        if (id) {
          window.requestAnimationFrame(() => {
            scrollToSectionById(id);
          });
        }
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [weightProfile, scrollToSectionById]
  );

  const handleSelectGroupInExplorer = useCallback(
    (groupId: GroupId, subgroupId?: string | null) => {
      setFocusedGroup((prev) => ({
        groupId,
        subgroupId: subgroupId ?? null,
        nonce: prev.nonce + 1,
      }));
      scrollToSectionById('sepet-gezgini');
    },
    [scrollToSectionById]
  );

  // Mark document root when standalone /rapor/:period/pdf view is active so print CSS preserves editorial styling
  useEffect(() => {
    if (effectivePage === 'report_pdf') {
      document.documentElement.dataset.editorialView = 'true';
    } else {
      delete document.documentElement.dataset.editorialView;
    }
    return () => {
      delete document.documentElement.dataset.editorialView;
    };
  }, [effectivePage]);

  const applyPrintDocumentTitle = useCallback(
    (targetPeriod?: string | null, reportRef: PublicIndexReport | null = activeReport) => {
      if (!reportRef) return;
      const effectivePeriod =
        targetPeriod && reportRef.periods.includes(targetPeriod)
          ? targetPeriod
          : reportRef.latestPeriod;
      if (savedPrintTitleRef.current === null) {
        savedPrintTitleRef.current = document.title;
      }
      document.title = buildEditorialPdfFilename(effectivePeriod, 'student_budget');
    },
    [activeReport]
  );

  const mountEditorialPrintSync = useCallback(
    (
      primaryReport: PublicIndexReport,
      alternate: PublicIndexReport,
      PrintComponent: ComponentType<EditorialPrintReportProps>,
      targetPeriod?: string | null
    ) => {
      const effectivePeriod =
        targetPeriod && primaryReport.periods.includes(targetPeriod)
          ? targetPeriod
          : primaryReport.latestPeriod;
      applyPrintDocumentTitle(effectivePeriod, primaryReport);
      document.documentElement.dataset.editorialPrint = 'true';
      flushSync(() => {
        setPrintState({
          active: true,
          period: effectivePeriod,
          primaryReport,
          alternateReport: alternate,
          Component: PrintComponent,
        });
      });
    },
    [applyPrintDocumentTitle]
  );

  const deactivateEditorialPrint = useCallback(() => {
    delete document.documentElement.dataset.editorialPrint;
    if (savedPrintTitleRef.current !== null) {
      document.title = savedPrintTitleRef.current;
      savedPrintTitleRef.current = null;
    }
    setPrintState(INACTIVE_PRINT_STATE);
  }, []);

  const handlePrintFromPdfPage = useCallback(
    (targetPeriod: string) => {
      applyPrintDocumentTitle(targetPeriod);
      window.print();
    },
    [applyPrintDocumentTitle]
  );

  // Intercept native browser Ctrl+P / File -> Print on home, reports, and standalone PDF pages
  useEffect(() => {
    const onBeforePrint = () => {
      if (effectivePage === 'report_pdf') {
        if (!activeReport) return;
        const periodToPrint =
          reportPeriod && activeReport.periods.includes(reportPeriod)
            ? reportPeriod
            : activeReport.latestPeriod;
        applyPrintDocumentTitle(periodToPrint, activeReport);
        return;
      }
      if (
        (effectivePage === 'home' || effectivePage === 'reports') &&
        !document.documentElement.dataset.editorialPrint
      ) {
        const cachedStudent = getCachedPublicReport('student_budget');
        const cachedTuik = getCachedPublicReport('tuik_2026');
        if (cachedStudent && cachedTuik && cachedEditorialPrintComponent) {
          const periodToPrint =
            effectivePage === 'reports' && reportPeriod ? reportPeriod : null;
          mountEditorialPrintSync(
            cachedStudent,
            cachedTuik,
            cachedEditorialPrintComponent,
            periodToPrint
          );
        } else {
          void loadEditorialPrintComponent().catch(() => {});
        }
      }
    };
    const onAfterPrint = () => {
      if (document.documentElement.dataset.editorialPrint === 'true') {
        deactivateEditorialPrint();
      } else if (savedPrintTitleRef.current !== null) {
        document.title = savedPrintTitleRef.current;
        savedPrintTitleRef.current = null;
      }
    };
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      delete document.documentElement.dataset.editorialPrint;
      if (savedPrintTitleRef.current !== null) {
        document.title = savedPrintTitleRef.current;
        savedPrintTitleRef.current = null;
      }
    };
  }, [
    effectivePage,
    reportPeriod,
    activeReport,
    applyPrintDocumentTitle,
    mountEditorialPrintSync,
    deactivateEditorialPrint,
  ]);

  const shellLatestPeriod = activeReport?.latestPeriod ?? reportMeta?.latestPeriod ?? '—';
  const shellLastDataUpdated = activeReport?.lastDataUpdated ?? reportMeta?.lastDataUpdated ?? '';
  const isStandalonePdfPage = effectivePage === 'report_pdf' && !reportError;
  const EditorialPrintComponent = printState.Component;

  return (
    <div className="app-root min-h-screen bg-[#1A1512] text-[#FDF5F1]">
      <div className="app-screen-shell">
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {weightAnnouncement}
        </div>

        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-[#7C4FE8] focus:px-4 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-white focus:shadow-lg no-print"
        >
          Ana içeriğe atla
        </a>

        {!isStandalonePdfPage && (
          <Header
            activePage={effectivePage}
            latestPeriod={shellLatestPeriod}
            weightProfile={weightProfile}
            showSurvey={showSurvey}
            onChangeWeightProfile={setWeightProfile}
            onNavigateHome={navigateToHome}
            onNavigateReports={() => navigateToReports(null)}
            onNavigateSurvey={navigateToSurvey}
            onNavigateReferences={navigateToReferences}
            pdfPeriod={
              effectivePage === 'reports' && reportPeriod
                ? reportPeriod
                : shellLatestPeriod !== '—'
                  ? shellLatestPeriod
                  : null
            }
            onOpenPdfReport={() => navigateToReportPdf()}
          />
        )}

        <main id="main-content" ref={mainRef} tabIndex={-1} className="focus:outline-none">
          <ErrorBoundary onResetHome={() => navigateToHome()}>
            {page === 'survey' ? (
              surveyAccess === 'checking' ? (
                <RouteFallback />
              ) : surveyAccess === 'allowed' ? (
                <Suspense fallback={<RouteFallback />}>
                  <SurveyPage onNavigateHome={() => navigateToHome()} />
                </Suspense>
              ) : (
                <SurveyCampusOnlyCard
                  accessState={surveyAccess}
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
                onNavigateReports={() => navigateToReports(null)}
                onNavigateSurvey={navigateToSurvey}
                onNavigateReferences={navigateToReferences}
              />
            ) : page === 'references' ? (
              metaError ? (
                <DataValidationErrorCard errorMessage={metaError} />
              ) : !reportMeta ? (
                <RouteFallback />
              ) : (
                <Suspense fallback={<RouteFallback />}>
                  <ReferencesPage
                    meta={reportMeta}
                    showSurvey={showSurvey}
                    onNavigateHome={navigateToHome}
                    onNavigateSurvey={navigateToSurvey}
                  />
                </Suspense>
              )
            ) : reportError ? (
              <DataValidationErrorCard errorMessage={reportError} />
            ) : page === 'report_pdf' ? (
              !activeReport || !activeAlternateReport ? (
                <RouteFallback />
              ) : (
                <Suspense fallback={<RouteFallback />}>
                  <EditorialPdfPage
                    report={activeReport}
                    alternateReport={activeAlternateReport}
                    requestedPeriod={reportPeriod}
                    onSelectPdfPeriod={(period) => navigateToReportPdf(period)}
                    onNavigateReports={navigateToReports}
                    onNavigateHome={() => navigateToHome()}
                    onPrintBulletin={handlePrintFromPdfPage}
                  />
                </Suspense>
              )
            ) : !activeReport ? (
              <RouteFallback />
            ) : page === 'reports' ? (
              <Suspense fallback={<RouteFallback />}>
                <ReportsPage
                  report={activeReport}
                  selectedPeriod={reportPeriod}
                  onSelectPeriod={navigateToReports}
                  onOpenPdfPeriod={(period) => navigateToReportPdf(period)}
                  onNavigateHome={navigateToHome}
                  onNavigateReferences={navigateToReferences}
                />
              </Suspense>
            ) : (
              <Suspense fallback={<RouteFallback />}>
                <HomePage
                  report={activeReport}
                  showSurvey={showSurvey}
                  focusedGroup={focusedGroup}
                  onSelectGroupInExplorer={handleSelectGroupInExplorer}
                  onChangeWeightProfile={setWeightProfile}
                  onNavigateSurvey={navigateToSurvey}
                  onNavigateReferences={navigateToReferences}
                />
              </Suspense>
            )}
          </ErrorBoundary>
        </main>

        {!isStandalonePdfPage && (
          <Footer
            activePage={effectivePage}
            latestPeriod={shellLatestPeriod}
            lastDataUpdated={shellLastDataUpdated}
            showSurvey={showSurvey}
            onNavigateHome={navigateToHome}
            onNavigateReports={() => navigateToReports(null)}
            onNavigateSurvey={navigateToSurvey}
            onNavigateReferences={navigateToReferences}
          />
        )}
      </div>

      {!isStandalonePdfPage &&
        printState.active &&
        printState.primaryReport &&
        printState.alternateReport &&
        EditorialPrintComponent && (
          <EditorialPrintComponent
            primaryReport={printState.primaryReport}
            alternateReport={printState.alternateReport}
            activeProfile="student_budget"
            asOfPeriod={printState.period}
          />
        )}
    </div>
  );
}
