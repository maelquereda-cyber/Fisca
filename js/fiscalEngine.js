/**
 * Arbitrage Fiscal 2026 — Moteur de calcul fiscal (LFSS 2026)
 * Toutes les règles fiscales françaises 2026 centralisées et documentées.
 */
(function (global) {
  'use strict';

  const FISCAL_2026 = {
    // Prélèvements sociaux 2026 (LFSS 2026)
    PS_STANDARD: 0.186,        // 18,6 % (CTO, PEA, PER, Crypto)
    PS_ASSURANCE_VIE: 0.172,   // 17,2 % conservé sur l'Assurance-Vie

    // Impôt sur le revenu forfaitaire (PFU)
    IR_PFU: 0.128,             // 12,8 %
    PFU_TOTAL: 0.314,          // 31,4 % (12,8 % + 18,6 %)
    PFU_AV_BEFORE_8Y: 0.30,    // 30,0 % (12,8 % + 17,2 %)

    // Barème progressif (case 2OP)
    DIVIDEND_ABATEMENT: 0.40,  // Abattement de 40 % sur les dividendes
    CSG_DEDUCTIBLE: 0.068,     // 6,8 % de CSG déductible (dividendes & PV mobilières)

    // PEA
    PEA_DEPOSIT_CAP: 150000,   // Plafond de versements individuel 150 000 €
    PEA_MATURITY_YEARS: 5,

    // Assurance-Vie (versements post-27/09/2017)
    AV_MATURITY_YEARS: 8,
    AV_ABATEMENT_SINGLE: 4600,
    AV_ABATEMENT_COUPLE: 9200,
    AV_REDUCED_IR_THRESHOLD: 150000,
    AV_IR_REDUCED: 0.075,      // 7,5 % (+ 17,2 % PS = 24,7 %)
    AV_IR_STANDARD: 0.128,     // 12,8 % (+ 17,2 % PS = 30,0 %)

    // Tranches marginales d'imposition (TMI)
    TMI_OPTIONS: [0, 0.11, 0.30, 0.41, 0.45]
  };

  /**
   * Calcule l'impôt sur les plus-values d'un Compte-Titres Ordinaire (CTO)
   */
  function computeCtoTax(gains, mode, tmi) {
    if (gains <= 0) {
      return { ir: 0, ps: 0, total: 0, effectiveRate: 0 };
    }
    const ps = gains * FISCAL_2026.PS_STANDARD;
    let ir = 0;

    if (mode === 'bareme') {
      // Plus-values mobilières au barème : 6,8 % de CSG déductible
      const effectiveIrBase = gains * (1 - FISCAL_2026.CSG_DEDUCTIBLE);
      ir = Math.max(0, effectiveIrBase * tmi);
    } else {
      ir = gains * FISCAL_2026.IR_PFU;
    }

    const total = ir + ps;
    return {
      ir,
      ps,
      total,
      effectiveRate: gains > 0 ? total / gains : 0
    };
  }

  /**
   * Calcule l'impôt sur un rachat total d'Assurance-Vie (primes post-27/09/2017)
   */
  function computeAvTax(gains, totalContributed, year, situation) {
    if (gains <= 0) {
      return { ir: 0, ps: 0, total: 0, effectiveRate: 0, abatementUsed: 0 };
    }

    const ps = gains * FISCAL_2026.PS_ASSURANCE_VIE;
    let ir = 0;
    let abatementUsed = 0;

    if (year < FISCAL_2026.AV_MATURITY_YEARS) {
      ir = gains * FISCAL_2026.IR_PFU;
    } else {
      const abatement = situation === 'couple'
        ? FISCAL_2026.AV_ABATEMENT_COUPLE
        : FISCAL_2026.AV_ABATEMENT_SINGLE;

      const ratioUnderCap = totalContributed > 0
        ? Math.min(1, FISCAL_2026.AV_REDUCED_IR_THRESHOLD / totalContributed)
        : 1;

      const gainsUnderCap = gains * ratioUnderCap;
      const gainsOverCap = gains - gainsUnderCap;

      // Article 125-0 A du CGI : l'abattement s'impute en priorité sur la fraction à 7,5 %
      const abatementOnReduced = Math.min(abatement, gainsUnderCap);
      const remainingAbatement = abatement - abatementOnReduced;
      const abatementOnStandard = Math.min(remainingAbatement, gainsOverCap);
      abatementUsed = abatementOnReduced + abatementOnStandard;

      const irReduced = Math.max(0, gainsUnderCap - abatementOnReduced) * FISCAL_2026.AV_IR_REDUCED;
      const irStandard = Math.max(0, gainsOverCap - abatementOnStandard) * FISCAL_2026.AV_IR_STANDARD;
      ir = irReduced + irStandard;
    }

    const total = ir + ps;
    return {
      ir,
      ps,
      total,
      effectiveRate: gains > 0 ? total / gains : 0,
      abatementUsed
    };
  }

  /**
   * Simulation complète sur 1 à 30 ans pour les 4 enveloppes fiscales
   */
  function runSimulation(params) {
    const capitalInitial = Math.max(0, Number(params.capitalInitial) || 0);
    const versementMensuel = Math.max(0, Number(params.versementMensuel) || 0);
    const horizon = Math.min(30, Math.max(1, Math.round(Number(params.horizon) || 15)));
    const rendementBrut = Math.max(0, Number(params.rendementBrut) || 0) / 100;
    const fraisGestion = Math.max(0, Number(params.fraisGestion) || 0) / 100;
    const situation = params.situation === 'couple' ? 'couple' : 'celibataire';
    const tmiActuelle = Math.max(0, Math.min(0.45, Number(params.tmiActuelle) || 0));
    const tmiRetraite = Math.max(0, Math.min(0.45, Number(params.tmiRetraite) || 0));
    const perReinvest = params.perReinvest !== false;
    const ctoTaxMode = params.ctoTaxMode === 'bareme' ? 'bareme' : 'pfu';

    // Facteurs de capitalisation mensuels
    const monthlyGrossFactor = Math.pow(1 + rendementBrut, 1 / 12);
    const monthlyFeeFactor = Math.pow(1 - fraisGestion, 1 / 12);
    const monthlyNetFeeFactor = monthlyGrossFactor * monthlyFeeFactor;

    // Facteur de levier fiscal du PER si réinvestissement à effort net identique
    const perLeverage = perReinvest ? 1 / (1 - tmiActuelle) : 1;

    // États initiaux
    let totalContributed = capitalInitial;
    let grossNoFeeBalance = capitalInitial;

    // PEA (plafonné à 150 000 € de versements ; excédent routé vers CTO)
    let peaContributed = Math.min(capitalInitial, FISCAL_2026.PEA_DEPOSIT_CAP);
    let peaBalance = peaContributed;
    let peaOverflowContributed = Math.max(0, capitalInitial - FISCAL_2026.PEA_DEPOSIT_CAP);
    let peaOverflowBalance = peaOverflowContributed;

    // CTO (0 % frais de gestion enveloppe)
    let ctoBalance = capitalInitial;

    // Assurance-Vie (frais de gestion UC annuels)
    let avBalance = capitalInitial;
    let avDirectFees = 0;

    // PER (frais de gestion UC annuels + levier fiscal optionnel)
    let perContributed = capitalInitial * perLeverage;
    let perBalance = perContributed;
    let perGrossNoFeeBalance = perContributed;
    let perDirectFees = 0;

    const yearlySeries = [];

    for (let year = 1; year <= horizon; year++) {
      for (let m = 1; m <= 12; m++) {
        // Versement mensuel en début de mois pour capitalisation fluide
        totalContributed += versementMensuel;
        grossNoFeeBalance = (grossNoFeeBalance + versementMensuel) * monthlyGrossFactor;

        // PEA + éventuel débordement CTO au-delà de 150 000 €
        const remainingPeaRoom = Math.max(0, FISCAL_2026.PEA_DEPOSIT_CAP - peaContributed);
        const toPea = Math.min(versementMensuel, remainingPeaRoom);
        const toOverflow = versementMensuel - toPea;

        peaContributed += toPea;
        peaBalance = (peaBalance + toPea) * monthlyGrossFactor;

        peaOverflowContributed += toOverflow;
        peaOverflowBalance = (peaOverflowBalance + toOverflow) * monthlyGrossFactor;

        // CTO
        ctoBalance = (ctoBalance + versementMensuel) * monthlyGrossFactor;

        // Assurance-Vie
        const avBeforeFee = (avBalance + versementMensuel) * monthlyGrossFactor;
        const avAfterFee = avBeforeFee * monthlyFeeFactor;
        avDirectFees += (avBeforeFee - avAfterFee);
        avBalance = avAfterFee;

        // PER
        const perMonthlyDeposit = versementMensuel * perLeverage;
        perContributed += perMonthlyDeposit;
        perGrossNoFeeBalance = (perGrossNoFeeBalance + perMonthlyDeposit) * monthlyGrossFactor;
        const perBeforeFee = (perBalance + perMonthlyDeposit) * monthlyGrossFactor;
        const perAfterFee = perBeforeFee * monthlyFeeFactor;
        perDirectFees += (perBeforeFee - perAfterFee);
        perBalance = perAfterFee;
      }

      // ---- Évaluation en cas de rachat / sortie à la fin de l'année `year` ----

      // 1. PEA
      const peaGains = Math.max(0, peaBalance - peaContributed);
      const peaRate = year < FISCAL_2026.PEA_MATURITY_YEARS
        ? FISCAL_2026.PFU_TOTAL
        : FISCAL_2026.PS_STANDARD;
      const peaOwnTax = peaGains * peaRate;

      const overflowGains = Math.max(0, peaOverflowBalance - peaOverflowContributed);
      const overflowTaxObj = computeCtoTax(overflowGains, ctoTaxMode, tmiActuelle);

      const peaTotalTax = peaOwnTax + overflowTaxObj.total;
      const peaGrossTotal = peaBalance + peaOverflowBalance;
      const peaNetCapital = peaGrossTotal - peaTotalTax;
      const peaNetGain = peaNetCapital - totalContributed;
      const peaCapReached = peaOverflowContributed > 0.01;

      // 2. Assurance-Vie
      const avGains = Math.max(0, avBalance - totalContributed);
      const avTaxObj = computeAvTax(avGains, totalContributed, year, situation);
      const avNetCapital = avBalance - avTaxObj.total;
      const avNetGain = avNetCapital - totalContributed;
      const avFeeImpact = Math.max(0, grossNoFeeBalance - avBalance);

      // 3. CTO
      const ctoGains = Math.max(0, ctoBalance - totalContributed);
      const ctoTaxObj = computeCtoTax(ctoGains, ctoTaxMode, tmiActuelle);
      const ctoNetCapital = ctoBalance - ctoTaxObj.total;
      const ctoNetGain = ctoNetCapital - totalContributed;

      // 4. PER
      const perGains = Math.max(0, perBalance - perContributed);
      const perTaxSavingEntry = perReinvest
        ? (perContributed - totalContributed)
        : (totalContributed * tmiActuelle);
      const perIrContributions = perContributed * tmiRetraite;
      const perPfuGains = perGains * FISCAL_2026.PFU_TOTAL;
      const perExitTax = perIrContributions + perPfuGains;

      // À effort net d'épargne identique (`totalContributed`) :
      // - Si réinvesti : `perBalance - perExitTax` reflète tout le capital net.
      // - Si non réinvesti : `perBalance - perExitTax` + l'économie d'IR déjà encaissée en cash (0 % de rendement).
      const perCashSavedUninvested = perReinvest ? 0 : perTaxSavingEntry;
      const perExitNetOnly = perBalance - perExitTax;
      const perNetCapital = perExitNetOnly + perCashSavedUninvested;
      const perNetGain = perNetCapital - totalContributed;
      const perNetFiscalCost = perExitTax - perTaxSavingEntry;
      const perFeeImpact = Math.max(0, perGrossNoFeeBalance - perBalance);

      yearlySeries.push({
        year,
        totalContributed,
        grossNoFeeBalance,
        envelopes: {
          pea: {
            id: 'pea',
            name: 'PEA',
            fullName: "Plan d'Épargne en Actions",
            grossBalance: peaGrossTotal,
            grossGains: peaGains + overflowGains,
            netCapital: peaNetCapital,
            netGain: peaNetGain,
            taxesPaid: peaTotalTax,
            feeImpact: 0,
            directFees: 0,
            capReached: peaCapReached,
            overflowContributed: peaOverflowContributed,
            effectiveTaxRate: (peaGains + overflowGains) > 0 ? peaTotalTax / (peaGains + overflowGains) : 0,
            ruleSummary: year < 5
              ? 'Avant 5 ans : PFU 31,4 % (12,8 % IR + 18,6 % PS)'
              : (peaCapReached
                ? 'Après 5 ans : 18,6 % PS (excédent > 150 k€ en CTO)'
                : 'Après 5 ans : 0 % IR + 18,6 % PS uniquement')
          },
          av: {
            id: 'av',
            name: 'Assurance-Vie',
            fullName: 'Assurance-Vie (post-27/09/2017)',
            grossBalance: avBalance,
            grossGains: avGains,
            netCapital: avNetCapital,
            netGain: avNetGain,
            taxesPaid: avTaxObj.total,
            irPaid: avTaxObj.ir,
            psPaid: avTaxObj.ps,
            abatementUsed: avTaxObj.abatementUsed,
            feeImpact: avFeeImpact,
            directFees: avDirectFees,
            effectiveTaxRate: avTaxObj.effectiveRate,
            ruleSummary: year < 8
              ? 'Avant 8 ans : 30 % (12,8 % IR + 17,2 % PS)'
              : (totalContributed > 150000
                ? `Après 8 ans : abatt. ${situation === 'couple' ? '9 200' : '4 600'} € + 7,5 % / 12,8 % IR + 17,2 % PS`
                : `Après 8 ans : abatt. ${situation === 'couple' ? '9 200' : '4 600'} € + 7,5 % IR + 17,2 % PS`)
          },
          cto: {
            id: 'cto',
            name: 'CTO',
            fullName: 'Compte-Titres Ordinaire',
            grossBalance: ctoBalance,
            grossGains: ctoGains,
            netCapital: ctoNetCapital,
            netGain: ctoNetGain,
            taxesPaid: ctoTaxObj.total,
            irPaid: ctoTaxObj.ir,
            psPaid: ctoTaxObj.ps,
            feeImpact: 0,
            directFees: 0,
            effectiveTaxRate: ctoTaxObj.effectiveRate,
            ruleSummary: ctoTaxMode === 'bareme'
              ? `Barème 2OP (TMI ${Math.round(tmiActuelle * 100)} %, CSG déd. 6,8 %) + 18,6 % PS`
              : 'PFU 2026 : 31,4 % (12,8 % IR + 18,6 % PS)'
          },
          per: {
            id: 'per',
            name: 'PER',
            fullName: 'Plan Épargne Retraite',
            grossBalance: perBalance,
            grossGains: perGains,
            netCapital: perNetCapital,
            perExitNetOnly,
            netGain: perNetGain,
            taxesPaid: perExitTax,
            netFiscalCost: perNetFiscalCost,
            taxSavingEntry: perTaxSavingEntry,
            cashSavedUninvested: perCashSavedUninvested,
            irContributions: perIrContributions,
            pfuGains: perPfuGains,
            perContributed,
            feeImpact: perFeeImpact,
            directFees: perDirectFees,
            effectiveTaxRate: perGains > 0 ? Math.max(0, perNetFiscalCost) / perGains : 0,
            ruleSummary: `Entrée TMI ${Math.round(tmiActuelle * 100)} % (${perReinvest ? 'réinvestie' : 'non réinvestie'}) · Sortie TMI ${Math.round(tmiRetraite * 100)} % + PFU 31,4 %`
          }
        }
      });
    }

    const finalYear = yearlySeries[yearlySeries.length - 1];
    const ranking = ['pea', 'av', 'per', 'cto']
      .map((key) => finalYear.envelopes[key])
      .sort((a, b) => b.netCapital - a.netCapital);

    const winner = ranking[0];
    const runnerUp = ranking[1];
    const worst = ranking[ranking.length - 1];

    return {
      params: {
        capitalInitial,
        versementMensuel,
        horizon,
        rendementBrut: rendementBrut * 100,
        fraisGestion: fraisGestion * 100,
        situation,
        tmiActuelle,
        tmiRetraite,
        perReinvest,
        ctoTaxMode
      },
      totalContributed: finalYear.totalContributed,
      grossNoFeeBalance: finalYear.grossNoFeeBalance,
      finalEnvelopes: finalYear.envelopes,
      ranking,
      winner,
      runnerUp,
      worst,
      advantageVsRunnerUp: winner.netCapital - runnerUp.netCapital,
      advantageVsCto: winner.netCapital - finalYear.envelopes.cto.netCapital,
      yearlySeries
    };
  }

  /**
   * Onglet secondaire : Arbitrage Dividendes / Plus-values / Crypto 2026
   * PFU 31,4 % vs Barème progressif (case 2OP)
   */
  function computeArbitrage2OP(input) {
    const dividendes = Math.max(0, Number(input.dividendes) || 0);
    const plusValuesCTO = Math.max(0, Number(input.plusValuesCTO) || 0);
    const plusValuesCrypto = Math.max(0, Number(input.plusValuesCrypto) || 0);
    const tmi = Math.max(0, Math.min(0.45, Number(input.tmi) || 0));

    // ---- Volet Mobilier (case 2OP : option globale Dividendes + Plus-values CTO) ----
    const totalMobilier = dividendes + plusValuesCTO;

    // 1. PFU (Flat Tax 2026 = 31,4 %)
    const pfuMobIR = totalMobilier * FISCAL_2026.IR_PFU;
    const pfuMobPS = totalMobilier * FISCAL_2026.PS_STANDARD;
    const pfuMobTotal = pfuMobIR + pfuMobPS;
    const pfuMobNet = totalMobilier - pfuMobTotal;

    // 2. Barème progressif (Case 2OP)
    const abatementDiv = dividendes * FISCAL_2026.DIVIDEND_ABATEMENT;
    const baseIrDiv = dividendes - abatementDiv;
    const baseIrPv = plusValuesCTO;
    const csgDeductible = totalMobilier * FISCAL_2026.CSG_DEDUCTIBLE;
    const csgIrSaving = csgDeductible * tmi;

    // Base imposable nette à l'IR (après abattement 40 % dividendes et CSG déductible 6,8 %)
    const assietteIrNette = Math.max(0, baseIrDiv + baseIrPv - csgDeductible);
    const baremeMobIR = assietteIrNette * tmi;
    const baremeMobPS = totalMobilier * FISCAL_2026.PS_STANDARD;
    const baremeMobTotal = baremeMobIR + baremeMobPS;
    const baremeMobNet = totalMobilier - baremeMobTotal;

    const mobDiff = pfuMobTotal - baremeMobTotal; // > 0 => Barème (2OP) gagnant
    const recommend2OP = totalMobilier > 0 && mobDiff > 0.01;
    const mobSavings = Math.abs(mobDiff);

    // ---- Volet Crypto (option distincte case 3CN : pas d'abattement 40 % ni CSG déductible) ----
    const pfuCryptoIR = plusValuesCrypto * FISCAL_2026.IR_PFU;
    const pfuCryptoPS = plusValuesCrypto * FISCAL_2026.PS_STANDARD;
    const pfuCryptoTotal = pfuCryptoIR + pfuCryptoPS;

    const baremeCryptoIR = plusValuesCrypto * tmi;
    const baremeCryptoPS = plusValuesCrypto * FISCAL_2026.PS_STANDARD;
    const baremeCryptoTotal = baremeCryptoIR + baremeCryptoPS;

    const cryptoDiff = pfuCryptoTotal - baremeCryptoTotal;
    const recommendCryptoBareme = plusValuesCrypto > 0 && cryptoDiff > 0.01;

    // Matrice complète des taux effectifs 2026 par TMI
    const tmiMatrix = FISCAL_2026.TMI_OPTIONS.map((rate) => {
      const divBaremeRate = (1 - FISCAL_2026.DIVIDEND_ABATEMENT - FISCAL_2026.CSG_DEDUCTIBLE) * rate + FISCAL_2026.PS_STANDARD;
      const pvBaremeRate = (1 - FISCAL_2026.CSG_DEDUCTIBLE) * rate + FISCAL_2026.PS_STANDARD;
      const cryptoBaremeRate = rate + FISCAL_2026.PS_STANDARD;
      return {
        tmi: rate,
        pfuRate: FISCAL_2026.PFU_TOTAL,
        divBaremeRate,
        pvBaremeRate,
        cryptoBaremeRate,
        divWinner: divBaremeRate < FISCAL_2026.PFU_TOTAL ? 'bareme' : 'pfu',
        pvWinner: pvBaremeRate < FISCAL_2026.PFU_TOTAL ? 'bareme' : 'pfu',
        cryptoWinner: cryptoBaremeRate < FISCAL_2026.PFU_TOTAL ? 'bareme' : 'pfu'
      };
    });

    return {
      inputs: { dividendes, plusValuesCTO, plusValuesCrypto, tmi },
      totalMobilier,
      pfu: {
        ir: pfuMobIR,
        ps: pfuMobPS,
        total: pfuMobTotal,
        net: pfuMobNet,
        effectiveRate: totalMobilier > 0 ? pfuMobTotal / totalMobilier : FISCAL_2026.PFU_TOTAL
      },
      bareme: {
        abatementDiv,
        csgDeductible,
        csgIrSaving,
        assietteIrNette,
        ir: baremeMobIR,
        ps: baremeMobPS,
        total: baremeMobTotal,
        net: baremeMobNet,
        effectiveRate: totalMobilier > 0 ? baremeMobTotal / totalMobilier : 0
      },
      recommend2OP,
      mobSavings,
      crypto: {
        amount: plusValuesCrypto,
        pfuTotal: pfuCryptoTotal,
        baremeTotal: baremeCryptoTotal,
        pfuNet: plusValuesCrypto - pfuCryptoTotal,
        baremeNet: plusValuesCrypto - baremeCryptoTotal,
        recommendBareme: recommendCryptoBareme,
        savings: Math.abs(cryptoDiff)
      },
      tmiMatrix
    };
  }

  global.ArbitrageFiscal = global.ArbitrageFiscal || {};
  global.ArbitrageFiscal.FISCAL_2026 = FISCAL_2026;
  global.ArbitrageFiscal.runSimulation = runSimulation;
  global.ArbitrageFiscal.computeArbitrage2OP = computeArbitrage2OP;
})(window);
