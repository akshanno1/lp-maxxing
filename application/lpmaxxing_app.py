"""LPmaxxing, application locale (Windows) : la draft se remplit toute seule pendant le champ select.

Au lancement :
  1. sert l'interface (accueil + draft) sur http://127.0.0.1:52525 ;
  2. l'affiche dans une fenêtre d'application (fenetre.py) ; si le moteur d'Edge (WebView2) manque, l'ouvre dans
     Edge en mode application, sinon dans le navigateur par défaut ;
  3. surveille le client League of Legends (lecture seule, voir client_lol.py) et pousse son état aux pages
     par un flux d'évènements (Server-Sent Events, /api/flux) ;
  4. met à jour le modèle (data/modele.js) depuis le site en tâche de fond, si internet répond.
Fermer la fenêtre arrête l'application. Sans console, les messages vont dans %LOCALAPPDATA%\\LPmaxxing\\journal.txt.

Options (pour les tests) : --port N, --lockfile CHEMIN (client simulé), --sans-fenetre (serveur seul),
--sans-mise-a-jour. Variable LPMAXXING_DEBUG=1 : outils de développement dans la fenêtre (F12, clic droit).
"""

import argparse
import json
import mimetypes
import os
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from client_lol import ClientLeague, normaliser_session, trouver_identifiants

VERSION = "1.1.0"
PORT_PAR_DEFAUT = 52525                       # fixe : le dossier (localStorage) est lié à cette adresse
SITE_PUBLIC = os.environ.get("LPMAXXING_SITE", "https://akshanno1.github.io/lp-maxxing/")
INTERVALLE_SURVEILLANCE_SECONDES = 1.0
INTERVALLE_RECHERCHE_CLIENT_SECONDES = 2.5
DELAI_MISE_A_JOUR_SECONDES = 8
PING_FLUX_SECONDES = 5                        # une page fermée est repérée au ping suivant
TAILLE_MAXIMALE_JOURNAL_OCTETS = 512 * 1024
# Sans fenêtre d'application (navigateur de secours) : on s'arrête quand plus aucune page n'est ouverte.
DELAI_PREMIERE_PAGE_SECONDES = 90
DELAI_SANS_PAGE_SECONDES = 15
FICHIERS_DU_SITE = {"index.html", "draft.html", "dossier.js", "fenetre.js", "oeil.js", "oeil.png", "logo.png",
                    "favicon.png", "data/modele.js", "data/champions.js"}


def dossier_du_site():
    """Fichiers de l'interface : embarqués dans l'exe (PyInstaller), sinon la racine du dépôt."""
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS) / "site"
    return Path(__file__).resolve().parent.parent


def dossier_donnees():
    base = os.environ.get("LOCALAPPDATA") or os.path.join(Path.home(), ".cache")
    dossier = Path(base) / "LPmaxxing"
    dossier.mkdir(parents=True, exist_ok=True)
    return dossier


def preparer_journal():
    """Exe sans console : print() et les erreurs vont dans journal.txt (utile pour comprendre un souci)."""
    if sys.stdout is not None and sys.stderr is not None:
        return
    chemin = dossier_donnees() / "journal.txt"
    try:
        if chemin.exists() and chemin.stat().st_size > TAILLE_MAXIMALE_JOURNAL_OCTETS:
            chemin.unlink()
        journal = open(chemin, "a", encoding="utf-8", buffering=1)
    except OSError:
        return
    journal.write(f"\n===== {time.strftime('%Y-%m-%d %H:%M:%S')} · LPmaxxing {VERSION} =====\n")
    sys.stdout = sys.stderr = journal


def mettre_a_jour_le_modele(cible):
    """Télécharge la dernière version de data/modele.js dans le cache (écriture atomique)."""
    try:
        with urllib.request.urlopen(SITE_PUBLIC + "data/modele.js", timeout=DELAI_MISE_A_JOUR_SECONDES) as reponse:
            contenu = reponse.read()
        if b"window.MODELE_DRAFT" not in contenu[:400]:
            raise ValueError("fichier inattendu")
        provisoire = cible.with_suffix(".tmp")
        provisoire.write_bytes(contenu)
        os.replace(provisoire, cible)
        print("  Modèle à jour (téléchargé depuis le site).")
    except Exception as erreur:  # hors ligne, site indisponible… : on garde la version en cache ou embarquée
        print(f"  Modèle : pas de mise à jour ({erreur.__class__.__name__}), version locale utilisée.")


class EtatPartage:
    """Dernier état du client, réveil des flux d'évènements quand il change, et nombre de pages ouvertes."""

    def __init__(self):
        self.condition = threading.Condition()
        self.version = 0
        self.etat = {"clientConnected": False, "phase": "None", "session": None}
        self.pages_ouvertes = 0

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

    def compter_page(self, variation):
        with self.condition:
            self.pages_ouvertes += variation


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


def fabriquer_gestionnaire(etat_partage, racine_site, modele_en_cache, port):
    hotes_autorises = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Gestionnaire(BaseHTTPRequestHandler):
        server_version = "LPmaxxing/" + VERSION

        def log_message(self, format, *arguments):  # pas de journal de chaque requête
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
            fichier = racine_site / relatif
            if relatif == "data/modele.js" and modele_en_cache is not None and modele_en_cache.is_file():
                fichier = modele_en_cache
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
            etat_partage.compter_page(+1)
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
                return                                  # page fermée
            finally:
                etat_partage.compter_page(-1)

    return Gestionnaire


def application_deja_lancee(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/etat", timeout=1.5) as reponse:
            return b"clientConnected" in reponse.read()
    except Exception:
        return False


def trouver_edge():
    if sys.platform != "win32":
        return None
    candidats = []
    for variable in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        base = os.environ.get(variable)
        if base:
            candidats.append(Path(base) / "Microsoft" / "Edge" / "Application" / "msedge.exe")
    return next((chemin for chemin in candidats if chemin.is_file()), None)


def ouvrir_dans_le_navigateur(adresse):
    """Secours sans fenêtre d'application : Edge en mode application (sans onglets ni barre d'adresse)."""
    edge = trouver_edge()
    if edge is not None:
        try:
            subprocess.Popen([str(edge), f"--app={adresse}", "--window-size=1320,880"], close_fds=True)
            print("  Interface ouverte dans Edge (mode application).")
            return
        except OSError:
            pass
    webbrowser.open(adresse)
    print("  Interface ouverte dans le navigateur.")


def attendre_la_fermeture_des_pages(etat_partage, arret):
    """Mode navigateur : rend la main quand plus aucune page de l'interface n'est ouverte."""
    debut = time.monotonic()
    une_page_a_ete_ouverte = False
    sans_page_depuis = None
    while not arret.wait(1):
        if etat_partage.pages_ouvertes > 0:
            une_page_a_ete_ouverte = True
            sans_page_depuis = None
            continue
        maintenant = time.monotonic()
        if not une_page_a_ete_ouverte:
            if maintenant - debut > DELAI_PREMIERE_PAGE_SECONDES:
                return
            continue
        if sans_page_depuis is None:
            sans_page_depuis = maintenant
        elif maintenant - sans_page_depuis > DELAI_SANS_PAGE_SECONDES:
            return


def attendre_sans_fin(arret):
    try:
        while not arret.wait(0.5):
            pass
    except KeyboardInterrupt:
        pass


def main():
    parseur = argparse.ArgumentParser(description="LPmaxxing, application locale")
    parseur.add_argument("--port", type=int, default=PORT_PAR_DEFAUT)
    parseur.add_argument("--lockfile", help="lockfile à utiliser (client simulé pour les tests)")
    parseur.add_argument("--sans-fenetre", "--sans-navigateur", dest="sans_fenetre", action="store_true",
                         help="serveur seul, sans fenêtre ni navigateur (tests)")
    parseur.add_argument("--navigateur", action="store_true", help="ouvrir dans le navigateur au lieu de la fenêtre")
    parseur.add_argument("--sans-mise-a-jour", action="store_true", help="ne pas télécharger le modèle")
    options = parseur.parse_args()
    adresse = f"http://127.0.0.1:{options.port}/"
    preparer_journal()

    import fenetre                                 # après le journal : pywebview écrit ses messages dans stderr

    print(f"LPmaxxing {VERSION} · Ministère de l'Elo")
    print("LPmaxxing n'est pas approuvé par Riot Games.")
    print("Lecture seule : aucune action dans le client, aucune donnée de jeu envoyée sur internet.\n")
    if application_deja_lancee(options.port):
        print("  Déjà lancée : on remet l'interface devant.")
        if not options.sans_fenetre and not fenetre.ramener_au_premier_plan():
            ouvrir_dans_le_navigateur(adresse)
        return

    modele_en_cache = None if options.sans_mise_a_jour else dossier_donnees() / "modele.js"
    etat_partage = EtatPartage()
    gestionnaire = fabriquer_gestionnaire(etat_partage, dossier_du_site(), modele_en_cache, options.port)
    try:
        serveur = ThreadingHTTPServer(("127.0.0.1", options.port), gestionnaire)
    except OSError:
        fenetre.boite_de_message(f"Le port {options.port} est occupé par un autre programme.\n"
                                 "Ferme-le, puis relance LPmaxxing.")
        return
    serveur.daemon_threads = True
    arret = threading.Event()
    threading.Thread(target=serveur.serve_forever, kwargs={"poll_interval": 0.5}, daemon=True).start()
    threading.Thread(target=surveiller_le_client, args=(etat_partage, options.lockfile, arret), daemon=True).start()
    if modele_en_cache is not None:
        threading.Thread(target=mettre_a_jour_le_modele, args=(modele_en_cache,), daemon=True).start()
    print(f"  Interface : {adresse}")

    try:
        if options.sans_fenetre:
            attendre_sans_fin(arret)
        else:
            fenetre_ouverte = False
            if not options.navigateur:
                fenetre_ouverte = fenetre.ouvrir_fenetre(adresse, dossier_donnees(),
                                                         debogage=os.environ.get("LPMAXXING_DEBUG") == "1")
            if fenetre_ouverte:
                print("  Fenêtre fermée.")
            else:
                ouvrir_dans_le_navigateur(adresse)
                attendre_la_fermeture_des_pages(etat_partage, arret)
                print("  Plus aucune page ouverte.")
    finally:
        arret.set()
        serveur.shutdown()
        serveur.server_close()
        print("  LPmaxxing arrêté.")


if __name__ == "__main__":
    try:
        main()
    except Exception:                               # sans console, une erreur doit quand même se voir
        import traceback
        traceback.print_exc()
        try:
            import fenetre
            fenetre.boite_de_message("LPmaxxing a rencontré une erreur et s'est arrêté.\n"
                                     "Détails : %LOCALAPPDATA%\\LPmaxxing\\journal.txt")
        except Exception:
            pass
        raise SystemExit(1)
