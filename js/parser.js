/* ==========================================================================
   parser.js — Analyse du texte copié depuis une page de résultats
   (Vinted, Leboncoin, eBay, Back Market…).
   Repère chaque annonce (prix, titre, état) et écarte ce qui fausserait
   l'estimation : accessoires, lots, appareils en panne, autres modèles,
   frais de port, prix « protection incluse », filtres de prix…
   Utilisable dans le navigateur (window.Parser) et dans Node (require).
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Parser = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_LISTINGS = 120;

  /** Minuscules, sans accents, espaces insécables normalisés. */
  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u00a0\u202f\u2009]/g, ' ')
      .replace(/[’`]/g, "'");
  }

  /* ---------- Montants en euros ---------- */
  const AMOUNT = '(?<![\\d.,])(\\d{1,3}(?:[ .]\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
  const AMOUNT_SRC = '(?:(?:€|\\beur\\b)\\s?' + AMOUNT + ')|(?:' + AMOUNT + '\\s?(?:€|\\beur\\b|\\beuros?\\b))';
  const RE_AMOUNT = new RegExp(AMOUNT_SRC, 'g');
  const RE_AMOUNT_I = new RegExp(AMOUNT_SRC, 'gi');

  function toNumber(raw) {
    let s = raw.replace(/ /g, '');
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/\.\d{3}(\.|$)/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }

  // Ce qui précède immédiatement un montant à ignorer
  const SKIP_BEFORE = /(\+\s*$|livraison\s*:?\s*$|frais de (port|livraison|protection)\s*:?\s*$|envoi\s*:?\s*$|expedition\s*:?\s*$|neuf\s*:?\s*$|prix neuf\s*:?\s*$|au lieu de\s*$|prix (d'origine|conseille|initial|de reference)\s*:?\s*$|economisez\s*$|economie de\s*$|moins de\s*$|plus de\s*$|jusqu'a\s*$|a partir de\s*$|des\s*$|max(imum)?\s*:?\s*$|min(imum)?\s*:?\s*$|dont\s*$|soit\s*$|budget\s*:?\s*$|reduction de\s*$|remise de\s*$)/;
  // Ce qui suit immédiatement un montant à ignorer
  const SKIP_AFTER = /^\s*(incl|inclu|tout compris|protection|\/\s*mois|par mois|x\s?\d|en \d\s?(x|fois)|de (frais de )?(livraison|port)|(frais de )?(livraison|port|envoi|expedition)(?!\s*(possible|gratuite|offerte|disponible))|d'economie|de reduction|de remise|d'economies|de moins|cashback|rembourse)/;

  /* ---------- Sites ---------- */
  const SITE_PATTERNS = [
    ['vinted', /vinted\./],
    ['leboncoin', /leboncoin\./],
    ['backmarket', /backmarket\.|back market/],
    ['ebay', /ebay\./],
  ];

  function detectSite(ntext, hint) {
    const head = ntext.slice(0, 400);
    for (const [id, re] of SITE_PATTERNS) if (re.test(head)) return id; // URL en tête (raccourci)
    let best = null;
    let bestCount = 0;
    for (const [id, re] of SITE_PATTERNS) {
      const count = (ntext.match(new RegExp(re.source, 'g')) || []).length;
      if (count > bestCount) { best = id; bestCount = count; }
    }
    if (best) return best;
    if (/\d+,\d{2} € incl/.test(ntext)) return 'vinted';
    return hint || 'autre';
  }

  function detectSold(ntext) {
    return /lh_sold=1|\bvendu le\b|\bvendus?\s+le\b|objets vendus|annonces terminees/.test(ntext);
  }

  /* ---------- Repères de fin de résultats ---------- */
  const END_MARKERS = /resultats correspondant a moins de mots|resultats en dehors de|annonces similaires|articles similaires|vous aimerez aussi|recherches associees|recherches populaires|autres annonces|les membres ont aussi|recently viewed|consultes recemment/;

  /* ---------- Mots-clés ---------- */
  const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'avec', 'pour', 'en', 'go', 'gb', 'to', 'tb', 'mo', 'mb',
    'edition', 'version', 'the', 'un', 'une', 'a', 'd', 'l', 'sur', 'neuf', 'occasion', 'etat', 'tres', 'bon']);
  const VARIANTS = ['pro', 'max', 'plus', 'mini', 'ultra', 'lite', 'oled', 'slim', 'digital', 'fe', 'se', 'air', 'xl', 'xr', 'xs', 'fold', 'flip'];

  const RE_BROKEN = /pour pieces|\bhs\b|hors service|ne (s'allume|fonctionne|marche|charge|demarre) (pas|plus)|en panne|(ecran|vitre|dos) (casse|fissure|brise)e?s?|defectueux|defaillant|(?<![a-z])bloque|(?<![a-z])verrouille|icloud (actif|lock)|a reparer|pour reparation|pieces detachees|for parts|non fonctionnel/g;
  const RE_NEGATION = /(aucune?s?|pas de|pas d'|sans|ni|jamais|zero|0)\s+([a-z']+\s+){0,2}$/;

  function isBroken(nctx) {
    RE_BROKEN.lastIndex = 0;
    let m;
    while ((m = RE_BROKEN.exec(nctx))) {
      const before = nctx.slice(Math.max(0, m.index - 25), m.index);
      if (!RE_NEGATION.test(before)) return true;
    }
    return false;
  }
  const RE_LOT = /\blot\b|\bx ?[2-9]\b|\b[2-9] ?x\b|\bpack\b|\bbundle\b/;
  const RE_ACCESSORY = /^[^a-z0-9]*(lot de \d+ )?(coques?|etuis?|housses?|pochettes?|verres? trempes?|protections?|protege|films?|skins?|stickers?|boites?|emballages?|supports?|socles?|docks?|stations? de charge|bracelets?|sacoches?|sacs?|cartes? (memoire|sd)|chargeurs?|cables?|adaptateurs?|manettes?|telecommandes?|jeux?|notices?|pieces?|batteries?|ecrans? de remplacement|vitres?)\b/;
  const RE_ACCESSORY_ANY = /\b(boite vide|boite seule|emballage vide|chargeur seul|cable seul|manette seule)\b/;
  const RE_WANTED = /^(je )?(recherche|cherche|achete|rachete)\b/;
  const RE_NOISE = /^(pro|nouveau|nouveaute|a la une|urgent|sponsorise|annonce sponsorisee|livraison (possible|gratuite|offerte)|paiement securise|retours? gratuits?|vendu|reserve|favori|j'aime|\d+ ?(j'aime|favoris?)|aujourd'hui.*|hier.*|il y a .*|\d{1,2}:\d{2}|\d+ vues?|voir plus|plus de details|ajouter au panier|acheter|faire une offre|offre directe|ou offre directe|meilleure offre acceptee|encheres?|\d+ encheres?|top vendeur|vendeur pro|particulier|occasion|d'occasion|neuf|reconditionne)$/;

  const CONDITIONS = [
    ['tres_bon', /comme neuf|tres bon etat|excellent etat|etat (impeccable|parfait|excellent)|parfait etat|tres bon/m],
    ['neuf', /neuf avec etiquette|neuf sans etiquette|jamais (utilise|servi|porte|ouvert)|sous blister|scelle|neuf sous emballage|etat\s*:?\s*neuf\b|^neuf$|brand new/m],
    ['bon', /\bbon etat\b|etat (correct|moyen|satisfaisant)|\bsatisfaisant\b|traces d'usure|quelques rayures/m],
  ];

  function detectCondition(nctx) {
    for (const [key, re] of CONDITIONS) if (re.test(nctx)) return key;
    return null;
  }

  /* ---------- Requête (modèle recherché) ---------- */
  function queryTokens(query) {
    const q = norm(query).replace(/(\d+)\s?(go|gb|to|tb|mo|mb)\b/g, '$1 $2');
    return Array.from(new Set(q.split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t) && (t.length >= 2 || /\d/.test(t)))));
  }

  // Nombre : pas collé à un autre chiffre (« 12 » ≠ « 128 ») ; mot : pas suivi d'une lettre (« pro » ≠ « protection »)
  const tokenRe = t => (/^\d+$/.test(t)
    ? new RegExp('(?<![0-9a-z])' + t + '(?![0-9])')
    : new RegExp('(?<![a-z0-9])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])'));

  function relevance(tokens, nctx) {
    if (!tokens.length) return { score: 1, numericOk: true, hits: 0 };
    const ctx = nctx.replace(/(\d+)\s?(go|gb|to|tb|mo|mb)\b/g, '$1 $2');
    let hits = 0;
    let numericOk = true;
    tokens.forEach(t => {
      const ok = tokenRe(t).test(ctx);
      if (ok) hits++;
      else if (/\d/.test(t)) numericOk = false;
    });
    return { score: hits / tokens.length, numericOk, hits };
  }

  /* ---------- Analyse principale ---------- */
  /**
   * @param {string} text  texte collé (idéalement précédé de l'URL de la page)
   * @param {object} opts  { query: modèle recherché, siteHint: dernier site ouvert }
   */
  function parseListings(text, opts = {}) {
    let rawLines = String(text || '').replace(/\r/g, '').split('\n');
    let nLines = rawLines.map(norm);
    const all = nLines.join('\n');
    const site = detectSite(all, opts.siteHint);
    const sold = site === 'ebay' ? detectSold(all) : null;

    // On coupe aux sections « annonces similaires », « moins de mots »…
    const endIdx = nLines.findIndex((l, i) => i > 3 && END_MARKERS.test(l));
    if (endIdx > 0) { rawLines = rawLines.slice(0, endIdx); nLines = nLines.slice(0, endIdx); }

    // 1. Montants de chaque ligne, avec décision garder / ignorer
    const info = nLines.map((l, i) => {
      const isUrl = /^\s*(https?:\/\/|www\.)/.test(l);
      const ms = [];
      if (!isUrl) {
        RE_AMOUNT.lastIndex = 0;
        let m;
        while ((m = RE_AMOUNT.exec(l)) && ms.length < 20) {
          ms.push({ start: m.index, end: m.index + m[0].length, value: toNumber(m[1] || m[2]), skip: false });
        }
      }
      ms.forEach((mt, k) => {
        const before = l.slice(Math.max(0, mt.start - 40), mt.start);
        const after = l.slice(mt.end, mt.end + 40);
        if (!(mt.value >= 1 && mt.value <= 20000) || SKIP_BEFORE.test(before) || SKIP_AFTER.test(after)) mt.skip = true;
        const nx = ms[k + 1];
        if (nx && /^\s*(a|-|–|et)\s*$/.test(l.slice(mt.end, nx.start))) { mt.skip = true; nx.skip = true; }
      });
      const hasKept = ms.some(x => !x.skip);
      return {
        n: l.trim(),
        raw: rawLines[i].trim(),
        ms,
        hasKept,
        // ligne inutilisable comme contexte : vide, URL, ou ligne de prix ignorés (« 302,50 € incl. »)
        usable: !!l.trim() && !isUrl && !hasKept && !ms.length,
      };
    });

    // 2. Prix retenus et lignes de contexte voisines
    const kept = [];
    info.forEach((inf, i) => inf.ms.forEach(mt => { if (!mt.skip) kept.push({ i, mt }); }));
    const usableBetween = (from, to) => {
      const out = [];
      for (let k = Math.max(0, from); k <= Math.min(info.length - 1, to); k++) if (info[k].usable) out.push(k);
      return out;
    };
    kept.forEach((k, j) => {
      const prev = j > 0 ? kept[j - 1].i : -1;
      const next = j < kept.length - 1 ? kept[j + 1].i : info.length;
      k.before = prev === k.i ? [] : usableBetween(prev + 1, k.i - 1).slice(-5);
      k.after = next === k.i ? [] : usableBetween(k.i + 1, next - 1).slice(0, 5);
      // texte sur la même ligne que le prix (ex. « iPhone 12 128 Go - 290 € »)
      const inl = info[k.i].n.replace(RE_AMOUNT, ' ').replace(/[\s\-–·|:]+$/, '').replace(/\s+/g, ' ').trim();
      k.inline = inl.length >= 4 && /[a-z]{2}/.test(inl) && info[k.i].ms.filter(x => !x.skip).length === 1 ? inl : '';
    });

    // 3. Orientation : le titre est-il avant ou après le prix ?
    const tokens = queryTokens(opts.query);
    let orientation = site === 'vinted' ? 'after' : 'before';
    if (tokens.length && kept.length > 1) {
      let vb = 0;
      let va = 0;
      for (let j = 0; j < kept.length - 1; j++) {
        if (kept[j].inline || kept[j + 1].inline) continue;
        const gap = usableBetween(kept[j].i + 1, kept[j + 1].i - 1);
        if (gap.length < 2) continue;
        let best = -1;
        let bestHits = 0;
        gap.forEach((li, idx) => {
          const h = relevance(tokens, info[li].n).hits;
          if (h > bestHits) { bestHits = h; best = idx; }
        });
        if (best < 0) continue;
        const pos = best / (gap.length - 1);
        if (pos > 0.5) vb++;
        else if (pos < 0.5) va++;
      }
      if (vb > va) orientation = 'before';
      else if (va > vb) orientation = 'after';
    }

    // 4. Chaque annonce : titre, état, pertinence
    let listings = kept.slice(0, MAX_LISTINGS).map(k => {
      const idx = k.inline ? [] : (orientation === 'after' ? k.after : k.before);
      const ctxTexts = idx.map(li => info[li].n);
      if (k.inline) ctxTexts.push(k.inline);
      const ctx = ctxTexts.join('\n');
      const rel = relevance(tokens, ctx);
      let title = '';
      let titleN = '';
      if (k.inline) {
        titleN = k.inline;
        title = info[k.i].raw.replace(RE_AMOUNT_I, ' ').replace(/[\s\-–·|:]+$/, '').replace(/\s+/g, ' ').trim();
      } else {
        const cands = idx.filter(li => info[li].n.length >= 4 && /[a-z]/.test(info[li].n) && !RE_NOISE.test(info[li].n));
        let bestScore = -1;
        cands.forEach(li => {
          const sc = relevance(tokens, info[li].n).hits * 100 + Math.min(info[li].n.length, 80);
          if (sc > bestScore) { bestScore = sc; titleN = info[li].n; title = info[li].raw; }
        });
      }
      return { price: Math.round(k.mt.value * 100) / 100, title, titleN, ctx, cond: detectCondition(ctx), rel, reason: null };
    });

    // Les titres sont-ils présents dans le texte copié ?
    const withHits = listings.filter(l => l.rel.hits > 0).length;
    const relevanceUsed = tokens.length > 0 && listings.length > 0 && withHits / listings.length >= 0.25;

    const qn = norm(opts.query);
    listings.forEach(l => {
      const c = l.ctx;
      const title = l.titleN || c;
      if (RE_WANTED.test(title)) l.reason = 'annonce de recherche';
      else if (isBroken(c) && !isBroken(qn)) l.reason = 'en panne / pour pièces';
      else if ((RE_ACCESSORY.test(title) && !RE_ACCESSORY.test(qn)) || RE_ACCESSORY_ANY.test(title)) l.reason = 'accessoire';
      else if (RE_LOT.test(title) && !RE_LOT.test(qn)) l.reason = 'lot / pack';
      else if (relevanceUsed && (!l.rel.numericOk || l.rel.score < 0.6)) l.reason = 'autre modèle';
      if (!l.reason && relevanceUsed) {
        const extra = VARIANTS.find(v => !tokens.includes(v) && new RegExp('(?<![a-z0-9])' + v + '(?![a-z0-9])').test(title));
        if (extra) l.reason = 'autre modèle (' + extra + ')';
      }
    });

    // 5. Prix incohérents avec le reste des annonces retenues
    const ok = listings.filter(l => !l.reason).map(l => l.price).sort((a, b) => a - b);
    if (ok.length >= 4) {
      const mid = ok.length / 2;
      const med = ok.length % 2 ? ok[Math.floor(mid)] : (ok[mid - 1] + ok[mid]) / 2;
      listings.forEach(l => {
        if (l.reason) return;
        if (l.price < med * 0.4) l.reason = 'prix trop bas';
        else if (l.price > med * 2.5) l.reason = 'prix trop haut';
      });
    }

    listings = listings.map(l => ({ price: l.price, title: l.title.slice(0, 90), cond: l.cond, reason: l.reason }));
    return { site, sold, relevanceUsed, orientation, listings };
  }

  /** Clé de source utilisée dans les comparables. */
  function sourceKey(result) {
    if (result.site === 'ebay') return result.sold ? 'ebay' : 'ebay_actif';
    return ['vinted', 'leboncoin', 'backmarket'].includes(result.site) ? result.site : 'autre';
  }

  return { parseListings, sourceKey, queryTokens, detectCondition, norm };
});
