#!/usr/bin/env node
/**
 * Daily AI editorial commentary generator for HÜ-TÜFE.
 *
 * Uses Evren LLM API (`https://evren-llmapi.ssyz.org.tr/v1`, default model: `deepseek-v4.1-flash`)
 * to generate:
 *  1. Daily "Kampüs Fiyat Gündemi" (4 dynamic homepage highlights) with a 1-day cache +
 *     data-fingerprint invalidation.
 *  2. Monthly bulletin executive summaries (`/rapor/YYYY-MM`) for both `student_budget`
 *     and `tuik_2026` profiles — finalized months are generated once and locked forever;
 *     preliminary months refresh daily or when new data / TÜİK confirmation arrives.
 *
 * Hallucination safety:
 *  - Metrics and detail lines are ALWAYS computed deterministically from `indexEngine.ts`.
 *  - Every percentage / puan figure written by the LLM is verified against the exact
 *    computed numbers (rejecting fabricated numbers, raw ₺/TL prices, or markdown).
 *  - Missing API key or API failure exits 0 cleanly without breaking the data pipeline.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  collectAllowedNumbers,
  validateDailyHighlights,
  validateMonthlySummaryPair,
} from './lib/commentary_validator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'data', 'editorial_commentary.json');

const DEFAULT_BASE_URL = 'https://evren-llmapi.ssyz.org.tr/v1';
const DEFAULT_MODEL = 'deepseek-v4.1-flash';

function loadLocalEnvFiles() {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(ROOT_DIR, filename);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

function parseCliArgs(argv) {
  const args = {
    force: false,
    dryRun: false,
    period: null,
    date: new Date().toISOString().slice(0, 10),
    outPath: OUTPUT_PATH,
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--force') args.force = true;
    else if (tok === '--dry-run') args.dryRun = true;
    else if (tok === '--period' && argv[i + 1]) args.period = argv[++i];
    else if (tok === '--date' && argv[i + 1]) args.date = argv[++i];
    else if (tok === '--out' && argv[i + 1]) args.outPath = path.resolve(argv[++i]);
  }
  return args;
}

function sha256Short(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

function readExistingStore(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // ignore corrupt cache and rebuild
  }
  return null;
}

function atomicWriteJson(filePath, data) {
  const tmpPath = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function parseJsonFromLlmContent(content) {
  if (typeof content !== 'string') return null;
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip optional fenced ```json ... ``` blocks if a provider wraps the response
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        return null;
      }
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function parseSseContent(sseText) {
  let content = '';
  for (const rawLine of sseText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const chunk = JSON.parse(data);
      const delta = chunk?.choices?.[0]?.delta;
      if (typeof delta?.content === 'string') {
        content += delta.content;
      }
    } catch {
      // skip non-JSON keepalive lines
    }
  }
  return content;
}

async function callEvrenJson({ apiKey, baseUrl, model, systemPrompt, userPrompt }) {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 360_000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.35,
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });

    const bodyText = await res.text();
    if (!res.ok) {
      throw new Error(`Evren LLM API HTTP ${res.status}: ${bodyText.slice(0, 300)}`);
    }

    const contentType = res.headers.get('content-type') || '';
    let content = '';
    if (contentType.includes('text/event-stream') || bodyText.trimStart().startsWith('data:')) {
      content = parseSseContent(bodyText);
    } else {
      const payload = JSON.parse(bodyText);
      content = payload?.choices?.[0]?.message?.content ?? '';
    }

    const parsed = parseJsonFromLlmContent(content);
    if (!parsed) {
      throw new Error(`Model returned non-JSON content: ${String(content).slice(0, 240)}`);
    }
    return parsed;
  } finally {
    clearTimeout(timeout);
  }
}

function buildDailyFactsPayload(studentReport, tuikReport, todayDate) {
  const latest = studentReport.latestHeadline;
  const groups = studentReport.groups.map((g) => ({
    id: g.id,
    name: g.name,
    shortName: g.shortName,
    weightStudent: g.studentBudgetWeight,
    weightTuik: g.tuik2026NormalizedWeight,
    index: g.latestIndex,
    cumulativeChange: g.cumulativeChange,
    mom: g.latestMoM !== null ? Number(g.latestMoM.toFixed(2)) : null,
    yoy: g.latestYoY !== null ? Number(g.latestYoY.toFixed(2)) : null,
    yoyContribStudent:
      latest.groupYoYContrib[g.id] !== null && latest.groupYoYContrib[g.id] !== undefined
        ? Number(latest.groupYoYContrib[g.id].toFixed(2))
        : null,
  }));

  const subgroups = studentReport.allSubgroups.map((sg) => ({
    id: sg.id,
    groupId: sg.groupId,
    code: sg.code,
    name: sg.shortName,
    fullName: sg.name,
    headlineWeight: sg.headlineWeight,
    mom: sg.latestMoM !== null ? Number(sg.latestMoM.toFixed(2)) : null,
    yoy: sg.latestYoY !== null ? Number(sg.latestYoY.toFixed(2)) : null,
    cumulativeChange: sg.cumulativeChange,
  }));

  const bySubMoMDesc = [...subgroups]
    .filter((s) => s.mom !== null)
    .sort((a, b) => b.mom - a.mom);
  const bySubYoYDesc = [...subgroups]
    .filter((s) => s.yoy !== null)
    .sort((a, b) => b.yoy - a.yoy);

  return {
    todayDate,
    latestPeriod: studentReport.latestPeriod,
    displayMonthCount: studentReport.displayMonthCount,
    headline: {
      studentIndex: studentReport.latestIndex,
      studentCumulative: studentReport.cumulativeChange,
      studentMoM: latest.mom,
      studentYoY: latest.yoy,
      tuikProfileMoM: tuikReport.latestHeadline.mom,
      tuikProfileYoY: tuikReport.latestHeadline.yoy,
      webtufePeriod: studentReport.latestWebTufePeriod,
      webtufeMoM: studentReport.latestWebTufeMoM,
      webtufeYoY: studentReport.latestWebTufeYoY,
      webtufeFoodMoM: studentReport.latestWebTufeFoodMoM,
      webtufeFoodYoY: studentReport.latestWebTufeFoodYoY,
      spreadStudentVsWebTufeYoY:
        latest.yoy !== null && studentReport.latestWebTufeYoY !== null
          ? Number((latest.yoy - studentReport.latestWebTufeYoY).toFixed(2))
          : null,
    },
    groups,
    topRisingSubgroupsMoM: bySubMoMDesc.slice(0, 6),
    topFallingSubgroupsMoM: [...bySubMoMDesc].reverse().slice(0, 5),
    topRisingSubgroupsYoY: bySubYoYDesc.slice(0, 6),
  };
}

function buildDailyAgendaPrompts(facts, previousErrors = null) {
  const systemPrompt = [
    'Sen Hacettepe Öğrenci Fiyat Endeksi (hütüfe) için yazan kıdemli bir ekonomi editörüsün.',
    'Görevin: Verilen gerçek endeks verilerine bakarak ana sayfadaki "Kampüs Fiyat Gündemi" bölümü için tam 4 adet dinamik, haber değeri yüksek Türkçe gündem kartı seçip yazmak.',
    'Kurallar:',
    '1. SADECE geçerli JSON döndür: { "highlights": [ { "id", "groupId", "subgroupId", "metricKind", "kicker", "title" } ] }',
    '2. Tam 4 kart üret ve en az 3 farklı harcama grubunu (`groupId`) kapsa.',
    '3. Seçim dengesi: En çok yükselen 1-2 kalem/grup, o ayın enflasyonunu sürükleyen ana etken ve (varsa) gerileyen veya ayrışan dikkat çekici bir kalemi seç. Sadece ham yüzdesi büyük ama bütçe ağırlığı (`headlineWeight`) çok küçük sembolik alt gruplar yerine öğrenci bütçesinde gerçek ağırlığı ve katkısı olan kalemlere öncelik ver.',
    '4. `groupId` ve `subgroupId` YALNIZCA verilen JSON içindeki gerçek ID değerlerinden seçilebilir. `metricKind` şunlardan biri olmalı: "subgroup_mom", "subgroup_yoy", "group_mom", "group_yoy", "group_cumulative". Eğer `subgroup_*` seçersen o `subgroupId` için ilgili değer null olmamalı.',
    '5. `kicker`: 3-36 karakter arası kısa editoryal etiket (ör. "Ayın En Çok Artanı", "Ulaşım Baskısı", "Aylık Gerileme", "Gıda Sürükleyicisi").',
    '6. `title`: 24-150 karakter arası, tek cümlelik net Türkçe ekonomi başlığı. SADECE verilen verideki gerçek yüzdeleri/puanları kullan; ASLA sayı uydurma, ASLA "₺" veya "TL" yazma, ASLA markdown (** / # / `) kullanma.',
    '7. Sayıları Türkçe yaz (virgül ondalık, yüzde işareti solda: %33,7 veya -%2,9).',
  ].join('\n');

  const userLines = [
    `Bugünün tarihi: ${facts.todayDate} | Son veri dönemi: ${facts.latestPeriod}`,
    'Veri özeti (JSON):',
    JSON.stringify(facts),
  ];

  if (previousErrors && previousErrors.length > 0) {
    userLines.push(
      '',
      'Önceki yanıtın şu doğrulama hataları nedeniyle reddedildi. Lütfen TÜM hataları düzelterek yeniden JSON üret:',
      ...previousErrors.map((e) => `- ${e}`)
    );
  }

  return { systemPrompt, userPrompt: userLines.join('\n') };
}

function buildMonthlyBundlePrompts(studentDetail, tuikDetail, previousErrors = null) {
  const facts = {
    period: studentDetail.period,
    prevPeriod: studentDetail.prevPeriod,
    status: studentDetail.status,
    student_budget: {
      index: studentDetail.index,
      cumulativeChange: studentDetail.cumulativeChange,
      mom: studentDetail.mom,
      yoy: studentDetail.yoy,
      spreadVsWebTufeMoM: studentDetail.spreadVsWebTufeMoM,
      spreadVsWebTufeYoY: studentDetail.spreadVsWebTufeYoY,
      spreadVsTuikMoM: studentDetail.spreadVsTuikMoM,
      spreadVsTuikYoY: studentDetail.spreadVsTuikYoY,
      groups: studentDetail.groups.map((g) => ({
        id: g.id,
        name: g.name,
        mom: g.mom,
        momContrib: g.momContrib,
        yoy: g.yoy,
        yoyContrib: g.yoyContrib,
        cumulativeChange: g.cumulativeChange,
      })),
      topRisingSubgroups: studentDetail.topRisingSubgroups.slice(0, 6).map((s) => ({
        id: s.id,
        groupId: s.groupId,
        name: s.shortName,
        headlineWeight: s.headlineWeight,
        mom: s.mom,
        yoy: s.yoy,
      })),
      topFallingSubgroups: studentDetail.topFallingSubgroups.slice(0, 4).map((s) => ({
        id: s.id,
        groupId: s.groupId,
        name: s.shortName,
        headlineWeight: s.headlineWeight,
        mom: s.mom,
        yoy: s.yoy,
      })),
    },
    tuik_2026: {
      index: tuikDetail.index,
      cumulativeChange: tuikDetail.cumulativeChange,
      mom: tuikDetail.mom,
      yoy: tuikDetail.yoy,
      spreadVsWebTufeMoM: tuikDetail.spreadVsWebTufeMoM,
      spreadVsWebTufeYoY: tuikDetail.spreadVsWebTufeYoY,
      spreadVsTuikMoM: tuikDetail.spreadVsTuikMoM,
      spreadVsTuikYoY: tuikDetail.spreadVsTuikYoY,
      groups: tuikDetail.groups.map((g) => ({
        id: g.id,
        name: g.name,
        mom: g.mom,
        momContrib: g.momContrib,
        yoy: g.yoy,
      })),
    },
    benchmarks: {
      webtufeMoM: studentDetail.webtufeMoM,
      webtufeYoY: studentDetail.webtufeYoY,
      tuikMoM: studentDetail.tuikMoM,
      tuikYoY: studentDetail.tuikYoY,
    },
  };

  const systemPrompt = [
    'Sen Hacettepe Öğrenci Fiyat Endeksi (hütüfe) aylık bülteni için yazan kıdemli bir ekonomi editörüsün.',
    'Görevin: Verilen tek bir ayın kesin rakamlarına dayanarak hem iki ağırlık profili için özet değerlendirme hem de o ayın PDF/web bülteninde yer alacak 4 adet döneme özgü öne çıkan fiyat başlığı (`highlights`) üretmek.',
    'Kurallar:',
    '1. SADECE geçerli JSON döndür: { "student_budget": "...", "tuik_2026": "...", "highlights": [ { "id", "groupId", "subgroupId", "metricKind", "kicker", "title" } ] }',
    '2. `student_budget` ve `tuik_2026`: Her biri 2-3 cümlelik (160-440 karakter) net, analitik Türkçe özet. O ayın aylık/yıllık değişimini, en çok etkileyen grupları, gerileyen önemli kalem varsa onu ve Web TÜFE / TÜİK kıyasını vurgula. `status` === "preliminary" ise TÜİK resmi verisinin henüz açıklanmadığını ve bültenin öncü olduğunu belirt.',
    '3. `highlights`: Tam 4 kart üret ve en az 3 farklı `groupId` kapsa. O aya özel en çok artan 1-2 kalem/grup, ayı sürükleyen ana etken ve (varsa) gerileyen veya ayrışan kalemi seç. Bütçe ağırlığı (`headlineWeight`) çok küçük sembolik alt gruplar yerine öğrenci bütçesine anlamlı katkı yapan kalemlere öncelik ver.',
    '4. `groupId` ve `subgroupId` YALNIZCA verilen JSON içindeki gerçek ID değerlerinden seçilebilir. `metricKind` şunlardan biri olmalı: "subgroup_mom", "subgroup_yoy", "group_mom", "group_yoy", "group_cumulative". `subgroup_*` seçersen ilgili `subgroupId` için o değer null olmamalı.',
    '5. `kicker`: 3-36 karakter kısa etiket; `title`: 24-150 karakter tek cümlelik net başlık.',
    '6. SADECE verilen JSON içindeki gerçek sayıları kullan. ASLA sayı uydurma, ASLA "₺" veya "TL" yazma, ASLA markdown (** / # / `) kullanma. Türkçe sayı formatı kullan (%2,45 veya -%1,10).',
  ].join('\n');

  const userLines = [
    `Rapor dönemi: ${studentDetail.period} (önceki ay: ${studentDetail.prevPeriod})`,
    'Veri (JSON):',
    JSON.stringify(facts),
  ];

  if (previousErrors && previousErrors.length > 0) {
    userLines.push(
      '',
      'Önceki yanıtın şu doğrulama hataları nedeniyle reddedildi. Lütfen TÜM hataları düzelterek yeniden JSON üret:',
      ...previousErrors.map((e) => `- ${e}`)
    );
  }

  return { facts, systemPrompt, userPrompt: userLines.join('\n') };
}

async function generateWithRetry({ callFn, validateFn, buildPromptsFn, label }) {
  let lastErrors = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { systemPrompt, userPrompt } = buildPromptsFn(lastErrors);
    const raw = await callFn({ systemPrompt, userPrompt });
    const check = validateFn(raw);
    if (check.ok) {
      return check;
    }
    lastErrors = check.errors;
    console.warn(
      `[generate_commentary] ${label} attempt ${attempt} failed validation: ${lastErrors.join('; ')}`
    );
  }
  return { ok: false, errors: lastErrors ?? ['unknown validation failure'] };
}

async function main() {
  loadLocalEnvFiles();
  const args = parseCliArgs(process.argv.slice(2));
  const apiKey = (process.env.EVREN_API_KEY || process.env.LLM_API_KEY || '').trim();
  const baseUrl = (
    process.env.EVREN_BASE_URL ||
    process.env.LLM_BASE_URL ||
    DEFAULT_BASE_URL
  ).trim();
  const model = (process.env.EVREN_MODEL || process.env.LLM_MODEL || DEFAULT_MODEL).trim();

  if (!apiKey) {
    console.log(
      '[generate_commentary] EVREN_API_KEY ayarlı değil; mevcut önbellek/deterministik metinler korunuyor.'
    );
    return;
  }

  const viteServer = await createServer({
    root: ROOT_DIR,
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    logLevel: 'error',
  });

  try {
    const engine = await viteServer.ssrLoadModule('/src/data/indexEngine.ts');
    const monthlyMod = await viteServer.ssrLoadModule('/src/data/monthlyReport.ts');

    const studentReport = engine.computeIndexReport('student_budget');
    const tuikReport = engine.computeIndexReport('tuik_2026');
    const monthlyList = monthlyMod.listMonthlyReports(studentReport);

    const existing = readExistingStore(args.outPath) ?? {
      schema_version: 1,
      provider: 'evren',
      model,
      daily_agenda: {
        date: null,
        period: null,
        data_fingerprint: null,
        generated_at_utc: null,
        highlights: [],
      },
      monthly_summaries: {},
    };

    const nextStore = {
      schema_version: 1,
      provider: 'evren',
      model,
      daily_agenda: { ...(existing.daily_agenda ?? {}) },
      monthly_summaries: { ...(existing.monthly_summaries ?? {}) },
    };

    let didChange = false;
    const nowUtc = new Date().toISOString();
    const tasks = [];

    // 1. Daily "Kampüs Fiyat Gündemi" (1-day cache + data fingerprint invalidation)
    if (!args.period) {
      const dailyFacts = buildDailyFactsPayload(studentReport, tuikReport, args.date);
      const dailyFingerprint = sha256Short({
        period: dailyFacts.latestPeriod,
        headline: dailyFacts.headline,
        groups: dailyFacts.groups,
        topMoM: dailyFacts.topRisingSubgroupsMoM,
        botMoM: dailyFacts.topFallingSubgroupsMoM,
      });

      const dailyCacheHit =
        !args.force &&
        nextStore.daily_agenda?.date === args.date &&
        nextStore.daily_agenda?.data_fingerprint === dailyFingerprint &&
        Array.isArray(nextStore.daily_agenda?.highlights) &&
        nextStore.daily_agenda.highlights.length === 4;

      if (dailyCacheHit) {
        console.log(
          `[generate_commentary] daily_agenda önbellekten geçerli (${args.date}, fp=${dailyFingerprint}).`
        );
      } else {
        tasks.push(async () => {
          console.log(
            `[generate_commentary] daily_agenda üretiliyor (${model}, tarih=${args.date}, dönem=${studentReport.latestPeriod})...`
          );
          const subgroupToGroup = new Map(studentReport.allSubgroups.map((sg) => [sg.id, sg.groupId]));
          const subgroupMetrics = new Map(
            studentReport.allSubgroups.map((sg) => [
              sg.id,
              { mom: sg.latestMoM, yoy: sg.latestYoY },
            ])
          );
          const allowedDailyNumbers = collectAllowedNumbers(dailyFacts);

          try {
            const res = await generateWithRetry({
              label: 'daily_agenda',
              callFn: (prompts) =>
                callEvrenJson({ apiKey, baseUrl, model, ...prompts }),
              buildPromptsFn: (errs) => buildDailyAgendaPrompts(dailyFacts, errs),
              validateFn: (raw) =>
                validateDailyHighlights(raw?.highlights, {
                  subgroupToGroup,
                  subgroupMetrics,
                  allowedNumbers: allowedDailyNumbers,
                }),
            });

            if (res.ok) {
              nextStore.daily_agenda = {
                date: args.date,
                period: studentReport.latestPeriod,
                data_fingerprint: dailyFingerprint,
                generated_at_utc: nowUtc,
                highlights: res.highlights,
              };
              didChange = true;
              if (!args.dryRun) {
                atomicWriteJson(args.outPath, nextStore);
              }
              console.log(
                `[generate_commentary] daily_agenda güncellendi (${res.highlights.length} başlık).`
              );
            } else {
              console.warn(
                `[generate_commentary] daily_agenda doğrulamadan geçemedi; önceki kayıt/fallback korunuyor.`
              );
            }
          } catch (err) {
            console.warn(
              `[generate_commentary] daily_agenda üretilirken hata (atlandı): ${
                err instanceof Error ? err.message : String(err)
              }`
            );
          }
        });
      }
    }

    // 2. Monthly bulletin summaries (finalized months locked permanently; preliminary refreshes daily)
    for (const item of monthlyList) {
      const period = item.period;
      if (args.period && period !== args.period) continue;
      const studentDetail = monthlyMod.buildMonthlyReport(studentReport, period);
      const tuikDetail = monthlyMod.buildMonthlyReport(tuikReport, period);
      if (!studentDetail || !tuikDetail) continue;

      const periodFingerprint = sha256Short({
        period,
        status: studentDetail.status,
        sMom: studentDetail.mom,
        sYoy: studentDetail.yoy,
        tMom: tuikDetail.mom,
        tYoy: tuikDetail.yoy,
        wtMom: studentDetail.webtufeMoM,
        tuikMom: studentDetail.tuikMoM,
      });

      const prevEntry = nextStore.monthly_summaries[period];
      const hasCompleteEntry =
        typeof prevEntry?.student_budget === 'string' &&
        prevEntry.student_budget.length >= 80 &&
        typeof prevEntry?.tuik_2026 === 'string' &&
        prevEntry.tuik_2026.length >= 80 &&
        Array.isArray(prevEntry?.highlights) &&
        prevEntry.highlights.length === 4;

      const isLockedFinalized =
        !args.force &&
        hasCompleteEntry &&
        prevEntry?.status === 'finalized' &&
        studentDetail.status === 'finalized';

      const isFreshPreliminary =
        !args.force &&
        hasCompleteEntry &&
        prevEntry?.status === studentDetail.status &&
        prevEntry?.date === args.date &&
        prevEntry?.data_fingerprint === periodFingerprint;

      if (isLockedFinalized || isFreshPreliminary) {
        console.log(
          `[generate_commentary] monthly_summaries[${period}] önbellekten geçerli (${prevEntry.status}).`
        );
        continue;
      }

      tasks.push(async () => {
        console.log(
          `[generate_commentary] monthly_summaries[${period}] üretiliyor (${model}, durum=${studentDetail.status})...`
        );
        const { facts } = buildMonthlyBundlePrompts(studentDetail, tuikDetail, null);
        const allowedMonthNumbers = collectAllowedNumbers(facts);
        const periodSubgroupToGroup = new Map(
          studentDetail.subgroups.map((sg) => [sg.id, sg.groupId])
        );
        const periodSubgroupMetrics = new Map(
          studentDetail.subgroups.map((sg) => [sg.id, { mom: sg.mom, yoy: sg.yoy }])
        );

        try {
          const res = await generateWithRetry({
            label: `monthly_${period}`,
            callFn: (prompts) =>
              callEvrenJson({ apiKey, baseUrl, model, ...prompts }),
            buildPromptsFn: (errs) => {
              const built = buildMonthlyBundlePrompts(studentDetail, tuikDetail, errs);
              return { systemPrompt: built.systemPrompt, userPrompt: built.userPrompt };
            },
            validateFn: (raw) => {
              const pairCheck = validateMonthlySummaryPair(raw, allowedMonthNumbers);
              const hlCheck = validateDailyHighlights(raw?.highlights, {
                subgroupToGroup: periodSubgroupToGroup,
                subgroupMetrics: periodSubgroupMetrics,
                allowedNumbers: allowedMonthNumbers,
              });
              if (pairCheck.ok && hlCheck.ok) {
                return {
                  ok: true,
                  summaries: pairCheck.summaries,
                  highlights: hlCheck.highlights,
                };
              }
              return {
                ok: false,
                errors: [
                  ...(pairCheck.ok ? [] : pairCheck.errors),
                  ...(hlCheck.ok ? [] : hlCheck.errors),
                ],
              };
            },
          });

          if (res.ok) {
            nextStore.monthly_summaries[period] = {
              period,
              status: studentDetail.status,
              date: args.date,
              data_fingerprint: periodFingerprint,
              generated_at_utc: nowUtc,
              student_budget: res.summaries.student_budget,
              tuik_2026: res.summaries.tuik_2026,
              highlights: res.highlights,
            };
            didChange = true;
            if (!args.dryRun) {
              atomicWriteJson(args.outPath, nextStore);
            }
            console.log(
              `[generate_commentary] monthly_summaries[${period}] güncellendi (özet + ${res.highlights.length} başlık).`
            );
          } else {
            console.warn(
              `[generate_commentary] monthly_summaries[${period}] doğrulamadan geçemedi; fallback korunuyor.`
            );
          }
        } catch (err) {
          console.warn(
            `[generate_commentary] monthly_summaries[${period}] üretilirken hata (atlandı): ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      });
    }

    if (tasks.length > 0) {
      await Promise.all(tasks.map((fn) => fn()));
    }

    if (didChange) {
      if (args.dryRun) {
        console.log('[generate_commentary] --dry-run etkin; dosyaya yazılmadı:');
        console.log(JSON.stringify(nextStore, null, 2));
      } else {
        atomicWriteJson(args.outPath, nextStore);
        console.log(`[generate_commentary] Kaydedildi: ${path.relative(ROOT_DIR, args.outPath)}`);
      }
    } else {
      console.log('[generate_commentary] Değişiklik yok.');
    }
  } catch (err) {
    // Never break the autonomous daily price pipeline if Evren LLM API is temporarily unavailable
    console.warn(
      `[generate_commentary] Uyarı (pipeline engellenmedi): ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    await viteServer.close();
  }
}

main();
