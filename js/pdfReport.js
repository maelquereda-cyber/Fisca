/**
 * Arbitrage Fiscal 2026 — Générateur de rapport PDF côté navigateur (@media print)
 * Produit un rapport structuré sur 3 pages A4 sans serveur ni dépendance externe.
 */
(function (global) {
  'use strict';

  function fmtEuro(val) {
    const rounded = Math.round(Number(val) || 0);
    const sign = rounded < 0 ? '-' : '';
    const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    return sign + digits + '\u00A0€';
  }

  function fmtSignedEuro(val) {
    const r = Math.round(Number(val) || 0);
    return (r > 0 ? '+' : '') + fmtEuro(r);
  }

  function fmtPct(rate, decimals) {
    const d = decimals === undefined ? 1 : decimals;
    return (rate * 100).toFixed(d).replace('.', ',') + ' %';
  }

  function fmtNumPct(val, decimals) {
    const d = decimals === undefined ? 1 : decimals;
    return Number(val).toFixed(d).replace('.', ',') + ' %';
  }

  /**
   * Construit le HTML complet du rapport imprimable (3 pages A4)
   */
  function buildReportHtml(sim, userEmail) {
    const p = sim.params;
    const today = new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    }).format(new Date());

    const pea = sim.finalEnvelopes.pea;
    const av = sim.finalEnvelopes.av;
    const per = sim.finalEnvelopes.per;
    const cto = sim.finalEnvelopes.cto;
    const abatementAv = p.situation === 'couple' ? 9200 : 4600;

    // ---- PAGE 1 : Synthèse & paramètres ----
    const summaryRows = ['pea', 'av', 'per', 'cto'].map((id) => {
      const env = sim.finalEnvelopes[id];
      const isWin = sim.winner.id === id;
      const taxDisplay = id === 'per'
        ? `${fmtEuro(env.taxesPaid)} (net : ${fmtEuro(Math.max(0, env.netFiscalCost))})`
        : fmtEuro(env.taxesPaid);
      return `
        <tr class="${isWin ? 'pr-row-win' : ''}">
          <td><strong>${env.name}</strong>${isWin ? ' ★' : ''}</td>
          <td class="num">${fmtEuro(env.grossBalance)}</td>
          <td class="num">${taxDisplay}</td>
          <td class="num">${fmtEuro(env.feeImpact)}</td>
          <td class="num"><strong>${fmtEuro(env.netCapital)}</strong></td>
          <td class="num">${fmtSignedEuro(env.netGain)}</td>
          <td class="num">${fmtPct(env.effectiveTaxRate, 1)}</td>
        </tr>
      `;
    }).join('');

    // ---- PAGE 2 : Tableau comparatif complet année par année ----
    const yearlyRows = sim.yearlySeries.map((pt) => {
      const envs = [pt.envelopes.pea, pt.envelopes.av, pt.envelopes.per, pt.envelopes.cto];
      const best = envs.reduce((a, b) => (b.netCapital > a.netCapital ? b : a));
      const tag = pt.year === 5 ? ' (Cap PEA)' : (pt.year === 8 ? ' (Cap AV)' : '');
      return `
        <tr class="${pt.year === p.horizon ? 'pr-row-win' : ''}">
          <td>An ${pt.year}${tag}</td>
          <td class="num">${fmtEuro(pt.totalContributed)}</td>
          <td class="num">${fmtEuro(pt.envelopes.pea.netCapital)}</td>
          <td class="num">${fmtEuro(pt.envelopes.av.netCapital)}</td>
          <td class="num">${fmtEuro(pt.envelopes.per.netCapital)}</td>
          <td class="num">${fmtEuro(pt.envelopes.cto.netCapital)}</td>
          <td><strong>${best.name}</strong></td>
        </tr>
      `;
    }).join('');

    // ---- PAGE 3 : Détail du calcul fiscal 2026 & recommandations ----
    const tmiNowPct = Math.round(p.tmiActuelle * 100);
    const tmiRetPct = Math.round(p.tmiRetraite * 100);
    const yearsToPurgeAv = av.grossGains > 0 ? Math.ceil(av.grossGains / abatementAv) : 0;

    const perVerdict = p.tmiActuelle > p.tmiRetraite
      ? `Favorable : votre baisse de TMI ${tmiNowPct}\u00A0% → ${tmiRetPct}\u00A0% crée un gain fiscal structurel à la sortie${p.perReinvest ? ', amplifié par le réinvestissement de l\'économie d\'IR.' : ' (attention : réinvestir l\'économie d\'IR augmenterait significativement le capital final).'}`
      : (p.tmiActuelle === p.tmiRetraite
        ? `Neutre à l'entrée/sortie : à TMI identique ${tmiNowPct}\u00A0% → ${tmiRetPct}\u00A0%, la rentabilité du PER repose uniquement sur l'effet de levier du réinvestissement de l'économie d'IR et reste sensible aux frais de gestion UC (${fmtNumPct(p.fraisGestion, 2)}/an).`
        : `Défavorable : votre hausse de TMI ${tmiNowPct}\u00A0% → ${tmiRetPct}\u00A0% pénalise la sortie en capital.`);

    const ownerBadge = userEmail ? ` · Destinataire : ${userEmail.replace(/[<>&"]/g, '')}` : '';

    return `
      <!-- ==================== PAGE 1 ==================== -->
      <section class="pr-page">
        <header class="pr-header">
          <div>
            <div class="pr-brand">ARBITRAGE FISCAL 2026</div>
            <h1 class="pr-title">Rapport d'optimisation patrimoniale</h1>
          </div>
          <div class="pr-meta">
            <div>Édité le ${today}</div>
            <div>Barème LFSS 2026 · PS 18,6 % / AV 17,2 %${ownerBadge}</div>
          </div>
        </header>

        <div class="pr-highlight-box">
          <div class="pr-kicker">Synthèse exécutive · Horizon ${p.horizon} an${p.horizon > 1 ? 's' : ''}</div>
          <div class="pr-headline">
            Enveloppe optimale : <strong>${sim.winner.name}</strong> — Capital net encaissé : <strong>${fmtEuro(sim.winner.netCapital)}</strong>
          </div>
          <p class="pr-sub">
            Total des versements : <strong>${fmtEuro(sim.totalContributed)}</strong> · Gain net après impôts et frais : <strong>${fmtSignedEuro(sim.winner.netGain)}</strong> · Avantage net vs CTO : <strong>${fmtSignedEuro(Math.max(0, sim.advantageVsCto))}</strong>.
          </p>
        </div>

        <h2 class="pr-h2">1. Paramètres de votre simulation</h2>
        <div class="pr-params-grid">
          <div class="pr-param"><span>Capital initial</span><strong>${fmtEuro(p.capitalInitial)}</strong></div>
          <div class="pr-param"><span>Versement mensuel</span><strong>${fmtEuro(p.versementMensuel)} / mois</strong></div>
          <div class="pr-param"><span>Horizon de placement</span><strong>${p.horizon} an${p.horizon > 1 ? 's' : ''}</strong></div>
          <div class="pr-param"><span>Rendement annuel brut</span><strong>${fmtNumPct(p.rendementBrut, 1)}</strong></div>
          <div class="pr-param"><span>Frais de gestion UC (AV/PER)</span><strong>${fmtNumPct(p.fraisGestion, 2)} / an</strong></div>
          <div class="pr-param"><span>Situation familiale</span><strong>${p.situation === 'couple' ? 'Couple (abatt. AV 9 200 €)' : 'Célibataire (abatt. AV 4 600 €)'}</strong></div>
          <div class="pr-param"><span>TMI actuelle / retraite</span><strong>${tmiNowPct} % → ${tmiRetPct} %</strong></div>
          <div class="pr-param"><span>Options PER &amp; CTO</span><strong>PER ${p.perReinvest ? 'réinvesti' : 'non réinvesti'} · CTO ${p.ctoTaxMode === 'bareme' ? 'Barème 2OP' : 'PFU 31,4 %'}</strong></div>
        </div>

        <h2 class="pr-h2">2. Comparatif synthétique à l'échéance (Année ${p.horizon})</h2>
        <table class="pr-table">
          <thead>
            <tr>
              <th>Enveloppe</th>
              <th class="num">Capital brut</th>
              <th class="num">Impôts payés</th>
              <th class="num">Impact frais</th>
              <th class="num">Capital net final</th>
              <th class="num">Gain net</th>
              <th class="num">Taux fiscal eff.</th>
            </tr>
          </thead>
          <tbody>
            ${summaryRows}
          </tbody>
        </table>

        <div class="pr-note-box">
          <strong>Lecture clé :</strong> L'impact des frais mesure la perte cumulée liée aux frais de gestion annuels sur unités de compte (${fmtNumPct(p.fraisGestion, 2)}/an), intérêts composés inclus, par rapport à une enveloppe sans frais de gestion annuels (PEA ou CTO en ligne).
        </div>

        <footer class="pr-footer">
          <span>Arbitrage Fiscal 2026 — Rapport généré localement (LFSS 2026)</span>
          <span>Page 1 / 3</span>
        </footer>
      </section>

      <!-- ==================== PAGE 2 ==================== -->
      <section class="pr-page">
        <header class="pr-header compact">
          <div class="pr-brand">ARBITRAGE FISCAL 2026 — TABLEAU ANNUEL DÉTAILLÉ</div>
          <div class="pr-meta">Sortie nette d'impôts à la fin de chaque année (An 1 à An ${p.horizon})</div>
        </header>

        <h2 class="pr-h2">3. Évolution année par année du capital net encaissé</h2>
        <p class="pr-intro-text">
          Chaque ligne indique le capital réellement encaissé en cas de rachat total à la fin de l'année considérée, après prise en compte des seuils fiscaux (5 ans pour le PEA, 8 ans pour l'Assurance-Vie) et des frais de gestion composés.
        </p>

        <table class="pr-table pr-table-dense">
          <thead>
            <tr>
              <th>Année</th>
              <th class="num">Total versé</th>
              <th class="num">PEA (net)</th>
              <th class="num">Assurance-Vie (net)</th>
              <th class="num">PER (net)</th>
              <th class="num">CTO (net)</th>
              <th>Gagnant</th>
            </tr>
          </thead>
          <tbody>
            ${yearlyRows}
          </tbody>
        </table>

        <footer class="pr-footer">
          <span>Arbitrage Fiscal 2026 — Simulation indicative</span>
          <span>Page 2 / 3</span>
        </footer>
      </section>

      <!-- ==================== PAGE 3 ==================== -->
      <section class="pr-page pr-page-last">
        <header class="pr-header compact">
          <div class="pr-brand">ARBITRAGE FISCAL 2026 — DÉTAIL FISCAL &amp; PLAN D'ACTION</div>
          <div class="pr-meta">Application stricte de la LFSS 2026</div>
        </header>

        <h2 class="pr-h2">4. Détail du calcul fiscal 2026 par enveloppe (Année ${p.horizon})</h2>
        <div class="pr-details-grid">
          <div class="pr-detail-card">
            <h3>PEA — ${fmtEuro(pea.netCapital)} nets</h3>
            <ul>
              <li>Plus-values brutes : <strong>${fmtEuro(pea.grossGains)}</strong></li>
              <li>Règle appliquée : ${pea.ruleSummary}</li>
              <li>Impôts prélevés : <strong>${fmtEuro(pea.taxesPaid)}</strong> (frais d'enveloppe : 0 €)</li>
              ${pea.capReached ? `<li><strong>Plafond atteint :</strong> ${fmtEuro(pea.overflowContributed)} versés au-delà des 150 000 € ont été simulés sur un CTO.</li>` : '<li>Plafond de 150 000 € de versements respecté sur toute la période.</li>'}
            </ul>
          </div>

          <div class="pr-detail-card">
            <h3>Assurance-Vie — ${fmtEuro(av.netCapital)} nets</h3>
            <ul>
              <li>Plus-values brutes (après frais UC) : <strong>${fmtEuro(av.grossGains)}</strong></li>
              <li>Prélèvements sociaux (17,2 % conservés) : <strong>${fmtEuro(av.psPaid || 0)}</strong></li>
              <li>Impôt sur le revenu : <strong>${fmtEuro(av.irPaid || 0)}</strong> ${p.horizon >= 8 ? `(abattement utilisé : ${fmtEuro(av.abatementUsed || 0)})` : '(rachat avant 8 ans : 12,8 %)'}</li>
              <li>Impact cumulé des frais (${fmtNumPct(p.fraisGestion, 2)}/an) : <strong>${fmtEuro(av.feeImpact)}</strong></li>
            </ul>
          </div>

          <div class="pr-detail-card">
            <h3>PER — ${fmtEuro(per.netCapital)} nets</h3>
            <ul>
              <li>Économie d'IR à l'entrée (TMI ${tmiNowPct} %) : <strong>+${fmtEuro(per.taxSavingEntry)}</strong></li>
              <li>IR à la sortie sur versements (TMI ${tmiRetPct} %) : <strong>${fmtEuro(per.irContributions)}</strong></li>
              <li>PFU 31,4 % sur les plus-values : <strong>${fmtEuro(per.pfuGains)}</strong></li>
              <li>Impact cumulé des frais (${fmtNumPct(p.fraisGestion, 2)}/an) : <strong>${fmtEuro(per.feeImpact)}</strong></li>
            </ul>
          </div>

          <div class="pr-detail-card">
            <h3>CTO — ${fmtEuro(cto.netCapital)} nets</h3>
            <ul>
              <li>Plus-values brutes : <strong>${fmtEuro(cto.grossGains)}</strong></li>
              <li>Régime simulé : ${cto.ruleSummary}</li>
              <li>Impôt sur le revenu : <strong>${fmtEuro(cto.irPaid || 0)}</strong> · PS (18,6 %) : <strong>${fmtEuro(cto.psPaid || 0)}</strong></li>
              <li>Total impôts : <strong>${fmtEuro(cto.taxesPaid)}</strong> (taux effectif : ${fmtPct(cto.effectiveTaxRate, 1)})</li>
            </ul>
          </div>
        </div>

        <h2 class="pr-h2">5. Pistes d'optimisation adaptées à votre profil</h2>
        <ul class="pr-reco-list">
          <li><strong>Priorité PEA :</strong> Tant que vos versements cumulés restent sous 150 000 € (300 000 € pour un couple avec 2 PEA), le PEA combine absence de frais de gestion d'enveloppe et exonération d'IR après 5 ans.</li>
          <li><strong>Fractionnement des rachats Assurance-Vie :</strong> En lissant vos rachats après 8 ans dans la limite de ${fmtEuro(abatementAv)} de gains par an${yearsToPurgeAv > 1 ? ` (environ ${yearsToPurgeAv} années pour purger ${fmtEuro(av.grossGains)} de gains)` : ''}, vous réduisez l'IR à 0 € tout en conservant les PS à 17,2 %.</li>
          <li><strong>Diagnostic PER :</strong> ${perVerdict}</li>
          <li><strong>Déclaration 2042 (case 2OP) :</strong> Avec une TMI actuelle à ${tmiNowPct} %, ${p.tmiActuelle <= 0.11 ? 'cocher la case 2OP est généralement plus avantageux que le PFU 31,4 % sur vos revenus mobiliers.' : 'conserver le PFU par défaut (ne pas cocher 2OP) est plus avantageux que le barème progressif.'}</li>
        </ul>

        <div class="pr-legal">
          <strong>Avertissement légal :</strong> Ce rapport constitue une simulation indicative à jour des taux de la LFSS 2026 (PFU 31,4 % dont 18,6 % de PS ; Assurance-Vie à 17,2 % de PS). Il repose sur des hypothèses constantes de rendement, de frais et de TMI, hors CEHR, IFI et plafonds individuels de déduction PER, et ne constitue pas un conseil fiscal ou financier personnalisé.
        </div>

        <footer class="pr-footer">
          <span>Arbitrage Fiscal 2026 — Document confidentiel généré côté navigateur</span>
          <span>Page 3 / 3</span>
        </footer>
      </section>
    `;
  }

  /**
   * Injecte le rapport dans #print-report et déclenche l'impression / enregistrement PDF
   */
  function printReport(sim, userEmail) {
    const container = document.getElementById('print-report');
    if (!container || !sim) return;

    container.innerHTML = buildReportHtml(sim, userEmail);

    const prevTitle = document.title;
    document.title = `Arbitrage-Fiscal-2026-Rapport-${sim.params.horizon}ans`;

    // Laisser le navigateur appliquer le DOM avant window.print()
    setTimeout(function () {
      window.print();
      setTimeout(function () {
        document.title = prevTitle;
      }, 500);
    }, 80);
  }

  global.ArbitrageFiscal = global.ArbitrageFiscal || {};
  global.ArbitrageFiscal.PdfReport = {
    buildReportHtml,
    printReport
  };
})(window);
