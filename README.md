<img src="logo.png" alt="LPmaxxing" width="420">

# LPmaxxing

Interface de draft classée League of Legends : 10 bans simultanés, puis 10 picks dans l'ordre 1-2-2-2-2-1.
Une seule page HTML statique, rien à lancer pour l'utiliser. Objectif : +25 LP. Toute autre issue sera effacée des archives.

## Structure

```
index.html                          l'accueil : dossier du joueur (pseudo, grade, poste, région), puis accès à la draft
draft.html                          l'interface de draft (HTML + CSS + JavaScript, un seul fichier)
dossier.js                          dossier du joueur (fiche en surcouche, tampon, onglet), commun aux deux pages
fenetre.js                          barre de titre de la fenêtre de l'application (inactive sur le site)
oeil.js, oeil.png                   l'œil du Ministère (rendu WebGL) et son image de secours
logo.png, favicon.png               le logo et l'icône de l'onglet
application/                        l'application Windows (LPmaxxing.exe) qui remplit la draft depuis le client
.github/workflows/application.yml   construit LPmaxxing.exe sur Windows et le publie dans Releases
scripts/telecharger_assets.py       télécharge la liste des champions, les icônes et le fond (Data Dragon)
notebooks/1_collecte.ipynb          collecte des games classées de tous les niveaux (API Riot)
notebooks/2_modele.ipynb            modèle par niveau, écrit data/modele.js
data/modele.js                      le modèle entraîné, lu par la page (versionné)
donnees/                            games brutes collectées (non versionnées)
icons/, assets/, data/champions.js  générés par le script, pour l'usage hors ligne (non versionnés)
.nojekyll                           indique à GitHub Pages de publier les fichiers tels quels
```

## Utilisation en local

- Avec internet : double-clic sur `index.html` (le dossier), puis « Ouvrir la draft ». La liste, les icônes
  et le fond viennent de Data Dragon.
- Hors ligne : lancer une fois par patch `python scripts/telecharger_assets.py` depuis la racine du projet,
  puis ouvrir `index.html`. Python 3.9 ou plus, aucune bibliothèque à installer.

## Application Windows (LPmaxxing.exe)

L'application sert l'accueil et la draft sur `http://127.0.0.1:52525`, les affiche dans sa propre fenêtre, et
remplit la draft toute seule pendant le champ select : camp, bans, picks dans l'ordre, postes de ton équipe, ta case
(« Toi »). L'accueil affiche la phase du client (salon, recherche, partie trouvée) et bascule sur la draft au
champ select. Fermer la fenêtre arrête l'application.

- **Fenêtre d'application.** `application/fenetre.py` ouvre l'interface avec pywebview et le moteur d'Edge déjà
  présent sur Windows (WebView2), dans une fenêtre sans bordure. La barre de titre est dessinée par le site
  (`fenetre.js`, active seulement dans cette fenêtre) : épingle « au premier plan » (pour garder la draft à côté du
  client), réduire, agrandir (la barre des tâches reste visible), fermer. Glisser la barre déplace la fenêtre,
  double-cliquer l'agrandit, les bords la redimensionnent. Taille, position, agrandissement et épingle sont gardés
  dans `%LOCALAPPDATA%\LPmaxxing\fenetre.json`. Relancer l'exe remet la fenêtre ouverte au premier plan.
- **Secours.** Sans WebView2, l'interface s'ouvre dans Edge en mode application (sans onglets ni barre d'adresse),
  sinon dans le navigateur ; l'application s'arrête alors une vingtaine de secondes après la fermeture de la
  dernière page.
- **Pas de console.** Les messages vont dans `%LOCALAPPDATA%\LPmaxxing\journal.txt`. Pour déboguer la page :
  variable d'environnement `LPMAXXING_DEBUG=1` (F12 et clic droit actifs).

- **Lecture seule.** Trois lectures (GET) sur l'API locale du client : `/lol-gameflow/v1/gameflow-phase`,
  `/lol-champ-select/v1/session`, `/lol-game-data/assets/v1/champion-summary.json`. Aucune action n'est envoyée
  (pas de ban, pas de pick, pas de message). Aucun identifiant de joueur n'est transmis aux pages.
- **Trouver le client.** Port et mot de passe sont lus dans la ligne de commande de `LeagueClientUx`
  (bibliothèque `psutil`), sinon dans le `lockfile` du dossier d'installation (détecté, `C:\Riot Games\League of Legends`
  par défaut, ou variable d'environnement `LPMAXXING_DOSSIER_LOL`).
- **Serveur local.** Écoute seulement sur 127.0.0.1, ne sert qu'une liste fermée de fichiers, refuse les requêtes
  d'un autre site (en-tête `Host`). L'état arrive aux pages par un flux d'évènements (`/api/flux`).
- **Modèle.** Au lancement, `data/modele.js` est téléchargé en tâche de fond depuis le site (mis en cache dans
  `%LOCALAPPDATA%\LPmaxxing`) ; sans internet, la version en cache ou embarquée sert.
- **Le dossier** de l'application est séparé de celui du site, et celui de la fenêtre de celui d'un navigateur
  (les données sont rangées par adresse et par navigateur) : il se remplit une fois dans la fenêtre.

Fichiers : `application/lpmaxxing_app.py` (serveur et surveillance), `application/fenetre.py` (fenêtre),
`application/client_lol.py` (connexion et mise en forme de la session), `application/faux_client.py` (client simulé
pour les tests), `application/construire.py` (construction de l'exe), `fenetre.js` (barre de titre).

**Tester sans le jeu** (Python 3.10+, `pip install -r application/requirements.txt`) :

```
python application/faux_client.py --lockfile lockfile_test --rythme 2
python application/lpmaxxing_app.py --lockfile lockfile_test
```

`--navigateur` ouvre l'interface dans le navigateur au lieu de la fenêtre, `--sans-fenetre` lance le serveur seul.

**Construire l'exe.** Automatique : pousser un tag de version (`git tag v1.1.0`, `git push origin v1.1.0`) lance
`.github/workflows/application.yml` sur une machine Windows de GitHub, qui publie `LPmaxxing.exe` dans Releases.
Un commit sur `main` qui touche l'application lance la même construction sans publier : l'exe, une capture d'écran
de la fenêtre et le journal sont dans les artefacts du run (onglet Actions).
Le bouton de téléchargement de l'accueil pointe vers `releases/latest/download/LPmaxxing.exe`. À la main, sur Windows :
`pip install -r application/requirements.txt` puis `python application/construire.py` (résultat : `dist/LPmaxxing.exe`).
L'exe n'est pas signé : Windows SmartScreen affiche un avertissement au premier lancement.

## Déploiement sur GitHub Pages

Aucun workflow : GitHub Pages publie directement la branche `main`.

1. Dans le dépôt : Settings > Pages > Build and deployment > Source : **Deploy from a branch**.
2. Branch : `main`, dossier `/ (root)`, puis Save.
3. Chaque `git push` met le site à jour en une minute environ, à l'adresse
   `https://<ton-pseudo>.github.io/<nom-du-depot>/`.

En ligne, la liste des champions, les icônes et le fond viennent directement de Data Dragon,
donc le site suit les nouveaux patchs sans rien faire.

## Brancher le modèle (à refaire à chaque patch)

1. **Clé API** : sur [developer.riotgames.com](https://developer.riotgames.com), connecte-toi et copie la *Development API Key*
   (elle expire toutes les 24 h). Crée à la racine du projet un fichier `.env` contenant :
   `RIOT_API_KEY=RGAPI-...`. Ce fichier est ignoré par git.
2. **Bibliothèques** : `pip install -r notebooks/requirements.txt`
3. **Collecte** : ouvre `notebooks/1_collecte.ipynb` (Jupyter ou VS Code) et exécute toutes les cellules.
   Réglages en haut : serveur (`PLATEFORME`, `REGION`) et `GAMES_PAR_NIVEAU` (3 000 par défaut, soit environ 8 h).
   Si la clé expire ou si tu arrêtes, régénère la clé, mets à jour `.env` et relance : la collecte reprend où elle s'était arrêtée.
4. **Modèle** : exécute `notebooks/2_modele.ipynb`. Il écrit `data/modele.js` (quelques secondes à quelques minutes).
5. **Publication** : `git add data/modele.js`, `git commit -m "Modèle patch 16.xx"`, `git push`.

Dans l'interface, choisis ensuite **Ton niveau** dans le panneau « Projection officielle » :
recommandations, prévisions adverses et probabilité de victoire utilisent alors les statistiques de ce niveau.

---

# Comment ça marche

Toute la logique de draft est dans le `<script>` de `draft.html`. Il n'y a pas de serveur : la page garde l'état
de la draft en mémoire, le redessine à chaque changement et le sauvegarde dans le navigateur.

## 1. L'état de la draft

Toute la draft tient dans un seul objet, `draftState` :

```js
{
  bans:  { blue: [5 champions ou null], red: [5 champions ou null] },
  picks: { blue: [5 champions ou null], red: [5 champions ou null] },
  roles: { blue: ['Top', 'Jungle', ...], red: [null, ...] }   // null = « Auto » (rôle déduit)
}
```

Chaque action de l'utilisateur modifie cet objet, puis appelle `afterChange()`, qui :
1. sauvegarde l'état dans le `localStorage` du navigateur (clé `lpmaxxing-draft-v1`) ;
2. redessine tout le plateau avec `renderBoard()`.

Au chargement, `readSaved()` relit la sauvegarde et vérifie sa forme (chaque tableau doit avoir 5 cases).
Si elle est absente ou abîmée, la page affiche la draft d'exemple.

## 2. L'ordre de la draft

L'ordre des picks classés est codé dans `PICK_ORDER` : une liste de 10 couples (camp, position).

| Pick | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|------|---|---|---|---|---|---|---|---|---|----|
| Camp | Bleu | Rouge | Rouge | Bleu | Bleu | Rouge | Rouge | Bleu | Bleu | Rouge |

`computeNextAction()` en déduit la prochaine action :
- tant qu'il y a moins de 10 bans et aucun pick, la phase est **bans** ;
- sinon, c'est le premier pick vide dans l'ordre de `PICK_ORDER` ;
- quand les 10 picks sont remplis, la phase est **terminée** (et l'écran de verdict s'affiche).

L'utilisateur peut quand même remplir les slots dans le désordre : l'ordre sert seulement à indiquer
la prochaine action et à mettre en valeur le bon slot.

## 3. Les règles de disponibilité

Quand le menu de sélection s'ouvre, `championStatus()` calcule pour chaque champion s'il est sélectionnable :

| Slot ouvert | Champion déjà pick (ailleurs) | Champion banni | Champion banni par son propre camp |
|-------------|------------------------------|----------------|------------------------------------|
| Pick        | grisé « Pris »               | grisé « Banni » | grisé « Banni »                   |
| Ban         | grisé « Pris »               | autorisé, étiquette « Banni en face » | grisé « Déjà banni » |

En classé, les bans sont simultanés : les deux équipes peuvent bannir le même champion, d'où l'étiquette
« Banni en face » au lieu d'un blocage.

Les rôles fonctionnent par **échange** (`setRole`) : choisir un rôle déjà attribué à un coéquipier
échange les deux rôles. Ainsi, chaque équipe a toujours exactement un Top, un Jungle, un Mid, un ADC et un Support.

## 4. La recherche de champion

La recherche ignore les accents, la casse et la ponctuation. `normalize()` :
1. décompose les caractères accentués (`é` devient `e` + accent, norme Unicode NFD) ;
2. supprime les accents (caractères `̀` à `ͯ`) ;
3. passe en minuscules et garde uniquement lettres et chiffres.

Exemples : « maitre » trouve *Maître Yi*, « kaisa » trouve *Kai'Sa*, « nunu » trouve *Nunu et Willump*.

Chaque champion a une clé de recherche normalisée (nom français + identifiant Riot, donc « monkeyking » trouve aussi *Wukong*), calculée une seule fois au chargement. Le tri des résultats :
1. d'abord les champions dont le nom **commence** par la recherche ;
2. puis ceux qui la **contiennent** ailleurs ;
3. dans chaque groupe, ordre alphabétique français (`localeCompare`).

Navigation clavier : flèches haut/bas (en sautant les champions grisés), Entrée pour valider, Échap pour fermer.

## 5. La liste des champions et les icônes

La page essaie trois sources, de la plus à jour à la plus sûre :

1. **Data Dragon en direct** (`refreshChampionsFromDataDragon`) : lit la dernière version du patch,
   puis la liste des champions en français. Si la réponse a moins de 100 champions, elle est rejetée.
2. **Fichier local** `data/champions.js`, généré par le script Python. Il est chargé par une balise `<script>`
   plutôt que par `fetch`, car les navigateurs bloquent `fetch` sur un fichier ouvert en double-clic (`file://`).
3. **Liste intégrée** (`FALLBACK_CHAMPIONS`), écrite dans le code, qui marche sans rien.

Pour chaque icône, même logique en cascade (`handleIconError`) : d'abord `icons/<id>.png`, puis l'image
Data Dragon, puis, si rien ne charge, les initiales du champion sur une couleur fixe.
Cette couleur vient d'un hachage du nom (`hashHue`) : pour chaque caractère $c$ du nom,
$h \leftarrow (31h + \text{code}(c)) \bmod 360$, et $h$ final est la teinte. Un même champion a donc toujours la même couleur.

## 6. Le script `telecharger_assets.py`

1. Lit la dernière version du patch sur Data Dragon.
2. La compare à la version écrite dans `data/champions.js` : si le patch n'a pas changé, il ne
   télécharge que les icônes manquantes.
3. Écrit `data/champions.js` (`window.CHAMPIONS_DATA = {...}`).
4. Télécharge les icônes en parallèle (8 à la fois, `ThreadPoolExecutor`) et le fond `assets/fond.jpg`.

Ce script ne sert que pour l'usage hors ligne : le site en ligne charge tout depuis Data Dragon.

## 7. Les indicateurs du panneau central

**Indice de loyauté** : il part à 100 % et mesure à quel point tes picks (ceux de ton camp) suivent la prévision du régime.
Pour chaque pick, avec $\Delta$ l'écart entre le score du meilleur champion recommandé et celui du champion choisi,
et $\tau$ = `FORECAST_GAP` (0,02, soit 2 points de win rate) :

$$\ell_i = \begin{cases} 1 & \text{si } \Delta \le \tau \text{ (pick approuvé)} \\ \max\left(0,\; 1 - \dfrac{\Delta - \tau}{2\tau}\right) & \text{sinon} \end{cases}
\qquad \text{loyauté} = \frac{1}{n}\sum_{i=1}^{n} \ell_i$$

Un champion absent du modèle pour ce rôle (écart infini) vaut $\ell_i = 0$. Le titre affiché (« Traître », « Citoyen suspect »,
« Sous surveillance », « Camarade fiable », « Héros de la Faille », « Irréprochable ») dépend des paliers 0, 25, 50, 70, 90 et 100 %.

**Projection officielle** : la probabilité de victoire de l'équipe bleue $p_{\text{bleu}}$. Celle du camp de
l'utilisateur est

$$p_{\text{toi}} = \begin{cases} p_{\text{bleu}} & \text{si tu es côté bleu} \\ 1 - p_{\text{bleu}} & \text{si tu es côté rouge} \end{cases}$$

- si $p_{\text{toi}} < 0{,}5$ : alerte « risque de perte de LP » (bords rouges pulsants) ;
- en fin de draft : verdict « composition validée » si $p_{\text{toi}} \geq 0{,}5$, sinon « composition suspecte ».

Avec le modèle entraîné, $p_{\text{bleu}}$ est recalculée à chaque pick à partir des picks verrouillés et du niveau choisi
(`computeBlueWinProbability`), avec la formule du modèle (voir la dernière partie) et $\theta = 4 \times$ la valeur exportée.
Sans modèle, $p_{\text{bleu}} = 0{,}5$. Pour tester les effets, ouvrir la console du navigateur (F12) :

```js
LPmaxxing.setWinProbability(0.3)   // 30 % pour le côté bleu
LPmaxxing.showVerdict()            // affiche l'écran de verdict
```

## 8. Les effets visuels

| Effet | Fonctionnement |
|-------|----------------|
| Œil de surveillance | `pointermove` calcule le vecteur souris vers centre de l'œil, normalisé, puis décale la pupille de 15 px max en x et 8 px en y. Sans souris depuis 3 s, il regarde au hasard. Clignement toutes les 2,5 à 7 s. |
| Rayons du fond | 12 triangles SVG générés par `drawRays()`, qui tournent d'un tour en 240 s (CSS). |
| Écran de surveillance | Calque fixe : lignes horizontales tous les 3 px, grain (bruit SVG `feTurbulence`) et barre de balayage. |
| Slogans censurés | Chaque slogan censuré a un mot « faux » couvert par une barre noire, puis un mot « corrigé » qui apparaît. Cycle de 9 s, décalé de 2,3 s entre slogans. |
| Tampon « NON APPROUVÉ » | À chaque pick, un message tiré au hasard dans `DISAPPROVAL_MESSAGES`, avec une secousse du slot. Disparaît après 3 s. |

Tous les effets s'arrêtent si l'option « réduire les animations » est activée dans le système (`prefers-reduced-motion`).

## 9. La prévision du régime

Dès que les 10 bans sont posés, une grosse alarme « PRÉVISION EFFECTUÉE » s'affiche (clic ou 4,5 s pour la fermer).
La prévision apparaît ensuite **dans chaque slot de pick**, sous forme d'une bande :

- côté **ton camp** (choisi dans « Ton camp »), « RÉGIME » : les champions que le régime te recommande ;
- côté **adverse**, « PRÉVU » : les 3 champions que l'adversaire a le plus de chances de jouer, avec leur probabilité.

La bande montre aussi la raison principale du premier choix (ex. « Lulu · synergie avec Jinx +4 pt »).
Toutes les raisons s'affichent au survol des icônes.

### Rôles : « Auto » et permutations

Le rôle de chaque slot est soit choisi à la main, soit **Auto** (`null` dans `draftState.roles`). Par défaut, ton camp
est réglé à la main (tu vois les postes de tes alliés) et l'équipe adverse est en Auto : en solo queue, l'ordre de pick
ne dit rien des rôles, et les joueurs peuvent échanger leur ordre de pick.

`inferRoles` note chacune des 120 répartitions possibles $\sigma$ des 5 rôles dans l'équipe :

$$P(\sigma) \propto \prod_{i=1}^{5} L_i(\sigma_i)$$

- rôle choisi à la main : $L_i(r) = 1$ pour ce rôle, 0 sinon ;
- champion verrouillé $c_i$ : $L_i(r) = P(r \mid c_i)$, proportionnelle à la part des équipes qui jouent $c_i$ au rôle $r$ (lissée) ;
- slot encore vide : seul le ban $b_i$ du joueur renseigne, faiblement :

$$L_i(r) = (1 - s_i) + 5\, s_i\, P(r \mid b_i), \qquad
s_i = \underbrace{0{,}45}_{\text{bans dans sa lane}} \times \underbrace{0{,}8}_{\text{confiance}} \times \Big(1 - \min\big(1,\ \tfrac{\text{taux de ban}(b_i)}{0{,}25}\big)\Big)$$

  En solo queue, on bannit souvent un champion de sa propre lane. La confiance de 0,8 tient compte des échanges d'ordre de pick,
  qui cassent le lien entre un ban et un slot. Le dernier facteur annule l'information d'un ban très courant (champion méta ou
  détesté comme Yi ou Teemo, banni par réflexe). Si le modèle mesure la part de bans contre sa propre lane, elle remplace 0,45.

Le rôle affiché d'un pick verrouillé est celui de la répartition la plus probable (« Auto · Mid » dans le sélecteur).
Choisir un rôle à la main reste possible à tout moment (si un adversaire annonce son rôle dans le chat, par exemple).

### Picks adverses : le plus probable, pas le meilleur

`simulateDraft` joue la fin de la draft dans l'ordre officiel (1-2-2-2-2-1). À chaque pick adverse (slot $i$, position $k$
de 0 à 9 dans l'ordre des picks), `enemyPickDistribution` donne une probabilité à chaque couple (champion $c$, rôle $r$) :

$$P(c, r) \propto \pi_i(r)\; p_\ell(c \mid r)\; \exp\!\Big(\kappa_k\, C(c, r) + \kappa_T\, T(c) + \kappa_B\, B_i(c, r)\Big)$$

- $\pi_i(r)$ : loi du rôle de ce joueur, en sommant sur les répartitions compatibles avec les rôles déjà fixés dans son équipe
  et avec les bans des joueurs qui n'ont pas encore pické (`conditionalRolePrior`) ;
- $p_\ell(c \mid r)$ : **popularité** de $c$ au rôle $r$ au niveau $\ell$ (part des équipes qui le jouent) ;
- $C(c, r)$ : counters contre tes picks connus, en points de win rate. $\kappa_k = 12\,(1 + k/9)$ : un point d'avantage
  multiplie la probabilité par $e^{0,12} \approx 1{,}13$ au premier pick et par $e^{0,24} \approx 1{,}27$ au dernier
  (le counter-pick se garde pour la fin) ;
- $T(c)$ : synergies et besoins de la compo avec leurs alliés, $\kappa_T = 8$ ;
- $B_i(c, r)$ : avantage en lane de leur ban $b_i$ sur $c$ (s'il est positif), fois l'informativité du ban, $\kappa_B = 10$.
  Un joueur qui bannit Darius joue probablement un champion que Darius bat.

Le pick prévu est le couple le plus probable. Les 12 couples les plus probables sont gardés pour les recommandations.
Les coefficients $\kappa$ sont réglés à la main (`ENEMY_COUNTER_PER_POINT`, `ENEMY_TEAM_PER_POINT`, `ENEMY_BAN_PER_POINT`) :
l'API ne donne pas l'ordre des picks, ils pourront être calibrés sur de vraies champ selects (projet d'overlay).

Dans la simulation, les slots encore vides de **ton camp** reçoivent le meilleur champion pour toi (le plan du régime).

### Score d'un champion pour ton camp

Pour un candidat $c$ au rôle $r$ (le rôle du slot, ou chaque rôle libre si le slot est en Auto) :

$$s(c, r) = s_{c,r} + \sum_{a} \gamma_{c,a} + \kappa(c) + \sum_{e\ \text{verrouillés}} m(c, r;\, e, r_e) + \sum_{j\ \text{prévus}}\ \sum_{(e,\, r_e)} q_j(e, r_e)\, m(c, r;\, e, r_e)$$

- $s_{c,r}$ : score de base (win rate estimé à draft neutre, à ton niveau) ; $\gamma_{c,a}$ : synergie avec un allié verrouillé ;
- $m(c, r; e, r_e)$ : avantage de $c$ face à $e$, qui dépend des rôles. Modèle : counter global + counter de lane si les deux sont
  dans la même lane (top, jungle, mid, ou le 2 contre 2 du bot), plus les mêmes effets au niveau des archétypes.
  Démo : règles d'archétypes pondérées par 1 (même rôle), 0,8 (même lane du bot), 0,5 (avec un jungler), 0,3 (autres lanes) ;
- dernier terme : **espérance** des counters contre les picks adverses inconnus. Si le joueur $j$ picke avant toi,
  $q_j = p_j$, sa distribution prévue. S'il picke **après** toi, il peut te counter : sa distribution est déformée vers les
  champions qui te battent,

$$q_j(e) = M_j\, \frac{p_j(e)\, e^{-\kappa_j\, m(c, r;\, e, r_e)}}{\sum_{e'} p_j(e')\, e^{-\kappa_j\, m(c, r;\, e', r_{e'})}}$$

  avec $M_j$ la probabilité totale des 12 couples gardés. L'écart avec la version sans réaction est affiché comme
  « risque de counter-pick » : c'est le prix d'un pick facile à contrer en blind ;
- $\kappa(c)$ : besoins de la composition, à partir de 2 alliés connus. Démo :

| Situation de l'équipe | Effet sur un candidat |
|-----------------------|-----------------------|
| aucun tank | +2 pts si le candidat est tank (« il manque une frontline ») |
| aucun engage | +1,5 pt si le candidat a de l'engage |
| aucune source de dégâts magiques | +2 pts si le candidat fait des dégâts magiques |
| aucune source de dégâts physiques | +2 pts si le candidat fait des dégâts physiques |
| déjà 3 sources du même type de dégâts | −1,5 pt pour un candidat du même type |

  Avec le modèle : si le candidat corrige un défaut (sans frontline, sans engage, peu de dégâts magiques, peu de dégâts physiques),
  il gagne l'effet appris de ce défaut, multiplié par $(\text{alliés} + 1)/5$ (les alliés suivants pourraient aussi le corriger).

On retire les champions bannis et ceux déjà pris, on trie par score décroissant, et le régime recommande les champions
dont le score est au plus $\tau = 0{,}02$ (`FORECAST_GAP`) sous le meilleur, avec **au moins 1** et **au plus 3** champions.

Tout est recalculé à chaque changement (pick, ban, rôle, camp, niveau) : une bande dont la liste change passe sur « RECALCULÉ »,
et un point rouge marque les champions dont le score a été modifié par le contexte.

### Tampon et résultat d'un pick

`evaluatePick` refait la prévision **comme si le slot était encore vide**, c'est-à-dire la prévision que tu avais sous les yeux au moment de choisir :

$$\text{tampon} = \begin{cases} \text{APPROUVÉ} & \text{si } s(c) \ge \max s - \tau \text{ (le régime en affiche au plus 3)} \\ \text{NON APPROUVÉ} & \text{sinon (avec les champions attendus)} \end{cases}$$

Le tampon ne s'applique qu'à ton camp. Pour un pick adverse, `evaluateEnemyPick` indique « PRÉVU » si le champion faisait partie
des 3 plus probables, « IMPRÉVU » sinon (avec les champions attendus et leur probabilité). En solo queue, deviner le champion exact
est difficile : avec 5 rôles possibles et des dizaines de champions par rôle, une probabilité de 10 à 20 % est déjà une bonne prévision.

### Plan de jeu

Le panneau « Plan de jeu » additionne le **scaling** des champions de chaque équipe (picks verrouillés et prévus), en points
de win rate par tranche de 10 minutes : au-delà de +1 pt, l'équipe est « scaling », en dessous de −1 pt « early game ».
Le conseil vient de l'écart entre les deux équipes (jouer safe ou finir tôt).

C'est une **description**, qui ne change pas les recommandations : dans le modèle, un effet linéaire de la durée s'annule
en moyenne sur toutes les durées de game. Savoir si une compo au plan cohérent gagne plus souvent est une question à tester sur les données.

### Données de démonstration (tant que le modèle n'est pas entraîné)

Sans `data/modele.js`, la page utilise des heuristiques écrites à la main, signalées dans la colonne centrale.
**Elles ne viennent d'aucune game** et servent seulement à faire tourner l'interface :

- `DEMO_POOLS` : 14 à 16 champions par rôle, avec un score de base qui baisse de 0,3 pt par rang,
  et une popularité proportionnelle à $1/(\text{rang} + 4)$ ;
- `DEMO_PROFILES` : type de dégâts et archétypes de chaque champion (tank, engage, bruiser, duelist, diver,
  assassin, mage, poke, catcher, enchanter, marksman, hypercarry) ;
- `ARCHETYPE_MATCHUPS` et `ARCHETYPE_SYNERGIES` : règles générales entre archétypes
  (ex. assassin fort contre hypercarry, enchanter en synergie avec hypercarry) ;
- `DEMO_COUNTERS` et `DEMO_SYNERGIES` : quelques relations précises entre champions, ajoutées aux règles d'archétypes ;
- `DEMO_BAN_RATES` : les champions bannis par réflexe (Yi, Teemo, Yasuo...) ; `DEMO_SCALING` : scaling approximatif.

### Format du modèle entraîné

`data/modele.js`, écrit par `notebooks/2_modele.ipynb` (toutes les valeurs sont en points de win rate : $0{,}01 = 1$ pt) :

```js
window.MODELE_DRAFT = {
  version: 2, patch: "16.24", plateforme: "euw1", games: 24000,
  levelOrder: ["Tous niveaux", "Fer", "Bronze", /* ... */ "Master+"],
  levels: {
    "Or": {
      games: 3000,
      intercept: 0.06,                                     // α du niveau (avantage du côté bleu, en logit)
      scores:    { Top: { Garen: 0.524, /* ... */ }, Jungle: {}, Mid: {}, ADC: {}, Support: {} },  // 0,5 + β/4
      pickRates: { Top: { Garen: 0.081, /* ... */ }, /* ... */ },   // part des équipes qui le jouent à ce rôle
      banRates:  { Zed: 0.21, /* ... */ }                            // part des équipes qui le bannissent
    }
    /* ... un bloc par niveau */
  },
  synergies:    { Jinx: { Lulu: 0.012 } },      // γ/4, tous niveaux
  counters:     { Fiora: { Malphite: -0.008 } },// δ/4 : avantage du premier sur le second (le second gagne l'opposé)
  laneCounters: { Fiora: { Malphite: -0.004 } },// λ/4 : en plus, quand ils sont dans la même lane
  archetypes: { counters: { assassin: { enchanter: 0.006 } }, laneCounters: {}, synergies: {} },
  composition: { sansFrontline: -0.014, sansEngage: -0.002, peuDeMagique: -0.005, peuDePhysique: 0.002 },
  scaling: { Jinx: 0.012 },                     // points de win rate par tranche de 10 min de game
  dureeMoyenne: 29.9,
  banSignal: { lie: false, partPropreLane: null },
  profiles: { Aatrox: "ad bruiser" },           // dégâts (ad, ap, mixed, none) + archétypes
  evaluation: { auc: 0.56, logLoss: 0.684, logLossReference: 0.692, gamesTest: 4800 }
};
```

Quand ce fichier est présent, les heuristiques de démonstration ne servent plus. Les profils du modèle passent avant
`DEMO_PROFILES`, car ce sont eux qui ont servi à apprendre les effets d'archétypes. Un ancien modèle (sans `pickRates`,
`laneCounters`, `archetypes`...) fonctionne encore : les parties manquantes valent 0 et la popularité devient uniforme.

---

# Le modèle (notebooks)

## 1. Collecte : `1_collecte.ipynb`

- **Joueurs** : pour chaque niveau, des pages du classement solo/duo (`league-v4`, divisions I à IV dans un ordre aléatoire),
  et les ligues entières pour Master, Grandmaster et Challenger (regroupés en « Master+ »).
- **Games** : pour chaque joueur, ses games classées des 14 derniers jours (`match-v5`, file 420), 4 au maximum par joueur
  pour varier. Une game est gardée si elle est du bon patch, dure au moins 5 minutes et a un joueur par rôle dans chaque équipe.
- **Contenu d'une game** : champions par rôle, bans, vainqueur, durée, et pour chaque joueur ses dégâts physiques, magiques et
  bruts aux champions, ses dégâts subis et atténués, son temps de contrôle et ses soins/boucliers (ces stats ne sont enregistrées
  que pour les games collectées avec la version actuelle du notebook ; les anciennes lignes restent utilisables).
- **Niveau d'une game** : celui du joueur par lequel on l'a trouvée (le matchmaking réunit des joueurs de niveau proche).
- **Débit** : une clé de développement autorise 20 requêtes par seconde et 100 toutes les 2 minutes, par hôte ;
  le limiteur attend juste ce qu'il faut. Environ 3 000 games par heure.
- **Reprise** : chaque game est écrite dès qu'elle est lue (`donnees/games.jsonl`), comme les identifiants déjà vus et les joueurs déjà utilisés.

## 2. Modèle : `2_modele.ipynb`

**Profils des champions.** Les archétypes viennent des classes officielles de Riot (Vanguard, Warden, Juggernaut, Diver,
Skirmisher, Assassin, Burst, Battlemage, Artillery, Marksman, Enchanter, Catcher), lues sur le CDN communautaire
[Meraki Analytics](https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/champions.json) et traduites en archétypes
de l'interface (Data Dragon en secours). Le type de dégâts (AD, AP, mixte, aucun) est mesuré sur les games quand elles contiennent
les stats des joueurs, et un champion qui encaisse au moins 1,35 fois la moyenne de son équipe devient « tank ».

**Modèle de victoire.** Pour une game du niveau $\ell$, avec $B$ l'équipe bleue et $R$ l'équipe rouge :

$$\begin{aligned}
\text{logit}\, P(\text{victoire bleue}) = \alpha
&+ \sum_{(c,r) \in B} \beta_{c,r}(\ell) - \sum_{(c,r) \in R} \beta_{c,r}(\ell)
+ \sum_{\{a,b\} \subset B} \big(\gamma_{a,b} + \Gamma_{a,b}\big) - \sum_{\{a,b\} \subset R} \big(\gamma_{a,b} + \Gamma_{a,b}\big) \\
&+ \sum_{c \in B,\ e \in R} \big(\delta_{c,e} + D_{c,e}\big) + \sum_{\text{duels de lane}} \big(\lambda_{c,e} + L_{c,e}\big)
+ \sum_k \kappa_k \big(x_k(B) - x_k(R)\big)
\end{aligned}$$

- $\alpha$ : avantage du côté bleu ; $\gamma_{a,b}$ : synergie entre deux alliés ; $\delta_{c,e} = -\delta_{e,c}$ : avantage de $c$ face à $e$ ;
- $\lambda_{c,e}$ : avantage **supplémentaire** quand $c$ et $e$ sont dans la même lane (top, jungle, mid, ou le 2 contre 2 du bot) ;
- $\Gamma$, $D$, $L$ : les mêmes effets au niveau des archétypes, par exemple
  $D_{c,e} = \frac{1}{|T_c|\,|T_e|} \sum_{t \in T_c,\ u \in T_e} \theta^{D}_{t,u}$ avec $T_c$ les archétypes de $c$.
  Une centaine d'effets seulement, estimés sur toutes les games : ils donnent une valeur aux paires trop rares pour avoir leur propre $\delta$ ;
- $x_k \in \{0, 1\}$ : défauts de composition (aucune frontline, aucun engage, moins d'une source de dégâts magiques,
  moins de 1,5 source de dégâts physiques), $\kappa_k$ leur effet ;
- $\beta_{c,r}(\ell) = \beta_{c,r} + \eta_{c,r}\, z_\ell + \Delta^{(\ell)}_{c,r}$ : force du champion $c$ au rôle $r$ au niveau $\ell$, avec
  - $\eta_{c,r}$ la **tendance d'elo** ($z_\ell$ : rang du niveau, de Fer à Master+, centré-réduit), estimée sur toutes les games ;
  - $\Delta^{(\ell)}_{c,r}$ un écart libre propre au niveau, estimé ensuite avec le reste du modèle en *offset*.

**Estimation** : régression logistique pénalisée (ridge), écrite avec `scipy` pour donner une pénalité par groupe
de variables ($\lambda_\beta$, $\lambda_\eta$, $\lambda_{\text{paires}}$, $\lambda_{\text{arch}}$, puis $\lambda_\Delta$) :

$$\min_\theta\; -\frac{1}{n}\sum_{i=1}^{n}\Big[y_i \log p_i + (1-y_i)\log(1-p_i)\Big] + \frac{1}{2}\sum_j \lambda_j\, \theta_j^2$$

La pénalité ramène vers 0 (donc vers 50 %) les effets mesurés sur peu de games. Les pénalités sont choisies par
**validation croisée à 5 plis** sur 80 % des games ; les 20 % restants donnent la note finale (log-loss et AUC),
comparée à une référence qui prédit toujours le win rate moyen du côté bleu.

**Scaling.** Un second modèle garde le logit du premier en *offset* et ajoute, pour chaque champion assez joué,
un effet de la durée $d = (\text{durée} - \overline{\text{durée}})/10$ min :

$$\text{logit}\, P = \text{logit du modèle} + \alpha_d\, d + \sum_{c \in B} \sigma_c\, d - \sum_{c \in R} \sigma_c\, d$$

$\sigma_c / 4$ est exporté en points de win rate par tranche de 10 minutes. La durée n'est pas connue pendant la draft
(et dépend en partie de qui domine la game) : c'est une description du plan de jeu, pas une cause.

**Bans.** Si l'API range les bans dans l'ordre des joueurs, le champion banni en position $k$ doit être du rôle du joueur $k$
plus souvent qu'une fois sur 5. Le notebook le teste et, si c'est le cas, estime la part $s$ des bans contre sa propre lane
($P = s\,\bar q + (1-s)/5$, avec $\bar q$ la part moyenne du rôle principal des champions bannis). Sinon l'interface garde 0,45.

**Popularité.** Pour chaque niveau, la part des équipes qui jouent chaque champion à chaque rôle et la part des équipes
qui le bannissent. C'est ce qui permet de prévoir le pick adverse **le plus probable** à ton niveau.

**À quoi s'attendre** : une draft n'explique qu'une petite partie du résultat (le niveau des joueurs compte bien plus) :
un AUC de 0,52 à 0,58 est normal. Avec quelques milliers de games, les synergies et counters restent petits
(la pénalité les écrase tant qu'ils ne sont pas solides) ; les différences entre niveaux viennent surtout des tendances d'elo.

**Vérification** : la chaîne complète (collecte puis modèle) a été testée sur une fausse API contenant des effets connus
(un champion fort en bas niveau et faible en haut niveau, une synergie, un counter de lane, un counter d'archétype,
une pénalité sans tank, un champion de scaling, des bans liés aux joueurs) : le modèle les retrouve avec le bon signe,
en tête de ses classements.

**Export** : $s_{c,r} = 0{,}5 + \beta_{c,r}(\ell)/4$ par niveau et tous les autres effets divisés par 4 (autour de 50 %,
$\partial p / \partial\,\text{logit} = 1/4$, donc $\theta/4$ est l'effet en points de win rate). Un champion n'est proposé à un niveau
que s'il y a été joué au moins 30 fois à ce rôle (sinon son score serait surtout du bruit : avec $n$ games, l'erreur type
d'un win rate est d'environ $0{,}5/\sqrt{n}$, soit 9 points pour 30 games).
