import { REGION_REGISTRY, SAMPLE_REGION_SCHEMA } from '../data/regions.js?v=20261211b';
import { DEFAULT_CONFIG, PRESETS, computeAnalytics } from './engine.js?v=20261211b';
import {
  renderStackedBarChart,
  renderVerticalBarChart,
  renderTimelineChart,
  renderScatterChart,
  renderEfficiencyScatterChart,
  renderHeadToHead,
} from './charts.js?v=20261211b';

const STORAGE_KEY_CUSTOM_REGIONS = 'lol_historical_custom_regions_v1';

// Application State
const state = {
  regions: REGION_REGISTRY.map((r) => ({ ...r })),
  selectedRegionId: 'BR', // 'BR' | 'WORLD' | custom regionId
  config: structuredClone(DEFAULT_CONFIG),
  activePreset: 'official',
  activeTab: 'panel-visual',
  visualEntity: 'orgs', // 'orgs' | 'players'
  visualChart: 'stacked', // 'stacked' | 'vertical' | 'timeline' | 'scatter'
  visualMetric: 'pts',
  visualLimit: 15,
  orgSearch: '',
  orgLimit: 15,
  orgSort: { key: 'rank', dir: 'ascending' },
  playerSearch: '',
  playerLimit: 30,
  playerSort: { key: 'rank', dir: 'ascending' },
  auditSearch: '',
  crYear: 2026,
  h2hEntity: 'players',
  h2hSelected: {
    players: ['Robo', 'BrTT', 'Tinowns'],
    orgs: ['paiN Gaming', 'Vivo Keyd Stars', 'INTZ', 'LOUD'],
  },
  analytics: null,
};

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtNum(v) {
  if (v === null || v === undefined) return '—';
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

// Load any user-imported custom regions from localStorage
function loadCustomRegions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_REGIONS);
    if (!raw) return;
    const saved = JSON.parse(raw);
    for (const ds of saved) {
      upsertRegionDataset(ds, false);
    }
  } catch {
    // Ignore storage parse errors
  }
}

function saveCustomRegions() {
  try {
    const custom = state.regions.filter((r) => r.isCustom && r.data).map((r) => r.data);
    localStorage.setItem(STORAGE_KEY_CUSTOM_REGIONS, JSON.stringify(custom));
  } catch {
    // Ignore storage quota errors
  }
}

function upsertRegionDataset(ds, persist = true) {
  const existing = state.regions.find((r) => r.id === ds.regionId);
  if (existing) {
    existing.name = ds.regionName || existing.name;
    existing.shortName = ds.shortName || existing.shortName;
    existing.years = ds.years || existing.years;
    existing.status = 'active';
    existing.data = ds;
    existing.isCustom = existing.id !== 'BR';
  } else {
    state.regions.push({
      id: ds.regionId,
      name: ds.regionName || ds.regionId,
      shortName: ds.shortName || ds.regionId,
      flag: '🌐',
      accent: '#38bdf8',
      status: 'active',
      years: ds.years || 'Custom',
      data: ds,
      isCustom: true,
    });
  }
  if (persist) saveCustomRegions();
}

function getActiveDatasets() {
  if (state.selectedRegionId === 'WORLD') {
    return {
      datasets: state.regions
        .filter((r) => {
          if (r.status !== 'active' || !r.data) return false;
          if (r.id === 'WORLDS') return state.config.includeWorldsInGlobal !== false;
          if (r.id === 'MSI') return state.config.includeMSIInGlobal !== false;
          if (r.id === 'EWC') return state.config.includeEWCInGlobal !== false;
          if (r.id === 'FST') return state.config.includeFSTInGlobal !== false;
          if (!r.isInternational) return state.config.includeRegionalInGlobal !== false;
          return true;
        })
        .map((r) => r.data),
      filterIntlByRegionId: null,
    };
  }
  const found = state.regions.find((r) => r.id === state.selectedRegionId && r.data) || state.regions[0];
  if (found.isInternational) {
    return { datasets: [found.data], filterIntlByRegionId: null };
  }
  const datasets = [found.data];
  const byId = new Map(state.regions.map((r) => [r.id, r]));
  if (state.config.includeWorldsInRegional && byId.get('WORLDS')?.data) datasets.push(byId.get('WORLDS').data);
  if (state.config.includeMSIInRegional && byId.get('MSI')?.data) datasets.push(byId.get('MSI').data);
  if (state.config.includeFSTInRegional && byId.get('FST')?.data) datasets.push(byId.get('FST').data);
  if (state.config.includeEWCInRegional && byId.get('EWC')?.data) datasets.push(byId.get('EWC').data);
  return { datasets, filterIntlByRegionId: found.id };
}

function syncRegionalIntlBar() {
  const bar = document.getElementById('regional-intl-bar');
  if (!bar) return;
  const found = state.regions.find((r) => r.id === state.selectedRegionId);
  const show = state.selectedRegionId !== 'WORLD' && found && !found.isInternational;
  bar.style.display = show ? 'flex' : 'none';
  const cw = document.getElementById('reg-inc-worlds');
  const cm = document.getElementById('reg-inc-msi');
  const cf = document.getElementById('reg-inc-fst');
  const ce = document.getElementById('reg-inc-ewc');
  if (cw) cw.checked = !!state.config.includeWorldsInRegional;
  if (cm) cm.checked = !!state.config.includeMSIInRegional;
  if (cf) cf.checked = !!state.config.includeFSTInRegional;
  if (ce) ce.checked = !!state.config.includeEWCInRegional;
  const pill = document.getElementById('reg-scoring-pill');
  if (pill) {
    pill.textContent = state.config.useWeightedRegionalInGlobal !== false
      ? 'Sistema Exponencial 80/20 × M_R'
      : 'Modo Clássico (5 / 3 / 1 / 2 / 1)';
  }
}

function recomputeAndRender() {
  const { datasets, filterIntlByRegionId } = getActiveDatasets();
  const effectiveConfig = { ...state.config, filterIntlByRegionId };
  state.analytics = computeAnalytics(datasets, effectiveConfig);
  syncRegionalIntlBar();
  renderHeaderAndKPIs();
  renderVisualPanel();
  renderOrgsTable();
  renderPlayersTable();
  renderH2HPanel();
  renderAuditTable();
  renderWorldHub();
}

function renderRegionSelect() {
  const sel = document.getElementById('region-select');
  const activeRegions = state.regions.filter((r) => r.status === 'active' && r.data);
  const plannedRegions = state.regions.filter((r) => r.status !== 'active');

  let html = activeRegions
    .map(
      (r) =>
        `<option value="${esc(r.id)}" ${state.selectedRegionId === r.id ? 'selected' : ''}>${r.flag} ${esc(
          r.name
        )}</option>`
    )
    .join('');

  html += `<option value="WORLD" ${state.selectedRegionId === 'WORLD' ? 'selected' : ''}>🌍 Comparativo Mundial (${
    activeRegions.length
  } ${activeRegions.length === 1 ? 'região ativa' : 'regiões ativas'})</option>`;

  if (plannedRegions.length) {
    html += `<optgroup label="Prontas para importar (Hub Mundial)">`;
    html += plannedRegions
      .map((r) => `<option value="${esc(r.id)}" disabled>${r.flag} ${esc(r.name)} (aguardando JSON)</option>`)
      .join('');
    html += `</optgroup>`;
  }
  sel.innerHTML = html;
}

function getActiveRegionLabel() {
  if (state.selectedRegionId === 'WORLD') {
    const regCount = state.config.includeRegionalInGlobal !== false
      ? state.regions.filter((r) => r.status === 'active' && r.data && !r.isInternational).length
      : 0;
    const ints = [];
    if (state.config.includeWorldsInGlobal !== false) ints.push('Worlds');
    if (state.config.includeMSIInGlobal !== false) ints.push('MSI');
    if (state.config.includeFSTInGlobal !== false) ints.push('First Stand');
    if (state.config.includeEWCInGlobal !== false) ints.push('EWC');
    const parts = [];
    if (regCount > 0) parts.push(`${regCount} regiões`);
    if (ints.length) parts.push(ints.join(' + '));
    return `Comparativo Mundial (${parts.join(' + ')})`;
  }
  const found = state.regions.find((r) => r.id === state.selectedRegionId);
  if (!found) return 'CBLOL & LTA South';
  if (found.isInternational) return found.name;
  const extras = [];
  if (state.config.includeWorldsInRegional) extras.push('Worlds');
  if (state.config.includeMSIInRegional) extras.push('MSI');
  if (state.config.includeFSTInRegional) extras.push('First Stand');
  if (state.config.includeEWCInRegional) extras.push('EWC');
  return extras.length ? `${found.name} + ${extras.join(' + ')}` : found.name;
}

function renderHeaderAndKPIs() {
  const { summary, allPlayers } = state.analytics;
  const topOrg = summary.topOrg;
  const topPl = summary.topPlayer;

  const bm = document.getElementById('brand-mark');
  if (bm) bm.textContent = state.selectedRegionId === 'WORLD' ? '🌍' : state.selectedRegionId === 'WORLDS' ? '🏆' : state.selectedRegionId === 'MSI' ? '🌐' : state.selectedRegionId === 'EWC' ? '🇸🇦' : state.selectedRegionId === 'FST' ? '🔥' : state.selectedRegionId;
  const sub = document.getElementById('header-subtitle');
  if (sub) sub.textContent = `${getActiveRegionLabel()} · ${state.config.yearMin}–${state.config.yearMax} · Dados oficiais Liquipedia & Leaguepedia`;
  const optAll = document.getElementById('opt-all-db');
  if (optAll) optAll.textContent = `Todos no Banco (${allPlayers.length})`;

  document.getElementById('kpi-top-org').textContent = topOrg ? topOrg.name : '—';
  document.getElementById('kpi-top-org-sub').textContent = topOrg
    ? `${fmtNum(topOrg.pts)} pts · ${topOrg.T}T / ${topOrg.V}V / ${topOrg.totalPO} PO${
        topOrg.winRate !== null ? ` · ${topOrg.winRate}% WR` : ''
      }`
    : '—';

  document.getElementById('kpi-top-player').textContent = topPl ? topPl.name : '—';
  document.getElementById('kpi-top-player-sub').textContent = topPl
    ? `${fmtNum(topPl.pts)} pts em ${topPl.activeSplits} et (${topPl.ptsPerSplit.toFixed(2)} pts/et)`
    : '—';

  const topEff = summary.topEffPlayer;
  const topEffOrg = summary.topEffOrg;
  document.getElementById('kpi-top-eff').textContent = topEff ? `${topEff.name} (${topEff.ptsPerSplit.toFixed(2)})` : '—';
  document.getElementById('kpi-top-eff-sub').textContent = topEff
    ? `${fmtNum(topEff.pts)} pts / ${topEff.activeSplits} et · Org: ${topEffOrg ? `${topEffOrg.name} (${topEffOrg.ptsPerSplit.toFixed(2)})` : '—'}`
    : '—';

  document.getElementById('kpi-splits').textContent = `${summary.totalSplits} etapas (${state.config.yearMin}–${state.config.yearMax})`;
  document.getElementById('kpi-entities').textContent = `${summary.totalOrgs} orgs · ${summary.totalPlayers} players · ${fmtNum(summary.totalDistributedPts)} pts`;
}

function renderVisualPanel() {
  const { orgs, players, timelineCodes } = state.analytics;
  const list = state.visualEntity === 'orgs' ? orgs : players;
  const container = document.getElementById('visual-chart-container');
  const titleEl = document.getElementById('visual-title');
  const metricSel = document.getElementById('visual-metric-select');
  const limitSel = document.getElementById('visual-limit-select');

  const entityLabel = state.visualEntity === 'orgs' ? 'Organizações' : 'Jogadores';
  const chartLabels = {
    stacked: 'Barras Empilhadas',
    vertical: 'Colunas por Métrica',
    efficiency: 'Eficiência Histórica (Tempo × Pontos / Etapa)',
    timeline: 'Evolução Histórica Acumulada (Top 8)',
    scatter: 'Dispersão (Longevidade em Playoffs × Títulos)',
  };
  titleEl.textContent = `${chartLabels[state.visualChart]} — ${entityLabel}`;

  const showMetric = state.visualChart === 'stacked' || state.visualChart === 'vertical';
  metricSel.hidden = !showMetric;
  limitSel.hidden = !showMetric;

  const playerStatsGroup = document.getElementById('player-stats-optgroup');
  const PLAYER_ONLY_METRICS = new Set(['kda', 'dpm', 'gpm', 'cspm', 'kp']);
  if (playerStatsGroup) {
    playerStatsGroup.hidden = state.visualEntity !== 'players';
    playerStatsGroup.disabled = state.visualEntity !== 'players';
  }
  if (state.visualEntity !== 'players' && PLAYER_ONLY_METRICS.has(state.visualMetric)) {
    state.visualMetric = 'pts';
    metricSel.value = 'pts';
  }

  const onSelect = (item) => openDetailDialog(item, state.visualEntity);

  if (state.visualChart === 'stacked') {
    renderStackedBarChart(container, list, state.config.weights, onSelect, state.visualMetric, state.visualLimit);
  } else if (state.visualChart === 'vertical') {
    renderVerticalBarChart(container, list, state.visualMetric, onSelect, state.visualLimit);
  } else if (state.visualChart === 'efficiency') {
    renderEfficiencyScatterChart(container, list, onSelect);
  } else if (state.visualChart === 'timeline') {
    renderTimelineChart(container, list, timelineCodes, onSelect);
  } else if (state.visualChart === 'scatter') {
    renderScatterChart(container, list, onSelect);
  }
}

function sortData(list, sortState) {
  const factor = sortState.dir === 'ascending' ? 1 : -1;
  return [...list].sort((a, b) => {
    const va = a[sortState.key];
    const vb = b[sortState.key];
    if (typeof va === 'string' || typeof vb === 'string') {
      return factor * collator.compare(String(va || ''), String(vb || ''));
    }
    const na = va ?? -1;
    const nb = vb ?? -1;
    if (na !== nb) return factor * (na - nb);
    return a.rank - b.rank;
  });
}

function renderOrgsTable() {
  const tbody = document.getElementById('orgs-tbody');
  const q = state.orgSearch.trim().toLowerCase();
  let rows = state.analytics.orgs;
  if (q) rows = rows.filter((o) => o.name.toLowerCase().includes(q));
  rows = sortData(rows, state.orgSort).slice(0, state.orgLimit);

  tbody.innerHTML = rows
    .map(
      (o) => `
      <tr class="clickable" data-id="${esc(o.id)}">
        <td><strong>${o.rank}º</strong></td>
        <td><strong>${esc(o.name)}</strong></td>
        <td class="num"><strong>${fmtNum(o.pts)}</strong>${o.wrBonus > 0 ? ` <small style="color:#ec4899">(+${fmtNum(o.wrBonus)})</small>` : ''}</td>
        <td class="num">${o.activeSplits}</td>
        <td class="num"><span class="badge badge-pink">${o.ptsPerSplit.toFixed(2)}</span></td>
        <td class="num"><span class="badge badge-gold">${o.T}</span></td>
        <td class="num"><span class="badge badge-silver">${o.V}</span></td>
        <td class="num"><span class="badge badge-cyan">${o.PO}</span></td>
        <td class="num"><span class="badge badge-emerald">${o.R1}</span></td>
        <td class="num"><span class="badge badge-indigo">${o.R2}</span></td>
        <td class="num">${o.winRate !== null ? `${o.winRate}%` : '—'}</td>
      </tr>
    `
    )
    .join('');

  tbody.querySelectorAll('tr.clickable').forEach((tr) => {
    tr.addEventListener('click', () => {
      const found = state.analytics.orgs.find((x) => x.id === tr.dataset.id);
      if (found) openDetailDialog(found, 'orgs');
    });
  });
}

function renderPlayersTable() {
  const tbody = document.getElementById('players-tbody');
  const q = state.playerSearch.trim().toLowerCase();
  const useAll = state.playerLimit === 'ALL_DB' || Boolean(q);
  let rows = useAll ? state.analytics.allPlayers : state.analytics.players;
  if (q) {
    rows = rows.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.profile?.overview?.real_name || '').toLowerCase().includes(q) ||
        p.teams.some((t) => t.toLowerCase().includes(q)) ||
        (p.profile?.statistics || []).some((s) => (s.team || '').toLowerCase().includes(q))
    );
  }
  const lim = state.playerLimit === 'ALL_DB' ? 9999 : state.playerLimit;
  rows = sortData(rows, state.playerSort).slice(0, lim);

  tbody.innerHTML = rows
    .map((p) => {
      const displayTeams = p.teams.length
        ? p.teams.join(', ')
        : [...new Set((p.profile?.statistics || []).map((s) => s.team).filter(Boolean))].join(', ') || '—';
      return `
      <tr class="clickable" data-id="${esc(p.id)}">
        <td><strong>${p.basePts > 0 ? `${p.rank}º` : '—'}</strong></td>
        <td><strong>${esc(p.name)}</strong></td>
        <td class="teams-cell">${esc(displayTeams)}</td>
        <td class="num"><strong>${fmtNum(p.pts)}</strong>${p.wrBonus > 0 ? ` <small style="color:#ec4899">(+${fmtNum(p.wrBonus)})</small>` : ''}</td>
        <td class="num">${p.activeSplits}</td>
        <td class="num">${p.gamesPlayed || '—'}</td>
        <td class="num"><span class="badge badge-pink">${p.ptsPerSplit.toFixed(2)}</span></td>
        <td class="num"><span class="badge badge-gold">${p.T}</span></td>
        <td class="num"><span class="badge badge-silver">${p.V}</span></td>
        <td class="num"><span class="badge badge-cyan">${p.PO}</span></td>
        <td class="num"><span class="badge badge-emerald">${p.R1}</span></td>
        <td class="num"><span class="badge badge-indigo">${p.R2}</span></td>
        <td class="num">${p.winRate !== null ? `${p.winRate.toFixed(2)}%` : '—'}</td>
        <td class="num">${p.kda !== null && p.kda !== undefined ? p.kda.toFixed(2) : '—'}</td>
        <td class="num">${p.gpm !== null && p.gpm !== undefined ? Math.round(p.gpm) : '—'}</td>
        <td class="num">${p.dpm !== null && p.dpm !== undefined ? Math.round(p.dpm) : '—'}</td>
      </tr>
    `;
    })
    .join('');

  tbody.querySelectorAll('tr.clickable').forEach((tr) => {
    tr.addEventListener('click', () => {
      const found = state.analytics.allPlayers.find((x) => x.id === tr.dataset.id);
      if (found) openDetailDialog(found, 'players');
    });
  });
}

function renderH2HPanel() {
  const picker = document.getElementById('h2h-picker');
  const container = document.getElementById('h2h-container');
  const list = state.h2hEntity === 'orgs' ? state.analytics.orgs : state.analytics.players;
  let selIds = state.h2hSelected[state.h2hEntity].filter((id) => list.some((x) => x.id === id));
  if (selIds.length < 2) selIds = list.slice(0, 3).map((x) => x.id);
  state.h2hSelected[state.h2hEntity] = selIds;

  const slots = [0, 1, 2, 3];
  picker.innerHTML = slots
    .map((slotIdx) => {
      const current = selIds[slotIdx] || '';
      const opts = [
        slotIdx >= 2 ? `<option value="">— Opcional (${slotIdx + 1}º slot) —</option>` : '',
        ...list
          .slice(0, 80)
          .map(
            (item) =>
              `<option value="${esc(item.id)}" ${item.id === current ? 'selected' : ''}>#${item.rank} ${esc(
                item.name
              )} (${fmtNum(item.pts)} pts)</option>`
          ),
      ].join('');
      return `<select class="h2h-slot-select" data-slot="${slotIdx}" aria-label="Selecionar item ${slotIdx + 1} para comparar">${opts}</select>`;
    })
    .join('');

  picker.querySelectorAll('.h2h-slot-select').forEach((sel) => {
    sel.addEventListener('change', () => {
      const next = [...picker.querySelectorAll('.h2h-slot-select')]
        .map((s) => s.value)
        .filter(Boolean);
      state.h2hSelected[state.h2hEntity] = [...new Set(next)];
      renderH2HPanel();
    });
  });

  const selectedItems = selIds.map((id) => list.find((x) => x.id === id)).filter(Boolean);
  renderHeadToHead(container, selectedItems, state.analytics.timelineCodes, (item) =>
    openDetailDialog(item, state.h2hEntity)
  );
}

function renderAuditTable() {
  const tbody = document.getElementById('audit-tbody');
  const q = state.auditSearch.trim().toLowerCase();
  let evs = state.analytics.events;
  if (q) {
    evs = evs.filter((ev) => {
      const hay = [
        ev.code, ev.name, ev.reg1, ev.reg2, ev.champion, ev.vice,
        ...(ev.otherPlayoffs || []), ...(ev.semis || []), ...(ev.quarters || []), ...(ev.mainEvent || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  tbody.innerHTML = evs
    .map((ev) => {
      if (ev.isWorlds || ev.isMSI || ev.isEWC || ev.isFST) {
        const icon = ev.isWorlds ? '🏆' : ev.isMSI ? '🌐' : ev.isEWC ? '🇸🇦' : '🔥';
        const semisHtml = (ev.semis || []).map((t) => `<span class="badge badge-pink">${esc(t)}</span>`).join(' ');
        const qfTxt = ev.isWorlds ? (ev.quarters || []).join(', ') : '—';
        const restTxt = ev.isWorlds ? (ev.mainEvent || []).join(', ') : (ev.restMain || []).join(', ');
        return `
          <tr>
            <td><strong>${icon} ${esc(ev.labelCode)}</strong><br /><small style="color:var(--text-muted)">${esc(ev.name)}</small></td>
            <td>${semisHtml || '<span style="color:var(--text-muted)">—</span>'}<br/><small style="color:var(--text-muted)">3º–4º lugar</small></td>
            <td class="teams-cell">${ev.isWorlds ? `<strong>QF:</strong> ${esc(qfTxt)}` : '<span style="color:var(--text-muted)">—</span>'}</td>
            <td><span class="badge badge-gold">${esc(ev.champion)}</span></td>
            <td><span class="badge badge-silver">${esc(ev.vice)}</span></td>
            <td class="teams-cell"><strong>${ev.isWorlds ? 'Suíça/Grupos:' : ev.isMSI ? 'Main:' : ev.isEWC ? 'Quartas (5º–8º):' : 'Grupos (5º–8º):'}</strong> ${esc(restTxt)}</td>
          </tr>
        `;
      }
      const hasR = ev.hasRegular && (state.config.include2014Split1Reg || ev.code !== '2014-1');
      return `
        <tr>
          <td><strong>${esc(ev.labelCode)}</strong><br /><small style="color:var(--text-muted)">${esc(ev.name)}</small></td>
          <td>${hasR && ev.reg1 ? `<span class="badge badge-emerald">${esc(ev.reg1)}</span>` : '<span style="color:var(--text-muted)">—</span>'}</td>
          <td>${hasR && ev.reg2 ? `<span class="badge badge-indigo">${esc(ev.reg2)}</span>` : '<span style="color:var(--text-muted)">—</span>'}</td>
          <td><span class="badge badge-gold">${esc(ev.champion)}</span></td>
          <td><span class="badge badge-silver">${esc(ev.vice)}</span></td>
          <td class="teams-cell">${esc((ev.otherPlayoffs || []).join(', '))}</td>
        </tr>
      `;
    })
    .join('');
}

function renderRegionalCoefficientPanel() {
  const rm = state.analytics?.regionalMultipliers;
  if (!rm) return;
  const yearsDesc = [...rm.years].reverse();
  const sel = document.getElementById('cr-year-select');
  if (sel) {
    if (!rm.byYear[state.crYear]) state.crYear = yearsDesc[0] || 2026;
    sel.innerHTML = yearsDesc.map((y) => `<option value="${y}" ${y === state.crYear ? 'selected' : ''}>Temporada ${y}</option>`).join('');
  }
  const yrData = rm.byYear[state.crYear];
  const REG_LABELS = {
    KR: '🇰🇷 LCK (Coreia)', CN: '🇨🇳 LPL (China)', EMEA: '🇪🇺 LEC / EU LCS', NA: '🇺🇸 LCS / NA LCS',
    BR: '🇧🇷 CBLOL (Brasil)', LTA: '🌎 LTA (NA + BR)', APAC: '🌏 LCP / PCS / LMS',
    VCS: '🇻🇳 VCS (Vietnã)', LLA: '🇲🇽 LLA (LATAM)', LJL: '🇯🇵 LJL (Japão)',
    TCL: '🇹🇷 TCL (Turquia)', LCL: '🇷🇺 LCL (CEI)', OCE: '🇦🇺 OCE (Oceania)',
  };
  const sumEl = document.getElementById('cr-era-summary');
  if (sumEl && yrData) {
    const ep = yrData.eraPMax;
    const activeKinds = ['WORLDS', 'MSI', 'FST', 'EWC'].filter((k) => yrData.ranked.some((r) => r.avgs[k] !== undefined));
    const names = { WORLDS: 'Worlds', MSI: 'MSI', FST: 'First Stand', EWC: 'EWC' };
    const eraStr = activeKinds.map((k) => `${names[k]} ${ep[k]}`).join(' · ');
    sumEl.innerHTML = `<strong>Temporada ${yrData.year}</strong> — Pesos da Era: <code>${eraStr}</code> · Média por vaga (Método UEFA) normalizada pelo 1º lugar (<code>CR máx = ${yrData.topCR.toFixed(1)}</code>).`;
  }
  const tbody = document.getElementById('cr-year-tbody');
  if (tbody && yrData) {
    const fmtCell = (r, kind) =>
      r.avgs[kind] !== undefined
        ? `${r.avgs[kind].toFixed(1)} <small style="color:var(--text-muted)">(${r.counts[kind]}t)</small>`
        : '<span style="color:var(--text-muted)">—</span>';
    tbody.innerHTML = yrData.ranked
      .map((r, i) => {
        const mrCls = r.mr >= 0.9 ? 'badge-gold' : r.mr >= 0.5 ? 'badge-emerald' : r.mr >= 0.3 ? 'badge-cyan' : 'badge-silver';
        return `
          <tr>
            <td><strong>${i + 1}º</strong></td>
            <td><strong>${esc(REG_LABELS[r.regionId] || r.regionId)}</strong></td>
            <td class="num">${fmtCell(r, 'WORLDS')}</td>
            <td class="num">${fmtCell(r, 'MSI')}</td>
            <td class="num">${fmtCell(r, 'FST')}</td>
            <td class="num">${fmtCell(r, 'EWC')}</td>
            <td class="num"><strong>${r.cr.toFixed(1)}</strong></td>
            <td class="num"><span class="badge ${mrCls}">${r.mr.toFixed(2)}</span></td>
          </tr>
        `;
      })
      .join('');
  }
  // Full 2012-2026 M_R Matrix
  const mHead = document.getElementById('cr-matrix-thead');
  const mBody = document.getElementById('cr-matrix-tbody');
  if (mHead && mBody) {
    const yrs = rm.years;
    mHead.innerHTML = `<tr><th scope="col">Região</th>${yrs.map((y) => `<th scope="col" class="num">${String(y).slice(2)}</th>`).join('')}<th scope="col" class="num">Média</th></tr>`;
    const displayOrder = ['KR', 'CN', 'EMEA', 'NA', 'APAC', 'BR', 'LTA', 'VCS', 'LLA', 'LJL', 'TCL', 'LCL', 'OCE'];
    mBody.innerHTML = displayOrder
      .map((rid) => {
        const vals = [];
        const cells = yrs
          .map((y) => {
            const entry = rm.byYear[y]?.regions?.[rid];
            if (!entry) return '<td class="num" style="color:var(--text-muted)">—</td>';
            vals.push(entry.mr);
            const color = entry.mr >= 0.99 ? 'var(--gold)' : entry.mr >= 0.7 ? 'var(--emerald)' : entry.mr >= 0.4 ? 'var(--cyan)' : 'var(--text-muted)';
            const fw = entry.mr >= 0.99 ? '700' : '500';
            return `<td class="num" style="color:${color};font-weight:${fw}">${entry.mr.toFixed(2)}</td>`;
          })
          .join('');
        if (!vals.length) return '';
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        return `<tr><td><strong>${esc(REG_LABELS[rid] || rid)}</strong></td>${cells}<td class="num"><strong>${avg.toFixed(2)}</strong></td></tr>`;
      })
      .join('');
  }
}

function renderWorldHub() {
  renderRegionalCoefficientPanel();
  const grid = document.getElementById('region-cards-grid');
  grid.innerHTML = state.regions
    .map((r) => {
      const isActive = r.status === 'active' && r.data;
      const splitsCnt = isActive ? r.data.events.length : 0;
      const playersCnt = isActive ? Object.keys(r.data.players || {}).length : 0;
      return `
        <article class="region-card ${isActive ? 'active-region' : ''}">
          <div class="region-card-head">
            <h3>${r.flag} ${esc(r.name)}</h3>
            <span class="badge ${isActive ? 'badge-emerald' : 'badge-silver'}">${isActive ? 'Ativa' : 'Em breve / JSON'}</span>
          </div>
          <div style="font-size:0.8rem;color:var(--text-muted);">
            ${
              isActive
                ? `${splitsCnt} etapas · ${playersCnt} jogadores · Período ${esc(r.years)}`
                : `Estrutura pronta para receber histórico ${esc(r.years)} e integrar ao Comparativo Mundial.`
            }
          </div>
          <div style="margin-top:auto;padding-top:6px;">
            ${
              isActive
                ? `<button type="button" class="btn btn-gold activate-region-btn" data-rid="${esc(r.id)}">Explorar ${esc(
                    r.shortName
                  )}</button>`
                : `<button type="button" class="btn open-import-from-card">Importar dados ${esc(r.shortName)}</button>`
            }
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('.activate-region-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedRegionId = btn.dataset.rid;
      document.getElementById('region-select').value = btn.dataset.rid;
      selectTab('panel-visual');
      recomputeAndRender();
    });
  });
  grid.querySelectorAll('.open-import-from-card').forEach((btn) => {
    btn.addEventListener('click', () => openImportDialog());
  });
}

function openDetailDialog(item, entityType) {
  const dialog = document.getElementById('detail-dialog');
  const title = document.getElementById('detail-dialog-title');
  const body = document.getElementById('detail-dialog-body');

  const tagLabels = {
    T: { text: 'Campeão', cls: 'badge-gold' },
    V: { text: 'Vice', cls: 'badge-silver' },
    PO: { text: 'Playoffs', cls: 'badge-cyan' },
    R1: { text: '1º Regular', cls: 'badge-emerald' },
    R2: { text: '2º Regular', cls: 'badge-indigo' },
    WT: { text: '🏆 Campeão Worlds', cls: 'badge-gold' },
    WV: { text: '🥈 Vice Worlds', cls: 'badge-silver' },
    WSF: { text: 'Semifinal Worlds', cls: 'badge-pink' },
    WQF: { text: 'Quartas Worlds', cls: 'badge-cyan' },
    WM: { text: 'Suíça/Grupos Worlds', cls: 'badge-emerald' },
    WPI: { text: 'Play-In Worlds', cls: 'badge-indigo' },
    MT: { text: '🌐 Campeão MSI', cls: 'badge-gold' },
    MV: { text: '🥈 Vice MSI', cls: 'badge-silver' },
    MSF: { text: '3º / 4º MSI', cls: 'badge-cyan' },
    MR: { text: '5º–8º MSI', cls: 'badge-emerald' },
    MPI: { text: 'Play-In MSI', cls: 'badge-indigo' },
    ET: { text: '🇸🇦 Campeão EWC', cls: 'badge-gold' },
    EV: { text: '🥈 Vice EWC', cls: 'badge-silver' },
    ESF: { text: '3º–4º EWC', cls: 'badge-emerald' },
    ER: { text: 'Quartas EWC', cls: 'badge-cyan' },
    FT: { text: '🔥 Campeão First Stand', cls: 'badge-gold' },
    FV: { text: '🥈 Vice First Stand', cls: 'badge-silver' },
    FSF: { text: '3º–4º First Stand', cls: 'badge-emerald' },
    FR: { text: 'Grupos First Stand', cls: 'badge-cyan' },
  };

  if (entityType !== 'players') {
    dialog.classList.remove('profile-modal');
    title.textContent = `#${item.rank} ${item.name} — ${fmtNum(item.pts)} pts`;
    const extraMeta = `<div style="font-size:0.84rem;color:var(--text-muted);"><strong>Tempo na Elite:</strong> ${
      item.activeSplits
    } etapas (${item.firstYear}–${item.lastYear}) · <strong>Retrospecto:</strong> ${
      item.regWins + item.poWins
    }V – ${item.regLosses + item.poLosses}D (${item.winRate !== null ? `${item.winRate}% WR geral` : '—'}${
      item.poWinRate !== null ? ` · ${item.poWinRate}% WR em Playoffs` : ''
    })</div>`;

    const splitsHtml = [...item.splits]
      .reverse()
      .map((sp) => {
        const badges = sp.tags
          .map((t) => `<span class="badge ${tagLabels[t].cls}">${tagLabels[t].text}</span>`)
          .join(' ');
        return `
          <div class="split-row">
            <div><strong>${esc(sp.code)}</strong> — ${esc(sp.name)}</div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
              ${badges}
              <strong>+${fmtNum(sp.pts)}</strong>
            </div>
          </div>
        `;
      })
      .join('');

    body.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <span class="badge badge-pink">${item.ptsPerSplit.toFixed(2)} pts/etapa</span>
        <span class="badge badge-gold">${item.T} Títulos</span>
        <span class="badge badge-silver">${item.V} Vices</span>
        <span class="badge badge-cyan">${item.PO} Outros Playoffs</span>
        <span class="badge badge-emerald">${item.R1}× 1º Regular</span>
        <span class="badge badge-indigo">${item.R2}× 2º Regular</span>
        ${item.winRate !== null ? `<span class="badge badge-emerald">${item.winRate}% Win Rate</span>` : ''}
      </div>
      ${extraMeta}
      <h2 style="margin:6px 0 0;font-size:0.95rem;">Histórico por Etapa (${item.splits.length} etapas com pontuação)</h2>
      <div class="split-pills">${splitsHtml}</div>
    `;
    dialog.showModal();
    return;
  }

  // Liquipedia 3-Tab Player Profile (Overview | Results | Statistics — CBLOL & LTA)
  dialog.classList.add('profile-modal');
  const prof = item.profile || null;
  const ov = prof?.overview || {};
  const ca = prof?.careerAvg || {};
  const resultsList = prof?.results || [];
  const statsList = prof?.statistics || [];
  const rankBadge = item.basePts > 0 ? `#${item.rank} ` : '';
  const regionLabel = getActiveRegionLabel();
  title.textContent = `${rankBadge}${item.name}${ov.real_name ? ` (${ov.real_name})` : ''} — ${regionLabel}`;

  const scoredByCode = new Map(item.splits.map((sp) => [sp.code, sp]));
  const fmt2 = (v) => (v !== null && v !== undefined ? Number(v).toFixed(2) : '—');
  const fmt1 = (v) => (v !== null && v !== undefined ? Number(v).toFixed(1) : '—');
  const fmt0 = (v) => (v !== null && v !== undefined ? String(Math.round(Number(v))) : '—');

  // TAB 1: OVERVIEW
  const teamHistHtml = (ov.team_history || []).length
    ? ov.team_history
        .map(
          (th) => `
          <div class="team-hist-row">
            <span style="color:var(--text-muted)">${esc(th.period)}</span>
            <strong>${esc(th.team)}${th.note ? ` <small style="color:var(--text-muted)">(${esc(th.note)})</small>` : ''}</strong>
          </div>`
        )
        .join('')
    : `<div style="font-size:0.8rem;color:var(--text-muted);">Equipes registradas em CBLOL/LTA: ${esc(
        (item.teams.length ? item.teams : [...new Set(statsList.map((s) => s.team).filter(Boolean))]).join(', ') || '—'
      )}</div>`;

  const liqLinks = ov.liquipedia_url
    ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
        <a class="btn" href="${esc(ov.liquipedia_url)}" target="_blank" rel="noopener">↗ Overview</a>
        <a class="btn" href="${esc(ov.liquipedia_url)}/Results" target="_blank" rel="noopener">↗ Results</a>
        <a class="btn" href="${esc(ov.liquipedia_url)}/Statistics" target="_blank" rel="noopener">↗ Statistics</a>
      </div>`
    : '';

  const overviewPanelHtml = `
    <div class="profile-overview-grid">
      <aside class="profile-infobox">
        <h3>Ficha Liquipedia</h3>
        <div class="infobox-row"><span>Nick</span><strong>${esc(ov.nick || item.name)}</strong></div>
        <div class="infobox-row"><span>Nome Real</span><strong>${esc(ov.real_name || '—')}</strong></div>
        <div class="infobox-row"><span>Nacionalidade</span><strong>${esc(ov.nationality || item.country || '—')}</strong></div>
        <div class="infobox-row"><span>Nascimento</span><strong>${esc(ov.birth_date || '—')}</strong></div>
        <div class="infobox-row"><span>Status</span><strong>${esc(ov.status || '—')}</strong></div>
        <div class="infobox-row"><span>Função</span><strong>${esc(ov.primary_role || item.role || '—')}</strong></div>
        <div class="infobox-row"><span>Equipe Atual</span><strong>${esc(ov.current_team || '—')}</strong></div>
        <div class="infobox-row"><span>Período 1ª Div.</span><strong>${item.firstYear || '—'}–${item.lastYear || '—'} (${item.activeSplits} et)</strong></div>
        ${liqLinks}
      </aside>
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <span class="badge badge-gold">${fmtNum(item.pts)} pts totais</span>
          <span class="badge badge-pink">${item.ptsPerSplit.toFixed(2)} pts/etapa</span>
          <span class="badge badge-gold">${item.T} Títulos</span>
          <span class="badge badge-silver">${item.V} Vices</span>
          <span class="badge badge-cyan">${item.PO} Outros PO</span>
          <span class="badge badge-emerald">${item.R1}× 1º Reg.</span>
          <span class="badge badge-indigo">${item.R2}× 2º Reg.</span>
        </div>
        <div class="profile-stat-grid">
          <div class="profile-stat-box"><small>Jogos (GP)</small><strong>${ca.gp || item.gamesPlayed || 0}</strong></div>
          <div class="profile-stat-box"><small>Vitórias / Derrotas</small><strong>${ca.gp ? `${ca.w}V – ${ca.l}D` : '—'}</strong></div>
          <div class="profile-stat-box"><small>Win Rate (W/GP)</small><strong>${ca.wr !== null && ca.wr !== undefined ? `${Number(ca.wr).toFixed(2)}%` : item.winRate !== null ? `${item.winRate.toFixed(2)}%` : '—'}</strong></div>
          <div class="profile-stat-box"><small>WR Média Aritmética</small><strong>${ca.wrArith !== null && ca.wrArith !== undefined ? `${Number(ca.wrArith).toFixed(2)}%` : '—'}</strong></div>
          <div class="profile-stat-box"><small>KDA Médio</small><strong>${fmt2(ca.kda)}</strong></div>
          <div class="profile-stat-box"><small>KP%</small><strong>${ca.kp !== null && ca.kp !== undefined ? `${fmt1(ca.kp)}%` : '—'}</strong></div>
          <div class="profile-stat-box"><small>CSPM</small><strong>${fmt1(ca.cspm)}</strong></div>
          <div class="profile-stat-box"><small>GPM</small><strong>${fmt0(ca.gpm)}</strong></div>
          <div class="profile-stat-box"><small>DPM</small><strong>${fmt0(ca.dpm)}</strong></div>
        </div>
        <div>
          <h3 style="margin:0 0 6px;font-size:0.88rem;color:var(--text-muted);">Histórico de Equipes (Liquipedia)</h3>
          <div class="team-hist-list">${teamHistHtml}</div>
        </div>
      </div>
    </div>
  `;

  // TAB 2: RESULTS (CBLOL & LTA)
  const resultsRowsHtml = resultsList.length
    ? resultsList
        .map((r) => {
          const sp = scoredByCode.get(r.code);
          const badges = sp
            ? sp.tags.map((t) => `<span class="badge ${tagLabels[t].cls}">${tagLabels[t].text}</span>`).join(' ')
            : '<span style="color:var(--text-muted)">—</span>';
          const scoreTxt = r.score ? `${esc(r.score)}${r.opp ? ` vs ${esc(r.opp)}` : ''}` : '—';
          return `
            <tr>
              <td><strong>${esc(r.code)}</strong></td>
              <td>${esc(r.tier || 'S-Tier')}</td>
              <td>${esc(r.name)}</td>
              <td><strong>${esc(r.place || '—')}</strong></td>
              <td>${esc(r.team || '—')}</td>
              <td>${scoreTxt}</td>
              <td>${badges}</td>
              <td class="num"><strong>${sp ? `+${fmtNum(sp.pts)}` : '0'}</strong></td>
            </tr>
          `;
        })
        .join('')
    : `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:18px;">Nenhum resultado registrado.</td></tr>`;

  const resultsPanelHtml = `
    <div class="liq-table-wrap">
      <table class="liq-table">
        <thead>
          <tr>
            <th>Etapa</th>
            <th>Tier</th>
            <th>Torneio (${esc(regionLabel)})</th>
            <th>Colocação</th>
            <th>Equipe</th>
            <th>Último Placar</th>
            <th>Conquistas</th>
            <th class="num">Pts</th>
          </tr>
        </thead>
        <tbody>${resultsRowsHtml}</tbody>
      </table>
    </div>
  `;

  // TAB 3: STATISTICS (Liquipedia Rabelo/Statistics model, CBLOL & LTA only, no Champions)
  const statsRowsHtml = statsList.length
    ? statsList
        .map(
          (s) => `
          <tr>
            <td>${esc(s.tier || 'S-Tier')}</td>
            <td><strong>${esc(s.name)}</strong></td>
            <td>${esc(s.team || '—')}</td>
            <td class="num">${s.gp}</td>
            <td class="num">${s.w}</td>
            <td class="num">${s.l}</td>
            <td class="num">${s.wr !== null && s.wr !== undefined ? `${Number(s.wr).toFixed(2)}%` : '—'}</td>
            <td class="num"><strong>${fmt2(s.kda)}</strong></td>
            <td class="num">${fmt2(s.k)}</td>
            <td class="num">${fmt2(s.d)}</td>
            <td class="num">${fmt2(s.a)}</td>
            <td class="num">${s.kp !== null && s.kp !== undefined ? `${fmt1(s.kp)}%` : '—'}</td>
            <td class="num">${fmt1(s.cspm)}</td>
            <td class="num">${fmt0(s.gpm)}</td>
            <td class="num">${fmt0(s.dpm)}</td>
            <td><span class="src-pill ${s.src === 'liquipedia' ? 'liq' : 'lp'}">${s.src === 'liquipedia' ? 'Liquipedia' : 'Leaguepedia'}</span></td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="16" style="text-align:center;color:var(--text-muted);padding:18px;">Sem estatísticas de partida detalhadas (etapas 2012–2013 não possuem scoreboard completo nas wikis).</td></tr>`;

  const statsFootHtml =
    ca.gp > 0
      ? `<tfoot>
          <tr>
            <td colspan="3">Média / Total na Carreira (${esc(regionLabel)})</td>
            <td class="num">${ca.gp}</td>
            <td class="num">${ca.w}</td>
            <td class="num">${ca.l}</td>
            <td class="num">${ca.wr !== null && ca.wr !== undefined ? `${Number(ca.wr).toFixed(2)}%` : '—'}</td>
            <td class="num">${fmt2(ca.kda)}</td>
            <td class="num">${fmt2(ca.k)}</td>
            <td class="num">${fmt2(ca.d)}</td>
            <td class="num">${fmt2(ca.a)}</td>
            <td class="num">${ca.kp !== null && ca.kp !== undefined ? `${fmt1(ca.kp)}%` : '—'}</td>
            <td class="num">${fmt1(ca.cspm)}</td>
            <td class="num">${fmt0(ca.gpm)}</td>
            <td class="num">${fmt0(ca.dpm)}</td>
            <td></td>
          </tr>
        </tfoot>`
      : '';

  const statisticsPanelHtml = `
    <div style="font-size:0.78rem;color:var(--text-muted);">
      Modelo oficial <strong>Liquipedia Statistics</strong> filtrado para <strong>${esc(regionLabel)}</strong> (sem campeões). Etapas recentes extraídas diretamente das páginas <code>Player Stats</code> da Liquipedia; etapas históricas calculadas dos scoreboards oficiais da Leaguepedia.
    </div>
    <div class="liq-table-wrap">
      <table class="liq-table">
        <thead>
          <tr>
            <th>Tier</th>
            <th>Tournament</th>
            <th>Team</th>
            <th class="num">GP</th>
            <th class="num">W</th>
            <th class="num">L</th>
            <th class="num">W%</th>
            <th class="num">KDA</th>
            <th class="num">K</th>
            <th class="num">D</th>
            <th class="num">A</th>
            <th class="num">KP%</th>
            <th class="num">CSPM</th>
            <th class="num">GPM</th>
            <th class="num">DPM</th>
            <th>Fonte</th>
          </tr>
        </thead>
        <tbody>${statsRowsHtml}</tbody>
        ${statsFootHtml}
      </table>
    </div>
  `;

  body.innerHTML = `
    <div class="profile-tabs" role="tablist" aria-label="Telas do perfil Liquipedia">
      <button type="button" role="tab" aria-selected="true" data-ptab="ptab-overview">Overview</button>
      <button type="button" role="tab" aria-selected="false" data-ptab="ptab-results">Results (${resultsList.length})</button>
      <button type="button" role="tab" aria-selected="false" data-ptab="ptab-statistics">Statistics (${statsList.length})</button>
    </div>
    <div id="ptab-overview" role="tabpanel">${overviewPanelHtml}</div>
    <div id="ptab-results" role="tabpanel" hidden>${resultsPanelHtml}</div>
    <div id="ptab-statistics" role="tabpanel" hidden>${statisticsPanelHtml}</div>
  `;

  body.querySelectorAll('.profile-tabs [role="tab"]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.dataset.ptab;
      body.querySelectorAll('.profile-tabs [role="tab"]').forEach((b) => {
        b.setAttribute('aria-selected', String(b.dataset.ptab === target));
      });
      ['ptab-overview', 'ptab-results', 'ptab-statistics'].forEach((pid) => {
        const panel = body.querySelector(`#${pid}`);
        if (panel) panel.hidden = pid !== target;
      });
    });
  });

  dialog.showModal();
}

function openImportDialog() {
  const dialog = document.getElementById('import-dialog');
  document.getElementById('schema-preview').textContent = JSON.stringify(SAMPLE_REGION_SCHEMA, null, 2);
  document.getElementById('import-feedback').textContent = '';
  dialog.showModal();
}

function selectTab(panelId) {
  state.activeTab = panelId;
  document.querySelectorAll('.tabs-bar [role="tab"]').forEach((tab) => {
    const selected = tab.dataset.panel === panelId;
    tab.setAttribute('aria-selected', String(selected));
    const panel = document.getElementById(tab.dataset.panel);
    if (panel) panel.hidden = !selected;
  });
}

function renderPresets() {
  const row = document.getElementById('preset-row');
  row.innerHTML = Object.entries(PRESETS)
    .map(
      ([key, p]) =>
        `<button type="button" class="preset-chip ${state.activePreset === key ? 'active' : ''}" data-preset="${key}">${esc(
          p.label
        )}</button>`
    )
    .join('');

  row.querySelectorAll('.preset-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.preset;
      state.activePreset = key;
      state.config = structuredClone(PRESETS[key].config);
      syncModulatorInputs();
      renderPresets();
      recomputeAndRender();
    });
  });
}

function syncModulatorInputs() {
  const w = state.config.weights;
  document.getElementById('w-title').value = w.title;
  document.getElementById('out-w-title').textContent = `${w.title} pts`;
  document.getElementById('w-vice').value = w.vice;
  document.getElementById('out-w-vice').textContent = `${w.vice} pts`;
  document.getElementById('w-playoffs').value = w.playoffs;
  document.getElementById('out-w-playoffs').textContent = `${w.playoffs} pt${w.playoffs === 1 ? '' : 's'}`;
  document.getElementById('w-reg1').value = w.reg1;
  document.getElementById('out-w-reg1').textContent = `${w.reg1} pts`;
  document.getElementById('w-reg2').value = w.reg2;
  document.getElementById('out-w-reg2').textContent = `${w.reg2} pt${w.reg2 === 1 ? '' : 's'}`;
  document.getElementById('w-wr').value = w.winRateBonusMax;
  document.getElementById('out-w-wr').textContent = w.winRateBonusMax > 0 ? `+${w.winRateBonusMax} pts` : 'Desativado';
  document.getElementById('year-min').value = state.config.yearMin;
  document.getElementById('year-max').value = state.config.yearMax;
  document.getElementById('out-years').textContent = `${state.config.yearMin}–${state.config.yearMax}`;
  document.getElementById('org-mode').value = state.config.orgMode;
  document.getElementById('sub-mode').value = state.config.subMode;
  const setWRange = (id, outId, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
    const out = document.getElementById(outId);
    if (out) out.textContent = `${val} pt${val === 1 ? '' : 's'}`;
  };
  setWRange('w-worlds-max', 'out-w-worlds-max', w.worldsMax ?? 1000);
  setWRange('w-msi-max', 'out-w-msi-max', w.msiMax ?? 550);
  setWRange('w-fst-max', 'out-w-fst-max', w.fstMax ?? 250);
  setWRange('w-ewc-max', 'out-w-ewc-max', w.ewcMax ?? 200);
  setWRange('w-reg-annual-max', 'out-w-reg-annual-max', w.regionalAnnualMax ?? 500);
  const dr = w.decayRate ?? 0.65;
  const drEl = document.getElementById('w-decay-rate');
  if (drEl) drEl.value = dr;
  const drOut = document.getElementById('out-w-decay-rate');
  if (drOut) drOut.textContent = dr.toFixed(2);
  const mp = (w.microBonusPct ?? 0.03) * 100;
  const mpEl = document.getElementById('w-micro-pct');
  if (mpEl) mpEl.value = mp;
  const mpOut = document.getElementById('out-w-micro-pct');
  if (mpOut) mpOut.textContent = `${mp.toFixed(1)}%`;
  const prevEl = document.getElementById('global-curve-preview');
  if (prevEl) {
    const wM = w.worldsMax ?? 1000;
    const mM = w.msiMax ?? 550;
    const fM = w.fstMax ?? 250;
    const eM = w.ewcMax ?? 200;
    const rM = w.regionalAnnualMax ?? 500;
    const sumYr = wM + mM + fM + eM;
    const curve = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => Math.round(wM * Math.pow(dr, k))).join(' → ');
    prevEl.textContent = `Escala anual: ${sumYr.toLocaleString('pt-BR')} Int + ${rM}×M_R Reg (proporção ${Math.round((sumYr / Math.max(1, sumYr + rM)) * 100)}/${Math.round((rM / Math.max(1, sumYr + rM)) * 100)}) · Curva Worlds: ${curve} · Ajuste de Era: ${state.config.eraAdjust !== false ? 'Ativo' : 'Fixo'}.`;
  }
  const incW = document.getElementById('include-worlds-global');
  if (incW) incW.checked = state.config.includeWorldsInGlobal !== false;
  const incM = document.getElementById('include-msi-global');
  if (incM) incM.checked = state.config.includeMSIInGlobal !== false;
  const incE = document.getElementById('include-ewc-global');
  if (incE) incE.checked = state.config.includeEWCInGlobal !== false;
  const incF = document.getElementById('include-fst-global');
  if (incF) incF.checked = state.config.includeFSTInGlobal !== false;
  const incR = document.getElementById('include-regional-global');
  if (incR) incR.checked = state.config.includeRegionalInGlobal !== false;
  const eraEl = document.getElementById('era-adjust-global');
  if (eraEl) eraEl.checked = state.config.eraAdjust !== false;
  const wRegEl = document.getElementById('weighted-regional-global');
  if (wRegEl) wRegEl.checked = state.config.useWeightedRegionalInGlobal !== false;
}

function bindSortableTable(tableId, sortObj, renderFn) {
  const table = document.getElementById(tableId);
  const status = document.getElementById('table-sort-status');
  table.tHead.querySelectorAll('th[data-key] > button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const th = btn.closest('th');
      const key = th.dataset.key;
      const nextDir =
        sortObj.key === key
          ? sortObj.dir === 'descending'
            ? 'ascending'
            : 'descending'
          : key === 'rank' || key === 'name'
          ? 'ascending'
          : 'descending';

      sortObj.key = key;
      sortObj.dir = nextDir;

      for (const h of table.tHead.rows[0].cells) h.removeAttribute('aria-sort');
      th.setAttribute('aria-sort', nextDir);
      renderFn();
      status.textContent = `Ordenado por ${btn.textContent.trim()}, ordem ${
        nextDir === 'ascending' ? 'crescente' : 'decrescente'
      }.`;
    });
  });
}

function initLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

function wireEvents() {
  // Tabs
  document.querySelectorAll('.tabs-bar [role="tab"]').forEach((tab) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.panel));
  });

  // Region selector
  document.getElementById('region-select').addEventListener('change', (e) => {
    state.selectedRegionId = e.target.value;
    recomputeAndRender();
  });

  // Modulator toggle
  const modBtn = document.getElementById('toggle-modulator-btn');
  const modPanel = document.getElementById('modulator-panel');
  modBtn.addEventListener('click', () => {
    const willOpen = modPanel.hidden;
    modPanel.hidden = !willOpen;
    modBtn.setAttribute('aria-expanded', String(willOpen));
  });

  document.getElementById('reset-modulator-btn').addEventListener('click', () => {
    state.activePreset = 'official';
    state.config = structuredClone(DEFAULT_CONFIG);
    syncModulatorInputs();
    renderPresets();
    recomputeAndRender();
  });

  // Weight sliders
  const bindRange = (id, field) => {
    document.getElementById(id).addEventListener('input', (e) => {
      state.activePreset = null;
      state.config.weights[field] = Number(e.target.value);
      syncModulatorInputs();
      renderPresets();
      recomputeAndRender();
    });
  };
  bindRange('w-title', 'title');
  bindRange('w-vice', 'vice');
  bindRange('w-playoffs', 'playoffs');
  bindRange('w-reg1', 'reg1');
  bindRange('w-reg2', 'reg2');
  bindRange('w-wr', 'winRateBonusMax');
  bindRange('w-worlds-max', 'worldsMax');
  bindRange('w-msi-max', 'msiMax');
  bindRange('w-fst-max', 'fstMax');
  bindRange('w-ewc-max', 'ewcMax');
  bindRange('w-reg-annual-max', 'regionalAnnualMax');
  bindRange('w-decay-rate', 'decayRate');
  document.getElementById('w-micro-pct')?.addEventListener('input', (e) => {
    state.activePreset = null;
    state.config.weights.microBonusPct = Number(e.target.value) / 100;
    syncModulatorInputs();
    renderPresets();
    recomputeAndRender();
  });

  document.getElementById('include-worlds-global')?.addEventListener('change', (e) => {
    state.config.includeWorldsInGlobal = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('include-msi-global')?.addEventListener('change', (e) => {
    state.config.includeMSIInGlobal = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('include-ewc-global')?.addEventListener('change', (e) => {
    state.config.includeEWCInGlobal = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('include-fst-global')?.addEventListener('change', (e) => {
    state.config.includeFSTInGlobal = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('include-regional-global')?.addEventListener('change', (e) => {
    state.config.includeRegionalInGlobal = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('era-adjust-global')?.addEventListener('change', (e) => {
    state.config.eraAdjust = e.target.checked;
    syncModulatorInputs();
    recomputeAndRender();
  });
  document.getElementById('weighted-regional-global')?.addEventListener('change', (e) => {
    state.config.useWeightedRegionalInGlobal = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('cr-year-select')?.addEventListener('change', (e) => {
    state.crYear = Number(e.target.value);
    renderRegionalCoefficientPanel();
  });
  document.getElementById('reg-inc-worlds')?.addEventListener('change', (e) => {
    state.config.includeWorldsInRegional = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('reg-inc-msi')?.addEventListener('change', (e) => {
    state.config.includeMSIInRegional = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('reg-inc-fst')?.addEventListener('change', (e) => {
    state.config.includeFSTInRegional = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('reg-inc-ewc')?.addEventListener('change', (e) => {
    state.config.includeEWCInRegional = e.target.checked;
    recomputeAndRender();
  });

  // Year filters & rule modes
  const updateYears = () => {
    state.activePreset = null;
    const minY = Math.max(2012, Math.min(2026, Number(document.getElementById('year-min').value) || 2012));
    const maxY = Math.max(minY, Math.min(2026, Number(document.getElementById('year-max').value) || 2026));
    state.config.yearMin = minY;
    state.config.yearMax = maxY;
    syncModulatorInputs();
    renderPresets();
    recomputeAndRender();
  };
  document.getElementById('year-min').addEventListener('change', updateYears);
  document.getElementById('year-max').addEventListener('change', updateYears);
  document.getElementById('org-mode').addEventListener('change', (e) => {
    state.activePreset = null;
    state.config.orgMode = e.target.value;
    renderPresets();
    recomputeAndRender();
  });
  document.getElementById('sub-mode').addEventListener('change', (e) => {
    state.activePreset = null;
    state.config.subMode = e.target.value;
    renderPresets();
    recomputeAndRender();
  });

  // Visual switches
  document.querySelectorAll('#visual-entity-switch button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#visual-entity-switch button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.visualEntity = btn.dataset.entity;
      renderVisualPanel();
    });
  });

  document.querySelectorAll('#visual-chart-switch button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#visual-chart-switch button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.visualChart = btn.dataset.chart;
      renderVisualPanel();
    });
  });

  document.getElementById('visual-metric-select').addEventListener('change', (e) => {
    state.visualMetric = e.target.value;
    renderVisualPanel();
  });

  document.getElementById('visual-limit-select').addEventListener('change', (e) => {
    state.visualLimit = Number(e.target.value);
    renderVisualPanel();
  });

  // Table searches & limits
  document.getElementById('org-search').addEventListener('input', (e) => {
    state.orgSearch = e.target.value;
    renderOrgsTable();
  });
  document.getElementById('org-limit').addEventListener('change', (e) => {
    state.orgLimit = Number(e.target.value);
    renderOrgsTable();
  });

  document.getElementById('player-search').addEventListener('input', (e) => {
    state.playerSearch = e.target.value;
    renderPlayersTable();
  });
  document.getElementById('player-limit').addEventListener('change', (e) => {
    state.playerLimit = e.target.value === 'ALL_DB' ? 'ALL_DB' : Number(e.target.value);
    renderPlayersTable();
  });

  document.getElementById('audit-search').addEventListener('input', (e) => {
    state.auditSearch = e.target.value;
    renderAuditTable();
  });

  // H2H switch
  document.querySelectorAll('#h2h-entity-switch button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#h2h-entity-switch button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.h2hEntity = btn.dataset.entity;
      renderH2HPanel();
    });
  });

  // Sortable tables
  bindSortableTable('orgs-table', state.orgSort, renderOrgsTable);
  bindSortableTable('players-table', state.playerSort, renderPlayersTable);

  // Import Region Modal
  document.getElementById('open-import-btn').addEventListener('click', openImportDialog);
  document.getElementById('world-import-btn').addEventListener('click', openImportDialog);

  document.getElementById('import-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById('import-json-text').value = await file.text();
  });

  document.getElementById('download-schema-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(SAMPLE_REGION_SCHEMA, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'region-template.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById('confirm-import-btn').addEventListener('click', () => {
    const fb = document.getElementById('import-feedback');
    try {
      const parsed = JSON.parse(document.getElementById('import-json-text').value);
      if (!parsed.regionId || !Array.isArray(parsed.events)) {
        throw new Error('O JSON precisa conter "regionId" e o array "events".');
      }
      upsertRegionDataset(parsed, true);
      state.selectedRegionId = parsed.regionId;
      renderRegionSelect();
      recomputeAndRender();
      document.getElementById('import-dialog').close();
    } catch (err) {
      fb.textContent = `Erro ao validar JSON: ${err.message}`;
    }
  });
}

// Bootstrap
loadCustomRegions();
initLightDismissFallback();
renderRegionSelect();
renderPresets();
syncModulatorInputs();
wireEvents();
recomputeAndRender();
