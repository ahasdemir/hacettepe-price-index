import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  archiveRuns,
  classifySokMarketStatus,
  collectAtatepeCafe,
  collectCatiAcikBufe,
  collectHacettepeSksdb,
  collectOfisgross,
  collectOsymFees,
  collectSokMarket,
  collectWebTufe,
  computeTuikMonthlyFromComparison,
  extractAtletikTariffTables,
  extractFineDineFlatList,
  extractNextFlightLines,
  extractPriceNearKeyword,
  extractProductsFromJsonLd,
  extractSokProductFromPdpFlight,
  extractSokProductsFromFlight,
  extractWebTufeBasketPayload,
  fetchWithRetry,
  isBotBlocked,
  matchSokTrackedSpec,
  mergeRunSources,
  parseTurkishNumber,
  runSourceSafely,
  SOK_MAX_VERIFIED_OOS_FOR_OK,
  SOK_TRACKED_SPECS,
  upsertRun,
} from '../scripts/collect_prices.mjs';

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

  describe('extractSokProductFromPdpFlight & matchSokTrackedSpec (Issue #49)', () => {
    it('parses ŞOK PDP flight payload with inline prices, RSC $ref prices/product, and verified out-of-stock state', () => {
      // 1) Realistic inline initialVariant + productData.product
      const inlinePayload = [
        '$',
        'div',
        null,
        {
          initialVariant: {
            hasStock: true,
            id: '461931.1.1.13412',
            prices: {
              discounted: { value: 349, text: '349,00', currency: 'TRY' },
              original: { value: 359, text: '359,00', currency: 'TRY' },
            },
          },
          productData: {
            id: '461931.1.1.13412',
            hasStock: true,
            product: {
              id: '461931',
              name: 'Gedik Piliç Tavuk Bonfile Kg ',
              path: 'gedik-pilic-tavuk-bonfile-kg-p-461931',
            },
          },
        },
      ];
      const inlineHtml = `<script>self.__next_f.push([1,${JSON.stringify(`b:${JSON.stringify(inlinePayload)}`)}])</script>`;
      const parsedInline = extractSokProductFromPdpFlight(
        inlineHtml,
        'https://www.sokmarket.com.tr/urun-p-461931'
      );
      expect(parsedInline).toEqual({
        id: '461931',
        name: 'Gedik Piliç Tavuk Bonfile Kg',
        price_try: 349,
        original_price_try: 359,
        in_stock: true,
        currency: 'TRY',
        url: 'https://www.sokmarket.com.tr/gedik-pilic-tavuk-bonfile-kg-p-461931',
      });

      // 2) Out-of-line RSC $ref resolution + verified hasStock: false (even without price)
      const refLines = [
        '1e:{"value":49.5,"currency":"TRY"}',
        '1d:{"discounted":"$1e","original":"$1e"}',
        '31:{"id":"9055","name":"Anadolu Mutfağı Kırmızı Mercimek 1000 g","path":"anadolu-mutfagi-kirmizi-mercimek-1000-g-p-9055"}',
        `b:${JSON.stringify({
          initialVariant: { hasStock: false, id: '9055.1.1.13412', prices: '$1d' },
          productData: { id: '9055.1.1.13412', hasStock: false, product: '$31', prices: '$1d' },
        })}`,
      ].join('\n');
      const refHtml = `<script>self.__next_f.push([1,${JSON.stringify(refLines)}])</script>`;
      const parsedOos = extractSokProductFromPdpFlight(
        refHtml,
        'https://www.sokmarket.com.tr/urun-p-9055'
      );
      expect(parsedOos).toEqual({
        id: '9055',
        name: 'Anadolu Mutfağı Kırmızı Mercimek 1000 g',
        price_try: 49.5,
        original_price_try: 49.5,
        in_stock: false,
        currency: 'TRY',
        url: 'https://www.sokmarket.com.tr/anadolu-mutfagi-kirmizi-mercimek-1000-g-p-9055',
      });

      // 3) Malformed / empty HTML returns null
      expect(extractSokProductFromPdpFlight('<html><body>Not Found</body></html>', 'https://www.sokmarket.com.tr/404')).toBeNull();
    });

    it('matches renamed "Gedik Piliç Tavuk Bonfile Kg", excludes "Parmak Bonfile", and matches by canonical productId', () => {
      const bonfileSpec = SOK_TRACKED_SPECS.find((s: { itemId: string }) => s.itemId === 'sok_pilic_bonfile_kg')!;
      expect(bonfileSpec).toBeDefined();

      // Regex excludes Parmak Bonfile (520630) and matches renamed Tavuk Bonfile (461931)
      const byRegex = matchSokTrackedSpec(
        [
          { id: '520630', name: 'Gedik Piliç Tavuk Parmak Bonfile kg', price_try: 299, in_stock: true },
          { id: null, name: 'Gedik Piliç Tavuk Bonfile Kg', price_try: 349, in_stock: true },
        ],
        bonfileSpec
      );
      expect(byRegex.match?.name).toBe('Gedik Piliç Tavuk Bonfile Kg');
      expect(byRegex.match?.price_try).toBe(349);
      expect(byRegex.matchedBy).toBe('regex');

      // Backward-compatible old title still matches
      const byOldName = matchSokTrackedSpec(
        [{ id: null, name: 'Gedik Piliç Bonfile Kg', price_try: 329, in_stock: true }],
        bonfileSpec
      );
      expect(byOldName.match?.price_try).toBe(329);

      // Canonical productId survives even an unexpected future title edit
      const byId = matchSokTrackedSpec(
        [{ id: '461931', name: 'Gedik Göğüs Fileto Paket', price_try: 355, in_stock: true }],
        bonfileSpec
      );
      expect(byId.match?.id).toBe('461931');
      expect(byId.matchedBy).toBe('product_id');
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

describe('collect_prices.mjs collectors, WAF blocking, network errors & retry flows', () => {
  afterEach(() => {
    delete process.env.COLLECT_RETRY_NO_DELAY;
  });

  function makeResponse(
    body: string,
    {
      status = 200,
      headers = {},
      url = 'https://example.test/',
    }: { status?: number; headers?: Record<string, string>; url?: string } = {}
  ) {
    return {
      ok: status >= 200 && status < 300,
      status,
      url,
      headers: new Headers(headers),
      text: async () => body,
      body: { cancel: async () => {} },
    };
  }

  it('detects WAF / bot blocks across headers, status codes, and challenge body patterns', () => {
    expect(isBotBlocked(403, new Headers({ 'cf-mitigated': 'challenge' }), '')).toBe(true);
    expect(isBotBlocked(503, new Headers({ server: 'cloudflare' }), 'Checking your browser')).toBe(true);
    expect(isBotBlocked(403, new Headers(), 'Access Denied - Incapsula incident')).toBe(true);
    expect(isBotBlocked(200, new Headers(), '<html>Just a moment... cf-browser-verification</html>')).toBe(true);
    expect(isBotBlocked(200, new Headers({ server: 'nginx' }), '<html><body>Normal Turkish page</body></html>')).toBe(false);
  });

  it('parses Turkish numbers, thousands separators, percentages, and rejects malformed inputs', () => {
    expect(parseTurkishNumber(123.45)).toBe(123.45);
    expect(parseTurkishNumber('1.250,75 TL')).toBe(1250.75);
    expect(parseTurkishNumber('65,50')).toBe(65.5);
    expect(parseTurkishNumber('450.25')).toBe(450.25);
    expect(parseTurkishNumber('%-2,35', { isPercentage: true })).toBe(-2.35);
    expect(parseTurkishNumber('   ')).toBeNull();
    expect(parseTurkishNumber(Number.NaN)).toBeNull();
    expect(parseTurkishNumber(null)).toBeNull();
  });

  it('handles non-retryable 404, 5xx recovery, Retry-After date, and network exhaustion in fetchWithRetry', async () => {
    process.env.COLLECT_RETRY_NO_DELAY = '1';

    // 404 must NOT retry
    const fetch404 = vi.fn().mockResolvedValue(makeResponse('Not Found', { status: 404 }));
    const res404 = await fetchWithRetry('https://example.test/missing', {
      maxAttempts: 3,
      fetchImpl: fetch404 as unknown as typeof fetch,
    });
    expect(fetch404).toHaveBeenCalledTimes(1);
    expect(res404.response?.status).toBe(404);
    expect(res404.blocked).toBe(false);

    // 503 -> 200 recovery
    const fetch503 = vi
      .fn()
      .mockResolvedValueOnce(
        makeResponse('Unavailable', {
          status: 503,
          headers: { 'retry-after': new Date(Date.now() + 1000).toUTCString() },
        })
      )
      .mockResolvedValueOnce(makeResponse('<html>recovered</html>', { status: 200 }));
    const res503 = await fetchWithRetry('https://example.test/flaky', {
      maxAttempts: 3,
      fetchImpl: fetch503 as unknown as typeof fetch,
    });
    expect(fetch503).toHaveBeenCalledTimes(2);
    expect(res503.response?.status).toBe(200);
    expect(res503.text).toBe('<html>recovered</html>');

    // Network error exhaustion
    const fetchNetErr = vi.fn().mockRejectedValue(new Error('ETIMEDOUT'));
    const resErr = await fetchWithRetry('https://example.test/down', {
      maxAttempts: 2,
      fetchImpl: fetchNetErr as unknown as typeof fetch,
    });
    expect(fetchNetErr).toHaveBeenCalledTimes(2);
    expect(resErr.response).toBeNull();
    expect((resErr.lastError as Error | null)?.message).toContain('ETIMEDOUT');
  });

  it('wraps unhandled collector exceptions safely in runSourceSafely', async () => {
    const res = await runSourceSafely('broken', async () => {
      throw new Error('boom');
    });
    expect(res.status).toBe('error');
    expect(res.data.error).toContain('boom');
    expect(res.duration_ms).toBeGreaterThanOrEqual(0);
  });

  describe('collectSokMarket (partial stockouts, WAF abort, network errors, empty flight)', () => {
    it('reports partial status and separates out_of_stock_tracked_ids from absent SKUs', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      vi.spyOn(console, 'warn').mockImplementation(() => {});

      const payload = {
        initialSearchResult: {
          results: [
            {
              product: { id: 1, name: 'Evin Ayçiçek Yağı 1 L', path: '/evin-1l' },
              prices: { original: { value: 99.5 } },
              hasStock: true,
            },
            {
              product: { id: 2, name: 'Anadolu Mutfağı Kırmızı Mercimek 1000 g', path: '/mercimek' },
              prices: { original: { value: 49.5 } },
              hasStock: false, // out of stock!
            },
          ],
        },
      };
      const html = `<script>self.__next_f.push([1,${JSON.stringify(`9:${JSON.stringify(payload)}`)}])</script>`;

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(html)));
      const result = await collectSokMarket();

      expect(result.status).toBe('partial');
      const sokData = result.data as Record<string, any>;
      expect(sokData.tracked_matched).toBe(1);
      expect(sokData.tracked_items.sok_evin_aycicek_1l.price_try).toBe(99.5);
      expect(sokData.missing_tracked_ids).toContain('sok_anadolu_kirmizi_mercimek_1kg');
      expect(sokData.out_of_stock_tracked_ids).toEqual(['sok_anadolu_kirmizi_mercimek_1kg']);
      expect((sokData.warnings as string[]).join(' ')).toContain('stok dışı: sok_anadolu_kirmizi_mercimek_1kg');
    });

    it('aborts early and returns blocked when ŞOK returns Cloudflare 403 challenge', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse('Just a moment...', {
          status: 403,
          headers: { 'cf-mitigated': 'challenge' },
        })
      );
      vi.stubGlobal('fetch', fetchMock);

      const result = await collectSokMarket();
      expect(result.status).toBe('blocked');
      expect(result.data.tracked_matched).toBe(0);
      expect(fetchMock.mock.calls.length).toBeLessThan(19);
    });

    it('returns error when all ŞOK requests fail or parse zero products', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      vi.spyOn(console, 'warn').mockImplementation(() => {});

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
      const errRes = await collectSokMarket();
      expect(errRes.status).toBe('error');
      expect(errRes.data.tracked_matched).toBe(0);

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse('<html><body>Empty</body></html>')));
      const emptyRes = await collectSokMarket();
      expect(emptyRes.status).toBe('error');
      expect(emptyRes.data.product_count).toBe(0);
    });

    it('recovers missing search SKUs via PDP fallback, treats <=2 verified OOS SKUs as ok, and flags genuine partial degradation', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      vi.spyOn(console, 'warn').mockImplementation(() => {});

      const FULL_24_PRODUCTS = [
        { id: '8747', name: 'Evin Ayçiçek Yağı 1 L', price: 125 },
        { id: '6486', name: 'Evin Ayçiçek Yağı Pet 5 L', price: 479 },
        { id: '8786', name: 'Deren Harman Çay 1000 g', price: 289 },
        { id: '5924', name: 'Deren Rize Çay 1000 g', price: 299 },
        { id: '5641', name: 'Piyale Spagetti 500 g', price: 19.75 },
        { id: '7501', name: 'Mis Bakraçlık Süt Tam Yağlı 1 L', price: 72.5 },
        { id: '5834', name: 'Mis Uht Süt Yarım Yağlı 1 L', price: 48.5 },
        { id: '8533', name: 'Mis Uht Süt %3.1 Yağlı 1 L', price: 58.5 },
        { id: '5325', name: 'Anadolu Mutfağı Pilavlık Bulgur 1 kg', price: 38 },
        { id: '8374', name: 'Anadolu Mutfağı Osmancık Pirinç 1 kg', price: 75.5 },
        { id: '9055', name: 'Anadolu Mutfağı Kırmızı Mercimek 1000 g', price: 49.5 },
        { id: '4821', name: "Anadolu Çiftliği L Yumurta 15'li (63-72 g)", price: 115 },
        { id: '4948', name: "Anadolu Çiftliği M Yumurta 30'lu (53-63 g)", price: 189 },
        { id: '7382', name: 'Mis Tam Yağlı Beyaz Peynir 500 g', price: 112 },
        { id: '703', name: 'Mis Yoğurt Yarım Yağlı Homojenize 1500 g', price: 97.5 },
        { id: '6255', name: 'Uno Anadolu Tost Ekmeği 550 g', price: 52.5 },
        { id: '461931', name: 'Gedik Piliç Tavuk Bonfile Kg', price: 349 },
        { id: '32886', name: 'Domates Kg', price: 99 },
        { id: '35919', name: 'Patates Kg', price: 39.5 },
        { id: '8475', name: 'Saka Su 5 L', price: 44.5 },
        { id: '2046', name: 'Elidor Anında Onarıcı Bakım Şampuan 400 ml', price: 219 },
        { id: '3949', name: 'Colgate Üçlü Etki Diş Macunu 75 ml', price: 69.9 },
        { id: '541856', name: "Confort Tuvalet Kağıdı 16'lı", price: 127 },
        { id: '906', name: 'Mintax Sıvı Çamaşır Deterjanı 1690 ml', price: 139.9 },
      ];

      const makeSearchHtml = (items: Array<{ id: string; name: string; price: number; hasStock?: boolean }>) => {
        const payload = {
          initialSearchResult: {
            results: items.map((it) => ({
              product: { id: it.id, name: it.name, path: `/p-${it.id}` },
              prices: { original: { value: it.price } },
              hasStock: it.hasStock !== false,
            })),
          },
        };
        return `<script>self.__next_f.push([1,${JSON.stringify(`9:${JSON.stringify(payload)}`)}])</script>`;
      };

      const makePdpHtml = (it: { id: string; name: string; price: number; hasStock: boolean }) => {
        const payload = {
          initialVariant: {
            hasStock: it.hasStock,
            id: `${it.id}.1.1.13412`,
            prices: { original: { value: it.price } },
          },
          productData: {
            id: `${it.id}.1.1.13412`,
            hasStock: it.hasStock,
            product: { id: it.id, name: it.name, path: `/p-${it.id}` },
          },
        };
        return `<script>self.__next_f.push([1,${JSON.stringify(`b:${JSON.stringify(payload)}`)}])</script>`;
      };

      // Case 1: 23/24 in search, 1 missing from search (`32886` Domates Kg) -> recovered in-stock via PDP fallback -> status='ok' (24/24)
      const search23 = FULL_24_PRODUCTS.filter((p) => p.id !== '32886');
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).includes('/urun-p-32886')) {
            return makeResponse(makePdpHtml({ id: '32886', name: 'Domates Kg', price: 99, hasStock: true }), { url });
          }
          return makeResponse(makeSearchHtml(search23), { url });
        })
      );
      const recoveredRes = await collectSokMarket();
      expect(recoveredRes.status).toBe('ok');
      expect(recoveredRes.data.tracked_matched).toBe(24);
      expect(recoveredRes.data.missing_tracked_ids).toEqual([]);
      expect((recoveredRes.data.tracked_items as Record<string, any>).sok_domates_kg.source_mode).toBe('pdp_fallback');
      expect((recoveredRes.data.pdp_fallbacks as Array<Record<string, any>>)).toHaveLength(1);

      // Case 2: 23/24 in search, 1 confirmed `hasStock: false` on live PDP -> status='ok' with verified OOS recorded
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).includes('/urun-p-32886')) {
            return makeResponse(makePdpHtml({ id: '32886', name: 'Domates Kg', price: 99, hasStock: false }), { url });
          }
          return makeResponse(makeSearchHtml(search23), { url });
        })
      );
      const verifiedOosRes = await collectSokMarket();
      expect(verifiedOosRes.status).toBe('ok');
      expect(verifiedOosRes.data.tracked_matched).toBe(23);
      expect(verifiedOosRes.data.missing_tracked_ids).toEqual(['sok_domates_kg']);
      expect(verifiedOosRes.data.out_of_stock_tracked_ids).toEqual(['sok_domates_kg']);
      expect(verifiedOosRes.data.unexplained_missing_tracked_ids).toEqual([]);

      // Case 3: 23/24 in search, 1 missing SKU's PDP returns 404 (unexplained missing) -> MUST be 'partial'
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).includes('/urun-p-32886')) {
            return makeResponse('Not Found', { status: 404, url });
          }
          return makeResponse(makeSearchHtml(search23), { url });
        })
      );
      const unexplainedRes = await collectSokMarket();
      expect(unexplainedRes.status).toBe('partial');
      expect(unexplainedRes.data.tracked_matched).toBe(23);
      expect(unexplainedRes.data.out_of_stock_tracked_ids).toEqual([]);
      expect(unexplainedRes.data.unexplained_missing_tracked_ids).toEqual(['sok_domates_kg']);

      // Case 4: 21/24 in search, 3 verified OOS SKUs (> SOK_MAX_VERIFIED_OOS_FOR_OK=2) -> MUST be 'partial'
      const oosThreeIds = new Set(['32886', '35919', '9055']);
      const search21 = FULL_24_PRODUCTS.filter((p) => !oosThreeIds.has(p.id));
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          for (const id of oosThreeIds) {
            if (String(url).includes(`/urun-p-${id}`)) {
              const item = FULL_24_PRODUCTS.find((p) => p.id === id)!;
              return makeResponse(makePdpHtml({ ...item, hasStock: false }), { url });
            }
          }
          return makeResponse(makeSearchHtml(search21), { url });
        })
      );
      const broadOosRes = await collectSokMarket();
      expect(SOK_MAX_VERIFIED_OOS_FOR_OK).toBe(2);
      expect(broadOosRes.status).toBe('partial');
      expect(broadOosRes.data.tracked_matched).toBe(21);
      expect(broadOosRes.data.out_of_stock_tracked_ids).toHaveLength(3);
      expect(broadOosRes.data.unexplained_missing_tracked_ids).toEqual([]);

      // Case 5: Direct status classifier guards failed queries even when only 1 verified OOS SKU exists
      expect(
        classifySokMarketStatus({
          productCount: 300,
          trackedMatched: 23,
          unexplainedMissingCount: 0,
          outOfStockCount: 1,
          allQueriesOk: false,
        })
      ).toBe('partial');
    });
  });

  describe('collectCatiAcikBufe, collectAtatepeCafe, collectOfisgross, collectOsymFees, collectWebTufe, collectHacettepeSksdb', () => {
    it('collectCatiAcikBufe extracts 100g meal & brunch prices and handles blocked/error pages', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      const html = `
        <html><head><title>Çatı Açık Büfe Hacettepe</title></head>
        <body>
          <p>Açık büfe yemek 100 gr 68,50 TL · Açık büfe kahvaltı brunch 100 gr 74,00 TL</p>
        </body></html>
      `;
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(html, { url: 'https://caticafe.com/hacettepe/' })));
      const okRes = await collectCatiAcikBufe();
      expect(okRes.status).toBe('ok');
      expect(okRes.data.meal_100g_try).toBe(68.5);
      expect(okRes.data.brunch_100g_try).toBe(74);

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(makeResponse('cf', { status: 403, headers: { 'cf-mitigated': 'challenge' } }))
      );
      const blockedRes = await collectCatiAcikBufe();
      expect(blockedRes.status).toBe('blocked');

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
      const errRes = await collectCatiAcikBufe();
      expect(errRes.status).toBe('error');
    });

    it('collectAtatepeCafe parses FineDine RSC flatList and handles errors', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      const menuId = '611e6a2a4559c2001720b5ab';
      const dataMap = {
        [menuId]: [
          { _id: 'cat-ev', name: { tr: 'Ev Yemekleri' } },
          { _id: 'cat-ana', name: { tr: 'Ana Yemekler' } },
        ],
        'cat-ev': [
          { _id: 'ev1', type: 'item', name: { tr: 'Kuru Fasulye' }, prices: [{ value: 70, definition: { tr: '100 gr' } }] },
          { _id: 'ev2', type: 'item', name: { tr: 'Nohut' }, prices: [{ value: 70, definition: { tr: '100 gr' } }] },
          { _id: 'ev3', type: 'item', name: { tr: 'Tavuk Sote' }, prices: [{ value: 75, definition: { tr: '100 gr' } }] },
          { _id: 'ev4', type: 'item', name: { tr: 'Karnıyarık' }, prices: [{ value: 75, definition: { tr: '100 gr' } }] },
          { _id: 'ev5', type: 'item', name: { tr: 'Pilav' }, prices: [{ value: 65, definition: { tr: '100 gr' } }] },
        ],
        'cat-ana': [
          { _id: 'a1', type: 'item', name: { tr: 'Pilav Üstü Tavuk' }, prices: [{ value: 210, definition: { tr: 'Porsiyon' } }] },
          { _id: 'a2', type: 'item', name: { tr: 'Kaşarlı Tost' }, prices: [{ value: 115, definition: { tr: 'Adet' } }] },
        ],
      };
      const rsc = `7:${JSON.stringify({ flatListState: { [menuId]: { data: dataMap } } })}`;
      const html = `<script>self.__next_f.push([1,${JSON.stringify(rsc)}])</script>`;

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(html)));
      const okRes = await collectAtatepeCafe();
      expect(okRes.status).toBe('ok');
      const atatepeData = okRes.data as Record<string, any>;
      expect(atatepeData.tracked_items.pilav_ustu_tavuk.price_try).toBe(210);
      expect(atatepeData.tracked_items.kasarli_tost.price_try).toBe(115);
      expect(atatepeData.per_kg_summary.ev_yemegi_acik_bufe_kg_try).toBe(700);

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket hang up')));
      const errRes = await collectAtatepeCafe();
      expect(errRes.status).toBe('error');
    });

    it('collectOfisgross parses JSON-LD tracked stationery SKUs and handles partial/blocked/error states', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      const jsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'Product', name: 'Navigator A4 80 gr Fotokopi Kağıdı 500lü', offers: { price: 220 } },
          { '@type': 'Product', name: 'Gıpta TheBook A4 100 Yaprak Spiralli Defter', offers: { price: 145 } },
          { '@type': 'Product', name: 'Pentonic Tükenmez Kalem Siyah 0.7 mm', offers: { price: 25 } },
        ],
      };
      const html = `<html><head><script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head><body></body></html>`;
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(html, { url: 'https://www.ofisgross.com.tr/' })));

      const okRes = await collectOfisgross();
      expect(okRes.status).toBe('ok');
      expect(okRes.data.tracked_matched).toBe(3);

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(makeResponse('blocked', { status: 403, headers: { 'cf-mitigated': 'challenge' } }))
      );
      const blockedRes = await collectOfisgross();
      expect(blockedRes.status).toBe('blocked');
    });

    it('collectOsymFees handles reachable, partial, and unreachable guide PDFs', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(makeResponse('', { status: 200, headers: { 'content-length': '12345' } }))
      );
      const okRes = await collectOsymFees();
      expect(okRes.status).toBe('ok');
      expect(okRes.data.registry_item_count).toBeGreaterThanOrEqual(6);

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('DNS failure')));
      const errRes = await collectOsymFees();
      expect(errRes.status).toBe('error');
    });

    it('collectWebTufe handles Next RSC payload, HTML fallback, WAF block, and network error', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      const basket = {
        aylar: ['2026-10', '2026-11', '2026-12'],
        kok: {
          ad: 'Genel',
          aylik: 1.5,
          yillik: 32.1,
          a: [2.1, 1.8, 1.5],
          y: [34.0, 33.0, 32.1],
          alt: [
            {
              ad: 'Gıda ve Alkolsüz İçecekler',
              agirlik: 24.44,
              aylik: 2.0,
              yillik: 35.0,
              a: [2.2, 2.1, 2.0],
              y: [36.0, 35.5, 35.0],
              alt: Array.from({ length: 10 }, (_, i) => ({
                ad: `AltGrup ${i + 1}`,
                agirlik: 2.0,
                aylik: 1.5,
                yillik: 30.0,
                katkiY: 0.5,
                a: [1.0, 1.2, 1.5],
              })),
            },
            {
              ad: 'Giyim ve Ayakkabı',
              agirlik: 7.9,
              aylik: 0.5,
              yillik: 20.0,
              a: [1.0, 0.8, 0.5],
              y: [22.0, 21.0, 20.0],
              alt: Array.from({ length: 5 }, (_, i) => ({
                ad: `Giyim ${i + 1}`,
                agirlik: 1.5,
                aylik: 0.5,
                yillik: 20.0,
                katkiY: 0.2,
                a: [1.0, 0.8, 0.5],
              })),
            },
            {
              ad: 'Alkollü İçecekler ve Tütün',
              agirlik: 2.75,
              aylik: 1.0,
              yillik: 40.0,
              a: [1.0, 1.0, 1.0],
              y: [40.0, 40.0, 40.0],
              alt: Array.from({ length: 4 }, (_, i) => ({
                ad: `Alkol ${i + 1}`,
                agirlik: 0.6,
                aylik: 1.0,
                yillik: 40.0,
                katkiY: 0.1,
                a: [1.0, 1.0, 1.0],
              })),
            },
            {
              ad: 'Bilgi ve İletişim',
              agirlik: 3.1,
              aylik: 1.2,
              yillik: 28.0,
              a: [1.2, 1.2, 1.2],
              y: [28.0, 28.0, 28.0],
              alt: Array.from({ length: 3 }, (_, i) => ({
                ad: `Iletisim ${i + 1}`,
                agirlik: 1.0,
                aylik: 1.2,
                yillik: 28.0,
                katkiY: 0.1,
                a: [1.2, 1.2, 1.2],
              })),
            },
          ],
        },
      };
      const html = `<script>self.__next_f.push([1,${JSON.stringify(`1:["$","div",null,${JSON.stringify(basket)}]`)}])</script>`;
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(html, { url: 'https://www.webtufe.com/' })));

      const rscRes = await collectWebTufe();
      expect(rscRes.status).toBe('ok');
      expect(rscRes.data.parser_mode).toBe('next_rsc_json');
      expect(rscRes.data.monthly_series).toHaveLength(3);

      // HTML fallback mode
      const fallbackHtml = '<html><body>Aylık %1,85 · Yıllık %34,20 Web TÜFE</body></html>';
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(fallbackHtml)));
      const fbRes = await collectWebTufe();
      expect(fbRes.data.parser_mode).toBe('html_fallback');

      // Blocked
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(makeResponse('blocked', { status: 403, headers: { 'cf-mitigated': 'challenge' } }))
      );
      const blockedRes = await collectWebTufe();
      expect(blockedRes.status).toBe('blocked');

      // Network error
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timeout')));
      const errRes = await collectWebTufe();
      expect(errRes.status).toBe('error');
    });

    it('collectHacettepeSksdb parses Atletik tables + PDF links and handles failures', async () => {
      process.env.COLLECT_RETRY_NO_DELAY = '1';
      const atletikHtml = `
        <html><head><title>Üyelik Ücretleri</title></head><body>
          <a href="/tarife-2026.pdf">2026 Tarife PDF</a>
          <h3>Günübirlik Kullanım Ücretleri</h3>
          <table>
            <tr><th>HÜ Öğrenci</th><th>Havuz</th></tr>
            <tr><td>Havuz</td><td>150 TL</td></tr>
          </table>
        </body></html>
      `;
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (_url: string, init?: { method?: string }) => {
          if (init?.method === 'HEAD') {
            return makeResponse('', {
              status: 200,
              headers: { 'content-length': '4096', etag: '"v1"', 'last-modified': 'Wed, 01 Jan 2026 00:00:00 GMT' },
            });
          }
          return makeResponse(atletikHtml);
        })
      );

      const okRes = await collectHacettepeSksdb();
      expect(okRes.status).toBe('ok');
      const sksdbData = okRes.data as Record<string, any>;
      expect(sksdbData.pages.atletik_ucretleri.tariff_tables.length).toBeGreaterThan(0);

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connection reset')));
      const errRes = await collectHacettepeSksdb();
      expect(errRes.status).toBe('error');
    });
  });
});
