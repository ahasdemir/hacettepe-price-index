import type { AppPage } from '../App';
import { formatDateTR, formatPeriodFull } from '../utils/format';

interface FooterProps {
  activePage: AppPage;
  latestPeriod: string;
  lastDataUpdated: string;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReferences: () => void;
}

export function Footer({
  activePage,
  latestPeriod,
  lastDataUpdated,
  onNavigateHome,
  onNavigateReferences,
}: FooterProps) {
  return (
    <footer className="mt-20 border-t border-[#352F2C] bg-[#1A1512] py-12 text-[12.5px] text-[#A19A96]">
      <div className="mx-auto flex max-w-[1220px] flex-col justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="font-display text-[18px] font-semibold tracking-[-0.035em] text-[#FDF5F1]">
            hü<span className="text-[#B497FF]">tüfe</span>
          </p>
          <p className="mt-2 max-w-2xl leading-relaxed text-[#A19A96]">
            Kaynaklar: Cengiz &amp; Saruç (2023) öğrenci harcama kalibrasyonu, Web TÜFE
            (webtufe.com), TÜİK COICOP-2018 (2026), Hacettepe Üniversitesi SKSDB, GSB KYK, ABB EGO /
            UKOME, Ankara Minibüsçüler Odası, Cepte Şok / okatalog ve r/Hacettepe tarihli
            arşivleri.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-[12px] no-print">
            {activePage === 'references' ? (
              <button
                type="button"
                onClick={() => onNavigateHome()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#352F2C] px-3.5 py-1.5 font-medium text-[#FDF5F1] transition-colors hover:border-white/35 hover:bg-white/[0.04]"
              >
                ← Genel Enflasyon Raporuna Dön
              </button>
            ) : (
              <button
                type="button"
                onClick={onNavigateReferences}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#352F2C] px-3.5 py-1.5 font-medium text-[#FDF5F1] transition-colors hover:border-white/35 hover:bg-white/[0.04]"
              >
                Referanslar &amp; Akademik Kaynakça (APA 7)
                <span className="text-[#B497FF]">→</span>
              </button>
            )}
          </div>
        </div>
        <div className="shrink-0 font-mono-code text-[11px] text-left sm:text-right">
          <p className="text-[#CDC6C1]">Bağımsız açık veri projesi · {formatPeriodFull(latestPeriod)} · Son güncelleme: {formatDateTR(lastDataUpdated)}</p>
          <p className="mt-1 text-[#716A66]">
            Hacettepe Üniversitesi ile resmi kurumsal bağı yoktur.
          </p>
        </div>
      </div>
    </footer>
  );
}
