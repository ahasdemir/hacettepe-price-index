import { useCallback, useEffect, useMemo, useState } from 'react';
import { BasketExplorerSection } from './components/BasketExplorerSection';
import { FoodIntegrationSection } from './components/FoodIntegrationSection';
import { Footer } from './components/Footer';
import { GroupComparisonSection } from './components/GroupComparisonSection';
import { Header } from './components/Header';
import { HeadlineChartSection } from './components/HeadlineChartSection';
import { HeroReportCard } from './components/HeroReportCard';
import { MethodologySection } from './components/MethodologySection';
import { ReferencesPage } from './components/ReferencesPage';
import { computeIndexReport } from './data/indexEngine';
import type { GroupId, WeightProfileId } from './types';

export type AppPage = 'home' | 'references';

function detectInitialPage(): AppPage {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.replace(/\/+$/, '');
  const hash = window.location.hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (path === '/referanslar' || hash === 'referanslar') {
    return 'references';
  }
  return 'home';
}

export default function App() {
  const [page, setPage] = useState<AppPage>(() => detectInitialPage());
  const [weightProfile, setWeightProfile] = useState<WeightProfileId>('student_budget');
  const [focusedGroupId, setFocusedGroupId] = useState<GroupId | null>(null);

  const report = useMemo(() => computeIndexReport(weightProfile), [weightProfile]);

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
    document.title =
      page === 'references'
        ? 'Referanslar & Akademik Kaynakça · hü-tüfe'
        : 'hü-tüfe · Hacettepe Öğrenci Fiyat Endeksi';
  }, [page]);

  const navigateToReferences = useCallback(() => {
    if (window.location.pathname !== '/referanslar') {
      window.history.pushState({ page: 'references' }, '', '/referanslar');
    }
    setPage('references');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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

  const handleSelectGroupInExplorer = (groupId: GroupId) => {
    setFocusedGroupId(groupId);
    const el = document.getElementById('sepet-gezgini');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#1A1512] text-[#FDF5F1]">
      <Header
        activePage={page}
        weightProfile={weightProfile}
        onChangeWeightProfile={setWeightProfile}
        onNavigateHome={navigateToHome}
        onNavigateReferences={navigateToReferences}
      />

      <main>
        {page === 'references' ? (
          <ReferencesPage report={report} onNavigateHome={navigateToHome} />
        ) : (
          <>
            <div className="mx-auto max-w-[1220px] space-y-12 px-3.5 pb-14 sm:space-y-16 sm:px-6 sm:pb-16">
              <HeroReportCard
                report={report}
                onSelectGroupInExplorer={handleSelectGroupInExplorer}
                onChangeWeightProfile={setWeightProfile}
                onNavigateReferences={navigateToReferences}
              />
              <HeadlineChartSection report={report} />
              <GroupComparisonSection
                report={report}
                onSelectGroupInExplorer={handleSelectGroupInExplorer}
              />
              <BasketExplorerSection
                report={report}
                focusedGroupId={focusedGroupId}
              />
            </div>

            {/* Full-Bleed Hacettepe Royal Purple Contrast Band */}
            <FoodIntegrationSection report={report} />

            <div className="mx-auto max-w-[1220px] px-3.5 sm:px-6">
              <MethodologySection
                report={report}
                onChangeWeightProfile={setWeightProfile}
                onNavigateReferences={navigateToReferences}
              />
            </div>
          </>
        )}
      </main>

      <Footer
        activePage={page}
        latestPeriod={report.latestPeriod}
        lastDataUpdated={report.lastDataUpdated}
        onNavigateHome={navigateToHome}
        onNavigateReferences={navigateToReferences}
      />
    </div>
  );
}
