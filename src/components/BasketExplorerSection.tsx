import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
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
  Brush,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { groupCssColor } from '../../shared/groups';
import { isGroupId } from '../data/schemas';
import type {
  ExpenditureSubgroup,
  GroupId,
  PublicExpenditureGroup,
  PublicIndexReport,
} from '../types';
import {
  formatAxisNumber,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
} from '../utils/format';
import { InteractiveChartFrame } from './InteractiveChartFrame';

interface BasketExplorerSectionProps {
  report: PublicIndexReport;
  focusedGroupId?: GroupId | null;
  focusedSubgroupId?: string | null;
  focusNonce?: number;
}

type ViewMode = 'tree' | 'yoy' | 'mom' | 'weight';
type SortDir = 'desc' | 'asc';

type Selection =
  | { kind: 'group'; group: PublicExpenditureGroup }
  | { kind: 'subgroup'; subgroup: ExpenditureSubgroup; group: PublicExpenditureGroup };

function normalizeSearchTr(text: string): string {
  return text.trim().toLocaleLowerCase('tr-TR');
}

const INDEX_Y_DOMAIN: [(dataMin: number) => number, (dataMax: number) => number] = [
  (dataMin) => Math.floor(Math.min(100, dataMin) - 6),
  (dataMax) => Math.ceil(Math.max(100, dataMax) + 4),
];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function BasketExplorerSection({
  report,
  focusedGroupId = null,
  focusedSubgroupId = null,
  focusNonce,
}: BasketExplorerSectionProps) {
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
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
  const [collapsedDuringSearch, setCollapsedDuringSearch] = useState<Record<string, boolean>>({});

  const sheetDialogRef = useRef<HTMLDivElement | null>(null);
  const sheetCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const sheetTouchStartYRef = useRef<number | null>(null);

  const normalizedQuery = normalizeSearchTr(search);
  const isSearching = normalizedQuery.length > 0;

  // Whenever the search query changes, start matching groups expanded while allowing manual collapse
  useEffect(() => {
    setCollapsedDuringSearch({});
  }, [normalizedQuery]);

  const groupById = useMemo(
    () => new Map<GroupId, PublicExpenditureGroup>(report.groups.map((g) => [g.id, g])),
    [report.groups]
  );

  const defaultSelection = useMemo<Selection>(() => {
    if (focusedSubgroupId) {
      for (const g of report.groups) {
        const sub = g.subgroups.find((s) => s.id === focusedSubgroupId);
        if (sub) return { kind: 'subgroup', subgroup: sub, group: g };
      }
    }
    if (focusedGroupId) {
      const g = groupById.get(focusedGroupId);
      if (g) return { kind: 'group', group: g };
    }
    const diningGroup = groupById.get('yemekhane_kafe') ?? report.groups[0];
    const yemekhaneSub = diningGroup.subgroups.find((s) => s.id === 'yemekhane_merkez');
    if (yemekhaneSub) {
      return { kind: 'subgroup', subgroup: yemekhaneSub, group: diningGroup };
    }
    return { kind: 'group', group: report.groups[0] };
  }, [report.groups, groupById, focusedGroupId, focusedSubgroupId]);

  const [selectionId, setSelectionId] = useState<string | null>(null);

  const selection: Selection = useMemo(() => {
    if (!selectionId) return defaultSelection;
    if (selectionId.startsWith('group:')) {
      const rawId = selectionId.slice('group:'.length);
      if (isGroupId(rawId)) {
        const g = groupById.get(rawId);
        if (g) return { kind: 'group', group: g };
      }
    }
    if (selectionId.startsWith('subgroup:')) {
      const sid = selectionId.slice('subgroup:'.length);
      for (const g of report.groups) {
        const sub = g.subgroups.find((s) => s.id === sid);
        if (sub) return { kind: 'subgroup', subgroup: sub, group: g };
      }
    }
    return defaultSelection;
  }, [selectionId, report.groups, groupById, defaultSelection]);

  const openMobileSheet = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      lastFocusedRef.current = document.activeElement;
    }
    setMobileSheetOpen(true);
  }, []);

  const closeMobileSheet = useCallback(() => {
    setMobileSheetOpen(false);
  }, []);

  // Re-open group or subgroup & inspector whenever external focus changes (even on repeat clicks)
  useEffect(() => {
    if (!focusedGroupId && !focusedSubgroupId) return;
    if (focusedGroupId) {
      setExpandedGroups((prev) => ({ ...prev, [focusedGroupId]: true }));
      setCollapsedDuringSearch((prev) => {
        if (!prev[focusedGroupId]) return prev;
        const next = { ...prev };
        delete next[focusedGroupId];
        return next;
      });
    }
    if (focusedSubgroupId) {
      setSelectionId(`subgroup:${focusedSubgroupId}`);
    } else if (focusedGroupId) {
      setSelectionId(`group:${focusedGroupId}`);
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      openMobileSheet();
    }
  }, [focusedGroupId, focusedSubgroupId, focusNonce, openMobileSheet]);

  // Body scroll lock, focus trap, Escape close & focus restoration for Mobile Bottom Sheet
  useEffect(() => {
    if (!mobileSheetOpen) return;

    const desktop = window.matchMedia('(min-width: 1024px)');
    if (desktop.matches) {
      setMobileSheetOpen(false);
      return;
    }
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileSheetOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);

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
      desktop.removeEventListener('change', closeOnDesktop);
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
    const q = normalizedQuery;
    return report.groups
      .map((g) => {
        const groupMatches =
          !q ||
          normalizeSearchTr(g.name).includes(q) ||
          normalizeSearchTr(g.shortName).includes(q) ||
          normalizeSearchTr(g.tuikGroupName).includes(q) ||
          normalizeSearchTr(g.code).includes(q);
        const subgroups = g.subgroups.filter((sub) => {
          if (!q || groupMatches) return true;
          return (
            normalizeSearchTr(sub.shortName).includes(q) ||
            normalizeSearchTr(sub.name).includes(q) ||
            normalizeSearchTr(sub.description).includes(q) ||
            normalizeSearchTr(sub.code).includes(q)
          );
        });
        return { group: g, subgroups };
      })
      .filter(({ subgroups }) => subgroups.length > 0);
  }, [report.groups, normalizedQuery]);

  const rankedSubgroups = useMemo(() => {
    const flat = filteredGroups.flatMap(({ group, subgroups }) =>
      subgroups.map((subgroup) => ({ group, subgroup }))
    );
    if (viewMode === 'tree') return flat;

    const getMetric = (sub: ExpenditureSubgroup): number | null => {
      if (viewMode === 'yoy') return sub.latestYoY;
      if (viewMode === 'mom') return sub.latestMoM;
      return sub.headlineWeight;
    };

    return [...flat].sort((a, b) => {
      const va = getMetric(a.subgroup);
      const vb = getMetric(b.subgroup);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return sortDir === 'desc' ? vb - va : va - vb;
    });
  }, [filteredGroups, viewMode, sortDir]);

  const matchedSubgroupCount = useMemo(
    () => filteredGroups.reduce((sum, entry) => sum + entry.subgroups.length, 0),
    [filteredGroups]
  );

  // Dynamic maximum absolute YoY scale (>= 100%) so high-inflation subgroups don't saturate
  const maxAbsYoY = useMemo(() => {
    const vals = report.allSubgroups
      .map((s) => (s.latestYoY !== null ? Math.abs(s.latestYoY) : 0))
      .filter((v) => Number.isFinite(v));
    return Math.max(100, ...vals);
  }, [report.allSubgroups]);

  const isGroupExpanded = useCallback(
    (gid: string) =>
      isSearching ? !collapsedDuringSearch[gid] : Boolean(expandedGroups[gid]),
    [isSearching, collapsedDuringSearch, expandedGroups]
  );

  const allVisibleExpanded = useMemo(() => {
    if (filteredGroups.length === 0) return false;
    return filteredGroups.every(({ group }) => isGroupExpanded(group.id));
  }, [filteredGroups, isGroupExpanded]);

  const toggleAllGroups = () => {
    const nextState = !allVisibleExpanded;
    if (isSearching) {
      setCollapsedDuringSearch((prev) => {
        const updated = { ...prev };
        for (const { group } of filteredGroups) {
          updated[group.id] = !nextState;
        }
        return updated;
      });
      return;
    }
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
    setViewMode('tree');
    setSortDir('desc');
    setCollapsedDuringSearch({});
  };

  const inspectorChartData = useMemo(() => {
    if (selection.kind === 'group') {
      return selection.group.series.map((pt) => ({
        period: pt.period,
        label: pt.label,
        value: Number(pt.index.toFixed(2)),
        mom: pt.mom,
        yoy: pt.yoy,
      }));
    }
    return selection.subgroup.series.map((pt) => ({
      period: pt.period,
      label: pt.label,
      value: Number(pt.index.toFixed(2)),
      mom: pt.mom,
      yoy: pt.yoy,
    }));
  }, [selection]);

  const toggleGroupExpand = (gid: string) => {
    if (isSearching) {
      setCollapsedDuringSearch((prev) => ({ ...prev, [gid]: !prev[gid] }));
      return;
    }
    setExpandedGroups((prev) => ({ ...prev, [gid]: !prev[gid] }));
  };

  const activeSummaryLabel =
    selection.kind === 'group' ? selection.group.name : selection.subgroup.shortName;
  const activeSummaryColor = groupCssColor(selection.group.id, selection.group.color);

  const viewTabs: Array<readonly [ViewMode, string]> = [
    ['tree', `Grup Kırılımı (${report.groups.length})`],
    ['yoy', 'Yıllık'],
    ['mom', 'Aylık'],
    ['weight', 'Ağırlık'],
  ];

  const hasActiveFilters = isSearching || viewMode !== 'tree' || sortDir !== 'desc';

  const renderSubgroupRow = (
    subgroup: ExpenditureSubgroup,
    group: PublicExpenditureGroup,
    showParentBadge: boolean
  ) => {
    const isSelectedSub =
      selection.kind === 'subgroup' && selection.subgroup.id === subgroup.id;
    const groupColor = groupCssColor(group.id, group.color);
    const yoyVal = subgroup.latestYoY;
    const momVal = subgroup.latestMoM;
    const isNegYoY = yoyVal !== null && yoyVal < 0;
    const isNegMoM = momVal !== null && momVal < 0;
    const barWidth =
      yoyVal !== null
        ? Math.min(100, Math.max(4, (Math.abs(yoyVal) / maxAbsYoY) * 100))
        : 0;
    const barColor = isNegYoY ? 'var(--series-neg, #34D399)' : groupColor;
    const baseTag =
      subgroup.basePeriod === report.displayStartPeriod
        ? 'Oca 2025 = 100'
        : `${formatPeriodShort(subgroup.basePeriod)} = 100`;

    return (
      <button
        key={subgroup.id}
        type="button"
        onClick={() => handleSelectEntry(`subgroup:${subgroup.id}`)}
        aria-pressed={isSelectedSub}
        className={`block w-full text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#B497FF] ${
          isSelectedSub
            ? 'border-l-2 border-[#B497FF] bg-white/[0.05]'
            : 'hover:bg-white/[0.025] active:bg-white/[0.04]'
        }`}
      >
        {/* Mobile Row Layout (< sm) */}
        <div className="flex min-h-[54px] items-center justify-between gap-3 px-3.5 py-2.5 sm:hidden">
          <div className={`min-w-0 flex-1 ${showParentBadge ? '' : 'pl-2'}`}>
            <div className="flex items-start gap-1.5">
              {showParentBadge && (
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: groupColor }}
                  aria-hidden="true"
                />
              )}
              <span className="text-[13px] font-medium leading-snug text-[#E7E0DB]">
                {subgroup.shortName}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-data text-[10.5px] text-[#A19A96] tabular-nums">
              <span>{subgroup.code}</span>
              <span>·</span>
              <span>Ağırlık %{formatNumber(subgroup.headlineWeight, 2)}</span>
              {showParentBadge && (
                <>
                  <span>·</span>
                  <span className="truncate font-sans">{group.shortName}</span>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right font-data tabular-nums">
            <span
              className={`block text-[13px] font-semibold leading-tight ${
                isNegYoY ? 'text-[#34D399]' : 'text-[#FDF5F1]'
              }`}
            >
              {formatPct(yoyVal, 1)}
            </span>
            <span
              className={`mt-0.5 block text-[10.5px] leading-tight ${
                isNegMoM
                  ? 'text-[#34D399]'
                  : momVal === 0
                  ? 'text-[#8C8580]'
                  : 'text-[#A19A96]'
              }`}
            >
              Aylık {formatPct(momVal, 1, true)}
            </span>
            {yoyVal !== null && (
              <div className="print-bar-track ml-auto mt-1 h-1 w-20 overflow-hidden rounded-sm bg-[#2E2824]">
                <div
                  className="h-full rounded-sm"
                  style={{ width: `${barWidth}%`, backgroundColor: barColor }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Desktop / Tablet Row Layout (sm+) */}
        <div className="hidden items-center gap-2 px-4 py-2.5 text-[12.5px] sm:flex">
          <div className="grid flex-1 grid-cols-12 items-center gap-2">
            <div className={`col-span-5 pr-2 ${showParentBadge ? 'pl-1' : 'pl-6'}`}>
              <div className="flex items-center gap-2">
                {showParentBadge && (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: groupColor }}
                    aria-hidden="true"
                  />
                )}
                <span className="font-medium leading-snug text-[#E7E0DB]">
                  {subgroup.shortName}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-data text-[10.5px] text-[#A19A96] tabular-nums">
                <span>{subgroup.code}</span>
                {showParentBadge ? (
                  <>
                    <span>·</span>
                    <span className="font-sans text-[#B5AEA9]">{group.shortName}</span>
                  </>
                ) : (
                  <>
                    <span>·</span>
                    <span>Grup içi %{formatNumber(subgroup.intraGroupWeight, 1)}</span>
                  </>
                )}
                <span>·</span>
                <span>
                  {baseTag}: {formatPct(subgroup.cumulativeChange, 1, true)}
                </span>
              </div>
            </div>

            <div className="col-span-2 whitespace-nowrap text-right font-data text-[12px] text-[#CDC6C1] tabular-nums">
              %{formatNumber(subgroup.headlineWeight, 2)}
            </div>

            <div
              className={`col-span-2 whitespace-nowrap text-right font-data text-[12px] tabular-nums ${
                isNegMoM
                  ? 'font-medium text-[#34D399]'
                  : momVal === 0
                  ? 'text-[#8C8580]'
                  : 'font-medium text-[#E7E0DB]'
              }`}
            >
              {formatPct(momVal, 1, true)}
            </div>

            <div className="col-span-3 pl-2 text-right font-data tabular-nums">
              {yoyVal !== null ? (
                <div>
                  <span
                    className={`font-semibold ${
                      isNegYoY ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                    }`}
                  >
                    {formatPct(yoyVal, 1)}
                  </span>
                  <div className="print-bar-track mt-1 h-1 w-full overflow-hidden rounded-sm bg-[#2E2824]">
                    <div
                      className="h-full rounded-sm"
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
          </div>

          <div className="flex w-[74px] shrink-0 justify-end">
            <span
              className={`font-data text-[11px] ${
                isSelectedSub ? 'font-semibold text-[#B497FF]' : 'text-[#8C8580]'
              }`}
            >
              {isSelectedSub ? 'Seçili' : 'Detay →'}
            </span>
          </div>
        </div>
      </button>
    );
  };

  return (
    <section
      id="sepet-gezgini"
      tabIndex={-1}
      className="scroll-mt-[76px] border-t border-[#352F2C] pt-11 focus:outline-none sm:pt-14 lg:scroll-mt-[116px]"
    >
      <div className="mb-5 sm:mb-7">
        <p className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          03 · Alt Grup Kırılımı
        </p>
        <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
          Sepet Gezgini · Ana Gruplar ve Alt Gruplar
        </h2>
        <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-[#CDC6C1] sm:text-[14.5px]">
          {report.groups.length} ana harcama grubunun altındaki{' '}
          <strong className="font-semibold text-[#FDF5F1]">
            {report.totalSubgroupCount} alt grubun
          </strong>{' '}
          sepet ağırlıklarını, aylık ve yıllık endeks değişimlerini inceleyin. Bir alt gruba veya
          grubun <strong className="font-semibold text-[#FDF5F1]">İncele</strong> düğmesine
          dokunduğunuzda yakınlaştırılabilir endeks grafiği ve aylık değişim serisi açılır.
        </p>
      </div>

      {/* Controls Bar */}
      <div className="no-print mb-3.5 flex flex-col gap-3 sm:mb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Görünüm ve sıralama seçimi"
            className="zen-seg no-scrollbar inline-flex max-w-full gap-0.5 self-start overflow-x-auto text-[11.5px] sm:text-[12px]"
          >
            {viewTabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={viewMode === id}
                onClick={() => setViewMode(id)}
                className={`shrink-0 whitespace-nowrap rounded-[5px] px-3 py-2 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-3.5 sm:py-1.5 ${
                  viewMode === id
                    ? 'bg-[#FDF5F1] text-[#1A1512]'
                    : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {viewMode !== 'tree' && (
            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              aria-label={
                sortDir === 'desc'
                  ? 'Sıralama yönü: En yüksekten en düşüğe. Artan sıralamaya geçmek için tıklayın.'
                  : 'Sıralama yönü: En düşükten en yükseğe. Azalan sıralamaya geçmek için tıklayın.'
              }
              className="inline-flex h-[36px] items-center gap-1.5 rounded-lg border border-[#352F2C] bg-[#16120F] px-2.5 font-data text-[11.5px] font-medium text-[#FDF5F1] transition-colors hover:border-white/30 hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:h-[34px]"
            >
              {sortDir === 'desc' ? (
                <>
                  <ArrowDownWideNarrow className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
                  <span>En Yüksek</span>
                </>
              ) : (
                <>
                  <ArrowUpNarrowWide className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                  <span>En Düşük</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A19A96]"
              aria-hidden="true"
            />
            <input
              type="text"
              role="searchbox"
              inputMode="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Yurt, EGO, Yemekhane, İletişim ara..."
              aria-label="Alt grup veya ana grup ara"
              className="w-full rounded-lg border border-[#352F2C] bg-[#16120F] py-2 pl-9 pr-10 text-[16px] text-[#FDF5F1] placeholder:text-[#8C8580] focus:border-[#B497FF] focus:outline-none sm:pr-9 sm:text-[13px]"
            />
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Aramayı temizle"
                className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-[#CDC6C1] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:right-2 sm:h-6 sm:w-6"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live Match Counter + Expand/Collapse All Bar */}
      <div className="no-print mb-3.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#A19A96]">
        <p aria-live="polite" className="font-data tabular-nums">
          <strong className="font-semibold text-[#FDF5F1]">{matchedSubgroupCount}</strong> /{' '}
          {report.totalSubgroupCount} alt grup · {filteredGroups.length} ana grup gösteriliyor
          {isSearching ? ` (“${search.trim()}”)` : ''}
        </p>
        <div className="flex items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[#352F2C] bg-transparent px-2.5 py-1 font-data text-[11px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Sıfırla
            </button>
          )}
          {viewMode === 'tree' && filteredGroups.length > 0 && (
            <button
              type="button"
              onClick={toggleAllGroups}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#352F2C] bg-transparent px-2.5 py-1 font-data text-[11px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0"
            >
              {allVisibleExpanded ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                  Tümünü Kapat
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                  Tümünü Aç
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Sticky Mobile Quick Inspector Bar (< lg) */}
      <button
        type="button"
        onClick={openMobileSheet}
        className="no-print sticky top-[62px] z-20 mb-3.5 flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border border-[#3D3632] bg-[#1D1815]/95 px-3.5 py-2.5 text-left shadow-lg shadow-black/40 backdrop-blur-sm transition-colors active:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] lg:hidden"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: activeSummaryColor }}
          />
          <div className="min-w-0">
            <span className="block font-data text-[10.5px] uppercase tracking-wider text-[#A19A96]">
              Seçili {selection.kind === 'group' ? 'Ana Grup' : 'Alt Grup'} · Endeks &amp; Seyir
            </span>
            <span className="block truncate text-[13px] font-semibold text-[#FDF5F1]">
              {activeSummaryLabel}
            </span>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#7C4FE8] px-3 py-1.5 text-[11.5px] font-semibold text-white">
          <LineChartIcon className="h-3.5 w-3.5" aria-hidden="true" />
          İncele
        </span>
      </button>

      {/* 2-Column Split Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left: Responsive Hierarchical / Ranked Subgroup Table */}
        <div className="zen-card overflow-hidden rounded-xl lg:col-span-7">
          {/* Mobile Header (< sm) */}
          <div className="zen-panel-bar flex items-center justify-between px-3.5 py-2.5 font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96] sm:hidden">
            <span>{viewMode === 'tree' ? 'Ana Grup / Alt Grup' : 'Alt Grup'}</span>
            <span>Yıllık / Aylık</span>
          </div>

          {/* Desktop / Tablet Header (sm+) */}
          <div className="zen-panel-bar hidden items-center gap-2 px-4 py-3 font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96] sm:flex">
            <div className="grid flex-1 grid-cols-12 items-center gap-2">
              <div className="col-span-5">
                {viewMode === 'tree' ? 'Ana Grup / Alt Grup' : 'Alt Grup'}
              </div>
              <div className="col-span-2 text-right">Ağırlık</div>
              <div className="col-span-2 text-right">Aylık</div>
              <div className="col-span-3 text-right">Yıllık</div>
            </div>
            <div className="w-[74px] shrink-0 text-right">Detay</div>
          </div>

          <div className="divide-y divide-[#2E2824]">
            {filteredGroups.length === 0 && (
              <div className="px-4 py-10 text-center">
                <p className="text-[13.5px] text-[#CDC6C1]">
                  Aramanızla eşleşen ana grup veya alt grup bulunamadı.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="zen-btn-primary mt-3.5 inline-flex min-h-[38px] items-center gap-1.5 px-4 py-2 text-[12.5px]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Filtreleri Sıfırla
                </button>
              </div>
            )}

            {viewMode === 'tree'
              ? filteredGroups.map(({ group, subgroups }) => {
                  const isOpen = isGroupExpanded(group.id);
                  const isSelectedGroup =
                    selection.kind === 'group' && selection.group.id === group.id;
                  const groupWeight =
                    report.weightProfile === 'tuik_2026'
                      ? group.tuik2026NormalizedWeight
                      : group.studentBudgetWeight;
                  const groupColor = groupCssColor(group.id, group.color);
                  const isNegMoM = group.latestMoM !== null && group.latestMoM < 0;

                  return (
                    <div key={group.id}>
                      {/* Unified Group Row: Accordion Toggle + İncele Button */}
                      <div
                        className={`flex items-center gap-2 px-3 py-1.5 text-[13px] transition-colors sm:px-4 ${
                          isSelectedGroup
                            ? 'border-l-2 border-[#B497FF] bg-white/[0.06]'
                            : 'bg-[#231E1A] hover:bg-[#29231F]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleGroupExpand(group.id)}
                          aria-expanded={isOpen}
                          className="flex min-h-[46px] min-w-0 flex-1 items-center justify-between gap-2 rounded-md py-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:grid sm:grid-cols-12 sm:items-center sm:gap-2"
                        >
                          <div className="flex min-w-0 items-start gap-2 sm:col-span-5 sm:items-center">
                            <span className="mt-0.5 shrink-0 text-[#A19A96] sm:mt-0" aria-hidden="true">
                              {isOpen ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </span>
                            <span
                              className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full sm:mt-0"
                              style={{ backgroundColor: groupColor }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0">
                              <span className="block font-semibold leading-snug text-[#FDF5F1] sm:truncate">
                                {group.name}
                              </span>
                              <span className="mt-0.5 block font-data text-[10.5px] font-normal text-[#A19A96] tabular-nums sm:mt-0">
                                <span className="sm:hidden">
                                  %{formatNumber(groupWeight, 1)} · {subgroups.length} alt grup
                                </span>
                                <span className="hidden sm:inline">
                                  {subgroups.length} alt grup · Oca 2025 = 100:{' '}
                                  {formatPct(group.cumulativeChange, 1, true)}
                                </span>
                              </span>
                            </span>
                          </div>

                          {/* Mobile inline right metric summary */}
                          <div className="shrink-0 text-right font-data tabular-nums sm:hidden">
                            <span
                              className={`block text-[12.5px] font-semibold ${
                                (group.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                              }`}
                            >
                              {formatPct(group.latestYoY, 1)}
                            </span>
                            <span
                              className={`block text-[10.5px] ${
                                isNegMoM ? 'text-[#34D399]' : 'text-[#A19A96]'
                              }`}
                            >
                              Aylık {formatPct(group.latestMoM, 1, true)}
                            </span>
                          </div>

                          {/* Desktop columns */}
                          <div className="hidden whitespace-nowrap text-right font-data text-[12px] font-semibold text-[#FDF5F1] tabular-nums sm:col-span-2 sm:block">
                            %{formatNumber(groupWeight, 2)}
                          </div>
                          <div
                            className={`hidden whitespace-nowrap text-right font-data text-[12px] font-medium tabular-nums sm:col-span-2 sm:block ${
                              isNegMoM ? 'text-[#34D399]' : 'text-[#CDC6C1]'
                            }`}
                          >
                            {formatPct(group.latestMoM, 1, true)}
                          </div>
                          <div
                            className={`hidden whitespace-nowrap text-right font-data font-semibold tabular-nums sm:col-span-3 sm:block ${
                              (group.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                            }`}
                          >
                            {formatPct(group.latestYoY, 1)}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSelectEntry(`group:${group.id}`)}
                          aria-label={`${group.name} grubunu incele`}
                          aria-pressed={isSelectedGroup}
                          className={`inline-flex min-h-[40px] w-[58px] shrink-0 items-center justify-center rounded-md border px-1.5 text-[11.5px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-[32px] sm:w-[74px] sm:px-2 ${
                            isSelectedGroup
                              ? 'border-[#B497FF] bg-[#7C4FE8] text-white'
                              : 'border-[#3D3632] bg-transparent text-[#CDC6C1] hover:border-white/30 hover:bg-white/[0.04] hover:text-white'
                          }`}
                        >
                          İncele
                        </button>
                      </div>

                      {/* Child Subgroups */}
                      {isOpen && (
                        <div className="divide-y divide-[#292320] bg-[#1A1512]">
                          {subgroups.map((sub) => renderSubgroupRow(sub, group, false))}
                        </div>
                      )}
                    </div>
                  );
                })
              : (
                <div className="divide-y divide-[#292320] bg-[#1A1512]">
                  {rankedSubgroups.map(({ subgroup, group }) =>
                    renderSubgroupRow(subgroup, group, true)
                  )}
                </div>
              )}
          </div>
        </div>

        {/* Right: Sticky Inspector Card (Desktop lg+, and full-height in print) */}
        <aside className="zen-card chart-scroll hidden rounded-xl p-5 sm:p-6 lg:sticky lg:top-[116px] lg:col-span-5 lg:block lg:max-h-[calc(100vh-8.5rem)] lg:overflow-y-auto print:static print:block print:max-h-none print:overflow-visible">
          {selection.kind === 'group' ? (
            <GroupInspector
              group={selection.group}
              report={report}
              chartData={inspectorChartData}
              onSelectSubgroup={(subId) => handleSelectEntry(`subgroup:${subId}`)}
            />
          ) : (
            <SubgroupInspector
              subgroup={selection.subgroup}
              group={selection.group}
              latestPeriod={report.latestPeriod}
              chartData={inspectorChartData}
              onSelectGroup={(gid) => handleSelectEntry(`group:${gid}`)}
            />
          )}
        </aside>
      </div>

      {/* Mobile Bottom Sheet Inspector (< lg) */}
      {mobileSheetOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Alt grup detay inceleme"
            className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm lg:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeMobileSheet();
            }}
          >
            <div
              ref={sheetDialogRef}
              className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-t-2xl border-t border-[#3D3632] bg-[#1D1815] shadow-2xl"
            >
              <div
                onTouchStart={(e) => {
                  sheetTouchStartYRef.current = e.touches[0]?.clientY ?? null;
                }}
                onTouchEnd={(e) => {
                  const startY = sheetTouchStartYRef.current;
                  const endY = e.changedTouches[0]?.clientY ?? null;
                  sheetTouchStartYRef.current = null;
                  if (startY !== null && endY !== null && endY - startY > 56) {
                    closeMobileSheet();
                  }
                }}
                className="flex shrink-0 touch-none items-center justify-between border-b border-[#2E2824] px-4 py-3"
              >
                <div className="flex items-center gap-2">
                  <span className="h-1 w-8 rounded-full bg-[#463F3B]" aria-hidden="true" />
                  <span className="font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                    {selection.kind === 'group' ? 'Ana Grup Özeti' : 'Alt Grup Detayı & Grafik'}
                  </span>
                </div>
                <button
                  ref={sheetCloseBtnRef}
                  type="button"
                  onClick={closeMobileSheet}
                  aria-label="Detay panelini kapat"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#352F2C] bg-white/[0.03] text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="overflow-y-auto px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
                {selection.kind === 'group' ? (
                  <GroupInspector
                    group={selection.group}
                    report={report}
                    chartData={inspectorChartData}
                    onSelectSubgroup={(subId) => setSelectionId(`subgroup:${subId}`)}
                  />
                ) : (
                  <SubgroupInspector
                    subgroup={selection.subgroup}
                    group={selection.group}
                    latestPeriod={report.latestPeriod}
                    chartData={inspectorChartData}
                    onSelectGroup={(gid) => setSelectionId(`group:${gid}`)}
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

interface InspectorChartPoint {
  period: string;
  label: string;
  value: number;
  mom: number | null;
  yoy: number | null;
}

function GroupInspector({
  group,
  report,
  chartData,
  onSelectSubgroup,
}: {
  group: PublicExpenditureGroup;
  report: PublicIndexReport;
  chartData: InspectorChartPoint[];
  onSelectSubgroup: (subgroupId: string) => void;
}) {
  const weight =
    report.weightProfile === 'tuik_2026'
      ? group.tuik2026NormalizedWeight
      : group.studentBudgetWeight;
  const contrib = report.latestHeadline.groupYoYContrib[group.id] ?? 0;
  const accentColor = groupCssColor(group.id, group.color);

  return (
    <div>
      <div className="flex items-center gap-2">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: accentColor }}
        />
        <span className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          GRUP {group.code} · {group.tuikGroupName}
        </span>
      </div>
      <h3 className="font-display mt-1.5 text-xl font-medium tracking-[-0.02em] text-[#FDF5F1]">
        {group.name}
      </h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-[#CDC6C1]">{group.description}</p>

      <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#352F2C] bg-[#352F2C]">
        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
            Yıllık ({formatPeriodShort(report.latestPeriod)})
          </span>
          <span
            className={`font-display mt-1 block tabular-nums text-xl font-medium ${
              (group.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
            }`}
          >
            {formatPct(group.latestYoY, 2)}
          </span>
          <span
            className={`mt-0.5 block font-data text-[10.5px] tabular-nums ${
              (group.latestMoM ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#A19A96]'
            }`}
          >
            Aylık: {formatPct(group.latestMoM, 2, true)}
          </span>
        </div>
        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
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
        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
            Sepet Ağırlığı
          </span>
          <span className="mt-1 block font-data tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            %{formatNumber(weight, 2)}
          </span>
        </div>
        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
            Oca 2025 = 100 Kümülatif
          </span>
          <span className="mt-1 block font-data tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {formatPct(group.cumulativeChange, 1, true)}
          </span>
          <span className="mt-0.5 block font-data text-[10px] text-[#A19A96] tabular-nums">
            Endeks: {formatNumber(group.latestIndex, 1)}
          </span>
        </div>
      </div>

      <div className="mt-5">
        <p className="mb-2 font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          Grup Endeks Seyri (Oca 2025 = 100)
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
          {({ isExpanded, tickGap, yAxisWidth, zoom }) => (
            <ResponsiveContainer width="100%" height="100%" debounce={40}>
              <LineChart data={chartData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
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
                  domain={INDEX_Y_DOMAIN}
                  tickFormatter={(v) => formatAxisNumber(Number(v))}
                  width={yAxisWidth}
                />
                <ReferenceLine
                  y={100}
                  stroke="var(--series-ref-line, #544E4B)"
                  strokeDasharray="3 3"
                  label={{
                    value: 'Baz = 100',
                    position: 'insideBottomRight',
                    fill: 'var(--series-ref-label, #A19A96)',
                    fontSize: 9.5,
                  }}
                />
                <Tooltip
                  allowEscapeViewBox={{ x: false, y: false }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as InspectorChartPoint;
                    return (
                      <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-1.5 text-[12px] tabular-nums">
                        <p className="font-data text-[10.5px] text-[#A19A96]">
                          {formatPeriodFull(pt.period)} · Oca 2025 = 100
                        </p>
                        <p className="font-data font-semibold text-[#FDF5F1]">
                          Endeks: {formatNumber(pt.value, 1)}
                        </p>
                        {pt.mom !== null && (
                          <p className="font-data text-[11px] text-[#CDC6C1]">
                            Aylık: {formatPct(pt.mom, 2, true)}
                          </p>
                        )}
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={accentColor}
                  strokeWidth={2.2}
                  dot={zoom >= 2 ? { r: 2.2, fill: accentColor } : false}
                  activeDot={{ r: 4, fill: accentColor, stroke: '#1A1512', strokeWidth: 1.5 }}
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
              </LineChart>
            </ResponsiveContainer>
          )}
        </InteractiveChartFrame>
      </div>

      {/* Clickable Subgroup Breakdown */}
      <div className="mt-5 border-t border-[#2E2824] pt-4">
        <p className="mb-2.5 font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          Alt Grup Kırılımı ({group.subgroups.length} Alt Grup)
        </p>
        <div className="divide-y divide-[#292320] overflow-hidden rounded-lg border border-[#2E2824] bg-[#1A1512]">
          {group.subgroups.map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => onSelectSubgroup(sub.id)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[12px] transition-colors hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#B497FF] sm:py-2"
            >
              <div className="min-w-0">
                <span className="block truncate font-medium text-[#E7E0DB]">{sub.shortName}</span>
                <span className="block font-data text-[10px] text-[#A19A96] tabular-nums">
                  {sub.code} · Grup içi %{formatNumber(sub.intraGroupWeight, 1)}
                </span>
              </div>
              <div className="shrink-0 text-right font-data tabular-nums">
                <span
                  className={`block font-semibold ${
                    (sub.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                  }`}
                >
                  {formatPct(sub.latestYoY, 1)}
                </span>
                <span className="block text-[10px] text-[#A19A96]">
                  Aylık {formatPct(sub.latestMoM, 1, true)}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SubgroupInspector({
  subgroup,
  group,
  latestPeriod,
  chartData,
  onSelectGroup,
}: {
  subgroup: ExpenditureSubgroup;
  group: PublicExpenditureGroup;
  latestPeriod: string;
  chartData: InspectorChartPoint[];
  onSelectGroup: (groupId: GroupId) => void;
}) {
  const accentColor = groupCssColor(group.id, group.color);
  const baseShort = formatPeriodShort(subgroup.basePeriod);
  const baseFull = formatPeriodFull(subgroup.basePeriod);
  const [showAllMonths, setShowAllMonths] = useState(false);

  useEffect(() => {
    setShowAllMonths(false);
  }, [subgroup.id]);

  const recentPeriods = useMemo(() => [...subgroup.series].reverse(), [subgroup.series]);
  const visiblePeriods = showAllMonths ? recentPeriods : recentPeriods.slice(0, 6);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectGroup(group.id)}
          className="inline-flex min-h-[32px] items-center gap-1.5 font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96] transition-colors hover:text-[#FDF5F1] sm:min-h-0"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: accentColor }}
            aria-hidden="true"
          />
          {group.code} · {group.shortName}
        </button>
        <span className="inline-flex items-center rounded border border-[#352F2C] bg-white/[0.03] px-2 py-0.5 font-data text-[10px] font-medium text-[#CDC6C1]">
          Alt Grup {subgroup.code}
        </span>
      </div>

      <h3 className="font-display mt-2 text-[19px] font-medium leading-snug tracking-[-0.02em] text-[#FDF5F1]">
        {subgroup.name}
      </h3>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#CDC6C1]">
        {subgroup.description}
      </p>

      {/* 4-up Subgroup KPI Strip */}
      <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#352F2C] bg-[#352F2C]">
        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
            Yıllık ({formatPeriodShort(latestPeriod)})
          </span>
          <span
            className={`font-display mt-1 block tabular-nums text-xl font-medium ${
              (subgroup.latestYoY ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
            }`}
          >
            {formatPct(subgroup.latestYoY, 2)}
          </span>
        </div>

        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
            Aylık ({formatPeriodShort(latestPeriod)})
          </span>
          <span
            className={`font-display mt-1 block tabular-nums text-xl font-medium ${
              (subgroup.latestMoM ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
            }`}
          >
            {formatPct(subgroup.latestMoM, 2, true)}
          </span>
        </div>

        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
            Sepet Ağırlığı
          </span>
          <span className="mt-1 block font-data tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            %{formatNumber(subgroup.headlineWeight, 2)}
          </span>
          <span className="mt-0.5 block font-data text-[10px] text-[#A19A96] tabular-nums">
            Grup içi %{formatNumber(subgroup.intraGroupWeight, 1)}
            {subgroup.headlineYoYContrib !== null
              ? ` · ${formatPoints(subgroup.headlineYoYContrib, 2)}`
              : ''}
          </span>
        </div>

        <div className="bg-[#1A1512] p-3">
          <span className="block font-data text-[10px] uppercase text-[#A19A96]">
            {baseShort} = 100
          </span>
          <span className="mt-1 block font-data tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {formatPct(subgroup.cumulativeChange, 1, true)}
          </span>
          <span className="mt-0.5 block font-data text-[10px] text-[#A19A96] tabular-nums">
            Endeks: {formatNumber(subgroup.latestIndex, 1)}
          </span>
        </div>
      </div>

      {/* Subgroup Index Trajectory Chart */}
      <div className="mt-5">
        <p className="mb-2 font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          Alt Grup Endeks Seyri ({baseShort} = 100)
        </p>
        <InteractiveChartFrame
          title={`${subgroup.name} · Endeks Seyri (${baseFull} = 100)`}
          subtitle={`${group.code} ${group.name} · Alt Grup ${subgroup.code}`}
          pointCount={chartData.length}
          heightClass="h-[195px]"
          minPointPx={24}
          compact={true}
          surfaceBg="#1D1815"
          srSummary={`${subgroup.name} alt grubu ${baseFull} = 100 endeksi ${formatNumber(subgroup.latestIndex, 2)}, aylık değişim ${formatPct(subgroup.latestMoM, 2, true)}, yıllık değişim ${formatPct(subgroup.latestYoY, 2)}.`}
        >
          {({ isExpanded, tickGap, yAxisWidth, zoom }) => (
            <ResponsiveContainer width="100%" height="100%" debounce={40}>
              <LineChart data={chartData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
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
                  domain={INDEX_Y_DOMAIN}
                  tickFormatter={(v) => formatAxisNumber(Number(v))}
                  width={yAxisWidth}
                />
                <ReferenceLine
                  y={100}
                  stroke="var(--series-ref-line, #544E4B)"
                  strokeDasharray="3 3"
                  label={{
                    value: 'Baz = 100',
                    position: 'insideBottomRight',
                    fill: 'var(--series-ref-label, #A19A96)',
                    fontSize: 9.5,
                  }}
                />
                <Tooltip
                  allowEscapeViewBox={{ x: false, y: false }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as InspectorChartPoint;
                    return (
                      <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-1.5 text-[12px] tabular-nums">
                        <p className="font-data text-[10.5px] text-[#A19A96]">
                          {formatPeriodFull(pt.period)} · {baseShort} = 100
                        </p>
                        <p className="font-data font-semibold text-[#FDF5F1]">
                          Endeks: {formatNumber(pt.value, 2)}
                        </p>
                        {pt.mom !== null && (
                          <p className="font-data text-[11px] text-[#CDC6C1]">
                            Aylık: {formatPct(pt.mom, 2, true)}
                          </p>
                        )}
                        {pt.yoy !== null && (
                          <p className="font-data text-[11px] text-[#B497FF]">
                            Yıllık: {formatPct(pt.yoy, 2)}
                          </p>
                        )}
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={accentColor}
                  strokeWidth={2.2}
                  dot={zoom >= 2 ? { r: 2.2, fill: accentColor } : false}
                  activeDot={{ r: 4, fill: accentColor, stroke: '#1A1512', strokeWidth: 1.5 }}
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
              </LineChart>
            </ResponsiveContainer>
          )}
        </InteractiveChartFrame>
      </div>

      {/* Aggregated Monthly Index & % Change Table (No raw prices / no raw observations) */}
      <div className="mt-5 border-t border-[#2E2824] pt-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <p className="font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
            Aylık Endeks ve Değişim Serisi
          </p>
          <span className="font-data text-[10px] text-[#8C8580]">
            {subgroup.series.length} ay
          </span>
        </div>

        <div className="overflow-hidden rounded-lg border border-[#2E2824] bg-[#1A1512]">
          <table className="w-full text-left font-data text-[11.5px] tabular-nums">
            <thead>
              <tr className="border-b border-[#2E2824] text-[10px] uppercase text-[#A19A96]">
                <th className="px-3 py-2 font-medium">Dönem</th>
                <th className="px-2 py-2 text-right font-medium">Endeks</th>
                <th className="px-2 py-2 text-right font-medium">Aylık</th>
                <th className="px-3 py-2 text-right font-medium">Yıllık</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292320]">
              {visiblePeriods.map((pt) => (
                <tr key={pt.period} className="hover:bg-white/[0.025]">
                  <td className="px-3 py-1.5 text-[#E7E0DB]">{pt.label}</td>
                  <td className="px-2 py-1.5 text-right text-[#CDC6C1]">
                    {formatNumber(pt.index, 1)}
                  </td>
                  <td
                    className={`px-2 py-1.5 text-right ${
                      (pt.mom ?? 0) < 0
                        ? 'text-[#34D399]'
                        : pt.mom === 0
                        ? 'text-[#8C8580]'
                        : 'text-[#E7E0DB]'
                    }`}
                  >
                    {formatPct(pt.mom, 2, true)}
                  </td>
                  <td
                    className={`px-3 py-1.5 text-right font-medium ${
                      (pt.yoy ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                    }`}
                  >
                    {formatPct(pt.yoy, 1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {recentPeriods.length > 6 && (
          <button
            type="button"
            onClick={() => setShowAllMonths((prev) => !prev)}
            className="mt-2.5 min-h-[38px] w-full rounded-md border border-[#352F2C] bg-transparent py-1.5 font-data text-[11px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0"
          >
            {showAllMonths
              ? 'Son 6 Ayı Göster'
              : `Tüm Dönemi Göster (${recentPeriods.length} ay)`}
          </button>
        )}
      </div>
    </div>
  );
}
