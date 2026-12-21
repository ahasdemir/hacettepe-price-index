import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  LineChart as LineChartIcon,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Brush,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ExpenditureGroup, GroupId, IndexReport, TrackedItem } from '../types';
import {
  confidenceBadgeMeta,
  formatDateTR,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
  formatTRY,
} from '../utils/format';
import { InteractiveChartFrame } from './InteractiveChartFrame';

interface BasketExplorerSectionProps {
  report: IndexReport;
  focusedGroupId?: GroupId | null;
  focusNonce?: number;
}

type Selection =
  | { kind: 'group'; group: ExpenditureGroup }
  | { kind: 'item'; item: TrackedItem; group: ExpenditureGroup };

const GROUP_ACCENT_COLORS: Record<GroupId, string> = {
  gida: '#B497FF',
  barinma: '#22D3EE',
  ulastirma: '#F59E0B',
  yemekhane_kafe: '#F43F5E',
  bilgi_iletisim: '#4ADE80',
  alkol_tutun: '#FB923C',
  spor_kultur: '#E879F9',
  giyim: '#38BDF8',
  egitim_kampus: '#FACC15',
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function BasketExplorerSection({
  report,
  focusedGroupId = null,
  focusNonce,
}: BasketExplorerSectionProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'indexed' | 'supplementary'>('all');
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    gida: true,
    ulastirma: true,
    barinma: true,
    yemekhane_kafe: true,
    giyim: false,
    spor_kultur: false,
    bilgi_iletisim: true,
    alkol_tutun: true,
    egitim_kampus: false,
  });

  const sheetDialogRef = useRef<HTMLDivElement | null>(null);
  const sheetCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const supplementaryCount = report.totalSeriesCount - report.indexedSeriesCount;

  const defaultSelection = useMemo<Selection>(() => {
    if (focusedGroupId) {
      const g = report.groups.find((gr) => gr.id === focusedGroupId);
      if (g) return { kind: 'group', group: g };
    }
    const diningGroup = report.groups.find((gr) => gr.id === 'yemekhane_kafe') ?? report.groups[0];
    const yemekhane = diningGroup.items.find((i) => i.id === 'hu_yemekhane_ogun_ogrenci');
    if (yemekhane) return { kind: 'item', item: yemekhane, group: diningGroup };
    return { kind: 'group', group: report.groups[0] };
  }, [report.groups, focusedGroupId]);

  const [selectionId, setSelectionId] = useState<string | null>(null);

  const selection: Selection = useMemo(() => {
    if (!selectionId) return defaultSelection;
    if (selectionId.startsWith('group:')) {
      const gid = selectionId.replace('group:', '') as GroupId;
      const g = report.groups.find((gr) => gr.id === gid);
      if (g) return { kind: 'group', group: g };
    }
    if (selectionId.startsWith('item:')) {
      const iid = selectionId.replace('item:', '');
      for (const g of report.groups) {
        const it = g.items.find((x) => x.id === iid);
        if (it) return { kind: 'item', item: it, group: g };
      }
    }
    return defaultSelection;
  }, [selectionId, report.groups, defaultSelection]);

  const openMobileSheet = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      lastFocusedRef.current = document.activeElement;
    }
    setMobileSheetOpen(true);
  }, []);

  const closeMobileSheet = useCallback(() => {
    setMobileSheetOpen(false);
  }, []);

  // Re-open group & inspector whenever focusedGroupId or focusNonce changes (even on repeat clicks)
  useEffect(() => {
    if (!focusedGroupId) return;
    setExpandedGroups((prev) => ({ ...prev, [focusedGroupId]: true }));
    setSelectionId(`group:${focusedGroupId}`);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      openMobileSheet();
    }
  }, [focusedGroupId, focusNonce, openMobileSheet]);

  // Body scroll lock, focus trap, Escape close & focus restoration for Mobile Bottom Sheet
  useEffect(() => {
    if (!mobileSheetOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusRaf = requestAnimationFrame(() => {
      sheetCloseBtnRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileSheetOpen(false);
        return;
      }

      if (e.key === 'Tab' && sheetDialogRef.current) {
        const focusables = Array.from(
          sheetDialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (e.shiftKey) {
          if (active === first || !sheetDialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !sheetDialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(focusRaf);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);

      const returnTarget = lastFocusedRef.current;
      requestAnimationFrame(() => {
        if (returnTarget && document.contains(returnTarget)) {
          returnTarget.focus();
        }
      });
    };
  }, [mobileSheetOpen]);

  const handleSelectEntry = (nextId: string) => {
    setSelectionId(nextId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      openMobileSheet();
    }
  };

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return report.groups
      .map((g) => {
        const items = g.items.filter((item) => {
          if (filterMode === 'indexed' && !item.inIndex) return false;
          if (filterMode === 'supplementary' && item.inIndex) return false;
          if (!q) return true;
          return (
            item.shortName.toLocaleLowerCase('tr-TR').includes(q) ||
            item.name.toLocaleLowerCase('tr-TR').includes(q) ||
            item.sourceLabel.toLocaleLowerCase('tr-TR').includes(q) ||
            g.name.toLocaleLowerCase('tr-TR').includes(q)
          );
        });
        return { group: g, items };
      })
      .filter(({ group, items }) => {
        if (!q) return items.length > 0;
        return items.length > 0 || group.name.toLocaleLowerCase('tr-TR').includes(q);
      });
  }, [report.groups, search, filterMode]);

  const matchedItemCount = useMemo(
    () => filteredGroups.reduce((sum, entry) => sum + entry.items.length, 0),
    [filteredGroups]
  );

  // Dynamic maximum absolute YoY scale (>= 100%) so high-inflation items don't saturate an 80% cap
  const maxAbsYoY = useMemo(() => {
    const vals = report.allItems
      .map((i) => (i.yoyChange !== null ? Math.abs(i.yoyChange) : 0))
      .filter((v) => Number.isFinite(v));
    return Math.max(100, ...vals);
  }, [report.allItems]);

  const allVisibleExpanded = useMemo(() => {
    if (filteredGroups.length === 0) return false;
    return filteredGroups.every(({ group }) => Boolean(expandedGroups[group.id]));
  }, [filteredGroups, expandedGroups]);

  const toggleAllGroups = () => {
    const nextState = !allVisibleExpanded;
    setExpandedGroups((prev) => {
      const updated = { ...prev };
      for (const { group } of filteredGroups) {
        updated[group.id] = nextState;
      }
      return updated;
    });
  };

  const resetFilters = () => {
    setSearch('');
    setFilterMode('all');
  };

  // Build inspector chart data strictly from 2025-01 = 100 series (group.series / item.series)
  const inspectorChartData = useMemo(() => {
    if (selection.kind === 'group') {
      return selection.group.series.map((pt) => ({
        period: pt.period,
        label: pt.label,
        value: Number(pt.index.toFixed(2)),
      }));
    }
    const { item } = selection;
    const isIndexUnit =
      item.seriesMode.startsWith('webtufe_') || item.unit.startsWith('Endeks');
    return item.series.map((pt) => ({
      period: pt.period,
      label: pt.label,
      value: Number((isIndexUnit ? (pt.index ?? pt.price) : pt.price).toFixed(2)),
    }));
  }, [selection]);

  const toggleGroupExpand = (gid: string) => {
    setExpandedGroups((prev) => ({ ...prev, [gid]: !prev[gid] }));
  };

  const activeSummaryLabel =
    selection.kind === 'group' ? selection.group.name : selection.item.shortName;
  const activeSummaryColor =
    GROUP_ACCENT_COLORS[selection.group.id] ?? selection.group.color;

  const filterTabs: Array<readonly ['all' | 'indexed' | 'supplementary', string]> = [
    ['all', `Tümü (${report.totalSeriesCount})`],
    ['indexed', `Endeks (${report.indexedSeriesCount})`],
    ...(supplementaryCount > 0
      ? ([['supplementary', `Ek İzleme (${supplementaryCount})`]] as const)
      : []),
  ];

  const isSearching = search.trim().length > 0;

  return (
    <section
      id="sepet-gezgini"
      className="scroll-mt-[112px] border-t border-[#352F2C] pt-11 sm:pt-14 lg:scroll-mt-[84px]"
    >
      <div className="mb-5 sm:mb-7">
        <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
          03 · ENFLASYON · SEPETİN KIRILIMI
        </p>
        <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
          Sepet Gezgini
        </h2>
        <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-[#CDC6C1] sm:text-[14.5px]">
          Tüm harcama gruplarını ve kampüs kalemlerini inceleyin. Bir kaleme veya grubun{' '}
          <strong className="font-semibold text-[#FDF5F1]">İncele</strong> düğmesine dokunduğunuzda
          yakınlaştırılabilir 2025=100 grafiği ve kesin gözlem kayıtları açılır.
        </p>
      </div>

      {/* Controls Bar */}
      <div className="no-print mb-3.5 flex flex-col gap-3 sm:mb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Sepet filtresi"
          className="zen-seg no-scrollbar inline-flex max-w-full gap-0.5 self-start overflow-x-auto text-[11.5px] sm:text-[12.5px]"
        >
          {filterTabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filterMode === id}
              onClick={() => setFilterMode(id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-4 ${
                filterMode === id
                  ? 'bg-white text-[#1D1612]'
                  : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A19A96]"
              aria-hidden="true"
            />
            <input
              type="text"
              role="searchbox"
              inputMode="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Yurt, EGO, ŞOK, Yemekhane ara..."
              aria-label="Sepet içinde kalem ara"
              className="w-full rounded-full border border-[#352F2C] bg-white/[0.03] py-2 pl-9 pr-9 text-[13px] text-[#FDF5F1] placeholder:text-[#A19A96] focus:border-[#B497FF] focus:outline-none"
            />
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Aramayı temizle"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#CDC6C1] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live Match Counter + Expand/Collapse All Bar */}
      <div className="no-print mb-3.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#A19A96]">
        <p aria-live="polite" className="font-mono-code tabular-nums">
          <strong className="font-semibold text-[#FDF5F1]">{matchedItemCount}</strong> /{' '}
          {report.totalSeriesCount} kalem · {filteredGroups.length} grup gösteriliyor
          {isSearching ? ` (“${search.trim()}”)` : ''}
        </p>
        <div className="flex items-center gap-2">
          {(isSearching || filterMode !== 'all') && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-full border border-[#352F2C] bg-white/[0.03] px-2.5 py-1 font-mono-code text-[11px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Sıfırla
            </button>
          )}
          {!isSearching && filteredGroups.length > 0 && (
            <button
              type="button"
              onClick={toggleAllGroups}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#352F2C] bg-white/[0.03] px-2.5 py-1 font-mono-code text-[11px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
            >
              {allVisibleExpanded ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
                  Tümünü Kapat
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
                  Tümünü Aç
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Mobile Quick Inspector Bar (< lg) */}
      <button
        type="button"
        onClick={openMobileSheet}
        className="no-print mb-3.5 flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[16px] border border-[#7C4FE8]/45 bg-[#1D1815] px-3.5 py-2.5 text-left transition-colors active:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] lg:hidden"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: activeSummaryColor }}
          />
          <div className="min-w-0">
            <span className="block font-mono-code text-[10px] uppercase tracking-wider text-[#A19A96]">
              Seçili Kalem · Grafik &amp; Tarihçe
            </span>
            <span className="block truncate text-[13px] font-semibold text-[#FDF5F1]">
              {activeSummaryLabel}
            </span>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#7C4FE8] px-3 py-1.5 text-[11.5px] font-semibold text-white">
          <LineChartIcon className="h-3.5 w-3.5" aria-hidden="true" />
          İncele
        </span>
      </button>

      {/* 2-Column Split Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left: Responsive Hierarchical Table */}
        <div className="zen-card overflow-hidden rounded-[18px] lg:col-span-7">
          {/* Mobile Header (< sm) */}
          <div className="zen-panel-bar flex items-center justify-between px-3.5 py-2.5 font-mono-code text-[10px] font-medium uppercase tracking-[0.06em] text-[#A19A96] sm:hidden">
            <span>Grup / Kalem</span>
            <span>Güncel · Yıllık</span>
          </div>

          {/* Desktop / Tablet Header (sm+) */}
          <div className="zen-panel-bar hidden items-center gap-2 px-4 py-3 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96] sm:flex">
            <div className="grid flex-1 grid-cols-12 items-center gap-2">
              <div className="col-span-6">Grup / Kalem</div>
              <div className="col-span-2 text-right">Güncel</div>
              <div className="col-span-2 text-right">Yıllık</div>
              <div className="col-span-2 text-right">2025=100</div>
            </div>
            <div className="w-[78px] shrink-0 text-right">Detay</div>
          </div>

          <div className="divide-y divide-[#2E2824]">
            {filteredGroups.length === 0 && (
              <div className="px-4 py-10 text-center">
                <p className="text-[13.5px] text-[#CDC6C1]">
                  Aramanız ve seçili filtreyle eşleşen kalem bulunamadı.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-3.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#7C4FE8] px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#8E64F2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Filtreleri Sıfırla
                </button>
              </div>
            )}

            {filteredGroups.map(({ group, items }) => {
              const isOpen = isSearching || Boolean(expandedGroups[group.id]);
              const isSelectedGroup =
                selection.kind === 'group' && selection.group.id === group.id;
              const groupWeight =
                report.weightProfile === 'tuik_2026'
                  ? group.tuik2026NormalizedWeight
                  : group.studentBudgetWeight;
              const groupColor = GROUP_ACCENT_COLORS[group.id] ?? group.color;

              return (
                <div key={group.id}>
                  {/* Unified Group Row: Strictly 2 Clean Controls (Accordion Toggle + İncele Button) */}
                  <div
                    className={`flex items-center gap-2 px-3 py-1.5 text-[13px] transition-colors sm:px-4 ${
                      isSelectedGroup ? 'bg-[#7C4FE8]/15' : 'bg-[#231E1A] hover:bg-[#29231F]'
                    }`}
                  >
                    {/* Control 1: Accordion Expand/Collapse */}
                    <button
                      type="button"
                      onClick={() => toggleGroupExpand(group.id)}
                      aria-expanded={isOpen}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-lg py-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:grid sm:grid-cols-12 sm:items-center sm:gap-2"
                    >
                      <div className="flex min-w-0 items-center gap-2 sm:col-span-6">
                        <span className="shrink-0 text-[#A19A96]" aria-hidden="true">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: groupColor }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-[#FDF5F1]">
                            {group.name}
                          </span>
                          <span className="block font-mono-code text-[10.5px] font-normal text-[#A19A96] tabular-nums">
                            <span className="sm:hidden">
                              Ağırlık %{formatNumber(groupWeight, 1)} · Endeks{' '}
                              {formatNumber(group.latestIndex, 1)}
                            </span>
                            <span className="hidden sm:inline">
                              Ağırlık %{formatNumber(groupWeight, 1)} · {items.length} kalem
                            </span>
                          </span>
                        </span>
                      </div>

                      {/* Mobile inline right metric summary */}
                      <div className="shrink-0 text-right font-mono-code tabular-nums sm:hidden">
                        <span
                          className={`block text-[12.5px] font-semibold ${
                            (group.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                          }`}
                        >
                          {formatPct(group.latestYoY, 1)}
                        </span>
                        <span className="block text-[10px] text-[#A19A96]">
                          {formatPct(group.cumulativeChange, 1, true)}
                        </span>
                      </div>

                      {/* Desktop columns */}
                      <div className="hidden whitespace-nowrap text-right font-mono-code text-[12px] font-medium text-[#CDC6C1] tabular-nums sm:col-span-2 sm:block">
                        {formatNumber(group.latestIndex, 1)}
                      </div>
                      <div
                        className={`hidden whitespace-nowrap text-right font-mono-code font-semibold tabular-nums sm:col-span-2 sm:block ${
                          (group.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                        }`}
                      >
                        {formatPct(group.latestYoY, 1)}
                      </div>
                      <div className="hidden whitespace-nowrap text-right font-mono-code text-[12px] font-medium text-[#CDC6C1] tabular-nums sm:col-span-2 sm:block">
                        {formatPct(group.cumulativeChange, 1, true)}
                      </div>
                    </button>

                    {/* Control 2: Dedicated "İncele" Button */}
                    <button
                      type="button"
                      onClick={() => handleSelectEntry(`group:${group.id}`)}
                      aria-label={`${group.name} grubunu incele`}
                      aria-pressed={isSelectedGroup}
                      className={`inline-flex min-h-[44px] w-[72px] shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 text-[11.5px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-[36px] sm:w-[78px] ${
                        isSelectedGroup
                          ? 'border-[#B497FF] bg-[#7C4FE8] text-white'
                          : 'border-[#3D3632] bg-white/[0.04] text-[#E7E0DB] hover:border-[#B497FF]/60 hover:bg-[#7C4FE8]/20 hover:text-white'
                      }`}
                    >
                      İncele
                    </button>
                  </div>

                  {/* Child Items */}
                  {isOpen && (
                    <div className="divide-y divide-[#292320] bg-[#1A1512]">
                      {items.map((item) => {
                        const isSelectedItem =
                          selection.kind === 'item' && selection.item.id === item.id;
                        const yoyVal = item.yoyChange;
                        const isNegYoY = yoyVal !== null && yoyVal < 0;
                        const barWidth =
                          yoyVal !== null
                            ? Math.min(100, Math.max(4, (Math.abs(yoyVal) / maxAbsYoY) * 100))
                            : 0;
                        const barColor = isNegYoY ? '#34D399' : groupColor;
                        const priceText =
                          item.seriesMode.startsWith('webtufe_') ||
                          item.unit.startsWith('Endeks')
                            ? formatNumber(item.latestPrice, 1)
                            : formatTRY(item.latestPrice);
                        const cumVal = item.cumulativeChange ?? item.totalChange;
                        const cumText = cumVal !== null ? formatPct(cumVal, 1, true) : null;

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectEntry(`item:${item.id}`)}
                            aria-pressed={isSelectedItem}
                            className={`block w-full text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#B497FF] ${
                              isSelectedItem
                                ? 'bg-[#7C4FE8]/15 ring-1 ring-inset ring-[#B497FF]/40'
                                : 'hover:bg-white/[0.03] active:bg-white/[0.04]'
                            }`}
                          >
                            {/* Mobile Row Layout (< sm) */}
                            <div className="flex min-h-[48px] items-center justify-between gap-3 px-3.5 py-2.5 sm:hidden">
                              <div className="min-w-0 flex-1 pl-2">
                                <div className="text-[13px] font-medium leading-snug text-[#E7E0DB]">
                                  {item.shortName}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#A19A96]">
                                  <span className="truncate">{item.sourceLabel}</span>
                                  {!item.inIndex && (
                                    <span className="shrink-0 rounded-full border border-[#352F2C] bg-white/[0.04] px-1.5 py-0.5 font-mono-code text-[9.5px] text-[#CDC6C1]">
                                      Ek İzleme
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="shrink-0 text-right font-mono-code tabular-nums">
                                <div className="whitespace-nowrap text-[13px] font-semibold text-[#FDF5F1]">
                                  {priceText}
                                </div>
                                <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[11px]">
                                  {yoyVal !== null ? (
                                    <span
                                      className={`font-semibold ${
                                        isNegYoY ? 'text-[#34D399]' : 'text-[#B497FF]'
                                      }`}
                                    >
                                      {formatPct(yoyVal, 1)}
                                    </span>
                                  ) : (
                                    <span className="text-[#8C8580]">—</span>
                                  )}
                                  {cumText && (
                                    <span className="text-[10px] text-[#A19A96]">
                                      · {item.cumulativeChange !== null ? '25=100' : 'Top.'}{' '}
                                      {cumText}
                                    </span>
                                  )}
                                </div>
                                {yoyVal !== null && (
                                  <div className="ml-auto mt-1 h-1 w-16 overflow-hidden rounded-full bg-[#2E2824]">
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${barWidth}%`,
                                        backgroundColor: barColor,
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Desktop / Tablet Row Layout (sm+) */}
                            <div className="hidden items-center gap-2 px-4 py-2.5 text-[12.5px] sm:flex">
                              <div className="grid flex-1 grid-cols-12 items-center gap-2">
                                <div className="col-span-6 pl-6 pr-2">
                                  <div className="font-medium text-[#E7E0DB]">{item.shortName}</div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#A19A96]">
                                    <span>{item.sourceLabel}</span>
                                    {!item.inIndex && (
                                      <span className="rounded-full border border-[#352F2C] bg-white/[0.04] px-1.5 py-0.5 font-mono-code text-[9.5px] text-[#CDC6C1]">
                                        Ek İzleme
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="col-span-2 whitespace-nowrap text-right font-mono-code font-medium text-[#FDF5F1] tabular-nums">
                                  {priceText}
                                </div>

                                <div className="col-span-2 pl-2 text-right font-mono-code tabular-nums">
                                  {yoyVal !== null ? (
                                    <div>
                                      <span
                                        className={`font-semibold ${
                                          isNegYoY ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                                        }`}
                                      >
                                        {formatPct(yoyVal, 1)}
                                      </span>
                                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#2E2824]">
                                        <div
                                          className="h-full rounded-full"
                                          style={{
                                            width: `${barWidth}%`,
                                            backgroundColor: barColor,
                                          }}
                                        />
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-[#8C8580]">—</span>
                                  )}
                                </div>

                                <div className="col-span-2 whitespace-nowrap text-right font-mono-code text-[12px] text-[#A19A96] tabular-nums">
                                  {cumText ?? '—'}
                                </div>
                              </div>

                              <div className="flex w-[78px] shrink-0 justify-end">
                                <span
                                  className={`font-mono-code text-[11px] ${
                                    isSelectedItem ? 'font-semibold text-[#B497FF]' : 'text-[#8C8580]'
                                  }`}
                                >
                                  {isSelectedItem ? 'Seçili' : 'Detay →'}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Sticky Inspector Card (Desktop lg+) with viewport max-height scroll */}
        <aside className="zen-card chart-scroll hidden rounded-[18px] p-5 sm:p-6 lg:sticky lg:top-24 lg:col-span-5 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
          {selection.kind === 'group' ? (
            <GroupInspector
              group={selection.group}
              report={report}
              chartData={inspectorChartData}
            />
          ) : (
            <ItemInspector
              item={selection.item}
              group={selection.group}
              displayStartPeriod={report.displayStartPeriod}
              chartData={inspectorChartData}
            />
          )}
        </aside>
      </div>

      {/* Mobile Bottom Sheet Inspector (< lg) with Focus Trap & Focus Restore */}
      {mobileSheetOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sepet kalemi detay inceleme"
            className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm lg:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeMobileSheet();
            }}
          >
            <div
              ref={sheetDialogRef}
              className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-t-[22px] border-t border-[#3D3632] bg-[#1D1815] shadow-2xl"
            >
              {/* Sheet Drag Handle & Header */}
              <div className="flex shrink-0 items-center justify-between border-b border-[#2E2824] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-8 rounded-full bg-[#463F3B]" aria-hidden="true" />
                  <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                    Kalem Detayı &amp; Grafik
                  </span>
                </div>
                <button
                  ref={sheetCloseBtnRef}
                  type="button"
                  onClick={closeMobileSheet}
                  aria-label="Detay panelini kapat"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#352F2C] bg-white/[0.04] text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="overflow-y-auto px-4 pt-4 pb-6">
                {selection.kind === 'group' ? (
                  <GroupInspector
                    group={selection.group}
                    report={report}
                    chartData={inspectorChartData}
                  />
                ) : (
                  <ItemInspector
                    item={selection.item}
                    group={selection.group}
                    displayStartPeriod={report.displayStartPeriod}
                    chartData={inspectorChartData}
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}

function GroupInspector({
  group,
  report,
  chartData,
}: {
  group: ExpenditureGroup;
  report: IndexReport;
  chartData: Array<{ period: string; label: string; value: number }>;
}) {
  const weight =
    report.weightProfile === 'tuik_2026'
      ? group.tuik2026NormalizedWeight
      : group.studentBudgetWeight;
  const contrib = report.latestHeadline.groupYoYContrib[group.id] ?? 0;
  const indexedCount = group.items.filter((i) => i.inIndex).length;
  const supplementaryCount = group.items.length - indexedCount;
  const accentColor = GROUP_ACCENT_COLORS[group.id] ?? group.color;

  return (
    <div>
      <div className="flex items-center gap-2">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: accentColor }}
        />
        <span className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          GRUP {group.code} · {group.tuikGroupName}
        </span>
      </div>
      <h3 className="font-display mt-1.5 text-xl font-medium tracking-[-0.02em] text-[#FDF5F1]">
        {group.name}
      </h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-[#CDC6C1]">{group.description}</p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Yıllık ({formatPeriodShort(report.latestPeriod)})
          </span>
          <span
            className={`font-display mt-1 block tabular-nums text-xl font-medium ${
              (group.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
            }`}
          >
            {formatPct(group.latestYoY, 2)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Puan Katkısı
          </span>
          <span
            className={`font-display mt-1 block tabular-nums text-xl font-medium ${
              contrib < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
            }`}
          >
            {formatPoints(contrib, 2)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Sepet Ağırlığı
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            %{formatNumber(weight, 2)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            2025=100 Kümülatif
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {formatPct(group.cumulativeChange, 1, true)}
          </span>
        </div>
      </div>

      <div className="mt-5">
        <p className="mb-2 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          GRUP ENDEKS SEYRİ (OCA 2025 = 100)
        </p>
        <InteractiveChartFrame
          title={`${group.name} · Grup Endeks Seyri (Oca 2025 = 100)`}
          subtitle={`COICOP-2018: ${group.tuikGroupName}`}
          pointCount={chartData.length}
          heightClass="h-[195px]"
          minPointPx={24}
          compact={true}
          surfaceBg="#1D1815"
          srSummary={`${group.name} grubu Ocak 2025 = 100 endeksi ${formatNumber(group.latestIndex, 2)}, kümülatif değişim ${formatPct(group.cumulativeChange, 1, true)}, yıllık ${formatPct(group.latestYoY, 2)}.`}
        >
          {({ isExpanded, tickGap, yAxisWidth }) => (
            <ResponsiveContainer width="100%" height="100%" debounce={40}>
              <AreaChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#A19A96' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                  minTickGap={tickGap}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: '#A19A96' }}
                  tickLine={false}
                  axisLine={false}
                  domain={['auto', 'auto']}
                  width={yAxisWidth}
                />
                <ReferenceLine y={100} stroke="#544E4B" strokeDasharray="3 3" />
                <Tooltip
                  allowEscapeViewBox={{ x: false, y: false }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-1.5 text-[12px] tabular-nums">
                        <p className="font-mono-code text-[10.5px] text-[#A19A96]">
                          {formatPeriodFull(pt.period)} · Oca 2025 = 100
                        </p>
                        <p className="font-mono-code font-semibold text-[#FDF5F1]">
                          {formatNumber(pt.value, 1)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={accentColor}
                  strokeWidth={2}
                  fill={accentColor}
                  fillOpacity={0.16}
                />
                {isExpanded && chartData.length > 6 && (
                  <Brush
                    dataKey="label"
                    height={24}
                    stroke="#7C4FE8"
                    fill="#16120F"
                    travellerWidth={10}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          )}
        </InteractiveChartFrame>
      </div>

      <div className="mt-4 border-t border-[#2E2824] pt-3 text-[12px] text-[#A19A96]">
        Bu grupta <strong className="text-[#FDF5F1]">{indexedCount}</strong> endeks içi seri
        {supplementaryCount > 0 ? (
          <>
            {' '}
            ve <strong className="text-[#FDF5F1]">{supplementaryCount}</strong> adet ek izleme
            serisi
          </>
        ) : null}{' '}
        yer alıyor.
      </div>
    </div>
  );
}

function ItemInspector({
  item,
  group,
  displayStartPeriod,
  chartData,
}: {
  item: TrackedItem;
  group: ExpenditureGroup;
  displayStartPeriod: string;
  chartData: Array<{ period: string; label: string; value: number }>;
}) {
  const badge = confidenceBadgeMeta(item.confidence);
  const isIndexUnit =
    item.seriesMode.startsWith('webtufe_') || item.unit.startsWith('Endeks');
  const accentColor = GROUP_ACCENT_COLORS[group.id] ?? group.color;

  const displayObs = useMemo(() => [...item.displayObservations].reverse(), [item.displayObservations]);
  const archiveObs = useMemo(
    () =>
      [...item.rawObservations]
        .filter((o) => o.date.slice(0, 7) < displayStartPeriod)
        .reverse(),
    [item.rawObservations, displayStartPeriod]
  );

  const [showArchive, setShowArchive] = useState(false);

  // Reset archive toggle when switching items (auto-open if item only has pre-2025 observations)
  useEffect(() => {
    setShowArchive(displayObs.length === 0 && archiveObs.length > 0);
  }, [item.id, displayObs.length, archiveObs.length]);

  const cumVal = item.cumulativeChange ?? item.totalChange;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          {group.code} · {group.shortName}
        </span>
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono-code text-[10px] font-medium ${badge.className}`}
        >
          {badge.label}
        </span>
      </div>

      <h3 className="font-display mt-2 text-[18px] font-medium leading-snug tracking-[-0.02em] text-[#FDF5F1]">
        {item.name}
      </h3>
      <p className="mt-1 font-mono-code text-[11.5px] text-[#A19A96]">{item.sourceLabel}</p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Güncel ({item.unit})
          </span>
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#B497FF]">
            {isIndexUnit ? formatNumber(item.latestPrice, 1) : formatTRY(item.latestPrice)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Yıllık Değişim
          </span>
          <span
            className={`font-display mt-1 block tabular-nums text-xl font-medium ${
              (item.yoyChange ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
            }`}
          >
            {formatPct(item.yoyChange, 1)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            {item.cumulativeChange !== null ? '2025=100 Kümülatif' : 'Toplam Değişim'}
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {formatPct(cumVal, 1, true)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Grup İçi Pay
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {item.inIndex ? `%${item.intraGroupWeight}` : 'Ek İzleme'}
          </span>
        </div>
      </div>

      {chartData.length >= 2 && (
        <div className="mt-5">
          <p className="mb-2 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
            2025–2026 FİYAT / ENDEKS SEYRİ ({item.unit})
          </p>
          <InteractiveChartFrame
            title={item.name}
            subtitle={`${item.sourceLabel} · Birim: ${item.unit}`}
            pointCount={chartData.length}
            heightClass="h-[185px]"
            minPointPx={24}
            compact={true}
            surfaceBg="#1D1815"
            srSummary={`${item.name} güncel değeri ${isIndexUnit ? formatNumber(item.latestPrice, 1) : formatTRY(item.latestPrice)}, yıllık değişim ${formatPct(item.yoyChange, 1)}.`}
          >
            {({ isExpanded, tickGap, yAxisWidth }) => (
              <ResponsiveContainer width="100%" height="100%" debounce={40}>
                <AreaChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: '#A19A96' }}
                    tickLine={false}
                    axisLine={{ stroke: '#352F2C' }}
                    minTickGap={tickGap}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#A19A96' }}
                    tickLine={false}
                    axisLine={false}
                    domain={['auto', 'auto']}
                    width={yAxisWidth + 4}
                  />
                  {isIndexUnit && (
                    <ReferenceLine y={100} stroke="#544E4B" strokeDasharray="3 3" />
                  )}
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-1.5 text-[12px] tabular-nums">
                          <p className="font-mono-code text-[10.5px] text-[#A19A96]">
                            {pt.period.length === 7 ? formatPeriodFull(pt.period) : pt.label}
                          </p>
                          <p className="font-mono-code font-semibold text-[#B497FF]">
                            {isIndexUnit ? formatNumber(pt.value, 2) : formatTRY(pt.value)}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type={item.seriesMode === 'step' ? 'stepAfter' : 'monotone'}
                    dataKey="value"
                    stroke={accentColor}
                    strokeWidth={2}
                    fill={accentColor}
                    fillOpacity={0.16}
                  />
                  {isExpanded && chartData.length > 6 && (
                    <Brush
                      dataKey="label"
                      height={24}
                      stroke="#7C4FE8"
                      fill="#16120F"
                      travellerWidth={10}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            )}
          </InteractiveChartFrame>
        </div>
      )}

      {/* Exact Dated Observation History (2025+ Primary + Collapsible 2023–2024 Archive) */}
      <div className="mt-5 border-t border-[#2E2824] pt-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
            GÖZLEM TARİHÇESİ · 2025+ ({displayObs.length} KAYIT)
          </p>
          {archiveObs.length > 0 && (
            <span className="font-mono-code text-[10px] text-[#A19A96]">
              Toplam {item.rawObservations.length} kayıt
            </span>
          )}
        </div>

        {displayObs.length > 0 ? (
          <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
            {displayObs.map((obs, idx) => (
              <div
                key={`${obs.date}-${idx}`}
                className="rounded-xl border border-[#2E2824] bg-[#1A1512] px-3 py-2.5 text-[12px]"
              >
                <div className="flex items-center justify-between gap-2 font-mono-code tabular-nums">
                  <span className="text-[#A19A96]">
                    {obs.period ? `${obs.period} · ` : ''}
                    {formatDateTR(obs.date)}
                  </span>
                  <strong className="shrink-0 text-[#FDF5F1]">
                    {isIndexUnit ? formatNumber(obs.price, 2) : formatTRY(obs.price)}
                  </strong>
                </div>
                {obs.note && (
                  <p className="mt-1 text-[11.5px] leading-snug text-[#CDC6C1]">{obs.note}</p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-[#2E2824] bg-[#1A1512] px-3 py-2.5 text-[12px] text-[#A19A96]">
            2025 sonrasında yeni tarife değişikliği gözlenmedi; güncel değer son arşiv gözleminden
            taşınır.
          </p>
        )}

        {archiveObs.length > 0 && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowArchive((prev) => !prev)}
              aria-expanded={showArchive}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#352F2C] bg-white/[0.02] px-3 py-2 font-mono-code text-[11px] font-medium text-[#CDC6C1] transition-colors hover:border-white/25 hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Archive className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
                2023–2024 arşivi ({archiveObs.length} kayıt)
              </span>
              {showArchive ? (
                <ChevronDown className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
              )}
            </button>

            {showArchive && (
              <div className="mt-2 max-h-48 space-y-2 overflow-y-auto pr-1">
                {archiveObs.map((obs, idx) => (
                  <div
                    key={`archive-${obs.date}-${idx}`}
                    className="rounded-xl border border-[#2E2824] bg-[#16120F] px-3 py-2 text-[11.5px]"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono-code tabular-nums">
                      <span className="text-[#A19A96]">
                        {obs.period ? `${obs.period} · ` : ''}
                        {formatDateTR(obs.date)}
                      </span>
                      <strong className="shrink-0 text-[#E7E0DB]">
                        {isIndexUnit ? formatNumber(obs.price, 2) : formatTRY(obs.price)}
                      </strong>
                    </div>
                    {obs.note && (
                      <p className="mt-1 text-[11px] leading-snug text-[#B6AFAB]">{obs.note}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
