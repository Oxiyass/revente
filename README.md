# Revente – Achat-revente d'occasion (PWA)

Application web mobile pour analyser un achat d'occasion (consoles, smartphones, écouteurs, appareils photo… et voitures), décider **ACHETER / NÉGOCIER / PASSER**, suivre son stock et son budget.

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

### Créer le raccourci « Copier les annonces » (une seule fois)

1. Ouvre l'app **Raccourcis**, touche **+**, nomme le raccourci **Copier les annonces**.
2. Ajoute l'action **Exécuter JavaScript sur la page web** (cherche « JavaScript ») et remplace son code par :
   ```js
   var t = document.body.innerText;
   if (/autoscout24|mobile\.de/.test(location.hostname)) {
     var a = [].slice.call(document.querySelectorAll("article")).filter(function (e) {
       return /€/.test(e.innerText) && !e.querySelector("article");
     });
     if (a.length > 2) t = a.map(function (e) { return e.innerText; }).join("\n----\n");
   }
   completion(location.href + "\n" + t);
   ```
   Sur AutoScout24 (et mobile.de si la page s'y prête), le code copie chaque annonce séparément, ce qui rend le tri plus fiable. Ailleurs, il copie toute la page. L'ancien code d'une ligne (`completion(location.href + "\n" + document.body.innerText);`) fonctionne toujours.
3. Ajoute l'action **Copier dans le presse-papiers**.
4. Dans les détails du raccourci (ⓘ), vérifie que **Afficher dans la feuille de partage** est activé.
5. Dans **Réglages › Apps › Raccourcis › Avancé**, active **Autoriser l'exécution de scripts**.

Utilisation : sur la page de résultats dans Safari, **Partager › Copier les annonces** (autorise l'accès au site la première fois), puis « Coller et analyser » dans l'app. Fais défiler la page avant pour charger plus d'annonces.

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| `index.html` | Structure de l'app (4 onglets) |
| `styles.css` | Design mobile-first, mode clair/sombre |
| `js/calc.js` | Calculs : médiane, valeurs aberrantes, décotes, bénéfice, verdict, tableau de bord, CSV |
| `js/parser.js` | Analyse du texte copié depuis Vinted, Leboncoin, eBay, Back Market, AutoScout24, mobile.de |
| `js/app.js` | Interface, stockage local, export |
| `sw.js` | Service worker (hors ligne) |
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
