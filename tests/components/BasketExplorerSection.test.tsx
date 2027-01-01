// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BasketExplorerSection } from '../../src/components/BasketExplorerSection';
import { computeIndexReport } from '../../src/data/indexEngine';

const report = computeIndexReport('student_budget');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BasketExplorerSection', () => {
  it('renders basket explorer heading, live match counter, and searchbox', () => {
    render(<BasketExplorerSection report={report} />);

    expect(
      screen.getByRole('heading', { level: 2, name: /Sepet Gezgini/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Alt grup veya ana grup ara' })).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`${report.totalSubgroupCount} alt grup`, 'i'))
    ).toBeInTheDocument();
  });

  it('filters groups and subgroups with Turkish case-insensitive search and clears cleanly', async () => {
    const user = userEvent.setup();
    render(<BasketExplorerSection report={report} />);

    const searchInput = screen.getByRole('searchbox', { name: 'Alt grup veya ana grup ara' });
    await user.type(searchInput, 'İLETİŞİM');

    expect(screen.getByText(/“İLETİŞİM”/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bilgi ve İletişim grubunu incele/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Aramayı temizle' }));
    expect(searchInput).toHaveValue('');
    expect(screen.queryByText(/“İLETİŞİM”/)).not.toBeInTheDocument();
  });

  it('shows empty-state message and resets filters when no subgroup matches', async () => {
    const user = userEvent.setup();
    render(<BasketExplorerSection report={report} />);

    const searchInput = screen.getByRole('searchbox', { name: 'Alt grup veya ana grup ara' });
    await user.type(searchInput, 'olmayan_kalem_xyz');

    expect(
      screen.getByText(/Aramanızla eşleşen ana grup veya alt grup bulunamadı/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Filtreleri Sıfırla/i }));
    expect(searchInput).toHaveValue('');
    expect(
      screen.queryByText(/Aramanızla eşleşen ana grup veya alt grup bulunamadı/i)
    ).not.toBeInTheDocument();
  });

  it('switches view modes, toggles sort direction, and resets filters', async () => {
    const user = userEvent.setup();
    render(<BasketExplorerSection report={report} />);

    const modeGroup = screen.getByRole('group', { name: 'Görünüm ve sıralama seçimi' });
    const yoyBtn = within(modeGroup).getByRole('button', { name: 'Yıllık' });
    const weightBtn = within(modeGroup).getByRole('button', { name: 'Ağırlık' });

    await user.click(yoyBtn);
    expect(yoyBtn).toHaveAttribute('aria-pressed', 'true');

    const sortDirBtn = screen.getByRole('button', { name: /Sıralama yönü: En yüksekten/i });
    await user.click(sortDirBtn);
    expect(screen.getByRole('button', { name: /Sıralama yönü: En düşükten/i })).toBeInTheDocument();

    await user.click(weightBtn);
    expect(weightBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Sıfırla' }));
    expect(
      within(modeGroup).getByRole('button', { name: new RegExp(`Grup Kırılımı \\(${report.groups.length}\\)`) })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('expands/collapses groups and updates inspector when selecting a group', async () => {
    const user = userEvent.setup();
    render(<BasketExplorerSection report={report} />);

    // Toggle all groups open then closed
    await user.click(screen.getByRole('button', { name: 'Tümünü Aç' }));
    expect(screen.getByRole('button', { name: 'Tümünü Kapat' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tümünü Kapat' }));
    expect(screen.getByRole('button', { name: 'Tümünü Aç' })).toBeInTheDocument();

    // Select a specific group to inspect
    const inspectBtn = screen.getByRole('button', { name: /Ulaştırma grubunu incele/i });
    await user.click(inspectBtn);
    expect(inspectBtn).toHaveAttribute('aria-pressed', 'true');
  });
});
