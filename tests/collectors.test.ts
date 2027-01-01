import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  archiveRuns,
  computeTuikMonthlyFromComparison,
  extractAtletikTariffTables,
  extractFineDineFlatList,
  extractNextFlightLines,
  extractPriceNearKeyword,
  extractProductsFromJsonLd,
  extractSokProductsFromFlight,
  extractMarketFiyatiSpecMedian,
  extractSpotifyStudentPrice,
  extractWebTufeBasketPayload,
  extractYoutubeStudentPrice,
  mergeRunSources,
  shouldRunWeeklyCollectors,
  upsertRun,
} from '../scripts/collect_prices.mjs';
import {
  MARKETFIYATI_BASKET_SPECS,
  matchTrackedSpecProduct,
  normalizePriceToTargetQuantity,
  parsePackageQuantity,
} from '../scripts/lib/tracked_specs.mjs';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('collect_prices.mjs parsers (realistic & malformed fixtures)', () => {
  describe('extractNextFlightLines', () => {
    it('concatenates multiple __next_f.push chunks, splits on newlines, and records diagnostics', () => {
      const chunk1 = '1:{"a":1}\n2:{"part":';
      const chunk2 = '"complete"}\n3:["tail"]';
      const html = `
        <html><body>
          <script>self.__next_f.push([1,${JSON.stringify(chunk1)}])</script>
          <script>self.__next_f.push([0,"ignored"])</script>
          <script>self.__next_f.push([1,${JSON.stringify(chunk2)}])</script>
        </body></html>
      `;
      const diagnostics: Record<string, number> = {};
      const lines = extractNextFlightLines(html, diagnostics);

      expect(diagnostics).toEqual({ flight_chunks: 2, skipped_flight_chunks: 0 });
      expect(lines).toEqual(['1:{"a":1}', '2:{"part":"complete"}', '3:["tail"]']);
    });

    it('skips malformed RSC string escape chunks, warns, and handles empty/non-RSC HTML', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      // Invalid \uXXXX escape causes JSON.parse to fail on the first chunk
      const badHtml =
        '<script>self.__next_f.push([1,"broken\\uZZZZ"])</script>' +
        `<script>self.__next_f.push([1,${JSON.stringify('5:{"ok":true}')}])</script>`;
      const diagnostics: Record<string, number> = {};
      const lines = extractNextFlightLines(badHtml, diagnostics);

      expect(diagnostics).toEqual({ flight_chunks: 1, skipped_flight_chunks: 1 });
      expect(lines).toEqual(['5:{"ok":true}']);
      expect(warnSpy).toHaveBeenCalledOnce();

      expect(extractNextFlightLines('')).toEqual([]);
      expect(extractNextFlightLines(null as unknown as string)).toEqual([]);
      expect(extractNextFlightLines('<html><body>No RSC here</body></html>')).toEqual(['']);
    });
  });

  describe('extractWebTufeBasketPayload', () => {
    it('extracts nested Web TÜFE basket payload containing aylar & kok.alt from HTML and pre-split flightLines', () => {
      const payload = {
        pageProps: {
          basket: {
            aylar: ['2026-10', '2026-11', '2026-12'],
            kok: {
              ad: 'Genel',
              alt: [
                { ad: 'Gıda ve Alkolsüz İçecekler', agirlik: 24.97, a: [2.1, 1.8, 1.5] },
                { ad: 'Ulaştırma', agirlik: 15.1, a: [1.0, 0.8, 1.2] },
              ],
            },
          },
        },
      };
      const flightText = `1:["$","div",null,${JSON.stringify(payload)}]`;
      const html = `<script>self.__next_f.push([1,${JSON.stringify(flightText)}])</script>`;

      const fromHtml = extractWebTufeBasketPayload(html);
      expect(fromHtml).not.toBeNull();
      expect(fromHtml.aylar).toEqual(['2026-10', '2026-11', '2026-12']);
      expect(fromHtml.kok.alt).toHaveLength(2);
      expect(fromHtml.kok.alt[0].ad).toBe('Gıda ve Alkolsüz İçecekler');

      const fromLines = extractWebTufeBasketPayload('', ['noise', flightText]);
      expect(fromLines?.aylar).toEqual(['2026-10', '2026-11', '2026-12']);
    });

    it('returns null when flight JSON is malformed or missing kok.alt / aylar', () => {
      const malformedLine = '4:{"aylar":["2026-12"],"kok":{"alt":[';
      const incompleteLine = '5:{"aylar":["2026-12"],"kok":{"ad":"Genel"}}';
      const noColonLine = '"aylar" "kok" without colon';

      expect(extractWebTufeBasketPayload('', [malformedLine, incompleteLine, noColonLine])).toBeNull();
      expect(extractWebTufeBasketPayload('<html><body>Empty</body></html>')).toBeNull();
    });
  });

  describe('extractFineDineFlatList', () => {
    const MENU_ID = '611e6a2a4559c2001720b5ab';

    it('extracts deeply nested flatListState[menuId].data from FineDine RSC HTML', () => {
      const menuData = [
        { _id: '61250407b1ea220015c62daa', name: 'Kaşarlı Tost', price: 115 },
        { _id: '611fad2ae6f6140015677ec1', name: 'Filter Coffee', price: 95 },
      ];
      const rscPayload = [
        '$',
        'section',
        null,
        {
          children: {
            initialState: {
              flatListState: {
                [MENU_ID]: { data: menuData },
              },
            },
          },
        },
      ];
      const html = `<script>self.__next_f.push([1,${JSON.stringify(`7:${JSON.stringify(rscPayload)}`)}])</script>`;
      const diagnostics: Record<string, number> = {};

      const extracted = extractFineDineFlatList(html, MENU_ID, diagnostics);
      expect(diagnostics.flight_chunks).toBe(1);
      expect(extracted).toEqual(menuData);
    });

    it('returns null on wrong menuId, malformed JSON, missing colon, or missing data key', () => {
      const validHtml = `<script>self.__next_f.push([1,${JSON.stringify(
        `7:{"flatListState":{"${MENU_ID}":{"data":[{"name":"Çay"}]}}}`
      )}])</script>`;
      expect(extractFineDineFlatList(validHtml, 'different-menu-id')).toBeNull();

      const brokenJsonHtml = `<script>self.__next_f.push([1,${JSON.stringify(
        `7:{"flatListState":{"${MENU_ID}":{"data":[broken`
      )}])</script>`;
      expect(extractFineDineFlatList(brokenJsonHtml, MENU_ID)).toBeNull();

      const missingDataHtml = `<script>self.__next_f.push([1,${JSON.stringify(
        `7:{"flatListState":{"${MENU_ID}":{"loading":true}}}`
      )}])</script>`;
      expect(extractFineDineFlatList(missingDataHtml, MENU_ID)).toBeNull();

      const noColonHtml = `<script>self.__next_f.push([1,${JSON.stringify(
        `flatListState ${MENU_ID}`
      )}])</script>`;
      expect(extractFineDineFlatList(noColonHtml, MENU_ID)).toBeNull();
    });
  });

  describe('extractAtletikTariffTables', () => {
    it('parses Günübirlik, Öğrenci (Bireysel & Aile), and Personel tables with Turkish decimals and empty cells', () => {
      const html = `
        <div class="content">
          <h3>Günübirlik Kullanım Ücretleri</h3>
          <table>
            <tr><th>HÜ Öğrenci</th><th>Havuz</th><th>Fitness</th></tr>
            <tr><td>Tek Giriş</td><td>150,00 TL</td><td>X</td></tr>
          </table>

          <h3>HÜ Öğrenci Üyelik</h3>
          <table>
            <tr><th>Bireysel Üyelik</th><th>1 Ay</th><th>3 Ay</th><th>12 Ay</th></tr>
            <tr><td>Tam Paket</td><td>1.250,00 TL</td><td>3.200 TL</td><td>—</td></tr>
            <tr><td>Yalnız Havuz</td><td>850,50</td><td>-</td><td>8.500</td></tr>
          </table>
          <table>
            <tr><th>Aile Üyelik</th><th>1 Ay</th><th>3 Ay</th></tr>
            <tr><td>Tam Paket&nbsp;</td><td>2.100 TL</td><td>5.800 TL</td></tr>
          </table>

          <h3>HÜ Personel ve Emekli Üyelik</h3>
          <table>
            <tr><th>Bireysel</th><th>1 Ay</th></tr>
            <tr><td>Tam Paket</td><td>1.800 TL</td></tr>
          </table>
        </div>
      `;

      const tables = extractAtletikTariffTables(html);
      expect(tables.map((t: { key: string }) => t.key)).toEqual([
        'gunubirlik',
        'ogrenci_bireysel',
        'ogrenci_aile',
        'personel_emekli_bireysel',
      ]);

      expect(tables[0]).toMatchObject({
        key: 'gunubirlik',
        group: 'Günübirlik Kullanım',
        membership: null,
        headers: ['Havuz', 'Fitness'],
        rows: [{ label: 'Tek Giriş', prices: [150, null] }],
      });

      expect(tables[1]).toMatchObject({
        key: 'ogrenci_bireysel',
        group: 'HÜ Öğrenci',
        membership: 'Bireysel',
        headers: ['1 Ay', '3 Ay', '12 Ay'],
        rows: [
          { label: 'Tam Paket', prices: [1250, 3200, null] },
          { label: 'Yalnız Havuz', prices: [850.5, null, 8500] },
        ],
      });

      expect(tables[2]).toMatchObject({
        key: 'ogrenci_aile',
        membership: 'Aile',
        rows: [{ label: 'Tam Paket', prices: [2100, 5800] }],
      });
    });

    it('skips unrecognized headings, header-only tables, and returns [] for empty/malformed HTML', () => {
      const html = `
        <h3>Alakasız Tablo</h3>
        <table><tr><th>Bireysel</th><th>1 Ay</th></tr><tr><td>Paket</td><td>500 TL</td></tr></table>
        <h3>HÜ Mezun Üyelik</h3>
        <table><tr><th>Bilinmeyen Başlık</th><th>1 Ay</th></tr><tr><td>Paket</td><td>900 TL</td></tr></table>
        <table><tr><th>Bireysel</th><th>1 Ay</th></tr></table>
      `;
      expect(extractAtletikTariffTables(html)).toEqual([]);
      expect(extractAtletikTariffTables('')).toEqual([]);
      expect(extractAtletikTariffTables('<p>No tables</p>')).toEqual([]);
    });
  });

  describe('extractSokProductsFromFlight', () => {
    const BASE_URL = 'https://www.sokmarket.com.tr/arama?q=makarna';

    it('extracts products, prefers discounted prices, resolves paths, deduplicates, and filters invalid prices', () => {
      const searchPayload = {
        initialSearchResult: {
          results: [
            {
              product: { id: 101, name: 'Piyale  Burgu Makarna 500 g', path: '/piyale-burgu-p-101' },
              prices: { original: { value: 25.5 }, discounted: { value: 21.75 } },
              hasStock: true,
            },
            // Duplicate of same name + price -> ignored
            {
              product: { id: 101, name: 'piyale burgu makarna 500 g', path: 'piyale-burgu-p-101' },
              prices: { original: { value: 21.75 } },
              hasStock: true,
            },
            // Out-of-stock item with only original price
            {
              product: { id: 202, name: 'Evin Ayçiçek Yağı 1 L', path: 'evin-yag-p-202' },
              prices: { original: { value: '98,50' } },
              hasStock: false,
            },
            // Invalid prices (<=0 and >20_000) -> filtered out
            {
              product: { id: 303, name: 'Ücretsiz Promo', path: '/promo' },
              prices: { original: { value: 0 } },
            },
            {
              product: { id: 404, name: 'Aşırı Fiyatlı', path: '/expensive' },
              prices: { original: { value: 25_000 } },
            },
          ],
        },
      };

      const validLine = `9:${JSON.stringify(searchPayload)}`;
      const brokenLine = '10:{"initialSearchResult":{"results":[broken';
      const html =
        `<script>self.__next_f.push([1,${JSON.stringify(`${brokenLine}\n${validLine}`)}])</script>`;

      const stats: Record<string, number> = {};
      const products = extractSokProductsFromFlight(html, BASE_URL, stats);

      expect(stats.initial_search_lines).toBe(2);
      expect(stats.parse_errors).toBe(1);
      expect(products).toHaveLength(2);
      expect(products[0]).toEqual({
        id: '101',
        name: 'Piyale Burgu Makarna 500 g',
        price_try: 21.75,
        original_price_try: 25.5,
        in_stock: true,
        currency: 'TRY',
        url: 'https://www.sokmarket.com.tr/piyale-burgu-p-101',
      });
      expect(products[1]).toEqual({
        id: '202',
        name: 'Evin Ayçiçek Yağı 1 L',
        price_try: 98.5,
        original_price_try: 98.5,
        in_stock: false,
        currency: 'TRY',
        url: 'https://www.sokmarket.com.tr/evin-yag-p-202',
      });
    });

    it('returns empty array when no initialSearchResult payload exists', () => {
      const stats: Record<string, number> = {};
      expect(extractSokProductsFromFlight('<html><body>No search</body></html>', BASE_URL, stats)).toEqual([]);
      expect(stats.initial_search_lines).toBe(0);
      expect(stats.parse_errors).toBe(0);
    });
  });

  describe('computeTuikMonthlyFromComparison', () => {
    it('computes rounded MoM (including year-rollover Dec->Jan) and 12-month YoY using latest value per month', () => {
      const rows = [
        { date: '2025-12-01', TÜİK: 100 },
        { date: '2025-12-20', TÜİK: 100 },
        { date: '2026-01-15', TÜİK: 104.5 }, // +4.50% MoM across year boundary
        { date: '2026-01-28', TÜİK: null }, // null ignored, keeps 104.5
        { date: '2026-11-30', TÜİK: 125 },
        { date: '2026-12-10', TÜİK: 128 },
        { date: '2026-12-25', TÜİK: 130 }, // latest in 2026-12 overrides 128 -> MoM +4.00%, YoY +30.00%
        { date: '2027-01-15', TÜİK: -5 }, // non-positive ignored
        { date: null, TÜİK: 200 }, // non-string date ignored
      ];

      const map = computeTuikMonthlyFromComparison(rows);
      expect(map.has('2025-12')).toBe(false); // no previous month or previous year
      expect(map.get('2026-01')).toEqual({ tuik_mom: 4.5, tuik_yoy: null });
      expect(map.get('2026-12')).toEqual({ tuik_mom: 4, tuik_yoy: 30 });
    });

    it('returns empty Map for empty, non-array, or single-month inputs', () => {
      expect(computeTuikMonthlyFromComparison([])).toEqual(new Map());
      expect(computeTuikMonthlyFromComparison(null as unknown as [])).toEqual(new Map());
      expect(computeTuikMonthlyFromComparison([{ date: '2026-12-01', TÜİK: 150 }])).toEqual(new Map());
    });
  });

  describe('extractProductsFromJsonLd', () => {
    it('extracts products from nested @graph/arrays, array offers, lowPrice, resolves URLs, and deduplicates', () => {
      const blocks = [
        {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              name: 'Not a product',
            },
            {
              '@type': ['Product', 'Thing'],
              name: 'Navigator  A4 Kağıt',
              url: '/urun/navigator-a4',
              offers: [
                { price: '225,50', priceCurrency: 'TRY', url: '/urun/navigator-a4?ref=1' },
                { price: '240,00', priceCurrency: 'TRY' },
              ],
            },
            // Duplicate (same lowercased name + price) -> ignored
            {
              '@type': 'product',
              name: 'navigator a4 kağıt',
              offers: { price: 225.5 },
            },
            // AggregateOffer with lowPrice and no explicit currency -> defaults to TRY
            {
              '@type': 'Product',
              name: 'Faber-Castell Kalem',
              url: 'kalem-07',
              offers: { lowPrice: '45.00' },
            },
            // Out-of-bounds / invalid items -> ignored
            { '@type': 'Product', name: 'Bedava', offers: { price: 0 } },
            { '@type': 'Product', name: 'Aşırı Pahalı', offers: { price: 150_000 } },
            { '@type': 'Product', offers: { price: 50 } },
          ],
        },
      ];

      const products = extractProductsFromJsonLd(blocks, 'https://www.ofisgross.com.tr/kategori/kagit');
      expect(products).toEqual([
        {
          name: 'Navigator A4 Kağıt',
          price_try: 225.5,
          currency: 'TRY',
          url: 'https://www.ofisgross.com.tr/urun/navigator-a4?ref=1',
        },
        {
          name: 'Faber-Castell Kalem',
          price_try: 45,
          currency: 'TRY',
          url: 'https://www.ofisgross.com.tr/kategori/kalem-07',
        },
      ]);

      expect(extractProductsFromJsonLd([], 'https://example.com')).toEqual([]);
    });
  });

  describe('extractPriceNearKeyword', () => {
    it('extracts Turkish TL and ₺ prices right after keyword and skips out-of-range first matches', () => {
      expect(
        extractPriceNearKeyword('Açık büfe yemek fiyatları 100 gr 67,50 TL olarak güncellendi.', /açık\s+büfe\s+yemek/i)
      ).toBe(67.5);

      expect(
        extractPriceNearKeyword('Hacettepe şubesi brunch fiyatı ₺ 85.25 (100g)', /brunch\s+fiyatı/ig)
      ).toBe(85.25);

      // First mention is outside [15, 500] (900 TL), second mention is inside bounds (72 TL)
      const text = 'Yemek fiyatı 900 TL (paket) — normal yemek fiyatı 100g 72,00 TL.';
      expect(extractPriceNearKeyword(text, /yemek\s+fiyatı/i, 15, 500)).toBe(72);
    });

    it('returns null when keyword is absent, price is beyond 90-char window, or outside custom bounds', () => {
      const farAway = `Açık büfe yemek ${'x'.repeat(110)} 65,00 TL`;
      expect(extractPriceNearKeyword(farAway, /açık\s+büfe\s+yemek/i)).toBeNull();
      expect(extractPriceNearKeyword('Sadece metin, fiyat yok', /açık\s+büfe/i)).toBeNull();
      expect(extractPriceNearKeyword('Yemek fiyatı 12,00 TL', /yemek\s+fiyatı/i, 15, 500)).toBeNull();
    });
  });
});

describe('collect_prices.mjs snapshot merging, upserting & archiving', () => {
  describe('mergeRunSources', () => {
    it('does not let a failed same-day source overwrite an earlier ok source, while upgrading error->ok and adding new sources', () => {
      const prevRun = {
        date: '2026-12-26',
        sources: {
          webtufe: { status: 'ok', data: { monthly_series: [{ period: '2026-12' }] } },
          atatepe_cafe: { status: 'error', error: 'timeout' },
        },
      };
      const nextRun = {
        date: '2026-12-26',
        sources: {
          webtufe: { status: 'error', error: 'HTTP 502' },
          atatepe_cafe: { status: 'ok', data: { product_count: 42 } },
          ofisgross: { status: 'ok', data: { product_count: 15 } },
        },
      };

      const merged = mergeRunSources(prevRun, nextRun);
      expect(merged.webtufe.status).toBe('ok');
      expect(merged.webtufe.data.monthly_series).toHaveLength(1);
      expect(merged.atatepe_cafe.status).toBe('ok');
      expect(merged.atatepe_cafe.data.product_count).toBe(42);
      expect(merged.ofisgross.status).toBe('ok');
    });

    it('promotes two partial runs to ok when combined tracked_items reach tracked_total and keeps richer partial otherwise', () => {
      const prevRun = {
        date: '2026-12-26',
        sources: {
          sok_market: {
            status: 'partial',
            data: {
              tracked_items: { a: { price_try: 10 } },
              tracked_total: 2,
              missing_tracked_ids: ['b'],
            },
          },
          osym_fees: {
            status: 'partial',
            data: { guides_reachable: 5 },
          },
        },
      };
      const nextRun = {
        date: '2026-12-26',
        sources: {
          sok_market: {
            status: 'partial',
            data: {
              tracked_items: { b: { price_try: 20 } },
              tracked_total: 2,
              missing_tracked_ids: ['a'],
            },
          },
          osym_fees: {
            status: 'partial',
            data: { guides_reachable: 2 },
          },
        },
      };

      const merged = mergeRunSources(prevRun, nextRun);
      expect(merged.sok_market.status).toBe('ok');
      expect(merged.sok_market.data.tracked_matched).toBe(2);
      expect(merged.sok_market.data.missing_tracked_ids).toEqual([]);
      // osym_fees keeps previous partial because guides_reachable (5) > (2)
      expect(merged.osym_fees.data.guides_reachable).toBe(5);
    });
  });

  describe('upsertRun', () => {
    it('sorts runs chronologically, merges same-date runs with recalculated summary, and overflows oldest runs past max_runs', () => {
      const store = {
        schema_version: 1,
        max_runs: 2,
        last_updated_utc: null,
        runs: [
          {
            date: '2026-12-20',
            timestamp_utc: '2026-12-20T06:00:00Z',
            sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 60 } } },
          },
          {
            date: '2026-12-22',
            timestamp_utc: '2026-12-22T06:00:00Z',
            sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 62 } } },
          },
        ],
      };

      // Same-date merge where second run fails -> preserves earlier ok source
      const sameDay = upsertRun(store, {
        date: '2026-12-22',
        timestamp_utc: '2026-12-22T12:00:00Z',
        sources: { cati_acik_bufe: { status: 'error', error: 'timeout' } },
      });
      expect(sameDay.archived).toEqual([]);
      expect(sameDay.store.last_updated_utc).toBe('2026-12-22T12:00:00Z');
      expect(sameDay.store.runs).toHaveLength(2);
      expect(sameDay.store.runs[1].sources.cati_acik_bufe.status).toBe('ok');
      expect(sameDay.store.runs[1].summary.ok).toBe(1);

      // Adding a 3rd distinct date exceeds max_runs=2 -> oldest (2026-12-20) returned in archived
      const overflow = upsertRun(sameDay.store, {
        date: '2026-12-21',
        timestamp_utc: '2026-12-21T06:00:00Z',
        sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 61 } } },
      });
      expect(overflow.archived.map((r: { date: string }) => r.date)).toEqual(['2026-12-20']);
      expect(overflow.store.runs.map((r: { date: string }) => r.date)).toEqual(['2026-12-21', '2026-12-22']);
    });
  });

  describe('archiveRuns', () => {
    it('merges overflow runs into existing monthly snapshot_archive/YYYY-MM.json files sorted by date', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const dir = await makeTempDir('hpi-archive-merge-');
      const outPath = join(dir, 'automated_snapshots.json');

      await archiveRuns(outPath, [{ date: '2026-10-15', sources: { s: { status: 'ok' } } }]);
      await archiveRuns(outPath, [
        { date: '2026-10-05', sources: { s: { status: 'ok' } } },
        { date: '2026-10-15', sources: { s: { status: 'ok', revised: true } } },
      ]);

      const octPath = join(dir, 'snapshot_archive', '2026-10.json');
      const oct = JSON.parse(await readFile(octPath, 'utf8'));
      expect(oct.period).toBe('2026-10');
      expect(oct.runs.map((r: { date: string }) => r.date)).toEqual(['2026-10-05', '2026-10-15']);
      expect(oct.runs[1].sources.s.revised).toBe(true);
    });

    it('rejects invalid run dates and throws without overwriting corrupt or invalid-schema archive files', async () => {
      const dir = await makeTempDir('hpi-archive-corrupt-');
      const outPath = join(dir, 'automated_snapshots.json');
      const archiveDir = join(dir, 'snapshot_archive');
      await mkdir(archiveDir, { recursive: true });

      await expect(
        archiveRuns(outPath, [{ date: 'invalid-date', sources: {} }])
      ).rejects.toThrow(/geçersiz tarih/i);

      const corruptFile = join(archiveDir, '2026-09.json');
      const corruptRaw = '{ "runs": [ broken';
      await writeFile(corruptFile, corruptRaw, 'utf8');
      await expect(
        archiveRuns(outPath, [{ date: '2026-09-10', sources: {} }])
      ).rejects.toThrow(/Snapshot arşivi okunamadı/i);
      // Corrupt file must remain untouched so history is never overwritten
      expect(await readFile(corruptFile, 'utf8')).toBe(corruptRaw);

      const badSchemaFile = join(archiveDir, '2026-08.json');
      await writeFile(badSchemaFile, JSON.stringify({ period: '2026-08', runs: 'not-an-array' }), 'utf8');
      await expect(
        archiveRuns(outPath, [{ date: '2026-08-10', sources: {} }])
      ).rejects.toThrow(/'runs' dizisi bulunamadı/i);
    });
  });
});

describe('Unit/gramaj normalization, fallback SKUs, MarketFiyatı median & weekly collectors', () => {
  it('parses package quantities and normalizes shrinkflation/fallback pack sizes within [0.45x, 2.2x]', () => {
    expect(parsePackageQuantity('Mis Tam Yağlı Beyaz Peynir 500 g', 'g')).toBe(500);
    expect(parsePackageQuantity('Mis Yoğurt 1,5 Kg', 'g')).toBe(1500);
    expect(parsePackageQuantity('Evin Ayçiçek Yağı 1 Lt', 'ml')).toBe(1000);
    expect(parsePackageQuantity('Confort Tuvalet Kağıdı 16\'lı', 'adet')).toBe(16);

    const shrink = normalizePriceToTargetQuantity(99, 'Uno Tost Ekmeği 450 g', {
      unitKind: 'g',
      targetQty: 550,
    });
    expect(shrink).not.toBeNull();
    expect(shrink!.normalized).toBe(true);
    expect(shrink!.price_try).toBe(121);

    // Leave extreme ratio outside [0.45, 2.2] unscaled instead of distorting price
    const extreme = normalizePriceToTargetQuantity(50, 'Mini Peynir 100 g', {
      unitKind: 'g',
      targetQty: 500,
    });
    expect(extreme).not.toBeNull();
    expect(extreme!.normalized).toBe(false);
    expect(extreme!.price_try).toBe(50);
  });

  it('falls back to equivalent SKU and normalizes pack size when primary SKU is out of stock', () => {
    const spec = {
      itemId: 'sok_mis_beyaz_peynir_500g',
      re: /mis.*tam\s+ya[ğg]l[ıi]\s+beyaz\s+peynir.*500\s*g/i,
      fallbackRes: [/mis.*beyaz\s+peynir.*(?:450|500|600|1000)\s*g/i],
      unitKind: 'g',
      targetQty: 500,
    };
    const products = [
      { name: 'Mis Tam Yağlı Beyaz Peynir 500 g', price_try: 110, in_stock: false },
      { name: 'Mis Beyaz Peynir 1000 g', price_try: 230, in_stock: true },
    ];
    const matched = matchTrackedSpecProduct(products, spec);
    expect(matched).not.toBeNull();
    expect(matched!.matched_via).toBe('fallback_unit_normalized');
    expect(matched!.price_try).toBe(115);
    expect(matched!.raw_price_try).toBe(230);
  });

  it('computes cross-chain unit-normalized median via extractMarketFiyatiSpecMedian', () => {
    const oilSpec = MARKETFIYATI_BASKET_SPECS.find((s) => s.itemId === 'mf_beytepe_aycicek_yagi_lt')!;
    const searchItems = [
      {
        title: 'Yudum Ayçiçek Yağı 1 Lt',
        productDepotInfoList: [
          { marketAdi: 'migros', unitPrice: '130,00 ₺/Lt', price: 130 },
          { marketAdi: 'bim', unitPrice: '120,00 ₺/Lt', price: 120 },
          { marketAdi: 'sok', unitPrice: '125,00 ₺/Lt', price: 125 },
          { marketAdi: 'a101', unitPrice: '122,00 ₺/Lt', price: 122 },
        ],
      },
      {
        title: 'Sızma Zeytinyağı 1 Lt', // excluded by excludeRe
        productDepotInfoList: [{ marketAdi: 'migros', unitPrice: '450,00 ₺/Lt', price: 450 }],
      },
    ];
    const res = extractMarketFiyatiSpecMedian(searchItems, oilSpec);
    expect(res).not.toBeNull();
    expect(res!.chain_count).toBe(4);
    expect(res!.median_try).toBe(123.5);
    expect(Object.keys(res!.chains).sort()).toEqual(['a101', 'bim', 'migros', 'sok']);
  });

  it('extracts Spotify and YouTube Student TRY prices from official HTML snippets', () => {
    expect(
      extractSpotifyStudentPrice('<h2>Premium Öğrenci</h2><p>İlk ay ücretsiz, sonra ayda ₺60.</p>')
    ).toBe(60);
    expect(
      extractYoutubeStudentPrice('<div>Öğrenci planı</div><span>₺79,99/ay</span>')
    ).toBe(79.99);
    expect(extractSpotifyStudentPrice('<html>no price here</html>')).toBeNull();
  });

  it('triggers weekly collectors on Mondays UTC, when forced, or when last weekly run is >= 7 days old', () => {
    const monday = new Date('2027-01-04T08:00:00Z'); // Monday
    const tuesday = new Date('2027-01-05T08:00:00Z'); // Tuesday
    const freshStore = {
      runs: [{ date: '2027-01-03', sources: { digital_subscriptions: { status: 'ok' } } }],
    };
    const staleStore = {
      runs: [{ date: '2026-12-20', sources: { digital_subscriptions: { status: 'ok' } } }],
    };
    expect(shouldRunWeeklyCollectors(freshStore, monday, false)).toBe(true);
    expect(shouldRunWeeklyCollectors(freshStore, tuesday, false)).toBe(false);
    expect(shouldRunWeeklyCollectors(freshStore, tuesday, true)).toBe(true);
    expect(shouldRunWeeklyCollectors(staleStore, tuesday, false)).toBe(true);
  });
});
