"""Construit LPmaxxing.exe (un seul fichier, avec Python et l'interface embarqués).

Sur Windows, depuis la racine du dépôt :
    pip install -r application/requirements.txt
    python application/construire.py
Résultat : dist/LPmaxxing.exe. Le même script tourne dans GitHub Actions (.github/workflows/application.yml).
Sur Linux ou macOS, il produit un exécutable pour ce système (pratique pour tester, pas pour distribuer).
"""

import shutil
import sys
from pathlib import Path

import PyInstaller.__main__

RACINE = Path(__file__).resolve().parent.parent
DOSSIER_APPLICATION = RACINE / "application"
DOSSIER_CONSTRUCTION = RACINE / "build" / "application"
DOSSIER_SITE = DOSSIER_CONSTRUCTION / "site"
FICHIERS_INTERFACE = ["index.html", "draft.html", "dossier.js", "fenetre.js", "oeil.js", "oeil.png", "logo.png", "favicon.png"]
FICHIERS_DONNEES_OPTIONNELS = ["data/modele.js", "data/champions.js"]


def preparer_le_site():
    if DOSSIER_SITE.exists():
        shutil.rmtree(DOSSIER_SITE)
    (DOSSIER_SITE / "data").mkdir(parents=True)
    for nom in FICHIERS_INTERFACE:
        shutil.copy2(RACINE / nom, DOSSIER_SITE / nom)
    for nom in FICHIERS_DONNEES_OPTIONNELS:
        if (RACINE / nom).exists():
            shutil.copy2(RACINE / nom, DOSSIER_SITE / nom)
            print(f"embarqué : {nom}")
        else:
            print(f"absent (l'interface s'en passe) : {nom}")


def main():
    preparer_le_site()
    separateur = ";" if sys.platform.startswith("win") else ":"
    PyInstaller.__main__.run([
        str(DOSSIER_APPLICATION / "lpmaxxing_app.py"),
        "--name", "LPmaxxing",
        "--onefile",
        "--noconsole",                                 # pas de fenêtre noire : l'interface a sa propre fenêtre
        "--icon", str(DOSSIER_APPLICATION / "icone.ico"),
        "--add-data", f"{DOSSIER_SITE}{separateur}site",
        "--paths", str(DOSSIER_APPLICATION),
        "--distpath", str(RACINE / "dist"),
        "--workpath", str(DOSSIER_CONSTRUCTION / "pyinstaller"),
        "--specpath", str(DOSSIER_CONSTRUCTION),
        "--noconfirm",
        "--clean",
    ])


if __name__ == "__main__":
    main()
