/**
 * Arbitrage Fiscal 2026 — Graphiques SVG interactifs sur mesure (zéro dépendance)
 */
(function (global) {
  'use strict';

  const ENVELOPE_META = {
    pea: { label: 'PEA', color: '#059669' },
    av:  { label: 'Assurance-Vie', color: '#2563EB' },
    per: { label: 'PER', color: '#6366F1' },
    cto: { label: 'CTO', color: '#D97706' },
    invested: { label: 'Capital versé', color: '#94A3B8', dashed: true }
  };

  function formatEuroShort(val) {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1000000) {
      return sign + (abs / 1000000).toFixed(1).replace('.', ',') + ' M€';
    }
    if (abs >= 10000) {
      return sign + Math.round(abs / 1000) + ' k€';
    }
    if (abs >= 1000) {
      return sign + (abs / 1000).toFixed(1).replace('.0', '').replace('.', ',') + ' k€';
    }
    return sign + Math.round(abs) + ' €';
  }

  function formatEuro(val) {
    const rounded = Math.round(Number(val) || 0);
    const sign = rounded < 0 ? '-' : '';
    const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    return sign + digits + '\u00A0€';
  }

  function niceMax(maxVal) {
    if (maxVal <= 0) return 10000;
    const magnitude = Math.pow(10, Math.floor(Math.log10(maxVal)));
    const normalized = maxVal / magnitude;
    let niceNorm;
    if (normalized <= 1.2) niceNorm = 1.2;
    else if (normalized <= 1.5) niceNorm = 1.5;
    else if (normalized <= 2) niceNorm = 2;
    else if (normalized <= 2.5) niceNorm = 2.5;
    else if (normalized <= 3) niceNorm = 3;
    else if (normalized <= 4) niceNorm = 4;
    else if (normalized <= 5) niceNorm = 5;
    else if (normalized <= 6) niceNorm = 6;
    else if (normalized <= 8) niceNorm = 8;
    else niceNorm = 10;
    return niceNorm * magnitude;
  }

  /**
   * 1. Courbe d'évolution du capital net d'impôt année par année
   */
  function renderEvolutionChart(container, simResult, visibleSeries) {
    if (!container || !simResult || !simResult.yearlySeries.length) return;

    const series = simResult.yearlySeries;
    const horizon = series.length;
    const keys = ['pea', 'av', 'per', 'cto', 'invested'].filter((k) => visibleSeries[k] !== false);

    // Dimensions responsives
    const width = Math.max(container.clientWidth || 680, 320);
    const height = width < 480 ? 270 : 310;
    const pad = { top: 28, right: 20, bottom: 38, left: 62 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    // Calcul du max Y parmi les séries visibles
    let rawMax = 0;
    series.forEach((pt) => {
      keys.forEach((k) => {
        const val = k === 'invested' ? pt.totalContributed : pt.envelopes[k].netCapital;
        if (val > rawMax) rawMax = val;
      });
    });
    const yMax = niceMax(rawMax * 1.06);
    const yTicks = 4;

    const xForYear = (year) => {
      if (horizon === 1) return pad.left + plotW / 2;
      return pad.left + ((year - 1) / (horizon - 1)) * plotW;
    };
    const yForVal = (val) => pad.top + plotH - (Math.max(0, val) / yMax) * plotH;

    // Construction des grilles Y
    let gridHtml = '';
    for (let i = 0; i <= yTicks; i++) {
      const val = (yMax / yTicks) * i;
      const y = yForVal(val);
      gridHtml += `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"
              stroke="${i === 0 ? '#CBD5E1' : '#E2E8F0'}" stroke-dasharray="${i === 0 ? '' : '3 4'}" stroke-width="1" />
        <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end"
              fill="#64748B" font-size="11" font-family="inherit">${formatEuroShort(val)}</text>
      `;
    }

    // Labels axe X
    let xLabelsHtml = '';
    const maxXLabels = width < 480 ? 5 : 8;
    const step = Math.max(1, Math.ceil(horizon / maxXLabels));
    for (let yr = 1; yr <= horizon; yr++) {
      if (yr === 1 || yr === horizon || yr % step === 0) {
        const x = xForYear(yr);
        xLabelsHtml += `
          <text x="${x.toFixed(1)}" y="${height - 12}" text-anchor="middle"
                fill="#64748B" font-size="11" font-family="inherit">An ${yr}</text>
        `;
      }
    }

    // Repères fiscaux 5 ans (PEA) et 8 ans (AV)
    let milestonesHtml = '';
    if (horizon >= 5 && horizon > 1) {
      const x5 = xForYear(5);
      milestonesHtml += `
        <line x1="${x5.toFixed(1)}" y1="${pad.top}" x2="${x5.toFixed(1)}" y2="${pad.top + plotH}"
              stroke="#059669" stroke-opacity="0.35" stroke-dasharray="4 3" stroke-width="1.2" />
        <g transform="translate(${x5.toFixed(1)}, ${pad.top - 8})">
          <rect x="-26" y="-13" width="52" height="17" rx="8.5" fill="#ECFDF5" stroke="#A7F3D0" stroke-width="1"/>
          <text x="0" y="-1.5" text-anchor="middle" fill="#047857" font-size="9.5" font-weight="600">PEA 5 ans</text>
        </g>
      `;
    }
    if (horizon >= 8 && horizon > 1) {
      const x8 = xForYear(8);
      // Éviter chevauchement avec PEA 5 ans sur grands horizons très serrés
      const offsetY = (xForYear(8) - xForYear(5) < 58) ? 10 : -8;
      milestonesHtml += `
        <line x1="${x8.toFixed(1)}" y1="${pad.top}" x2="${x8.toFixed(1)}" y2="${pad.top + plotH}"
              stroke="#2563EB" stroke-opacity="0.35" stroke-dasharray="4 3" stroke-width="1.2" />
        <g transform="translate(${x8.toFixed(1)}, ${pad.top + offsetY})">
          <rect x="-24" y="-13" width="48" height="17" rx="8.5" fill="#EFF6FF" stroke="#BFDBFE" stroke-width="1"/>
          <text x="0" y="-1.5" text-anchor="middle" fill="#1D4ED8" font-size="9.5" font-weight="600">AV 8 ans</text>
        </g>
      `;
    }

    // Aire douce sous le gagnant
    const winnerId = simResult.winner.id;
    let areaHtml = '';
    if (visibleSeries[winnerId] !== false && horizon > 1) {
      const topPts = series.map((pt) => `${xForYear(pt.year).toFixed(1)},${yForVal(pt.envelopes[winnerId].netCapital).toFixed(1)}`);
      const bottomRight = `${xForYear(horizon).toFixed(1)},${(pad.top + plotH).toFixed(1)}`;
      const bottomLeft = `${xForYear(1).toFixed(1)},${(pad.top + plotH).toFixed(1)}`;
      areaHtml = `
        <defs>
          <linearGradient id="winnerAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${ENVELOPE_META[winnerId].color}" stop-opacity="0.14" />
            <stop offset="100%" stop-color="${ENVELOPE_META[winnerId].color}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        <polygon points="${topPts.join(' ')} ${bottomRight} ${bottomLeft}" fill="url(#winnerAreaGrad)" />
      `;
    }

    // Courbes des séries
    let pathsHtml = '';
    // Dessiner 'invested' en premier pour qu'elle reste en arrière-plan
    const drawOrder = ['invested', 'cto', 'per', 'av', 'pea'].filter((k) => keys.includes(k));
    drawOrder.forEach((k) => {
      const meta = ENVELOPE_META[k];
      const pts = series.map((pt) => {
        const val = k === 'invested' ? pt.totalContributed : pt.envelopes[k].netCapital;
        return `${xForYear(pt.year).toFixed(1)},${yForVal(val).toFixed(1)}`;
      });

      if (horizon === 1) {
        const val = k === 'invested' ? series[0].totalContributed : series[0].envelopes[k].netCapital;
        pathsHtml += `<circle cx="${xForYear(1).toFixed(1)}" cy="${yForVal(val).toFixed(1)}" r="5" fill="${meta.color}" stroke="#FFFFFF" stroke-width="2" />`;
      } else {
        pathsHtml += `
          <polyline fill="none" stroke="${meta.color}" stroke-width="${k === 'invested' ? 1.8 : 2.5}"
                    stroke-linecap="round" stroke-linejoin="round"
                    ${meta.dashed ? 'stroke-dasharray="5 4"' : ''}
                    points="${pts.join(' ')}" />
        `;
      }
    });

    // Éléments de survol dynamiques
    const svgHtml = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Évolution du capital net d'impôt année par année">
        ${gridHtml}
        ${milestonesHtml}
        ${areaHtml}
        ${pathsHtml}
        ${xLabelsHtml}
        <g class="chart-hover-layer" style="display:none;">
          <line class="hover-line" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="3 3" />
          <g class="hover-dots"></g>
        </g>
        <rect class="chart-overlay" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair;" />
      </svg>
      <div class="chart-tooltip" style="display:none;"></div>
    `;

    container.innerHTML = svgHtml;

    // Interaction survol / tactile
    const svg = container.querySelector('svg');
    const overlay = container.querySelector('.chart-overlay');
    const hoverLayer = container.querySelector('.chart-hover-layer');
    const hoverLine = container.querySelector('.hover-line');
    const hoverDots = container.querySelector('.hover-dots');
    const tooltip = container.querySelector('.chart-tooltip');

    function updateHover(clientX) {
      const rect = svg.getBoundingClientRect();
      const relX = ((clientX - rect.left) / rect.width) * width;
      const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, relX));
      const idx = horizon === 1
        ? 0
        : Math.round(((clampedX - pad.left) / plotW) * (horizon - 1));
      const pt = series[Math.max(0, Math.min(horizon - 1, idx))];
      const px = xForYear(pt.year);

      hoverLayer.style.display = 'block';
      hoverLine.setAttribute('x1', px.toFixed(1));
      hoverLine.setAttribute('x2', px.toFixed(1));

      // Points sur les courbes
      let dotsHtml = '';
      keys.forEach((k) => {
        const val = k === 'invested' ? pt.totalContributed : pt.envelopes[k].netCapital;
        dotsHtml += `<circle cx="${px.toFixed(1)}" cy="${yForVal(val).toFixed(1)}" r="4.5" fill="${ENVELOPE_META[k].color}" stroke="#FFFFFF" stroke-width="2" />`;
      });
      hoverDots.innerHTML = dotsHtml;

      // Contenu de l'infobulle trié par capital net décroissant
      const envRows = ['pea', 'av', 'per', 'cto']
        .filter((k) => visibleSeries[k] !== false)
        .map((k) => ({ key: k, label: ENVELOPE_META[k].label, color: ENVELOPE_META[k].color, value: pt.envelopes[k].netCapital }))
        .sort((a, b) => b.value - a.value);

      let rowsHtml = envRows.map((row) => `
        <div class="tt-row">
          <span class="tt-label"><span class="tt-dot" style="background:${row.color}"></span>${row.label}</span>
          <span class="tt-val">${formatEuro(row.value)}</span>
        </div>
      `).join('');

      if (visibleSeries.invested !== false) {
        rowsHtml += `
          <div class="tt-row tt-divider">
            <span class="tt-label"><span class="tt-dot" style="background:${ENVELOPE_META.invested.color}"></span>Capital versé</span>
            <span class="tt-val tt-muted">${formatEuro(pt.totalContributed)}</span>
          </div>
        `;
      }

      const milestoneNote = pt.year === 5
        ? '<span class="tt-badge tt-badge-green">Cap PEA 5 ans</span>'
        : (pt.year === 8 ? '<span class="tt-badge tt-badge-blue">Cap AV 8 ans</span>' : '');

      tooltip.innerHTML = `
        <div class="tt-header">
          <span>Année ${pt.year} (sortie nette)</span>
          ${milestoneNote}
        </div>
        ${rowsHtml}
      `;
      tooltip.style.display = 'block';

      // Positionnement intelligent pour rester dans le conteneur
      const containerWidth = container.clientWidth;
      const ttWidth = tooltip.offsetWidth || 210;
      const screenX = (px / width) * containerWidth;
      let left = screenX + 14;
      if (left + ttWidth > containerWidth - 8) {
        left = Math.max(8, screenX - ttWidth - 14);
      }
      tooltip.style.left = `${left}px`;
      tooltip.style.top = '12px';
    }

    function hideHover() {
      hoverLayer.style.display = 'none';
      tooltip.style.display = 'none';
    }

    overlay.addEventListener('mousemove', (e) => updateHover(e.clientX));
    overlay.addEventListener('touchstart', (e) => {
      if (e.touches[0]) updateHover(e.touches[0].clientX);
    }, { passive: true });
    overlay.addEventListener('touchmove', (e) => {
      if (e.touches[0]) updateHover(e.touches[0].clientX);
    }, { passive: true });
    overlay.addEventListener('mouseleave', hideHover);
  }

  /**
   * 2. Histogramme comparatif : Gains nets vs Impôts vs Frais de gestion
   */
  function renderBreakdownChart(container, simResult) {
    if (!container || !simResult) return;

    const envOrder = ['pea', 'av', 'per', 'cto'];
    const items = envOrder.map((id) => {
      const env = simResult.finalEnvelopes[id];
      // Pour le PER, on affiche le coût fiscal net (si positif) ou l'impôt sortie vs économie dans l'infobulle
      const displayTax = id === 'per' ? Math.max(0, env.netFiscalCost) : env.taxesPaid;
      return {
        id,
        label: env.name,
        isWinner: simResult.winner.id === id,
        netGain: Math.max(0, env.netGain),
        taxes: displayTax,
        rawExitTax: env.taxesPaid,
        taxSavingEntry: env.taxSavingEntry || 0,
        fees: env.feeImpact
      };
    });

    const width = Math.max(container.clientWidth || 680, 320);
    const height = width < 480 ? 250 : 275;
    const pad = { top: 24, right: 16, bottom: 44, left: 62 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    let rawMax = 0;
    items.forEach((item) => {
      rawMax = Math.max(rawMax, item.netGain, item.taxes, item.fees);
    });
    const yMax = niceMax(rawMax * 1.15);
    const yTicks = 4;
    const yForVal = (val) => pad.top + plotH - (Math.max(0, val) / yMax) * plotH;

    let gridHtml = '';
    for (let i = 0; i <= yTicks; i++) {
      const val = (yMax / yTicks) * i;
      const y = yForVal(val);
      gridHtml += `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"
              stroke="${i === 0 ? '#CBD5E1' : '#E2E8F0'}" stroke-dasharray="${i === 0 ? '' : '3 4'}" stroke-width="1" />
        <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end"
              fill="#64748B" font-size="11" font-family="inherit">${formatEuroShort(val)}</text>
      `;
    }

    const groupWidth = plotW / items.length;
    const barGap = width < 480 ? 4 : 7;
    const barW = Math.min(32, Math.max(12, (groupWidth * 0.68 - barGap * 2) / 3));
    const totalGroupBarsW = barW * 3 + barGap * 2;

    const metrics = [
      { key: 'netGain', label: 'Gains nets', color: '#10B981' },
      { key: 'taxes', label: 'Impôts nets', color: '#EF4444' },
      { key: 'fees', label: 'Impact frais', color: '#F59E0B' }
    ];

    let barsHtml = '';
    items.forEach((item, idx) => {
      const groupCenter = pad.left + groupWidth * idx + groupWidth / 2;
      const startX = groupCenter - totalGroupBarsW / 2;

      // Zone interactive de groupe
      barsHtml += `
        <g class="bar-group" data-env="${item.id}" style="cursor:pointer;">
          <rect x="${(pad.left + groupWidth * idx + 4).toFixed(1)}" y="${pad.top}"
                width="${(groupWidth - 8).toFixed(1)}" height="${plotH}"
                rx="8" fill="transparent" class="bar-group-bg" />
      `;

      metrics.forEach((m, mIdx) => {
        const val = item[m.key];
        const barH = Math.max(val > 0 ? 3 : 0, (val / yMax) * plotH);
        const x = startX + mIdx * (barW + barGap);
        const y = pad.top + plotH - barH;
        const r = Math.min(4, barH / 2);

        barsHtml += `
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}"
                rx="${r}" fill="${m.color}" opacity="0.92" />
        `;

        // Étiquette au-dessus de la barre sur écran suffisant
        if (val > 0 && width >= 460) {
          barsHtml += `
            <text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle"
                  fill="#475569" font-size="9.5" font-weight="600" font-family="inherit">${formatEuroShort(val)}</text>
          `;
        }
      });

      // Nom de l'enveloppe + badge gagnant discret
      barsHtml += `
          <text x="${groupCenter.toFixed(1)}" y="${height - 20}" text-anchor="middle"
                fill="#0F172A" font-size="12" font-weight="600" font-family="inherit">${item.label}</text>
          ${item.isWinner ? `
            <text x="${groupCenter.toFixed(1)}" y="${height - 6}" text-anchor="middle"
                  fill="#059669" font-size="10" font-weight="600" font-family="inherit">★ Gagnant</text>
          ` : ''}
        </g>
      `;
    });

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Comparatif gains nets, impôts et impact des frais">
        ${gridHtml}
        ${barsHtml}
      </svg>
      <div class="chart-tooltip" style="display:none;"></div>
    `;

    const tooltip = container.querySelector('.chart-tooltip');
    const groups = container.querySelectorAll('.bar-group');

    groups.forEach((g) => {
      const envId = g.getAttribute('data-env');
      const item = items.find((i) => i.id === envId);
      const bg = g.querySelector('.bar-group-bg');

      const showTip = (e) => {
        bg.setAttribute('fill', '#F1F5F9');
        const extraPer = envId === 'per' && item.taxSavingEntry > 0
          ? `<div class="tt-note">Impôt sortie : ${formatEuro(item.rawExitTax)} · Économie entrée : -${formatEuro(item.taxSavingEntry)}</div>`
          : '';
        tooltip.innerHTML = `
          <div class="tt-header"><span>${item.label}</span></div>
          <div class="tt-row">
            <span class="tt-label"><span class="tt-dot" style="background:#10B981"></span>Gains nets encaissés</span>
            <span class="tt-val">${formatEuro(item.netGain)}</span>
          </div>
          <div class="tt-row">
            <span class="tt-label"><span class="tt-dot" style="background:#EF4444"></span>${envId === 'per' ? 'Coût fiscal net' : 'Impôts payés'}</span>
            <span class="tt-val">${formatEuro(item.taxes)}</span>
          </div>
          <div class="tt-row">
            <span class="tt-label"><span class="tt-dot" style="background:#F59E0B"></span>Impact cumulé frais</span>
            <span class="tt-val">${formatEuro(item.fees)}</span>
          </div>
          ${extraPer}
        `;
        tooltip.style.display = 'block';

        const rect = container.getBoundingClientRect();
        const ttW = tooltip.offsetWidth || 220;
        const mouseX = (e.clientX || (e.touches && e.touches[0].clientX) || rect.left) - rect.left;
        let left = mouseX + 14;
        if (left + ttW > rect.width - 8) {
          left = Math.max(8, mouseX - ttW - 14);
        }
        tooltip.style.left = `${left}px`;
        tooltip.style.top = '10px';
      };

      const hideTip = () => {
        bg.setAttribute('fill', 'transparent');
        tooltip.style.display = 'none';
      };

      g.addEventListener('mousemove', showTip);
      g.addEventListener('touchstart', showTip, { passive: true });
      g.addEventListener('mouseleave', hideTip);
    });
  }

  global.ArbitrageFiscal = global.ArbitrageFiscal || {};
  global.ArbitrageFiscal.Charts = {
    ENVELOPE_META,
    renderEvolutionChart,
    renderBreakdownChart
  };
})(window);
