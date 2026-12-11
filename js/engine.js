import { mapOrgName } from '../data/regions.js?v=20261211b';
import { WORLDS_DATA } from '../data/worlds.js?v=20261211b';
import { MSI_DATA } from '../data/msi.js?v=20261211b';
import { FST_DATA } from '../data/fst.js?v=20261211b';
import { EWC_DATA } from '../data/ewc.js?v=20261211b';
import { PLAYERS_DB } from '../data/players_db.js';
import { PLAYERS_DB_LCK } from '../data/players_db_lck.js';
import { PLAYERS_DB_NA } from '../data/players_db_na.js';
import { PLAYERS_DB_LEC } from '../data/players_db_lec.js';
import { PLAYERS_DB_LPL } from '../data/players_db_lpl.js';
import { PLAYERS_DB_APAC } from '../data/players_db_apac.js';
import { PLAYERS_DB_VCS } from '../data/players_db_vcs.js';
import { PLAYERS_DB_LLA } from '../data/players_db_lla.js';
import { PLAYERS_DB_LJL } from '../data/players_db_ljl.js';
import { PLAYERS_DB_TCL } from '../data/players_db_tcl.js';
import { PLAYERS_DB_LCL } from '../data/players_db_lcl.js';
import { PLAYERS_DB_OCE } from '../data/players_db_oce.js';
import { PLAYERS_DB_WORLDS } from '../data/players_db_worlds.js';
import { PLAYERS_DB_MSI } from '../data/players_db_msi.js';
import { PLAYERS_DB_EWC } from '../data/players_db_ewc.js';
import { PLAYERS_DB_FST } from '../data/players_db_fst.js';

const PLAYERS_DB_BY_REGION = {
  BR: PLAYERS_DB,
  KR: PLAYERS_DB_LCK,
  NA: PLAYERS_DB_NA,
  EMEA: PLAYERS_DB_LEC,
  CN: PLAYERS_DB_LPL,
  APAC: PLAYERS_DB_APAC,
  VCS: PLAYERS_DB_VCS,
  LLA: PLAYERS_DB_LLA,
  LJL: PLAYERS_DB_LJL,
  TCL: PLAYERS_DB_TCL,
  LCL: PLAYERS_DB_LCL,
  OCE: PLAYERS_DB_OCE,
  WORLDS: PLAYERS_DB_WORLDS,
  MSI: PLAYERS_DB_MSI,
  EWC: PLAYERS_DB_EWC,
  FST: PLAYERS_DB_FST,
};

const DEFAULT_INT_WEIGHTS = {
  decayRate: 0.65,
  microBonusPct: 0.03,
  worldsMax: 1000,
  msiMax: 550,
  fstMax: 250,
  ewcMax: 200,
  regionalAnnualMax: 500,
};

const ALL_INTL_DATASETS = [
  { kind: 'WORLDS', data: WORLDS_DATA },
  { kind: 'MSI', data: MSI_DATA },
  { kind: 'FST', data: FST_DATA },
  { kind: 'EWC', data: EWC_DATA },
];

/**
 * Era-adjusted P_max redistribution:
 * Preserves exact proportional ratios (Worlds : MSI : FST : EWC) across eras:
 * 2012-2014 & 2020 = 100% Worlds (2000); 2015-2023 = Worlds(1290)+MSI(710);
 * 2024 = Worlds(1143)+MSI(629)+EWC(228); 2025-2026 = 1000/550/250/200.
 */
export function computeEraPMax(kindsInYear, weights = DEFAULT_INT_WEIGHTS, eraAdjust = true) {
  const baseMap = {
    WORLDS: weights.worldsMax ?? 1000,
    MSI: weights.msiMax ?? 550,
    FST: weights.fstMax ?? 250,
    EWC: weights.ewcMax ?? 200,
  };
  if (!eraAdjust) return baseMap;
  const totalTarget = baseMap.WORLDS + baseMap.MSI + baseMap.FST + baseMap.EWC;
  const ordered = ['WORLDS', 'MSI', 'FST', 'EWC'].filter((k) => kindsInYear.has(k));
  const denom = ordered.reduce((s, k) => s + baseMap[k], 0);
  if (denom <= 0 || totalTarget <= 0) return baseMap;
  const out = { ...baseMap };
  let running = 0;
  for (let i = 0; i < ordered.length; i++) {
    const k = ordered[i];
    if (i === ordered.length - 1) {
      out[k] = Math.max(0, totalTarget - running);
    } else {
      const val = Math.round((totalTarget * baseMap[k]) / denom);
      out[k] = val;
      running += val;
    }
  }
  return out;
}

/**
 * Stage 1 — 3-Layer Exponential Decay Formula for International Tournaments:
 *   Layer 1: P(k) = P_max(era) * decayRate^k
 *   Layer 2: Official campaign tier k (Swiss 2-3/1-3/0-3, Groups 3rd/4th, MSI 3rd vs 4th k=2.5, FST floor k=4, Play-In)
 *   Layer 3: Deterministic official placement micro-tiebreaker (<= microBonusPct * P_max, never overtakes higher tier)
 */
export function computeInternationalEventScores(ev, pMax, decayRate = 0.65, microBonusPct = 0.03) {
  const placements = ev.placements || [];
  const byK = new Map();
  for (const p of placements) {
    if (!byK.has(p.k)) byK.set(p.k, []);
    byK.get(p.k).push(p);
  }
  const sortedKs = [...byK.keys()].sort((a, b) => a - b);
  const baseByK = new Map();
  for (const k of sortedKs) {
    baseByK.set(k, Math.round(pMax * Math.pow(decayRate, k) * 10) / 10);
  }
  const result = [];
  for (let ki = 0; ki < sortedKs.length; ki++) {
    const k = sortedKs[ki];
    const basePts = baseByK.get(k);
    const group = byK.get(k);
    const distinctRanks = [...new Set(group.map((g) => g.rankStart))].sort((a, b) => a - b);
    let maxBonus = pMax * microBonusPct;
    if (ki > 0) {
      const prevBase = baseByK.get(sortedKs[ki - 1]);
      const gap = Math.max(0, prevBase - basePts);
      maxBonus = Math.min(maxBonus, gap * 0.25);
    }
    const rBest = distinctRanks[0];
    const rWorst = distinctRanks[distinctRanks.length - 1];
    for (const p of group) {
      let microBonus = 0;
      if (rWorst > rBest && maxBonus > 0) {
        microBonus = Math.round(maxBonus * ((rWorst - p.rankStart) / (rWorst - rBest)) * 10) / 10;
      }
      result.push({ ...p, basePts, microBonus, pts: Math.round((basePts + microBonus) * 10) / 10 });
    }
  }
  return result;
}

/**
 * Stage 2 — UEFA Average-Per-Slot Regional Coefficient (CR) & Normalized Multiplier (M_R in [0, 1])
 */
export function computeRegionalMultipliers(config = DEFAULT_CONFIG) {
  const w = { ...DEFAULT_INT_WEIGHTS, ...config.weights };
  const decayRate = w.decayRate ?? 0.65;
  const microPct = w.microBonusPct ?? 0.03;
  const eraAdjust = config.eraAdjust !== false;

  const eventsByYear = new Map();
  for (const { kind, data } of ALL_INTL_DATASETS) {
    for (const ev of data?.events || []) {
      if (!eventsByYear.has(ev.year)) eventsByYear.set(ev.year, []);
      eventsByYear.get(ev.year).push({ kind, ev });
    }
  }

  const years = [...eventsByYear.keys()].sort((a, b) => a - b);
  const byYear = {};

  for (const yr of years) {
    const list = eventsByYear.get(yr);
    const kindsSet = new Set(list.map((x) => x.kind));
    const eraPMax = computeEraPMax(kindsSet, w, eraAdjust);

    const regTourneyPts = new Map();
    for (const { kind, ev } of list) {
      const scored = computeInternationalEventScores(ev, eraPMax[kind], decayRate, microPct);
      for (const row of scored) {
        const rid = row.regionId;
        if (!rid) continue;
        if (!regTourneyPts.has(rid)) regTourneyPts.set(rid, {});
        const tmap = regTourneyPts.get(rid);
        if (!tmap[kind]) tmap[kind] = [];
        tmap[kind].push(row.pts);
      }
    }

    const regions = {};
    let topCR = 0;
    for (const [rid, tmap] of regTourneyPts.entries()) {
      const avgs = {};
      const counts = {};
      let cr = 0;
      for (const [kind, arr] of Object.entries(tmap)) {
        const avg = Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10;
        avgs[kind] = avg;
        counts[kind] = arr.length;
        cr += avg;
      }
      cr = Math.round(cr * 10) / 10;
      if (cr > topCR) topCR = cr;
      regions[rid] = { regionId: rid, cr, mr: 0, mr2: 0, avgs, counts, isProvisional: false };
    }

    const ranked = Object.values(regions).sort((a, b) => b.cr - a.cr);
    for (const r of ranked) {
      r.mr = topCR > 0 ? Math.round((r.cr / topCR) * 10000) / 10000 : 0;
      r.mr2 = topCR > 0 ? Math.round((r.cr / topCR) * 100) / 100 : 0;
    }

    byYear[yr] = { year: yr, eraPMax, topCR, regions, ranked };
  }

  const mapHistoricalRegion = (regionId, year) => {
    if (year === 2025 && (regionId === 'NA' || regionId === 'BR')) return 'LTA';
    if (year >= 2025 && (regionId === 'VCS' || regionId === 'LJL' || regionId === 'OCE')) return 'APAC';
    if (year === 2024 && (regionId === 'LJL' || regionId === 'OCE')) return 'APAC';
    if (year === 2023 && regionId === 'OCE') return 'APAC';
    if (year === 2017 && regionId === 'VCS') return 'APAC';
    return regionId;
  };

  const lookupMR = (regionId, year) => {
    const histId = mapHistoricalRegion(regionId, year);
    const direct = byYear[year]?.regions?.[histId];
    if (direct) return { mr: direct.mr, cr: direct.cr, resolvedRegion: histId, isProvisional: false };
    for (let y = year - 1; y >= 2012; y--) {
      const prev = byYear[y]?.regions?.[mapHistoricalRegion(regionId, y)];
      if (prev) return { mr: prev.mr, cr: prev.cr, resolvedRegion: histId, isProvisional: true };
    }
    for (let y = year + 1; y <= 2026; y++) {
      const next = byYear[y]?.regions?.[mapHistoricalRegion(regionId, y)];
      if (next) return { mr: next.mr, cr: next.cr, resolvedRegion: histId, isProvisional: true };
    }
    return { mr: 0.14, cr: 0, resolvedRegion: histId, isProvisional: true };
  };

  return { years, byYear, lookupMR };
}

function intKindFromStep(intType, k) {
  if (intType === 'WORLDS') {
    if (k === 0) return 'WT';
    if (k === 1) return 'WV';
    if (k === 2) return 'WSF';
    if (k === 3) return 'WQF';
    if (k <= 6) return 'WM';
    return 'WPI';
  }
  if (intType === 'MSI') {
    if (k === 0) return 'MT';
    if (k === 1) return 'MV';
    if (k <= 2.5) return 'MSF';
    if (k <= 4) return 'MR';
    return 'MPI';
  }
  if (intType === 'EWC') {
    if (k === 0) return 'ET';
    if (k === 1) return 'EV';
    if (k === 2) return 'ESF';
    return 'ER';
  }
  if (intType === 'FST') {
    if (k === 0) return 'FT';
    if (k === 1) return 'FV';
    if (k === 2) return 'FSF';
    return 'FR';
  }
  return 'PO';
}

export const DEFAULT_CONFIG = {
  weights: {
    title: 5,
    vice: 3,
    playoffs: 1,
    reg1: 2,
    reg2: 1,
    winRateBonusMax: 0,
    ...DEFAULT_INT_WEIGHTS,
  },
  yearMin: 2012,
  yearMax: 2026,
  orgMode: 'standard', // 'standard' | 'strict' | 'lineage'
  subMode: 'allPlayed', // 'allPlayed' | 'strict5'
  include2014Split1Reg: true,
  includeWorldsInGlobal: true,
  includeMSIInGlobal: true,
  includeEWCInGlobal: true,
  includeFSTInGlobal: true,
  includeRegionalInGlobal: true,
  includeWorldsInRegional: true,
  includeMSIInRegional: false,
  includeFSTInRegional: false,
  includeEWCInRegional: false,
  eraAdjust: true,
  useWeightedRegionalInGlobal: true,
  filterIntlByRegionId: null,
};

export const PRESETS = {
  official: {
    label: 'Exponencial Unificado 80/20 (Padrão)',
    config: {
      weights: { title: 5, vice: 3, playoffs: 1, reg1: 2, reg2: 1, winRateBonusMax: 0, ...DEFAULT_INT_WEIGHTS },
      yearMin: 2012,
      yearMax: 2026,
      orgMode: 'standard',
      subMode: 'allPlayed',
      include2014Split1Reg: true,
      includeRegionalInGlobal: true,
      eraAdjust: true,
      useWeightedRegionalInGlobal: true,
    },
  },
  intlOnly: {
    label: 'Apenas Internacionais (2.000 pts/ano)',
    config: {
      weights: { title: 5, vice: 3, playoffs: 1, reg1: 2, reg2: 1, winRateBonusMax: 0, ...DEFAULT_INT_WEIGHTS },
      yearMin: 2012,
      yearMax: 2026,
      orgMode: 'standard',
      subMode: 'allPlayed',
      include2014Split1Reg: true,
      includeRegionalInGlobal: false,
      eraAdjust: true,
      useWeightedRegionalInGlobal: true,
    },
  },
  classicRegional: {
    label: 'Clássico Regional (5 / 3 / 1 / 2 / 1)',
    config: {
      weights: { title: 5, vice: 3, playoffs: 1, reg1: 2, reg2: 1, winRateBonusMax: 0, ...DEFAULT_INT_WEIGHTS },
      yearMin: 2012,
      yearMax: 2026,
      orgMode: 'standard',
      subMode: 'allPlayed',
      include2014Split1Reg: true,
      includeRegionalInGlobal: true,
      eraAdjust: true,
      useWeightedRegionalInGlobal: false,
    },
  },
  titlesHeavy: {
    label: 'Peso Títulos (10 / 3 / 1 / 1 / 0)',
    config: {
      weights: { title: 10, vice: 3, playoffs: 1, reg1: 1, reg2: 0, winRateBonusMax: 0 },
      yearMin: 2012,
      yearMax: 2026,
      orgMode: 'standard',
      subMode: 'allPlayed',
      include2014Split1Reg: true,
    },
  },
  winRateMod: {
    label: 'Modulado por Win Rate (+Bônus WR)',
    config: {
      weights: { title: 5, vice: 3, playoffs: 1, reg1: 2, reg2: 1, winRateBonusMax: 15 },
      yearMin: 2012,
      yearMax: 2026,
      orgMode: 'standard',
      subMode: 'allPlayed',
      include2014Split1Reg: true,
    },
  },
  franchiseEra: {
    label: 'Era Franquias + LTA/Retorno (2021–2026)',
    config: {
      weights: { title: 5, vice: 3, playoffs: 1, reg1: 2, reg2: 1, winRateBonusMax: 0 },
      yearMin: 2021,
      yearMax: 2026,
      orgMode: 'standard',
      subMode: 'allPlayed',
      include2014Split1Reg: true,
    },
  },
  classicEra: {
    label: 'Era Clássica (2012–2020)',
    config: {
      weights: { title: 5, vice: 3, playoffs: 1, reg1: 2, reg2: 1, winRateBonusMax: 0 },
      yearMin: 2012,
      yearMax: 2020,
      orgMode: 'standard',
      subMode: 'allPlayed',
      include2014Split1Reg: true,
    },
  },
};

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Computes full organization rankings, player rankings, active time (splits/games/years),
 * Pontos/Tempo efficiency scores, audit events, and cumulative timelines.
 */
export function computeAnalytics(datasets, config = DEFAULT_CONFIG) {
  const w = { ...DEFAULT_INT_WEIGHTS, ...config.weights };
  const isWorldsOnly = datasets.length === 1 && datasets[0]?.regionId === 'WORLDS';
  const isMSIOnly = datasets.length === 1 && datasets[0]?.regionId === 'MSI';
  const isEWCOnly = datasets.length === 1 && datasets[0]?.regionId === 'EWC';
  const isFSTOnly = datasets.length === 1 && datasets[0]?.regionId === 'FST';
  const hasWorlds = datasets.some((d) => d?.regionId === 'WORLDS');
  const filterRid = config.filterIntlByRegionId || null;
  const isGlobalWeighted = config.useWeightedRegionalInGlobal !== false;
  const allowedIntlCodesByPlayer = new Map();

  const matchesRegionalFilter = (placement) => {
    if (!filterRid) return true;
    if (filterRid === 'APAC') return placement.homeRegionId === 'APAC' || placement.regionId === 'APAC';
    return placement.homeRegionId === filterRid;
  };

  // Stage 1 + Stage 2: Authoritative 2012–2026 CR & M_R matrix
  const regionalMultipliers = computeRegionalMultipliers(config);

  // Pre-count domestic splits per (regionId, year) for Stage 3 split ceiling (500 / N_splits)
  const splitsPerRegYear = new Map();
  for (const ds of datasets) {
    if (!ds || ds.isInternational) continue;
    const rid = ds.regionId || 'BR';
    for (const ev of ds.events || []) {
      const key = `${rid}|${ev.year}`;
      splitsPerRegYear.set(key, (splitsPerRegYear.get(key) || 0) + 1);
    }
  }

  const orgStats = new Map();
  const playerStats = new Map();
  const filteredEvents = [];

  const getOrg = (orgName, regionId) => {
    const key = orgName;
    if (!orgStats.has(key)) {
      orgStats.set(key, {
        id: key,
        name: orgName,
        regionId,
        regions: new Set([regionId]),
        pts: 0,
        basePts: 0,
        regPts: 0,
        worldsPts: 0,
        msiPts: 0,
        ewcPts: 0,
        fstPts: 0,
        wrBonus: 0,
        T: 0,
        V: 0,
        PO: 0,
        R1: 0,
        R2: 0,
        WT: 0, WV: 0, WSF: 0, WQF: 0, WM: 0, WPI: 0,
        MT: 0, MV: 0, MSF: 0, MR: 0, MPI: 0,
        ET: 0, EV: 0, ESF: 0, ER: 0,
        FT: 0, FV: 0, FSF: 0, FR: 0,
        intPtsByKind: {},
        regPtsByKind: { T: 0, V: 0, PO: 0 },
        totalPO: 0,
        regWins: 0,
        regLosses: 0,
        poWins: 0,
        poLosses: 0,
        gamesPlayed: 0,
        winRate: null,
        poWinRate: null,
        activeSplitSet: new Set(),
        activeYearSet: new Set(),
        activeSplits: 0,
        activeYears: 0,
        firstYear: null,
        lastYear: null,
        ptsPerSplit: 0,
        ptsPerYear: 0,
        splits: [],
        timeline: [],
      });
    } else {
      orgStats.get(key).regions.add(regionId);
    }
    return orgStats.get(key);
  };

  const getPlayer = (pid, meta, regionId) => {
    if (!playerStats.has(pid)) {
      playerStats.set(pid, {
        id: pid,
        name: meta?.name || pid,
        country: meta?.country || '',
        role: meta?.role || '',
        regions: new Set([regionId]),
        pts: 0,
        basePts: 0,
        regPts: 0,
        worldsPts: 0,
        msiPts: 0,
        ewcPts: 0,
        fstPts: 0,
        wrBonus: 0,
        T: 0,
        V: 0,
        PO: 0,
        R1: 0,
        R2: 0,
        WT: 0, WV: 0, WSF: 0, WQF: 0, WM: 0, WPI: 0,
        MT: 0, MV: 0, MSF: 0, MR: 0, MPI: 0,
        ET: 0, EV: 0, ESF: 0, ER: 0,
        FT: 0, FV: 0, FSF: 0, FR: 0,
        intPtsByKind: {},
        regPtsByKind: { T: 0, V: 0, PO: 0 },
        totalPO: 0,
        realGames: 0,
        realWins: 0,
        realLosses: 0,
        gamesPlayed: 0,
        winRate: null,
        activeSplitSet: new Set(),
        activeYearSet: new Set(),
        activeSplits: 0,
        activeYears: 0,
        firstYear: null,
        lastYear: null,
        ptsPerSplit: 0,
        ptsPerYear: 0,
        teams: [],
        splits: [],
        timeline: [],
      });
    } else {
      playerStats.get(pid).regions.add(regionId);
    }
    return playerStats.get(pid);
  };

  const allEvents = [];
  for (const ds of datasets) {
    if (!ds || !ds.events) continue;
    for (const ev of ds.events) {
      if (ev.year < config.yearMin || ev.year > config.yearMax) continue;
      allEvents.push({ ev, ds });
    }
  }
  allEvents.sort((a, b) => a.ev.year - b.ev.year || a.ev.code.localeCompare(b.ev.code));

  const timelineCodes = [];

  for (const { ev, ds } of allEvents) {
    const regionId = ds.regionId || 'BR';
    const isIntlEv = !!(ev.isWorlds || ev.isMSI || ev.isEWC || ev.isFST);

    // Pre-compute Stage 1 international scores on full tournament BEFORE any regional filter
    let intScoredRows = null;
    let allowedIntlTeams = null;
    let allowedIntlPlayers = null;
    if (isIntlEv) {
      const intType = ev.isWorlds ? 'WORLDS' : ev.isMSI ? 'MSI' : ev.isEWC ? 'EWC' : 'FST';
      const yrEraMap = regionalMultipliers.byYear[ev.year]?.eraPMax;
      const pMax = yrEraMap ? yrEraMap[intType] : (ev.isWorlds ? w.worldsMax : ev.isMSI ? w.msiMax : ev.isEWC ? w.ewcMax : w.fstMax);
      const fullScored = computeInternationalEventScores(ev, pMax, w.decayRate ?? 0.65, w.microBonusPct ?? 0.03);
      intScoredRows = filterRid ? fullScored.filter(matchesRegionalFilter) : fullScored;
      if (filterRid) {
        if (intScoredRows.length === 0) continue;
        allowedIntlTeams = new Set(intScoredRows.map((r) => r.team));
        allowedIntlPlayers = new Set();
        for (const tm of allowedIntlTeams) {
          for (const pid of ev.mainRosters?.[tm]?.allPlayed || []) {
            allowedIntlPlayers.add(pid);
            if (!allowedIntlCodesByPlayer.has(pid)) allowedIntlCodesByPlayer.set(pid, new Set());
            allowedIntlCodesByPlayer.get(pid).add(ev.code);
          }
        }
      }
    }

    const labelCode = datasets.length > 1 ? `${regionId} ${ev.code}` : ev.code;
    timelineCodes.push(labelCode);
    filteredEvents.push({ ...ev, regionId, labelCode });

    const useReg = ev.hasRegular && (config.include2014Split1Reg || ev.code !== '2014-1');

    // 1. Register active splits & W/L records for ALL organizations in this split
    const allSplitTeams = allowedIntlTeams || new Set(ev.allTeams || Object.keys(ev.teamRecords || {}));
    for (const rawTeam of allSplitTeams) {
      const orgName = mapOrgName(rawTeam, config.orgMode);
      const o = getOrg(orgName, regionId);
      o.activeSplitSet.add(labelCode);
      o.activeYearSet.add(ev.year);
      if (o.firstYear === null || ev.year < o.firstYear) o.firstYear = ev.year;
      if (o.lastYear === null || ev.year > o.lastYear) o.lastYear = ev.year;
      const rec = ev.teamRecords?.[rawTeam];
      if (rec) {
        o.regWins += rec.rw || 0;
        o.regLosses += rec.rl || 0;
        o.poWins += rec.pw || 0;
        o.poLosses += rec.pl || 0;
      }
    }

    // 2. Register active splits & real game W/L for ALL players in this split
    if (ev.playerActivity) {
      for (const [pid, act] of Object.entries(ev.playerActivity)) {
        if (allowedIntlPlayers && !allowedIntlPlayers.has(pid)) continue;
        const pObj = getPlayer(pid, ds.players?.[pid], regionId);
        pObj.activeSplitSet.add(labelCode);
        pObj.activeYearSet.add(ev.year);
        if (pObj.firstYear === null || ev.year < pObj.firstYear) pObj.firstYear = ev.year;
        if (pObj.lastYear === null || ev.year > pObj.lastYear) pObj.lastYear = ev.year;
        pObj.realGames += act.g || 0;
        pObj.realWins += act.w || 0;
        pObj.realLosses += act.l || 0;
      }
    }

    // 3. Organization split scoring
    const orgSplitAccum = new Map();
    const addOrgSplit = (rawTeam, kind, pts, intType = null) => {
      const orgName = mapOrgName(rawTeam, config.orgMode);
      const o = getOrg(orgName, regionId);
      o.activeSplitSet.add(labelCode);
      o.activeYearSet.add(ev.year);
      if (o.firstYear === null || ev.year < o.firstYear) o.firstYear = ev.year;
      if (o.lastYear === null || ev.year > o.lastYear) o.lastYear = ev.year;
      o.basePts += pts;
      o[kind] = (o[kind] || 0) + 1;
      if (intType) {
        o.intPtsByKind[kind] = (o.intPtsByKind[kind] || 0) + pts;
      }
      if (intType === 'WORLDS') {
        o.worldsPts += pts;
        if (kind === 'WT' || kind === 'WV' || kind === 'WSF' || kind === 'WQF') o.totalPO += 1;
        if (isWorldsOnly) {
          if (kind === 'WT') o.T += 1;
          else if (kind === 'WV') o.V += 1;
          else if (kind === 'WSF' || kind === 'WQF') o.PO += 1;
        }
      } else if (intType === 'MSI') {
        o.msiPts += pts;
        if (kind === 'MT' || kind === 'MV' || kind === 'MSF') o.totalPO += 1;
        if (isMSIOnly) {
          if (kind === 'MT') o.T += 1;
          else if (kind === 'MV') o.V += 1;
          else if (kind === 'MSF') o.PO += 1;
        }
      } else if (intType === 'EWC') {
        o.ewcPts += pts;
        if (kind === 'ET' || kind === 'EV' || kind === 'ESF' || kind === 'ER') o.totalPO += 1;
        if (isEWCOnly) {
          if (kind === 'ET') o.T += 1;
          else if (kind === 'EV') o.V += 1;
          else if (kind === 'ESF' || kind === 'ER') o.PO += 1;
        }
      } else if (intType === 'FST') {
        o.fstPts += pts;
        if (kind === 'FT' || kind === 'FV' || kind === 'FSF' || kind === 'FR') o.totalPO += 1;
        if (isFSTOnly) {
          if (kind === 'FT') o.T += 1;
          else if (kind === 'FV') o.V += 1;
          else if (kind === 'FSF' || kind === 'FR') o.PO += 1;
        }
      } else if (kind === 'T' || kind === 'V' || kind === 'PO') {
        o.regPts += pts;
        o.regPtsByKind[kind] = round1((o.regPtsByKind[kind] || 0) + pts);
        o.totalPO += 1;
      } else {
        o.regPts += pts;
      }
      if (!orgSplitAccum.has(o.id)) {
        orgSplitAccum.set(o.id, { org: o, rawTeam, pts: 0, tags: [] });
      }
      const entry = orgSplitAccum.get(o.id);
      entry.pts = round1(entry.pts + pts);
      entry.tags.push(kind);
    };

    let regWeightedRows = null;
    if (intScoredRows) {
      const intType = ev.isWorlds ? 'WORLDS' : ev.isMSI ? 'MSI' : ev.isEWC ? 'EWC' : 'FST';
      for (const row of intScoredRows) {
        const kind = intKindFromStep(intType, row.k);
        addOrgSplit(row.team, kind, row.pts, intType);
      }
    } else if (isGlobalWeighted) {
      const nSplits = splitsPerRegYear.get(`${regionId}|${ev.year}`) || 2;
      const splitPMax = (w.regionalAnnualMax ?? 500) / nSplits;
      const { mr } = regionalMultipliers.lookupMR(regionId, ev.year);
      const decayRate = w.decayRate ?? 0.65;
      regWeightedRows = [];
      let pls = ev.placements;
      if (!pls || pls.length === 0) {
        pls = [];
        if (ev.champion) pls.push({ team: ev.champion, k: 0, rankStart: 1 });
        if (ev.vice) pls.push({ team: ev.vice, k: 1, rankStart: 2 });
        const others = ev.otherPlayoffs || [];
        const fbK = others.length <= 2 ? 2 : others.length <= 4 ? 2.5 : 3;
        for (const ot of others) pls.push({ team: ot, k: fbK, rankStart: 3 });
      }
      for (const p of pls) {
        const pts = round1(splitPMax * Math.pow(decayRate, p.k) * mr);
        const kind = p.k === 0 ? 'T' : p.k === 1 ? 'V' : 'PO';
        regWeightedRows.push({ ...p, kind, pts, mr });
        addOrgSplit(p.team, kind, pts);
      }
    } else {
      if (useReg && ev.reg1) addOrgSplit(ev.reg1, 'R1', w.reg1);
      if (useReg && ev.reg2) addOrgSplit(ev.reg2, 'R2', w.reg2);
      if (ev.champion) addOrgSplit(ev.champion, 'T', w.title);
      if (ev.vice) addOrgSplit(ev.vice, 'V', w.vice);
      for (const ot of ev.otherPlayoffs || []) {
        addOrgSplit(ot, 'PO', w.playoffs);
      }
    }

    for (const entry of orgSplitAccum.values()) {
      entry.org.splits.push({
        code: labelCode,
        year: ev.year,
        name: ev.name,
        rawTeam: entry.rawTeam,
        pts: entry.pts,
        tags: entry.tags,
      });
    }

    // 4. Player split scoring
    const splitPlayerTeam = new Map();
    const addPT = (pid, rawTeam, kind, pts) => {
      if (!splitPlayerTeam.has(pid)) splitPlayerTeam.set(pid, new Map());
      const tmap = splitPlayerTeam.get(pid);
      if (!tmap.has(rawTeam)) tmap.set(rawTeam, { pts: 0, T: 0, V: 0, PO: 0, R1: 0, R2: 0, WT: 0, WV: 0, WSF: 0, WQF: 0, WM: 0, WPI: 0, MT: 0, MV: 0, MSF: 0, MR: 0, MPI: 0, ET: 0, EV: 0, ESF: 0, ER: 0, FT: 0, FV: 0, FSF: 0, FR: 0, intKind: null });
      const d = tmap.get(rawTeam);
      d.pts += pts;
      d[kind] = (d[kind] || 0) + 1;
      if (ev.isWorlds || ev.isMSI || ev.isEWC || ev.isFST) d.intKind = kind;
    };

    if (intScoredRows) {
      const intType = ev.isWorlds ? 'WORLDS' : ev.isMSI ? 'MSI' : ev.isEWC ? 'EWC' : 'FST';
      for (const row of intScoredRows) {
        const tm = row.team;
        const kind = intKindFromStep(intType, row.k);
        const rinfo = ev.mainRosters?.[tm];
        if (!rinfo) continue;
        const s5 = new Set(rinfo.starters5 || []);
        const rec = ev.teamRecords?.[tm];
        const teamTotalGames = rec ? (rec.rw || 0) + (rec.rl || 0) + (rec.pw || 0) + (rec.pl || 0) : 0;
        const list = config.subMode === 'strict5' ? (rinfo.starters5 || []) : (rinfo.allPlayed || []);
        for (const pid of list) {
          // Rule 5.3 Substitute Eligibility Guard (>= 25% of team games or starter5)
          if (config.subMode !== 'allPlayedRaw' && !s5.has(pid) && teamTotalGames > 0) {
            const pg = ev.playerActivity?.[pid]?.g || 0;
            if (pg / teamTotalGames < 0.25) continue;
          }
          addPT(pid, tm, kind, row.pts);
        }
      }
    } else if (regWeightedRows) {
      for (const row of regWeightedRows) {
        const rinfo = ev.poRosters?.[row.team];
        if (!rinfo) continue;
        const list = config.subMode === 'strict5' ? (rinfo.starters5 || []) : (rinfo.allPlayed || []);
        for (const pid of list) {
          addPT(pid, row.team, row.kind, row.pts);
        }
      }
    } else {
      const poEntries = [
        [ev.champion, w.title, 'T'],
        [ev.vice, w.vice, 'V'],
        ...(ev.otherPlayoffs || []).map((ot) => [ot, w.playoffs, 'PO']),
      ];

      const startersMap = new Map();
      for (const [tm, pts, kind] of poEntries) {
        if (!tm) continue;
        const rinfo = ev.poRosters?.[tm];
        if (!rinfo) continue;
        const s5 = new Set(rinfo.starters5 || []);
        startersMap.set(tm, s5);
        const list = config.subMode === 'strict5' ? (rinfo.starters5 || []) : (rinfo.allPlayed || []);
        for (const pid of list) {
          addPT(pid, tm, kind, pts);
        }
      }

      if (useReg && ev.regRosters) {
        for (const [rt, rpts, rkind] of [
          [ev.reg1, w.reg1, 'R1'],
          [ev.reg2, w.reg2, 'R2'],
        ]) {
          if (!rt || !ev.regRosters[rt]) continue;
          const { totalGames, games } = ev.regRosters[rt];
          const s5 = startersMap.get(rt) || new Set();
          for (const [pid, gCount] of Object.entries(games || {})) {
            if (gCount > totalGames / 2 || (s5.has(pid) && gCount > 0)) {
              addPT(pid, rt, rkind, rpts);
            }
          }
        }
      }
    }

    for (const [pid, tmap] of splitPlayerTeam.entries()) {
      let bestTeam = null;
      let bestD = null;
      for (const [tm, d] of tmap.entries()) {
        const tAll = d.T + d.WT + d.MT + d.ET + d.FT;
        const btAll = bestD ? bestD.T + bestD.WT + bestD.MT + bestD.ET + bestD.FT : -1;
        const vAll = d.V + d.WV + d.MV + d.EV + d.FV;
        const bvAll = bestD ? bestD.V + bestD.WV + bestD.MV + bestD.EV + bestD.FV : -1;
        if (!bestD || d.pts > bestD.pts || (d.pts === bestD.pts && tAll > btAll) || (d.pts === bestD.pts && tAll === btAll && vAll > bvAll)) {
          bestTeam = tm;
          bestD = d;
        }
      }
      const pObj = getPlayer(pid, ds.players?.[pid], regionId);
      pObj.activeSplitSet.add(labelCode);
      pObj.activeYearSet.add(ev.year);
      if (pObj.firstYear === null || ev.year < pObj.firstYear) pObj.firstYear = ev.year;
      if (pObj.lastYear === null || ev.year > pObj.lastYear) pObj.lastYear = ev.year;

      pObj.basePts += bestD.pts;
      if (bestD.intKind) {
        pObj.intPtsByKind[bestD.intKind] = (pObj.intPtsByKind[bestD.intKind] || 0) + bestD.pts;
      }
      if (ev.isWorlds) {
        pObj.worldsPts += bestD.pts;
        pObj.WT += bestD.WT; pObj.WV += bestD.WV; pObj.WSF += bestD.WSF; pObj.WQF += bestD.WQF; pObj.WM += bestD.WM; pObj.WPI += bestD.WPI;
        if (bestD.WT || bestD.WV || bestD.WSF || bestD.WQF) pObj.totalPO += 1;
        if (isWorldsOnly) { pObj.T += bestD.WT; pObj.V += bestD.WV; pObj.PO += bestD.WSF + bestD.WQF; }
      } else if (ev.isMSI) {
        pObj.msiPts += bestD.pts;
        pObj.MT += bestD.MT; pObj.MV += bestD.MV; pObj.MSF += bestD.MSF; pObj.MR += bestD.MR; pObj.MPI += bestD.MPI;
        if (bestD.MT || bestD.MV || bestD.MSF) pObj.totalPO += 1;
        if (isMSIOnly) { pObj.T += bestD.MT; pObj.V += bestD.MV; pObj.PO += bestD.MSF; }
      } else if (ev.isEWC) {
        pObj.ewcPts += bestD.pts;
        pObj.ET += bestD.ET; pObj.EV += bestD.EV; pObj.ESF += bestD.ESF; pObj.ER += bestD.ER;
        if (bestD.ET || bestD.EV || bestD.ESF || bestD.ER) pObj.totalPO += 1;
        if (isEWCOnly) { pObj.T += bestD.ET; pObj.V += bestD.EV; pObj.PO += bestD.ESF + bestD.ER; }
      } else if (ev.isFST) {
        pObj.fstPts += bestD.pts;
        pObj.FT += bestD.FT; pObj.FV += bestD.FV; pObj.FSF += bestD.FSF; pObj.FR += bestD.FR;
        if (bestD.FT || bestD.FV || bestD.FSF || bestD.FR) pObj.totalPO += 1;
        if (isFSTOnly) { pObj.T += bestD.FT; pObj.V += bestD.FV; pObj.PO += bestD.FSF + bestD.FR; }
      } else {
        pObj.regPts += bestD.pts;
        if (bestD.T) pObj.regPtsByKind.T = round1((pObj.regPtsByKind.T || 0) + bestD.pts);
        else if (bestD.V) pObj.regPtsByKind.V = round1((pObj.regPtsByKind.V || 0) + bestD.pts);
        else if (bestD.PO) pObj.regPtsByKind.PO = round1((pObj.regPtsByKind.PO || 0) + bestD.pts);
        pObj.T += bestD.T; pObj.V += bestD.V; pObj.PO += bestD.PO; pObj.R1 += bestD.R1; pObj.R2 += bestD.R2;
        if (bestD.T || bestD.V || bestD.PO) pObj.totalPO += 1;
      }

      let teamLabel = mapOrgName(bestTeam, 'standard');
      if (bestTeam === 'INTZ Red') teamLabel = 'INTZ Red';
      else if (bestTeam === 'KaBuM! Black') teamLabel = 'KaBuM! Black';
      else if (bestTeam === 'vTi Ignis') teamLabel = 'vTi Ignis';
      else if (bestTeam === 'vTi Nox') teamLabel = 'vTi Nox';
      if (!pObj.teams.includes(teamLabel)) pObj.teams.push(teamLabel);

      const tags = ['T', 'V', 'PO', 'R1', 'R2', 'WT', 'WV', 'WSF', 'WQF', 'WM', 'WPI', 'MT', 'MV', 'MSF', 'MR', 'MPI', 'ET', 'EV', 'ESF', 'ER', 'FT', 'FV', 'FSF', 'FR'].filter((k) => bestD[k] > 0);
      pObj.splits.push({
        code: labelCode,
        year: ev.year,
        name: ev.name,
        team: teamLabel,
        pts: bestD.pts,
        tags,
      });
    }

    // 5. Snapshot cumulative base points for timelines
    for (const o of orgStats.values()) {
      o.timeline.push({ code: labelCode, pts: o.basePts });
    }
    for (const p of playerStats.values()) {
      p.timeline.push({ code: labelCode, pts: p.basePts });
    }
  }

  // Finalize Organizations
  const orgs = [];
  for (const o of orgStats.values()) {
    if (o.basePts === 0 && o.totalPO === 0 && o.R1 === 0 && o.R2 === 0) continue;
    o.activeSplits = Math.max(1, o.activeSplitSet.size);
    o.activeYears = Math.max(1, o.activeYearSet.size);
    const totalG = o.regWins + o.regLosses + o.poWins + o.poLosses;
    const totalW = o.regWins + o.poWins;
    const poG = o.poWins + o.poLosses;
    o.gamesPlayed = totalG;
    o.winRate = totalG > 0 ? round1((totalW / totalG) * 100) : null;
    o.poWinRate = poG > 0 ? round1((o.poWins / poG) * 100) : null;

    if (w.winRateBonusMax > 0 && o.winRate !== null && totalG >= 10) {
      const normalized = Math.max(0, Math.min(1, (o.winRate - 45) / 30));
      o.wrBonus = round1(normalized * w.winRateBonusMax);
    } else {
      o.wrBonus = 0;
    }
    o.regPts = round1(o.regPts);
    o.worldsPts = round1(o.worldsPts);
    o.msiPts = round1(o.msiPts);
    o.ewcPts = round1(o.ewcPts);
    o.fstPts = round1(o.fstPts);
    o.basePts = round1(o.basePts);
    o.pts = round1(o.basePts + o.wrBonus);
    o.ptsPerSplit = round2(o.pts / o.activeSplits);
    o.ptsPerYear = round2(o.pts / o.activeYears);
    orgs.push(o);
  }

  orgs.sort(
    (a, b) =>
      b.pts - a.pts ||
      b.T - a.T ||
      b.V - a.V ||
      b.R1 - a.R1 ||
      b.R2 - a.R2 ||
      a.name.localeCompare(b.name)
  );
  orgs.forEach((o, i) => (o.rank = i + 1));

  // Finalize Players (scored players + full Liquipedia DB catalog across active regions)
  const players = [];
  const allPlayers = [];
  const activeRegionIds = [...new Set(datasets.map((d) => d?.regionId).filter(Boolean))];

  const INTL_IDS = new Set(['WORLDS', 'MSI', 'FST', 'EWC']);
  const getMergedProfile = (pid) => {
    const allowedCodes = filterRid ? allowedIntlCodesByPlayer.get(pid) : null;
    const entries = activeRegionIds
      .map((rid) => {
        const raw = PLAYERS_DB_BY_REGION[rid]?.[pid];
        if (!raw) return null;
        if (filterRid && INTL_IDS.has(rid)) {
          if (!allowedCodes || allowedCodes.size === 0) return null;
          return {
            overview: raw.overview,
            results: (raw.results || []).filter((r) => allowedCodes.has(r.code)),
            statistics: (raw.statistics || []).filter((s) => allowedCodes.has(s.code)),
          };
        }
        return raw;
      })
      .filter(Boolean);
    if (!entries.length) return null;
    if (entries.length === 1 && !filterRid) return entries[0];
    // Multi-region merge (e.g., WORLD mode for players who played both CBLOL and LCK)
    const primary = entries.find((e) => e.overview?.liquipedia_url) || entries[0];
    const results = entries.flatMap((e) => e.results || []).sort((a, b) => b.year - a.year || String(b.code).localeCompare(String(a.code)));
    const statistics = entries.flatMap((e) => e.statistics || []).sort((a, b) => b.year - a.year || String(b.code).localeCompare(String(a.code)));
    const totGp = statistics.reduce((acc, s) => acc + (s.gp || 0), 0);
    const totW = statistics.reduce((acc, s) => acc + (s.w || 0), 0);
    const totL = statistics.reduce((acc, s) => acc + (s.l || 0), 0);
    const wAvgAll = (field) => {
      let num = 0, den = 0;
      for (const s of statistics) {
        if (s[field] !== null && s[field] !== undefined && s.gp > 0) {
          num += s[field] * s.gp;
          den += s.gp;
        }
      }
      return den > 0 ? round2(num / den) : null;
    };
    const wrs = statistics.filter((s) => s.wr !== null && s.wr !== undefined).map((s) => s.wr);
    return {
      overview: primary.overview,
      results,
      statistics,
      careerAvg: {
        gp: totGp,
        w: totW,
        l: totL,
        wr: totGp > 0 ? round2((totW / totGp) * 100) : null,
        wrArith: wrs.length ? round2(wrs.reduce((a, b) => a + b, 0) / wrs.length) : null,
        kda: wAvgAll('kda'),
        k: wAvgAll('k'),
        d: wAvgAll('d'),
        a: wAvgAll('a'),
        kp: wAvgAll('kp'),
        cspm: wAvgAll('cspm'),
        gpm: wAvgAll('gpm'),
        dpm: wAvgAll('dpm'),
      },
    };
  };

  const attachProfileStats = (p) => {
    const prof = getMergedProfile(p.id);
    p.profile = prof;
    if (prof && prof.statistics && prof.statistics.length) {
      const src = prof.statistics.filter(
        (s) => s.year >= config.yearMin && s.year <= config.yearMax
      );
      const wAvg = (field) => {
        let num = 0;
        let den = 0;
        for (const row of src) {
          if (row[field] !== null && row[field] !== undefined && row.gp > 0) {
            num += row[field] * row.gp;
            den += row.gp;
          }
        }
        return den > 0 ? round2(num / den) : null;
      };
      p.statGP = src.reduce((acc, r) => acc + (r.gp || 0), 0);
      p.statW = src.reduce((acc, r) => acc + (r.w || 0), 0);
      p.statL = src.reduce((acc, r) => acc + (r.l || 0), 0);
      const wrs = src.filter((r) => r.wr !== null && r.wr !== undefined).map((r) => r.wr);
      p.statWrArith = wrs.length ? round2(wrs.reduce((a, b) => a + b, 0) / wrs.length) : null;
      p.kda = wAvg('kda');
      p.kp = wAvg('kp');
      p.cspm = wAvg('cspm');
      p.gpm = wAvg('gpm');
      p.dpm = wAvg('dpm');
    } else {
      p.statGP = 0;
      p.statW = 0;
      p.statL = 0;
      p.statWrArith = null;
      p.kda = null;
      p.kp = null;
      p.cspm = null;
      p.gpm = null;
      p.dpm = null;
    }
  };

  for (const p of playerStats.values()) {
    p.activeSplits = Math.max(1, p.activeSplitSet.size);
    p.activeYears = Math.max(1, p.activeYearSet.size);
    attachProfileStats(p);

    // Authoritative W/L/GP from Liquipedia/Leaguepedia player_statistics (CBLOL & LTA)
    if (p.statGP > 0) {
      p.gamesPlayed = p.statGP;
      p.realWins = p.statW;
      p.realLosses = p.statL;
      p.winRate = round2((p.statW / p.statGP) * 100);
      p.winRateArith = p.statWrArith;
    } else {
      const wlTotal = p.realWins + p.realLosses;
      p.gamesPlayed = p.realGames || wlTotal;
      p.winRate = wlTotal > 0 ? round2((p.realWins / wlTotal) * 100) : null;
      p.winRateArith = null;
    }

    if (w.winRateBonusMax > 0 && p.winRate !== null && p.gamesPlayed >= 10 && p.basePts > 0) {
      const normalized = Math.max(0, Math.min(1, (p.winRate - 45) / 30));
      p.wrBonus = round1(normalized * w.winRateBonusMax);
    } else {
      p.wrBonus = 0;
    }
    p.regPts = round1(p.regPts);
    p.worldsPts = round1(p.worldsPts);
    p.msiPts = round1(p.msiPts);
    p.ewcPts = round1(p.ewcPts);
    p.fstPts = round1(p.fstPts);
    p.basePts = round1(p.basePts);
    p.pts = round1(p.basePts + p.wrBonus);
    p.ptsPerSplit = round2(p.pts / p.activeSplits);
    p.ptsPerYear = round2(p.pts / p.activeYears);
    p.regionsList = [...p.regions];
    allPlayers.push(p);
    if (p.basePts > 0) players.push(p);
  }

  const sortPlayersFn = (a, b) =>
    b.pts - a.pts ||
    b.T - a.T ||
    b.V - a.V ||
    b.R1 - a.R1 ||
    b.R2 - a.R2 ||
    b.PO - a.PO ||
    (b.gamesPlayed || 0) - (a.gamesPlayed || 0) ||
    a.name.localeCompare(b.name);

  players.sort(sortPlayersFn);
  players.forEach((p, i) => (p.rank = i + 1));

  allPlayers.sort(sortPlayersFn);
  allPlayers.forEach((p, i) => {
    if (!p.rank) p.rank = i + 1;
  });

  const padTimeline = (list) => {
    for (const item of list) {
      const byCode = new Map(item.timeline.map((t) => [t.code, t.pts]));
      let last = 0;
      item.fullTimeline = timelineCodes.map((c) => {
        if (byCode.has(c)) last = byCode.get(c);
        return { code: c, pts: last };
      });
    }
  };
  padTimeline(orgs);
  padTimeline(players);

  const totalDistributedPts = round1(orgs.reduce((acc, o) => acc + o.basePts, 0));

  // Best individual Pontos/Etapa (no artificial split cutoff — strictly Pts / Etapas jogadas)
  const topEffPlayer =
    [...players].sort((a, b) => b.ptsPerSplit - a.ptsPerSplit || b.pts - a.pts)[0] || null;
  const topEffOrg =
    [...orgs].sort((a, b) => b.ptsPerSplit - a.ptsPerSplit || b.pts - a.pts)[0] || null;

  return {
    orgs,
    players,
    allPlayers,
    events: filteredEvents,
    timelineCodes,
    isWorldsOnly,
    hasWorlds,
    isGlobalWeighted,
    regionalMultipliers,
    summary: {
      totalSplits: filteredEvents.length,
      totalOrgs: orgs.length,
      totalPlayers: players.length,
      totalDistributedPts,
      topOrg: orgs[0] || null,
      topPlayer: players[0] || null,
      topEffOrg,
      topEffPlayer,
    },
  };
}
