import { Suspense, lazy } from 'react';
import type { GroupId, PublicIndexReport, WeightProfileId } from '../types';
import { HeroReportCard } from './HeroReportCard';
import { MethodologySection } from './MethodologySection';

const HeadlineChartSection = lazy(() =>
  import('./HeadlineChartSection').then((m) => ({
    default: m.HeadlineChartSection,
  }))
);

const GroupComparisonSection = lazy(() =>
  import('./GroupComparisonSection').then((m) => ({
    default: m.GroupComparisonSection,
  }))
);

const BasketExplorerSection = lazy(() =>
  import('./BasketExplorerSection').then((m) => ({
    default: m.BasketExplorerSection,
  }))
);

const FoodIntegrationSection = lazy(() =>
  import('./FoodIntegrationSection').then((m) => ({
    default: m.FoodIntegrationSection,
  }))
);

function SectionFallback({
  sectionId,
  label,
}: {
  sectionId: string;
  label: string;
}) {
  return (
    <section
      id={sectionId}
      data-lazy-fallback="true"
      className="scroll-mt-[76px] border-t border-[#352F2C] pt-11 sm:pt-14 lg:scroll-mt-[116px]"
      role="status"
      aria-live="polite"
    >
      <div className="zen-card rounded-xl p-6 sm:p-8">
        <div className="h-3 w-40 animate-pulse rounded bg-white/10" />
        <div className="mt-4 h-7 w-2/3 animate-pulse rounded bg-white/10" />
        <div className="mt-5 h-[220px] w-full animate-pulse rounded-lg bg-white/[0.04]" />
        <p className="mt-4 font-data text-[12px] text-[#A19A96]">{label} yükleniyor…</p>
      </div>
    </section>
  );
}

export interface HomePageProps {
  report: PublicIndexReport;
  showSurvey: boolean;
  focusedGroup: {
    groupId: GroupId | null;
    subgroupId: string | null;
    nonce: number;
  };
  onSelectGroupInExplorer: (groupId: GroupId, subgroupId?: string | null) => void;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}

export function HomePage({
  report,
  showSurvey,
  focusedGroup,
  onSelectGroupInExplorer,
  onChangeWeightProfile,
  onNavigateSurvey,
  onNavigateReferences,
}: HomePageProps) {
  return (
    <div className="mx-auto max-w-[1220px] space-y-12 px-3.5 pb-14 sm:space-y-16 sm:px-6 sm:pb-16">
      <HeroReportCard
        report={report}
        showSurvey={showSurvey}
        onSelectGroupInExplorer={onSelectGroupInExplorer}
        onNavigateSurvey={onNavigateSurvey}
        onNavigateReferences={onNavigateReferences}
      />
      <Suspense
        fallback={
          <SectionFallback sectionId="ozet" label="Manşet enflasyon grafikleri" />
        }
      >
        <HeadlineChartSection report={report} />
      </Suspense>
      <Suspense
        fallback={
          <SectionFallback
            sectionId="harcama-gruplari"
            label="Harcama grupları karşılaştırması"
          />
        }
      >
        <GroupComparisonSection
          report={report}
          onSelectGroupInExplorer={onSelectGroupInExplorer}
        />
      </Suspense>
      <Suspense
        fallback={
          <SectionFallback sectionId="sepet-gezgini" label="Sepet gezgini" />
        }
      >
        <BasketExplorerSection
          report={report}
          focusedGroupId={focusedGroup.groupId}
          focusedSubgroupId={focusedGroup.subgroupId}
          focusNonce={focusedGroup.nonce}
        />
      </Suspense>
      <Suspense
        fallback={
          <SectionFallback
            sectionId="gida-webtufe"
            label="Gıda ve Web TÜFE bölümü"
          />
        }
      >
        <FoodIntegrationSection
          report={report}
          onSelectSubgroupInExplorer={onSelectGroupInExplorer}
        />
      </Suspense>
      <MethodologySection
        report={report}
        showSurvey={showSurvey}
        onChangeWeightProfile={onChangeWeightProfile}
        onNavigateSurvey={onNavigateSurvey}
        onNavigateReferences={onNavigateReferences}
      />
    </div>
  );
}
