// Robot Revente 1.0.0 — copie TOUT ce fichier dans un projet Google Apps Script (script.google.com),
// puis choisis la fonction « installer » et touche « Exécuter ». Mode d'emploi : app Revente › Réglages › Robot.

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


/* ======================================================================
   Calculs et lecture des annonces (identiques à l'app Revente)
   ====================================================================== */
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

