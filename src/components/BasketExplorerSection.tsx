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
    spor_kultur: false,
    egitim_kampus: false,
  });

  // Default inspect Hacettepe Yemekhane or focused group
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

  // Sync external focus from GroupComparisonSection click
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
          (item.seriesMode === 'webtufe_food_chain'
            ? item.monthlyIndex[p]
            : item.monthlyPrice[p]
          ).toFixed(2)
        ),
      }));
    }
    // Snapshot or sparse item: plot its raw dated observations directly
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
    <section id="sepet-gezgini" className="border-t border-[#E8E3DB] pt-8">
      <div className="mb-5">
        <div className="flex items-center gap-2">
          <span className="tabular-nums text-xs font-bold tracking-wider text-[#961D29]">
            03
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
            ENFLASYON · SEPETİN KIRILIMI
          </span>
        </div>
        <h2 className="mt-1 text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl">
          Sepet Gezgini
        </h2>
        <p className="mt-1 text-[13px] text-[#52525B]">
          Tüm harcama gruplarını ve kampüs kalemlerini inceleyin. Herhangi bir satıra tıkladığınızda
          sağdaki inceleme panelinde o kalemin tarihsel grafiği ve kesin gözlem tarihçesi açılır.
        </p>
      </div>

      {/* Controls Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Sepet filtresi"
          className="inline-flex rounded-lg border border-[#E8E3DB] bg-white p-0.5 text-[12px]"
        >
          {(
            [
              ['all', `Tümü (${report.totalSeriesCount})`],
              ['indexed', `Endeks Serileri (${report.indexedSeriesCount})`],
              ['snapshot', `2026 Baz / Özel (${report.totalSeriesCount - report.indexedSeriesCount})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filterMode === id}
              onClick={() => setFilterMode(id)}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                filterMode === id
                  ? 'bg-[#F9EBEB] text-[#961D29]'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Yurt, EGO, ŞOK, yemekhane ara..."
            aria-label="Sepet içinde kalem ara"
            className="w-full rounded-lg border border-[#E8E3DB] bg-white py-1.5 pl-8 pr-3 text-[13px] text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#961D29] focus:outline-none"
          />
        </div>
      </div>

      {/* 2-Column Split Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left: Hierarchical Table (~62%) */}
        <div className="overflow-hidden rounded-xl border border-[#E8E3DB] bg-white lg:col-span-7">
          <div className="grid grid-cols-12 border-b border-[#E8E3DB] bg-[#FAF8F5] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
            <div className="col-span-6">Grup / Kalem</div>
            <div className="col-span-2 text-right">Güncel</div>
            <div className="col-span-2 text-right">Yıllık</div>
            <div className="col-span-2 text-right">3 Yıllık</div>
          </div>

          <div className="divide-y divide-[#F0ECE4]">
            {filteredGroups.length === 0 && (
              <div className="px-4 py-10 text-center text-[13px] text-[#71717A]">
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
                      isSelectedGroup ? 'bg-[#FDF2F3]' : 'bg-[#FCFAF7] hover:bg-[#F5F2EC]'
                    }`}
                  >
                    <div className="col-span-6 flex items-center gap-2 pr-2">
                      <button
                        type="button"
                        onClick={() => toggleGroupExpand(group.id)}
                        aria-label={`${group.name} grubunu aç/kapat`}
                        className="rounded p-0.5 text-[#71717A] hover:bg-[#E8E3DB]/60 hover:text-[#18181B]"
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
                          <span className="font-semibold text-[#18181B]">{group.name}</span>
                          <span className="ml-1.5 text-[11px] font-normal text-[#71717A] tabular-nums">
                            (%{formatNumber(groupWeight, 1)})
                          </span>
                        </span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectionId(`group:${group.id}`)}
                      className="col-span-2 text-right tabular-nums text-[12px] font-medium text-[#52525B]"
                    >
                      {formatNumber(group.latestIndex, 1)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectionId(`group:${group.id}`)}
                      className="col-span-2 text-right tabular-nums font-semibold text-[#961D29]"
                    >
                      {formatPct(group.latestYoY, 1)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectionId(`group:${group.id}`)}
                      className="col-span-2 text-right tabular-nums text-[12px] font-medium text-[#3F3F46]"
                    >
                      {formatPct(group.threeYearChange, 0)}
                    </button>
                  </div>

                  {/* Child Items */}
                  {isOpen && (
                    <div className="divide-y divide-[#F5F2EC] bg-white">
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
                                ? 'bg-[#F9EBEB]/70 ring-1 ring-inset ring-[#961D29]/25'
                                : 'hover:bg-[#FAF8F5]'
                            }`}
                          >
                            <div className="col-span-6 pl-6 pr-2">
                              <div className="font-medium text-[#18181B]">{item.shortName}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#71717A]">
                                <span>{item.sourceLabel}</span>
                                {!item.inIndex && (
                                  <span className="rounded bg-[#F3F0EA] px-1.5 py-0.2 text-[10px] font-medium text-[#52525B]">
                                    2026 Baz
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="col-span-2 whitespace-nowrap text-right tabular-nums font-medium text-[#18181B]">
                              {item.seriesMode === 'webtufe_food_chain' ||
                              item.unit.startsWith('Endeks')
                                ? formatNumber(item.latestPrice, 1)
                                : formatTRY(item.latestPrice)}
                            </div>

                            <div className="col-span-2 pl-2 text-right tabular-nums">
                              {yoyVal !== null ? (
                                <div>
                                  <span className="font-semibold text-[#18181B]">
                                    {formatPct(yoyVal, 1)}
                                  </span>
                                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#F3F0EA]">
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
                                <span className="text-[#A1A1AA]">—</span>
                              )}
                            </div>

                            <div className="col-span-2 text-right tabular-nums text-[12px] text-[#52525B]">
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

        {/* Right: Sticky Inspector Card (~38%) */}
        <aside className="rounded-xl border border-[#E8E3DB] bg-white p-5 lg:sticky lg:top-20 lg:col-span-5">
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
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          GRUP {group.code} · {group.tuikGroupName}
        </span>
      </div>
      <h3 className="mt-1 text-lg font-bold text-[#18181B]">{group.name}</h3>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[#52525B]">{group.description}</p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">Yıllık Değişim (Ara 26)</span>
          <span className="mt-0.5 block tabular-nums text-xl font-bold text-[#961D29]">
            {formatPct(group.latestYoY, 2)}
          </span>
        </div>
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">Yıllık Puan Katkısı</span>
          <span className="mt-0.5 block tabular-nums text-xl font-bold text-[#18181B]">
            +{formatNumber(contrib, 2)} p
          </span>
        </div>
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">Sepet Ağırlığı</span>
          <span className="mt-0.5 block tabular-nums text-base font-semibold text-[#18181B]">
            %{formatNumber(weight, 2)}
          </span>
        </div>
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">3 Yıllık Artış (Ara 23→26)</span>
          <span className="mt-0.5 block tabular-nums text-base font-semibold text-[#18181B]">
            {formatPct(group.threeYearChange, 1)}
          </span>
        </div>
      </div>

      <div className="mt-5">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          Grup Endeks Seyri (Ocak 2023 = 100)
        </p>
        <div className="h-[190px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: '#71717A' }}
                tickLine={false}
                axisLine={{ stroke: '#E8E3DB' }}
                minTickGap={28}
              />
              <YAxis tick={{ fontSize: 10, fill: '#71717A' }} tickLine={false} axisLine={false} />
              <Tooltip
                formatter={(v) => [formatNumber(Number(v), 1), 'Endeks']}
                labelFormatter={(l) => String(l)}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={group.color}
                strokeWidth={2}
                fill={group.color}
                fillOpacity={0.12}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="mt-4 border-t border-[#F0ECE4] pt-3 text-[12px] text-[#52525B]">
        Bu grupta <strong>{group.items.filter((i) => i.inIndex).length}</strong> endeks içi seri ve{' '}
        <strong>{group.items.filter((i) => !i.inIndex).length}</strong> adet 2026 baz / referans
        kalemi yer almaktadır.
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
    item.seriesMode === 'webtufe_food_chain' || item.unit.startsWith('Endeks');

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          {group.code} · {group.shortName}
        </span>
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${badge.className}`}
        >
          {badge.label}
        </span>
      </div>

      <h3 className="mt-1.5 text-[16px] font-bold leading-snug text-[#18181B]">{item.name}</h3>
      <p className="mt-0.5 text-[12px] text-[#71717A]">Kaynak: {item.sourceLabel}</p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">Güncel ({item.unit})</span>
          <span className="mt-0.5 block tabular-nums text-xl font-bold text-[#961D29]">
            {isIndexUnit ? formatNumber(item.latestPrice, 1) : formatTRY(item.latestPrice)}
          </span>
        </div>
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">Yıllık Değişim</span>
          <span className="mt-0.5 block tabular-nums text-xl font-bold text-[#18181B]">
            {formatPct(item.yoyChange, 1)}
          </span>
        </div>
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">Gözlem Aralığı Toplam</span>
          <span className="mt-0.5 block tabular-nums text-base font-semibold text-[#18181B]">
            {formatPct(item.totalChange, 1)}
          </span>
        </div>
        <div className="rounded-lg bg-[#F5F2EC] p-3">
          <span className="block text-[11px] text-[#71717A]">Grup İçi Ağırlık</span>
          <span className="mt-0.5 block tabular-nums text-base font-semibold text-[#18181B]">
            {item.inIndex ? `%${item.intraGroupWeight}` : '2026 Baz'}
          </span>
        </div>
      </div>

      {chartData.length >= 2 && (
        <div className="mt-5">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
            Fiyat / Endeks Tarihçesi ({item.unit})
          </p>
          <div className="h-[175px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={{ stroke: '#E8E3DB' }}
                  minTickGap={26}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#E8E3DB] bg-white px-3 py-1.5 text-[12px] shadow-sm tabular-nums">
                        <p className="font-semibold text-[#18181B]">
                          {pt.period.length === 7 ? formatPeriodFull(pt.period) : pt.label}
                        </p>
                        <p className="text-[#961D29] font-semibold">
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
                  fillOpacity={0.12}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Exact Dated Observation History */}
      <div className="mt-5 border-t border-[#F0ECE4] pt-4">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          Kayıtlı Gözlem & Zam Tarihçesi ({item.observations.length} kayıt)
        </p>
        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
          {[...item.observations].reverse().map((obs, idx) => (
            <div
              key={`${obs.date}-${idx}`}
              className="rounded-lg border border-[#F0ECE4] bg-[#FAF8F5] px-3 py-2 text-[12px]"
            >
              <div className="flex items-center justify-between gap-2 tabular-nums">
                <span className="font-medium text-[#52525B]">
                  {obs.period ? `${obs.period} · ` : ''}
                  {formatDateTR(obs.date)}
                </span>
                <strong className="text-[#18181B]">
                  {isIndexUnit ? formatNumber(obs.price, 2) : formatTRY(obs.price)}
                </strong>
              </div>
              {obs.note && (
                <p className="mt-1 text-[11px] leading-snug text-[#71717A]">{obs.note}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
