export function Footer() {
  return (
    <footer className="mt-16 border-t border-[#2E2824] bg-[#16120F] py-10 text-[12.5px] text-[#A19A96]">
      <div className="mx-auto flex max-w-[1220px] flex-col justify-between gap-5 px-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="font-display text-[17px] font-bold tracking-[-0.03em] text-[#FDF5F1]">
            hü<span className="text-[#7ADAE6]">tüfe</span>
          </p>
          <p className="mt-1.5 max-w-2xl leading-relaxed">
            Kaynaklar: Hacettepe Üniversitesi SKSDB, GSB KYK, ABB EGO / UKOME, Ankara Minibüsçüler
            Odası, webtufe.com, TÜİK COICOP-2018 (2026), Cepte Şok / okatalog ve r/Hacettepe tarihli
            arşivleri.
          </p>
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
