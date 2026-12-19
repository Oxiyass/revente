/* ==========================================================================
   ROBOT REVENTE — à coller dans Google Apps Script (script.google.com)

   Toutes les 10 minutes, le robot :
     1. lit dans ton Gmail les alertes de recherche de Leboncoin, AutoScout24,
        mobile.de et Vinted (les e-mails que ces sites t'envoient eux-mêmes) ;
     2. cherche sur eBay (API officielle, facultatif) les annonces à retirer
        en main propre près de chez toi ;
     3. compare chaque nouvelle annonce aux prix du marché ;
     4. t'envoie par e-mail uniquement les bonnes affaires : prix d'achat,
        revente estimée, bénéfice, marge et prix à proposer.

   Installation : menu « Exécuter » avec la fonction installer (une seule fois).
   Réglages : feuille Google Sheets « Robot Revente » créée dans ton Drive.
   ========================================================================== */

const ROBOT_VERSION = '1.0.0';

/** À lancer une fois : crée la feuille de réglages, la vérification toutes les 10 minutes et t'envoie un e-mail. */
function installer() {
  const props = PropertiesService.getScriptProperties();
  const ss = ouvrirFeuille_(true);
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'verifier') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('verifier').timeBased().everyMinutes(10).create();
  if (!props.getProperty('installe_le')) props.setProperty('installe_le', String(Date.now()));
  journal_(ss, 'Installation', 'Robot installé (version ' + ROBOT_VERSION + ') : vérification toutes les 10 minutes.');
  const to = destinataire_(lireConfig_(ss));
  MailApp.sendEmail({
    to,
    subject: 'Robot Revente installé',
    htmlBody: emailBienvenue_(ss.getUrl()),
    body: 'Robot Revente installé. Réglages : ' + ss.getUrl(),
  });
  Logger.log('Robot installé. Feuille de réglages : ' + ss.getUrl());
  verifier();
}

/** Arrête le robot (supprime la vérification automatique). */
function desinstaller() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'verifier') ScriptApp.deleteTrigger(t);
  });
  Logger.log('Robot arrêté. Relance installer() pour le redémarrer.');
}

/** Vérification (lancée automatiquement toutes les 10 minutes ; tu peux aussi la lancer à la main). */
function verifier() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  let ss = null;
  try {
    ss = ouvrirFeuille_(false);
    const cfg = lireConfig_(ss);
    if (!cfg.searches.length) {
      journalUneFois_(ss, 'Aucune recherche', "Ajoute au moins un modèle dans l'onglet Recherches (colonne « Actif » cochée).");
      return;
    }
    const st = chargerEtat_(cfg);
    const stats = { emails: 0, annonces: 0, ebay: 0, erreurs: [] };
    const cands = [];
    lireEmails_(cfg, st, cands, stats, ss);
    if (cfg.ebayId && cfg.ebaySecret) chercherEbay_(cfg, st, cands, stats);
    const deals = evaluerTout_(cfg, st, cands.concat(enAttente_(cfg, st)));
    sauverEtat_(cfg, st);
    if (deals.length) {
      ecrireAffaires_(ss, deals);
      try {
        envoyerAffaires_(cfg, deals);
      } catch (e) {
        stats.erreurs.push("e-mail non envoyé (" + e.message + ") : les affaires sont dans l'onglet Affaires");
      }
    }
    if (stats.emails || deals.length) {
      journal_(ss, 'Vérification', `${stats.emails} e-mail(s) d'alerte, ${stats.annonces} annonce(s) lue(s), eBay : ${stats.ebay}, `
        + `${deals.length} bonne(s) affaire(s) envoyée(s)` + (stats.erreurs.length ? ' · ' + stats.erreurs.join(' · ') : ''));
    } else {
      // Erreur qui se répète (clés eBay, Gmail…) : notée une fois par jour
      stats.erreurs.forEach(e => journalUneFois_(ss, 'Erreur', e));
    }
  } catch (err) {
    if (ss) journal_(ss, 'Erreur', String(err && err.stack || err).slice(0, 500));
    else throw err;
  } finally {
    lock.releaseLock();
  }
}

/* ======================================================================
   Constantes
   ====================================================================== */
const CATEGORIES_ = [
  ['smartphone', 'Smartphone'], ['console', 'Console de jeux'], ['ecouteurs', 'Écouteurs / casque'],
  ['photo', 'Appareil photo'], ['tablette', 'Tablette'], ['ordinateur', 'Ordinateur portable'],
  ['montre', 'Montre connectée'], ['voiture', 'Voiture'], ['autre', 'Autre'],
];
const FUELS_ = [['', 'Indifférent'], ['essence', 'Essence'], ['diesel', 'Diesel'], ['hybride', 'Hybride'], ['electrique', 'Électrique'], ['gpl', 'GPL / E85']];
const GEARS_ = [['', 'Indifférente'], ['manuelle', 'Manuelle'], ['automatique', 'Automatique']];
const CONDITIONS_ = { neuf: 'Neuf', tres_bon: 'Très bon état', bon: 'Bon état', a_reparer: 'À réparer', hs: 'HS' };
const SITES_ = {
  leboncoin: ['Leboncoin', 'https://www.leboncoin.fr/'],
  vinted: ['Vinted', 'https://www.vinted.fr/'],
  autoscout24_fr: ['AutoScout24.fr', 'https://www.autoscout24.fr/'],
  autoscout24_de: ['AutoScout24.de', 'https://www.autoscout24.de/'],
  mobilede: ['mobile.de', 'https://suchen.mobile.de/'],
  ebay_actif: ['eBay', 'https://www.ebay.fr/sch/i.html?_nkw='],
};
const GMAIL_FROM_ = 'from:(leboncoin OR vinted OR autoscout24 OR "mobile.de")';
const SEARCH_COLS_ = ['Actif', 'Modèle recherché', 'Catégorie', 'Frais par achat (€)', 'Prix de revente connu (€)', 'Chercher sur eBay',
  'Carburant', 'Boîte', 'Année min', 'Année max', 'Km max'];
const SETTINGS_ROWS_ = [
  ['cp', 'Code postal (main propre)', '', 'Pour eBay : annonces à retirer près de chez toi. Sur Leboncoin, la zone se règle dans ton alerte.'],
  ['rayon', 'Rayon (km)', 20, 'Distance maximale pour aller chercher un article (eBay).'],
  ['email', 'E-mail pour recevoir les affaires', '', 'Vide = ton adresse Gmail.'],
  ['minProfit', 'Bénéfice minimum (€)', 20, 'En dessous, le robot ne t\'envoie rien.'],
  ['minProfitCar', 'Bénéfice minimum voiture (€)', 400, ''],
  ['negocier', 'Envoyer aussi les annonces à négocier', true, 'Annonces un peu trop chères, avec le prix à proposer.'],
  ['targetMultiple', 'Marge cible (×)', 2, 'Revente nette ÷ prix d\'achat (×2 = tu doubles ta mise).'],
  ['carTargetMultiple', 'Marge cible voiture (×)', 1.2, ''],
  ['negotiationTolerance', 'Négociation possible (%)', 30, 'Jusqu\'à combien au-dessus de ton prix max une annonce reste « à négocier ».'],
  ['carNegotiationTolerance', 'Négociation possible voiture (%)', 15, ''],
  ['offerDiscount', 'Première offre sous le max (%)', 10, ''],
  ['ebayId', 'eBay : App ID (Client ID)', '', 'Facultatif. Compte gratuit sur developer.ebay.com, clés « Production ».'],
  ['ebaySecret', 'eBay : Cert ID (Client Secret)', '', ''],
];
const DEFAULT_SETTINGS_ = {
  targetMultiple: 2, negotiationTolerance: 30, offerDiscount: 10,
  coefficients: { neuf: 1.15, tres_bon: 1, bon: 0.88, a_reparer: 0.55, hs: 0.3 },
  fees: { vinted: 0, leboncoin: 0, ebay: 0, backmarket: 10, autoscout24: 0, mobilede: 0, autre: 0 },
  sourceDiscount: {
    manuel: 0, vinted: 10, leboncoin: 10, ebay: 0, ebay_actif: 10, backmarket: 20,
    autoscout24_fr: 10, autoscout24_de: 10, mobilede: 10, autre: 10,
  },
  carTargetMultiple: 1.2, carNegotiationTolerance: 15, carYearPct: 6, carKmPct: 2.5,
};
const MAX_POOL_ = 120;          // annonces gardées par recherche (prix du marché)
const POOL_DAYS_ = 30;          // durée de vie d'une annonce dans les prix du marché
const MAX_SEEN_ = 1500;         // annonces déjà évaluées (pas de doublon)
const MAX_MSGS_ = 600;          // e-mails déjà lus
const EBAY_MARKET_HOURS_ = 6;   // fréquence de mise à jour des prix eBay
const EBAY_LOCAL_MINUTES_ = 20; // fréquence de recherche des annonces eBay en main propre
const MAX_PENDING_ = 200;       // annonces en attente (prix du marché encore inconnu)
const PENDING_DAYS_ = 3;
const MAX_PER_EMAIL_ = 15;

/* ======================================================================
   Feuille de réglages
   ====================================================================== */
function ouvrirFeuille_(create) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('sheet_id');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { if (!create) throw e; }
  }
  if (!create) throw new Error('Robot non installé : lance la fonction installer.');
  const ss = SpreadsheetApp.create('Robot Revente');
  props.setProperty('sheet_id', ss.getId());

  const rech = ss.getSheets()[0];
  rech.setName('Recherches');
  rech.getRange(1, 1, 1, SEARCH_COLS_.length).setValues([SEARCH_COLS_]).setFontWeight('bold');
  rech.setFrozenRows(1);
  rech.getRange(2, 1, 2, SEARCH_COLS_.length).setValues([
    [true, 'Nintendo Switch OLED', 'Console de jeux', 0, '', true, '', '', '', '', ''],
    [false, 'iPhone 13 128 Go', 'Smartphone', 0, '', true, '', '', '', '', ''],
  ]);
  rech.getRange(2, 1, 99, 1).insertCheckboxes();
  rech.getRange(2, 6, 99, 1).insertCheckboxes();
  rech.getRange(2, 3, 99, 1).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(CATEGORIES_.map(c => c[1]), true).build());
  rech.getRange(2, 7, 99, 1).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(FUELS_.map(c => c[1]), true).setAllowInvalid(true).build());
  rech.getRange(2, 8, 99, 1).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(GEARS_.map(c => c[1]), true).setAllowInvalid(true).build());
  rech.setColumnWidth(2, 240);
  rech.setColumnWidth(3, 150);

  const reg = ss.insertSheet('Réglages');
  reg.getRange(1, 1, 1, 3).setValues([['Réglage', 'Valeur', 'Explication']]).setFontWeight('bold');
  reg.getRange(2, 1, SETTINGS_ROWS_.length, 3).setValues(SETTINGS_ROWS_.map(r => [r[1], r[2], r[3]]));
  const negRow = 2 + SETTINGS_ROWS_.findIndex(r => r[0] === 'negocier');
  reg.getRange(negRow, 2).insertCheckboxes().setValue(true);
  reg.setFrozenRows(1);
  reg.setColumnWidth(1, 260);
  reg.setColumnWidth(2, 200);
  reg.setColumnWidth(3, 420);

  const aff = ss.insertSheet('Affaires');
  aff.getRange(1, 1, 1, AFF_COLS_.length).setValues([AFF_COLS_]).setFontWeight('bold');
  aff.setFrozenRows(1);
  aff.setColumnWidth(4, 260);

  const jr = ss.insertSheet('Journal');
  jr.getRange(1, 1, 1, 3).setValues([['Date', 'Événement', 'Détail']]).setFontWeight('bold');
  jr.setFrozenRows(1);
  jr.setColumnWidth(3, 520);
  return ss;
}

const AFF_COLS_ = ['Date', 'Recherche', 'Verdict', 'Annonce', 'Prix demandé', 'Tu achètes (max)', 'Revente estimée', 'Bénéfice',
  'Marge', 'Première offre', 'Lieu', 'Site', 'Lien'];

const keyOfLabel_ = (list, labelText) => {
  const n = Parser.norm(String(labelText || '').trim());
  const f = list.find(([k, v]) => Parser.norm(v) === n || k === n);
  return f ? f[0] : '';
};

function lireConfig_(ss) {
  const reg = ss.getSheetByName('Réglages');
  const values = {};
  if (reg && reg.getLastRow() > 1) {
    reg.getRange(2, 1, reg.getLastRow() - 1, 2).getValues().forEach(([lbl, val]) => {
      const row = SETTINGS_ROWS_.find(r => Parser.norm(r[1]) === Parser.norm(String(lbl || '').trim()));
      if (row) values[row[0]] = val;
    });
  }
  const num = (k, def) => {
    const v = values[k];
    return v === '' || v == null || !(Calc.parseNum(v) > 0) ? def : Calc.parseNum(v);
  };
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS_));
  ['targetMultiple', 'carTargetMultiple', 'negotiationTolerance', 'carNegotiationTolerance', 'offerDiscount'].forEach(k => {
    settings[k] = num(k, settings[k]);
  });

  const rech = ss.getSheetByName('Recherches');
  const searches = [];
  const allKeys = [];
  if (rech && rech.getLastRow() > 1) {
    rech.getRange(2, 1, rech.getLastRow() - 1, SEARCH_COLS_.length).getValues().forEach(r => {
      const name = String(r[1] || '').trim();
      if (!name) return;
      const cat = keyOfLabel_(CATEGORIES_, r[2]) || 'autre';
      allKeys.push(Parser.norm(name) + '|' + cat);
      if (!(r[0] === true || /^(oui|vrai|true|x|1)$/i.test(String(r[0])))) return;
      const year = v => { const y = Calc.parseIntLoose(v); return y >= 1950 && y <= 2100 ? y : null; };
      searches.push({
        name, cat, car: cat === 'voiture',
        key: Parser.norm(name) + '|' + cat,
        frais: Calc.parseNum(r[3]),
        ref: Calc.parseNum(r[4]),
        ebay: r[5] === true || /^(oui|vrai|true|x|1)$/i.test(String(r[5])),
        fuel: keyOfLabel_(FUELS_, r[6]) || null,
        gearbox: keyOfLabel_(GEARS_, r[7]) || null,
        yearFrom: year(r[8]), yearTo: year(r[9]),
        kmMax: Calc.parseIntLoose(r[10]) || null,
      });
    });
  }
  const neg = values.negocier;
  return {
    searches, settings, allKeys,
    cp: (d => (d.length === 4 ? '0' + d : d))(String(values.cp == null ? '' : values.cp).replace(/\D/g, '').slice(0, 5)),
    rayon: num('rayon', 20),
    email: String(values.email || '').trim(),
    minProfit: values.minProfit === '' || values.minProfit == null ? 20 : Calc.parseNum(values.minProfit),
    minProfitCar: values.minProfitCar === '' || values.minProfitCar == null ? 400 : Calc.parseNum(values.minProfitCar),
    negocier: !(neg === false || /^(non|faux|false|0)$/i.test(String(neg))),
    ebayId: String(values.ebayId || '').trim(),
    ebaySecret: String(values.ebaySecret || '').trim(),
  };
}

function destinataire_(cfg) {
  return cfg.email || Session.getEffectiveUser().getEmail();
}

function journal_(ss, what, detail) {
  const sh = ss.getSheetByName('Journal');
  if (!sh) return;
  sh.appendRow([new Date(), what, detail]);
  const extra = sh.getLastRow() - 301;
  if (extra > 0) sh.deleteRows(2, extra);
}

/** Même message au plus une fois par jour (évite de remplir le journal toutes les 10 minutes). */
function journalUneFois_(ss, what, detail) {
  const props = PropertiesService.getScriptProperties();
  const k = 'jr_' + hash_(what + detail);
  const last = Number(props.getProperty(k) || 0);
  if (Date.now() - last < 24 * 3600e3) return;
  props.setProperty(k, String(Date.now()));
  journal_(ss, what, detail);
}

/* ======================================================================
   État (prix du marché, annonces déjà vues) — Propriétés du script
   ====================================================================== */
function hash_(s) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(s), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes).slice(0, 12);
}

function propGet_(all, key) {
  const n = Number(all[key + '_n'] || 0);
  if (!n) return null;
  let s = '';
  for (let i = 0; i < n; i++) s += all[key + '_' + i] || '';
  try { return JSON.parse(s); } catch (e) { return null; }
}

/** Prépare l'écriture d'une valeur (découpée en morceaux de 8 000 caractères). */
function propPut_(st, key, value) {
  const s = JSON.stringify(value);
  const size = 8000;
  const n = Math.max(1, Math.ceil(s.length / size));
  for (let i = 0; i < n; i++) st.out[key + '_' + i] = s.slice(i * size, (i + 1) * size);
  st.out[key + '_n'] = String(n);
  const old = Number(st.all[key + '_n'] || 0);
  for (let i = n; i < old; i++) st.drop.push(key + '_' + i);
}

function chargerEtat_(cfg) {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const get = k => propGet_(all, k);
  const st = {
    props, all, out: {}, drop: [],
    installedAt: Number(all.installe_le || Date.now()),
    seen: get('seen') || [],
    msgs: get('msgs') || [],
    pending: get('attente') || [],
    meta: get('meta') || {},
    pools: {},
    ebay: {},
    token: get('ebay_token'),
  };
  st.meta.ebayLocal = st.meta.ebayLocal || {};
  st.seenSet = new Set(st.seen);
  st.msgSet = new Set(st.msgs);
  const limit = Date.now() - POOL_DAYS_ * 24 * 3600e3;
  cfg.searches.forEach(s => {
    s.h = hash_(s.key);
    st.pools[s.key] = (get('pool_' + s.h) || []).filter(l => l.at >= limit);
    st.ebay[s.key] = get('ebay_' + s.h) || null;
  });
  const pLimit = Date.now() - PENDING_DAYS_ * 24 * 3600e3;
  st.pending = st.pending.filter(p => p.at >= pLimit);
  return st;
}

function sauverEtat_(cfg, st) {
  propPut_(st, 'seen', st.seen.slice(-MAX_SEEN_));
  propPut_(st, 'msgs', st.msgs.slice(-MAX_MSGS_));
  propPut_(st, 'attente', st.pending.slice(-MAX_PENDING_));
  propPut_(st, 'meta', st.meta);
  cfg.searches.forEach(s => {
    const pool = (st.pools[s.key] || []).sort((a, b) => b.at - a.at).slice(0, MAX_POOL_);
    propPut_(st, 'pool_' + s.h, pool);
    if (st.ebay[s.key]) propPut_(st, 'ebay_' + s.h, st.ebay[s.key]);
  });
  if (st.token) propPut_(st, 'ebay_token', st.token);
  // Recherches supprimées de la feuille : on oublie leurs prix
  const keep = new Set(cfg.allKeys.map(hash_));
  Object.keys(st.all).forEach(k => {
    const m = /^(pool|ebay)_(.{12})_(n|\d+)$/.exec(k);
    if (m && !keep.has(m[2])) st.drop.push(k);
  });
  Object.keys(st.meta.ebayLocal).forEach(h => { if (!keep.has(h)) delete st.meta.ebayLocal[h]; });
  st.props.setProperties(st.out);
  st.drop.filter(k => !(k in st.out)).forEach(k => st.props.deleteProperty(k));
}

const markSeen_ = (st, k) => {
  const h = hash_(k);
  if (st.seenSet.has(h)) return false;
  st.seenSet.add(h);
  st.seen.push(h);
  return true;
};
const isSeen_ = (st, k) => st.seenSet.has(hash_(k));

/* ======================================================================
   E-mails d'alerte (Leboncoin, Vinted, AutoScout24, mobile.de)
   ====================================================================== */
function siteFromSender_(from) {
  const f = String(from || '').toLowerCase();
  if (/leboncoin/.test(f)) return 'leboncoin';
  if (/vinted/.test(f)) return 'vinted';
  if (/autoscout24\.de/.test(f)) return 'autoscout24_de';
  if (/autoscout24/.test(f)) return 'autoscout24_fr';
  if (/mobile\.de/.test(f)) return 'mobilede';
  return null;
}

function decodeEntities_(s) {
  const named = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', eacute: 'é', egrave: 'è', ecirc: 'ê',
    agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', laquo: '«', raquo: '»',
    rsquo: '’', lsquo: '‘', hellip: '…', middot: '·', bull: '•', ndash: '–', mdash: '—', auml: 'ä', ouml: 'ö', uuml: 'ü', szlig: 'ß',
    Eacute: 'É', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', deg: '°', times: '×' };
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => (named[n] != null ? named[n] : m));
}

/** HTML d'un e-mail -> lignes de texte avec repères de liens (@@HREF) et d'images (@@IMG). */
function emailLines_(html) {
  let h = String(html || '');
  h = h.replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  h = h.replace(/<a\b[^>]*?\bhref\s*=\s*("([^"]*)"|'([^']*)')[^>]*>/gi, (m, q, a, b) => '\n@@HREF ' + decodeEntities_(a != null ? a : b).trim() + '\n');
  h = h.replace(/<\/a\s*>/gi, '\n@@ENDA\n');
  h = h.replace(/<img\b[^>]*>/gi, m => {
    const src = /\bsrc\s*=\s*("([^"]*)"|'([^']*)')/i.exec(m);
    const w = /\bwidth\s*=\s*["']?(\d+)/i.exec(m);
    if (!src || (w && Number(w[1]) < 60)) return ' ';
    return '\n@@IMG ' + decodeEntities_(src[2] != null ? src[2] : src[3]).trim() + '\n';
  });
  h = h.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|td|th|tr|table|li|ul|h[1-6]|center|section)\s*>/gi, '\n');
  h = h.replace(/<[^>]+>/g, ' ');
  return decodeEntities_(h).split('\n').map(l => l.replace(/[ \t\u00a0\u200b\u200c\u200d\ufeff]+/g, ' ').trim()).filter(Boolean);
}

const RE_PRICE_ = /\d[\d\s.,']*\s?(€|eur\b)|€\s?\d/i;
const RE_LOC_ = /\b\d{5}\b|\(\d{2}\)|^[A-ZÉ][a-zéèêëàâîïôöûüç' -]+ \d{2,5}$/;
const RE_JUNK_LINK_ = /unsubscribe|desinscri|désinscri|desabonn|désabonn|abmelden|preferences|parametres|einstellungen|privacy|confidentialite|datenschutz|mentions|impressum|aide|help|hilfe|facebook|instagram|twitter|youtube|tiktok|apple\.com|play\.google|apps\.apple|itunes/i;

/** Découpe un e-mail d'alerte en fiches (une par annonce) : texte, lien, photo, lieu. */
function emailBlocks_(html) {
  const lines = emailLines_(html);
  const raw = [];
  let cur = { href: '', lines: [], imgs: [] };
  const push = () => { if (cur.lines.length || cur.imgs.length) raw.push(cur); };
  lines.forEach(l => {
    if (l.indexOf('@@HREF ') === 0) {
      const u = l.slice(7);
      if (u !== cur.href) { push(); cur = { href: u, lines: [], imgs: [] }; }
      return;
    }
    if (l === '@@ENDA') return;
    if (l.indexOf('@@IMG ') === 0) { cur.imgs.push(l.slice(6)); return; }
    cur.lines.push(l);
  });
  push();
  // Un lien qui ne contient qu'une photo, suivi du texte de la même annonce (lien du titre) : on les réunit
  const merged = [];
  raw.forEach(b => {
    const prev = merged[merged.length - 1];
    const hasPrice = b.lines.some(l => RE_PRICE_.test(l));
    const prevHasPrice = prev && prev.lines.some(l => RE_PRICE_.test(l));
    if (prev && !prevHasPrice && prev.imgs.length && !prev.lines.length && hasPrice) {
      b.imgs = prev.imgs.concat(b.imgs);
      b.lines = prev.lines.concat(b.lines);
      merged[merged.length - 1] = b;
      return;
    }
    merged.push(b);
  });
  return merged
    .filter(b => b.lines.some(l => RE_PRICE_.test(l)) && /^https?:\/\//.test(b.href) && !RE_JUNK_LINK_.test(b.href))
    .map(b => ({
      href: b.href,
      img: b.imgs.find(u => /^https?:\/\//.test(u) && !/logo|icon|pixel|tracking|spacer|badge/i.test(u)) || '',
      lines: b.lines.filter(l => l.length < 300),
      loc: (b.lines.find(l => RE_LOC_.test(l) && !RE_PRICE_.test(l) && l.length < 60) || ''),
    }));
}

const blockText_ = b => b.lines.join('\n') + '\n@@URL ' + b.href + (b.img ? '\n@@IMG ' + b.img : '') + (b.loc ? '\n@@LOC ' + b.loc : '');

/** Recherche la plus proche d'une annonce (null si aucune ne correspond). */
function bestSearch_(cfg, text) {
  let best = null;
  let bestScore = 0;
  cfg.searches.forEach(s => {
    const m = Parser.matchQuery(s.name, text, s.car);
    const min = s.car ? 0.5 : 0.6;
    if (m.numericOk && m.score >= min && m.score > bestScore) { best = s; bestScore = m.score; }
  });
  return best;
}

const parseOpts_ = (s, site) => ({
  query: s.name, siteHint: site, vehicle: s.car,
  fuel: s.car ? s.fuel : null, gearbox: s.car ? s.gearbox : null,
  yearFrom: s.car ? s.yearFrom : null, yearTo: s.car ? s.yearTo : null, kmMax: s.car ? s.kmMax : null,
});

/** Fiches -> annonces analysées par le parseur, rangées par recherche. */
function annoncesDepuisFiches_(cfg, blocks, site, pageUrl) {
  const bySearch = {};
  blocks.forEach(b => {
    const s = bestSearch_(cfg, b.lines.join('\n'));
    if (!s) return;
    (bySearch[s.key] = bySearch[s.key] || { s, blocks: [] }).blocks.push(b);
  });
  const out = [];
  Object.keys(bySearch).forEach(k => {
    const { s, blocks: bl } = bySearch[k];
    const text = pageUrl + '\n----\n' + bl.map(blockText_).join('\n----\n') + '\n----\n';
    const res = Parser.parseListings(text, parseOpts_(s, site));
    const src = Parser.sourceKey(res);
    res.listings.forEach(l => out.push({ s, l, src }));
  });
  return out;
}

const listingKey_ = (src, l) => src + ':' + Math.round(l.price) + ':' + Parser.norm(l.title || '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);

function ajouterAuMarche_(st, s, src, l, key) {
  const pool = st.pools[s.key] = st.pools[s.key] || [];
  const o = { k: hash_(key), p: l.price, s: src, at: Date.now() };
  if (l.cond) o.c = l.cond;
  if (l.reason) o.r = l.reason;
  if (s.car) {
    if (l.year) o.y = l.year;
    if (l.km != null) o.km = l.km;
    if (l.fuel) o.f = l.fuel;
    if (l.gearbox) o.g = l.gearbox;
  }
  const i = pool.findIndex(x => x.k === o.k);
  if (i >= 0) pool[i] = Object.assign(o, { at: pool[i].at });
  else pool.push(o);
}

const RE_ALERT_SUBJECT_ = /alerte|recherche|nouvelles? (annonces?|offres?)|suchauftrag|treffer|neue (angebote|fahrzeuge|inserate)|new (listings|results)|saved search/i;

function lireEmails_(cfg, st, cands, stats, ss) {
  const now = Date.now();
  // Seulement les e-mails reçus depuis la dernière vérification (1 h de marge), 3 jours au premier passage
  const since = st.meta.lastMail ? st.meta.lastMail - 3600e3 : now - 3 * 24 * 3600e3;
  let messages = [];
  try {
    const threads = GmailApp.search(GMAIL_FROM_ + ' after:' + Math.floor(since / 1000), 0, 50);
    if (threads.length) GmailApp.getMessagesForThreads(threads).forEach(list => { messages = messages.concat(list); });
  } catch (e) { stats.erreurs.push('Gmail : ' + e.message); return; }
  st.meta.lastMail = now;
  messages.forEach(msg => {
    const date = msg.getDate().getTime();
    if (date < since) return; // ancien message d'une conversation déjà lue
    const id = msg.getId();
    if (st.msgSet.has(id)) return;
    st.msgSet.add(id);
    st.msgs.push(id);
    const site = siteFromSender_(msg.getFrom());
    if (!site) return;
    const blocks = emailBlocks_(msg.getBody());
    if (blocks.length < 1) {
      const subj = msg.getSubject() || '';
      if (RE_ALERT_SUBJECT_.test(subj)) {
        journalUneFois_(ss, 'E-mail non lu', `« ${subj} » (${SITES_[site][0]}) : aucune annonce avec un prix trouvée dans cet e-mail.`);
      }
      return;
    }
    stats.emails++;
    const notify = date >= st.installedAt - 24 * 3600e3;
    const found = annoncesDepuisFiches_(cfg, blocks, site, SITES_[site][1]);
    if (!found.length) {
      journalUneFois_(ss, 'Alerte non reconnue', `« ${msg.getSubject()} » : ${blocks.length} annonce(s) lue(s) mais aucune ne correspond à tes recherches (onglet Recherches).`);
    }
    found.forEach(({ s, l, src }) => {
      stats.annonces++;
      const key = listingKey_(src, l);
      ajouterAuMarche_(st, s, src, l, key);
      if (notify && (!l.reason || l.reason === 'prix trop bas') && !isSeen_(st, key)) cands.push({ s, l, src, key });
    });
  });
}

/* ======================================================================
   eBay (API officielle « Browse »)
   ====================================================================== */
function ebayToken_(cfg, st) {
  if (st.token && st.token.exp > Date.now() + 60e3 && st.token.id === cfg.ebayId) return st.token.v;
  const res = UrlFetchApp.fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'post',
    muteHttpExceptions: true,
    contentType: 'application/x-www-form-urlencoded',
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(cfg.ebayId + ':' + cfg.ebaySecret) },
    payload: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
  });
  if (res.getResponseCode() !== 200) throw new Error('clés eBay refusées (' + res.getResponseCode() + ') : vérifie App ID et Cert ID');
  const j = JSON.parse(res.getContentText());
  st.token = { v: j.access_token, exp: Date.now() + (Number(j.expires_in) || 7200) * 1000, id: cfg.ebayId };
  return st.token.v;
}

function ebaySearch_(cfg, token, params) {
  const qs = Object.keys(params).filter(k => params[k] != null && params[k] !== '')
    .map(k => k + '=' + encodeURIComponent(params[k])).join('&');
  const res = UrlFetchApp.fetch('https://api.ebay.com/buy/browse/v1/item_summary/search?' + qs, {
    muteHttpExceptions: true,
    headers: {
      Authorization: 'Bearer ' + token,
      'X-EBAY-C-MARKETPLACE-ID': 'EBAY_FR',
      'X-EBAY-C-ENDUSERCTX': 'contextualLocation=' + encodeURIComponent('country=FR' + (cfg.cp ? ',zip=' + cfg.cp : '')),
      'Accept-Language': 'fr-FR',
    },
  });
  const code = res.getResponseCode();
  if (code !== 200) throw new Error('eBay ' + code + ' ' + res.getContentText().slice(0, 160));
  return JSON.parse(res.getContentText()).itemSummaries || [];
}

/** Article eBay -> fiche (texte lu par le même parseur que les autres sites). */
function ebayBlock_(it) {
  const price = it.price && Number(it.price.value);
  if (!(price > 0) || (it.price.currency && it.price.currency !== 'EUR')) return null;
  const loc = it.itemLocation || {};
  const dist = it.distanceFromPickupLocation;
  const where = [loc.city, loc.postalCode].filter(Boolean).join(' ')
    + (dist && dist.value != null ? ' · à ' + Math.round(Number(dist.value)) + ' km' : '');
  return {
    href: it.itemWebUrl || '',
    img: (it.image && it.image.imageUrl) || '',
    lines: [it.title || '', String(price).replace('.', ',') + ' €', it.condition || ''].filter(Boolean),
    loc: where,
    id: it.itemId,
  };
}

function chercherEbay_(cfg, st, cands, stats) {
  let token;
  try { token = ebayToken_(cfg, st); } catch (e) { stats.erreurs.push(e.message); return; }
  cfg.searches.filter(s => s.ebay).forEach(s => {
    try {
      // 1. Prix du marché : annonces eBay en France (mis à jour toutes les 6 h)
      const cache = st.ebay[s.key];
      if (!cache || Date.now() - cache.at > EBAY_MARKET_HOURS_ * 3600e3) {
        const items = ebaySearch_(cfg, token, {
          q: s.name, limit: 100,
          filter: 'buyingOptions:{FIXED_PRICE},priceCurrency:EUR,itemLocationCountry:FR',
        });
        const blocks = items.map(ebayBlock_).filter(Boolean);
        const text = SITES_.ebay_actif[1] + encodeURIComponent(s.name) + '\n----\n' + blocks.map(blockText_).join('\n----\n') + '\n----\n';
        const res = Parser.parseListings(text, parseOpts_(s, 'ebay'));
        st.ebay[s.key] = {
          at: Date.now(),
          comps: res.listings.filter(l => !l.reason).map(l => {
            const c = { p: l.price, s: 'ebay_actif', c: l.cond || null };
            if (s.car) Object.assign(c, { y: l.year || null, k: l.km != null ? l.km : null });
            return c;
          }),
        };
      }
      // 2. Annonces à retirer en main propre près de chez toi, les plus récentes d'abord
      if (!cfg.cp) return;
      if (Date.now() - (st.meta.ebayLocal[s.h] || 0) < EBAY_LOCAL_MINUTES_ * 60e3 - 30e3) return;
      st.meta.ebayLocal[s.h] = Date.now();
      const local = ebaySearch_(cfg, token, {
        q: s.name, limit: 50, sort: 'newlyListed',
        filter: 'buyingOptions:{FIXED_PRICE|BEST_OFFER},priceCurrency:EUR,deliveryOptions:{SELLER_ARRANGED_LOCAL_PICKUP},'
          + 'pickupCountry:FR,pickupPostalCode:' + cfg.cp + ',pickupRadius:' + Math.round(cfg.rayon) + ',pickupRadiusUnit:km',
      });
      const blocks = local.map(ebayBlock_).filter(b => b && !isSeen_(st, 'ebay:' + b.id));
      stats.ebay += local.length;
      if (!blocks.length) return;
      const text = SITES_.ebay_actif[1] + encodeURIComponent(s.name) + '\n----\n' + blocks.map(blockText_).join('\n----\n') + '\n----\n';
      const res = Parser.parseListings(text, parseOpts_(s, 'ebay'));
      res.listings.forEach(l => {
        const b = blocks.find(x => x.href === l.url);
        const key = 'ebay:' + (b ? b.id : listingKey_('ebay_actif', l));
        if (!l.reason || l.reason === 'prix trop bas') cands.push({ s, l, src: 'ebay_actif', key });
        else markSeen_(st, key);
      });
    } catch (e) {
      stats.erreurs.push('eBay « ' + s.name + ' » : ' + e.message);
    }
  });
}

/* ======================================================================
   Évaluation : est-ce une bonne affaire ?
   ====================================================================== */
/** Annonces arrivées quand le prix du marché était encore inconnu : réévaluées à chaque passage. */
function enAttente_(cfg, st) {
  const bySearch = {};
  cfg.searches.forEach(s => { bySearch[s.key] = s; });
  return st.pending.filter(p => bySearch[p.sk]).map(p => ({ s: bySearch[p.sk], l: p.l, src: p.src, key: p.key }));
}

function evaluerTout_(cfg, st, cands) {
  const deals = [];
  const done = new Set();
  cands.forEach(c => {
    if (done.has(c.key) || isSeen_(st, c.key)) return;
    done.add(c.key);
    const d = evaluer_(cfg, st, c);
    const i = st.pending.findIndex(p => p.key === c.key);
    if (d === 'apprentissage') {
      if (i < 0) st.pending.push({ sk: c.s.key, l: c.l, src: c.src, key: c.key, at: Date.now() });
      return;
    }
    if (i >= 0) st.pending.splice(i, 1);
    markSeen_(st, c.key);
    if (d) deals.push(d);
  });
  st.pending = st.pending.filter(p => !isSeen_(st, p.key));
  deals.sort((a, b) => (a.a.verdict === b.a.verdict ? b.gain - a.gain : a.a.verdict === 'acheter' ? -1 : 1));
  return deals;
}

function evaluer_(cfg, st, c) {
  const { s, l, src, key } = c;
  const h = hash_(key);
  const pool = (st.pools[s.key] || []).filter(x => !x.r && x.k !== h);
  let comps = pool.map(x => ({ p: x.p, s: x.s, c: x.c || null, y: x.y, k: x.km, f: x.f, g: x.g }));
  const eb = st.ebay[s.key];
  if (eb && eb.comps) comps = comps.concat(eb.comps.filter(x => !(src === 'ebay_actif' && Math.abs(x.p - l.price) < 0.01)));
  // Prix de revente connu (onglet Recherches) : compte comme 3 ventes, il suffit à démarrer
  if (s.ref > 0) comps = comps.concat([s.ref, s.ref, s.ref].map(p => ({ p, s: 'manuel', c: null })));
  if (comps.length < (s.ref > 0 ? 3 : 4)) return 'apprentissage';
  const price = l.incl && l.incl > l.price ? l.incl : l.price;
  const a = Calc.analyze({
    price, shipping: s.frais, comps, condition: l.cond || 'tres_bon', repairBeforeSale: false,
    platform: 'leboncoin', category: s.cat, year: l.year, km: l.km,
  }, cfg.settings);
  if (a.verdict !== 'acheter' && !(a.verdict === 'negocier' && cfg.negocier)) return null;
  const nego = a.verdict === 'negocier';
  const disc = Math.min(0.9, Math.max(0, Calc.parseNum(cfg.settings.offerDiscount) / 100));
  // Prix que tu paies au pire : le prix demandé (acheter) ou ton maximum (négocier)
  const buy = nego ? a.maxBuy : price;
  const offer = nego ? a.offer : Math.min(price, Calc.niceFloor(price * (1 - disc)));
  const gain = Calc.round(a.net - (buy + a.extras), 2);
  const gainOffer = Calc.round(a.net - (offer + a.extras), 2);
  if (gain < (s.car ? cfg.minProfitCar : cfg.minProfit)) return null;
  return {
    s, l, src, key, a, price, buy, offer, gain, gainOffer,
    marge: a.sale > 0 ? gain / a.sale : null,
    suspect: a.est.median > 0 && price < a.est.median * 0.45,
  };
}

/* ======================================================================
   Envoi : e-mail et onglet « Affaires »
   ====================================================================== */
function eur_(n, sign) {
  if (n == null || !isFinite(n)) return '—';
  const abs = Math.abs(n);
  const whole = Math.abs(abs - Math.round(abs)) < 0.005;
  let body = whole ? String(Math.round(abs)) : abs.toFixed(2).replace('.', ',');
  const parts = body.split(',');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  body = parts.join(',') + '\u00a0€';
  if (n < 0 && abs >= 0.005) return '−' + body;
  return (sign && abs >= 0.005 ? '+' : '') + body;
}
const pct_ = r => (r == null || !isFinite(r) ? '—' : Math.round(r * 100) + '\u00a0%');
const escH_ = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function detailsDeal_(d) {
  const l = d.l;
  const specs = d.s.car
    ? [l.year, l.km != null ? String(l.km).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + ' km' : '', l.fuel, l.gearbox].filter(Boolean).join(' · ')
    : (l.cond ? CONDITIONS_[l.cond] : '');
  return [SITES_[d.src] ? SITES_[d.src][0] : d.src, l.loc || '', specs].filter(Boolean).join(' · ');
}

function achatText_(d, html) {
  const b = x => (html ? '<b>' + x + '</b>' : x);
  const fees = d.a.extras ? ` + ${eur_(d.a.extras)} de frais` : '';
  if (d.a.verdict === 'negocier') return `${b(eur_(d.buy) + ' maximum')}${fees} (demandé : ${eur_(d.price)})`;
  return `${b(eur_(d.price))}${fees} (prix demandé)`;
}

function negoText_(d) {
  if (d.offer >= d.buy) return 'au prix demandé, c\'est déjà une bonne affaire';
  if (d.a.verdict === 'negocier') return `commence à ${eur_(d.offer)} (bénéfice ${eur_(d.gainOffer, true)}), maximum ${eur_(d.buy)}`;
  return `propose d'abord ${eur_(d.offer)} (bénéfice ${eur_(d.gainOffer, true)})`;
}

function envoyerAffaires_(cfg, deals) {
  const list = deals.slice(0, MAX_PER_EMAIL_);
  const first = list[0];
  const subject = (list.length > 1 ? list.length + ' bonnes affaires : ' : 'Bonne affaire : ')
    + first.l.title.slice(0, 50) + ' à ' + eur_(first.price) + ' (bénéfice ' + eur_(first.gain, true) + ')';
  const negoNote = list.some(d => d.a.verdict === 'negocier');
  const cards = list.map(d => {
    const a = d.a;
    const color = a.verdict === 'acheter' ? '#15803d' : '#f5a10b';
    const txt = a.verdict === 'acheter' ? '#ffffff' : '#1c1c1e';
    const label = a.verdict === 'acheter' ? 'ACHETER' : 'NÉGOCIER';
    const row = (k, v) => `<tr><td valign="top" style="width:96px;padding:3px 10px 3px 0;color:#5c5c63">${k}</td><td valign="top" style="padding:3px 0">${v}</td></tr>`;
    const badges = `<span style="display:inline-block;background:${color};color:${txt};border-radius:999px;padding:3px 10px;font-weight:700;font-size:13px">${label}</span>`
      + (d.suspect ? ' <span style="display:inline-block;background:#fcefd6;color:#8a5200;border-radius:999px;padding:3px 10px;font-size:12px;margin-top:4px">prix très bas : méfiance</span>' : '');
    return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e3e3e8;border-radius:14px;margin:0 0 14px;border-collapse:separate">
      <tr>${d.l.img ? `<td width="84" valign="top" style="width:84px;padding:12px 0 0 12px"><img src="${escH_(d.l.img)}" width="72" height="72" style="display:block;width:72px;height:72px;object-fit:cover;border-radius:10px" alt=""></td>` : ''}
      <td valign="top" style="padding:12px 12px 0">
        ${badges}
        <div style="font-size:16px;font-weight:700;margin:6px 0 2px">${escH_(d.l.title)}</div>
        <div style="color:#5c5c63;font-size:13px">${escH_(detailsDeal_(d))}</div>
      </td></tr>
      <tr><td colspan="${d.l.img ? 2 : 1}" style="padding:10px 12px 12px">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:15px;line-height:1.35">
          ${row('Tu achètes', achatText_(d, true))}
          ${row('Tu revends', `<b>${eur_(a.sale)}</b> <span style="color:#5c5c63">(${eur_(a.est.low)} à ${eur_(a.est.high)})</span>`)}
          ${row('Bénéfice', `<b style="color:#13703a">${eur_(d.gain, true)}</b> · marge ${pct_(d.marge)}`)}
          ${row('Négociation', negoText_(d))}
        </table>
        ${d.l.url ? `<a href="${escH_(d.l.url)}" style="display:block;margin-top:12px;background:#0a62d0;color:#ffffff;padding:12px 16px;border-radius:10px;text-decoration:none;font-weight:600;text-align:center">Voir l'annonce</a>` : ''}
      </td></tr></table>`;
  }).join('');
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1c1c1e;max-width:600px;margin:0 auto">
    ${cards}
    <p style="color:#6c6c73;font-size:12px;margin:10px 0 0">Bénéfice = revente estimée − prix d'achat − frais${negoNote ? ' (au prix maximum pour les annonces à négocier)' : ''}. Revente estimée à partir des annonces du même modèle (prix demandés décotés). Vérifie l'état et les papiers avant d'acheter.
    ${deals.length > list.length ? `<br>${deals.length - list.length} autre(s) affaire(s) dans l'onglet « Affaires » de ta feuille Robot Revente.` : ''}</p></div>`;
  const text = list.map(d => `${d.a.verdict === 'acheter' ? 'ACHETER' : 'NÉGOCIER'} — ${d.l.title}${d.suspect ? ' (prix étonnamment bas : méfiance)' : ''}
${[SITES_[d.src] ? SITES_[d.src][0] : d.src, d.l.loc].filter(Boolean).join(' · ')}
Tu achètes : ${achatText_(d, false)}
Tu revends : ${eur_(d.a.sale)} (entre ${eur_(d.a.est.low)} et ${eur_(d.a.est.high)})
Bénéfice : ${eur_(d.gain, true)} · marge ${pct_(d.marge)}
Négociation : ${negoText_(d)}
${d.l.url || ''}`).join('\n\n');
  MailApp.sendEmail({ to: destinataire_(cfg), subject, htmlBody: html, body: text, name: 'Robot Revente' });
}

function ecrireAffaires_(ss, deals) {
  const sh = ss.getSheetByName('Affaires');
  if (!sh) return;
  const rows = deals.map(d => [new Date(), d.s.name, d.a.verdict === 'acheter' ? 'ACHETER' : 'NÉGOCIER', d.l.title, d.price, d.buy,
    d.a.sale, d.gain, d.marge != null ? Math.round(d.marge * 100) / 100 : '', d.offer, d.l.loc || '',
    SITES_[d.src] ? SITES_[d.src][0] : d.src, d.l.url || '']);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  const extra = sh.getLastRow() - 1001;
  if (extra > 0) sh.deleteRows(2, extra);
}

function emailBienvenue_(sheetUrl) {
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1c1c1e;max-width:600px">
  <h2 style="margin:0 0 10px">Ton robot est en marche</h2>
  <p>Il vérifie toutes les 10 minutes et t'envoie un e-mail dès qu'il trouve une bonne affaire.</p>
  <p><b>1. Dis-lui ce que tu cherches</b> : ouvre ta feuille <a href="${escH_(sheetUrl)}">Robot Revente</a> (appli Google Sheets sur iPhone), onglet <b>Recherches</b> : un modèle par ligne, coche « Actif ».</p>
  <p><b>2. Crée les alertes sur Leboncoin</b> (et AutoScout24 / mobile.de pour les voitures) : fais la recherche du même modèle autour de chez toi, puis « Sauvegarder la recherche » avec les alertes <b>par e-mail</b>, envoyées à cette adresse Gmail.</p>
  <p><b>3. Facultatif : eBay</b> : ajoute tes clés eBay et ton code postal dans l'onglet <b>Réglages</b> pour recevoir aussi les annonces eBay à retirer en main propre.</p>
  <p style="color:#6c6c73;font-size:13px">Onglet Journal : ce que le robot a fait. Onglet Affaires : l'historique des affaires envoyées.</p></div>`;
}
