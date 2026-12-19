/* ==========================================================================
   app.js — Interface de l'application Revente
   ========================================================================== */
(function () {
  'use strict';

  const C = window.Calc;
  const APP_VERSION = '1.2.0';

  /* ======================================================================
     Constantes
     ====================================================================== */
  const KEYS = {
    items: 'revente.items.v1',
    settings: 'revente.settings.v1',
    draft: 'revente.draft.v1',
    tab: 'revente.tab.v1',
  };

  const CATEGORIES = [
    ['smartphone', 'Smartphone'],
    ['console', 'Console de jeux'],
    ['ecouteurs', 'Écouteurs / casque'],
    ['photo', 'Appareil photo'],
    ['tablette', 'Tablette'],
    ['ordinateur', 'Ordinateur portable'],
    ['montre', 'Montre connectée'],
    ['voiture', 'Voiture'],
    ['autre', 'Autre'],
  ];
  const isCar = cat => cat === 'voiture';
  const FUELS = [['', 'Indifférent'], ['essence', 'Essence'], ['diesel', 'Diesel'], ['hybride', 'Hybride'], ['electrique', 'Électrique'], ['gpl', 'GPL / E85']];
  const GEARBOXES = [['', 'Indifférente'], ['manuelle', 'Manuelle'], ['automatique', 'Automatique']];
  const CONDITIONS = [
    ['neuf', 'Neuf'],
    ['tres_bon', 'Très bon'],
    ['bon', 'Bon'],
    ['a_reparer', 'À réparer'],
    ['hs', 'HS'],
  ];
  // Plateformes de revente : e = électronique, v = voitures
  const PLATFORMS = [
    ['vinted', 'Vinted', 'e'],
    ['leboncoin', 'Leboncoin', 'ev'],
    ['ebay', 'eBay', 'e'],
    ['backmarket', 'Back Market', 'e'],
    ['autoscout24', 'AutoScout24', 'v'],
    ['mobilede', 'mobile.de', 'v'],
    ['autre', 'Main propre / autre', 'ev'],
  ];
  const platformsFor = cat => PLATFORMS.filter(p => p[2].includes(isCar(cat) ? 'v' : 'e'));
  const STATUSES = [
    ['a_acheter', 'À acheter'],
    ['achete', 'Acheté'],
    ['en_vente', 'En vente'],
    ['vendu', 'Vendu'],
  ];

  // Origine des prix comparables
  const SOURCES = [
    ['manuel', 'Saisis à la main', '✎'],
    ['vinted', 'Vinted', 'Vinted'],
    ['leboncoin', 'Leboncoin', 'LBC'],
    ['ebay', 'eBay vendus', 'eBay'],
    ['ebay_actif', 'eBay en vente', 'eBay'],
    ['backmarket', 'Back Market', 'BM'],
    ['autoscout24_fr', 'AutoScout24.fr', 'AS24 FR'],
    ['autoscout24_de', 'AutoScout24.de', 'AS24 DE'],
    ['mobilede', 'mobile.de', 'mobile.de'],
    ['autre', 'Autre site', 'Autre'],
  ];
  const CAR_SOURCES = ['autoscout24_fr', 'autoscout24_de', 'mobilede'];
  const MAX_COMPS = 60;
  const Parser = window.Parser;

  // Boutons de recherche : électronique / voitures
  const SEARCH_SITES = {
    e: [['vinted', 'Vinted'], ['leboncoin', 'Leboncoin'], ['ebay', 'eBay vendus'], ['backmarket', 'Back Market']],
    v: [['leboncoin', 'Leboncoin'], ['autoscout24_fr', 'AutoScout24.fr'], ['autoscout24_de', 'AutoScout24.de'], ['mobilede', 'mobile.de']],
  };

  // Marques : [noms reconnus, nom dans les adresses AutoScout24, identifiant mobile.de]
  const MAKES = [
    ['abarth', 'abarth', 140], ['alfa romeo|alfa', 'alfa-romeo', 900], ['audi', 'audi', 1900], ['bmw', 'bmw', 3500],
    ['chevrolet', 'chevrolet', 5600], ['chrysler', 'chrysler', 5700], ['citroen', 'citroen', 5900], ['cupra', 'cupra', null],
    ['dacia', 'dacia', 6600], ['ds automobiles|ds', 'ds-automobiles', null], ['fiat', 'fiat', 8800], ['ford', 'ford', 9000],
    ['honda', 'honda', 11000], ['hyundai', 'hyundai', 11600], ['jaguar', 'jaguar', 12400], ['jeep', 'jeep', 12600],
    ['kia', 'kia', 13200], ['lancia', 'lancia', 14700], ['land rover', 'land-rover', 14800], ['lexus', 'lexus', 15200],
    ['mazda', 'mazda', 16800], ['mercedes-benz|mercedes benz|mercedes', 'mercedes-benz', 17200], ['mini', 'mini', 17500],
    ['mitsubishi', 'mitsubishi', 17700], ['nissan', 'nissan', 18700], ['opel', 'opel', 19000], ['peugeot', 'peugeot', 19300],
    ['porsche', 'porsche', 20100], ['renault', 'renault', 20700], ['seat', 'seat', 22500], ['skoda', 'skoda', 22900],
    ['smart', 'smart', 23000], ['subaru', 'subaru', 23500], ['suzuki', 'suzuki', 23600], ['tesla', 'tesla', 135],
    ['toyota', 'toyota', 24100], ['volkswagen|vw', 'volkswagen', 25200], ['volvo', 'volvo', 25100],
  ];
  // Marques dont le nom de modèle dans l'adresse AutoScout24 n'est pas devinable : on cherche la marque seule
  const MAKE_ONLY = ['bmw', 'mercedes-benz', 'tesla'];
  const MODEL_STOP = ['serie', 'series', 'classe', 'class', 'grand', 'range', 'new', 'nouvelle', 'nouveau', 'model', 'type', 'neue', 'neuer'];

  /** Marque et modèle tirés du nom (« Peugeot 208 1.2 PureTech » -> peugeot / 208). */
  function parseMake(name) {
    const n = norm(name).replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const [aliases, slug, mobileId] of MAKES) {
      for (const a of aliases.split('|')) {
        if (n === a || n.startsWith(a + ' ')) {
          const m = n.slice(a.length).trim().split(' ')[0] || '';
          const model = !MAKE_ONLY.includes(slug) && /^[a-z0-9]+(-[a-z0-9]+)?$/.test(m) && !MODEL_STOP.includes(m) && m.length <= 15 ? m : '';
          return { slug, mobileId, model };
        }
      }
    }
    return null;
  }

  function carRange(d) {
    const year = C.parseIntLoose(d.year);
    const hasYear = year >= 1950 && year <= 2100;
    const r = Math.max(0, Math.round(C.parseNum(settings.carYearRange)));
    const hasKm = String(d.km || '').trim() !== '';
    const kmMax = hasKm ? Math.ceil((C.parseIntLoose(d.km) + C.parseNum(settings.carKmRange)) / 10000) * 10000 : null;
    return { hasYear, from: year - r, to: year + r, kmMax };
  }

  function searchUrl(site, d) {
    const name = String(d.name || '').trim();
    const q = encodeURIComponent(name);
    const car = isCar(d.category);
    const r = car ? carRange(d) : null;
    switch (site) {
      case 'vinted': return 'https://www.vinted.fr/catalog?search_text=' + q;
      case 'ebay': return 'https://www.ebay.fr/sch/i.html?_nkw=' + q + '&LH_Sold=1&LH_Complete=1';
      case 'backmarket': return 'https://www.backmarket.fr/fr-fr/search?q=' + q;
      case 'leboncoin':
        if (!car) return 'https://www.leboncoin.fr/recherche?text=' + q;
        return 'https://www.leboncoin.fr/recherche?category=2&text=' + q
          + (r.hasYear ? '&regdate=' + r.from + '-' + r.to : '')
          + (r.kmMax ? '&mileage=min-' + r.kmMax : '');
      case 'autoscout24_fr':
      case 'autoscout24_de': {
        const fr = site === 'autoscout24_fr';
        const mk = parseMake(name);
        const path = mk ? '/' + mk.slug + (mk.model ? '/' + mk.model : '') : '';
        return 'https://www.autoscout24.' + (fr ? 'fr' : 'de') + '/lst' + path
          + '?atype=C&cy=' + (fr ? 'F' : 'D') + '&damaged_listing=exclude&desc=0&sort=standard&ustate=N%2CU'
          + (r.hasYear ? '&fregfrom=' + r.from + '&fregto=' + r.to : '')
          + (r.kmMax ? '&kmto=' + r.kmMax : '');
      }
      case 'mobilede': {
        const mk = parseMake(name);
        return 'https://suchen.mobile.de/fahrzeuge/search.html?isSearchRequest=true&s=Car&vc=Car&dam=false'
          + (mk && mk.mobileId ? '&ms=' + mk.mobileId + '%3B%3B%3B' : '')
          + (r.hasYear ? '&fr=' + r.from + '%3A' + r.to : '')
          + (r.kmMax ? '&ml=%3A' + r.kmMax : '');
      }
      default: return '#';
    }
  }

  // Checklist : group = base | securite | acc ; cats = catégories concernées (toutes si absent)
  const CHECKLIST = [
    { id: 'allume', group: 'base', label: "L'appareil s'allume" },
    { id: 'ecran', group: 'base', label: 'Écran OK', hint: 'Pas de fissure, pixel mort, tache ni zone tactile morte' },
    { id: 'boutons', group: 'base', label: 'Boutons OK' },
    { id: 'son', group: 'base', label: 'Son OK', hint: 'Haut-parleur, micro, prise casque' },
    { id: 'charge', group: 'base', label: 'Charge OK', hint: 'Teste le port avec ton propre câble' },
    { id: 'batterie', group: 'base', label: 'Batterie non gonflée', hint: 'Coque ou écran qui se soulève = refus' },
    { id: 'manettes', group: 'base', label: 'Manettes OK, pas de drift', cats: ['console'] },
    { id: 'lecteur', group: 'base', label: 'Lecteur de disque / ventilation OK', cats: ['console'] },
    { id: 'deux_cotes', group: 'base', label: 'Les deux côtés fonctionnent', hint: 'Appairage Bluetooth et réduction de bruit', cats: ['ecouteurs'] },
    { id: 'declenchements', group: 'base', label: 'Nombre de déclenchements vérifié', cats: ['photo'] },
    { id: 'optique', group: 'base', label: 'Capteur et objectif propres', hint: 'Pas de moisissure, rayure ni poussière', cats: ['photo'] },
    { id: 'clavier', group: 'base', label: 'Clavier et pavé tactile OK', cats: ['ordinateur'] },
    { id: 'icloud', group: 'securite', critical: true, short: 'le verrouillage iCloud / Google', label: 'Pas de verrouillage iCloud / compte Google', hint: "iPhone : « Localiser » désactivé, puis réinitialisation devant toi", cats: ['smartphone', 'tablette', 'montre', 'ordinateur'] },
    { id: 'imei', group: 'securite', critical: true, short: "l'IMEI", label: 'IMEI vérifié, non signalé volé', hint: "Compose *#06# : l'IMEI doit correspondre à la boîte ou à la facture", cats: ['smartphone', 'tablette'] },
    { id: 'compte_console', group: 'securite', label: 'Console non bannie, compte supprimé', cats: ['console'] },
    { id: 'acc_chargeur', group: 'acc', label: 'Chargeur' },
    { id: 'acc_boite', group: 'acc', label: "Boîte d'origine" },
    { id: 'acc_cables', group: 'acc', label: 'Câbles' },
    // Voitures (car: true) ; imp = seulement pour un achat à l'étranger ; notImp = seulement en France
    { id: 'v_demarrage', car: true, group: 'base', label: 'Démarre bien à froid', hint: 'Moteur froid à ton arrivée (touche le capot) : pas de bruit ni de fumée anormale' },
    { id: 'v_voyants', car: true, group: 'base', label: 'Aucun voyant allumé', hint: "Les voyants s'allument au contact puis s'éteignent une fois le moteur démarré" },
    { id: 'v_essai', car: true, group: 'base', label: 'Essai routier fait', hint: 'Embrayage, passage des vitesses, freinage, direction droite, pas de bruit ni de vibration' },
    { id: 'v_fuites', car: true, group: 'base', label: 'Pas de fuite ni de fumée', hint: "Sous le moteur ; niveau et couleur de l'huile et du liquide de refroidissement" },
    { id: 'v_carrosserie', car: true, group: 'base', label: 'Carrosserie et châssis sains', hint: 'Rouille, traces de choc, écarts entre les éléments, teintes de peinture différentes' },
    { id: 'v_pneus', car: true, group: 'base', label: 'Pneus et freins en bon état', hint: 'Usure régulière des pneus, disques non creusés' },
    { id: 'v_equipements', car: true, group: 'base', label: 'Équipements OK', hint: 'Climatisation, vitres, phares, fermeture centralisée, écran, radio' },
    { id: 'v_carte_grise', car: true, group: 'securite', critical: true, short: 'la carte grise', label: 'Carte grise au nom du vendeur', hint: "Nom identique à sa pièce d'identité ; numéro de série (VIN) identique à celui gravé sur la voiture" },
    { id: 'v_non_gage', car: true, notImp: true, group: 'securite', critical: true, short: 'le certificat de non-gage', label: 'Certificat de non-gage (Histovec)', hint: 'Rapport Histovec gratuit, fourni par le vendeur : gage, opposition, vol, sinistres, propriétaires' },
    { id: 'v_ct', car: true, notImp: true, group: 'securite', critical: true, short: 'le contrôle technique', label: 'Contrôle technique de moins de 6 mois', hint: 'Obligatoire pour vendre une voiture de plus de 4 ans ; lis les défaillances notées' },
    { id: 'v_km', car: true, group: 'securite', label: 'Kilométrage cohérent', hint: "Compare avec l'historique, le carnet d'entretien, les factures et les anciens contrôles" },
    { id: 'v_cession', car: true, group: 'securite', label: 'Cession signée', hint: 'En France : certificat de cession (Cerfa 15776) et carte grise barrée « Vendu le… ». À l\'étranger : contrat de vente' },
    { id: 'v_papiers_origine', car: true, imp: true, group: 'import', critical: true, short: "les papiers d'origine", label: "Papiers d'origine complets", hint: 'En Allemagne : Zulassungsbescheinigung Teil I et Teil II, plus facture ou contrat de vente (Kaufvertrag)' },
    { id: 'v_coc', car: true, imp: true, group: 'import', label: 'Certificat de conformité (COC)', hint: 'Demandé pour la carte grise française ; sinon à commander au constructeur' },
    { id: 'v_retour', car: true, imp: true, group: 'import', label: 'Retour organisé', hint: 'Plaques export ou temporaires avec assurance, ou transport sur plateau' },
    { id: 'v_cout_cg', car: true, imp: true, group: 'import', label: 'Coût de la carte grise française vérifié', hint: 'Taxe régionale et éventuel malus écologique : simulateur sur le site de l\'ANTS. À saisir dans « Papiers »' },
    { id: 'v_acc_carnet', car: true, group: 'acc', label: "Carnet d'entretien et factures" },
    { id: 'v_acc_cles', car: true, group: 'acc', label: 'Double des clés' },
  ];
  const CHECK_GROUPS = { base: 'Fonctionnement', securite: 'Sécurité', acc: 'Accessoires inclus' };
  const CHECK_GROUPS_CAR = { base: 'Mécanique et carrosserie', securite: 'Papiers', import: "Achat à l'étranger", acc: 'Fourni avec' };

  const ICONS = {
    acheter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11"/></svg>',
    negocier: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/></svg>',
    passer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.2"/></svg>',
  };

  const label = (list, key) => (list.find(x => x[0] === key) || [key, key])[1];

  /* ======================================================================
     Outils
     ====================================================================== */
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const NBSP = '\u00a0';

  /** Montant en euros : « 1 250 € », « 12,50 € », « +45 € », « −8 € ». */
  function eur(n, opts = {}) {
    if (n == null || !Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    const whole = Math.abs(abs - Math.round(abs)) < 0.005;
    const body = (whole ? nf0.format(Math.round(abs)) : nf2.format(abs)) + NBSP + '€';
    if (n < 0 && abs >= 0.005) return '−' + body;
    return (opts.sign && abs >= 0.005 ? '+' : '') + body;
  }

  function pct(r, opts = {}) {
    if (r == null || !Number.isFinite(r)) return '—';
    const v = Math.round(r * 100);
    return (v < 0 ? '−' : (opts.sign && v > 0 ? '+' : '')) + nf0.format(Math.abs(v)) + NBSP + '%';
  }

  /** « a, b et c » */
  const joinFr = list => (list.length <= 1 ? list.join('') : list.slice(0, -1).join(', ') + ' et ' + list[list.length - 1]);

  const signClass = n => (n > 0.004 ? 'pos' : n < -0.004 ? 'neg' : '');
  const fmtCoef = n => String(C.round(n, 2)).replace('.', ',');

  /** Nombre stocké -> texte de champ (« 12,5 »). */
  const numToField = n => (n == null || n === '' || Number(n) === 0 ? '' : String(n).replace('.', ','));

  const todayISO = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const addDaysISO = days => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const fmtDate = iso => {
    if (!iso) return '—';
    const d = new Date(iso.length <= 10 ? iso + 'T12:00:00' : iso);
    return isNaN(d) ? '—' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  let toastTimer;
  function toast(msg, ms = 2600) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  /* ======================================================================
     Stockage (localStorage)
     ====================================================================== */
  let storageOK = true;

  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      storageOK = false;
      return fallback;
    }
  }

  function store(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      storageOK = false;
      toast("Impossible d'enregistrer : stockage plein ou désactivé");
      return false;
    }
  }

  function defaultSettings() {
    return {
      startCapital: 100,
      loan: 100,
      goal: 200,
      deadline: addDaysISO(90),
      targetMultiple: 2,
      negotiationTolerance: 30,
      offerDiscount: 10,
      coefficients: { neuf: 1.15, tres_bon: 1, bon: 0.88, a_reparer: 0.55, hs: 0.3 },
      fees: { vinted: 0, leboncoin: 0, ebay: 0, backmarket: 10, autoscout24: 0, mobilede: 0, autre: 0 },
      sourceDiscount: {
        manuel: 0, vinted: 10, leboncoin: 10, ebay: 0, ebay_actif: 10, backmarket: 20,
        autoscout24_fr: 10, autoscout24_de: 10, mobilede: 10, autre: 10,
      },
      defaultPlatform: 'leboncoin',
      // Voitures
      carTargetMultiple: 1.2,
      carNegotiationTolerance: 15,
      carYearRange: 2,
      carKmRange: 50000,
      carYearPct: 6,
      carKmPct: 2.5,
    };
  }

  function mergeSettings(s) {
    const d = defaultSettings();
    s = s && typeof s === 'object' ? s : {};
    return {
      ...d,
      ...s,
      coefficients: { ...d.coefficients, ...(s.coefficients || {}) },
      fees: { ...d.fees, ...(s.fees || {}) },
      sourceDiscount: { ...d.sourceDiscount, ...(s.sourceDiscount || {}) },
    };
  }

  let settings = mergeSettings(load(KEYS.settings, null));
  let items = load(KEYS.items, []);
  if (!Array.isArray(items)) items = [];
  items.forEach(it => { it.comps = (it.comps || []).map(C.normalizeComp); });

  const saveSettings = () => store(KEYS.settings, settings);
  const saveItems = () => {
    const ok = store(KEYS.items, items);
    requestPersistence();
    return ok;
  };

  let persistAsked = false;
  function requestPersistence() {
    if (persistAsked) return;
    persistAsked = true;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  /* ======================================================================
     Brouillon d'analyse (conservé si l'app est fermée)
     ====================================================================== */
  function newDraft() {
    return {
      id: null,
      name: '',
      category: 'smartphone',
      condition: 'tres_bon',
      price: '',
      repair: '',
      shipping: '',
      travel: '',
      comps: [],
      platform: settings.defaultPlatform,
      repairBeforeSale: true,
      checklist: {},
      notes: '',
      saveStatus: 'a_acheter',
      lastSite: '',
      // Voitures
      year: '',
      km: '',
      fuel: '',
      gearbox: '',
      import: false,
      admin: '',
    };
  }

  let draft = Object.assign(newDraft(), load(KEYS.draft, {}) || {});
  if (!Array.isArray(draft.comps)) draft.comps = [];
  draft.comps = draft.comps.map(C.normalizeComp);

  let draftTimer;
  function persistDraft(now) {
    clearTimeout(draftTimer);
    if (now) store(KEYS.draft, draft);
    else draftTimer = setTimeout(() => store(KEYS.draft, draft), 250);
  }

  const draftInput = d => ({
    price: C.parseNum(d.price),
    repair: C.parseNum(d.repair),
    shipping: C.parseNum(d.shipping),
    travel: C.parseNum(d.travel),
    admin: isCar(d.category) ? C.parseNum(d.admin) : 0,
    comps: d.comps,
    condition: d.condition,
    repairBeforeSale: d.repairBeforeSale,
    platform: d.platform,
    category: d.category,
    year: d.year,
    km: d.km,
  });
  const fmtKm = km => nf0.format(km) + NBSP + 'km';
  /** « 2019 · 62 000 km · Essence · Manuelle » (fiche, article du stock ou annonce importée). */
  function carSpecs(o) {
    if (!o) return '';
    const year = o.year || o.y || '';
    const kmRaw = o.km != null && o.km !== '' ? o.km : o.k;
    const fuel = o.fuel || o.f;
    const gear = o.gearbox || o.g;
    return [year, kmRaw != null && kmRaw !== '' ? fmtKm(C.parseIntLoose(kmRaw)) : '',
      fuel ? label(FUELS, fuel) : '', gear ? label(GEARBOXES, gear) : ''].filter(Boolean).join(' · ');
  }

  /* ======================================================================
     Navigation par onglets
     ====================================================================== */
  let currentTab = 'analyse';
  const TABS = ['analyse', 'stock', 'dashboard', 'settings'];

  function showTab(name, opts = {}) {
    if (!TABS.includes(name)) name = 'analyse';
    currentTab = name;
    $$('.tab').forEach(s => { s.hidden = s.id !== 'tab-' + name; });
    $$('.tab-btn').forEach(b => {
      if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    $('#appTitle').textContent = $('#tab-' + name).dataset.title;
    if (name === 'analyse') renderAnalysis();
    if (name === 'stock') renderStock();
    if (name === 'dashboard') renderDashboard();
    if (name === 'settings') renderSettings();
    renderAppbar();
    if (!opts.keepScroll) window.scrollTo(0, 0);
    try { localStorage.setItem(KEYS.tab, name); } catch (e) { /* ignore */ }
  }

  function renderAppbar() {
    const box = $('#appbarActions');
    box.innerHTML = '';
    if (currentTab === 'analyse') {
      const a = C.analyze(draftInput(draft), settings);
      const names = { acheter: 'ACHETER', negocier: 'NÉGOCIER', passer: 'PASSER' };
      if (names[a.verdict]) {
        let extra = '';
        if (a.verdict === 'negocier') extra = ' · offre ' + eur(a.offer);
        if (a.verdict === 'acheter') extra = ' · ' + eur(a.profit, { sign: true });
        box.innerHTML = `<button type="button" class="pill v-${a.verdict}" id="pillVerdict" aria-label="Voir le résultat : ${names[a.verdict]}">
          <span>${names[a.verdict]}${extra}</span></button>`;
      }
    } else if (currentTab === 'stock') {
      box.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" data-goto="analyse">+ Analyser</button>';
    }
  }

  /* ======================================================================
     ANALYSER
     ====================================================================== */
  const tabAnalyse = $('#tab-analyse');

  function initAnalyseForm() {
    $('#f-category').innerHTML = CATEGORIES.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('#f-fuel').innerHTML = FUELS.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('#f-gearbox').innerHTML = GEARBOXES.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    renderPlatformOptions();
  }

  const platformOptions = (cat, selected) => platformsFor(cat).map(([k, v]) =>
    `<option value="${k}" ${k === selected ? 'selected' : ''}>${esc(v)} (${fmtCoef(C.parseNum(settings.fees[k]))}${NBSP}%)</option>`).join('');

  function renderPlatformOptions() {
    const list = platformsFor(draft.category);
    if (!list.some(p => p[0] === draft.platform)) {
      draft.platform = list.some(p => p[0] === settings.defaultPlatform) ? settings.defaultPlatform : 'leboncoin';
    }
    $('#f-platform').innerHTML = platformOptions(draft.category, draft.platform);
    $('#f-platform').value = draft.platform;
  }

  /** Affiche ce qui dépend de la catégorie (voiture ou électronique). */
  function renderCategoryUI() {
    const car = isCar(draft.category);
    $('#vehicleFields').hidden = !car;
    $('#adminField').hidden = !car;
    $('#costGrid').classList.toggle('grid3-as2', car);
    $('#lblRepair').textContent = car ? 'Réparation / entretien' : 'Réparation';
    $('#lblShipping').textContent = car ? 'Transport' : 'Envoi';
    $('#costHint').textContent = car
      ? 'Transport : plateau ou convoyage. Déplacement : train, carburant, péages. Papiers : carte grise, contrôle technique, plaques, certificat de conformité…'
      : "Réparation : pièces, chargeur, batterie, écran… Envoi : frais pour recevoir l'appareil.";
    $('#f-name').placeholder = car ? 'ex. Peugeot 208 1.2 PureTech' : 'ex. iPhone 12 128 Go';
    const kind = car ? 'v' : 'e';
    const box = $('#searchLinks');
    if (box.dataset.kind !== kind) {
      box.dataset.kind = kind;
      box.innerHTML = SEARCH_SITES[kind].map(([k, v]) =>
        `<a class="btn btn-secondary" data-site="${k}" target="_blank" rel="noopener">${esc(v)} <span aria-hidden="true">↗</span></a>`).join('');
    }
    renderPlatformOptions();
    updateSearchLinks();
  }

  function fillForm() {
    $$('[data-field]', tabAnalyse).forEach(el => {
      const k = el.dataset.field;
      if (el.type === 'checkbox') el.checked = !!draft[k];
      else el.value = draft[k] == null ? '' : draft[k];
    });
    renderConditionChips();
    renderCategoryUI();
    renderChecklist();
    renderComps();
    updateEditState();
    renderSaveStatus();
    renderAnalysis();
  }

  function renderConditionChips() {
    $('#f-condition').innerHTML = CONDITIONS.map(([k, v]) =>
      `<button type="button" class="chip" role="radio" data-cond="${k}" aria-checked="${draft.condition === k}">${esc(v)}</button>`
    ).join('');
    $('#repairRow').hidden = !(draft.condition === 'a_reparer' || draft.condition === 'hs');
  }

  function renderSaveStatus() {
    $('#saveStatus').innerHTML = STATUSES.slice(0, 2).map(([k, v]) =>
      `<button type="button" role="radio" data-save-status="${k}" aria-checked="${draft.saveStatus === k}">${esc(v)}</button>`
    ).join('');
  }

  function updateEditState() {
    const editing = !!draft.id && items.some(it => it.id === draft.id);
    if (draft.id && !editing) draft.id = null; // article supprimé entre-temps
    $('#editBanner').hidden = !editing;
    $('#saveStatusWrap').hidden = editing;
    $('#saveBtn').textContent = editing ? "Mettre à jour l'article" : 'Enregistrer dans le stock';
    $('#resetBtn').textContent = editing ? 'Fermer sans enregistrer' : 'Nouvelle analyse';
    if (editing) $('#editBannerText').textContent = 'Modification de « ' + (draft.name || 'article') + ' »';
  }

  function updateSearchLinks() {
    const hasName = !!String(draft.name || '').trim();
    $$('#searchLinks a').forEach(a => {
      a.href = searchUrl(a.dataset.site, draft);
      if (hasName) a.removeAttribute('aria-disabled');
      else a.setAttribute('aria-disabled', 'true');
    });
    const hint = $('#searchHint');
    if (isCar(draft.category) && hasName) {
      const mk = parseMake(draft.name);
      const parts = [];
      if (!carRange(draft).hasYear) parts.push("Indique l'année et le kilométrage : les recherches seront filtrées autour de ta voiture.");
      if (!mk) parts.push('Marque non reconnue : choisis la marque et le modèle sur AutoScout24 et mobile.de.');
      else if (!mk.mobileId) parts.push('Sur mobile.de, choisis la marque et le modèle sur le site.');
      else parts.push('mobile.de s\'ouvre sur la marque : choisis le modèle sur le site.');
      if (mk && !mk.model) parts.push('Sur AutoScout24, choisis le modèle sur le site.');
      hint.textContent = parts.join(' ');
      hint.hidden = false;
    } else {
      hint.hidden = true;
    }
  }

  /* ---------- Prix comparables ---------- */
  const srcLabel = k => label(SOURCES, k);
  const srcShort = k => (SOURCES.find(x => x[0] === k) || [k, k, k])[2];

  function renderComps() {
    const comps = draft.comps;
    const target = C.vehicleTarget(draftInput(draft));
    const values = comps.map(c => C.compValue(c, settings, target));
    const flags = C.detectOutliers(values);
    const n = comps.length;

    // Résumé par source
    const groups = C.sourceSummary(comps, settings, target);
    $('#sourceSummary').innerHTML = groups.map(g => {
      const disc = C.parseNum(settings.sourceDiscount[g.s]);
      const adj = Math.abs(g.effMedian - g.median) >= 1 ? ` → ${eur(Math.round(g.effMedian))}` : '';
      const carFix = target && (target.year || target.km != null) && g.s !== 'manuel';
      const why = [disc ? `décote ${fmtCoef(disc)}${NBSP}%` : '', carFix ? 'année et km corrigés' : ''].filter(Boolean).join(', ');
      return `<div class="src-row">
        <span class="src-badge src-${g.s}">${esc(srcShort(g.s))}</span>
        <span class="src-text"><strong>${g.count} prix ${g.s === 'manuel' ? 'saisi' + (g.count > 1 ? 's' : '') : (g.s === 'ebay' ? 'vendu' + (g.count > 1 ? 's' : '') : '')}</strong>
          <small>${esc(srcLabel(g.s))} · médiane ${eur(Math.round(g.median))}${adj}${why && adj ? ` (${why})` : ''}</small></span>
        <button type="button" class="icon-btn" data-remove-source="${g.s}" aria-label="Retirer les prix ${esc(srcLabel(g.s))}">×</button>
      </div>`;
    }).join('');

    // Détail de chaque prix
    $('#compDetails').hidden = n === 0;
    $('#compDetailsSummary').textContent = `Voir les ${n} prix`;
    $('#compList').innerHTML = comps.map((c, i) => {
      const out = flags[i];
      const tip = [srcLabel(c.s), c.c ? label(CONDITIONS, c.c) : '', carSpecs(c), c.t].filter(Boolean).join(' · ');
      return `<li class="comp-chip${out ? ' outlier' : ''}" title="${esc(tip)}">
        <span class="v">${eur(c.p)}</span><span class="src-mini">${esc(srcShort(c.s))}</span>${out ? '<small>écarté</small>' : ''}
        <button type="button" class="x" data-remove-comp="${i}" aria-label="Supprimer ${esc(eur(c.p))} (${esc(srcLabel(c.s))})">×</button>
      </li>`;
    }).join('');

    $('#compCount').textContent = n + ' prix';
    const removed = flags.filter(Boolean).length;
    let hint = '';
    if (n < 3) hint = n ? `Encore ${3 - n} prix minimum pour obtenir une estimation.` : '';
    else if (removed) hint = `${removed} valeur${removed > 1 ? 's' : ''} aberrante${removed > 1 ? 's' : ''} écartée${removed > 1 ? 's' : ''} du calcul.`;
    else if (n >= MAX_COMPS) hint = `Maximum atteint (${MAX_COMPS} prix).`;
    $('#compHint').textContent = hint;
    const full = n >= MAX_COMPS;
    $('#compAdd').disabled = full;
    $('#compInput').disabled = full;
  }

  function addComps() {
    const input = $('#compInput');
    const vals = C.parseList(input.value);
    if (!vals.length) {
      toast('Saisis un prix valide (ex. 125 ou 125,50)');
      input.focus();
      return;
    }
    const room = MAX_COMPS - draft.comps.length;
    if (room <= 0) { toast(MAX_COMPS + ' prix maximum'); return; }
    draft.comps.push(...vals.slice(0, room).map(v => ({ p: C.round(v, 2), s: 'manuel', c: null, t: '' })));
    if (vals.length > room) toast(MAX_COMPS + ' prix maximum : les suivants sont ignorés');
    input.value = '';
    persistDraft();
    renderComps();
    renderAnalysis();
    if (draft.comps.length < MAX_COMPS) input.focus();
  }

  /* ---------- Import des annonces copiées ---------- */
  let importState = null;

  function runImport(text) {
    const car = isCar(draft.category);
    const r = car ? carRange(draft) : null;
    const res = Parser.parseListings(text, {
      query: draft.name,
      siteHint: draft.lastSite,
      vehicle: car,
      year: car && r.hasYear ? C.parseIntLoose(draft.year) : null,
      km: car && String(draft.km || '').trim() !== '' ? C.parseIntLoose(draft.km) : null,
      fuel: car ? draft.fuel || null : null,
      gearbox: car ? draft.gearbox || null : null,
      yearRange: C.parseNum(settings.carYearRange),
      kmRange: C.parseNum(settings.carKmRange),
    });
    if (!res.listings.length) {
      toast("Aucun prix trouvé dans le texte copié. Copie la page de résultats d'annonces.", 4000);
      return false;
    }
    importState = { res, source: Parser.sourceKey(res), checked: res.listings.map(l => !l.reason), replace: true };
    openImportSheet();
    return true;
  }

  async function pasteFromClipboard() {
    if (navigator.clipboard && navigator.clipboard.readText) {
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          if (runImport(text)) $('#pasteFallback').hidden = true;
          return;
        }
        toast("Le presse-papiers est vide : copie d'abord la page d'annonces", 3500);
      } catch (err) { /* accès refusé : on propose la zone de collage */ }
    }
    $('#pasteFallback').hidden = false;
    $('#pasteArea').focus();
  }

  function importSelected() {
    const { res, checked } = importState;
    return res.listings.filter((_, i) => checked[i]);
  }

  function importMeta() {
    const { source } = importState;
    const sel = importSelected();
    const prices = sel.map(l => l.price).sort((a, b) => a - b);
    const med = prices.length ? C.median(prices) : null;
    const disc = C.parseNum(settings.sourceDiscount[source]);
    let meta = `${sel.length} retenue${sel.length > 1 ? 's' : ''} sur ${importState.res.listings.length}`;
    if (med != null) meta += ` · médiane ${eur(Math.round(med))}`;
    if (disc) meta += ` · décote de ${fmtCoef(disc)}${NBSP}% appliquée (prix demandés)`;
    return meta;
  }

  function openImportSheet() {
    const { res, source, checked } = importState;
    const existing = draft.comps.filter(c => c.s === source).length;
    const reasonsCount = res.listings.filter(l => l.reason).length;
    let warn = '';
    if (!String(draft.name || '').trim()) {
      warn = `<p class="warn-box">Saisis le nom du modèle (en haut) pour que l'app écarte automatiquement les autres modèles.</p>`;
    } else if (!res.relevanceUsed) {
      warn = `<p class="warn-box">Les titres des annonces n'apparaissent pas dans le texte copié : vérifie que la recherche correspond bien à « ${esc(draft.name)} ».</p>`;
    } else if (res.vehicle && !carRange(draft).hasYear) {
      warn = `<p class="warn-box">Indique l'année et le kilométrage de la voiture (en haut) : l'app écartera les annonces trop différentes et corrigera les autres prix.</p>`;
    }
    const rows = res.listings.map((l, i) => `
      <label class="import-row${checked[i] ? '' : ' off'}">
        <input type="checkbox" class="box" data-imp="${i}" ${checked[i] ? 'checked' : ''}>
        <span class="t">${esc(l.title || 'Annonce ' + (i + 1))}
          <small>${[l.cond ? label(CONDITIONS, l.cond) : '', res.vehicle ? carSpecs(l) : '', l.reason ? 'écartée : ' + l.reason : ''].filter(Boolean).map(esc).join(' · ')}</small></span>
        <strong>${eur(l.price)}</strong>
      </label>`).join('');
    openSheet(`${sheetHead(srcLabel(source) + ' · ' + res.listings.length + ' annonce' + (res.listings.length > 1 ? 's' : ''))}
      <div class="sheet-body">
        <p class="meta" id="importMeta">${esc(importMeta())}</p>
        ${warn}
        ${reasonsCount ? `<p class="hint" style="margin:0 0 8px">${reasonsCount} annonce${reasonsCount > 1 ? 's' : ''} écartée${reasonsCount > 1 ? 's' : ''} automatiquement (décochée${reasonsCount > 1 ? 's' : ''}). Coche ou décoche si besoin.</p>` : ''}
        <div class="import-list">${rows}</div>
        ${existing ? `<label class="switch-row">
          <span><strong>Remplacer les ${existing} prix ${esc(srcLabel(source))} déjà ajoutés</strong><small>Évite de compter deux fois les mêmes annonces</small></span>
          <input type="checkbox" class="switch" data-imp-replace ${importState.replace ? 'checked' : ''}>
        </label>` : ''}
        <div class="sheet-actions">
          <button type="button" class="btn btn-primary btn-lg" data-sheet="import-confirm" id="importConfirm"></button>
          <button type="button" class="btn btn-ghost btn-lg" data-sheet="close">Annuler</button>
        </div>
      </div>`);
    updateImportButton();
  }

  function updateImportButton() {
    const n = importSelected().length;
    const btn = $('#importConfirm');
    if (!btn) return;
    btn.textContent = n ? `Utiliser ces ${n} prix` : 'Aucune annonce cochée';
    btn.disabled = !n;
    $('#importMeta').textContent = importMeta();
  }

  function confirmImport() {
    const { source } = importState;
    const add = importSelected().map(l => C.normalizeComp({
      p: l.price, s: source, c: l.cond || null, t: (l.title || '').slice(0, 60), y: l.year, k: l.km, f: l.fuel, g: l.gearbox,
    }));
    let comps = draft.comps.slice();
    if (importState.replace) comps = comps.filter(c => c.s !== source);
    const room = Math.max(0, MAX_COMPS - comps.length);
    comps = comps.concat(add.slice(0, room));
    draft.comps = comps;
    persistDraft(true);
    importState = null;
    $('#pasteArea').value = '';
    closeSheet();
    renderComps();
    renderAnalysis();
    toast(`${Math.min(add.length, room)} prix ajoutés à l'estimation` + (add.length > room ? ` (maximum ${MAX_COMPS})` : ''));
    setTimeout(() => $('#resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }

  /* ---------- Checklist ---------- */
  const checklistFor = (cat, imp) => CHECKLIST.filter(c => (isCar(cat)
    ? c.car && (!c.imp || imp) && !(c.notImp && imp)
    : !c.car && (!c.cats || c.cats.includes(cat))));

  function renderChecklist() {
    const list = checklistFor(draft.category, draft.import);
    const groups = isCar(draft.category) ? CHECK_GROUPS_CAR : CHECK_GROUPS;
    let html = '';
    Object.keys(groups).forEach(g => {
      const rows = list.filter(c => c.group === g);
      if (!rows.length) return;
      html += `<h3 class="check-group">${groups[g]}</h3>`;
      html += rows.map(c => `
        <label class="check">
          <input type="checkbox" class="box" data-check="${c.id}" ${draft.checklist[c.id] ? 'checked' : ''}>
          <span>${esc(c.label)}${c.critical ? '<span class="tag">Indispensable</span>' : ''}
            ${c.hint ? `<small>${esc(c.hint)}</small>` : ''}</span>
        </label>`).join('');
    });
    $('#checklist').innerHTML = html;
    updateCheckCount();
  }

  function checkProgress(category, checklist, imp) {
    const list = checklistFor(category, imp).filter(c => c.group !== 'acc');
    const done = list.filter(c => checklist && checklist[c.id]).length;
    const missingCritical = list.filter(c => c.critical && !(checklist && checklist[c.id]));
    return { done, total: list.length, missingCritical };
  }

  function updateCheckCount() {
    const p = checkProgress(draft.category, draft.checklist, draft.import);
    $('#checkCount').textContent = `${p.done}/${p.total}`;
  }

  /* ---------- Résultat ---------- */
  function renderAnalysis() {
    const a = C.analyze(draftInput(draft), settings);
    $('#costTotal').textContent = eur(a.cost);

    const v = $('#verdict');
    v.className = 'verdict ' + a.verdict;
    const body = $('#resultBody');

    if (!a.enoughComps) {
      const missing = 3 - a.est.count;
      v.classList.add('small');
      v.innerHTML = `<p class="verdict-title">${ICONS.info} En attente</p>
        <p class="verdict-sub">Ajoute encore ${missing} prix comparable${missing > 1 ? 's' : ''} pour obtenir le verdict.</p>`;
      body.innerHTML = '';
      renderAppbar();
      return;
    }

    const multTxt = '×' + fmtCoef(a.multiple);
    if (a.verdict === 'prix') {
      v.classList.add('small');
      v.innerHTML = `<p class="verdict-title">${ICONS.info} Prix max : ${eur(a.maxBuy)}</p>
        <p class="verdict-sub">Saisis le prix demandé par le vendeur pour obtenir le verdict.</p>`;
    } else if (a.verdict === 'acheter') {
      v.innerHTML = `<p class="verdict-title">${ICONS.acheter} ACHETER</p>
        <p class="verdict-sub">Le prix demandé est sous ton prix max (${eur(a.maxBuy)}). Bénéfice estimé <strong>${eur(a.profit, { sign: true })}</strong>.</p>`;
    } else if (a.verdict === 'negocier') {
      v.innerHTML = `<p class="verdict-title">${ICONS.negocier} NÉGOCIER</p>
        <p class="verdict-sub">Le vendeur demande ${eur(a.asking)}, soit ${eur(a.asking - a.maxBuy)} au-dessus de ton prix max.</p>
        <div class="offer"><span>Propose</span><strong>${eur(a.offer)}</strong></div>
        <p class="verdict-sub">Ne dépasse pas <strong>${eur(a.maxBuy)}</strong>.</p>`;
    } else {
      const why = a.maxBuy <= 0
        ? `Même gratuit, l'objectif ${multTxt} n'est pas atteignable avec ces frais.`
        : `Il faudrait une baisse de ${pct(a.discountNeeded)} (prix max ${eur(a.maxBuy)}).`;
      v.innerHTML = `<p class="verdict-title">${ICONS.passer} PASSER</p><p class="verdict-sub">${esc(why)}</p>`;
    }

    // Rappel de la checklist sous le verdict
    let checkHtml = '';
    if (a.verdict !== 'passer') {
      const p = checkProgress(draft.category, draft.checklist, draft.import);
      if (p.missingCritical.length) {
        checkHtml = `<div class="check-status warn">${ICONS.warn}
          <span>Avant de payer, vérifie ${esc(joinFr(p.missingCritical.map(c => c.short || c.label)))}.</span></div>`;
      } else if (p.done < p.total) {
        checkHtml = `<div class="check-status">Checklist : ${p.done}/${p.total} points vérifiés.</div>`;
      } else {
        checkHtml = `<div class="check-status ok">Checklist complète : ${p.done}/${p.total}.</div>`;
      }
    }

    const platformName = label(PLATFORMS, draft.platform);
    const condName = label(CONDITIONS, a.resaleCondition);
    const removed = a.est.removed;
    const onlyManual = a.sources.every(g => g.s === 'manuel');
    const srcTxt = a.sources.map(g => `${g.count} ${g.s === 'manuel' ? 'saisis' : srcLabel(g.s)}`).join(', ');
    const carNote = a.target && a.adjusted
      ? `${a.adjusted} prix ramené${a.adjusted > 1 ? 's' : ''} à ${[a.target.year, a.target.km != null ? fmtKm(a.target.km) : ''].filter(Boolean).join(' et ')} (${fmtCoef(C.parseNum(settings.carYearPct))}${NBSP}% par an, ${fmtCoef(C.parseNum(settings.carKmPct))}${NBSP}% par 10${NBSP}000${NBSP}km)`
      : '';
    const note = [
      onlyManual
        ? `Médiane des ${a.est.count} prix saisis : ${eur(Math.round(a.est.raw.median))}`
        : `${a.est.count} prix (${srcTxt}), ${isCar(draft.category) ? 'décote prise' : 'décote et état des annonces pris'} en compte : médiane ${eur(Math.round(a.est.raw.median))}`,
      carNote,
      `état « ${condName} » ×${fmtCoef(a.est.coef)}`,
      removed.length ? `${removed.length} valeur${removed.length > 1 ? 's' : ''} aberrante${removed.length > 1 ? 's' : ''} écartée${removed.length > 1 ? 's' : ''} (${removed.slice(0, 4).map(x => eur(Math.round(x))).join(', ')}${removed.length > 4 ? '…' : ''})` : 'aucune valeur aberrante',
    ].filter(Boolean).join(' · ');

    let rows = `
      <div class="row"><span>Prix de revente visé</span><strong>${eur(a.sale)}</strong></div>
      <div class="row"><span>Frais ${esc(platformName)} (${fmtCoef(a.feePct * 100)}${NBSP}%)</span><strong>${a.platformFee ? eur(-a.platformFee) : eur(0)}</strong></div>
      <div class="row"><span>Revenu net</span><strong>${eur(a.net)}</strong></div>`;
    if (a.asking > 0) {
      rows += `
      <div class="row"><span>Coût total<small>Achat ${eur(a.asking)} + frais ${eur(a.extras)}</small></span><strong>${eur(-a.cost)}</strong></div>
      <div class="row big"><span>Bénéfice net<small>de ${eur(a.profitLow, { sign: true })} à ${eur(a.profitHigh, { sign: true })}</small></span><strong class="${signClass(a.profit)}">${eur(a.profit, { sign: true })}</strong></div>
      <div class="row"><span>Marge sur le prix de vente</span><strong class="${signClass(a.margin)}">${pct(a.margin)}</strong></div>
      <div class="row"><span>Retour sur investissement</span><strong class="${signClass(a.roi)}">${pct(a.roi, { sign: true })}</strong></div>`;
    }

    body.innerHTML = `
      ${checkHtml}
      <div class="range" aria-label="Fourchette de revente estimée">
        <div><span class="lbl">Basse</span><span class="val">${eur(a.est.low)}</span></div>
        <div class="mid"><span class="lbl">Médiane</span><span class="val">${eur(a.est.median)}</span></div>
        <div><span class="lbl">Haute</span><span class="val">${eur(a.est.high)}</span></div>
      </div>
      <div class="rows">${rows}</div>
      <div class="maxbuy">
        <span>Prix d'achat max conseillé<small>pour revendre ${multTxt} le coût total</small></span>
        <strong>${a.maxBuy > 0 ? eur(a.maxBuy) : '—'}</strong>
      </div>
      <p class="calc-note">${esc(note)}.</p>`;
    renderAppbar();
  }

  /* ---------- Enregistrement ---------- */
  function draftToItemFields(d) {
    return {
      name: String(d.name || '').trim(),
      category: d.category,
      condition: d.condition,
      price: C.parseNum(d.price),
      repair: C.parseNum(d.repair),
      shipping: C.parseNum(d.shipping),
      travel: C.parseNum(d.travel),
      admin: isCar(d.category) ? C.parseNum(d.admin) : 0,
      comps: d.comps.map(C.normalizeComp),
      platform: d.platform,
      repairBeforeSale: !!d.repairBeforeSale,
      checklist: { ...d.checklist },
      notes: String(d.notes || '').trim(),
      year: isCar(d.category) && C.parseIntLoose(d.year) > 1900 ? C.parseIntLoose(d.year) : null,
      km: isCar(d.category) && String(d.km || '').trim() !== '' ? C.parseIntLoose(d.km) : null,
      fuel: isCar(d.category) ? d.fuel || '' : '',
      gearbox: isCar(d.category) ? d.gearbox || '' : '',
      import: isCar(d.category) && !!d.import,
    };
  }

  function saveDraftToStock() {
    if (!String(draft.name || '').trim()) {
      toast('Donne un nom au produit');
      $('#f-name').focus();
      return;
    }
    const now = new Date().toISOString();
    const fields = draftToItemFields(draft);
    const existing = draft.id && items.find(it => it.id === draft.id);
    let saved;
    if (existing) {
      Object.assign(existing, fields, { updatedAt: now });
      saved = existing;
      toast('Article mis à jour');
    } else {
      saved = {
        id: uid(), createdAt: now, updatedAt: now,
        status: 'a_acheter', paidPrice: null, purchaseDate: null, sale: null,
        ...fields,
      };
      items.unshift(saved);
      toast('Ajouté au stock');
    }
    saveItems();
    const wantBought = !existing && draft.saveStatus === 'achete';
    draft = newDraft();
    persistDraft(true);
    fillForm();
    window.scrollTo(0, 0);
    if (wantBought) openBuyForm(saved.id, 'achete');
  }

  function resetDraft() {
    const editing = !!draft.id;
    const hasData = draft.name || draft.price || draft.comps.length;
    if (!editing && hasData && !confirm('Effacer cette analyse et en commencer une nouvelle ?')) return;
    draft = newDraft();
    persistDraft(true);
    fillForm();
    window.scrollTo(0, 0);
    if (editing) showTab('stock');
  }

  function editItem(id) {
    const it = items.find(x => x.id === id);
    if (!it) return;
    draft = Object.assign(newDraft(), {
      id: it.id,
      name: it.name,
      category: it.category,
      condition: it.condition,
      price: numToField(it.price),
      repair: numToField(it.repair),
      shipping: numToField(it.shipping),
      travel: numToField(it.travel),
      comps: (it.comps || []).map(C.normalizeComp),
      platform: it.platform || settings.defaultPlatform,
      repairBeforeSale: it.repairBeforeSale !== false,
      checklist: { ...(it.checklist || {}) },
      notes: it.notes || '',
      admin: numToField(it.admin),
      year: it.year ? String(it.year) : '',
      km: it.km != null ? String(it.km) : '',
      fuel: it.fuel || '',
      gearbox: it.gearbox || '',
      import: !!it.import,
    });
    persistDraft(true);
    closeSheet();
    fillForm();
    showTab('analyse');
  }

  /* ---------- Événements du formulaire ---------- */
  function onFieldChange(e) {
    const el = e.target;
    if (el.dataset.check) {
      draft.checklist[el.dataset.check] = el.checked;
      updateCheckCount();
      persistDraft();
      renderAnalysis();
      return;
    }
    const k = el.dataset.field;
    if (!k) return;
    draft[k] = el.type === 'checkbox' ? el.checked : el.value;
    if (k === 'category') { renderCategoryUI(); renderChecklist(); renderComps(); }
    if (k === 'import') renderChecklist();
    if (k === 'name') { updateSearchLinks(); updateEditState(); }
    if (k === 'year' || k === 'km') { updateSearchLinks(); renderComps(); }
    persistDraft();
    renderAnalysis();
  }

  tabAnalyse.addEventListener('input', onFieldChange);
  tabAnalyse.addEventListener('change', onFieldChange);

  tabAnalyse.addEventListener('click', e => {
    const chip = e.target.closest('[data-cond]');
    if (chip) {
      draft.condition = chip.dataset.cond;
      renderConditionChips();
      persistDraft();
      renderAnalysis();
      return;
    }
    const rm = e.target.closest('[data-remove-comp]');
    if (rm) {
      draft.comps.splice(Number(rm.dataset.removeComp), 1);
      persistDraft();
      renderComps();
      renderAnalysis();
      return;
    }
    const rs = e.target.closest('[data-remove-source]');
    if (rs) {
      const src = rs.dataset.removeSource;
      draft.comps = draft.comps.filter(c => c.s !== src);
      persistDraft();
      renderComps();
      renderAnalysis();
      toast('Prix ' + srcLabel(src) + ' retirés');
      return;
    }
    const ss = e.target.closest('[data-save-status]');
    if (ss) {
      draft.saveStatus = ss.dataset.saveStatus;
      renderSaveStatus();
      persistDraft();
      return;
    }
    const link = e.target.closest('#searchLinks a');
    if (link && link.getAttribute('aria-disabled') === 'true') {
      e.preventDefault();
      toast("Saisis d'abord le nom / modèle");
      $('#f-name').focus();
    } else if (link) {
      draft.lastSite = link.dataset.site;
      persistDraft(true);
    }
  });

  // Garde le clavier ouvert quand on touche « Ajouter » (saisie rapide sur iPhone)
  $('#compAdd').addEventListener('pointerdown', e => {
    if (document.activeElement === $('#compInput')) e.preventDefault();
  });
  $('#compAdd').addEventListener('click', addComps);
  $('#pasteBtn').addEventListener('click', pasteFromClipboard);
  $('#pasteAnalyze').addEventListener('click', () => {
    const t = $('#pasteArea').value;
    if (!t.trim()) { toast('Colle d\'abord le texte de la page'); $('#pasteArea').focus(); return; }
    runImport(t);
  });
  $('#pasteArea').addEventListener('input', e => {
    // Analyse automatique dès qu'un long texte est collé
    if (e.inputType === 'insertFromPaste' || e.target.value.length > 200) {
      const t = e.target.value;
      setTimeout(() => { if ($('#pasteArea').value === t) { $('#pasteArea').blur(); runImport(t); } }, 120);
    }
  });
  $('#compInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); addComps(); }
  });
  $('#saveBtn').addEventListener('click', saveDraftToStock);
  $('#resetBtn').addEventListener('click', resetDraft);
  $('#cancelEdit').addEventListener('click', resetDraft);

  /* ======================================================================
     STOCK
     ====================================================================== */
  let stockFilter = 'all';
  let stockQuery = '';

  function itemSummary(it) {
    const cost = C.itemCost(it);
    if (it.status === 'vendu' && it.sale) {
      const p = C.realProfit(it);
      return {
        left: `Vendu ${eur(C.parseNum(it.sale.price))} · coût ${eur(cost)}`,
        right: `<strong class="${signClass(p)}">${eur(p, { sign: true })}</strong>`,
      };
    }
    const a = C.itemEstimate(it, settings);
    if (!a.enoughComps) return { left: `Coût ${eur(cost)} · pas d'estimation`, right: '' };
    return {
      left: `Coût ${eur(cost)} · revente ≈ ${eur(a.sale)}`,
      right: `<strong class="${signClass(a.profit)}">≈${NBSP}${eur(a.profit, { sign: true })}</strong>`,
    };
  }

  function renderStock() {
    const counts = { all: items.length };
    STATUSES.forEach(([k]) => { counts[k] = items.filter(it => it.status === k).length; });
    const filters = [['all', 'Tous'], ...STATUSES];
    $('#stockFilters').innerHTML = filters.map(([k, v]) =>
      `<button type="button" class="filter" role="radio" data-filter="${k}" aria-checked="${stockFilter === k}">${esc(v)}<b>${counts[k]}</b></button>`
    ).join('');

    const q = norm(stockQuery);
    const list = items
      .filter(it => stockFilter === 'all' || it.status === stockFilter)
      .filter(it => !q || norm(it.name + ' ' + (it.notes || '')).includes(q))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    $('#stockList').innerHTML = list.map(it => {
      const s = itemSummary(it);
      return `<li><button type="button" class="item" data-item="${it.id}">
        <span class="item-top"><span class="item-name">${esc(it.name || 'Sans nom')}</span>
          <span class="badge ${it.status}">${esc(label(STATUSES, it.status))}</span></span>
        <span class="item-meta">${esc([label(CATEGORIES, it.category), isCar(it.category) ? [it.year, it.km != null ? fmtKm(it.km) : ''].filter(Boolean).join(' · ') : '', label(CONDITIONS, it.condition), fmtDate(it.createdAt)].filter(Boolean).join(' · '))}</span>
        <span class="item-bottom"><span>${s.left}</span>${s.right}</span>
      </button></li>`;
    }).join('');

    const empty = list.length === 0;
    $('#stockEmpty').hidden = !empty;
    $('#stockEmptyText').textContent = items.length === 0
      ? "Aucun article pour l'instant. Analyse un produit puis enregistre-le."
      : 'Aucun article ne correspond à ce filtre.';
  }

  $('#stockFilters').addEventListener('click', e => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    stockFilter = b.dataset.filter;
    renderStock();
  });
  $('#stockSearch').addEventListener('input', e => {
    stockQuery = e.target.value;
    renderStock();
  });
  $('#stockList').addEventListener('click', e => {
    const b = e.target.closest('[data-item]');
    if (b) openItemSheet(b.dataset.item);
  });

  /* ======================================================================
     Feuille de détail (dialog)
     ====================================================================== */
  const sheet = $('#sheet');

  function openSheet(html) {
    sheet.innerHTML = html;
    if (!sheet.open) {
      if (typeof sheet.showModal === 'function') sheet.showModal();
      else sheet.setAttribute('open', '');
    }
    sheet.scrollTop = 0;
  }

  function closeSheet() {
    if (!sheet.open) return;
    if (typeof sheet.close === 'function') sheet.close();
    else sheet.removeAttribute('open');
  }

  sheet.addEventListener('click', e => {
    if (e.target === sheet) closeSheet(); // toucher le fond
  });
  sheet.addEventListener('close', () => {
    importState = null;
    if (currentTab === 'stock') renderStock();
    if (currentTab === 'dashboard') renderDashboard();
  });

  const sheetHead = title => `<div class="sheet-head"><h2 id="sheetTitle">${esc(title)}</h2>
    <button type="button" class="icon-btn" data-sheet="close" aria-label="Fermer">✕</button></div>`;

  function openItemSheet(id) {
    const it = items.find(x => x.id === id);
    if (!it) return;
    const cost = C.itemCost(it);
    const a = C.itemEstimate(it, settings);
    const p = checkProgress(it.category, it.checklist, it.import);
    const sold = it.status === 'vendu' && it.sale;
    const paid = it.paidPrice != null;

    let rows = `
      <div class="row"><span>Prix demandé</span><strong>${eur(C.parseNum(it.price))}</strong></div>
      ${paid ? `<div class="row"><span>Prix payé<small>le ${fmtDate(it.purchaseDate)}</small></span><strong>${eur(C.parseNum(it.paidPrice))}</strong></div>` : ''}
      <div class="row"><span>Frais annexes<small>${isCar(it.category)
        ? `Réparation ${eur(C.parseNum(it.repair))} · transport ${eur(C.parseNum(it.shipping))} · déplacement ${eur(C.parseNum(it.travel))} · papiers ${eur(C.parseNum(it.admin))}`
        : `Réparation ${eur(C.parseNum(it.repair))} · envoi ${eur(C.parseNum(it.shipping))} · déplacement ${eur(C.parseNum(it.travel))}`}</small></span><strong>${eur(C.extrasOf(it))}</strong></div>
      <div class="row"><span>Coût total</span><strong>${eur(cost)}</strong></div>`;

    if (sold) {
      const rp = C.realProfit(it);
      const sp = C.parseNum(it.sale.price);
      rows += `
      <div class="row"><span>Vendu sur ${esc(label(PLATFORMS, it.sale.platform))}<small>le ${fmtDate(it.sale.date)}</small></span><strong>${eur(sp)}</strong></div>
      <div class="row"><span>Frais de plateforme</span><strong>${eur(-C.parseNum(it.sale.fee))}</strong></div>
      <div class="row"><span>Envoi à ta charge</span><strong>${eur(-C.parseNum(it.sale.shipping))}</strong></div>
      <div class="row big"><span>Bénéfice réel</span><strong class="${signClass(rp)}">${eur(rp, { sign: true })}</strong></div>
      <div class="row"><span>Marge · ROI</span><strong>${pct(sp > 0 ? rp / sp : null)} · ${pct(cost > 0 ? rp / cost : null, { sign: true })}</strong></div>`;
    } else if (a.enoughComps) {
      rows += `
      <div class="row"><span>Revente estimée<small>${eur(a.est.low)} – ${eur(a.est.high)} · ${esc(label(PLATFORMS, it.platform))}</small></span><strong>${eur(a.sale)}</strong></div>
      <div class="row big"><span>Bénéfice estimé</span><strong class="${signClass(a.profit)}">${eur(a.profit, { sign: true })}</strong></div>`;
    } else {
      rows += `<div class="row"><span>Revente estimée</span><strong>Moins de 3 comparables</strong></div>`;
    }
    rows += `<div class="row"><span>Checklist</span><strong>${p.done}/${p.total}${p.missingCritical.length ? ' · ⚠︎ sécurité' : ''}</strong></div>`;

    openSheet(`${sheetHead(it.name || 'Article')}
      <div class="sheet-body">
        <p class="meta">${esc([label(CATEGORIES, it.category), isCar(it.category) ? carSpecs(it) : '', label(CONDITIONS, it.condition)].filter(Boolean).join(' · '))} · ajouté le ${fmtDate(it.createdAt)}</p>
        <span class="label" id="stLabel">Statut</span>
        <div class="seg seg-4" role="radiogroup" aria-labelledby="stLabel">
          ${STATUSES.map(([k, v]) => `<button type="button" role="radio" data-set-status="${k}" data-id="${it.id}" aria-checked="${it.status === k}">${esc(v)}</button>`).join('')}
        </div>
        <div class="rows">${rows}</div>
        ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}
        <div class="sheet-actions">
          ${sold ? `<button type="button" class="btn btn-secondary btn-lg" data-sheet="edit-sale" data-id="${it.id}">Modifier la vente</button>` : ''}
          ${paid && !sold ? `<button type="button" class="btn btn-secondary btn-lg" data-sheet="edit-buy" data-id="${it.id}">Modifier le prix payé</button>` : ''}
          <button type="button" class="btn btn-secondary btn-lg" data-sheet="edit" data-id="${it.id}">Modifier l'analyse</button>
          <button type="button" class="btn btn-danger btn-lg" data-sheet="delete" data-id="${it.id}">Supprimer</button>
        </div>
      </div>`);
  }

  function setStatus(id, status) {
    const it = items.find(x => x.id === id);
    if (!it || it.status === status) return;
    if (status === 'vendu') { openSaleForm(id); return; }
    if ((status === 'achete' || status === 'en_vente') && it.paidPrice == null) { openBuyForm(id, status); return; }
    if (it.status === 'vendu' && !confirm('La vente enregistrée sera annulée. Continuer ?')) return;
    if (it.status === 'vendu') it.sale = null;
    it.status = status;
    it.updatedAt = new Date().toISOString();
    saveItems();
    openItemSheet(id);
  }

  /* ---------- Formulaire d'achat ---------- */
  function openBuyForm(id, targetStatus) {
    const it = items.find(x => x.id === id);
    if (!it) return;
    const price = it.paidPrice != null ? it.paidPrice : it.price;
    openSheet(`${sheetHead('Achat : ' + (it.name || 'article'))}
      <form class="sheet-body" data-form="buy" data-id="${it.id}" data-target="${targetStatus || it.status}">
        <label class="field">
          <span class="label">Prix payé (après négociation)</span>
          <span class="money money-lg"><input name="paid" type="text" inputmode="decimal" value="${esc(numToField(price))}" placeholder="0" autocomplete="off"><span class="unit">€</span></span>
        </label>
        <label class="field">
          <span class="label">Date d'achat</span>
          <input name="date" type="date" value="${esc(it.purchaseDate || todayISO())}">
        </label>
        <p class="hint">Frais annexes déjà saisis : ${eur(C.extrasOf(it))} (modifiables via « Modifier l'analyse »).</p>
        <div class="sheet-actions">
          <button type="submit" class="btn btn-primary btn-lg">Valider l'achat</button>
          <button type="button" class="btn btn-ghost btn-lg" data-sheet="back" data-id="${it.id}">Annuler</button>
        </div>
      </form>`);
  }

  /* ---------- Formulaire de vente ---------- */
  function openSaleForm(id) {
    const it = items.find(x => x.id === id);
    if (!it) return;
    const a = C.itemEstimate(it, settings);
    const s = it.sale || {};
    const platform = s.platform || it.platform || settings.defaultPlatform;
    const price = s.price != null ? s.price : (a.enoughComps ? a.sale : '');
    const paid = it.paidPrice != null ? it.paidPrice : it.price;
    openSheet(`${sheetHead('Vente : ' + (it.name || 'article'))}
      <form class="sheet-body" data-form="sale" data-id="${it.id}">
        <label class="field">
          <span class="label">Prix de vente réel</span>
          <span class="money money-lg"><input name="price" type="text" inputmode="decimal" value="${esc(numToField(price))}" placeholder="0" autocomplete="off"><span class="unit">€</span></span>
        </label>
        <label class="field">
          <span class="label">Plateforme</span>
          <select name="platform">${platformOptions(it.category, platform)}</select>
        </label>
        <div class="grid3" style="grid-template-columns:1fr 1fr">
          <label class="field">
            <span class="label">Frais plateforme</span>
            <span class="money"><input name="fee" type="text" inputmode="decimal" value="${esc(numToField(s.fee))}" placeholder="0" autocomplete="off" data-auto="${s.fee == null ? '1' : '0'}"><span class="unit">€</span></span>
          </label>
          <label class="field">
            <span class="label">Envoi à ta charge</span>
            <span class="money"><input name="shipping" type="text" inputmode="decimal" value="${esc(numToField(s.shipping))}" placeholder="0" autocomplete="off"><span class="unit">€</span></span>
          </label>
        </div>
        <label class="field" style="margin-top:14px">
          <span class="label">Prix payé à l'achat</span>
          <span class="money"><input name="paid" type="text" inputmode="decimal" value="${esc(numToField(paid))}" placeholder="0" autocomplete="off"><span class="unit">€</span></span>
        </label>
        <label class="field">
          <span class="label">Date de vente</span>
          <input name="date" type="date" value="${esc(s.date || todayISO())}">
        </label>
        <div class="live-result rows" id="saleLive"></div>
        <div class="sheet-actions">
          <button type="submit" class="btn btn-primary btn-lg">Enregistrer la vente</button>
          <button type="button" class="btn btn-ghost btn-lg" data-sheet="back" data-id="${it.id}">Annuler</button>
        </div>
      </form>`);
    updateSaleLive(true);
  }

  function readSaleForm(form) {
    return {
      price: C.parseNum(form.elements.price.value),
      platform: form.elements.platform.value,
      fee: C.parseNum(form.elements.fee.value),
      shipping: C.parseNum(form.elements.shipping.value),
      paid: C.parseNum(form.elements.paid.value),
      date: form.elements.date.value || todayISO(),
    };
  }

  function updateSaleLive(recalcFee) {
    const form = $('form[data-form="sale"]', sheet);
    if (!form) return;
    const it = items.find(x => x.id === form.dataset.id);
    const feeInput = form.elements.fee;
    if (recalcFee && feeInput.dataset.auto === '1') {
      const price = C.parseNum(form.elements.price.value);
      const fee = C.round(price * C.parseNum(settings.fees[form.elements.platform.value]) / 100, 2);
      feeInput.value = numToField(fee);
    }
    const v = readSaleForm(form);
    const cost = v.paid + C.extrasOf(it);
    const profit = v.price - v.fee - v.shipping - cost;
    $('#saleLive').innerHTML = `
      <div class="row"><span>Coût total</span><strong>${eur(cost)}</strong></div>
      <div class="row big"><span>Bénéfice réel</span><strong class="${signClass(profit)}">${eur(profit, { sign: true })}</strong></div>
      <div class="row"><span>Marge · ROI</span><strong>${pct(v.price > 0 ? profit / v.price : null)} · ${pct(cost > 0 ? profit / cost : null, { sign: true })}</strong></div>`;
  }

  sheet.addEventListener('change', e => {
    if (!importState) return;
    const t = e.target;
    if (t.dataset.imp != null) {
      importState.checked[Number(t.dataset.imp)] = t.checked;
      t.closest('.import-row').classList.toggle('off', !t.checked);
      updateImportButton();
    } else if (t.hasAttribute('data-imp-replace')) {
      importState.replace = t.checked;
    }
  });

  sheet.addEventListener('input', e => {
    const form = e.target.form;
    if (!form || form.dataset.form !== 'sale') return;
    if (e.target.name === 'fee') e.target.dataset.auto = '0';
    updateSaleLive(e.target.name === 'price' || e.target.name === 'platform');
  });
  sheet.addEventListener('change', e => {
    const form = e.target.form;
    if (form && form.dataset.form === 'sale' && e.target.name === 'platform') updateSaleLive(true);
  });

  sheet.addEventListener('submit', e => {
    e.preventDefault();
    const form = e.target;
    const it = items.find(x => x.id === form.dataset.id);
    if (!it) return;
    const now = new Date().toISOString();
    if (form.dataset.form === 'buy') {
      it.paidPrice = C.parseNum(form.elements.paid.value);
      it.purchaseDate = form.elements.date.value || todayISO();
      const target = form.dataset.target;
      if (target === 'achete' || target === 'en_vente') it.status = target;
      it.updatedAt = now;
      saveItems();
      toast('Achat enregistré');
      openItemSheet(it.id);
    } else if (form.dataset.form === 'sale') {
      const v = readSaleForm(form);
      if (!(v.price > 0)) { toast('Saisis le prix de vente'); form.elements.price.focus(); return; }
      it.paidPrice = v.paid;
      if (!it.purchaseDate) it.purchaseDate = v.date;
      it.sale = { price: v.price, platform: v.platform, fee: v.fee, shipping: v.shipping, date: v.date };
      it.status = 'vendu';
      it.updatedAt = now;
      saveItems();
      const p = C.realProfit(it);
      toast('Vendu ! Bénéfice réel ' + eur(p, { sign: true }));
      openItemSheet(it.id);
    }
  });

  sheet.addEventListener('click', e => {
    const st = e.target.closest('[data-set-status]');
    if (st) { setStatus(st.dataset.id, st.dataset.setStatus); return; }
    const b = e.target.closest('[data-sheet]');
    if (!b) return;
    const id = b.dataset.id;
    switch (b.dataset.sheet) {
      case 'close': closeSheet(); break;
      case 'import-confirm': if (importState) confirmImport(); break;
      case 'back': openItemSheet(id); break;
      case 'edit': editItem(id); break;
      case 'edit-sale': openSaleForm(id); break;
      case 'edit-buy': openBuyForm(id); break;
      case 'delete': {
        const it = items.find(x => x.id === id);
        if (it && confirm('Supprimer « ' + it.name + ' » ? Cette action est définitive.')) {
          items = items.filter(x => x.id !== id);
          saveItems();
          closeSheet();
          toast('Article supprimé');
        }
        break;
      }
    }
  });

  /* ======================================================================
     TABLEAU DE BORD
     ====================================================================== */
  function renderDashboard() {
    const d = C.dashboard(items, settings);
    const reached = d.neededProfit <= 0 || d.progress >= 1;
    let days;
    if (d.daysLeft == null) days = '—';
    else if (d.daysLeft < 0) days = 'Dépassée';
    else days = nf0.format(d.daysLeft) + NBSP + 'j';

    let hint;
    if (d.neededProfit <= 0) {
      hint = 'Ton capital de départ couvre déjà l\'objectif et le prêt.';
    } else if (reached) {
      hint = `Objectif atteint ! Tu peux rembourser ${eur(d.loan)} et garder ${eur(d.goal)}.`;
    } else {
      hint = `Objectif : ${eur(d.target)} en poche (${eur(d.goal)} à garder + ${eur(d.loan)} de prêt), avec ${eur(d.start)} de capital de départ.`;
      if (d.perDay) hint += ` Rythme nécessaire : ≈${NBSP}${eur(C.round(d.perDay, 2))} par jour.`;
    }

    const pctDone = Math.round(d.progress * 100);
    $('#dashHero').innerHTML = `
      <p class="label">Bénéfice réalisé</p>
      <p class="figure ${signClass(d.profit)}">${eur(d.profit, { sign: true })}</p>
      <p class="of">sur ${eur(Math.max(0, d.neededProfit))} de bénéfice visé</p>
      <div class="meter${reached ? ' done' : ''}" role="progressbar" aria-label="Progression vers l'objectif"
           aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctDone}"><span style="width:${pctDone}%"></span></div>
      <div class="hero-meta">
        <div><strong>${pctDone}${NBSP}%</strong><span>atteint</span></div>
        <div><strong>${eur(d.remaining)}</strong><span>reste à gagner</span></div>
        <div><strong>${days}</strong><span>${d.daysLeft != null && d.daysLeft >= 0 ? 'restants' : 'date limite'}</span></div>
      </div>
      <p class="hint">${esc(hint)}</p>`;

    const kpi = (lbl, value, sub, cls = '') => `<div class="kpi"><div class="k-label">${lbl}</div>
      <div class="k-value ${cls}">${value}</div>${sub ? `<div class="k-sub">${sub}</div>` : ''}</div>`;

    $('#dashKpis').innerHTML = [
      kpi('Capital de départ', eur(d.start), d.loan ? `dont ${eur(d.loan)} de prêt` : ''),
      kpi('Argent investi', eur(d.invested), `achats + frais, ${d.soldCount + d.stockCount} article${d.soldCount + d.stockCount > 1 ? 's' : ''}`),
      kpi("Chiffre d'affaires", eur(d.revenue), `${d.soldCount} vente${d.soldCount > 1 ? 's' : ''}`),
      kpi('Bénéfice total', eur(d.profit, { sign: true }), d.avgMargin != null ? `marge ${pct(d.avgMargin)} · ROI ${pct(d.avgRoi, { sign: true })}` : 'aucune vente', signClass(d.profit)),
      kpi('Trésorerie', eur(d.cash), 'argent disponible', d.cash < 0 ? 'neg' : ''),
      kpi('Capital actuel', eur(d.capitalNow), 'trésorerie + stock'),
      kpi('Stock', `${d.stockCount} article${d.stockCount > 1 ? 's' : ''}`, `${eur(d.stockValue)} au prix de revient`),
      kpi('Bénéfice potentiel', d.potentialCount ? '≈' + NBSP + eur(d.potentialProfit, { sign: true }) : '—', d.potentialCount ? 'si le stock se vend au prix estimé' : 'aucun article estimé en stock', signClass(d.potentialProfit)),
    ].join('');

    const sold = items
      .filter(it => it.status === 'vendu' && it.sale)
      .sort((a, b) => String(b.sale.date).localeCompare(String(a.sale.date)))
      .slice(0, 5);
    $('#dashRecent').innerHTML = `<h2 class="card-title">Dernières ventes</h2>` + (sold.length
      ? sold.map(it => {
        const p = C.realProfit(it);
        return `<div class="sale-row"><div><div class="n">${esc(it.name)}</div>
          <div class="d">${fmtDate(it.sale.date)} · vendu ${eur(C.parseNum(it.sale.price))}</div></div>
          <strong class="${signClass(p)}">${eur(p, { sign: true })}</strong></div>`;
      }).join('')
      : `<p class="hint" style="margin:0">Aucune vente pour l'instant. Marque un article « Vendu » dans le Stock.</p>`);
  }

  /* ======================================================================
     RÉGLAGES
     ====================================================================== */
  function settingRow(path, lbl, unit) {
    return `<label class="set-row"><span>${esc(lbl)}</span>
      <span class="money"><input data-setting="${path}" type="text" inputmode="decimal" autocomplete="off"><span class="unit">${unit}</span></span></label>`;
  }

  function initSettingsForm() {
    $('#coefRows').innerHTML = CONDITIONS.map(([k, v]) => settingRow('coefficients.' + k, v, '×')).join('');
    $('#feeRows').innerHTML = PLATFORMS.map(([k, v]) => settingRow('fees.' + k, v, '%')).join('');
    $('#discRows').innerHTML = SOURCES.filter(([k]) => k !== 'manuel' && !CAR_SOURCES.includes(k)).map(([k, v]) => settingRow('sourceDiscount.' + k, v, '%')).join('');
    $('#carDiscRows').innerHTML = SOURCES.filter(([k]) => CAR_SOURCES.includes(k)).map(([k, v]) => settingRow('sourceDiscount.' + k, 'Décote ' + v, '%')).join('');
    $('#defaultPlatform').innerHTML = PLATFORMS.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('#version').textContent = 'Version ' + APP_VERSION + ' · données stockées uniquement sur cet appareil';
  }

  const getPath = path => path.split('.').reduce((o, k) => (o ? o[k] : undefined), settings);
  function setPath(path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => o[k], settings)[last] = value;
  }

  const LIMITS = {
    startCapital: [0, 1e7], loan: [0, 1e7], goal: [0, 1e7],
    targetMultiple: [1, 10], negotiationTolerance: [0, 100], offerDiscount: [0, 50],
    carTargetMultiple: [1, 10], carNegotiationTolerance: [0, 100], carYearRange: [0, 30], carKmRange: [0, 1000000],
    carYearPct: [0, 30], carKmPct: [0, 20],
  };
  const limitsFor = path => LIMITS[path] || (path.startsWith('coefficients.') ? [0, 3] : path.startsWith('sourceDiscount.') ? [0, 90] : [0, 100]);

  function renderSettings() {
    $$('[data-setting]').forEach(el => {
      if (el === document.activeElement) return;
      const v = getPath(el.dataset.setting);
      if (el.type === 'date' || el.tagName === 'SELECT') el.value = v || '';
      else el.value = String(v == null ? '' : v).replace('.', ',');
    });
    const neededProfit = C.parseNum(settings.goal) + C.parseNum(settings.loan) - C.parseNum(settings.startCapital);
    $('#goalHint').textContent = `À atteindre : ${eur(C.parseNum(settings.goal) + C.parseNum(settings.loan))} en poche, soit ${eur(Math.max(0, neededProfit))} de bénéfice à réaliser.`;
  }

  function onSettingInput(e) {
    const el = e.target.closest('[data-setting]');
    if (!el) return;
    const path = el.dataset.setting;
    if (el.type === 'date' || el.tagName === 'SELECT') {
      setPath(path, el.value);
    } else {
      if (el.value.trim() === '') return; // on attend une valeur
      const [min, max] = limitsFor(path);
      const n = C.parseNum(el.value);
      if (n < min || n > max) return;
      setPath(path, C.round(n, 2));
    }
    saveSettings();
    renderPlatformOptions();
    renderSettings();
    renderComps();
    updateSearchLinks();
    renderAnalysis();
  }

  const tabSettings = $('#tab-settings');
  tabSettings.addEventListener('input', onSettingInput);
  tabSettings.addEventListener('change', onSettingInput);
  tabSettings.addEventListener('focusout', e => {
    // À la sortie du champ, on réaffiche la valeur réellement retenue
    if (e.target.matches('[data-setting]')) setTimeout(renderSettings, 0);
  });

  /* ======================================================================
     Export / sauvegarde
     ====================================================================== */
  const isTouch = window.matchMedia('(pointer: coarse)').matches;

  async function shareFile(filename, mime, content) {
    const blob = new Blob([content], { type: mime });
    if (isTouch && window.File && navigator.canShare) {
      const file = new File([blob], filename, { type: mime });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: filename });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function exportCSV() {
    if (!items.length) { toast('Aucun article à exporter'); return; }
    const head = ['Ajouté le', 'Nom', 'Catégorie', 'Année', 'Kilométrage', 'Carburant', 'Boîte', 'État', 'Statut', 'Prix demandé', 'Prix payé', 'Date achat',
      'Réparation', 'Envoi / transport', 'Déplacement', 'Papiers', 'Coût total', 'Revente estimée', 'Plateforme',
      'Prix de vente', 'Frais plateforme', 'Envoi vente', 'Date vente', 'Bénéfice', 'Type de bénéfice',
      'Marge %', 'ROI %', 'Comparables', 'Checklist', 'Notes'];
    const rows = items.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map(it => {
      const cost = C.itemCost(it);
      const a = C.itemEstimate(it, settings);
      const sold = it.status === 'vendu' && it.sale;
      const profit = sold ? C.realProfit(it) : (a.enoughComps ? a.profit : null);
      const salePrice = sold ? C.parseNum(it.sale.price) : (a.enoughComps ? a.sale : null);
      const p = checkProgress(it.category, it.checklist, it.import);
      return [
        String(it.createdAt || '').slice(0, 10), it.name, label(CATEGORIES, it.category),
        it.year || null, it.km != null ? it.km : null, it.fuel ? label(FUELS, it.fuel) : '', it.gearbox ? label(GEARBOXES, it.gearbox) : '',
        label(CONDITIONS, it.condition),
        label(STATUSES, it.status), C.parseNum(it.price), it.paidPrice != null ? C.parseNum(it.paidPrice) : null, it.purchaseDate || '',
        C.parseNum(it.repair), C.parseNum(it.shipping), C.parseNum(it.travel), C.parseNum(it.admin), cost, a.enoughComps ? a.sale : null,
        label(PLATFORMS, sold ? it.sale.platform : it.platform),
        sold ? C.parseNum(it.sale.price) : null, sold ? C.parseNum(it.sale.fee) : null, sold ? C.parseNum(it.sale.shipping) : null, sold ? it.sale.date : '',
        profit, sold ? 'réel' : (profit != null ? 'estimé' : ''),
        profit != null && salePrice ? C.round(profit / salePrice * 100, 1) : null,
        profit != null && cost ? C.round(profit / cost * 100, 1) : null,
        (it.comps || []).map(c => { const n = C.normalizeComp(c); return String(n.p).replace('.', ',') + ' (' + srcLabel(n.s) + ')'; }).join(' | '), `${p.done}/${p.total}`, it.notes || '',
      ];
    });
    shareFile(`revente-historique-${todayISO()}.csv`, 'text/csv;charset=utf-8', C.toCSV([head, ...rows]));
  }

  function backup() {
    const data = { app: 'revente', version: 1, exportedAt: new Date().toISOString(), settings, items };
    shareFile(`revente-sauvegarde-${todayISO()}.json`, 'application/json', JSON.stringify(data, null, 2));
  }

  function restore(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || data.app !== 'revente' || !Array.isArray(data.items)) throw new Error('format');
        if (!confirm(`Remplacer les données actuelles par cette sauvegarde (${data.items.length} article${data.items.length > 1 ? 's' : ''}) ?`)) return;
        items = data.items;
        items.forEach(it => { it.comps = (it.comps || []).map(C.normalizeComp); });
        settings = mergeSettings(data.settings);
        saveItems();
        saveSettings();
        renderPlatformOptions();
        renderSettings();
        toast('Sauvegarde restaurée');
      } catch (err) {
        toast("Ce fichier n'est pas une sauvegarde valide");
      }
    };
    reader.readAsText(file);
  }

  document.addEventListener('click', e => {
    const goto = e.target.closest('[data-goto]');
    if (goto) { showTab(goto.dataset.goto); return; }
    if (e.target.closest('#pillVerdict')) {
      $('#resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const act = e.target.closest('[data-action]');
    if (!act) return;
    switch (act.dataset.action) {
      case 'export-csv': exportCSV(); break;
      case 'backup': backup(); break;
      case 'copy-code': {
        const code = $('#shortcutCode').textContent;
        const done = () => toast('Code copié : colle-le dans l\'action JavaScript du raccourci');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, () => toast('Copie impossible : sélectionne le code à la main'));
        else toast('Copie impossible : sélectionne le code à la main');
        break;
      }
      case 'restore': $('#restoreFile').click(); break;
      case 'reset-settings':
        if (confirm('Rétablir tous les réglages par défaut ? Tes articles sont conservés.')) {
          settings = defaultSettings();
          saveSettings();
          renderPlatformOptions();
          renderSettings();
          toast('Réglages rétablis');
        }
        break;
      case 'wipe':
        if (confirm('Effacer TOUS les articles et réglages ? Cette action est définitive.\n\nPense à faire une sauvegarde avant.')) {
          items = [];
          settings = defaultSettings();
          draft = newDraft();
          saveItems();
          saveSettings();
          persistDraft(true);
          renderPlatformOptions();
          fillForm();
          renderSettings();
          toast('Toutes les données ont été effacées');
        }
        break;
    }
  });

  $('#restoreFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (f) restore(f);
    e.target.value = '';
  });

  /* ======================================================================
     Divers : onglets, clavier iOS, sélection auto, service worker
     ====================================================================== */
  $$('.tab-btn').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // Sur iPhone, on masque la barre d'onglets quand le clavier est ouvert
  const isTextField = el => el && el.matches && el.matches(
    'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), select, textarea'
  );
  if (isTouch) {
    document.addEventListener('focusin', e => {
      if (isTextField(e.target)) document.body.classList.add('kb-open');
    });
    document.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!isTextField(document.activeElement)) document.body.classList.remove('kb-open');
      }, 60);
    });
  }

  // Sélectionne le contenu d'un champ numérique au focus (remplacement rapide)
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (el.matches && el.matches('input[inputmode="decimal"]') && el.value) {
      setTimeout(() => { try { el.select(); } catch (err) { /* ignore */ } }, 0);
    }
  });

  // Sauvegarde immédiate du brouillon quand l'app passe en arrière-plan
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistDraft(true);
  });
  window.addEventListener('pagehide', () => persistDraft(true));

  // Service worker : fonctionnement hors ligne + mises à jour
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      persistDraft(true);
      location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => { /* hors ligne ou non supporté */ });
    });
  }

  /* ======================================================================
     Démarrage
     ====================================================================== */
  if (!load(KEYS.settings, null)) saveSettings(); // fige la date limite par défaut
  try {
    localStorage.setItem('revente.test', '1');
    localStorage.removeItem('revente.test');
  } catch (e) {
    storageOK = false;
  }
  $('#storageWarning').hidden = storageOK;

  initAnalyseForm();
  initSettingsForm();
  fillForm();
  let startTab = 'analyse';
  try { startTab = localStorage.getItem(KEYS.tab) || 'analyse'; } catch (e) { /* ignore */ }
  showTab(startTab);
})();
