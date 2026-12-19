# Revente – Achat-revente d'occasion (PWA)

Application web mobile pour analyser un achat d'occasion (consoles, smartphones, écouteurs, appareils photo… et voitures), décider **ACHETER / NÉGOCIER / PASSER**, recevoir automatiquement les bonnes affaires par e-mail, les trier en cartes à glisser, suivre son stock et son budget.

- 100 % HTML/CSS/JavaScript, sans serveur ni compte : les données restent dans le téléphone (localStorage).
- Installable sur l'écran d'accueil de l'iPhone, fonctionne hors ligne.
- Mode sombre automatique, interface en français, prix en euros.

## Analyse automatique des annonces (v1.1)

L'app ne peut pas interroger Vinted ou Leboncoin elle-même : ces sites bloquent les requêtes venant d'autres sites, ont des protections anti-robots, et leurs conditions d'utilisation interdisent l'extraction automatique. La solution sans serveur :

1. Dans l'onglet **Analyser**, saisis le modèle puis touche **Vinted**, **Leboncoin**, **eBay vendus** ou **Back Market**.
2. Sur la page de résultats, copie tout le texte : avec le raccourci iPhone « Copier les annonces » (1 geste, voir ci-dessous) ou en sélectionnant le texte.
3. Reviens dans l'app et touche **Coller et analyser les annonces**.

L'app repère chaque annonce (prix, titre, état) et écarte automatiquement les accessoires, lots, appareils en panne, annonces « je recherche », autres modèles (Pro, Max, autre capacité…), frais de port, prix « protection incluse », prix neufs barrés, mensualités et filtres de prix. Tu vérifies la liste, tu coches ou décoches si besoin, puis tu valides.

Pour l'estimation :
- **Décote par source** : Vinted et Leboncoin affichent des prix demandés (−10 % par défaut), eBay « vendus » des prix réels (0 %), Back Market du reconditionné garanti (−20 %). Réglable dans Réglages.
- **État de chaque annonce** (neuf, très bon, bon) : quand il est indiqué, le prix est ramené à l'équivalent « très bon état » avant d'appliquer l'état de ton appareil.
- Les prix aberrants restants sont écartés, puis le verdict ACHETER / NÉGOCIER / PASSER est calculé comme avant, avec le prix à proposer.

Tu peux combiner plusieurs sites (jusqu'à 60 prix) et toujours ajouter des prix à la main.

## Voitures (v1.2)

Choisis la catégorie **Voiture** : la fiche s'adapte.

- **Fiche** : année, kilométrage, carburant, boîte, et un interrupteur « Achat à l'étranger (import) ».
- **Coûts** : réparation / entretien, transport (plateau, convoyage), déplacement (train, carburant, péages) et **papiers** (carte grise, contrôle technique, plaques, certificat de conformité…).
- **Recherche** : boutons **Leboncoin** (catégorie Voitures), **AutoScout24.fr**, **AutoScout24.de** et **mobile.de**, déjà filtrés sur l'année (± 2 ans) et le kilométrage. AutoScout24 s'ouvre sur la marque et le modèle quand ils sont reconnus ; mobile.de s'ouvre sur la marque (le modèle se choisit sur le site).
- **Tri des annonces** : prix (formats français et allemands, « € 12.990,- »), année, kilométrage, carburant et boîte sont lus dans chaque annonce. Sont écartées : voitures accidentées ou en panne (« Unfallwagen », « Motorschaden », « moteur HS »…), pièces et jantes, annonces « je recherche », autres modèles (208 ≠ 2008, GTI…), autre carburant ou autre boîte que ceux choisis, année hors de ± 2 ans, kilométrage trop différent. Les prix hors taxes (« Netto », « HT »), mensualités, leasing et anciens prix barrés sont ignorés.
- **Correction des prix** : chaque annonce est ramenée à l'année et au kilométrage de ta voiture (6 % par année d'écart, 2,5 % par 10 000 km, plafonné à ±35 %), après une décote de 10 % (prix demandés, souvent par des garages).
- **Règles d'achat propres aux voitures** : marge cible ×1,2 (au lieu de ×2) et négociation jusqu'à 15 % au-dessus du prix max. Offre arrondie à 50 € ou 100 €.
- **Checklist voiture** : démarrage à froid, voyants, essai routier, fuites, carrosserie, pneus et freins ; carte grise, non-gage Histovec, contrôle technique de moins de 6 mois, kilométrage cohérent, cession ; et pour un import : papiers d'origine, certificat de conformité, retour (plaques ou plateau), coût de la carte grise française.

Tous ces réglages se modifient dans **Réglages › Voitures**.

## Bonnes affaires (v1.3)

L'onglet **Affaires** présente les annonces en cartes à glisser : à droite pour **garder** (l'annonce part dans le Stock avec le statut « à acheter », son lien, sa photo et ses prix comparables), à gauche pour **passer**. Le bouton ↶ annule le dernier choix (et retire l'article du stock s'il n'a pas changé de statut).

1. Saisis le modèle cherché, la catégorie et les **frais par achat** (envoi, ou pour une voiture : trajet, carte grise, contrôle technique). Pour une voiture : carburant, boîte, années min / max et kilométrage max (tous facultatifs).
2. Touche **Vinted**, **Leboncoin** ou **eBay** (ou **Leboncoin**, **AutoScout24.fr / .de**, **mobile.de** pour une voiture) : la recherche s'ouvre triée par annonces **les plus récentes**.
3. Sur la page, **Partager › Copier les annonces**, puis reviens et touche **Coller les annonces**. Répète avec d'autres sites ou d'autres pages : les doublons sont ignorés, les annonces déjà vues ne reviennent pas.

Chaque annonce est comparée à **toutes les autres annonces valables** de la liste (décote par source, état, correction année / kilométrage pour les voitures), avec les mêmes règles que l'onglet Analyser : n'apparaissent dans « Bonnes affaires » que les annonces **ACHETER** (bénéfice à ta marge cible) ou **NÉGOCIER** (avec le prix à proposer). « Toutes » montre aussi les autres, des plus proches aux plus chères. Sur Vinted, c'est le prix **protection acheteurs incluse** qui compte. Une annonce beaucoup moins chère que les autres apparaît avec un avertissement (arnaque, panne ou pièce manquante possibles). Il faut au moins 4 annonces comparables.

**Pourquoi il faut copier la page soi-même** : Leboncoin, Vinted, AutoScout24 et mobile.de interdisent l'extraction automatique de leurs annonces dans leurs conditions d'utilisation et la bloquent (protections anti-robots, blocage des requêtes venant d'autres sites). Une app sans serveur ne peut donc pas aller les chercher seule, et contourner ces protections n'est pas une option. Le raccourci fait le travail en un geste depuis la page que tu as ouverte. Seul eBay propose une API officielle (gratuite, avec un compte développeur) qui permettrait une récupération vraiment automatique ; elle demanderait un petit serveur ou une tâche planifiée.

### Créer le raccourci « Copier les annonces » (une seule fois)

1. Ouvre l'app **Raccourcis**, touche **+**, nomme le raccourci **Copier les annonces**.
2. Ajoute l'action **Exécuter JavaScript sur la page web** (cherche « JavaScript ») et remplace son code par :
   ```js
   var P = /\d\s?(€|EUR)|(€|EUR)\s?\d/, I = /\/(items?|ad|annonces?|itm|offres?|offers?|angebote?|details?|vi)\b|\.htm/i, D = /\d{4,}|[0-9a-f]{8}-[0-9a-f]{4}-/i;
   var groups = {}, order = [], out = [];
   function key(a) { var m = /[?&]id=(\d+)/.exec(a.search); return a.hostname + a.pathname + (m ? "?" + m[1] : ""); }
   function others(el, k) {
     var ls = el.querySelectorAll("a[href]");
     for (var i = 0; i < ls.length; i++) { var o = key(ls[i]); if (o !== k && groups.hasOwnProperty(o)) return true; }
     return false;
   }
   [].slice.call(document.querySelectorAll("a[href]")).forEach(function (a) {
     var p = a.pathname + a.search;
     if (!/^https?:/.test(a.href) || !I.test(p) || !D.test(p)) return;
     var k = key(a);
     if (!groups.hasOwnProperty(k)) { groups[k] = []; order.push(k); }
     groups[k].push(a);
   });
   order.forEach(function (k) {
     var ls = groups[k], el = ls[0], up = el.parentElement;
     while (up && up !== document.body && up.textContent.length < 3000 && !others(up, k)) { el = up; up = el.parentElement; }
     var txt = el.innerText || "";
     if (!P.test(txt) || out.length >= 150) return;
     var a = ls.filter(function (x) { return x.title; })[0] || ls[0], img = null, area = 0;
     [].slice.call(el.querySelectorAll("img")).forEach(function (i) { var s = i.width * i.height; if (i.width >= 60 && s > area) { area = s; img = i; } });
     var src = img ? img.currentSrc || img.src || "" : "";
     if (img && !/^http/.test(src)) src = img.getAttribute("data-src") || (img.getAttribute("srcset") || "").split(" ")[0] || "";
     out.push((a.title ? "@@TITLE " + a.title + "\n" : "") + txt + "\n@@URL " + a.href + (/^http/.test(src) ? "\n@@IMG " + src : ""));
   });
   completion(location.href + "\n" + (out.length > 2 ? out.join("\n----\n") : document.body.innerText));
   ```
   Le code repère chaque annonce de la page (Vinted, Leboncoin, eBay, AutoScout24, mobile.de) et copie son texte, son **lien** et sa **photo**, séparés par `----`. Si la page n'a pas la forme attendue, il copie tout le texte de la page. Les anciennes versions du code fonctionnent toujours pour l'onglet Analyser, mais sans lien ni photo dans l'onglet Affaires.
3. Ajoute l'action **Copier dans le presse-papiers**.
4. Dans les détails du raccourci (ⓘ), vérifie que **Afficher dans la feuille de partage** est activé.
5. Dans **Réglages › Apps › Raccourcis › Avancé**, active **Autoriser l'exécution de scripts**.

Utilisation : sur la page de résultats dans Safari, **Partager › Copier les annonces** (autorise l'accès au site la première fois), puis « Coller et analyser » (onglet Analyser) ou « Coller les annonces » (onglet Affaires) dans l'app. Fais défiler la page avant pour charger plus d'annonces et de photos.

## Robot automatique (v1.4)

Un robot gratuit envoie **par e-mail uniquement les bonnes affaires**, sans rien copier ni coller. Chaque e-mail indique :

- **Tu achètes** : le prix demandé, ou le maximum à ne pas dépasser si l'annonce est à négocier ;
- **Tu revends** : la revente estimée (avec sa fourchette) ;
- **Bénéfice · marge** : revente − achat − frais, et la marge en % du prix de revente ;
- **Négociation** : le prix à proposer d'abord ;
- la photo, le lieu (main propre) et le bouton « Voir l'annonce ».

**Comment il marche.** Leboncoin n'a pas d'accès public pour les programmes et interdit la récupération automatique de ses pages. Le robot lit donc les **e-mails d'alerte** que Leboncoin (et AutoScout24, mobile.de) t'envoie pour tes recherches sauvegardées. Il tourne dans **ton compte Google** (Google Apps Script) et vérifie toutes les 10 minutes. Ensuite :

- il compare chaque nouvelle annonce aux autres annonces du même modèle ;
- il garde les prix vus pendant 30 jours ;
- il ajoute les prix eBay si tu as donné tes clés ;
- il calcule avec les mêmes formules que l'app.

En option, il cherche aussi sur **eBay** (API officielle *Browse*) les annonces à **retirer sur place** autour de ton code postal.

**Installation (une seule fois, de préférence sur ordinateur)** : dans l'app, ouvre **Affaires › Installer le robot** (ou Réglages › Robot automatique), puis suis le guide.

1. Sur Leboncoin, fais la recherche du modèle avec ta ville et un rayon. Touche « Sauvegarder la recherche », puis active l'alerte **par e-mail** vers ton Gmail.
2. Dans le guide, touche « Copier le code du robot ». Le code est le fichier [`robot/robot-revente.js`](robot/robot-revente.js).
3. Sur [script.google.com](https://script.google.com/home), crée un **Nouveau projet**. Remplace le texte par le code, puis **Enregistrer**.
4. Choisis la fonction **installer**, puis **Exécuter**. Pour l'autorisation, ouvre « Paramètres avancés », puis « Accéder à … (non sécurisé) », puis **Autoriser**. Ce message s'affiche pour tout script personnel.
5. Le robot t'envoie un e-mail avec le lien de ta feuille Google Sheets **Robot Revente**.
   - **Recherches** : un modèle par ligne, avec la case « Actif » cochée.
   - **Réglages** : bénéfice minimum, marge cible, code postal et clés eBay.
   - **Affaires** : l'historique des affaires envoyées.
   - **Journal** : ce que le robot a fait.

**Mettre à jour** : copie à nouveau le code et remplace tout dans Apps Script. **Arrêter** : exécute la fonction `desinstaller`.

**Pour les développeurs.** Le code source est dans `robot/robot.js`. La commande `node robot/build.js` l'assemble avec `js/calc.js` et `js/parser.js` dans `robot/robot-revente.js`, le fichier à coller. Relance-la après chaque modification de ces fichiers.

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| `index.html` | Structure de l'app (5 onglets : Analyser, Affaires, Stock, Bilan, Réglages) |
| `styles.css` | Design mobile-first, mode clair/sombre |
| `js/calc.js` | Calculs : médiane, valeurs aberrantes, décotes, bénéfice, verdict, sélection des bonnes affaires, tableau de bord, CSV |
| `js/parser.js` | Analyse du texte copié depuis Vinted, Leboncoin, eBay, Back Market, AutoScout24, mobile.de (prix, titre, état, lien, photo) |
| `js/app.js` | Interface, stockage local, export |
| `sw.js` | Service worker (hors ligne) |
| `robot/robot.js` | Robot Google Apps Script : lecture des alertes Gmail, eBay en main propre, évaluation, envoi des e-mails |
| `robot/build.js` | Assemble `robot/robot-revente.js` (robot + calculs + parseur) |
| `robot/robot-revente.js` | Le fichier complet à coller dans Google Apps Script (généré) |
| `manifest.json` + `icons/` | Installation sur l'écran d'accueil |

## Comment l'estimation est calculée

1. **Valeurs aberrantes** : un prix est écarté s'il s'éloigne de plus de 30 % de la médiane **et** que son score z robuste (basé sur l'écart absolu médian) dépasse 3,5. Au maximum un tiers des prix est écarté. Les prix écartés apparaissent barrés.
2. **Fourchette** : basse = 1er quartile, médiane, haute = 3e quartile des prix conservés.
3. **État** : la fourchette est multipliée par le coefficient de l'état (Neuf ×1,15, Très bon ×1, Bon ×0,88, À réparer ×0,55, HS ×0,3, modifiables). Un appareil à réparer que tu revends réparé est estimé en état « Bon ».
4. **Bénéfice net** = prix de revente − frais de plateforme − (prix d'achat + réparation + envoi + déplacement + papiers pour une voiture).
5. **Prix d'achat max** = revenu net ÷ marge cible (×2 par défaut, ×1,2 pour une voiture) − frais annexes.
6. **Verdict** : ACHETER si le prix demandé ≤ prix max ; NÉGOCIER s'il le dépasse de 30 % au plus (15 % pour une voiture), avec une première offre 10 % sous ton max ; PASSER sinon.

## Héberger gratuitement

Le service worker exige une adresse **HTTPS** : GitHub Pages et Netlify la fournissent automatiquement.

### Option A : Netlify Drop (le plus simple, 2 minutes)

1. Décompresse le dossier `revente-pwa` sur ton ordinateur.
2. Va sur <https://app.netlify.com/drop> et connecte-toi (compte gratuit), sinon le site n'est que temporaire.
3. Glisse-dépose le dossier `revente-pwa` dans la zone prévue.
4. Netlify te donne une adresse du type `https://nom-au-hasard.netlify.app` (renommable dans *Site configuration → Change site name*).
5. Pour publier une mise à jour : onglet *Deploys* du site → glisse à nouveau le dossier.

### Option B : GitHub Pages

1. Crée un compte sur <https://github.com>, puis **New repository** : nom `revente`, visibilité **Public**, *Create repository*.
2. Clique sur **uploading an existing file**, glisse **le contenu** du dossier `revente-pwa` (fichiers + dossiers `js` et `icons`), puis **Commit changes**.
3. Va dans **Settings → Pages** : *Source* = « Deploy from a branch », *Branch* = `main` et `/ (root)`, puis **Save**.
4. Après 1 à 2 minutes, l'app est en ligne à l'adresse `https://TON-PSEUDO.github.io/revente/`.

Le code est public, mais **tes données ne le sont pas** : elles restent dans ton iPhone.

### Publier une nouvelle version

Après avoir modifié un fichier, augmente `CACHE_VERSION` dans `sw.js` (par ex. `v1.0.1`), puis republie. L'iPhone récupère la nouvelle version au lancement suivant de l'app (parfois au deuxième lancement).

## Installer sur l'iPhone

1. Ouvre l'adresse du site dans **Safari**.
2. Touche le bouton **Partager** (carré avec une flèche vers le haut).
3. Fais défiler et choisis **Sur l'écran d'accueil** (si l'option « Ouvrir comme app web » apparaît, laisse-la activée).
4. Touche **Ajouter** : l'icône « Revente » apparaît sur l'écran d'accueil et s'ouvre en plein écran, même sans réseau.

Bon à savoir : l'app installée et l'onglet Safari ont **chacun leurs propres données**. Utilise toujours l'icône de l'écran d'accueil, et fais une sauvegarde (Réglages → Sauvegarder) de temps en temps, par exemple dans iCloud Drive.

## Tester sur ordinateur

```bash
cd revente-pwa
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```
