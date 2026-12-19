/* ==========================================================================
   parser.js — Analyse du texte copié depuis une page de résultats
   (Vinted, Leboncoin, eBay, Back Market, AutoScout24, mobile.de…).
   Repère chaque annonce (prix, titre, état ; pour une voiture : année,
   kilométrage, carburant, boîte) et écarte ce qui fausserait l'estimation :
   accessoires, lots, appareils en panne, voitures accidentées, autres modèles,
   frais de port, mensualités, prix hors taxes, filtres de prix…
   Deux formats de texte sont compris :
     - le texte brut d'une page (sélection à la main ou raccourci) ;
     - des fiches séparées par une ligne « ---- » (raccourci, une par annonce).
   Utilisable dans le navigateur (window.Parser) et dans Node (require).
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Parser = api;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_LISTINGS = 120;
  const CAR_SITES = ['mobilede', 'autoscout24_fr', 'autoscout24_de'];
  const SOURCE_SITES = ['vinted', 'leboncoin', 'backmarket', 'mobilede', 'autoscout24_fr', 'autoscout24_de'];

  /** Minuscules, sans accents, espaces insécables normalisés. */
  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/ß/g, 'ss')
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
  const SKIP_BEFORE = new RegExp('(' + [
    '\\+\\s*', 'livraison\\s*:?\\s*', 'frais de (port|livraison|protection)\\s*:?\\s*', 'envoi\\s*:?\\s*', 'expedition\\s*:?\\s*',
    'neuf\\s*:?\\s*', 'prix neuf\\s*:?\\s*', 'au lieu de\\s*', "prix (d'origine|conseille|initial|de reference)\\s*:?\\s*",
    'economisez\\s*', 'economie de\\s*', 'moins de\\s*', 'plus de\\s*', "jusqu'a\\s*", 'a partir de\\s*', 'des\\s*',
    'max(imum)?\\s*:?\\s*', 'min(imum)?\\s*:?\\s*', 'dont\\s*', 'soit\\s*', 'budget\\s*:?\\s*', 'reduction de\\s*', 'remise de\\s*',
    // Voitures : prix hors taxes, ancien prix, mensualités, frais annexes
    'netto\\s*:?\\s*', '\\bht\\s*:?\\s*', 'hors taxes?\\s*:?\\s*', 'statt\\s*', 'vorher\\s*:?\\s*', 'uvp\\s*:?\\s*', 'neupreis\\s*:?\\s*',
    'alter preis\\s*:?\\s*', '\\bab\\s*', '\\brate\\s*:?\\s*', 'mtl\\.?\\s*', 'monatlich\\s*', 'leasing\\s*(ab)?\\s*:?\\s*',
    'finanzierung\\s*(ab)?\\s*:?\\s*', 'baisse de\\s*', 'baisse\\s*:?\\s*', 'gesenkt um\\s*', 'reduziert um\\s*', 'sie sparen\\s*',
    'ersparnis\\s*:?\\s*', 'zzgl\\.?\\s*([a-z.-]+\\s*){0,2}:?\\s*', 'zuzuglich\\s*([a-z.-]+\\s*){0,2}:?\\s*',
    'mise a la route\\s*:?\\s*', '\\bloa\\s*(a partir de|des)?\\s*:?\\s*', '\\blld\\s*:?\\s*', 'mensualites?\\s*(de|a partir de)?\\s*:?\\s*',
    'apport\\s*:?\\s*', 'anzahlung\\s*:?\\s*', 'schlussrate\\s*:?\\s*',
  ].join('|') + ')$');
  // Ce qui suit immédiatement un montant à ignorer
  const SKIP_AFTER = /^\s*(incl|inclu|tout compris|protection|\/\s*mois|par mois|x\s?\d|en \d\s?(x|fois)|de (frais de )?(livraison|port)|(frais de )?(livraison|port|envoi|expedition)(?!\s*(possible|gratuite|offerte|disponible))|d'economie|de reduction|de remise|d'economies|de moins|cashback|rembourse|\(?netto|\(?\bht\b|\(?hors taxes?|h\.t\.|\/\s*monat|monatl|mtl\b|\/\s*mo\b|p\.\s?m\.|mensuel|de baisse|günstiger|gunstiger)/;

  /* ---------- Sites ---------- */
  const SITE_PATTERNS = [
    ['vinted', /vinted\./],
    ['leboncoin', /leboncoin\./],
    ['backmarket', /backmarket\.|back market/],
    ['ebay', /ebay\./],
    ['mobilede', /(?<![a-z0-9-])mobile\.de\b/],
    ['autoscout24_fr', /autoscout24\.fr/],
    ['autoscout24_de', /autoscout24\.de/],
    ['autoscout24', /autoscout ?24/],
  ];

  const RE_GERMAN = /\b(erstzulassung|kilometerstand|benzin|schaltgetriebe|automatik|handler|privat|gebrauchtwagen|unfallfrei|ausweisbar|fahrzeuge?|angebote?)\b/g;
  const RE_FRENCH = /\b(essence|manuelle|automatique|boite|particulier|professionnel|occasion|kilometrage|vehicules?|annonces?|voitures?)\b/g;

  function resolveAutoscout(ntext, hint) {
    if (hint === 'autoscout24_fr' || hint === 'autoscout24_de') return hint;
    const de = (ntext.match(RE_GERMAN) || []).length;
    const fr = (ntext.match(RE_FRENCH) || []).length;
    return de > fr ? 'autoscout24_de' : 'autoscout24_fr';
  }

  function detectSite(ntext, hint) {
    const first = ntext.slice(0, 400).split('\n')[0];
    const head = ntext.slice(0, 400);
    let found = null;
    // URL de la page en tête (raccourci), puis début du texte
    if (/^\s*https?:\/\//.test(first)) for (const [id, re] of SITE_PATTERNS) if (re.test(first)) { found = id; break; }
    if (!found) for (const [id, re] of SITE_PATTERNS) if (re.test(head)) { found = id; break; }
    if (!found) {
      let bestCount = 0;
      for (const [id, re] of SITE_PATTERNS) {
        const count = (ntext.match(new RegExp(re.source, 'g')) || []).length;
        if (count > bestCount) { found = id; bestCount = count; }
      }
    }
    if (found === 'autoscout24') return resolveAutoscout(ntext, hint);
    if (found) return found;
    if (/\d+,\d{2} € incl/.test(ntext)) return 'vinted';
    return hint || 'autre';
  }

  function detectSold(ntext) {
    return /lh_sold=1|\bvendu le\b|\bvendus?\s+le\b|objets vendus|annonces terminees/.test(ntext);
  }

  /* ---------- Repères de fin de résultats ---------- */
  const END_MARKERS = /resultats correspondant a moins de mots|resultats en dehors de|annonces similaires|articles similaires|vous aimerez aussi|recherches associees|recherches populaires|autres annonces|les membres ont aussi|recently viewed|consultes recemment|vehicules similaires|annonces recommandees|vous pourriez aussi aimer|ahnliche (fahrzeuge|angebote|anzeigen)|das konnte (sie|dich) auch interessieren|zuletzt angesehen/;

  /* ---------- Mots-clés ---------- */
  const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'avec', 'pour', 'en', 'go', 'gb', 'to', 'tb', 'mo', 'mb',
    'edition', 'version', 'the', 'un', 'une', 'a', 'd', 'l', 'sur', 'neuf', 'occasion', 'etat', 'tres', 'bon']);
  const STOP_VEHICLE = new Set(['ch', 'cv', 'ps', 'hp', 'kw', 'voiture', 'auto', 'essence', 'diesel', 'hybride', 'electrique',
    'manuelle', 'automatique', 'bvm', 'bva', 'portes', 'places', 'km']);
  const VARIANTS = ['pro', 'max', 'plus', 'mini', 'ultra', 'lite', 'oled', 'slim', 'digital', 'fe', 'se', 'air', 'xl', 'xr', 'xs', 'fold', 'flip'];
  const VEHICLE_VARIANTS = ['gti', 'gtd', 'cabriolet', 'cabrio'];

  const RE_BROKEN = /pour pieces|\bhs\b|hors service|ne (s'allume|fonctionne|marche|charge|demarre) (pas|plus)|en panne|(ecran|vitre|dos) (casse|fissure|brise)e?s?|defectueux|defaillant|(?<![a-z])bloque|(?<![a-z])verrouille|icloud (actif|lock)|a reparer|pour reparation|pieces detachees|for parts|non fonctionnel/g;
  const RE_BROKEN_VEHICLE = /pour pieces|\bhs\b|hors service|ne (demarre|roule|fonctionne|marche) (pas|plus)|en panne|moteur (hs|casse|serre)|casse moteur|boite( de vitesses?)? (hs|cassee)|joint de culasse|accidente|sinistre|epave|non roulant|a reparer|pour reparation|pieces detachees|for parts|motorschaden|getriebeschaden|unfallwagen|unfallfahrzeug|unfallschaden|(?<![a-z])defekt|bastler|ohne tuv/g;
  const RE_NEGATION = /(aucune?s?|pas de|pas d'|sans|ni|jamais|zero|0|non|kein(e|en)?|nicht|ohne)\s+([a-z']+\s+){0,2}$/;

  function isBroken(nctx, vehicle) {
    const re = vehicle ? RE_BROKEN_VEHICLE : RE_BROKEN;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(nctx))) {
      const before = nctx.slice(Math.max(0, m.index - 25), m.index);
      if (!RE_NEGATION.test(before)) return true;
    }
    return false;
  }
  const RE_LOT = /\blot\b|\bx ?[2-9]\b|\b[2-9] ?x\b|\bpack\b|\bbundle\b/;
  const RE_ACCESSORY = /^[^a-z0-9]*(lot de \d+ )?(coques?|etuis?|housses?|pochettes?|verres? trempes?|protections?|protege|films?|skins?|stickers?|boites?|emballages?|supports?|socles?|docks?|stations? de charge|bracelets?|sacoches?|sacs?|cartes? (memoire|sd)|chargeurs?|cables?|adaptateurs?|manettes?|telecommandes?|jeux?|notices?|pieces?|batteries?|ecrans? de remplacement|vitres?)\b/;
  const RE_ACCESSORY_ANY = /\b(boite vide|boite seule|emballage vide|chargeur seul|cable seul|manette seule)\b/;
  const RE_ACCESSORY_VEHICLE = /^[^a-z0-9]*(lot de \d+ )?(jantes?|pneus?|enjoliveurs?|moteurs?|boites? de vitesses?|phares?|feux|pare-?chocs?|retroviseurs?|portieres?|capots?|sieges?|tapis|autoradios?|cles?|porte-?velos?|barres? de toit|attelages?|housses?|baches?|pieces?|kits?|felgen|reifen|kompletträder|komplettrader|winterreifen|sommerreifen)\b/;
  const RE_WANTED = /^(je )?(recherche|cherche|achete|rachete|rachat|suche|kaufe|ankauf)\b/;
  const RE_NOISE = /^(pro|nouveau|nouveaute|a la une|urgent|sponsorise|annonce sponsorisee|livraison (possible|gratuite|offerte)|paiement securise|retours? gratuits?|vendu|reserve|favori|j'aime|\d+ ?(j'aime|favoris?)|aujourd'hui.*|hier.*|il y a .*|\d{1,2}:\d{2}|\d+ vues?|voir plus|plus de details|ajouter au panier|acheter|faire une offre|offre directe|ou offre directe|meilleure offre acceptee|encheres?|\d+ encheres?|top vendeur|vendeur pro|particulier|occasion|d'occasion|neuf|reconditionne|(tres )?bon prix|prix (correct|eleve|tres eleve|juste)|(sehr )?guter preis|fairer preis|erhohter preis|hoher preis|top-?angebot|anzeige|gesponsert|sponsored|neu|handler|privat|professionnel|garantie|mwst\.? ausweisbar|tva recuperable|parken|merken|vergleichen|comparer|sauvegarder|contacter|kontakt|e-?mail|anrufen|appeler)$/;

  const CONDITIONS = [
    ['tres_bon', /comme neuf|tres bon etat|excellent etat|etat (impeccable|parfait|excellent)|parfait etat|tres bon/m],
    ['neuf', /neuf avec etiquette|neuf sans etiquette|jamais (utilise|servi|porte|ouvert)|sous blister|scelle|neuf sous emballage|etat\s*:?\s*neuf\b|^neuf$|brand new/m],
    ['bon', /\bbon etat\b|etat (correct|moyen|satisfaisant)|\bsatisfaisant\b|traces d'usure|quelques rayures/m],
  ];

  function detectCondition(nctx) {
    for (const [key, re] of CONDITIONS) if (re.test(nctx)) return key;
    return null;
  }

  /* ---------- Voitures : année, kilométrage, carburant, boîte ---------- */
  const FUELS = [
    ['hybride', /(?<![a-z])(hybride?s?|hybrid|plug-?in|phev|mhev|e-?tense|e-?hybrid)(?![a-z])/],
    ['gpl', /(?<![a-z])(gpl|lpg|autogas|gnv|cng|erdgas|e85|bioethanol|superethanol|flexfuel)(?![a-z])/],
    ['diesel', /(?<![a-z])(diesel|tdi|hdi|bluehdi|dci|cdi|crdi|tdci|jtd|jtdm|multijet|d-?4d|bluetec|ecoblue|cdti|i-?dtec)(?![a-z])/],
    ['essence', /(?<![a-z])(essence|benzin|benziner|benzine|petrol|gasoline|tsi|tfsi|tce|puretech|vti|thp|ecoboost|sce|mpi|fsi)(?![a-z])/],
    ['electrique', /(?<![a-z])(electrique|elektro|elektrisch|electric|100 ?% electrique)(?![a-z])/],
  ];
  const GEARS = [
    ['automatique', /(?<![a-z])(automatique|boite auto|bva\d?|automatik|automatikgetriebe|automatic|dsg\d?|edc\d?|eat\d|s ?tronic|tiptronic|steptronic|multitronic|powershift|e?-?cvt|[79]g-?tronic|dct|pdk)(?![a-z])/],
    ['manuelle', /(?<![a-z])(manuelle?|boite manuelle|bvm\d?|schaltgetriebe|schaltung|manuell|manual|[56]-gang|[56] vitesses)(?![a-z])/],
  ];

  function detectFuel(nctx) {
    const found = {};
    FUELS.forEach(([k, re]) => { const m = re.exec(nctx); if (m) found[k] = m.index; });
    if (found.hybride != null) return 'hybride';
    if (found.gpl != null) return 'gpl';
    if (found.diesel != null && found.essence != null) return found.diesel < found.essence ? 'diesel' : 'essence';
    if (found.diesel != null) return 'diesel';
    if (found.essence != null) return 'essence';
    if (found.electrique != null) return 'electrique';
    return null;
  }

  function detectGearbox(nctx) {
    let best = null;
    let pos = Infinity;
    GEARS.forEach(([k, re]) => { const m = re.exec(nctx); if (m && m.index < pos) { best = k; pos = m.index; } });
    return best;
  }

  const RE_KM = /(?<![\d.,])(\d{1,3}(?:[ .,]\d{3})+|\d{1,7})\s?kms?(?![a-z/])/g;
  const RE_YEAR_MONTH = /(?<![\d/.-])(0[1-9]|1[0-2])\s?[/.-]\s?((?:19|20)\d{2})(?![\d/.-])/;
  const RE_YEAR_LABEL = /(?<![a-z])(ez|erstzulassung|baujahr|annee|mise en circulation|immatriculation|modele)\s*:?\s*((?:19|20)\d{2})(?!\d)/;
  const RE_YEAR_ALONE = /(?<![\d.,/-])((?:19[5-9]|20[0-4])\d)(?![\d.,/])(?!\s?(km|€|eur|cv|ch|ps|kw|cm|cc|l\b))/g;
  const MAX_YEAR = new Date().getFullYear() + 1;

  /** Kilométrage : la plus grande valeur suivie de « km » (une distance « à 12 km » est plus petite). */
  function detectKm(nctx) {
    let best = null;
    RE_KM.lastIndex = 0;
    let m;
    while ((m = RE_KM.exec(nctx))) {
      const v = parseInt(m[1].replace(/\D/g, ''), 10);
      if (Number.isFinite(v) && v <= 1500000 && (best == null || v > best)) best = v;
    }
    return best;
  }

  /** Année (de première immatriculation) : « 03/2019 », « EZ 2019 », ou « 2019 · 62 000 km ». */
  function detectYear(nLines, exclude) {
    const ok = y => y >= 1950 && y <= MAX_YEAR;
    for (const l of nLines) { const m = RE_YEAR_MONTH.exec(l); if (m && ok(+m[2])) return +m[2]; }
    for (const l of nLines) { const m = RE_YEAR_LABEL.exec(l); if (m && ok(+m[2])) return +m[2]; }
    for (const l of nLines) {
      const t = l.trim();
      if (!(RE_KM.test(t) || /[·•|]/.test(t) || t.length <= 6)) { RE_KM.lastIndex = 0; continue; }
      RE_KM.lastIndex = 0;
      RE_YEAR_ALONE.lastIndex = 0;
      let m;
      while ((m = RE_YEAR_ALONE.exec(t))) {
        const y = +m[1];
        if (ok(y) && !(exclude && exclude.has(m[1]))) return y;
      }
    }
    return null;
  }

  const RE_ATTR_LINE = /(?<![\d.,])\d[\d .,]*\s?kms?(?![a-z/])|(?<![\d/.-])(0[1-9]|1[0-2])\s?[/.-]\s?(19|20)\d{2}|\b\d{2,3}\s?kw\b|\(\d{2,3}\s?(ps|ch|cv)\)|^(essence|diesel|benzin|hybride?|hybrid|elektro|electrique|manuelle|automatique|automatik|schaltgetriebe|gpl|boite (manuelle|automatique))$/;
  const isAttrLine = n => RE_ATTR_LINE.test(n);

  /* ---------- Requête (modèle recherché) ---------- */
  function prepForTokens(s, vehicle) {
    let q = norm(s).replace(/(\d+)\s?(go|gb|to|tb|mo|mb)\b/g, '$1 $2');
    if (vehicle) q = q.replace(/(\d+)\s?(ch|cv|ps|hp)\b/g, '$1 ch');
    return q;
  }

  function queryTokens(query, opts = {}) {
    const vehicle = !!opts.vehicle;
    const q = prepForTokens(query, vehicle);
    const skipYear = opts.year ? String(opts.year) : null;
    return Array.from(new Set(q.split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t)
      && !(vehicle && STOP_VEHICLE.has(t)) && t !== skipYear && (t.length >= 2 || /\d/.test(t)))));
  }

  // Nombre : pas collé à un autre chiffre (« 12 » ≠ « 128 ») ; mot : pas suivi d'une lettre (« pro » ≠ « protection »)
  const tokenRe = t => (/^\d+$/.test(t)
    ? new RegExp('(?<![0-9a-z])' + t + '(?![0-9])')
    : new RegExp('(?<![a-z0-9])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])'));

  /** Voitures : seuls les nombres de 2 chiffres ou plus (208, 3008, 130 ch…) sont obligatoires. */
  const requiredNumeric = (t, vehicle) => /^\d+$/.test(t) && (!vehicle || t.length >= 2);

  function relevance(tokens, nctx, vehicle) {
    if (!tokens.length) return { score: 1, numericOk: true, hits: 0 };
    const ctx = prepForTokens(nctx, vehicle);
    let hits = 0;
    let numericOk = true;
    tokens.forEach(t => {
      const ok = tokenRe(t).test(ctx);
      if (ok) hits++;
      else if (requiredNumeric(t, vehicle)) numericOk = false;
    });
    return { score: hits / tokens.length, numericOk, hits };
  }

  /* ---------- Montants de chaque ligne ---------- */
  function lineInfos(rawLines, cfg) {
    const nLines = rawLines.map(norm);
    return nLines.map((l, i) => {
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
        const after = l.slice(mt.end, mt.end + 40).replace(/^(\s*,-|\s*[¹²³⁴*]+)+/, '');
        if (!(mt.value >= cfg.minPrice && mt.value <= cfg.maxPrice) || SKIP_BEFORE.test(before) || SKIP_AFTER.test(after)) mt.skip = true;
        const nx = ms[k + 1];
        if (nx && /^\s*(a|-|–|et|bis)\s*$/.test(l.slice(mt.end, nx.start))) { mt.skip = true; nx.skip = true; }
      });
      const hasKept = ms.some(x => !x.skip);
      return {
        n: l.trim(),
        raw: rawLines[i].trim(),
        ms,
        hasKept,
        isUrl,
        // ligne utilisable comme contexte : ni vide, ni URL, ni ligne de prix (même ignorés)
        usable: !!l.trim() && !isUrl && !ms.length,
      };
    });
  }

  const inlineText = inf => {
    const t = inf.n.replace(RE_AMOUNT, ' ').replace(/[\s\-–·|:,]+$/, '').replace(/^[\s\-–·|:,]+/, '').replace(/\s+/g, ' ').trim();
    return t.length >= 4 && /[a-z]{2}/.test(t) && inf.ms.filter(x => !x.skip).length === 1 ? t : '';
  };
  const rawInline = inf => inf.raw.replace(RE_AMOUNT_I, ' ').replace(/[\s\-–·|:,]+$/, '').replace(/^[\s\-–·|:,]+/, '').replace(/\s+/g, ' ').trim();

  /** Meilleur titre parmi des lignes : correspond le plus à la recherche, sinon la première (ou la plus longue). */
  function pickTitle(info, idx, cfg, preferFirst) {
    const cands = idx.filter(li => {
      const n = info[li].n;
      return n.length >= 4 && /[a-z]/.test(n) && !RE_NOISE.test(n) && !(cfg.vehicle && isAttrLine(n));
    });
    let best = -1;
    let bestScore = -1;
    cands.forEach((li, pos) => {
      const hits = relevance(cfg.tokens, info[li].n, cfg.vehicle).hits;
      const sc = hits * 1000 + (preferFirst ? (cands.length - pos) * 10 : Math.min(info[li].n.length, 80));
      if (sc > bestScore) { bestScore = sc; best = li; }
    });
    if (best < 0) return { title: '', titleN: '', li: null };
    // Voitures : « Peugeot 208 » (ligne courte) au-dessus de « 1.2 PureTech 82 Active » : on réunit les deux
    if (cfg.vehicle && cands.includes(best - 1) && info[best - 1].n.length < 25) {
      const hitSet = n => new Set(cfg.tokens.filter(t => tokenRe(t).test(prepForTokens(n, true))));
      const prevHits = hitSet(info[best - 1].n);
      const bestHits = hitSet(info[best].n);
      if (prevHits.size && Array.from(prevHits).some(t => !bestHits.has(t))) best -= 1;
    }
    let title = info[best].raw;
    let titleN = info[best].n;
    // AutoScout24 : « Peugeot 208 » puis « 1.2 PureTech 75 Like » sur la ligne suivante
    if (cfg.vehicle && titleN.length < 25 && cands.includes(best + 1) && !/[·•|]/.test(info[best + 1].n)) {
      title += ' ' + info[best + 1].raw;
      titleN += ' ' + info[best + 1].n;
    }
    return { title, titleN, li: best };
  }

  /* ---------- Format « fiches » (raccourci : une fiche par annonce) ---------- */
  const RE_SEP = /^\s*-{4,}\s*$/;

  // Lignes ajoutées par le raccourci : lien, photo et titre complet de l'annonce
  const RE_META = /^\s*@@(URL|IMG|TITLE|LOC)\s+(.*)$/;
  const RE_TITLE_CUT = /,\s*(marque|brand|etat|état|taille|size|condition|couleur|colou?r)\s*:/i;
  const RE_INCL = /^\s*(incl|inclu|tout compris|avec (la )?protection|protection acheteurs? incluse)/;
  const safeUrl = u => (/^https?:\/\/[^\s"'<>]+$/.test(u) && u.length <= 2000 ? u : '');

  function parseBlocks(rawLines, cfg) {
    const blocks = [];
    let cur = [];
    rawLines.forEach(l => {
      if (RE_SEP.test(l)) { blocks.push(cur); cur = []; } else cur.push(l);
    });
    blocks.push(cur);
    const out = [];
    blocks.forEach(allLines => {
      const meta = {};
      const lines = allLines.filter(l => {
        const m = RE_META.exec(l);
        if (m) meta[m[1]] = m[2].trim();
        return !m;
      });
      const info = lineInfos(lines, cfg);
      let kept = [];
      info.forEach(inf => inf.ms.forEach(mt => { if (!mt.skip) kept.push({ inf, mt }); }));
      // Titre complet (Vinted : « iPhone 13, marque : Apple, état : Très bon état, 350,00 € »)
      let attrTitle = '';
      let attrTitleN = '';
      if (meta.TITLE) {
        const full = meta.TITLE.replace(/\s+/g, ' ').trim();
        const cut = full.split(RE_TITLE_CUT)[0];
        attrTitle = cut.replace(RE_AMOUNT_I, ' ').replace(/[\s,·|–-]+$/, '').replace(/\s+/g, ' ').trim();
        attrTitleN = norm(full);
        if (!kept.length) {
          const ti = lineInfos([full], cfg)[0];
          kept = ti.ms.filter(mt => !mt.skip).map(mt => ({ inf: ti, mt }));
        }
      }
      if (!kept.length) return;
      // Ancien prix barré + nouveau prix : on garde le plus bas des prix proches
      const max = Math.max(...kept.map(k => k.mt.value));
      const main = kept.filter(k => k.mt.value >= max * 0.5).sort((a, b) => a.mt.value - b.mt.value)[0];
      const textIdx = [];
      info.forEach((inf, li) => { if (inf.usable) textIdx.push(li); });
      let { title, titleN } = pickTitle(info, textIdx, cfg, true);
      const inl = inlineText(main.inf);
      if (!title && inl) { titleN = inl; title = rawInline(main.inf); }
      if (attrTitle.length >= 3 && /[a-z]/i.test(attrTitle)) { title = attrTitle; titleN = norm(attrTitle); }
      // Vinted : prix « protection acheteurs incluse » (ce que l'acheteur paie vraiment)
      let incl = null;
      info.forEach((inf, li) => inf.ms.forEach(mt => {
        if (incl != null || !(mt.value > main.mt.value && mt.value <= main.mt.value * 1.5 + 5)) return;
        let after = inf.n.slice(mt.end).replace(/^(\s*,-|\s*[¹²³⁴*]+)+/, '');
        if (!after.trim()) after = (info[li + 1] || { n: '' }).n;
        if (RE_INCL.test(after)) incl = mt.value;
      }));
      const ctxLines = info.filter(inf => !inf.isUrl && inf.n).map(inf => (inf === main.inf ? inl : inf.n)).filter(Boolean);
      if (attrTitleN) ctxLines.unshift(attrTitleN);
      out.push({
        price: main.mt.value, title, titleN, ctx: ctxLines.join('\n'), attrLines: info.map(inf => inf.n).filter(Boolean),
        url: safeUrl(meta.URL || ''), img: safeUrl(meta.IMG || ''), incl, loc: (meta.LOC || '').slice(0, 80),
      });
    });
    return { listings: out.slice(0, MAX_LISTINGS), orientation: 'blocks' };
  }

  /* ---------- Format texte brut (page copiée) ---------- */
  function parseLines(rawLines, cfg) {
    let nAll = rawLines.map(norm);
    // On coupe aux sections « annonces similaires », « moins de mots »…
    const endIdx = nAll.findIndex((l, i) => i > 3 && END_MARKERS.test(l));
    if (endIdx > 0) rawLines = rawLines.slice(0, endIdx);
    const info = lineInfos(rawLines, cfg);

    // 1. Prix retenus et lignes de contexte voisines
    const kept = [];
    info.forEach((inf, i) => inf.ms.forEach(mt => { if (!mt.skip) kept.push({ i, mt }); }));
    const between = (from, to, test) => {
      const out = [];
      for (let k = Math.max(0, from); k <= Math.min(info.length - 1, to); k++) if (test(info[k])) out.push(k);
      return out;
    };
    const isUsable = inf => inf.usable;
    const isText = inf => !!inf.n && !inf.isUrl;
    kept.forEach((k, j) => {
      const prev = j > 0 ? kept[j - 1].i : -1;
      const next = j < kept.length - 1 ? kept[j + 1].i : info.length;
      k.before = prev === k.i ? [] : between(prev + 1, k.i - 1, isUsable).slice(-5);
      k.after = next === k.i ? [] : between(k.i + 1, next - 1, isUsable).slice(0, 5);
      k.beforeAll = prev === k.i ? [] : between(prev + 1, k.i - 1, isText);
      k.afterAll = next === k.i ? [] : between(k.i + 1, next - 1, isText);
      k.inline = inlineText(info[k.i]);
    });

    // 2. Orientation : le titre est-il avant ou après le prix ?
    const tokens = cfg.tokens;
    let orientation = cfg.site === 'vinted' ? 'after' : 'before';
    if (tokens.length && kept.length > 1) {
      let vb = 0;
      let va = 0;
      for (let j = 0; j < kept.length - 1; j++) {
        if (kept[j].inline || kept[j + 1].inline) continue;
        const gap = between(kept[j].i + 1, kept[j + 1].i - 1, isUsable);
        if (gap.length < 2) continue;
        let best = -1;
        let bestHits = 0;
        gap.forEach((li, idx) => {
          const h = relevance(tokens, info[li].n, cfg.vehicle).hits;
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

    // 3. Voitures : les caractéristiques (km, année…) sont-elles avant ou après le prix ?
    let attrSide = 'both';
    if (cfg.vehicle && kept.length > 1) {
      let vb = 0;
      let va = 0;
      for (let j = 0; j < kept.length - 1; j++) {
        const a = kept[j].i;
        const b = kept[j + 1].i;
        const kmLines = between(a + 1, b - 1, inf => { RE_KM.lastIndex = 0; return RE_KM.test(inf.n); });
        RE_KM.lastIndex = 0;
        if (!kmLines.length) continue;
        const dStart = kmLines[0] - a;
        const dEnd = b - kmLines[kmLines.length - 1];
        if (dStart < dEnd) va++;
        else if (dEnd < dStart) vb++;
      }
      if (va > vb) attrSide = 'after';
      else if (vb > va) attrSide = 'before';
    }

    // 4. Chaque annonce : titre, contexte
    const top = kept.slice(0, MAX_LISTINGS);
    top.forEach(k => {
      k.idx = k.inline ? [] : (orientation === 'after' ? k.after : k.before);
      if (k.inline) {
        k.titleN = k.inline;
        k.title = rawInline(info[k.i]);
        k.titleLi = k.i;
      } else {
        const t = pickTitle(info, k.idx, cfg, false);
        k.title = t.title;
        k.titleN = t.titleN;
        k.titleLi = t.li;
      }
    });
    const listings = top.map((k, j) => {
      const ctxTexts = k.idx.map(li => info[li].n);
      if (k.inline) ctxTexts.push(k.inline);
      let attrIdx = [];
      if (cfg.vehicle) {
        // On s'arrête au titre de l'annonce suivante / on part du titre de celle-ci
        const nextT = top[j + 1] && top[j + 1].titleLi != null && top[j + 1].titleLi > k.i ? top[j + 1].titleLi : Infinity;
        const ownT = k.titleLi != null && k.titleLi < k.i ? k.titleLi : -1;
        const after = k.afterAll.filter(li => li < nextT);
        const before = k.beforeAll.filter(li => li >= ownT);
        if (attrSide === 'after') attrIdx = after.slice(0, 8);
        else if (attrSide === 'before') attrIdx = before.slice(-8);
        else attrIdx = before.slice(-4).concat(after.slice(0, 4));
      }
      const { title, titleN } = k;
      const attrLines = [info[k.i].n].concat(attrIdx.map(li => info[li].n));
      const ctx = Array.from(new Set(ctxTexts.concat(cfg.vehicle ? attrIdx.map(li => info[li].n) : []))).join('\n');
      return { price: k.mt.value, title, titleN, ctx, attrLines };
    });
    return { listings, orientation, attrSide };
  }

  /* ---------- Analyse principale ---------- */
  /**
   * @param {string} text  texte collé (idéalement précédé de l'URL de la page)
   * @param {object} opts  { query, siteHint, vehicle, year, km, fuel, gearbox, yearRange, kmRange, yearFrom, yearTo, kmMax }
   */
  function parseListings(text, opts = {}) {
    let rawLines = String(text || '').replace(/\r/g, '').split('\n');
    const all = norm(rawLines.join('\n'));
    const site = detectSite(all, opts.siteHint);
    const vehicle = !!opts.vehicle || CAR_SITES.includes(site);
    // Caractéristiques collées sans espace (« 62.000 kmSchaltgetriebe03/2019Benzin »)
    if (vehicle) {
      rawLines = rawLines.map(l => l
        .replace(/(\d\s?km)(?=[A-ZÄÖÜÉ])/g, '$1 ')
        .replace(/([a-zäöüéèß])(?=(0[1-9]|1[0-2])\/(19|20)\d{2})/g, '$1 ')
        .replace(/((?:19|20)\d{2})(?=[A-ZÄÖÜÉ][a-zäöüéè])/g, '$1 '));
    }
    const sold = site === 'ebay' ? detectSold(all) : null;
    const tokens = queryTokens(opts.query, { vehicle, year: opts.year });
    const cfg = {
      site, vehicle, tokens,
      minPrice: vehicle ? 300 : 1,
      maxPrice: vehicle ? 2000000 : 20000,
    };

    const blockMode = rawLines.filter(l => RE_SEP.test(l)).length >= 2;
    const parsed = blockMode ? parseBlocks(rawLines, cfg) : parseLines(rawLines, cfg);
    const yearExclude = new Set(tokens.filter(t => /^\d{4}$/.test(t)));

    let listings = parsed.listings.map(l => {
      const rel = relevance(tokens, l.ctx + '\n' + l.titleN, vehicle);
      const out = {
        price: Math.round(l.price * 100) / 100, title: l.title, titleN: l.titleN, ctx: l.ctx, rel, reason: null,
        cond: vehicle ? null : detectCondition(l.ctx), url: l.url || '', img: l.img || '', incl: l.incl || null, loc: l.loc || '',
      };
      if (vehicle) {
        const attrText = l.attrLines.join('\n');
        out.year = detectYear(l.attrLines, yearExclude);
        out.km = detectKm(attrText);
        out.fuel = detectFuel(attrText + '\n' + l.titleN);
        out.gearbox = detectGearbox(attrText + '\n' + l.titleN);
      }
      return out;
    });

    // Les titres sont-ils présents dans le texte copié ?
    const withHits = listings.filter(l => l.rel.hits > 0).length;
    const relevanceUsed = tokens.length > 0 && listings.length > 0 && withHits / listings.length >= 0.25;
    const minScore = vehicle ? 0.5 : 0.6;

    const qn = norm(opts.query);
    const qTokens = new Set(tokens);
    const yearRange = Number.isFinite(+opts.yearRange) ? +opts.yearRange : 2;
    const kmRange = Number.isFinite(+opts.kmRange) && +opts.kmRange > 0 ? +opts.kmRange : null;
    const wantYear = +opts.year || null;
    const wantKm = opts.km != null && opts.km !== '' && Number.isFinite(+opts.km) ? +opts.km : null;
    const yearFrom = +opts.yearFrom || null;
    const yearTo = +opts.yearTo || null;
    const kmMax = +opts.kmMax || null;
    const fuelLabels = { essence: 'essence', diesel: 'diesel', hybride: 'hybride', electrique: 'électrique', gpl: 'GPL' };

    listings.forEach(l => {
      const c = l.ctx;
      const title = l.titleN || c;
      if (RE_WANTED.test(title)) l.reason = 'annonce de recherche';
      else if (isBroken(c + '\n' + title, vehicle) && !isBroken(qn, vehicle)) l.reason = vehicle ? 'accidentée / en panne' : 'en panne / pour pièces';
      else if (vehicle && RE_ACCESSORY_VEHICLE.test(title) && !RE_ACCESSORY_VEHICLE.test(qn)) l.reason = 'pièce / accessoire';
      else if (!vehicle && ((RE_ACCESSORY.test(title) && !RE_ACCESSORY.test(qn)) || RE_ACCESSORY_ANY.test(title))) l.reason = 'accessoire';
      else if (!vehicle && RE_LOT.test(title) && !RE_LOT.test(qn)) l.reason = 'lot / pack';
      else if (vehicle && /^lot\b/.test(title)) l.reason = 'lot';
      else if (relevanceUsed && (!l.rel.numericOk || l.rel.score < minScore)) l.reason = 'autre modèle';
      if (!l.reason && relevanceUsed) {
        const list = vehicle ? VEHICLE_VARIANTS : VARIANTS;
        const extra = list.find(v => !qTokens.has(v) && new RegExp('(?<![a-z0-9])' + v + '(?![a-z0-9])').test(title));
        if (extra) l.reason = 'autre modèle (' + extra + ')';
      }
      if (!l.reason && vehicle) {
        if (wantYear && l.year && Math.abs(l.year - wantYear) > yearRange) l.reason = 'autre année (' + l.year + ')';
        else if (l.year && ((yearFrom && l.year < yearFrom) || (yearTo && l.year > yearTo))) l.reason = 'autre année (' + l.year + ')';
        else if (kmMax && l.km != null && l.km > kmMax) l.reason = 'kilométrage trop élevé';
        else if (wantKm != null && kmRange && l.km != null && Math.abs(l.km - wantKm) > kmRange) l.reason = 'kilométrage trop différent';
        else if (opts.fuel && l.fuel && l.fuel !== opts.fuel) l.reason = 'autre carburant (' + fuelLabels[l.fuel] + ')';
        else if (opts.gearbox && l.gearbox && l.gearbox !== opts.gearbox) l.reason = 'autre boîte (' + l.gearbox + ')';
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

    listings = listings.map(l => {
      const o = { price: l.price, title: (l.title || '').replace(/\s+/g, ' ').trim().slice(0, 90), cond: l.cond, reason: l.reason };
      if (vehicle) Object.assign(o, { year: l.year || null, km: l.km != null ? l.km : null, fuel: l.fuel || null, gearbox: l.gearbox || null });
      if (l.url) o.url = l.url;
      if (l.img) o.img = l.img;
      if (l.incl) o.incl = Math.round(l.incl * 100) / 100;
      if (l.loc) o.loc = l.loc;
      return o;
    });
    return { site, sold, vehicle, mode: blockMode ? 'blocks' : 'lines', relevanceUsed, orientation: parsed.orientation, listings };
  }

  /** Clé de source utilisée dans les comparables. */
  function sourceKey(result) {
    if (result.site === 'ebay') return result.sold ? 'ebay' : 'ebay_actif';
    return SOURCE_SITES.includes(result.site) ? result.site : 'autre';
  }

  /** Correspondance d'un texte d'annonce avec un modèle recherché (score de 0 à 1). */
  function matchQuery(query, text, vehicle) {
    const tokens = queryTokens(query, { vehicle: !!vehicle });
    if (!tokens.length) return { score: 0, numericOk: false, hits: 0 };
    return relevance(tokens, norm(text), !!vehicle);
  }

  return { parseListings, sourceKey, queryTokens, matchQuery, detectCondition, detectFuel, detectGearbox, detectKm, detectYear, detectSite, norm, CAR_SITES };
});
