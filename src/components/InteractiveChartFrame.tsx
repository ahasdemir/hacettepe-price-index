import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  MoveHorizontal,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export interface ChartLegendItem {
  label: string;
  color: string;
  dashed?: boolean;
  outlined?: boolean;
}

export interface InteractiveChartRenderContext {
  zoom: number;
  isExpanded: boolean;
  isCompactViewport: boolean;
  /** Suggested minTickGap for XAxis based on zoom level so ticks never overlap */
  tickGap: number;
  /** Suggested YAxis width so labels never clip on mobile */
  yAxisWidth: number;
}

interface InteractiveChartFrameProps {
  title: string;
  subtitle?: string;
  pointCount: number;
  heightClass?: string;
  minPointPx?: number;
  /** Default zoom level on mobile (<640px) viewports (defaults to 1x so Y-axis and full series stay visible on load) */
  defaultMobileZoom?: number;
  legendItems?: ChartLegendItem[];
  enableFullscreen?: boolean;
  compact?: boolean;
  /** Background surface hex/CSS color for scroll fade masks (--chart-bg) */
  surfaceBg?: string;
  /** Short screen-reader summary describing the chart data */
  srSummary?: string;
  children: (ctx: InteractiveChartRenderContext) => ReactNode;
}

const ZOOM_STEPS = [1, 1.5, 2, 3, 4] as const;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const DEFAULT_MOBILE_ZOOM = 1;
const MOBILE_MEDIA_QUERY = '(max-width: 639px)';
const MIN_POINTS_FOR_MOBILE_ZOOM = 6;

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 20) / 20));
}

function nextZoomStep(current: number, direction: 1 | -1): number {
  if (direction > 0) {
    for (const step of ZOOM_STEPS) {
      if (step > current + 0.05) return step;
    }
    return MAX_ZOOM;
  }
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    if (ZOOM_STEPS[i] < current - 0.05) return ZOOM_STEPS[i];
  }
  return MIN_ZOOM;
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  }
  return window.innerWidth < 640;
}

export function resolveDefaultChartZoom(
  defaultMobileZoom: number,
  pointCount: number,
  isMobile: boolean
): number {
  if (!isMobile || pointCount < MIN_POINTS_FOR_MOBILE_ZOOM) return MIN_ZOOM;
  return clampZoom(defaultMobileZoom);
}

function InteractiveCanvas({
  pointCount,
  heightClass,
  minPointPx,
  defaultMobileZoom,
  isExpanded,
  compact,
  legendItems,
  surfaceBg,
  srSummary,
  expandButtonRef,
  onRequestExpand,
  children,
}: {
  pointCount: number;
  heightClass: string;
  minPointPx: number;
  defaultMobileZoom: number;
  isExpanded: boolean;
  compact: boolean;
  legendItems?: ChartLegendItem[];
  surfaceBg?: string;
  srSummary?: string;
  expandButtonRef?: RefObject<HTMLButtonElement | null>;
  onRequestExpand?: () => void;
  children: (ctx: InteractiveChartRenderContext) => ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(340);
  const [isMobile, setIsMobile] = useState<boolean>(() => isMobileViewport());
  const [zoom, setZoom] = useState<number>(() =>
    resolveDefaultChartZoom(defaultMobileZoom, pointCount, isMobileViewport())
  );
  const [scrollState, setScrollState] = useState({
    ratio: 0,
    thumbPct: 100,
    canLeft: false,
    canRight: false,
  });

  // Mouse drag-to-pan state
  const dragRef = useRef<{ active: boolean; startX: number; startScrollLeft: number }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
  });
  const [isDragging, setIsDragging] = useState(false);

  // Two-finger pinch-to-zoom state
  const pinchRef = useRef<{ active: boolean; startDist: number; startZoom: number }>({
    active: false,
    startDist: 0,
    startZoom: 1,
  });

  const hasUserAdjustedZoomRef = useRef(false);
  const prevZoomRef = useRef(zoom);
  const pendingAlignRightRef = useRef(zoom > 1.01);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Track mobile breakpoint changes without flashing desktop on initial render
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(MOBILE_MEDIA_QUERY);
    const onChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
    };
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Keep default zoom synced across viewport / data-mode switches until user manually zooms
  useEffect(() => {
    if (hasUserAdjustedZoomRef.current) return;
    const target = resolveDefaultChartZoom(defaultMobileZoom, pointCount, isMobile);
    setZoom((current) => (Math.abs(current - target) < 0.01 ? current : target));
  }, [defaultMobileZoom, pointCount, isMobile]);

  const applyUserZoom = useCallback((updater: number | ((z: number) => number)) => {
    hasUserAdjustedZoomRef.current = true;
    setZoom(updater);
  }, []);

  // Measure visible viewport width
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isCompactViewport = containerWidth < 520;

  // Calculate inner canvas width when zoomed
  const contentWidth =
    zoom <= 1.01
      ? containerWidth
      : Math.max(
          Math.round(containerWidth * zoom),
          Math.round(pointCount * minPointPx * Math.max(1, zoom / 1.5))
        );
  const isScrollable = zoom > 1.01 && contentWidth > containerWidth + 4;

  // Keep scroll progress indicator synced
  const syncScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 2) {
      setScrollState({ ratio: 0, thumbPct: 100, canLeft: false, canRight: false });
      return;
    }
    const thumbPct = Math.max(14, Math.min(100, (el.clientWidth / el.scrollWidth) * 100));
    setScrollState({
      ratio: el.scrollLeft / maxScroll,
      thumbPct,
      canLeft: el.scrollLeft > 4,
      canRight: el.scrollLeft < maxScroll - 4,
    });
  }, []);

  // Adjust scroll position smoothly when zoom changes (and align right/latest on initial zoomed mount)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const prevZoom = prevZoomRef.current;
    prevZoomRef.current = zoom;

    if (zoom <= 1.01) {
      pendingAlignRightRef.current = false;
    } else if (prevZoom <= 1.01) {
      pendingAlignRightRef.current = true;
    }

    const raf = requestAnimationFrame(() => {
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (zoom <= 1.01) {
        el.scrollLeft = 0;
      } else if (pendingAlignRightRef.current) {
        if (maxScroll > 0) {
          el.scrollLeft = maxScroll;
          pendingAlignRightRef.current = false;
        }
      } else {
        const centerRatio = (el.scrollLeft + el.clientWidth / 2) / Math.max(1, el.scrollWidth);
        el.scrollLeft = Math.max(
          0,
          Math.min(maxScroll, centerRatio * el.scrollWidth - el.clientWidth / 2)
        );
      }
      syncScrollState();
    });
    return () => cancelAnimationFrame(raf);
  }, [zoom, contentWidth, syncScrollState]);

  // Attach native non-passive touch listeners for pinch-to-zoom
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const getTouchDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchRef.current = {
          active: true,
          startDist: Math.max(10, getTouchDist(e.touches[0], e.touches[1])),
          startZoom: zoomRef.current,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (pinchRef.current.active && e.touches.length === 2) {
        e.preventDefault();
        const dist = getTouchDist(e.touches[0], e.touches[1]);
        const scale = dist / pinchRef.current.startDist;
        applyUserZoom(clampZoom(pinchRef.current.startZoom * scale));
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current.active = false;
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [applyUserZoom]);

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isScrollable || !scrollRef.current) return;
    // Allow Recharts <Brush> travellers and sliders to drag without triggering canvas pan
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('.recharts-brush')) return;

    dragRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: scrollRef.current.scrollLeft,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !scrollRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    scrollRef.current.scrollLeft = dragRef.current.startScrollLeft - dx;
  };

  const endMouseDrag = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setIsDragging(false);
  };

  const panBy = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.round(el.clientWidth * 0.65);
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const handleZoomOut = () => applyUserZoom((z) => nextZoomStep(z, -1));
  const handleZoomIn = () => applyUserZoom((z) => nextZoomStep(z, 1));
  const handleResetZoom = () => applyUserZoom(1);

  const formattedZoom = Number.isInteger(zoom)
    ? `${zoom}x`
    : `${zoom.toFixed(1).replace('.', ',')}x`;
  const tickGap = zoom >= 2.5 ? 10 : zoom >= 1.5 ? 18 : isCompactViewport ? 28 : 24;
  const yAxisWidth = isCompactViewport ? 42 : 52;

  const surfaceVarStyle = surfaceBg
    ? ({ '--chart-bg': surfaceBg } as CSSProperties)
    : undefined;

  return (
    <div
      className={isExpanded ? 'flex min-h-0 flex-1 flex-col' : ''}
      style={surfaceVarStyle}
    >
      {srSummary && <p className="sr-only">{srSummary}</p>}

      {/* Top Toolbar: Custom Legend + Zoom & Detail Controls */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 sm:mb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 sm:gap-x-3 sm:gap-y-1.5">
          {legendItems && legendItems.length > 0 ? (
            legendItems.map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#CDC6C1] sm:text-[11.5px]"
              >
                {item.dashed ? (
                  <span
                    className="inline-block h-0.5 w-3.5 border-t-2 border-dashed"
                    style={{ borderColor: item.color }}
                    aria-hidden="true"
                  />
                ) : item.outlined ? (
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px] border-[1.5px]"
                    style={{
                      backgroundColor: item.color,
                      borderColor: 'var(--series-latest-stroke, #FDF5F1)',
                    }}
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                )}
                <span className="whitespace-nowrap">{item.label}</span>
              </span>
            ))
          ) : (
            <span className="no-print inline-flex items-center gap-1.5 font-data text-[11px] text-[#A19A96]">
              <MoveHorizontal className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">
                {isScrollable ? 'Yana kaydırın' : 'Yakınlaştırabilirsiniz'}
              </span>
              <span className="hidden sm:inline">
                {isScrollable ? 'Yana kaydırarak inceleyin' : 'Yakınlaştırıp yana kaydırabilirsiniz'}
              </span>
            </span>
          )}
        </div>

        {/* Interactive Zoom & Fullscreen Controls */}
        <div
          className="no-print ml-auto flex shrink-0 items-center gap-1"
          role="group"
          aria-label="Grafik yakınlaştırma kontrolleri"
        >
          <div className="inline-flex items-center rounded-md border border-[#352F2C] bg-[#16120F] p-0.5">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM + 0.01}
              aria-label="Grafiği uzaklaştır"
              title="Uzaklaştır"
              className="inline-flex h-8 w-8 items-center justify-center rounded text-[#CDC6C1] transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] disabled:cursor-not-allowed disabled:opacity-35 sm:h-7 sm:w-7"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => applyUserZoom((z) => (z > 1.05 ? 1 : 2))}
              aria-label={zoom > 1.05 ? '1x görünüme dön (tümünü sığdır)' : '2x yakınlaştır'}
              title={zoom > 1.05 ? '1x (Tümünü sığdır)' : '2x Yakınlaştır'}
              className={`min-h-[32px] min-w-[38px] rounded px-1.5 py-0.5 text-center font-data text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0 sm:min-w-[36px] ${
                zoom > 1.05
                  ? 'bg-white/[0.1] text-[#FDF5F1]'
                  : 'text-[#A19A96] hover:text-[#FDF5F1]'
              }`}
            >
              {formattedZoom}
            </button>

            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM - 0.01}
              aria-label="Grafiği yakınlaştır"
              title="Yakınlaştır"
              className="inline-flex h-8 w-8 items-center justify-center rounded text-[#CDC6C1] transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] disabled:cursor-not-allowed disabled:opacity-35 sm:h-7 sm:w-7"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {zoom > 1.05 && (
            <button
              type="button"
              onClick={handleResetZoom}
              aria-label="1x görünüme dön (tümünü sığdır)"
              title="1x (Tümünü sığdır)"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#352F2C] bg-[#16120F] text-[#A19A96] transition-colors hover:border-white/30 hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:h-8 sm:w-8"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          {onRequestExpand && !isExpanded && (
            <button
              ref={expandButtonRef}
              type="button"
              onClick={onRequestExpand}
              aria-label="Grafiği tam ekranda detaylı incele"
              title="Detaylı Görünüm"
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border border-[#352F2C] bg-[#16120F] text-[11.5px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:bg-white/[0.04] hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:h-8 ${
                compact ? 'w-9 justify-center sm:w-8' : 'w-9 justify-center sm:w-auto sm:px-2.5'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
              {!compact && <span className="hidden sm:inline">Detay</span>}
            </button>
          )}
        </div>
      </div>

      {/* Scrollable & Pinch-Zoomable Chart Viewport */}
      <div className={`relative ${isExpanded ? 'min-h-[280px] flex-1' : ''}`}>
        {isScrollable && scrollState.canLeft && (
          <div
            aria-hidden="true"
            className="no-print pointer-events-none absolute inset-y-0 left-0 z-10 w-6"
            style={{
              background: 'linear-gradient(to right, var(--chart-bg, #1D1815), transparent)',
            }}
          />
        )}
        {isScrollable && scrollState.canRight && (
          <div
            aria-hidden="true"
            className="no-print pointer-events-none absolute inset-y-0 right-0 z-10 w-6"
            style={{
              background: 'linear-gradient(to left, var(--chart-bg, #1D1815), transparent)',
            }}
          />
        )}

        <div
          ref={scrollRef}
          onScroll={syncScrollState}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={endMouseDrag}
          onMouseLeave={endMouseDrag}
          className={`chart-scroll w-full overflow-x-auto overflow-y-hidden ${
            isExpanded ? 'h-full' : ''
          } ${isScrollable ? (isDragging ? 'cursor-grabbing select-none' : 'cursor-grab') : ''}`}
          style={{ touchAction: 'pan-x pan-y' }}
        >
          <div
            className={`chart-canvas-inner ${isExpanded ? 'h-full' : heightClass}`}
            style={{
              width: zoom > 1.01 ? `${contentWidth}px` : '100%',
              minWidth: '100%',
            }}
          >
            {children({
              zoom,
              isExpanded,
              isCompactViewport,
              tickGap,
              yAxisWidth,
            })}
          </div>
        </div>
      </div>

      {/* Horizontal Pan Bar & Scroll Indicator when Zoomed */}
      {isScrollable && (
        <div className="no-print mt-2.5 flex items-center gap-2 text-[11px] text-[#A19A96]">
          <button
            type="button"
            onClick={() => panBy(-1)}
            disabled={!scrollState.canLeft}
            aria-label="Grafiği sola kaydır"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#352F2C] bg-[#16120F] text-[#CDC6C1] transition-colors hover:bg-white/[0.06] disabled:opacity-30 sm:h-7 sm:w-7"
          >
            <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          </button>

          <div className="relative h-1.5 flex-1 overflow-hidden rounded-sm bg-[#2B2521]">
            <div
              className="absolute top-0 h-full rounded-sm bg-[#7C4FE8] transition-[left] duration-75"
              style={{
                width: `${scrollState.thumbPct}%`,
                left: `${scrollState.ratio * (100 - scrollState.thumbPct)}%`,
              }}
            />
          </div>

          <button
            type="button"
            onClick={() => panBy(1)}
            disabled={!scrollState.canRight}
            aria-label="Grafiği sağa kaydır"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#352F2C] bg-[#16120F] text-[#CDC6C1] transition-colors hover:bg-white/[0.06] disabled:opacity-30 sm:h-7 sm:w-7"
          >
            <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function InteractiveChartFrame({
  title,
  subtitle,
  pointCount,
  heightClass = 'h-[280px] sm:h-[340px]',
  minPointPx = 28,
  defaultMobileZoom = DEFAULT_MOBILE_ZOOM,
  legendItems,
  enableFullscreen = true,
  compact = false,
  surfaceBg,
  srSummary,
  children,
}: InteractiveChartFrameProps) {
  const [expanded, setExpanded] = useState(false);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusedRef = useRef<HTMLElement | null>(null);

  const openModal = useCallback(() => {
    prevFocusedRef.current =
      (document.activeElement instanceof HTMLElement ? document.activeElement : null) ??
      expandButtonRef.current;
    setExpanded(true);
  }, []);

  const closeModal = useCallback(() => {
    setExpanded(false);
  }, []);

  useEffect(() => {
    if (!expanded) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusRaf = requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExpanded(false);
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (e.shiftKey) {
          if (active === first || !modalRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !modalRef.current.contains(active)) {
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

      const returnTarget = expandButtonRef.current ?? prevFocusedRef.current;
      requestAnimationFrame(() => {
        if (returnTarget && document.contains(returnTarget)) {
          returnTarget.focus();
        }
      });
    };
  }, [expanded]);

  return (
    <>
      <InteractiveCanvas
        pointCount={pointCount}
        heightClass={heightClass}
        minPointPx={minPointPx}
        defaultMobileZoom={defaultMobileZoom}
        isExpanded={false}
        compact={compact}
        legendItems={legendItems}
        surfaceBg={surfaceBg}
        srSummary={srSummary}
        expandButtonRef={expandButtonRef}
        onRequestExpand={enableFullscreen ? openModal : undefined}
      >
        {children}
      </InteractiveCanvas>

      {expanded &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2.5 backdrop-blur-sm sm:p-5"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeModal();
            }}
          >
            <div
              ref={modalRef}
              className="flex h-[88dvh] max-h-[760px] w-full max-w-5xl flex-col rounded-xl border border-[#352F2C] bg-[#1A1512] p-4 shadow-2xl sm:p-6"
            >
              <div className="mb-3 flex items-start justify-between gap-3 border-b border-[#2E2824] pb-3">
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold leading-snug text-[#FDF5F1] sm:text-[17px]">
                    {title}
                  </h3>
                  {subtitle && (
                    <p className="mt-0.5 text-[12px] text-[#A19A96]">{subtitle}</p>
                  )}
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={closeModal}
                  aria-label="Detaylı görünümü kapat"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#352F2C] bg-white/[0.03] text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:h-8 sm:w-8"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <InteractiveCanvas
                pointCount={pointCount}
                heightClass="h-full"
                minPointPx={minPointPx + 6}
                defaultMobileZoom={defaultMobileZoom}
                isExpanded={true}
                compact={false}
                legendItems={legendItems}
                surfaceBg="#1A1512"
                srSummary={srSummary}
              >
                {children}
              </InteractiveCanvas>

              <p className="mt-2.5 text-center font-data text-[11px] text-[#A19A96]">
                İki parmakla veya + / − düğmeleriyle yakınlaştırabilir, alt aralık çubuğundan dönem
                seçebilirsiniz.
              </p>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
