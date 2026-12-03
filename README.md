<img src="logo.png" alt="LPmaxxing" width="120">

# LPmaxxing

Interface de draft classée League of Legends (10 bans simultanés, puis picks en 1-2-2-2-2-1).
Une seule page HTML statique : rien à lancer pour l'utiliser. Objectif : +25 LP. Plan B : +25 LP.

## Structure

```
index.html                       l'interface
logo.png                         le logo (favicon.png : l'icône de l'onglet)
scripts/telecharger_assets.py    télécharge la liste des champions, les icônes et le fond (Data Dragon)
.github/workflows/deploiement.yml   déploiement automatique sur GitHub Pages
icons/, assets/, data/           générés par le script (non versionnés)
```

## Utilisation en local

- Avec internet : double-clic sur `index.html`. La liste, les icônes et le fond viennent de Data Dragon.
- Hors ligne : lancer une fois par patch `python scripts/telecharger_assets.py` depuis la racine du projet,
  puis ouvrir `index.html`. Python 3.9 ou plus, aucune bibliothèque à installer.

## Déploiement sur GitHub Pages

1. Créer un dépôt sur GitHub et y pousser ce dossier (branche `main`).
2. Dans le dépôt : Settings > Pages > Build and deployment > Source : **GitHub Actions**.
3. Le workflow se lance à chaque push. Le site est ensuite à l'adresse
   `https://<ton-pseudo>.github.io/<nom-du-depot>/`.

Le workflow tourne aussi chaque jeudi matin pour récupérer les icônes du nouveau patch,
et peut être relancé à la main depuis l'onglet Actions (Run workflow).

## Changer l'image de fond

Modifier `CHAMPION_DU_FOND` dans `scripts/telecharger_assets.py` (identifiant Data Dragon : `Jinx`, `MonkeyKing`...),
et `BACKGROUND_SPLASH_URL` dans `index.html` pour le cas où le fond local est absent.
