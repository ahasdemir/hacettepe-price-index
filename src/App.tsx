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
  const [weightProfile, setWeightProfile] = useState<WeightProfileId>('student_budget');
  const [focusedGroupId, setFocusedGroupId] = useState<GroupId | null>(null);

  const report = useMemo(() => computeIndexReport(weightProfile), [weightProfile]);

  const handleSelectGroupInExplorer = (groupId: GroupId) => {
    setFocusedGroupId(groupId);
    const el = document.getElementById('sepet-gezgini');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#1A1512] text-[#FDF5F1]">
      <Header
        weightProfile={weightProfile}
        onChangeWeightProfile={setWeightProfile}
      />

      <main>
        <div className="mx-auto max-w-[1220px] space-y-10 px-3.5 pb-12 sm:space-y-12 sm:px-6 sm:pb-14">
          <HeroReportCard
            report={report}
            onSelectGroupInExplorer={handleSelectGroupInExplorer}
            onChangeWeightProfile={setWeightProfile}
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

        {/* Full-Bleed Contrast Band */}
        <FoodIntegrationSection report={report} />

        <div className="mx-auto max-w-[1220px] px-3.5 sm:px-6">
          <MethodologySection
            report={report}
            onChangeWeightProfile={setWeightProfile}
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
