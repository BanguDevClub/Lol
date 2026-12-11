import { getOrgColor } from '../data/regions.js';

export const SEGMENT_META = [
  { key: 'T', label: 'Títulos', color: '#f5b942' },
  { key: 'V', label: 'Vices', color: '#94a3b8' },
  { key: 'PO', label: 'Outros Playoffs', color: '#38bdf8' },
  { key: 'R1', label: '1º Regular', color: '#10b981' },
  { key: 'R2', label: '2º Regular', color: '#6366f1' },
  { key: 'WR', label: 'Bônus Win Rate', color: '#ec4899' },
];

const LINE_PALETTE = [
  '#f5b942', '#38bdf8', '#22c55e', '#f43f5e', '#a855f7', '#fb923c', '#2dd4bf', '#e2e8f0',
];

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtNum(v) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function fmtEff(v) {
  return Number(v || 0).toFixed(2);
}

/**
 * 1. Horizontal Stacked Bar Chart (supports all metrics: pts, ptsPerSplit, activeSplits, T, V, totalPO, winRate)
 */
export function renderStackedBarChart(container, items, weights, onSelect, metric = 'pts', limit = 15) {
  if (!items.length) {
    container.innerHTML = `<div class="empty-state">Nenhum dado encontrado para os filtros atuais.</div>`;
    return;
  }

  const metricDefs = {
    pts: { label: 'Pontos Totais', fn: (d) => d.pts, fmt: fmtNum, unit: 'pts', color: '#f5b942', stacked: true, perSplit: false },
    ptsPerSplit: { label: 'Pontos / Etapa', fn: (d) => d.ptsPerSplit, fmt: fmtEff, unit: 'pts/et', color: '#ec4899', stacked: true, perSplit: true },
    activeSplits: { label: 'Etapas Jogadas', fn: (d) => d.activeSplits, fmt: fmtNum, unit: 'etapas', color: '#a855f7', stacked: false },
    T: { label: 'Títulos', fn: (d) => d.T, fmt: fmtNum, unit: 'títulos', color: '#f5b942', stacked: false },
    V: { label: 'Vices', fn: (d) => d.V, fmt: fmtNum, unit: 'vices', color: '#94a3b8', stacked: false },
    totalPO: { label: 'Playoffs', fn: (d) => d.totalPO, fmt: fmtNum, unit: 'PO', color: '#38bdf8', stacked: false },
    winRate: { label: 'Taxa de Vitória', fn: (d) => d.winRate ?? 0, fmt: fmtNum, unit: '%', color: '#10b981', stacked: false },
    kda: { label: 'KDA Médio', fn: (d) => d.kda ?? 0, fmt: fmtEff, unit: 'KDA', color: '#2dd4bf', stacked: false, playerStat: true },
    dpm: { label: 'DPM (Dano/Min)', fn: (d) => d.dpm ?? 0, fmt: fmtNum, unit: 'DPM', color: '#f43f5e', stacked: false, playerStat: true },
    gpm: { label: 'GPM (Ouro/Min)', fn: (d) => d.gpm ?? 0, fmt: fmtNum, unit: 'GPM', color: '#f5b942', stacked: false, playerStat: true },
    cspm: { label: 'CSPM (Farm/Min)', fn: (d) => d.cspm ?? 0, fmt: fmtEff, unit: 'CS/m', color: '#38bdf8', stacked: false, playerStat: true },
    kp: { label: 'KP% (Part. Abates)', fn: (d) => d.kp ?? 0, fmt: fmtNum, unit: '%', color: '#a855f7', stacked: false, playerStat: true },
  };
  const def = metricDefs[metric] || metricDefs.pts;

  const sorted = [...items]
    .filter((d) => {
      if (metric === 'winRate') return d.winRate !== null;
      if (def.playerStat) return d[metric] !== null && d[metric] !== undefined;
      return true;
    })
    .sort((a, b) => def.fn(b) - def.fn(a) || b.pts - a.pts)
    .slice(0, limit);

  const maxVal = Math.max(...sorted.map(def.fn), 1);
  const showWR = weights.winRateBonusMax > 0;
  const isWorldsOnly = sorted.length > 0 && sorted.every((d) => (d.worldsPts || 0) === (d.basePts || 0) && (d.worldsPts || 0) > 0);
  const isMSIOnly = sorted.length > 0 && sorted.every((d) => (d.msiPts || 0) === (d.basePts || 0) && (d.msiPts || 0) > 0);
  const isEWCOnly = sorted.length > 0 && sorted.every((d) => (d.ewcPts || 0) === (d.basePts || 0) && (d.ewcPts || 0) > 0);
  const isFSTOnly = sorted.length > 0 && sorted.every((d) => (d.fstPts || 0) === (d.basePts || 0) && (d.fstPts || 0) > 0);
  const isSingleInt = isWorldsOnly || isMSIOnly || isEWCOnly || isFSTOnly;
  const hasWorldsMix = !isSingleInt && sorted.some((d) => (d.worldsPts || 0) > 0);
  const hasMSIMix = !isSingleInt && sorted.some((d) => (d.msiPts || 0) > 0);
  const hasEWCMix = !isSingleInt && sorted.some((d) => (d.ewcPts || 0) > 0);
  const hasFSTMix = !isSingleInt && sorted.some((d) => (d.fstPts || 0) > 0);
  const isWeightedMix = !isSingleInt && (hasWorldsMix || hasMSIMix || hasEWCMix || hasFSTMix);
  const hasRegMix = isWeightedMix && sorted.some((d) => (d.regPts || 0) > 0);
  const isExpRegOnly =
    !isSingleInt &&
    !isWeightedMix &&
    sorted.some((d) => {
      const rb = d.regPtsByKind;
      if (!rb) return false;
      const sumRb = (rb.T || 0) + (rb.V || 0) + (rb.PO || 0);
      return sumRb > 0 && Math.abs(sumRb - (d.basePts || 0)) < 1 && (d.R1 || 0) === 0 && (d.R2 || 0) === 0;
    });

  const WORLDS_LEGEND = [
    { key: 'WT', label: 'Campeão Worlds (k=0)', color: '#f5b942' },
    { key: 'WV', label: 'Vice Worlds (k=1)', color: '#94a3b8' },
    { key: 'WSF', label: 'Semifinal (k=2)', color: '#f43f5e' },
    { key: 'WQF', label: 'Quartas (k=3)', color: '#38bdf8' },
    { key: 'WM', label: 'Suíça / Grupos (k=4–6)', color: '#10b981' },
    { key: 'WPI', label: 'Play-In (k=7)', color: '#6366f1' },
    { key: 'WR', label: 'Bônus Win Rate', color: '#ec4899' },
  ];
  const MSI_LEGEND = [
    { key: 'MT', label: 'Campeão MSI (k=0)', color: '#f5b942' },
    { key: 'MV', label: 'Vice MSI (k=1)', color: '#94a3b8' },
    { key: 'MSF', label: '3º / 4º MSI (k=2 / 2,5)', color: '#38bdf8' },
    { key: 'MR', label: '5º–8º MSI (k=3–4)', color: '#10b981' },
    { key: 'MPI', label: 'Play-In MSI (k=5)', color: '#6366f1' },
    { key: 'WR', label: 'Bônus Win Rate', color: '#ec4899' },
  ];
  const EWC_LEGEND = [
    { key: 'ET', label: 'Campeão EWC', color: '#f5b942' },
    { key: 'EV', label: 'Vice EWC', color: '#94a3b8' },
    { key: 'ESF', label: '3º–4º EWC', color: '#10b981' },
    { key: 'ER', label: 'Quartas EWC', color: '#38bdf8' },
    { key: 'WR', label: 'Bônus Win Rate', color: '#ec4899' },
  ];
  const FST_LEGEND = [
    { key: 'FT', label: 'Campeão FST', color: '#f5b942' },
    { key: 'FV', label: 'Vice FST', color: '#94a3b8' },
    { key: 'FSF', label: '3º–4º FST', color: '#fb923c' },
    { key: 'FR', label: 'Fase de Grupos FST', color: '#38bdf8' },
    { key: 'WR', label: 'Bônus Win Rate', color: '#ec4899' },
  ];

  const activeLegend = isWorldsOnly
    ? WORLDS_LEGEND.filter((s) => s.key !== 'WR' || showWR)
    : isMSIOnly
    ? MSI_LEGEND.filter((s) => s.key !== 'WR' || showWR)
    : isEWCOnly
    ? EWC_LEGEND.filter((s) => s.key !== 'WR' || showWR)
    : isFSTOnly
    ? FST_LEGEND.filter((s) => s.key !== 'WR' || showWR)
    : isWeightedMix
    ? [
        ...(hasRegMix ? [{ key: 'REG', label: '🏛️ Regional (×M_R)', color: '#c89b3c' }] : []),
        ...(hasWorldsMix ? [{ key: 'W', label: '🏆 Worlds', color: '#f43f5e' }] : []),
        ...(hasMSIMix ? [{ key: 'M', label: '🌐 MSI', color: '#22d3ee' }] : []),
        ...(hasFSTMix ? [{ key: 'F', label: '🔥 First Stand', color: '#fb923c' }] : []),
        ...(hasEWCMix ? [{ key: 'E', label: '🇸🇦 EWC', color: '#34d399' }] : []),
        ...(showWR ? [{ key: 'WR', label: 'Bônus Win Rate', color: '#ec4899' }] : []),
      ]
    : isExpRegOnly
    ? [
        { key: 'T', label: 'Campeão (k=0 × M_R)', color: '#f5b942' },
        { key: 'V', label: 'Vice (k=1 × M_R)', color: '#94a3b8' },
        { key: 'PO', label: 'Playoffs (k≥2 × M_R)', color: '#38bdf8' },
        ...(showWR ? [{ key: 'WR', label: 'Bônus Win Rate', color: '#ec4899' }] : []),
      ]
    : [
        ...SEGMENT_META.filter((s) => s.key !== 'WR' || showWR),
      ];

  const legendHtml = def.stacked
    ? activeLegend
        .map(
          (s) =>
            `<span class="legend-item"><span class="legend-swatch" style="background:${s.color}"></span>${s.label}${
              def.perSplit ? ' / etapa' : ''
            }</span>`
        )
        .join('')
    : `<span class="legend-item"><span class="legend-swatch" style="background:${def.color}"></span>${def.label}</span>`;

  const rowsHtml = sorted
    .map((item, idx) => {
      const div = def.perSplit ? Math.max(1, item.activeSplits) : 1;
      let barsHtml = '';

      if (def.stacked) {
        const ib = item.intPtsByKind || {};
        const segs = isWorldsOnly
          ? [
              { key: 'WT', val: (ib.WT || 0) / div, count: item.WT || 0, color: '#f5b942', label: 'Campeão Worlds' },
              { key: 'WV', val: (ib.WV || 0) / div, count: item.WV || 0, color: '#94a3b8', label: 'Vice Worlds' },
              { key: 'WSF', val: (ib.WSF || 0) / div, count: item.WSF || 0, color: '#f43f5e', label: 'Semifinal' },
              { key: 'WQF', val: (ib.WQF || 0) / div, count: item.WQF || 0, color: '#38bdf8', label: 'Quartas' },
              { key: 'WM', val: (ib.WM || 0) / div, count: item.WM || 0, color: '#10b981', label: 'Suíça / Grupos' },
              { key: 'WPI', val: (ib.WPI || 0) / div, count: item.WPI || 0, color: '#6366f1', label: 'Play-In' },
              { key: 'WR', val: (item.wrBonus || 0) / div, count: item.winRate !== null ? `${item.winRate}%` : '—', color: '#ec4899', label: 'Bônus WR' },
            ].filter((s) => s.val > 0)
          : isMSIOnly
          ? [
              { key: 'MT', val: (ib.MT || 0) / div, count: item.MT || 0, color: '#f5b942', label: 'Campeão MSI' },
              { key: 'MV', val: (ib.MV || 0) / div, count: item.MV || 0, color: '#94a3b8', label: 'Vice MSI' },
              { key: 'MSF', val: (ib.MSF || 0) / div, count: item.MSF || 0, color: '#38bdf8', label: '3º / 4º MSI' },
              { key: 'MR', val: (ib.MR || 0) / div, count: item.MR || 0, color: '#10b981', label: '5º–8º MSI' },
              { key: 'MPI', val: (ib.MPI || 0) / div, count: item.MPI || 0, color: '#6366f1', label: 'Play-In MSI' },
              { key: 'WR', val: (item.wrBonus || 0) / div, count: item.winRate !== null ? `${item.winRate}%` : '—', color: '#ec4899', label: 'Bônus WR' },
            ].filter((s) => s.val > 0)
          : isEWCOnly
          ? [
              { key: 'ET', val: (ib.ET || 0) / div, count: item.ET || 0, color: '#f5b942', label: 'Campeão EWC' },
              { key: 'EV', val: (ib.EV || 0) / div, count: item.EV || 0, color: '#94a3b8', label: 'Vice EWC' },
              { key: 'ESF', val: (ib.ESF || 0) / div, count: item.ESF || 0, color: '#10b981', label: '3º–4º EWC' },
              { key: 'ER', val: (ib.ER || 0) / div, count: item.ER || 0, color: '#38bdf8', label: '5º–16º EWC' },
              { key: 'WR', val: (item.wrBonus || 0) / div, count: item.winRate !== null ? `${item.winRate}%` : '—', color: '#ec4899', label: 'Bônus WR' },
            ].filter((s) => s.val > 0)
          : isFSTOnly
          ? [
              { key: 'FT', val: (ib.FT || 0) / div, count: item.FT || 0, color: '#f5b942', label: 'Campeão FST' },
              { key: 'FV', val: (ib.FV || 0) / div, count: item.FV || 0, color: '#94a3b8', label: 'Vice FST' },
              { key: 'FSF', val: (ib.FSF || 0) / div, count: item.FSF || 0, color: '#fb923c', label: '3º–4º FST' },
              { key: 'FR', val: (ib.FR || 0) / div, count: item.FR || 0, color: '#38bdf8', label: 'Grupos FST (Piso)' },
              { key: 'WR', val: (item.wrBonus || 0) / div, count: item.winRate !== null ? `${item.winRate}%` : '—', color: '#ec4899', label: 'Bônus WR' },
            ].filter((s) => s.val > 0)
          : isWeightedMix
          ? [
              { key: 'REG', val: (item.regPts || 0) / div, count: `${item.T || 0}T/${item.V || 0}V Regional`, color: '#c89b3c', label: '🏛️ Regional (×M_R)' },
              { key: 'W', val: (item.worldsPts || 0) / div, count: `${item.WT || 0}T/${item.WV || 0}V Worlds`, color: '#f43f5e', label: '🏆 Worlds' },
              { key: 'M', val: (item.msiPts || 0) / div, count: `${item.MT || 0}T/${item.MV || 0}V MSI`, color: '#22d3ee', label: '🌐 MSI' },
              { key: 'F', val: (item.fstPts || 0) / div, count: `${item.FT || 0}T/${item.FV || 0}V First Stand`, color: '#fb923c', label: '🔥 First Stand' },
              { key: 'E', val: (item.ewcPts || 0) / div, count: `${item.ET || 0}T/${item.EV || 0}V EWC`, color: '#34d399', label: '🇸🇦 EWC' },
              {
                key: 'WR',
                val: (item.wrBonus || 0) / div,
                count: item.winRate !== null ? `${item.winRate}%` : '—',
                color: '#ec4899',
                label: 'Bônus WR',
              },
            ].filter((s) => s.val > 0)
          : isExpRegOnly
          ? [
              { key: 'T', val: (item.regPtsByKind?.T || 0) / div, count: item.T, color: '#f5b942', label: 'Campeão (×M_R)' },
              { key: 'V', val: (item.regPtsByKind?.V || 0) / div, count: item.V, color: '#94a3b8', label: 'Vice (×M_R)' },
              { key: 'PO', val: (item.regPtsByKind?.PO || 0) / div, count: item.PO, color: '#38bdf8', label: 'Playoffs (×M_R)' },
              {
                key: 'WR',
                val: (item.wrBonus || 0) / div,
                count: item.winRate !== null ? `${item.winRate}%` : '—',
                color: '#ec4899',
                label: 'Bônus WR',
              },
            ].filter((s) => s.val > 0)
          : [
              { key: 'T', val: (item.T * weights.title) / div, count: item.T, color: '#f5b942', label: 'Títulos' },
              { key: 'V', val: (item.V * weights.vice) / div, count: item.V, color: '#94a3b8', label: 'Vices' },
              { key: 'PO', val: (item.PO * weights.playoffs) / div, count: item.PO, color: '#38bdf8', label: 'Playoffs' },
              { key: 'R1', val: (item.R1 * weights.reg1) / div, count: item.R1, color: '#10b981', label: '1º Reg.' },
              { key: 'R2', val: (item.R2 * weights.reg2) / div, count: item.R2, color: '#6366f1', label: '2º Reg.' },
              {
                key: 'WR',
                val: (item.wrBonus || 0) / div,
                count: item.winRate !== null ? `${item.winRate}%` : '—',
                color: '#ec4899',
                label: 'Bônus WR',
              },
            ].filter((s) => s.val > 0);

        barsHtml = segs
          .map((s) => {
            const pct = (s.val / maxVal) * 100;
            const showLabel = pct >= 8;
            const txt = def.perSplit ? fmtEff(s.val) : fmtNum(s.val);
            return `<div class="bar-seg" style="width:${pct.toFixed(2)}%;background:${s.color}" title="${esc(
              `${item.name} — ${s.label}: +${txt} ${def.unit} (${s.count})`
            )}">${showLabel ? `<span>${txt}</span>` : ''}</div>`;
          })
          .join('');
      } else {
        const val = def.fn(item);
        const pct = (val / maxVal) * 100;
        barsHtml = `<div class="bar-seg" style="width:${pct.toFixed(2)}%;background:${def.color}" title="${esc(
          `${item.name} — ${def.label}: ${def.fmt(val)} ${def.unit}`
        )}">${pct >= 10 ? `<span>${def.fmt(val)}</span>` : ''}</div>`;
      }

      const wrBadge =
        item.winRate !== null
          ? `<span class="mini-wr" title="Win Rate real (${item.gamesPlayed} jogos)">${item.winRate}% WR</span>`
          : '';
      const effBadge = `<span class="mini-eff" title="Score Pontos/Tempo (${item.activeSplits} etapas jogadas)">${fmtEff(item.ptsPerSplit)}/et</span>`;

      return `
        <button type="button" class="hbar-row" data-id="${esc(item.id)}" aria-label="Ver detalhes de ${esc(item.name)}">
          <span class="hbar-rank">${idx + 1}º</span>
          <span class="hbar-name" title="${esc(item.name)}">
            <strong>${esc(item.name)}</strong>
            <small>${item.T}T · ${item.V}V · ${item.activeSplits} et ${effBadge} ${wrBadge}</small>
          </span>
          <span class="hbar-track">
            <span class="hbar-stack">${barsHtml}</span>
          </span>
          <span class="hbar-total">${def.fmt(def.fn(item))} <small>${def.unit}</small></span>
        </button>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="chart-legend">${legendHtml}</div>
    <div class="hbar-list">${rowsHtml}</div>
  `;

  container.querySelectorAll('.hbar-row').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = sorted.find((x) => x.id === btn.dataset.id);
      if (found && onSelect) onSelect(found);
    });
  });
}

/**
 * 2. Vertical Bar Chart by selectable metric (Pontos, Pontos/Etapa, Etapas, Títulos, Vices, Playoffs, Win Rate)
 */
export function renderVerticalBarChart(container, items, metric, onSelect, limit = 15) {
  if (!items.length) {
    container.innerHTML = `<div class="empty-state">Nenhum dado encontrado.</div>`;
    return;
  }

  const metricDefs = {
    pts: { label: 'Pontos Totais', fn: (d) => d.pts, fmt: fmtNum, suffix: '', color: '#f5b942' },
    ptsPerSplit: { label: 'Pontos / Etapa (Eficiência)', fn: (d) => d.ptsPerSplit, fmt: fmtEff, suffix: '', color: '#ec4899' },
    activeSplits: { label: 'Etapas Jogadas (Longevidade)', fn: (d) => d.activeSplits, fmt: fmtNum, suffix: '', color: '#a855f7' },
    T: { label: 'Títulos', fn: (d) => d.T, fmt: fmtNum, suffix: '', color: '#f5b942' },
    V: { label: 'Vice-campeonatos', fn: (d) => d.V, fmt: fmtNum, suffix: '', color: '#94a3b8' },
    totalPO: { label: 'Presenças em Playoffs', fn: (d) => d.totalPO, fmt: fmtNum, suffix: '', color: '#38bdf8' },
    winRate: { label: 'Taxa de Vitória (%)', fn: (d) => d.winRate ?? 0, fmt: fmtNum, suffix: '%', color: '#10b981' },
    kda: { label: 'KDA Médio (Liquipedia)', fn: (d) => d.kda ?? 0, fmt: fmtEff, suffix: '', color: '#2dd4bf', playerStat: true },
    dpm: { label: 'DPM — Dano por Minuto', fn: (d) => d.dpm ?? 0, fmt: fmtNum, suffix: '', color: '#f43f5e', playerStat: true },
    gpm: { label: 'GPM — Ouro por Minuto', fn: (d) => d.gpm ?? 0, fmt: fmtNum, suffix: '', color: '#f5b942', playerStat: true },
    cspm: { label: 'CSPM — Farm por Minuto', fn: (d) => d.cspm ?? 0, fmt: fmtEff, suffix: '', color: '#38bdf8', playerStat: true },
    kp: { label: 'KP% — Participação em Abates', fn: (d) => d.kp ?? 0, fmt: fmtNum, suffix: '%', color: '#a855f7', playerStat: true },
  };
  const def = metricDefs[metric] || metricDefs.pts;

  const sorted = [...items]
    .filter((d) => {
      if (metric === 'winRate') return d.winRate !== null;
      if (def.playerStat) return d[metric] !== null && d[metric] !== undefined;
      return true;
    })
    .sort((a, b) => def.fn(b) - def.fn(a) || b.pts - a.pts)
    .slice(0, limit);

  const maxVal = Math.max(...sorted.map(def.fn), 1);
  const W = 920;
  const H = 370;
  const padL = 48;
  const padR = 20;
  const padT = 30;
  const padB = 92;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const barStep = plotW / sorted.length;
  const barW = Math.min(44, barStep * 0.66);

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const y = padT + plotH * (1 - f);
      const val = def.fmt(maxVal * f);
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="svg-grid" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" class="svg-axis">${val}${def.suffix}</text>
      `;
    })
    .join('');

  const bars = sorted
    .map((d, i) => {
      const val = def.fn(d);
      const h = (val / maxVal) * plotH;
      const x = padL + i * barStep + (barStep - barW) / 2;
      const y = padT + plotH - h;
      const fill = d.regionId ? getOrgColor(d.name, i) : LINE_PALETTE[i % LINE_PALETTE.length];
      const barColor = metric === 'winRate' ? '#10b981' : metric === 'ptsPerSplit' ? '#ec4899' : metric === 'T' ? '#f5b942' : fill;
      const shortLbl = d.name.length > 13 ? d.name.slice(0, 12) + '…' : d.name;
      const valText = def.fmt(val);
      return `
        <g class="svg-bar-group" data-id="${esc(d.id)}" tabindex="0" role="button" aria-label="${esc(d.name)}: ${valText}${def.suffix}">
          <rect x="${x}" y="${y}" width="${barW}" height="${Math.max(h, 2)}" rx="5" fill="${barColor}" opacity="0.92" />
          <text x="${x + barW / 2}" y="${y - 7}" text-anchor="middle" class="svg-val">${valText}${def.suffix}</text>
          <text transform="translate(${x + barW / 2}, ${padT + plotH + 14}) rotate(-32)" text-anchor="end" class="svg-cat">${esc(shortLbl)}</text>
          <title>${esc(d.name)} — ${def.label}: ${valText}${def.suffix} (${fmtNum(d.pts)} pts em ${d.activeSplits} etapas)</title>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Gráfico de colunas: ${esc(def.label)}">
        ${gridLines}
        ${bars}
      </svg>
    </div>
  `;

  container.querySelectorAll('.svg-bar-group').forEach((g) => {
    const trigger = () => {
      const found = sorted.find((x) => x.id === g.dataset.id);
      if (found && onSelect) onSelect(found);
    };
    g.addEventListener('click', trigger);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        trigger();
      }
    });
  });
}

/**
 * 3. Cumulative Timeline Line Chart (Evolução Histórica 2012-2026)
 */
export function renderTimelineChart(container, items, timelineCodes, onSelect) {
  const top = items.slice(0, 8);
  if (!top.length || !timelineCodes.length) {
    container.innerHTML = `<div class="empty-state">Sem etapas suficientes para gerar a linha do tempo.</div>`;
    return;
  }

  const maxPts = Math.max(...top.map((d) => d.basePts), 5);
  const W = 960;
  const H = 390;
  const padL = 48;
  const padR = 135;
  const padT = 24;
  const padB = 58;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = timelineCodes.length;

  const xAt = (idx) => (n === 1 ? padL + plotW / 2 : padL + (idx / (n - 1)) * plotW);
  const yAt = (val) => padT + plotH - (val / maxPts) * plotH;

  const yGrid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const y = padT + plotH * (1 - f);
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="svg-grid" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" class="svg-axis">${Math.round(maxPts * f)}</text>
      `;
    })
    .join('');

  const stepX = Math.max(1, Math.ceil(n / 12));
  const xLabels = timelineCodes
    .map((code, i) => {
      if (i % stepX !== 0 && i !== n - 1) return '';
      const x = xAt(i);
      return `
        <line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" class="svg-grid-v" />
        <text transform="translate(${x}, ${padT + plotH + 14}) rotate(-30)" text-anchor="end" class="svg-axis">${esc(code)}</text>
      `;
    })
    .join('');

  // Resolve end-label vertical overlaps
  const endLabels = top.map((d, i) => ({
    item: d,
    color: d.regionId ? getOrgColor(d.name, i) : LINE_PALETTE[i % LINE_PALETTE.length],
    rawY: yAt(d.fullTimeline[n - 1]?.pts ?? 0),
    y: yAt(d.fullTimeline[n - 1]?.pts ?? 0),
  }));
  endLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) {
    if (endLabels[i].y - endLabels[i - 1].y < 16) {
      endLabels[i].y = endLabels[i - 1].y + 16;
    }
  }

  const linesSvg = endLabels
    .map(({ item, color, y }) => {
      const ptsStr = item.fullTimeline.map((pt, idx) => `${xAt(idx).toFixed(1)},${yAt(pt.pts).toFixed(1)}`).join(' ');
      const last = item.fullTimeline[n - 1];
      const lx = xAt(n - 1);
      const ly = yAt(last?.pts ?? 0);
      return `
        <g class="timeline-series" data-id="${esc(item.id)}">
          <polyline fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${ptsStr}" />
          <circle cx="${lx}" cy="${ly}" r="4" fill="${color}" />
          <text x="${lx + 8}" y="${y + 4}" fill="${color}" class="svg-end-label">${esc(item.name)} (${fmtNum(last?.pts ?? 0)})</text>
          <title>${esc(item.name)}: ${fmtNum(last?.pts ?? 0)} pts base (${item.T}T, ${item.V}V)</title>
        </g>
      `;
    })
    .join('');

  const legendHtml = endLabels
    .map(
      ({ item, color }) =>
        `<button type="button" class="legend-pill" data-id="${esc(item.id)}" style="--pill-c:${color}"><span class="legend-swatch" style="background:${color}"></span>${esc(item.name)}</button>`
    )
    .join('');

  container.innerHTML = `
    <div class="chart-legend interactive">${legendHtml}</div>
    <div class="svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Evolução histórica acumulada de pontos">
        ${yGrid}
        ${xLabels}
        ${linesSvg}
      </svg>
    </div>
  `;

  container.querySelectorAll('.legend-pill, .timeline-series').forEach((el) => {
    el.addEventListener('click', () => {
      const found = top.find((x) => x.id === el.dataset.id);
      if (found && onSelect) onSelect(found);
    });
  });
}

/**
 * 4. Scatter / Profile Plot (Longevidade em Playoffs vs. Títulos, tamanho = Pontos)
 */
export function renderScatterChart(container, items, onSelect) {
  const sample = items.slice(0, 25);
  if (!sample.length) {
    container.innerHTML = `<div class="empty-state">Sem dados suficientes.</div>`;
    return;
  }

  const maxX = Math.max(...sample.map((d) => d.totalPO), 5);
  const maxY = Math.max(...sample.map((d) => d.T), 3);
  const maxPts = Math.max(...sample.map((d) => d.pts), 1);

  const W = 920;
  const H = 380;
  const padL = 56;
  const padR = 30;
  const padT = 26;
  const padB = 50;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xAt = (v) => padL + (v / (maxX + 1)) * plotW;
  const yAt = (v) => padT + plotH - (v / (maxY + 0.6)) * plotH;

  let grid = '';
  for (let y = 0; y <= maxY; y++) {
    const py = yAt(y);
    grid += `<line x1="${padL}" y1="${py}" x2="${W - padR}" y2="${py}" class="svg-grid" />`;
    grid += `<text x="${padL - 10}" y="${py + 4}" text-anchor="end" class="svg-axis">${y}T</text>`;
  }
  const xStep = Math.max(1, Math.ceil(maxX / 8));
  for (let x = 0; x <= maxX; x += xStep) {
    const px = xAt(x);
    grid += `<line x1="${px}" y1="${padT}" x2="${px}" y2="${padT + plotH}" class="svg-grid-v" />`;
    grid += `<text x="${px}" y="${padT + plotH + 18}" text-anchor="middle" class="svg-axis">${x}</text>`;
  }

  // Slight deterministic jitter when two points share exact (totalPO, T)
  const seenPos = new Map();
  const dots = sample
    .map((d, i) => {
      const k = `${d.totalPO}-${d.T}`;
      const dup = seenPos.get(k) || 0;
      seenPos.set(k, dup + 1);
      const jx = dup ? ((dup % 2 === 1 ? 1 : -1) * Math.ceil(dup / 2) * 10) : 0;
      const jy = dup ? ((dup % 2 === 1 ? -1 : 1) * 7) : 0;
      const cx = xAt(d.totalPO) + jx;
      const cy = yAt(d.T) + jy;
      const r = 6 + (d.pts / maxPts) * 14;
      const fill = d.regionId ? getOrgColor(d.name, i) : LINE_PALETTE[i % LINE_PALETTE.length];
      const showLbl = i < 12 || d.T >= 3;
      return `
        <g class="scatter-dot" data-id="${esc(d.id)}" tabindex="0" role="button" aria-label="${esc(d.name)}: ${d.T} títulos, ${d.totalPO} playoffs, ${fmtNum(d.pts)} pts">
          <circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="${fill}" fill-opacity="0.72" stroke="${fill}" stroke-width="2" />
          ${showLbl ? `<text x="${cx}" y="${cy - r - 4}" text-anchor="middle" class="svg-dot-label">${esc(d.name)}</text>` : ''}
          <title>${esc(d.name)} — ${fmtNum(d.pts)} pts | ${d.T} Títulos | ${d.V} Vices | ${d.totalPO} Playoffs${d.winRate !== null ? ` | ${d.winRate}% WR` : ''}</title>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="scatter-caption">Eixo X: <strong>Participações em Playoffs</strong> · Eixo Y: <strong>Títulos</strong> · Tamanho da bolha: <strong>Pontuação Total</strong></div>
    <div class="svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Dispersão de Playoffs vs Títulos">
        ${grid}
        <text x="${padL + plotW / 2}" y="${H - 8}" text-anchor="middle" class="svg-axis-title">Participações em Playoffs</text>
        <text transform="translate(16, ${padT + plotH / 2}) rotate(-90)" text-anchor="middle" class="svg-axis-title">Títulos Conquistados</text>
        ${dots}
      </svg>
    </div>
  `;

  container.querySelectorAll('.scatter-dot').forEach((g) => {
    g.addEventListener('click', () => {
      const found = sample.find((x) => x.id === g.dataset.id);
      if (found && onSelect) onSelect(found);
    });
  });
}

/**
 * 4b. Efficiency Scatter Plot (Tempo em Etapas vs Pontos/Etapa, tamanho = Pontos Totais)
 */
export function renderEfficiencyScatterChart(container, items, onSelect) {
  const sample = items.slice(0, 28);
  if (!sample.length) {
    container.innerHTML = `<div class="empty-state">Sem dados suficientes para os filtros atuais.</div>`;
    return;
  }

  const maxX = Math.max(...sample.map((d) => d.activeSplits), 6);
  const maxY = Math.max(...sample.map((d) => d.ptsPerSplit), 3);
  const maxPts = Math.max(...sample.map((d) => d.pts), 1);

  const W = 920;
  const H = 390;
  const padL = 62;
  const padR = 30;
  const padT = 26;
  const padB = 52;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xAt = (v) => padL + (v / (maxX + 1.5)) * plotW;
  const yAt = (v) => padT + plotH - (v / (maxY * 1.15)) * plotH;

  let grid = '';
  for (let f = 0; f <= 4; f++) {
    const val = (maxY * 1.15 * f) / 4;
    const py = yAt(val);
    grid += `<line x1="${padL}" y1="${py}" x2="${W - padR}" y2="${py}" class="svg-grid" />`;
    grid += `<text x="${padL - 10}" y="${py + 4}" text-anchor="end" class="svg-axis">${val.toFixed(1)}</text>`;
  }
  const xStep = Math.max(1, Math.ceil(maxX / 8));
  for (let x = 0; x <= maxX; x += xStep) {
    const px = xAt(x);
    grid += `<line x1="${px}" y1="${padT}" x2="${px}" y2="${padT + plotH}" class="svg-grid-v" />`;
    grid += `<text x="${px}" y="${padT + plotH + 18}" text-anchor="middle" class="svg-axis">${x} et</text>`;
  }

  const seenPos = new Map();
  const dots = sample
    .map((d, i) => {
      const k = `${d.activeSplits}-${d.ptsPerSplit.toFixed(1)}`;
      const dup = seenPos.get(k) || 0;
      seenPos.set(k, dup + 1);
      const jx = dup ? ((dup % 2 === 1 ? 1 : -1) * Math.ceil(dup / 2) * 8) : 0;
      const jy = dup ? ((dup % 2 === 1 ? -1 : 1) * 7) : 0;
      const cx = xAt(d.activeSplits) + jx;
      const cy = yAt(d.ptsPerSplit) + jy;
      const r = 6 + (d.pts / maxPts) * 14;
      const fill = d.regionId ? getOrgColor(d.name, i) : LINE_PALETTE[i % LINE_PALETTE.length];
      const showLbl = i < 14 || d.ptsPerSplit >= 2.8;
      return `
        <g class="scatter-dot" data-id="${esc(d.id)}" tabindex="0" role="button" aria-label="${esc(d.name)}: ${fmtEff(d.ptsPerSplit)} pts/etapa em ${d.activeSplits} etapas">
          <circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="${fill}" fill-opacity="0.72" stroke="${fill}" stroke-width="2" />
          ${showLbl ? `<text x="${cx}" y="${cy - r - 4}" text-anchor="middle" class="svg-dot-label">${esc(d.name)}</text>` : ''}
          <title>${esc(d.name)} — ${fmtEff(d.ptsPerSplit)} pts/etapa | ${fmtNum(d.pts)} pts em ${d.activeSplits} etapas (${d.gamesPlayed} jogos${d.winRate !== null ? `, ${d.winRate}% WR` : ''})</title>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="scatter-caption">Eixo X: <strong>Etapas Jogadas (Tempo)</strong> · Eixo Y: <strong>Score Pontos / Etapa</strong> · Tamanho da bolha: <strong>Pontuação Total</strong></div>
    <div class="svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Eficiência Pontos por Tempo">
        ${grid}
        <text x="${padL + plotW / 2}" y="${H - 8}" text-anchor="middle" class="svg-axis-title">Etapas Disputadas na 1ª Divisão</text>
        <text transform="translate(16, ${padT + plotH / 2}) rotate(-90)" text-anchor="middle" class="svg-axis-title">Score Pontos / Etapa</text>
        ${dots}
      </svg>
    </div>
  `;

  container.querySelectorAll('.scatter-dot').forEach((g) => {
    g.addEventListener('click', () => {
      const found = sample.find((x) => x.id === g.dataset.id);
      if (found && onSelect) onSelect(found);
    });
  });
}

/**
 * 5. Head-to-Head Comparator (Compare 2-4 entities side-by-side)
 */
export function renderHeadToHead(container, selectedItems, timelineCodes, onSelect) {
  if (selectedItems.length < 2) {
    container.innerHTML = `<div class="empty-state">Selecione pelo menos 2 itens acima para comparar lado a lado.</div>`;
    return;
  }

  const hasPlayerStats = selectedItems.some((it) => it.kda !== null && it.kda !== undefined);
  const metrics = [
    { key: 'pts', label: 'Pontuação Total' },
    { key: 'ptsPerSplit', label: 'Pontos / Etapa (Eficiência)' },
    { key: 'activeSplits', label: 'Etapas Jogadas' },
    { key: 'T', label: 'Títulos' },
    { key: 'V', label: 'Vice-campeonatos' },
    { key: 'totalPO', label: 'Presenças em Playoffs' },
    { key: 'winRate', label: 'Taxa de Vitória (%)', suffix: '%' },
    ...(hasPlayerStats
      ? [
          { key: 'kda', label: 'KDA Médio' },
          { key: 'dpm', label: 'DPM (Dano/Min)' },
          { key: 'gpm', label: 'GPM (Ouro/Min)' },
          { key: 'cspm', label: 'CSPM (Farm/Min)' },
          { key: 'kp', label: 'KP% (Part. Abates)', suffix: '%' },
        ]
      : []),
  ];

  const cardsHtml = selectedItems
    .map((item, idx) => {
      const color = item.regionId ? getOrgColor(item.name, idx) : LINE_PALETTE[idx % LINE_PALETTE.length];
      return `
        <div class="h2h-card" style="--card-c:${color}">
          <div class="h2h-card-head">
            <span class="h2h-rank">#${item.rank}</span>
            <h3>${esc(item.name)}</h3>
            <span class="h2h-pts">${fmtNum(item.pts)} pts</span>
          </div>
          <div class="h2h-meta">${item.T}T · ${item.V}V · ${item.activeSplits} et · <strong>${fmtEff(item.ptsPerSplit)} pts/et</strong>${item.winRate !== null ? ` · ${item.winRate}% WR` : ''}</div>
        </div>
      `;
    })
    .join('');

  const barsHtml = metrics
    .map((m) => {
      const vals = selectedItems.map((it) => it[m.key] ?? 0);
      const maxV = Math.max(...vals, 1);
      const rowBars = selectedItems
        .map((it, idx) => {
          const val = it[m.key];
          const pct = val !== null && val !== undefined ? (val / maxV) * 100 : 0;
          const color = it.regionId ? getOrgColor(it.name, idx) : LINE_PALETTE[idx % LINE_PALETTE.length];
          return `
            <div class="h2h-bar-line">
              <span class="h2h-bar-name">${esc(it.name)}</span>
              <span class="h2h-bar-track"><span class="h2h-bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></span></span>
              <span class="h2h-bar-val">${val !== null && val !== undefined ? fmtNum(val) + (m.suffix || '') : '—'}</span>
            </div>
          `;
        })
        .join('');
      return `
        <div class="h2h-metric-block">
          <div class="h2h-metric-title">${m.label}</div>
          ${rowBars}
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="h2h-cards">${cardsHtml}</div>
    <div class="h2h-grid">${barsHtml}</div>
    <div class="h2h-timeline-wrap">
      <h4>Evolução Acumulada Comparativa</h4>
      <div id="h2h-timeline-slot"></div>
    </div>
  `;

  const slot = container.querySelector('#h2h-timeline-slot');
  renderTimelineChart(slot, selectedItems, timelineCodes, onSelect);
}
