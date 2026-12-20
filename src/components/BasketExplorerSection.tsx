import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, LineChart as LineChartIcon, Search, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  Brush,
  CartesianGrid,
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
  formatTRY,
} from '../utils/format';
import { InteractiveChartFrame } from './InteractiveChartFrame';

interface BasketExplorerSectionProps {
  report: IndexReport;
  focusedGroupId: GroupId | null;
}

type Selection =
  | { kind: 'group'; group: ExpenditureGroup }
  | { kind: 'item'; item: TrackedItem; group: ExpenditureGroup };

export function BasketExplorerSection({
  report,
  focusedGroupId,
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

  const supplementaryCount = report.totalSeriesCount - report.indexedSeriesCount;

  const defaultSelection = useMemo<Selection>(() => {
    if (focusedGroupId) {
      const g = report.groups.find((gr) => gr.id === focusedGroupId);
      if (g) return { kind: 'group', group: g };
    }
    const diningGroup = report.groups.find((gr) => gr.id === 'yemekhane_kafe')!;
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

  useEffect(() => {
    if (focusedGroupId) {
      setExpandedGroups((prev) => ({ ...prev, [focusedGroupId]: true }));
      setSelectionId(`group:${focusedGroupId}`);
    }
  }, [focusedGroupId]);

  // Lock body scroll & Escape close for mobile bottom sheet
  useEffect(() => {
    if (!mobileSheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileSheetOpen]);

  const handleSelectEntry = (nextId: string) => {
    setSelectionId(nextId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileSheetOpen(true);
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

  const inspectorChartData = useMemo(() => {
    if (selection.kind === 'group') {
      return report.periods.map((p) => ({
        period: p,
        label: report.timeline.find((t) => t.period === p)?.label ?? p,
        value: Number(selection.group.monthlyIndex[p].toFixed(2)),
      }));
    }
    const { item } = selection;
    if (item.inIndex) {
      return report.periods.map((p) => ({
        period: p,
        label: report.timeline.find((t) => t.period === p)?.label ?? p,
        value: Number(
          (item.seriesMode.startsWith('webtufe_')
            ? item.monthlyIndex[p]
            : item.monthlyPrice[p]
          ).toFixed(2)
        ),
      }));
    }
    return item.observations.map((o) => ({
      period: o.date,
      label: formatDateTR(o.date),
      value: o.price,
    }));
  }, [selection, report.periods, report.timeline]);

  const toggleGroupExpand = (gid: string) => {
    setExpandedGroups((prev) => ({ ...prev, [gid]: !prev[gid] }));
  };

  const activeSummaryLabel =
    selection.kind === 'group' ? selection.group.name : selection.item.shortName;
  const activeSummaryColor = selection.group.color;

  const filterTabs: Array<readonly ['all' | 'indexed' | 'supplementary', string]> = [
    ['all', `Tümü (${report.totalSeriesCount})`],
    ['indexed', `Endeks (${report.indexedSeriesCount})`],
    ...(supplementaryCount > 0
      ? ([['supplementary', `Ek İzleme (${supplementaryCount})`]] as const)
      : []),
  ];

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
          Tüm harcama gruplarını ve kampüs kalemlerini inceleyin. Bir satıra dokunduğunuzda o
          kalemin yakınlaştırılabilir tarihsel grafiği ve kesin gözlem kayıtları açılır.
        </p>
      </div>

      {/* Controls Bar */}
      <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Sepet filtresi"
          className="zen-seg no-scrollbar inline-flex max-w-full gap-0.5 self-start overflow-x-auto text-[11.5px] sm:text-[12.5px]"
        >
          {filterTabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filterMode === id}
              onClick={() => setFilterMode(id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-semibold transition-colors sm:px-4 ${
                filterMode === id
                  ? 'bg-white text-[#1D1612]'
                  : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A19A96]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Yurt, EGO, ŞOK, Yemekhane ara..."
            aria-label="Sepet içinde kalem ara"
            className="w-full rounded-full border border-[#352F2C] bg-white/[0.03] py-2 pl-9 pr-4 text-[13px] text-[#FDF5F1] placeholder:text-[#716A66] focus:border-[#B497FF] focus:outline-none"
          />
        </div>
      </div>

      {/* Mobile Quick Inspector Bar (< lg) */}
      <button
        type="button"
        onClick={() => setMobileSheetOpen(true)}
        className="mb-3.5 flex w-full items-center justify-between gap-3 rounded-[16px] border border-[#7C4FE8]/40 bg-[#1D1815] px-3.5 py-2.5 text-left transition-colors active:bg-white/[0.04] lg:hidden"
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
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#7C4FE8] px-3 py-1 text-[11.5px] font-semibold text-white">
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
          <div className="zen-panel-bar hidden grid-cols-12 px-4 py-3 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96] sm:grid">
            <div className="col-span-6">Grup / Kalem</div>
            <div className="col-span-2 text-right">Güncel</div>
            <div className="col-span-2 text-right">Yıllık</div>
            <div className="col-span-2 text-right">3 Yıllık</div>
          </div>

          <div className="divide-y divide-[#2E2824]">
            {filteredGroups.length === 0 && (
              <div className="px-4 py-10 text-center text-[13px] text-[#A19A96]">
                Aramanızla eşleşen kalem bulunamadı.
              </div>
            )}

            {filteredGroups.map(({ group, items }) => {
              const isOpen = search.trim().length > 0 || expandedGroups[group.id];
              const isSelectedGroup =
                selection.kind === 'group' && selection.group.id === group.id;
              const groupWeight =
                report.weightProfile === 'tuik_2026'
                  ? group.tuik2026NormalizedWeight
                  : group.studentBudgetWeight;

              return (
                <div key={group.id}>
                  {/* Group Row: Mobile (< sm) */}
                  <div
                    className={`flex items-center justify-between gap-2 px-3 py-3 text-[13px] transition-colors sm:hidden ${
                      isSelectedGroup ? 'bg-[#7C4FE8]/15' : 'bg-[#231E1A]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleGroupExpand(group.id)}
                        aria-label={`${group.name} grubunu aç/kapat`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#A19A96] active:bg-white/10"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectEntry(`group:${group.id}`)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: group.color }}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-[#FDF5F1]">
                            {group.name}
                          </span>
                          <span className="font-mono-code text-[10.5px] text-[#A19A96] tabular-nums">
                            Ağırlık %{formatNumber(groupWeight, 1)} · Endeks {formatNumber(group.latestIndex, 1)}
                          </span>
                        </span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectEntry(`group:${group.id}`)}
                      className="shrink-0 text-right font-mono-code tabular-nums"
                    >
                      <span className="block text-[13px] font-semibold text-[#B497FF]">
                        {formatPct(group.latestYoY, 1)}
                      </span>
                      <span className="block text-[10.5px] text-[#A19A96]">
                        3Y {formatPct(group.threeYearChange, 0)}
                      </span>
                    </button>
                  </div>

                  {/* Group Row: Desktop / Tablet (sm+) */}
                  <div
                    className={`hidden grid-cols-12 items-center px-4 py-3 text-[13px] transition-colors sm:grid ${
                      isSelectedGroup ? 'bg-[#7C4FE8]/15' : 'bg-[#231E1A] hover:bg-[#29231F]'
                    }`}
                  >
                    <div className="col-span-6 flex items-center gap-2 pr-2">
                      <button
                        type="button"
                        onClick={() => toggleGroupExpand(group.id)}
                        aria-label={`${group.name} grubunu aç/kapat`}
                        className="rounded p-0.5 text-[#A19A96] hover:bg-white/10 hover:text-[#FDF5F1]"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectEntry(`group:${group.id}`)}
                        className="flex items-center gap-2 text-left"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: group.color }}
                        />
                        <span>
                          <span className="font-semibold text-[#FDF5F1]">{group.name}</span>
                          <span className="ml-1.5 font-mono-code text-[11px] font-normal text-[#A19A96] tabular-nums">
                            (%{formatNumber(groupWeight, 1)})
                          </span>
                        </span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectEntry(`group:${group.id}`)}
                      className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums text-[12px] font-medium text-[#CDC6C1]"
                    >
                      {formatNumber(group.latestIndex, 1)}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectEntry(`group:${group.id}`)}
                      className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums font-semibold text-[#B497FF]"
                    >
                      {formatPct(group.latestYoY, 1)}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectEntry(`group:${group.id}`)}
                      className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums text-[12px] font-medium text-[#CDC6C1]"
                    >
                      {formatPct(group.threeYearChange, 0)}
                    </button>
                  </div>

                  {/* Child Items */}
                  {isOpen && (
                    <div className="divide-y divide-[#292320] bg-[#1A1512]">
                      {items.map((item) => {
                        const isSelectedItem =
                          selection.kind === 'item' && selection.item.id === item.id;
                        const yoyVal = item.yoyChange;
                        const barWidth =
                          yoyVal !== null ? Math.min(100, Math.max(6, (yoyVal / 80) * 100)) : 0;
                        const priceText =
                          item.seriesMode.startsWith('webtufe_') ||
                          item.unit.startsWith('Endeks')
                            ? formatNumber(item.latestPrice, 1)
                            : formatTRY(item.latestPrice);
                        const longChangeText =
                          item.threeYearChange !== null
                            ? formatPct(item.threeYearChange, 0)
                            : item.totalChange !== null
                            ? formatPct(item.totalChange, 0)
                            : null;

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectEntry(`item:${item.id}`)}
                            className={`block w-full text-left transition-colors ${
                              isSelectedItem
                                ? 'bg-[#7C4FE8]/15 ring-1 ring-inset ring-[#B497FF]/40'
                                : 'hover:bg-white/[0.03] active:bg-white/[0.04]'
                            }`}
                          >
                            {/* Mobile Row Layout (< sm) */}
                            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:hidden">
                              <div className="min-w-0 flex-1 pl-2">
                                <div className="text-[13px] font-medium leading-snug text-[#E7E0DB]">
                                  {item.shortName}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#A19A96]">
                                  <span className="truncate">{item.sourceLabel}</span>
                                  {!item.inIndex && (
                                    <span className="shrink-0 rounded-full border border-[#352F2C] bg-white/[0.04] px-1.5 py-0.2 font-mono-code text-[9.5px] text-[#CDC6C1]">
                                      EK İZLEME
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
                                    <span className="font-semibold text-[#B497FF]">
                                      {formatPct(yoyVal, 1)}
                                    </span>
                                  ) : (
                                    <span className="text-[#544E4B]">—</span>
                                  )}
                                  {longChangeText && (
                                    <span className="text-[10px] text-[#8D8580]">
                                      · {item.threeYearChange !== null ? '3Y' : 'Top.'} {longChangeText}
                                    </span>
                                  )}
                                </div>
                                {yoyVal !== null && (
                                  <div className="ml-auto mt-1 h-1 w-16 overflow-hidden rounded-full bg-[#2E2824]">
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${barWidth}%`,
                                        backgroundColor: group.color,
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Desktop / Tablet Row Layout (sm+) */}
                            <div className="hidden grid-cols-12 items-center px-4 py-2.5 text-[12.5px] sm:grid">
                              <div className="col-span-6 pl-6 pr-2">
                                <div className="font-medium text-[#E7E0DB]">{item.shortName}</div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#A19A96]">
                                  <span>{item.sourceLabel}</span>
                                  {!item.inIndex && (
                                    <span className="rounded-full border border-[#352F2C] bg-white/[0.04] px-1.5 py-0.2 font-mono-code text-[9.5px] text-[#CDC6C1]">
                                      EK İZLEME
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums font-medium text-[#FDF5F1]">
                                {priceText}
                              </div>

                              <div className="col-span-2 pl-2 text-right font-mono-code tabular-nums">
                                {yoyVal !== null ? (
                                  <div>
                                    <span className="font-semibold text-[#FDF5F1]">
                                      {formatPct(yoyVal, 1)}
                                    </span>
                                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#2E2824]">
                                      <div
                                        className="h-full rounded-full"
                                        style={{
                                          width: `${barWidth}%`,
                                          backgroundColor: group.color,
                                        }}
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-[#544E4B]">—</span>
                                )}
                              </div>

                              <div className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums text-[12px] text-[#A19A96]">
                                {longChangeText ?? '—'}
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

        {/* Right: Sticky Inspector Card (Desktop lg+) */}
        <aside className="zen-card hidden rounded-[18px] p-5 sm:p-6 lg:sticky lg:top-24 lg:col-span-5 lg:block">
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
              chartData={inspectorChartData}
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
            aria-label="Sepet kalemi detay inceleme"
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm lg:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileSheetOpen(false);
            }}
          >
            <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-t-[22px] border-t border-[#3D3632] bg-[#1D1815] shadow-2xl">
              {/* Sheet Drag Handle & Header */}
              <div className="flex shrink-0 items-center justify-between border-b border-[#2E2824] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-8 rounded-full bg-[#463F3B]" aria-hidden="true" />
                  <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                    Kalem Detayı &amp; Grafik
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(false)}
                  aria-label="Detay panelini kapat"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#352F2C] bg-white/[0.04] text-[#CDC6C1]"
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

  return (
    <div>
      <div className="flex items-center gap-2">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: group.color }}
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
            Yıllık (Ara 26)
          </span>
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#B497FF]">
            {formatPct(group.latestYoY, 2)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Puan Katkısı
          </span>
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#FDF5F1]">
            +{formatNumber(contrib, 2)} p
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
            3 Yıllık Artış
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {formatPct(group.threeYearChange, 1)}
          </span>
        </div>
      </div>

      <div className="mt-5">
        <p className="mb-2 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          GRUP ENDEKS SEYRİ (OCA 2023 = 100)
        </p>
        <InteractiveChartFrame
          title={`${group.name} · Grup Endeks Seyri (Oca 2023 = 100)`}
          subtitle={`COICOP-2018: ${group.tuikGroupName}`}
          pointCount={chartData.length}
          heightClass="h-[195px]"
          minPointPx={24}
          compact={true}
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
                  width={yAxisWidth}
                />
                <Tooltip
                  allowEscapeViewBox={{ x: false, y: false }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-1.5 text-[12px] tabular-nums">
                        <p className="font-mono-code text-[10.5px] text-[#A19A96]">
                          {formatPeriodFull(pt.period)}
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
                  stroke={group.color}
                  strokeWidth={2}
                  fill={group.color}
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
  chartData,
}: {
  item: TrackedItem;
  group: ExpenditureGroup;
  chartData: Array<{ period: string; label: string; value: number }>;
}) {
  const badge = confidenceBadgeMeta(item.confidence);
  const isIndexUnit =
    item.seriesMode.startsWith('webtufe_') || item.unit.startsWith('Endeks');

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
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#FDF5F1]">
            {formatPct(item.yoyChange, 1)}
          </span>
        </div>
        <div className="rounded-[14px] border border-[#352F2C] bg-[#1A1512] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Toplam Artış
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {formatPct(item.totalChange, 1)}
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
            FİYAT / ENDEKS TARİHÇESİ ({item.unit})
          </p>
          <InteractiveChartFrame
            title={`${item.name}`}
            subtitle={`${item.sourceLabel} · Birim: ${item.unit}`}
            pointCount={chartData.length}
            heightClass="h-[185px]"
            minPointPx={24}
            compact={true}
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
                    width={yAxisWidth + 4}
                  />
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
                    stroke={group.color}
                    strokeWidth={2}
                    fill={group.color}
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

      {/* Exact Dated Observation History */}
      <div className="mt-5 border-t border-[#2E2824] pt-4">
        <p className="mb-2.5 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          ZAM VE GÖZLEM TARİHÇESİ ({item.observations.length} KAYIT)
        </p>
        <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
          {[...item.observations].reverse().map((obs, idx) => (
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
                <p className="mt-1 text-[11.5px] leading-snug text-[#B6AFAB]">{obs.note}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
