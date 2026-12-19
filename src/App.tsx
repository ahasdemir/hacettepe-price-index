import { useMemo, useState } from 'react';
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

export default function App() {
  const [weightProfile, setWeightProfile] = useState<WeightProfileId>('tuik_2026');
  const [focusedGroupId, setFocusedGroupId] = useState<GroupId | null>(null);

  const report = useMemo(() => computeIndexReport(weightProfile), [weightProfile]);

  const handleSelectGroupInExplorer = (groupId: GroupId) => {
    setFocusedGroupId(groupId);
    const el = document.getElementById('sepet-gezgini');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#18181B]">
      <Header
        weightProfile={weightProfile}
        onChangeWeightProfile={setWeightProfile}
      />

      <main className="mx-auto max-w-[1220px] space-y-10 px-4 pt-6 sm:px-6 sm:pt-8">
        <HeroReportCard report={report} />
        <HeadlineChartSection report={report} />
        <GroupComparisonSection
          report={report}
          onSelectGroupInExplorer={handleSelectGroupInExplorer}
        />
        <BasketExplorerSection
          report={report}
          focusedGroupId={focusedGroupId}
        />
        <FoodIntegrationSection report={report} />
        <MethodologySection
          report={report}
          onChangeWeightProfile={setWeightProfile}
        />
      </main>

      <Footer />
    </div>
  );
}
