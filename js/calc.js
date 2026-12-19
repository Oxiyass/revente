/* ==========================================================================
   calc.js — Logique de calcul pure (aucun accès au DOM).
   Utilisable dans le navigateur (window.Calc) et dans Node (require).
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Calc = api;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Seuils de détection des valeurs aberrantes
  const OUTLIER_Z = 3.5;    // score z modifié (méthode d'Iglewicz & Hoaglin, basée sur la MAD)
  const OUTLIER_REL = 0.30; // et au moins 30 % d'écart avec la médiane

  const BOUGHT = ['achete', 'en_vente', 'vendu'];
  const IN_STOCK = ['achete', 'en_vente'];

  /* ---------- Nombres ---------- */

  /** "12,50 €" -> 12.5 ; "" -> 0 ; accepte la virgule française. */
  function parseNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    if (v == null) return 0;
    const s = String(v).replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : 0;
  }

  /** "120 135,5;140" -> [120, 135.5, 140] (la virgule reste le séparateur décimal). */
  function parseList(text) {
    return String(text || '')
      .split(/[\s;|/+]+/)
      .map(parseNum)
      .filter(n => n > 0);
  }

  /** Kilométrage ou année : chiffres uniquement (« 85 000 », « 85.000 km » -> 85000). */
  function parseIntLoose(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : 0;
    const d = String(v == null ? '' : v).replace(/\D/g, '');
    return d ? parseInt(d.slice(0, 9), 10) : 0;
  }

  const round = (n, d = 0) => {
    const f = Math.pow(10, d);
    return Math.round(n * f) / f;
  };

  /* ---------- Statistiques ---------- */

  const sortNum = a => a.slice().sort((x, y) => x - y);

  /** Quantile par interpolation linéaire (méthode « type 7 », celle d'Excel/R). */
  function quantile(sorted, p) {
    if (!sorted.length) return NaN;
    const pos = (sorted.length - 1) * p;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  const median = sorted => quantile(sorted, 0.5);

  /**
   * Repère les valeurs aberrantes.
   * Une valeur est écartée si son score z modifié dépasse 3,5 ET qu'elle s'éloigne
   * de plus de 30 % de la médiane. On n'écarte jamais plus d'un tiers des valeurs.
   * Renvoie un tableau de booléens aligné sur `values`.
   */
  function detectOutliers(values) {
    const vals = (values || []).map(Number);
    const n = vals.length;
    const flags = vals.map(() => false);
    if (n < 3) return flags;

    const med = median(sortNum(vals));
    const dev = vals.map(v => Math.abs(v - med));
    const mad = median(sortNum(dev));
    const scale = 1.4826 * mad; // MAD ramenée à l'écart-type d'une loi normale

    const candidates = [];
    vals.forEach((v, i) => {
      const rel = med > 0 ? dev[i] / med : 0;
      if (rel <= OUTLIER_REL) return;
      if (scale > 0) {
        const z = dev[i] / scale;
        if (z > OUTLIER_Z) candidates.push({ i, score: z });
      } else {
        // La majorité des prix sont identiques : tout écart > 30 % est suspect.
        candidates.push({ i, score: rel });
      }
    });

    candidates.sort((a, b) => b.score - a.score);
    candidates.slice(0, Math.floor(n / 3)).forEach(c => { flags[c.i] = true; });
    return flags;
  }

  /**
   * Estimation du prix de revente à partir des ventes comparables.
   * coef : coefficient d'état appliqué aux prix (1 = état de référence).
   */
  function estimate(comps, coef) {
    const values = (comps || []).map(Number).filter(v => Number.isFinite(v) && v > 0);
    const outliers = detectOutliers(values);
    const kept = values.filter((_, i) => !outliers[i]);
    const s = sortNum(kept);
    const c = Number.isFinite(coef) && coef > 0 ? coef : 1;
    const raw = { low: quantile(s, 0.25), median: median(s), high: quantile(s, 0.75) };
    return {
      count: values.length,
      keptCount: kept.length,
      outliers,
      removed: values.filter((_, i) => outliers[i]),
      raw,
      coef: c,
      low: Math.round(raw.low * c),
      median: Math.round(raw.median * c),
      high: Math.round(raw.high * c),
    };
  }

  /* ---------- Prix comparables ---------- */

  /**
   * Un comparable : { p: prix affiché, s: source, c: état détecté (ou null), t: titre }.
   * Les anciennes versions stockaient de simples nombres (saisis à la main).
   */
  function normalizeComp(c) {
    if (typeof c === 'number' || typeof c === 'string') return { p: parseNum(c), s: 'manuel', c: null, t: '' };
    c = c || {};
    const out = { p: parseNum(c.p), s: c.s || 'manuel', c: c.c || null, t: c.t || '' };
    // Voitures : année (y), kilométrage (k), carburant (f), boîte (g) de l'annonce
    if (parseIntLoose(c.y) > 1900) out.y = parseIntLoose(c.y);
    if (c.k != null && c.k !== '' && parseIntLoose(c.k) >= 0) out.k = parseIntLoose(c.k);
    if (c.f) out.f = String(c.f);
    if (c.g) out.g = String(c.g);
    return out;
  }

  const MAX_VEHICLE_ADJ = 0.35; // correction année + kilométrage plafonnée à ±35 %

  /**
   * Voitures : correction du prix d'une annonce pour la ramener à l'année et au
   * kilométrage de la voiture analysée. Renvoie la variation (ex. 0.08 = +8 %).
   */
  function vehicleAdjust(comp, settings, target) {
    if (!target) return 0;
    const c = normalizeComp(comp);
    let adj = 0;
    if (target.year && c.y) adj += (target.year - c.y) * parseNum(settings.carYearPct) / 100;
    if (target.km != null && c.k != null) adj += (c.k - target.km) / 10000 * parseNum(settings.carKmPct) / 100;
    return Math.max(-MAX_VEHICLE_ADJ, Math.min(MAX_VEHICLE_ADJ, adj));
  }

  /** Année et kilométrage de la voiture analysée (null si ce n'est pas une voiture). */
  function vehicleTarget(input) {
    if (!input || input.category !== 'voiture') return null;
    const year = parseIntLoose(input.year);
    const kmRaw = input.km;
    const hasKm = kmRaw != null && String(kmRaw).trim() !== '';
    return {
      year: year >= 1950 && year <= 2100 ? year : null,
      km: hasKm ? parseIntLoose(kmRaw) : null,
    };
  }

  /**
   * Prix « équivalent vendu, en très bon état » d'un comparable :
   *  - décote des prix demandés (annonces en cours, reconditionné pro…) ;
   *  - ramené à l'état de référence si l'état de l'annonce est connu ;
   *  - voitures : ramené à l'année et au kilométrage de la voiture analysée.
   */
  function compValue(comp, settings, target) {
    const c = normalizeComp(comp);
    const disc = parseNum((settings.sourceDiscount || {})[c.s]);
    let v = c.p * (1 - Math.min(90, Math.max(0, disc)) / 100);
    const coefs = settings.coefficients || {};
    const ref = parseNum(coefs.tres_bon) || 1;
    if (c.c && parseNum(coefs[c.c]) > 0) v = v * ref / parseNum(coefs[c.c]);
    v *= 1 + vehicleAdjust(c, settings, target);
    return round(v, 2);
  }

  /** Résumé par source : nombre, médiane affichée, médiane retenue. */
  function sourceSummary(comps, settings, target) {
    const groups = {};
    (comps || []).map(normalizeComp).forEach(c => {
      if (!(c.p > 0)) return;
      (groups[c.s] = groups[c.s] || { s: c.s, raw: [], eff: [] });
      groups[c.s].raw.push(c.p);
      groups[c.s].eff.push(compValue(c, settings, target));
    });
    return Object.values(groups).map(g => ({
      s: g.s,
      count: g.raw.length,
      median: median(sortNum(g.raw)),
      effMedian: median(sortNum(g.eff)),
    }));
  }

  /** Arrondi « commercial » vers le bas : 5 € au-delà de 50 €, 50 € au-delà de 2 000 €, 100 € au-delà de 10 000 €. */
  function niceFloor(x) {
    if (!(x > 0)) return 0;
    if (x >= 10000) return Math.floor(x / 100) * 100;
    if (x >= 2000) return Math.floor(x / 50) * 50;
    if (x >= 50) return Math.max(5, Math.floor(x / 5) * 5);
    return Math.max(1, Math.floor(x));
  }

  /** Règles d'achat : les voitures ont leur propre marge cible et marge de négociation. */
  function buyRules(input, settings) {
    const car = input && input.category === 'voiture';
    const multRaw = parseNum(car ? settings.carTargetMultiple : settings.targetMultiple);
    const tolRaw = car ? settings.carNegotiationTolerance : settings.negotiationTolerance;
    return {
      mult: multRaw >= 1 ? multRaw : (car ? 1.2 : 2),
      tol: Math.max(0, parseNum(tolRaw)) / 100,
      disc: Math.min(0.9, Math.max(0, parseNum(settings.offerDiscount) / 100)),
    };
  }

  /** État retenu pour la revente (un appareil réparé se revend en « bon » état). */
  function resaleCondition(input) {
    const broken = input.condition === 'a_reparer' || input.condition === 'hs';
    return broken && input.repairBeforeSale ? 'bon' : input.condition;
  }

  /**
   * Analyse complète d'une fiche produit.
   * input : { price, repair, shipping, travel, admin, comps, condition, repairBeforeSale, platform,
   *           category, year, km }
   * settings : { coefficients, fees, targetMultiple, negotiationTolerance, offerDiscount, car… }
   */
  function analyze(input, settings) {
    const asking = parseNum(input.price);
    const extras = extrasOf(input);
    const cost = asking + extras;
    const cond = resaleCondition(input);
    const coefs = settings.coefficients || {};
    const coef = coefs[cond] != null ? parseNum(coefs[cond]) : 1;
    const target = vehicleTarget(input);
    const comps = (input.comps || []).map(normalizeComp);
    const est = estimate(comps.map(c => compValue(c, settings, target)), coef);
    const feePct = parseNum((settings.fees || {})[input.platform]) / 100;
    const adjusted = target ? comps.filter(c => Math.abs(vehicleAdjust(c, settings, target)) >= 0.005).length : 0;

    const res = {
      asking, extras, cost, resaleCondition: cond, est, feePct, target, adjusted,
      sources: sourceSummary(comps, settings, target),
      enoughComps: est.count >= 3,
      verdict: 'incomplet',
    };
    if (!res.enoughComps) return res;

    const { mult, tol, disc } = buyRules(input, settings);

    res.sale = est.median;
    res.platformFee = round(res.sale * feePct, 2);
    res.net = res.sale - res.platformFee;
    res.profit = round(res.net - cost, 2);
    res.margin = res.sale > 0 ? res.profit / res.sale : null;
    res.roi = cost > 0 ? res.profit / cost : null;
    res.profitLow = round(est.low * (1 - feePct) - cost, 2);
    res.profitHigh = round(est.high * (1 - feePct) - cost, 2);
    res.multiple = mult;
    res.maxBuy = Math.floor(res.net / mult - extras);

    if (asking <= 0) {
      res.verdict = 'prix'; // il manque le prix demandé
    } else if (res.maxBuy <= 0) {
      res.verdict = 'passer';
    } else if (asking <= res.maxBuy) {
      res.verdict = 'acheter';
    } else if (asking <= res.maxBuy * (1 + tol)) {
      res.verdict = 'negocier';
      res.offer = Math.min(res.maxBuy, niceFloor(res.maxBuy * (1 - disc)));
    } else {
      res.verdict = 'passer';
    }
    res.discountNeeded = asking > 0 && res.maxBuy > 0 ? Math.max(0, 1 - res.maxBuy / asking) : null;
    return res;
  }

  /* ---------- Sélection de bonnes affaires ---------- */

  const DEAL_RANK = { acheter: 0, negocier: 1, passer: 2 };

  /**
   * Évalue chaque annonce d'une recherche par rapport à toutes les autres.
   * pool : [{ k: clé, p: prix affiché, incl: prix payé par l'acheteur (Vinted), s: source,
   *           c: état détecté, y: année, km, f, g, r: motif d'exclusion (null = annonce valable) }]
   * opts : { category, extras (frais par achat), platform, condition (état par défaut) }
   * Renvoie les annonces évaluées, les meilleures d'abord :
   *   [{ k, a: résultat d'analyze, cost, suspect, profitAtOffer }]
   * Une annonce « prix trop bas » n'est jamais comparable mais reste évaluée (suspect: true).
   */
  function evaluateDeals(pool, opts, settings) {
    opts = opts || {};
    const list = (pool || []).filter(l => l && parseNum(l.p) > 0);
    const comps = list.filter(l => !l.r).map(l => ({
      key: l.k, comp: normalizeComp({ p: l.p, s: l.s, c: l.c, y: l.y, k: l.km, f: l.f, g: l.g }),
    }));
    const out = [];
    list.forEach(l => {
      const suspect = l.r === 'prix trop bas';
      if (l.r && !suspect) return;
      const others = comps.filter(c => c.key !== l.k).map(c => c.comp);
      if (others.length < 3) return;
      const price = parseNum(l.incl) > parseNum(l.p) ? parseNum(l.incl) : parseNum(l.p);
      const a = analyze({
        price,
        shipping: parseNum(opts.extras),
        comps: others,
        condition: l.c || opts.condition || 'tres_bon',
        repairBeforeSale: false,
        platform: opts.platform,
        category: opts.category,
        year: l.y,
        km: l.km,
      }, settings);
      if (!a.enoughComps || !DEAL_RANK.hasOwnProperty(a.verdict)) return;
      const r = { k: l.k, a, price, cost: a.cost, suspect };
      if (a.verdict === 'negocier') r.profitAtOffer = round(a.net - (a.offer + a.extras), 2);
      out.push(r);
    });
    out.sort((x, y) => {
      const rx = DEAL_RANK[x.a.verdict];
      const ry = DEAL_RANK[y.a.verdict];
      if (rx !== ry) return rx - ry;
      if (x.suspect !== y.suspect) return x.suspect ? 1 : -1;
      if (rx === 0) return y.a.profit - x.a.profit;
      return (x.a.discountNeeded || 0) - (y.a.discountNeeded || 0) || y.a.profit - x.a.profit;
    });
    return out;
  }

  /* ---------- Articles du stock ---------- */

  /** Frais annexes : réparation + envoi / transport + déplacement + papiers (voitures). */
  function extrasOf(it) {
    return parseNum(it.repair) + parseNum(it.shipping) + parseNum(it.travel) + parseNum(it.admin);
  }

  /** Prix réellement payé (ou, à défaut, prix demandé). */
  const paidOf = it => (it.paidPrice != null && it.paidPrice !== '' ? parseNum(it.paidPrice) : parseNum(it.price));

  /** Coût de revient d'un article : prix payé + frais annexes. */
  const itemCost = it => paidOf(it) + extrasOf(it);

  /** Estimation de revente d'un article (avec le prix payé s'il est connu). */
  function itemEstimate(it, settings) {
    return analyze({ ...it, price: paidOf(it) }, settings);
  }

  /** Revenu net de la vente réelle : prix − frais de plateforme − envoi à ma charge. */
  function saleNet(it) {
    if (!it.sale) return 0;
    return parseNum(it.sale.price) - parseNum(it.sale.fee) - parseNum(it.sale.shipping);
  }

  /** Bénéfice réel d'un article vendu. */
  function realProfit(it) {
    if (it.status !== 'vendu' || !it.sale) return null;
    return round(saleNet(it) - itemCost(it), 2);
  }

  /* ---------- Tableau de bord ---------- */

  function daysBetween(fromDate, toISO) {
    if (!toISO) return null;
    const to = new Date(toISO + 'T23:59:59');
    if (isNaN(to)) return null;
    const a = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
    const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
    return Math.round((b - a) / 86400000);
  }

  function dashboard(items, settings, today = new Date()) {
    const start = parseNum(settings.startCapital);
    const loan = parseNum(settings.loan);
    const goal = parseNum(settings.goal);

    const bought = items.filter(it => BOUGHT.includes(it.status));
    const stock = items.filter(it => IN_STOCK.includes(it.status));
    const sold = items.filter(it => it.status === 'vendu' && it.sale);

    const invested = bought.reduce((s, it) => s + itemCost(it), 0);
    const stockValue = stock.reduce((s, it) => s + itemCost(it), 0);
    const revenue = sold.reduce((s, it) => s + parseNum(it.sale.price), 0);
    const netSales = sold.reduce((s, it) => s + saleNet(it), 0);
    const soldCost = sold.reduce((s, it) => s + itemCost(it), 0);
    const profit = netSales - soldCost;
    const cash = start + netSales - invested;
    const capitalNow = cash + stockValue;

    let potentialProfit = 0;
    let potentialCount = 0;
    stock.forEach(it => {
      const a = itemEstimate(it, settings);
      if (a.enoughComps) { potentialProfit += a.profit; potentialCount++; }
    });

    const target = goal + loan;                 // argent à avoir en poche à la fin
    const neededProfit = target - start;        // bénéfice à réaliser pour y arriver
    const progress = neededProfit > 0 ? Math.min(1, Math.max(0, profit / neededProfit)) : 1;
    const remaining = Math.max(0, neededProfit - profit);
    const daysLeft = daysBetween(today, settings.deadline);

    return {
      start, loan, goal, target, neededProfit, progress, remaining, daysLeft,
      perDay: daysLeft > 0 ? remaining / daysLeft : null,
      invested, stockValue, revenue, netSales, profit, cash, capitalNow,
      soldCount: sold.length, stockCount: stock.length,
      toBuyCount: items.filter(it => it.status === 'a_acheter').length,
      avgMargin: revenue > 0 ? profit / revenue : null,
      avgRoi: soldCost > 0 ? profit / soldCost : null,
      potentialProfit, potentialCount,
    };
  }

  /* ---------- CSV (format Excel français : « ; » et virgule décimale) ---------- */

  function csvCell(v) {
    if (v == null) return '';
    if (typeof v === 'number') {
      return Number.isFinite(v) ? String(round(v, 2)).replace('.', ',') : '';
    }
    const s = String(v);
    return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCSV(rows) {
    return '\ufeff' + rows.map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
  }

  return {
    parseNum, parseIntLoose, parseList, round, quantile, median, detectOutliers, estimate, niceFloor,
    normalizeComp, compValue, sourceSummary, vehicleAdjust, vehicleTarget, buyRules,
    resaleCondition, analyze, evaluateDeals, paidOf, extrasOf, itemCost, itemEstimate, saleNet, realProfit,
    daysBetween, dashboard, toCSV, csvCell, BOUGHT, IN_STOCK,
  };
});
