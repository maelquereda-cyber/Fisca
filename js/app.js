/**
 * Arbitrage Fiscal 2026 — Contrôleur UI, Pré-remplissage URL & Export PDF
 */
(function (global) {
  'use strict';

  /**
   * Configuration de monétisation & bêta (0 € de serveur)
   * - checkoutUrl : collez votre Stripe Payment Link ou Lemon Squeezy (ex: 'https://buy.stripe.com/...')
   *   Configurez votre URL de succès vers 'https://votre-domaine.fr/?unlocked=1' pour débloquer le PDF au retour.
   * - betaEndpoint : optionnel, collez une URL Formspree / Brevo / Tally / webhook pour collecter les e-mails bêta.
   */
  const PAYMENT_CONFIG = {
    provider: 'Stripe / Lemon Squeezy',
    priceEur: 9,
    checkoutUrl: '',
    betaEndpoint: 'https://formspree.io/f/xwlbezlq'
  };

  const STORAGE_BETA_KEY = 'af2026_beta_email';

  const DEFAULT_STATE = {
    capitalInitial: 20000,
    versementMensuel: 500,
    horizon: 15,
    rendementBrut: 7.0,
    situation: 'celibataire',
    tmiActuelle: 0.30,
    tmiRetraite: 0.11,
    fraisGestion: 0.60,
    perReinvest: true,
    ctoTaxMode: 'pfu'
  };

  const DEFAULT_ARB_STATE = {
    dividendes: 5000,
    plusValuesCTO: 3000,
    plusValuesCrypto: 0,
    tmi: 0.11
  };

  let state = { ...DEFAULT_STATE };
  let arbState = { ...DEFAULT_ARB_STATE };
  let visibleSeries = { pea: true, av: true, per: true, cto: true, invested: true };
  let lastSimResult = null;
  let pdfUnlocked = false;
  let unlockedEmail = '';

  const { runSimulation, computeArbitrage2OP, Charts, PdfReport } = global.ArbitrageFiscal;

  // ==================== Formatters ====================
  function fmtEuro(val) {
    const rounded = Math.round(Number(val) || 0);
    const sign = rounded < 0 ? '-' : '';
    const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    return sign + digits + '\u00A0€';
  }

  function fmtSignedEuro(val) {
    const rounded = Math.round(val);
    const prefix = rounded > 0 ? '+' : '';
    return prefix + fmtEuro(rounded);
  }

  function fmtPct(rate, decimals = 1) {
    return (rate * 100).toFixed(decimals).replace('.', ',') + ' %';
  }

  function fmtNumPct(numVal, decimals = 1) {
    return Number(numVal).toFixed(decimals).replace('.', ',') + ' %';
  }

  // ==================== DOM Helpers ====================
  const $ = (id) => document.getElementById(id);

  function setActiveButton(containerId, value) {
    const container = $(containerId);
    if (!container) return;
    const buttons = container.querySelectorAll('button[data-value]');
    buttons.forEach((btn) => {
      const btnVal = btn.getAttribute('data-value');
      const match = String(btnVal) === String(value) ||
        (!isNaN(Number(btnVal)) && !isNaN(Number(value)) && Math.abs(Number(btnVal) - Number(value)) < 0.0001);
      btn.classList.toggle('active', match);
    });
  }

  function closestTmi(val) {
    const allowed = [0, 0.11, 0.30, 0.41, 0.45];
    const num = Number(val);
    if (isNaN(num)) return null;
    // Accepter 30 ou 0.30
    const normalized = num > 1 ? num / 100 : num;
    return allowed.reduce((prev, curr) =>
      Math.abs(curr - normalized) < Math.abs(prev - normalized) ? curr : prev
    );
  }

  // ==================== Pré-remplissage par paramètres URL ====================
  function applyUrlPrefill() {
    const params = new URLSearchParams(window.location.search);
    if (!params.toString()) return { initialTab: 'comparator', prefilled: false };

    let prefilled = false;
    let initialTab = 'comparator';

    const tab = params.get('tab');
    if (tab === 'arbitrage' || tab === 'comparator') {
      initialTab = tab;
      prefilled = true;
    }

    if (params.has('capital')) {
      const v = Number(params.get('capital'));
      if (!isNaN(v) && v >= 0) { state.capitalInitial = v; prefilled = true; }
    }
    if (params.has('monthly')) {
      const v = Number(params.get('monthly'));
      if (!isNaN(v) && v >= 0) { state.versementMensuel = v; prefilled = true; }
    }
    if (params.has('horizon')) {
      const v = Math.round(Number(params.get('horizon')));
      if (!isNaN(v) && v >= 1 && v <= 30) { state.horizon = v; prefilled = true; }
    }
    if (params.has('return')) {
      const v = Number(params.get('return'));
      if (!isNaN(v) && v >= 0 && v <= 15) { state.rendementBrut = v; prefilled = true; }
    }
    if (params.has('fees')) {
      const v = Number(params.get('fees'));
      if (!isNaN(v) && v >= 0 && v <= 2) { state.fraisGestion = v; prefilled = true; }
    }
    if (params.has('situation')) {
      const s = params.get('situation');
      if (s === 'couple' || s === 'celibataire') { state.situation = s; prefilled = true; }
    }
    if (params.has('tmiNow')) {
      const t = closestTmi(params.get('tmiNow'));
      if (t !== null) { state.tmiActuelle = t; prefilled = true; }
    }
    if (params.has('tmiRetire')) {
      const t = closestTmi(params.get('tmiRetire'));
      if (t !== null) { state.tmiRetraite = t; prefilled = true; }
    }
    if (params.has('perReinvest')) {
      const r = params.get('perReinvest');
      state.perReinvest = !(r === '0' || r === 'false');
      prefilled = true;
    }
    if (params.has('ctoMode')) {
      const m = params.get('ctoMode');
      if (m === 'bareme' || m === 'pfu') { state.ctoTaxMode = m; prefilled = true; }
    }

    // Paramètres onglet 2 (Arbitrage 2OP)
    if (params.has('dividendes')) {
      const v = Number(params.get('dividendes'));
      if (!isNaN(v) && v >= 0) { arbState.dividendes = v; prefilled = true; }
    }
    if (params.has('pvCto')) {
      const v = Number(params.get('pvCto'));
      if (!isNaN(v) && v >= 0) { arbState.plusValuesCTO = v; prefilled = true; }
    }
    if (params.has('crypto')) {
      const v = Number(params.get('crypto'));
      if (!isNaN(v) && v >= 0) { arbState.plusValuesCrypto = v; prefilled = true; }
    }
    if (params.has('tmi')) {
      const t = closestTmi(params.get('tmi'));
      if (t !== null) { arbState.tmi = t; prefilled = true; }
    }

    // Retour paiement Stripe / Lemon Squeezy (?unlocked=1)
    if (params.get('unlocked') === '1') {
      pdfUnlocked = true;
    }

    const label = params.get('scenario');
    if (prefilled && $('prefill-banner')) {
      $('prefill-banner').hidden = false;
      if (label) {
        $('prefill-banner-msg').textContent = `Scénario pré-rempli : « ${label} ». Ajustez librement les curseurs pour affiner votre situation.`;
      }
    }

    return { initialTab, prefilled, openModal: params.get('unlocked') === '1' };
  }

  // ==================== Sync Inputs ====================
  function syncComparatorControls() {
    $('input-capital').value = state.capitalInitial;
    $('range-capital').value = Math.min(200000, state.capitalInitial);

    $('input-monthly').value = state.versementMensuel;
    $('range-monthly').value = Math.min(3000, state.versementMensuel);

    $('range-horizon').value = state.horizon;
    $('val-horizon').textContent = state.horizon + (state.horizon > 1 ? ' ans' : ' an');

    $('range-return').value = state.rendementBrut;
    $('val-return').textContent = fmtNumPct(state.rendementBrut, 1);

    $('range-fees').value = state.fraisGestion;
    $('val-fees').textContent = fmtNumPct(state.fraisGestion, 2);

    $('toggle-per-reinvest').checked = state.perReinvest;

    setActiveButton('ctrl-situation', state.situation);
    setActiveButton('ctrl-tmi-now', state.tmiActuelle);
    setActiveButton('ctrl-tmi-retire', state.tmiRetraite);
    setActiveButton('ctrl-fee-presets', state.fraisGestion);
    setActiveButton('ctrl-cto-mode', state.ctoTaxMode);
  }

  function syncArbitrageControls() {
    $('arb-dividends').value = arbState.dividendes;
    $('arb-pv-cto').value = arbState.plusValuesCTO;
    $('arb-crypto').value = arbState.plusValuesCrypto;
    setActiveButton('ctrl-arb-tmi', arbState.tmi);
  }

  // ==================== Render Comparator ====================
  function renderComparator() {
    lastSimResult = runSimulation(state);
    const sim = lastSimResult;

    // 1. Bandeau gagnant
    $('summary-horizon').textContent = sim.params.horizon + (sim.params.horizon > 1 ? ' ans' : ' an');
    $('summary-invested').textContent = fmtEuro(sim.totalContributed);

    const articleMap = { pea: 'Le', av: "L'", per: 'Le', cto: 'Le' };
    const winArticle = articleMap[sim.winner.id] || 'Le';
    const winLabel = sim.winner.id === 'av' ? "L'Assurance-Vie" : `${winArticle} ${sim.winner.name}`;

    $('winner-headline').innerHTML = `${winLabel} est l'enveloppe gagnante avec <strong>${fmtEuro(sim.winner.netCapital)}</strong> nets encaissés`;

    let subtext = '';
    if (sim.winner.id !== 'cto' && sim.advantageVsCto > 0.5) {
      subtext = `Soit <strong>${fmtSignedEuro(sim.advantageVsCto)}</strong> de capital net supplémentaire par rapport au CTO, et <strong>${fmtSignedEuro(sim.advantageVsRunnerUp)}</strong> devant ${sim.runnerUp.name}.`;
    } else if (sim.advantageVsRunnerUp > 0.5) {
      subtext = `Soit <strong>${fmtSignedEuro(sim.advantageVsRunnerUp)}</strong> d'avance sur la deuxième enveloppe (${sim.runnerUp.name}).`;
    } else {
      subtext = `Égalité entre les enveloppes sur cet horizon avec les hypothèses saisies.`;
    }
    $('winner-subtext').innerHTML = subtext;

    // 2. Cartes des 4 enveloppes
    const order = ['pea', 'av', 'per', 'cto'];
    const rankMap = {};
    sim.ranking.forEach((item, idx) => {
      rankMap[item.id] = idx + 1;
    });

    const cardsHtml = order.map((id) => {
      const env = sim.finalEnvelopes[id];
      const meta = Charts.ENVELOPE_META[id];
      const isWinner = sim.winner.id === id && sim.winner.netCapital > sim.worst.netCapital;
      const rank = rankMap[id];

      let badgesHtml = isWinner
        ? '<span class="badge badge-winner">★ Gagnant net</span>'
        : `<span class="badge badge-rank">#${rank}</span>`;

      if (id === 'pea' && env.capReached) {
        badgesHtml += '<span class="badge badge-warn" title="Plafond PEA 150 000 € dépassé : excédent simulé en CTO">Plafond 150 k€ atteint</span>';
      }

      let statsHtml = '';
      if (id === 'per') {
        const netFiscalLabel = env.netFiscalCost < 0 ? 'Gain fiscal net' : 'Coût fiscal net';
        const netFiscalClass = env.netFiscalCost < 0 ? 'saving' : 'tax';
        const netFiscalDisplay = env.netFiscalCost < 0
          ? fmtSignedEuro(-env.netFiscalCost)
          : fmtEuro(env.netFiscalCost);

        statsHtml = `
          <div class="env-stat-item">
            <span class="env-stat-label">Économie IR entrée</span>
            <span class="env-stat-value saving">+${fmtEuro(env.taxSavingEntry)}</span>
          </div>
          <div class="env-stat-item">
            <span class="env-stat-label">Impôts à la sortie</span>
            <span class="env-stat-value tax">${fmtEuro(env.taxesPaid)}</span>
          </div>
          <div class="env-stat-item">
            <span class="env-stat-label">${netFiscalLabel}</span>
            <span class="env-stat-value ${netFiscalClass}">${netFiscalDisplay}</span>
          </div>
          <div class="env-stat-item">
            <span class="env-stat-label">Impact frais (${fmtNumPct(sim.params.fraisGestion, 2)}/an)</span>
            <span class="env-stat-value fee">${fmtEuro(env.feeImpact)}</span>
          </div>
        `;
      } else {
        statsHtml = `
          <div class="env-stat-item">
            <span class="env-stat-label">Impôts payés</span>
            <span class="env-stat-value tax">${fmtEuro(env.taxesPaid)}</span>
          </div>
          <div class="env-stat-item">
            <span class="env-stat-label">Taux fiscal effectif</span>
            <span class="env-stat-value">${fmtPct(env.effectiveTaxRate, 1)}</span>
          </div>
          <div class="env-stat-item">
            <span class="env-stat-label">Impact cumulé frais</span>
            <span class="env-stat-value ${env.feeImpact > 0 ? 'fee' : ''}">${fmtEuro(env.feeImpact)}</span>
          </div>
          <div class="env-stat-item">
            <span class="env-stat-label">Écart vs gagnant</span>
            <span class="env-stat-value">${isWinner ? 'Référence' : fmtSignedEuro(env.netCapital - sim.winner.netCapital)}</span>
          </div>
        `;
      }

      const gainSignClass = env.netGain < 0 ? 'negative' : '';
      const extraPerNote = id === 'per' && !sim.params.perReinvest && env.cashSavedUninvested > 0
        ? ` (dont ${fmtEuro(env.cashSavedUninvested)} d'IR économisé en cash)`
        : '';

      return `
        <article class="env-card ${isWinner ? 'is-winner' : ''}">
          <div class="env-card-top">
            <div class="env-title-wrap">
              <span class="env-dot" style="background:${meta.color}"></span>
              <div>
                <div class="env-name">${env.name}</div>
                <span class="env-subname">${env.fullName}</span>
              </div>
            </div>
            <div class="badges-col">${badgesHtml}</div>
          </div>

          <div class="env-main-metric">
            <div class="env-metric-label">Capital net réellement encaissé</div>
            <div class="card-big-value">${fmtEuro(env.netCapital)}</div>
            <div class="env-gain-line ${gainSignClass}">
              Gain net : ${fmtSignedEuro(env.netGain)}${extraPerNote}
            </div>
          </div>

          <div class="env-stats-grid">
            ${statsHtml}
          </div>

          <div class="env-rule-footer">${env.ruleSummary}</div>
        </article>
      `;
    }).join('');

    $('envelope-cards').innerHTML = cardsHtml;

    // 3. Graphiques
    renderCharts();

    // 4. Tableau aperçu (Teaser Freemium)
    renderTeaserTable(sim);
  }

  function renderCharts() {
    if (!lastSimResult) return;
    Charts.renderEvolutionChart($('chart-evolution'), lastSimResult, visibleSeries);
    Charts.renderBreakdownChart($('chart-breakdown'), lastSimResult);
  }

  function renderTeaserTable(sim) {
    const tbody = $('teaser-table-body');
    const series = sim.yearlySeries;
    const h = series.length;

    const visibleYears = new Set([1, h]);
    if (h > 5) visibleYears.add(5);
    if (h > 8) visibleYears.add(8);

    const sortedVisible = Array.from(visibleYears).sort((a, b) => a - b);
    let rowsHtml = '';

    sortedVisible.forEach((yr, idx) => {
      const pt = series[yr - 1];
      const isFinal = yr === h;
      const badge = yr === 5 ? ' · Cap PEA' : (yr === 8 ? ' · Cap AV' : '');

      if (isFinal && idx > 0 && yr - sortedVisible[idx - 1] > 1) {
        const sampleHidden = series[Math.min(h - 2, sortedVisible[idx - 1])];
        const hiddenCount = h - sortedVisible.length;
        rowsHtml += `
          <tr class="row-blurred" aria-hidden="true">
            <td>Année ${sampleHidden.year}</td>
            <td class="num">${fmtEuro(sampleHidden.totalContributed)}</td>
            <td class="num">${fmtEuro(sampleHidden.envelopes.pea.netCapital)}</td>
            <td class="num">${fmtEuro(sampleHidden.envelopes.av.netCapital)}</td>
            <td class="num">${fmtEuro(sampleHidden.envelopes.per.netCapital)}</td>
            <td class="num">${fmtEuro(sampleHidden.envelopes.cto.netCapital)}</td>
          </tr>
          <tr class="row-cta">
            <td colspan="6">
              <button type="button" class="btn-link open-export-modal" style="color:#2563EB;font-weight:600;">
                + ${hiddenCount} année${hiddenCount > 1 ? 's' : ''} détaillée${hiddenCount > 1 ? 's' : ''} disponibles dans le rapport PDF (Pages 2 &amp; 3) →
              </button>
            </td>
          </tr>
        `;
      }

      rowsHtml += `
        <tr class="${isFinal ? 'row-highlight' : ''}">
          <td>Année ${yr}${badge}</td>
          <td class="num">${fmtEuro(pt.totalContributed)}</td>
          <td class="num">${fmtEuro(pt.envelopes.pea.netCapital)}</td>
          <td class="num">${fmtEuro(pt.envelopes.av.netCapital)}</td>
          <td class="num">${fmtEuro(pt.envelopes.per.netCapital)}</td>
          <td class="num">${fmtEuro(pt.envelopes.cto.netCapital)}</td>
        </tr>
      `;
    });

    tbody.innerHTML = rowsHtml;
  }

  // ==================== Render Tab 2 : Arbitrage 2OP ====================
  function renderArbitrage2OP() {
    const res = computeArbitrage2OP(arbState);
    setActiveButton('ctrl-arb-tmi', arbState.tmi);

    const verdictCard = $('arb-verdict-card');
    if (res.totalMobilier <= 0) {
      verdictCard.className = 'verdict-card card verdict-neutral';
      verdictCard.innerHTML = `
        <div class="verdict-kicker">Arbitrage déclaration 2026</div>
        <div class="verdict-title">Saisissez vos dividendes ou plus-values mobilières</div>
        <p class="winner-subtext">Indiquez un montant à gauche pour savoir immédiatement si vous devez cocher la case 2OP.</p>
      `;
    } else if (res.recommend2OP) {
      verdictCard.className = 'verdict-card card verdict-bareme';
      verdictCard.innerHTML = `
        <div class="verdict-kicker">★ Recommandation 2026 · Barème progressif gagnant</div>
        <div class="verdict-title">Optez pour le barème progressif et économisez ${fmtEuro(res.mobSavings)}</div>
        <p class="winner-subtext">
          Avec une TMI à <strong>${Math.round(res.inputs.tmi * 100)} %</strong>, votre taux d'imposition effectif tombe à <strong>${fmtPct(res.bareme.effectiveRate, 2)}</strong> contre <strong>31,40 %</strong> au PFU.
        </p>
        <div class="verdict-action-box">
          <span class="checkbox-visual checked">✓</span>
          <span>Déclaration 2042 : <strong>Cochez la case 2OP</strong></span>
        </div>
      `;
    } else {
      verdictCard.className = 'verdict-card card verdict-pfu';
      verdictCard.innerHTML = `
        <div class="verdict-kicker">★ Recommandation 2026 · Flat Tax (PFU) gagnante</div>
        <div class="verdict-title">Conservez le PFU à 31,4 % et économisez ${fmtEuro(res.mobSavings)}</div>
        <p class="winner-subtext">
          Avec une TMI à <strong>${Math.round(res.inputs.tmi * 100)} %</strong>, le barème progressif vous coûterait <strong>${fmtPct(res.bareme.effectiveRate, 2)}</strong> contre <strong>31,40 %</strong> au PFU.
        </p>
        <div class="verdict-action-box">
          <span class="checkbox-visual unchecked">✕</span>
          <span>Déclaration 2042 : <strong>Ne cochez PAS la case 2OP</strong> (PFU appliqué par défaut)</span>
        </div>
      `;
    }

    const cryptoCard = $('arb-crypto-card');
    if (res.crypto.amount > 0) {
      cryptoCard.hidden = false;
      if (res.crypto.recommendBareme) {
        cryptoCard.innerHTML = `
          <strong>Crypto-actifs (${fmtEuro(res.crypto.amount)}) :</strong>
          À TMI ${Math.round(res.inputs.tmi * 100)} %, l'option barème (<strong>case 3CN</strong>, taux global ${fmtPct(res.inputs.tmi + 0.186, 1)}) vous fait économiser <strong>${fmtEuro(res.crypto.savings)}</strong> par rapport au PFU 31,4 % (impôt ${fmtEuro(res.crypto.baremeTotal)} vs ${fmtEuro(res.crypto.pfuTotal)}).
        `;
      } else {
        cryptoCard.innerHTML = `
          <strong>Crypto-actifs (${fmtEuro(res.crypto.amount)}) :</strong>
          Conservez le <strong>PFU à 31,4 %</strong> (ne cochez pas la case 3CN). Vous économisez <strong>${fmtEuro(res.crypto.savings)}</strong> par rapport au barème (${fmtEuro(res.crypto.pfuTotal)} d'impôt vs ${fmtEuro(res.crypto.baremeTotal)}).
        `;
      }
    } else {
      cryptoCard.hidden = true;
    }

    const pfuRecommended = res.totalMobilier > 0 && !res.recommend2OP;
    const barRecommended = res.totalMobilier > 0 && res.recommend2OP;

    $('arb-compare-grid').innerHTML = `
      <div class="arb-option-card ${pfuRecommended ? 'recommended' : ''}">
        <div class="arb-option-head">
          <h3>PFU / Flat Tax 2026 (31,4 %)</h3>
          ${pfuRecommended ? '<span class="badge badge-winner">Conseillé</span>' : '<span class="badge badge-rank">Par défaut</span>'}
        </div>
        <div class="arb-lines">
          <div class="arb-line"><span>Revenus bruts (Div. + PV CTO)</span><span class="num">${fmtEuro(res.totalMobilier)}</span></div>
          <div class="arb-line"><span>Abattement 40 % dividendes</span><span class="num">0 € (non applicable)</span></div>
          <div class="arb-line"><span>CSG déductible (6,8 %)</span><span class="num">0 € (non applicable)</span></div>
          <div class="arb-line"><span>Impôt sur le revenu (12,8 %)</span><span class="num val-tax">${fmtEuro(res.pfu.ir)}</span></div>
          <div class="arb-line"><span>Prélèvements sociaux (18,6 %)</span><span class="num val-tax">${fmtEuro(res.pfu.ps)}</span></div>
          <div class="arb-line total"><span>Total impôt (${fmtPct(res.pfu.effectiveRate, 2)})</span><span class="num val-tax">${fmtEuro(res.pfu.total)}</span></div>
          <div class="arb-line net-row"><span>Net réellement encaissé</span><span class="num val-good">${fmtEuro(res.pfu.net)}</span></div>
        </div>
      </div>

      <div class="arb-option-card ${barRecommended ? 'recommended' : ''}">
        <div class="arb-option-head">
          <h3>Barème progressif (Case 2OP)</h3>
          ${barRecommended ? '<span class="badge badge-winner">Conseillé</span>' : '<span class="badge badge-rank">Option 2OP</span>'}
        </div>
        <div class="arb-lines">
          <div class="arb-line"><span>Revenus bruts (Div. + PV CTO)</span><span class="num">${fmtEuro(res.totalMobilier)}</span></div>
          <div class="arb-line"><span>Abattement 40 % dividendes</span><span class="num val-good">-${fmtEuro(res.bareme.abatementDiv)}</span></div>
          <div class="arb-line"><span>CSG déductible (6,8 % × TMI)</span><span class="num val-good">-${fmtEuro(res.bareme.csgIrSaving)} d'IR</span></div>
          <div class="arb-line"><span>Impôt sur le revenu (TMI ${Math.round(res.inputs.tmi * 100)} %)</span><span class="num val-tax">${fmtEuro(res.bareme.ir)}</span></div>
          <div class="arb-line"><span>Prélèvements sociaux (18,6 %)</span><span class="num val-tax">${fmtEuro(res.bareme.ps)}</span></div>
          <div class="arb-line total"><span>Total impôt (${fmtPct(res.bareme.effectiveRate, 2)})</span><span class="num val-tax">${fmtEuro(res.bareme.total)}</span></div>
          <div class="arb-line net-row"><span>Net réellement encaissé</span><span class="num val-good">${fmtEuro(res.bareme.net)}</span></div>
        </div>
      </div>
    `;

    const matrixHtml = res.tmiMatrix.map((row) => {
      const isCurrent = Math.abs(row.tmi - res.inputs.tmi) < 0.001;
      const advice = row.tmi <= 0.11
        ? '<span class="badge badge-winner">Cocher 2OP</span>'
        : '<span class="badge badge-rank">Rester au PFU</span>';
      return `
        <tr class="${isCurrent ? 'row-highlight' : ''}">
          <td><strong>${Math.round(row.tmi * 100)} %</strong> ${isCurrent ? '← Votre TMI' : ''}</td>
          <td class="num">${fmtPct(row.pfuRate, 2)}</td>
          <td class="num" style="color:${row.divWinner === 'bareme' ? '#047857' : '#475569'};font-weight:${row.divWinner === 'bareme' ? '600' : '400'}">${fmtPct(row.divBaremeRate, 2)}</td>
          <td class="num" style="color:${row.pvWinner === 'bareme' ? '#047857' : '#475569'};font-weight:${row.pvWinner === 'bareme' ? '600' : '400'}">${fmtPct(row.pvBaremeRate, 2)}</td>
          <td class="num" style="color:${row.cryptoWinner === 'bareme' ? '#047857' : '#475569'};font-weight:${row.cryptoWinner === 'bareme' ? '600' : '400'}">${fmtPct(row.cryptoBaremeRate, 2)}</td>
          <td>${advice}</td>
        </tr>
      `;
    }).join('');

    $('arb-matrix-body').innerHTML = matrixHtml;
  }

  // ==================== Modal Freemium (Pages 2 & 3 floutées + Bêta + PDF) ====================
  function updateModalUnlockUi() {
    const betaForm = $('beta-access-form');
    const unlockedBox = $('pdf-unlocked-box');
    const checkoutBtn = $('btn-checkout');
    const orDivider = document.querySelector('.paywall-or');

    if (pdfUnlocked) {
      betaForm.hidden = true;
      if (orDivider) orDivider.hidden = true;
      checkoutBtn.hidden = true;
      unlockedBox.hidden = false;
      $('pdf-unlocked-text').innerHTML = unlockedEmail
        ? `Accès bêta activé pour <strong>${unlockedEmail.replace(/[<>&"]/g, '')}</strong>. Cliquez ci-dessous puis sélectionnez <strong>« Enregistrer au format PDF »</strong>.`
        : `Votre rapport PDF personnalisé (3 pages A4) est prêt. Cliquez ci-dessous puis sélectionnez <strong>« Enregistrer au format PDF »</strong>.`;
    } else {
      betaForm.hidden = false;
      if (orDivider) orDivider.hidden = false;
      checkoutBtn.hidden = false;
      unlockedBox.hidden = true;
    }
  }

  function openExportModal() {
    if (!lastSimResult) lastSimResult = runSimulation(state);
    const sim = lastSimResult;

    // Vérifier si l'utilisateur a déjà activé l'accès bêta dans ce navigateur
    try {
      const savedEmail = window.localStorage.getItem(STORAGE_BETA_KEY);
      if (savedEmail && !pdfUnlocked) {
        unlockedEmail = savedEmail;
        pdfUnlocked = true;
      }
    } catch (e) { /* localStorage bloqué : ignorer */ }

    $('modal-dynamic-summary').textContent =
      `Personnalisé pour votre simulation : ${fmtEuro(sim.params.capitalInitial)} initiaux + ${fmtEuro(sim.params.versementMensuel)}/mois sur ${sim.params.horizon} ans (${fmtNumPct(sim.params.rendementBrut, 1)} brut).`;
    $('modal-horizon-span').textContent = sim.params.horizon;

    // Page 1 (visible) : KPIs clés
    $('modal-preview-kpis').innerHTML = `
      <div class="preview-kpi">
        <span>Page 1 · Enveloppe optimale</span>
        <strong style="color:#059669">${sim.winner.name}</strong>
      </div>
      <div class="preview-kpi">
        <span>Capital net final</span>
        <strong>${fmtEuro(sim.winner.netCapital)}</strong>
      </div>
      <div class="preview-kpi">
        <span>Gain vs CTO</span>
        <strong style="color:#2563EB">${fmtSignedEuro(Math.max(0, sim.advantageVsCto))}</strong>
      </div>
    `;

    // Pages 2 & 3 (floutées dynamiquement avec les vrais chiffres)
    const sampleRows = sim.yearlySeries.slice(0, Math.min(8, sim.yearlySeries.length)).map((pt) => `
      <tr>
        <td>An ${pt.year}</td>
        <td>${fmtEuro(pt.envelopes.pea.netCapital)}</td>
        <td>${fmtEuro(pt.envelopes.av.netCapital)}</td>
        <td>${fmtEuro(pt.envelopes.per.netCapital)}</td>
        <td>${fmtEuro(pt.envelopes.cto.netCapital)}</td>
      </tr>
    `).join('');

    const av = sim.finalEnvelopes.av;
    const per = sim.finalEnvelopes.per;

    $('modal-blurred-preview').innerHTML = `
      <div class="blurred-page-sheet">
        <div class="sheet-badge">Aperçu Page 2 / 3 · Verrouillée</div>
        <div class="blurred-content">
          <div class="blurred-section-title">Tableau comparatif annuel complet (An 1 à An ${sim.params.horizon})</div>
          <table class="blurred-table">
            <thead>
              <tr><th>Année</th><th>PEA</th><th>AV</th><th>PER</th><th>CTO</th></tr>
            </thead>
            <tbody>${sampleRows}</tbody>
          </table>
        </div>
      </div>

      <div class="blurred-page-sheet">
        <div class="sheet-badge">Aperçu Page 3 / 3 · Verrouillée</div>
        <div class="blurred-content">
          <div class="blurred-section-title">Détail du calcul fiscal 2026 &amp; Plan d'optimisation</div>
          <p class="blurred-para">
            <strong>Assurance-Vie :</strong> PS conservés à 17,2 % (${fmtEuro(av.psPaid || 0)}) · IR net après abattement annuel ${sim.params.situation === 'couple' ? '9 200 €' : '4 600 €'} : ${fmtEuro(av.irPaid || 0)} · Impact cumulé frais UC : ${fmtEuro(av.feeImpact)}.
          </p>
          <p class="blurred-para">
            <strong>PER :</strong> Économie IR entrée (+${fmtEuro(per.taxSavingEntry)}) vs IR versements à la retraite (${fmtEuro(per.irContributions)}) et PFU 31,4 % sur gains (${fmtEuro(per.pfuGains)}).
          </p>
          <p class="blurred-para">
            <strong>Calendrier de rachats conseillé :</strong> Prioriser le PEA jusqu'au plafond de 150 000 €, puis fractionner les rachats AV après 8 ans pour purger les plus-values sans IR.
          </p>
        </div>
      </div>
    `;

    $('checkout-feedback').hidden = true;
    $('beta-error').hidden = true;
    updateModalUnlockUi();

    $('export-modal').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeExportModal() {
    $('export-modal').hidden = true;
    document.body.style.overflow = '';
  }

  function handleCheckoutClick() {
    const feedback = $('checkout-feedback');
    if (PAYMENT_CONFIG.checkoutUrl && PAYMENT_CONFIG.checkoutUrl.trim().startsWith('http')) {
      window.open(PAYMENT_CONFIG.checkoutUrl.trim(), '_blank', 'noopener,noreferrer');
      return;
    }

    feedback.hidden = false;
    feedback.innerHTML = `
      <strong>Paiement ${PAYMENT_CONFIG.priceEur} € prêt à connecter :</strong>
      collez votre lien <strong>Stripe Payment Link</strong> ou <strong>Lemon Squeezy</strong> dans <code>PAYMENT_CONFIG.checkoutUrl</code> (<code>js/app.js</code>), ou utilisez l'<strong>accès bêta gratuit</strong> ci-dessous pour tester immédiatement le rapport PDF 3 pages.
    `;
  }

  function handleBetaSubmit(e) {
    e.preventDefault();
    const input = $('input-beta-email');
    const errorEl = $('beta-error');
    const email = (input.value || '').trim();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

    if (!valid) {
      errorEl.textContent = 'Veuillez saisir une adresse e-mail valide (ex. prenom@domaine.fr).';
      errorEl.hidden = false;
      input.focus();
      return;
    }

    errorEl.hidden = true;
    unlockedEmail = email;
    pdfUnlocked = true;

    try {
      window.localStorage.setItem(STORAGE_BETA_KEY, email);
    } catch (err) { /* ignore */ }

    // Envoi asynchrone vers Formspree si configuré
    if (PAYMENT_CONFIG.betaEndpoint && PAYMENT_CONFIG.betaEndpoint.trim().startsWith('http')) {
      fetch(PAYMENT_CONFIG.betaEndpoint.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          email,
          _subject: 'Nouvel inscrit bêta — Arbitrage Fiscal 2026',
          source: 'arbitrage-fiscal-2026-beta',
          capitalInitial: state.capitalInitial,
          versementMensuel: state.versementMensuel,
          horizon: state.horizon,
          tmiActuelle: Math.round(state.tmiActuelle * 100) + ' %',
          winner: lastSimResult ? lastSimResult.winner.name : ''
        })
      }).catch(function () { /* non bloquant */ });
    }

    updateModalUnlockUi();
  }

  function handleDownloadPdf() {
    if (!lastSimResult) lastSimResult = runSimulation(state);
    closeExportModal();
    if (PdfReport && typeof PdfReport.printReport === 'function') {
      PdfReport.printReport(lastSimResult, unlockedEmail);
    }
  }

  // ==================== Navigation Onglets ====================
  function switchTab(tabName) {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.getAttribute('data-tab') === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    const isComp = tabName === 'comparator';
    $('tab-comparator').hidden = !isComp;
    $('tab-comparator').classList.toggle('active', isComp);
    $('tab-arbitrage').hidden = isComp;
    $('tab-arbitrage').classList.toggle('active', !isComp);

    if (isComp) {
      requestAnimationFrame(renderCharts);
    } else {
      renderArbitrage2OP();
    }
  }

  // ==================== Binding des événements ====================
  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });

    if ($('btn-dismiss-prefill')) {
      $('btn-dismiss-prefill').addEventListener('click', () => {
        $('prefill-banner').hidden = true;
      });
    }

    // Capital initial
    $('input-capital').addEventListener('input', (e) => {
      state.capitalInitial = Math.max(0, Number(e.target.value) || 0);
      $('range-capital').value = Math.min(200000, state.capitalInitial);
      renderComparator();
    });
    $('range-capital').addEventListener('input', (e) => {
      state.capitalInitial = Number(e.target.value);
      $('input-capital').value = state.capitalInitial;
      renderComparator();
    });

    // Versement mensuel
    $('input-monthly').addEventListener('input', (e) => {
      state.versementMensuel = Math.max(0, Number(e.target.value) || 0);
      $('range-monthly').value = Math.min(3000, state.versementMensuel);
      renderComparator();
    });
    $('range-monthly').addEventListener('input', (e) => {
      state.versementMensuel = Number(e.target.value);
      $('input-monthly').value = state.versementMensuel;
      renderComparator();
    });

    // Horizon
    $('range-horizon').addEventListener('input', (e) => {
      state.horizon = Number(e.target.value);
      $('val-horizon').textContent = state.horizon + (state.horizon > 1 ? ' ans' : ' an');
      renderComparator();
    });

    // Rendement brut
    $('range-return').addEventListener('input', (e) => {
      state.rendementBrut = Number(e.target.value);
      $('val-return').textContent = fmtNumPct(state.rendementBrut, 1);
      renderComparator();
    });

    // Frais de gestion UC
    $('range-fees').addEventListener('input', (e) => {
      state.fraisGestion = Number(e.target.value);
      $('val-fees').textContent = fmtNumPct(state.fraisGestion, 2);
      setActiveButton('ctrl-fee-presets', state.fraisGestion);
      renderComparator();
    });
    $('ctrl-fee-presets').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      state.fraisGestion = Number(btn.getAttribute('data-value'));
      $('range-fees').value = state.fraisGestion;
      $('val-fees').textContent = fmtNumPct(state.fraisGestion, 2);
      setActiveButton('ctrl-fee-presets', state.fraisGestion);
      renderComparator();
    });

    // Situation familiale
    $('ctrl-situation').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      state.situation = btn.getAttribute('data-value');
      setActiveButton('ctrl-situation', state.situation);
      renderComparator();
    });

    // TMI actuelle
    $('ctrl-tmi-now').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      state.tmiActuelle = Number(btn.getAttribute('data-value'));
      setActiveButton('ctrl-tmi-now', state.tmiActuelle);
      renderComparator();
    });

    // TMI retraite
    $('ctrl-tmi-retire').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      state.tmiRetraite = Number(btn.getAttribute('data-value'));
      setActiveButton('ctrl-tmi-retire', state.tmiRetraite);
      renderComparator();
    });

    // PER réinvestissement
    $('toggle-per-reinvest').addEventListener('change', (e) => {
      state.perReinvest = e.target.checked;
      renderComparator();
    });

    // Mode CTO (PFU / Barème)
    $('ctrl-cto-mode').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      state.ctoTaxMode = btn.getAttribute('data-value');
      setActiveButton('ctrl-cto-mode', state.ctoTaxMode);
      renderComparator();
    });

    // Réinitialiser
    $('btn-reset-params').addEventListener('click', () => {
      state = { ...DEFAULT_STATE };
      if ($('prefill-banner')) $('prefill-banner').hidden = true;
      syncComparatorControls();
      renderComparator();
    });

    // Légende interactive courbe d'évolution
    $('evolution-legend').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-series]');
      if (!btn) return;
      const key = btn.getAttribute('data-series');
      visibleSeries[key] = !visibleSeries[key];
      const anyVisible = Object.values(visibleSeries).some(Boolean);
      if (!anyVisible) {
        visibleSeries[key] = true;
        return;
      }
      btn.classList.toggle('active', visibleSeries[key]);
      Charts.renderEvolutionChart($('chart-evolution'), lastSimResult, visibleSeries);
    });

    // Onglet 2 : Arbitrage 2OP
    $('arb-dividends').addEventListener('input', (e) => {
      arbState.dividendes = Math.max(0, Number(e.target.value) || 0);
      renderArbitrage2OP();
    });
    $('arb-pv-cto').addEventListener('input', (e) => {
      arbState.plusValuesCTO = Math.max(0, Number(e.target.value) || 0);
      renderArbitrage2OP();
    });
    $('arb-crypto').addEventListener('input', (e) => {
      arbState.plusValuesCrypto = Math.max(0, Number(e.target.value) || 0);
      renderArbitrage2OP();
    });
    $('ctrl-arb-tmi').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      arbState.tmi = Number(btn.getAttribute('data-value'));
      renderArbitrage2OP();
    });

    // Modale Freemium & Bêta & PDF
    document.addEventListener('click', (e) => {
      if (e.target.closest('.open-export-modal')) {
        openExportModal();
      }
    });
    $('btn-close-modal').addEventListener('click', closeExportModal);
    $('export-modal').addEventListener('click', (e) => {
      if (e.target === $('export-modal')) closeExportModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('export-modal').hidden) {
        closeExportModal();
      }
    });
    $('btn-checkout').addEventListener('click', handleCheckoutClick);
    $('beta-access-form').addEventListener('submit', handleBetaSubmit);
    $('btn-download-pdf').addEventListener('click', handleDownloadPdf);

    // Redimensionnement fluide des graphiques
    let resizeRaf = null;
    window.addEventListener('resize', () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (!$('tab-comparator').hidden) renderCharts();
      });
    });
  }

  // ==================== Init ====================
  function init() {
    const prefillInfo = applyUrlPrefill();
    syncComparatorControls();
    syncArbitrageControls();
    bindEvents();
    renderComparator();
    renderArbitrage2OP();
    if (prefillInfo.initialTab === 'arbitrage') {
      switchTab('arbitrage');
    }
    if (prefillInfo.openModal) {
      openExportModal();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
