"""
Télécharge depuis Data Dragon (Riot) ce dont l'interface a besoin pour marcher hors ligne :
  - data/champions.js : liste des champions (noms en français, tags) et version du patch
  - icons/<id>.png    : l'icône de chaque champion
  - assets/fond.jpg   : la splash art utilisée en fond de page

Usage, depuis la racine du projet :
    python scripts/telecharger_assets.py

Uniquement la bibliothèque standard de Python, rien à installer.
Les icônes ne sont retéléchargées que si le patch a changé ou si une icône manque.
"""

import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DDRAGON_URL = "https://ddragon.leagueoflegends.com"
LANGUE = "fr_FR"
CHAMPION_DU_FOND = "Swain"  # n'importe quel identifiant Data Dragon : "Jinx", "MonkeyKing", ...
NOMBRE_DE_TELECHARGEMENTS_EN_PARALLELE = 8
DELAI_MAXIMUM_EN_SECONDES = 30

DOSSIER_PROJET = Path(__file__).resolve().parent.parent
DOSSIER_ICONES = DOSSIER_PROJET / "icons"
DOSSIER_ASSETS = DOSSIER_PROJET / "assets"
FICHIER_CHAMPIONS_JS = DOSSIER_PROJET / "data" / "champions.js"
PREFIXE_JS = "window.CHAMPIONS_DATA = "


def lire_json(url):
    with urllib.request.urlopen(url, timeout=DELAI_MAXIMUM_EN_SECONDES) as reponse:
        return json.load(reponse)


def telecharger_fichier(url, chemin_destination):
    with urllib.request.urlopen(url, timeout=DELAI_MAXIMUM_EN_SECONDES) as reponse:
        contenu = reponse.read()
    chemin_destination.write_bytes(contenu)


def lire_version_installee():
    """Version du patch inscrite dans data/champions.js, ou None si le fichier est absent ou illisible."""
    if not FICHIER_CHAMPIONS_JS.exists():
        return None
    try:
        texte = FICHIER_CHAMPIONS_JS.read_text(encoding="utf-8").strip()
        texte_json = texte.removeprefix(PREFIXE_JS).rstrip(";")
        return json.loads(texte_json).get("version")
    except (ValueError, AttributeError):
        return None


def recuperer_liste_champions(version):
    url_champions = f"{DDRAGON_URL}/cdn/{version}/data/{LANGUE}/champion.json"
    donnees_par_champion = lire_json(url_champions)["data"]
    liste_champions = [
        {"id": champion["id"], "name": champion["name"], "tags": champion.get("tags", [])}
        for champion in donnees_par_champion.values()
    ]
    return sorted(liste_champions, key=lambda champion: champion["name"])


def telecharger_icones(version, identifiants_a_telecharger):
    """Télécharge les icônes en parallèle et renvoie la liste des erreurs rencontrées."""

    def telecharger_une_icone(identifiant_champion):
        url_icone = f"{DDRAGON_URL}/cdn/{version}/img/champion/{identifiant_champion}.png"
        try:
            telecharger_fichier(url_icone, DOSSIER_ICONES / f"{identifiant_champion}.png")
            return None
        except Exception as erreur:
            return f"{identifiant_champion} : {erreur}"

    with ThreadPoolExecutor(max_workers=NOMBRE_DE_TELECHARGEMENTS_EN_PARALLELE) as executeur:
        resultats = executeur.map(telecharger_une_icone, identifiants_a_telecharger)
        return [erreur for erreur in resultats if erreur]


def ecrire_champions_js(version, liste_champions):
    FICHIER_CHAMPIONS_JS.parent.mkdir(parents=True, exist_ok=True)
    donnees = {"version": version, "champions": liste_champions}
    contenu = PREFIXE_JS + json.dumps(donnees, ensure_ascii=False, indent=1) + ";\n"
    FICHIER_CHAMPIONS_JS.write_text(contenu, encoding="utf-8")


def main():
    derniere_version = lire_json(f"{DDRAGON_URL}/api/versions.json")[0]
    version_installee = lire_version_installee()
    patch_a_change = version_installee != derniere_version
    print(f"Version Data Dragon : {derniere_version} (installée : {version_installee or 'aucune'})")

    liste_champions = recuperer_liste_champions(derniere_version)
    print(f"{len(liste_champions)} champions dans la liste")

    DOSSIER_ICONES.mkdir(exist_ok=True)
    identifiants_a_telecharger = [
        champion["id"]
        for champion in liste_champions
        if patch_a_change or not (DOSSIER_ICONES / f"{champion['id']}.png").exists()
    ]
    erreurs = telecharger_icones(derniere_version, identifiants_a_telecharger)
    print(f"{len(identifiants_a_telecharger) - len(erreurs)} icônes téléchargées")

    DOSSIER_ASSETS.mkdir(exist_ok=True)
    url_fond = f"{DDRAGON_URL}/cdn/img/champion/splash/{CHAMPION_DU_FOND}_0.jpg"
    try:
        telecharger_fichier(url_fond, DOSSIER_ASSETS / "fond.jpg")
        print(f"Fond téléchargé : {CHAMPION_DU_FOND}")
    except Exception as erreur:
        erreurs.append(f"fond ({CHAMPION_DU_FOND}) : {erreur}")

    ecrire_champions_js(derniere_version, liste_champions)
    print(f"Liste écrite dans {FICHIER_CHAMPIONS_JS.relative_to(DOSSIER_PROJET)}")

    if erreurs:
        print(f"\n{len(erreurs)} échec(s), la page utilisera Data Dragon en ligne pour ceux-là :")
        for erreur in erreurs:
            print(f"  - {erreur}")


if __name__ == "__main__":
    main()
