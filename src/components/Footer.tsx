export function Footer() {
  return (
    <footer className="mt-14 border-t border-[#E8E3DB] bg-white py-8 text-[12px] text-[#71717A]">
      <div className="mx-auto flex max-w-[1220px] flex-col justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <p className="font-semibold text-[#18181B]">
            HÜ-TÜFE · Hacettepe Öğrenci Tüketici Fiyat Endeksi
          </p>
          <p className="mt-1">
            Kaynaklar: Hacettepe Üniversitesi SKSDB, GSB KYK, ABB EGO / UKOME, Ankara Minibüsçüler
            Odası, webtufe.com, TÜİK COICOP-2018 (2026), Cepte Şok / okatalog ve r/Hacettepe tarihli
            arşivleri.
          </p>
        </div>
        <div className="shrink-0 text-left sm:text-right">
          <p>Bağımsız açık veri prototipi · Aralık 2026</p>
          <p className="mt-0.5 text-[11px]">
            Hacettepe Üniversitesi ile resmi kurumsal bağı yoktur.
          </p>
        </div>
      </div>
    </footer>
  );
}
