<img src="logo.png" alt="LPmaxxing" width="420">

# LPmaxxing

Interface de draft classée League of Legends : 10 bans simultanés, puis 10 picks dans l'ordre 1-2-2-2-2-1.
Une seule page HTML statique, rien à lancer pour l'utiliser. Objectif : +25 LP. Toute autre issue sera effacée des archives.

## Structure

```
index.html                          l'interface (HTML + CSS + JavaScript, un seul fichier)
logo.png, favicon.png               le logo et l'icône de l'onglet
scripts/telecharger_assets.py       télécharge la liste des champions, les icônes et le fond (Data Dragon)
icons/, assets/, data/              générés par le script, pour l'usage hors ligne (non versionnés)
.nojekyll                           indique à GitHub Pages de publier les fichiers tels quels
```

## Utilisation en local

- Avec internet : double-clic sur `index.html`. La liste, les icônes et le fond viennent de Data Dragon.
- Hors ligne : lancer une fois par patch `python scripts/telecharger_assets.py` depuis la racine du projet,
  puis ouvrir `index.html`. Python 3.9 ou plus, aucune bibliothèque à installer.

## Déploiement sur GitHub Pages

Aucun workflow : GitHub Pages publie directement la branche `main`.

1. Dans le dépôt : Settings > Pages > Build and deployment > Source : **Deploy from a branch**.
2. Branch : `main`, dossier `/ (root)`, puis Save.
3. Chaque `git push` met le site à jour en une minute environ, à l'adresse
   `https://<ton-pseudo>.github.io/<nom-du-depot>/`.

En ligne, la liste des champions, les icônes et le fond viennent directement de Data Dragon,
donc le site suit les nouveaux patchs sans rien faire.

---

# Comment ça marche

Toute la logique est dans le `<script>` de `index.html`. Il n'y a pas de serveur : la page garde l'état
de la draft en mémoire, le redessine à chaque changement et le sauvegarde dans le navigateur.

## 1. L'état de la draft

Toute la draft tient dans un seul objet, `draftState` :

```js
{
  bans:  { blue: [5 champions ou null], red: [5 champions ou null] },
  picks: { blue: [5 champions ou null], red: [5 champions ou null] },
  roles: { blue: ['Top', 'Jungle', ...], red: [...] }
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

$$\ell_i = \begin{cases} 1 & \text{si le champion fait partie des recommandés} \\ \max\left(0,\; 1 - \dfrac{\Delta - \tau}{2\tau}\right) & \text{sinon} \end{cases}
\qquad \text{loyauté} = \frac{1}{n}\sum_{i=1}^{n} \ell_i$$

Un champion absent du modèle pour ce rôle (écart infini) vaut $\ell_i = 0$. Le titre affiché (« Traître », « Citoyen suspect »,
« Sous surveillance », « Camarade fiable », « Héros de la Faille », « Irréprochable ») dépend des paliers 0, 25, 50, 70, 90 et 100 %.

**Projection officielle** : la probabilité de victoire de l'équipe bleue $p_{\text{bleu}}$. Celle du camp de
l'utilisateur est

$$p_{\text{toi}} = \begin{cases} p_{\text{bleu}} & \text{si tu es côté bleu} \\ 1 - p_{\text{bleu}} & \text{si tu es côté rouge} \end{cases}$$

- si $p_{\text{toi}} < 0{,}5$ : alerte « risque de perte de LP » (bords rouges pulsants) ;
- en fin de draft : verdict « composition validée » si $p_{\text{toi}} \geq 0{,}5$, sinon « composition suspecte ».

Tant que le modèle n'est pas branché, $p_{\text{bleu}} = 0{,}5$. Pour tester, ouvrir la console du navigateur (F12) :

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
- côté **adverse**, « PRÉVU » : les champions que l'adversaire devrait jouer s'il fait une bonne compo.

La bande affiche 1 à 3 champions (le premier est encadré), plus la raison principale du premier choix
(ex. « Lulu · synergie avec Jinx +4 pt »). Toutes les raisons s'affichent au survol des icônes.

### Hypothèse : les deux équipes jouent bien

`simulateDraft` joue la fin de la draft dans l'ordre officiel (1-2-2-2-2-1) : à chaque slot encore vide,
l'équipe concernée prend le champion disponible au meilleur score, compte tenu de tout ce qui est déjà connu
(picks verrouillés et picks prévus avant lui). On obtient ainsi les **picks adverses prévus**.

Les bans comptent donc deux fois : un champion banni ne peut être ni recommandé ni prévu chez l'adversaire,
ce qui change ce que l'adversaire jouera et donc ce que le régime te recommande en réponse.

### Score d'un champion pour un slot

Pour un slot de rôle $r$, le score d'un champion $c$ est :

$$s(c) = s_{c,r} + \sum_{a \,\in\, \text{alliés verrouillés}} \gamma_{c,a} + \sum_{e \,\in\, \text{ennemis verrouillés}} \delta_{c,e} + w \sum_{\hat e \,\in\, \text{ennemis prévus}} \delta_{c,\hat e} + \kappa(c)$$

- $s_{c,r}$ : score de base du champion à ce rôle ;
- $\gamma_{c,a}$ : synergie avec l'allié $a$ (en points de win rate, $0{,}03 = +3$ pts), plafonnée à $\pm 0{,}04$ ;
- $\delta_{c,e}$ : avantage de $c$ face à $e$, antisymétrique ($\delta_{e,c} = -\delta_{c,e}$), plafonné à $\pm 0{,}04$ ;
- $w = 0{,}6$ (`PREDICTED_ENEMY_WEIGHT`) : un pick adverse prévu est incertain, il compte moins qu'un pick verrouillé ;
- $\kappa(c)$ : besoins de la composition, à partir de 2 alliés connus :

| Situation de l'équipe | Effet sur un candidat |
|-----------------------|-----------------------|
| aucun tank | +2 pts si le candidat est tank (« il manque une frontline ») |
| aucun engage | +1,5 pt si le candidat a de l'engage |
| aucune source de dégâts magiques | +2 pts si le candidat fait des dégâts magiques |
| aucune source de dégâts physiques | +2 pts si le candidat fait des dégâts physiques |
| déjà 3 sources du même type de dégâts | −1,5 pt pour un candidat du même type |

On retire les champions bannis et ceux déjà pris, on trie par score décroissant, et le régime recommande les champions
dont le score est au plus $\tau = 0{,}02$ (`FORECAST_GAP`) sous le meilleur, avec **au moins 1** et **au plus 3** champions.

Tout est recalculé à chaque changement (pick, ban, rôle, camp) : une bande dont la liste change passe sur « RECALCULÉ »,
et un point rouge marque les champions dont le score a été modifié par le contexte.

### Tampon et résultat d'un pick

`evaluatePick` refait la prévision **comme si le slot était encore vide**, c'est-à-dire la prévision que tu avais sous les yeux au moment de choisir :

$$\text{tampon} = \begin{cases} \text{APPROUVÉ} & \text{si } c \text{ est parmi les recommandés} \\ \text{NON APPROUVÉ} & \text{sinon (avec les champions attendus)} \end{cases}$$

Le tampon ne s'applique qu'à ton camp. Pour un pick adverse, la bande indique « PRÉVU » (le régime l'avait vu venir)
ou « IMPRÉVU » (avec les champions attendus).

### Données de démonstration (tant que le modèle n'est pas entraîné)

Sans `data/modele.js`, la page utilise des heuristiques écrites à la main, signalées dans la colonne centrale.
**Elles ne viennent d'aucune game** et servent seulement à faire tourner l'interface :

- `DEMO_POOLS` : 14 à 16 champions par rôle, avec un score de base qui baisse de 0,3 pt par rang ;
- `DEMO_PROFILES` : type de dégâts et archétypes de chaque champion (tank, engage, bruiser, duelist, diver,
  assassin, mage, poke, catcher, enchanter, marksman, hypercarry) ;
- `ARCHETYPE_MATCHUPS` et `ARCHETYPE_SYNERGIES` : règles générales entre archétypes
  (ex. assassin fort contre hypercarry, enchanter en synergie avec hypercarry) ;
- `DEMO_COUNTERS` et `DEMO_SYNERGIES` : quelques relations précises entre champions, ajoutées aux règles d'archétypes.

$\delta_{c,e}$ et $\gamma_{c,a}$ sont la somme des règles sur toutes les paires d'archétypes des deux champions,
plus la relation précise si elle existe.

### Format du modèle entraîné

`data/modele.js`, produit par le notebook de collecte (voir plus bas) :

```js
window.MODELE_DRAFT = {
  patch: "16.x",
  scores: {
    Top:     { Aatrox: 0.53, Camille: 0.52 /* ... un score par champion */ },
    Jungle:  { /* ... */ },
    Mid:     { /* ... */ },
    ADC:     { /* ... */ },
    Support: { /* ... */ }
  },
  synergies: { Lulu: { Jinx: 0.03 } },    // facultatif : bonus quand les deux sont alliés
  counters:  { Fiora: { Garen: 0.02 } },  // facultatif : avantage de Fiora face à Garen (Garen perd autant)
  profiles:  { Aatrox: "ad bruiser" }     // facultatif : dégâts + archétypes, pour les règles de composition
};
```

Quand ce fichier est présent, les heuristiques de démonstration ne sont plus utilisées
(sauf les profils, pour les champions que le modèle ne décrit pas).

---

# À venir : le modèle de recommandation

L'interface est prête à recevoir un modèle : il suffira d'appeler `LPmaxxing.setWinProbability(p)` à chaque changement de draft.

## Données

Un notebook Python collectera des games classées high elo du patch en cours via l'API Riot
(league-v4 pour les joueurs, match-v5 pour les games), puis exportera les statistiques dans un fichier `data/modele.js`,
chargé par la page comme `data/champions.js`. La clé API ne sera jamais mise dans le code de la page.

## Modèle prévu : régression logistique additive

Pour une draft où l'équipe $A$ joue les champions $(c_1, \dots, c_5)$ aux rôles $(r_1, \dots, r_5)$ contre l'équipe $B$ :

$$\text{logit}\, P(\text{victoire}_A) = \sum_{i \in A} \beta_{c_i, r_i} - \sum_{j \in B} \beta_{c_j, r_j} + \sum_{i \in A,\, j \in B} \delta_{c_i, c_j} + \sum_{i < i' \in A} \gamma_{c_i, c_{i'}} - \sum_{j < j' \in B} \gamma_{c_j, c_{j'}}$$

- $\beta_{c,r}$ : force du champion $c$ au rôle $r$ ;
- $\delta_{c,e}$ : avantage de $c$ face à l'ennemi $e$ (counter) ;
- $\gamma_{c,c'}$ : synergie entre deux alliés.

Avec peu de games par paire de champions, les coefficients sont pénalisés (ridge) pour éviter le surapprentissage.
Pour les taux bruts, on utilise un lissage vers la moyenne :

$$\hat p = \frac{w + m\, p_0}{n + m}$$

avec $w$ victoires sur $n$ games, $p_0$ le taux moyen et $m$ la force du lissage.

## Recommandations prévues

- **Score de ban** d'un champion $c$, avec $\pi_c$ sa fréquence de pick :
  $$\text{ban}(c) = \pi_c \times \max(0, -\delta_{c})$$
- **Score de blind pick** (champion sûr même sans connaître l'adversaire) :
  $$\text{blind}(c) = \sum_e \pi_e\, \delta_{c,e}$$
- **Counter pick** : le champion qui maximise la probabilité de victoire une fois la draft adverse connue.

Évaluation : log-loss et AUC sur des games mises de côté.
