import type { AppPage } from '../App';

interface FooterProps {
  activePage: AppPage;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReferences: () => void;
}

export function Footer({
  activePage,
  onNavigateHome,
  onNavigateReferences,
}: FooterProps) {
  return (
    <footer className="mt-16 border-t border-[#2E2824] bg-[#16120F] py-10 text-[12.5px] text-[#A19A96]">
      <div className="mx-auto flex max-w-[1220px] flex-col justify-between gap-5 px-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="font-display text-[17px] font-bold tracking-[-0.03em] text-[#FDF5F1]">
            hü<span className="text-[#B497FF]">tüfe</span>
          </p>
          <p className="mt-1.5 max-w-2xl leading-relaxed">
            Kaynaklar: Cengiz &amp; Saruç (2023) öğrenci harcama kalibrasyonu, Web TÜFE
            (webtufe.com), TÜİK COICOP-2018 (2026), Hacettepe Üniversitesi SKSDB, GSB KYK, ABB EGO /
            UKOME, Ankara Minibüsçüler Odası, Cepte Şok / okatalog ve r/Hacettepe tarihli
            arşivleri.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-[12px] no-print">
            {activePage === 'references' ? (
              <button
                type="button"
                onClick={() => onNavigateHome()}
                className="font-medium text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 hover:text-[#D4C2FF]"
              >
                ← Genel Enflasyon Raporuna Dön
              </button>
            ) : (
              <button
                type="button"
                onClick={onNavigateReferences}
                className="font-medium text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 hover:text-[#D4C2FF]"
              >
                Referanslar &amp; Akademik Kaynakça (APA 7) →
              </button>
            )}
          </div>
        </div>
        <div className="shrink-0 font-mono-code text-[11px] text-left sm:text-right">
          <p className="text-[#CDC6C1]">Bağımsız açık veri projesi · Aralık 2026</p>
          <p className="mt-1 text-[#716A66]">
            Hacettepe Üniversitesi ile resmi kurumsal bağı yoktur.
          </p>
        </div>
      </div>
    </footer>
  );
}
