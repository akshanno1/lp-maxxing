"""LPmaxxing, application locale (Windows) : la draft se remplit toute seule pendant le champ select.

Au lancement :
  1. met à jour le modèle (data/modele.js) depuis le site, si internet répond ;
  2. sert l'interface (accueil + draft) sur http://127.0.0.1:52525 et l'ouvre dans le navigateur ;
  3. surveille le client League of Legends (lecture seule, voir client_lol.py) et pousse son état aux pages
     par un flux d'évènements (Server-Sent Events, /api/flux).
Fermer cette fenêtre arrête l'application.

Options (pour les tests) : --port N, --lockfile CHEMIN (client simulé), --sans-navigateur, --sans-mise-a-jour.
"""

import argparse
import json
import mimetypes
import os
import sys
import threading
import time
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from client_lol import ClientLeague, normaliser_session, trouver_identifiants

VERSION = "1.0.0"
PORT_PAR_DEFAUT = 52525                       # fixe : le dossier (localStorage) est lié à cette adresse
SITE_PUBLIC = os.environ.get("LPMAXXING_SITE", "https://akshanno1.github.io/lp-maxxing/")
INTERVALLE_SURVEILLANCE_SECONDES = 1.0
INTERVALLE_RECHERCHE_CLIENT_SECONDES = 2.5
DELAI_MISE_A_JOUR_SECONDES = 5
PING_FLUX_SECONDES = 15
FICHIERS_DU_SITE = {"index.html", "draft.html", "dossier.js", "oeil.js", "oeil.png", "logo.png", "favicon.png",
                    "data/modele.js", "data/champions.js"}


def dossier_du_site():
    """Fichiers de l'interface : embarqués dans l'exe (PyInstaller), sinon la racine du dépôt."""
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS) / "site"
    return Path(__file__).resolve().parent.parent


def dossier_cache():
    base = os.environ.get("LOCALAPPDATA") or os.path.join(Path.home(), ".cache")
    dossier = Path(base) / "LPmaxxing"
    dossier.mkdir(parents=True, exist_ok=True)
    return dossier


def mettre_a_jour_le_modele():
    """Télécharge la dernière version de data/modele.js. Renvoie le chemin du fichier à servir (ou None)."""
    cible = dossier_cache() / "modele.js"
    try:
        with urllib.request.urlopen(SITE_PUBLIC + "data/modele.js", timeout=DELAI_MISE_A_JOUR_SECONDES) as reponse:
            contenu = reponse.read()
        if b"window.MODELE_DRAFT" not in contenu[:400]:
            raise ValueError("fichier inattendu")
        cible.write_bytes(contenu)
        print("  Modèle à jour (téléchargé depuis le site).")
    except Exception as erreur:  # hors ligne, site indisponible… : on garde la version embarquée ou en cache
        print(f"  Modèle : pas de mise à jour ({erreur.__class__.__name__}), version locale utilisée.")
    return cible if cible.exists() else None


class EtatPartage:
    """Dernier état du client, et réveil des flux d'évènements quand il change."""

    def __init__(self):
        self.condition = threading.Condition()
        self.version = 0
        self.etat = {"clientConnected": False, "phase": "None", "session": None}

    def publier(self, nouvel_etat):
        with self.condition:
            if nouvel_etat == self.etat:
                return
            self.etat = nouvel_etat
            self.version += 1
            self.condition.notify_all()

    def attendre_changement(self, version_connue, delai):
        with self.condition:
            self.condition.wait_for(lambda: self.version != version_connue, timeout=delai)
            return self.version, self.etat


def surveiller_le_client(etat_partage, lockfile_force, arret):
    """Boucle de fond : trouve le client, lit la phase et la session de champ select, publie l'état."""
    client = None
    champions = {}
    derniere_phase_affichee = None
    while not arret.is_set():
        if client is None:
            identifiants = trouver_identifiants(lockfile_force)
            if identifiants is None:
                etat_partage.publier({"clientConnected": False, "phase": "None", "session": None})
                if derniere_phase_affichee != "absent":
                    print("  Client League of Legends introuvable : lance le jeu, l'application attend.")
                    derniere_phase_affichee = "absent"
                arret.wait(INTERVALLE_RECHERCHE_CLIENT_SECONDES)
                continue
            client = ClientLeague(identifiants)
            champions = {}
        try:
            phase = client.phase()
            if not champions:
                champions = client.champions()
            session = normaliser_session(client.session_champ_select(), champions) if phase == "ChampSelect" else None
            etat_partage.publier({"clientConnected": True, "phase": phase, "session": session})
            if phase != derniere_phase_affichee:
                print(f"  Client connecté · phase : {phase}")
                derniere_phase_affichee = phase
        except ConnectionError:
            client = None                       # client fermé ou redémarré (lockfile périmé) : on le recherche
            etat_partage.publier({"clientConnected": False, "phase": "None", "session": None})
            arret.wait(INTERVALLE_RECHERCHE_CLIENT_SECONDES)
            continue
        arret.wait(INTERVALLE_SURVEILLANCE_SECONDES)


def fabriquer_gestionnaire(etat_partage, racine_site, modele_a_jour, port):
    hotes_autorises = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Gestionnaire(BaseHTTPRequestHandler):
        server_version = "LPmaxxing/" + VERSION

        def log_message(self, format, *arguments):  # pas de journal de chaque requête dans la console
            return

        def do_GET(self):
            # Protection contre le « DNS rebinding » : seules les pages servies par l'application peuvent lire l'état.
            if self.headers.get("Host") not in hotes_autorises:
                self.send_error(HTTPStatus.FORBIDDEN)
                return
            chemin = self.path.split("?", 1)[0].split("#", 1)[0]
            if chemin == "/api/flux":
                self.servir_flux()
            elif chemin == "/api/etat":
                self.envoyer(HTTPStatus.OK, "application/json; charset=utf-8",
                             json.dumps(dict(etat_partage.etat, version=VERSION)).encode("utf-8"))
            else:
                self.servir_fichier(chemin)

        def envoyer(self, statut, type_contenu, corps):
            self.send_response(statut)
            self.send_header("Content-Type", type_contenu)
            self.send_header("Content-Length", str(len(corps)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(corps)

        def servir_fichier(self, chemin):
            relatif = "index.html" if chemin in ("", "/") else chemin.lstrip("/")
            if relatif not in FICHIERS_DU_SITE:      # liste fermée : rien d'autre n'est servi
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            fichier = modele_a_jour if (relatif == "data/modele.js" and modele_a_jour) else racine_site / relatif
            if not fichier.is_file():
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            type_contenu = mimetypes.guess_type(fichier.name)[0] or "application/octet-stream"
            if fichier.suffix == ".js":
                type_contenu = "text/javascript"
            if type_contenu.startswith("text/"):
                type_contenu += "; charset=utf-8"
            self.envoyer(HTTPStatus.OK, type_contenu, fichier.read_bytes())

        def servir_flux(self):
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            version_connue = -1
            try:
                while True:
                    version, etat = etat_partage.attendre_changement(version_connue, PING_FLUX_SECONDES)
                    if version != version_connue:
                        self.wfile.write(("data: " + json.dumps(etat, ensure_ascii=False) + "\n\n").encode("utf-8"))
                        version_connue = version
                    else:
                        self.wfile.write(b": ping\n\n")    # garde la connexion ouverte
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                return                                  # onglet fermé

    return Gestionnaire


def application_deja_lancee(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/etat", timeout=1.5) as reponse:
            return b"clientConnected" in reponse.read()
    except Exception:
        return False


def main():
    parseur = argparse.ArgumentParser(description="LPmaxxing, application locale")
    parseur.add_argument("--port", type=int, default=PORT_PAR_DEFAUT)
    parseur.add_argument("--lockfile", help="lockfile à utiliser (client simulé pour les tests)")
    parseur.add_argument("--sans-navigateur", action="store_true", help="ne pas ouvrir le navigateur")
    parseur.add_argument("--sans-mise-a-jour", action="store_true", help="ne pas télécharger le modèle")
    options = parseur.parse_args()
    adresse = f"http://127.0.0.1:{options.port}/"

    print(f"LPmaxxing {VERSION} · Ministère de l'Elo")
    print("LPmaxxing n'est pas approuvé par Riot Games.")
    print("Lecture seule : aucune action dans le client, aucune donnée de jeu envoyée sur internet.\n")
    if application_deja_lancee(options.port):
        print("  Déjà lancée : ouverture de l'interface.")
        if not options.sans_navigateur:
            webbrowser.open(adresse)
        return

    modele_a_jour = None if options.sans_mise_a_jour else mettre_a_jour_le_modele()
    etat_partage = EtatPartage()
    gestionnaire = fabriquer_gestionnaire(etat_partage, dossier_du_site(), modele_a_jour, options.port)
    try:
        serveur = ThreadingHTTPServer(("127.0.0.1", options.port), gestionnaire)
    except OSError:
        print(f"  Le port {options.port} est occupé par un autre programme. Ferme-le, puis relance LPmaxxing.")
        input("  Entrée pour quitter… ")
        return
    serveur.daemon_threads = True
    arret = threading.Event()
    threading.Thread(target=surveiller_le_client, args=(etat_partage, options.lockfile, arret), daemon=True).start()

    print(f"  Interface : {adresse}")
    print("  Ferme cette fenêtre pour arrêter LPmaxxing.\n")
    if not options.sans_navigateur:
        threading.Timer(0.6, webbrowser.open, args=(adresse,)).start()
    try:
        serveur.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        arret.set()
        serveur.server_close()


if __name__ == "__main__":
    main()
