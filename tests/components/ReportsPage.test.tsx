// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReportsPage } from '../../src/components/ReportsPage';
import { EditorialPrintReport } from '../../src/components/EditorialPrintReport';
import { computeIndexReport } from '../../src/data/indexEngine';
import { formatPeriodFull } from '../../src/utils/format';

describe('ReportsPage', () => {
  const report = computeIndexReport('student_budget');
  const tuikReport = computeIndexReport('tuik_2026');

  it('renders the /rapor archive with current-month PDF link and past monthly bulletins', async () => {
    const user = userEvent.setup();
    const onSelectPeriod = vi.fn();
    const onOpenPdfPeriod = vi.fn();

    render(
      <ReportsPage
        report={report}
        selectedPeriod={null}
        onSelectPeriod={onSelectPeriod}
        onOpenPdfPeriod={onOpenPdfPeriod}
        onNavigateHome={vi.fn()}
        onNavigateReferences={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: 'Aylık Enflasyon Raporları' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: `${formatPeriodFull(report.latestPeriod)} Öğrenci Enflasyonu Raporu`,
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kasım 2026' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ekim 2026' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Eylül 2026' })).toBeInTheDocument();

    // Clicking "Bu Ayın PDF Bülteni" opens the dedicated PDF route for the latest period
    const latestPdfLink = screen.getByRole('link', { name: /Bu Ayın PDF Bülteni/i });
    expect(latestPdfLink).toHaveAttribute('href', `/rapor/${report.latestPeriod}/pdf`);
    await user.click(latestPdfLink);
    expect(onOpenPdfPeriod).toHaveBeenCalledWith(report.latestPeriod);

    // Clicking PDF on a past month opens that exact historical period's PDF page
    const novPdfLink = screen.getByRole('link', { name: 'Kasım 2026 PDF bültenini aç' });
    expect(novPdfLink).toHaveAttribute('href', '/rapor/2026-11/pdf');
    await user.click(novPdfLink);
    expect(onOpenPdfPeriod).toHaveBeenCalledWith('2026-11');

    // Clicking a past month title navigates to /rapor/2026-11
    await user.click(screen.getByRole('link', { name: 'Kasım 2026' }));
    expect(onSelectPeriod).toHaveBeenCalledWith('2026-11');
  });

  it('renders EditorialPrintReport scoped to a historical asOfPeriod', () => {
    render(
      <EditorialPrintReport
        primaryReport={report}
        alternateReport={tuikReport}
        activeProfile="student_budget"
        asOfPeriod="2026-11"
      />
    );

    expect(
      screen.getByLabelText('hütüfe Editoryal Enflasyon Bülteni — Kasım 2026')
    ).toBeInTheDocument();
    expect(screen.getByText(/Kasım 2026 döneminde yıllık/i)).toBeInTheDocument();
  });

  it('renders a point-in-time historical bulletin at /rapor/2026-11 with group table and PDF link preserving weight profile', async () => {
    const user = userEvent.setup();
    const onSelectPeriod = vi.fn();
    const onOpenPdfPeriod = vi.fn();
    const tuikReport = computeIndexReport('tuik_2026');

    render(
      <ReportsPage
        report={tuikReport}
        selectedPeriod="2026-11"
        onSelectPeriod={onSelectPeriod}
        onOpenPdfPeriod={onOpenPdfPeriod}
        onNavigateHome={vi.fn()}
        onNavigateReferences={vi.fn()}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'Kasım 2026 Öğrenci Enflasyonu Raporu' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Kesinleşmiş Bülten/i)).toBeInTheDocument();
    expect(screen.getByText('hütüfe Genel Endeks')).toBeInTheDocument();

    const pdfLink = screen.getByRole('link', { name: /PDF Bültenini Aç/i });
    expect(pdfLink).toHaveAttribute('href', '/rapor/2026-11/pdf?agirlik=tuik_2026');
    await user.click(pdfLink);
    expect(onOpenPdfPeriod).toHaveBeenCalledWith('2026-11');

    await user.click(screen.getByRole('link', { name: /Tüm Raporlar/i }));
    expect(onSelectPeriod).toHaveBeenCalledWith(null);
  });

  it('shows a graceful empty state for unknown report periods', () => {
    render(
      <ReportsPage
        report={report}
        selectedPeriod="2099-05"
        onSelectPeriod={vi.fn()}
        onOpenPdfPeriod={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateReferences={vi.fn()}
      />
    );

    expect(screen.getByText(/kayıtlı rapor yok/i)).toBeInTheDocument();
  });
});
