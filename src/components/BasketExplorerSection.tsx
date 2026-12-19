import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import {
  Area,
  AreaChart,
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
  const [filterMode, setFilterMode] = useState<'all' | 'indexed' | 'snapshot'>('all');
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

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return report.groups
      .map((g) => {
        const items = g.items.filter((item) => {
          if (filterMode === 'indexed' && !item.inIndex) return false;
          if (filterMode === 'snapshot' && item.inIndex) return false;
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

  return (
    <section id="sepet-gezgini" className="border-t border-[#2E2824] pt-12">
      <div className="mb-6">
        <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
          03 · ENFLASYON · SEPETİN KIRILIMI
        </p>
        <h2 className="font-display mt-1.5 text-2xl font-medium tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
          Sepet Gezgini
        </h2>
        <p className="mt-1.5 max-w-2xl text-[14px] text-[#CDC6C1]">
          Tüm harcama gruplarını ve kampüs kalemlerini inceleyin. Bir satıra tıkladığınızda sağdaki
          inceleme panelinde o kalemin tarihsel grafiği ve kesin gözlem kayıtları açılır.
        </p>
      </div>

      {/* Controls Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Sepet filtresi"
          className="inline-flex rounded-full border border-[#352F2C] bg-[#221D1A] p-1 text-[12px]"
        >
          {(
            [
              ['all', `Tümü (${report.totalSeriesCount})`],
              ['indexed', `Endeks (${report.indexedSeriesCount})`],
              ['snapshot', `2026 Baz (${report.totalSeriesCount - report.indexedSeriesCount})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filterMode === id}
              onClick={() => setFilterMode(id)}
              className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${
                filterMode === id
                  ? 'bg-[#FDF5F1] text-[#1D1612]'
                  : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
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
            placeholder="Yurt, EGO, ŞOK, Atatepe ara..."
            aria-label="Sepet içinde kalem ara"
            className="w-full rounded-full border border-[#352F2C] bg-[#221D1A] py-2 pl-9 pr-4 text-[13px] text-[#FDF5F1] placeholder:text-[#716A66] focus:border-[#B497FF] focus:outline-none"
          />
        </div>
      </div>

      {/* 2-Column Split Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left: Hierarchical Table */}
        <div className="zen-card overflow-hidden rounded-[18px] lg:col-span-7">
          <div className="grid grid-cols-12 border-b border-[#352F2C] bg-[#27221E] px-4 py-3 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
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
                  {/* Group Row */}
                  <div
                    className={`grid grid-cols-12 items-center px-4 py-3 text-[13px] transition-colors ${
                      isSelectedGroup ? 'bg-[#7C4FE8]/15' : 'bg-[#25201C] hover:bg-[#2C2622]'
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
                        onClick={() => setSelectionId(`group:${group.id}`)}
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
                      onClick={() => setSelectionId(`group:${group.id}`)}
                      className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums text-[12px] font-medium text-[#CDC6C1]"
                    >
                      {formatNumber(group.latestIndex, 1)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectionId(`group:${group.id}`)}
                      className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums font-semibold text-[#B497FF]"
                    >
                      {formatPct(group.latestYoY, 1)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectionId(`group:${group.id}`)}
                      className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums text-[12px] font-medium text-[#CDC6C1]"
                    >
                      {formatPct(group.threeYearChange, 0)}
                    </button>
                  </div>

                  {/* Child Items */}
                  {isOpen && (
                    <div className="divide-y divide-[#292320] bg-[#1E1916]">
                      {items.map((item) => {
                        const isSelectedItem =
                          selection.kind === 'item' && selection.item.id === item.id;
                        const yoyVal = item.yoyChange;
                        const barWidth =
                          yoyVal !== null ? Math.min(100, Math.max(6, (yoyVal / 80) * 100)) : 0;

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectionId(`item:${item.id}`)}
                            className={`grid w-full grid-cols-12 items-center px-4 py-2.5 text-left text-[12.5px] transition-colors ${
                              isSelectedItem
                                ? 'bg-[#7C4FE8]/15 ring-1 ring-inset ring-[#B497FF]/40'
                                : 'hover:bg-[#27221E]'
                            }`}
                          >
                            <div className="col-span-6 pl-6 pr-2">
                              <div className="font-medium text-[#E7E0DB]">{item.shortName}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#A19A96]">
                                <span>{item.sourceLabel}</span>
                                {!item.inIndex && (
                                  <span className="rounded-full border border-[#352F2C] bg-[#27221E] px-1.5 py-0.2 font-mono-code text-[9.5px] text-[#CDC6C1]">
                                    2026 BAZ
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="col-span-2 whitespace-nowrap text-right font-mono-code tabular-nums font-medium text-[#FDF5F1]">
                              {item.seriesMode.startsWith('webtufe_') ||
                              item.unit.startsWith('Endeks')
                                ? formatNumber(item.latestPrice, 1)
                                : formatTRY(item.latestPrice)}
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
                              {item.threeYearChange !== null
                                ? formatPct(item.threeYearChange, 0)
                                : item.totalChange !== null
                                ? formatPct(item.totalChange, 0)
                                : '—'}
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

        {/* Right: Sticky Inspector Card (ZenRows dark terminal/panel feel) */}
        <aside className="zen-card rounded-[18px] p-5 sm:p-6 lg:sticky lg:top-24 lg:col-span-5">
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

  return (
    <div>
      <div className="flex items-center gap-2">
        <span
          className="h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: group.color }}
        />
        <span className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          GRUP {group.code} · {group.tuikGroupName}
        </span>
      </div>
      <h3 className="font-display mt-1.5 text-xl font-medium text-[#FDF5F1]">{group.name}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-[#CDC6C1]">{group.description}</p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Yıllık (Ara 26)
          </span>
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#B497FF]">
            {formatPct(group.latestYoY, 2)}
          </span>
        </div>
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Puan Katkısı
          </span>
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#FDF5F1]">
            +{formatNumber(contrib, 2)} p
          </span>
        </div>
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Sepet Ağırlığı
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            %{formatNumber(weight, 2)}
          </span>
        </div>
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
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
        <div className="h-[190px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                tickLine={false}
                axisLine={{ stroke: '#352F2C' }}
                minTickGap={28}
              />
              <YAxis
                tick={{ fontSize: 10, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0].payload;
                  return (
                    <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-1.5 text-[12px] tabular-nums">
                      <p className="font-mono-code text-[10.5px] text-[#A19A96]">
                        {formatPeriodFull(pt.period)}
                      </p>
                      <p className="font-semibold text-[#FDF5F1]">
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
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="mt-4 border-t border-[#2E2824] pt-3 text-[12px] text-[#A19A96]">
        Bu grupta <strong className="text-[#FDF5F1]">{group.items.filter((i) => i.inIndex).length}</strong>{' '}
        endeks içi seri ve{' '}
        <strong className="text-[#FDF5F1]">{group.items.filter((i) => !i.inIndex).length}</strong> adet
        2026 baz kalemi yer alıyor.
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

      <h3 className="font-display mt-2 text-[18px] font-medium leading-snug text-[#FDF5F1]">
        {item.name}
      </h3>
      <p className="mt-1 font-mono-code text-[11.5px] text-[#A19A96]">{item.sourceLabel}</p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Güncel ({item.unit})
          </span>
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#B497FF]">
            {isIndexUnit ? formatNumber(item.latestPrice, 1) : formatTRY(item.latestPrice)}
          </span>
        </div>
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Yıllık Değişim
          </span>
          <span className="font-display mt-1 block tabular-nums text-xl font-medium text-[#FDF5F1]">
            {formatPct(item.yoyChange, 1)}
          </span>
        </div>
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Toplam Artış
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {formatPct(item.totalChange, 1)}
          </span>
        </div>
        <div className="rounded-xl border border-[#352F2C] bg-[#27221E] p-3">
          <span className="block font-mono-code text-[10.5px] uppercase text-[#A19A96]">
            Grup İçi Pay
          </span>
          <span className="mt-1 block font-mono-code tabular-nums text-[15px] font-semibold text-[#FDF5F1]">
            {item.inIndex ? `%${item.intraGroupWeight}` : '2026 Baz'}
          </span>
        </div>
      </div>

      {chartData.length >= 2 && (
        <div className="mt-5">
          <p className="mb-2 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
            FİYAT / ENDEKS TARİHÇESİ ({item.unit})
          </p>
          <div className="h-[175px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                  minTickGap={26}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-1.5 text-[12px] tabular-nums">
                        <p className="font-mono-code text-[10.5px] text-[#A19A96]">
                          {pt.period.length === 7 ? formatPeriodFull(pt.period) : pt.label}
                        </p>
                        <p className="font-semibold text-[#B497FF]">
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
              </AreaChart>
            </ResponsiveContainer>
          </div>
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
                <strong className="text-[#FDF5F1]">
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
