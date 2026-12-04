"""Connexion en lecture seule à l'API locale du client League of Legends (LCU).

Le client ouvre une API HTTPS sur 127.0.0.1, avec un port et un mot de passe qui changent à chaque lancement.
On les retrouve :
  1. dans la ligne de commande du processus LeagueClientUx (--app-port=… --remoting-auth-token=…) ;
  2. sinon dans le fichier « lockfile » du dossier d'installation (nom:pid:port:mot_de_passe:protocole).

Endpoints utilisés, tous en lecture (GET) :
  /lol-gameflow/v1/gameflow-phase                     phase du client (Lobby, ChampSelect, InProgress…)
  /lol-champ-select/v1/session                        bans, picks, postes, ordre des actions
  /lol-game-data/assets/v1/champion-summary.json      identifiant numérique -> nom du champion
Aucune action n'est envoyée au client.
"""

import base64
import json
import os
import ssl
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

try:
    import psutil
except ImportError:  # psutil absent : on se rabat sur le lockfile
    psutil = None

NOMS_PROCESSUS_CLIENT = {"leagueclientux.exe", "leagueclientux"}
DOSSIERS_INSTALLATION_PAR_DEFAUT = [
    Path("C:/Riot Games/League of Legends"),
    Path("D:/Riot Games/League of Legends"),
    Path("/Applications/League of Legends.app/Contents/LoL"),
]
POSTE_PAR_POSITION_CLIENT = {"top": "Top", "jungle": "Jungle", "middle": "Mid", "bottom": "ADC", "utility": "Support"}
DELAI_REQUETE_SECONDES = 2.5


@dataclass(frozen=True)
class Identifiants:
    port: int
    mot_de_passe: str
    protocole: str = "https"


def lire_lockfile(chemin_lockfile):
    """Lit un lockfile « LeagueClient:pid:port:mot_de_passe:protocole » ; None s'il est absent ou illisible."""
    try:
        contenu = Path(chemin_lockfile).read_text(encoding="utf-8").strip()
        _nom, _pid, port, mot_de_passe, protocole = contenu.split(":")
        return Identifiants(int(port), mot_de_passe, protocole)
    except (OSError, ValueError):
        return None


def identifiants_depuis_ligne_de_commande(arguments):
    """Extrait port et mot de passe des arguments du processus LeagueClientUx."""
    valeurs = {}
    for argument in arguments:
        if argument.startswith("--") and "=" in argument:
            cle, valeur = argument[2:].split("=", 1)
            valeurs[cle] = valeur.strip('"')
    if valeurs.get("app-port") and valeurs.get("remoting-auth-token"):
        return Identifiants(int(valeurs["app-port"]), valeurs["remoting-auth-token"], "https"), valeurs.get("install-directory")
    return None, valeurs.get("install-directory")


def trouver_identifiants(chemin_lockfile_force=None):
    """Cherche le client ouvert. Renvoie des Identifiants, ou None si le client n'est pas lancé."""
    if chemin_lockfile_force:
        return lire_lockfile(chemin_lockfile_force)
    dossiers_a_essayer = []
    if psutil is not None:
        for processus in psutil.process_iter(["name"]):
            nom = (processus.info.get("name") or "").lower()
            if nom not in NOMS_PROCESSUS_CLIENT:
                continue
            try:
                identifiants, dossier_installation = identifiants_depuis_ligne_de_commande(processus.cmdline())
            except (psutil.AccessDenied, psutil.NoSuchProcess, psutil.ZombieProcess):
                identifiants, dossier_installation = None, None
            if identifiants:
                return identifiants
            if dossier_installation:
                dossiers_a_essayer.append(Path(dossier_installation))
            try:
                dossiers_a_essayer.append(Path(processus.exe()).parent)
            except (psutil.AccessDenied, psutil.NoSuchProcess, psutil.ZombieProcess):
                pass
    dossier_configure = os.environ.get("LPMAXXING_DOSSIER_LOL")
    if dossier_configure:
        dossiers_a_essayer.append(Path(dossier_configure))
    dossiers_a_essayer.extend(DOSSIERS_INSTALLATION_PAR_DEFAUT)
    for dossier in dossiers_a_essayer:
        identifiants = lire_lockfile(dossier / "lockfile")
        if identifiants:
            return identifiants
    return None


class ClientLeague:
    """Requêtes GET vers l'API locale. Le certificat du client est auto-signé : on ne le vérifie pas, mais on ne
    parle qu'à 127.0.0.1, avec le mot de passe du jour, et sans proxy."""

    def __init__(self, identifiants):
        self.identifiants = identifiants
        jeton = base64.b64encode(("riot:" + identifiants.mot_de_passe).encode()).decode()
        self.entetes = {"Authorization": "Basic " + jeton, "Accept": "application/json"}
        gestionnaires = [urllib.request.ProxyHandler({})]
        if identifiants.protocole == "https":
            contexte = ssl.create_default_context()
            contexte.check_hostname = False
            contexte.verify_mode = ssl.CERT_NONE
            gestionnaires.append(urllib.request.HTTPSHandler(context=contexte))
        self.ouvreur = urllib.request.build_opener(*gestionnaires)

    def lire(self, chemin):
        """GET chemin -> JSON ; None si la ressource n'existe pas (ex. pas de champ select en cours).
        Lève ConnectionError si le client ne répond plus."""
        url = f"{self.identifiants.protocole}://127.0.0.1:{self.identifiants.port}{chemin}"
        requete = urllib.request.Request(url, headers=self.entetes, method="GET")
        try:
            with self.ouvreur.open(requete, timeout=DELAI_REQUETE_SECONDES) as reponse:
                return json.loads(reponse.read().decode("utf-8") or "null")
        except urllib.error.HTTPError as erreur:
            if erreur.code in (404, 400):
                return None
            raise ConnectionError(f"HTTP {erreur.code} sur {chemin}") from erreur
        except (urllib.error.URLError, OSError, ValueError) as erreur:
            raise ConnectionError(str(erreur)) from erreur

    def phase(self):
        return self.lire("/lol-gameflow/v1/gameflow-phase") or "None"

    def session_champ_select(self):
        return self.lire("/lol-champ-select/v1/session")

    def champions(self):
        """{identifiant numérique: {"alias": "MonkeyKing", "name": "Wukong"}}"""
        resume = self.lire("/lol-game-data/assets/v1/champion-summary.json") or []
        return {entree["id"]: {"alias": entree.get("alias"), "name": entree.get("name")}
                for entree in resume if isinstance(entree, dict) and entree.get("id", -1) > 0}


# ---------- Mise en forme de la session pour la page de draft ----------
def _actions_a_plat(session):
    for tour in session.get("actions") or []:
        for action in tour or []:
            if isinstance(action, dict):
                yield action


def _ordre_des_lignes(session, cellules_equipe):
    """Ligne (0 à 4) de chaque joueur : l'ordre de ses picks dans la draft, comme les cases de la page.
    Un ban est rangé sur la ligne de son auteur (le moteur s'en sert pour deviner la lane)."""
    ordre = []
    for action in _actions_a_plat(session):
        cellule = action.get("actorCellId")
        if action.get("type") == "pick" and cellule in cellules_equipe and cellule not in ordre:
            ordre.append(cellule)
    for cellule in sorted(cellules_equipe):  # joueurs sans action de pick connue : à la suite
        if cellule not in ordre:
            ordre.append(cellule)
    return ordre[:5]


def normaliser_session(session, champions_par_identifiant):
    """Session brute du client -> état compact pour draft.html. Aucun identifiant de joueur n'est gardé.

    Sortie : {id, camp, localRow, bansDone, timerPhase,
              bans: {blue: [5], red: [5]}, picks: {blue: [5], red: [5]},   # {"alias", "name"} ou None
              roles: [5]}                                                # postes de ton équipe (None si inconnus)
    """
    if not session:
        return None
    mon_equipe = [joueur for joueur in session.get("myTeam") or [] if isinstance(joueur, dict)]
    equipe_adverse = [joueur for joueur in session.get("theirTeam") or [] if isinstance(joueur, dict)]
    cellule_locale = session.get("localPlayerCellId")
    joueur_local = next((joueur for joueur in mon_equipe if joueur.get("cellId") == cellule_locale), None)
    numero_equipe = (joueur_local or {}).get("team") or (1 if (cellule_locale or 0) < 5 else 2)
    camp = "blue" if numero_equipe == 1 else "red"
    camp_adverse = "red" if camp == "blue" else "blue"

    cellules = {camp: {joueur.get("cellId") for joueur in mon_equipe},
                camp_adverse: {joueur.get("cellId") for joueur in equipe_adverse}}
    lignes = {cote: _ordre_des_lignes(session, cellules[cote]) for cote in (camp, camp_adverse)}
    joueur_par_cellule = {joueur.get("cellId"): joueur for joueur in mon_equipe + equipe_adverse}

    def champion(identifiant):
        if not identifiant or identifiant <= 0:
            return None
        infos = champions_par_identifiant.get(identifiant)
        return {"alias": infos.get("alias"), "name": infos.get("name")} if infos else {"alias": str(identifiant), "name": None}

    picks = {"blue": [None] * 5, "red": [None] * 5}
    bans = {"blue": [None] * 5, "red": [None] * 5}
    bans_places = {"blue": set(), "red": set()}
    actions = list(_actions_a_plat(session))
    for cote in (camp, camp_adverse):
        for ligne, cellule in enumerate(lignes[cote]):
            pick_valide = next((action for action in actions if action.get("type") == "pick"
                                and action.get("actorCellId") == cellule and action.get("completed")), None)
            if pick_valide:
                # après un échange de champions en fin de draft, c'est le joueur qui fait foi
                identifiant = (joueur_par_cellule.get(cellule) or {}).get("championId") or pick_valide.get("championId")
                picks[cote][ligne] = champion(identifiant)
            ban = next((action for action in actions if action.get("type") == "ban"
                        and action.get("actorCellId") == cellule and action.get("completed")
                        and (action.get("championId") or 0) > 0), None)
            if ban:
                bans[cote][ligne] = champion(ban["championId"])
                bans_places[cote].add(ban["championId"])

    # Bans révélés sans auteur connu (ou rangés autrement par le client) : dans les cases encore libres.
    liste_bans = session.get("bans") or {}
    for cote, cle in ((camp, "myTeamBans"), (camp_adverse, "theirTeamBans")):
        for identifiant in liste_bans.get(cle) or []:
            if identifiant and identifiant > 0 and identifiant not in bans_places[cote] and None in bans[cote]:
                bans[cote][bans[cote].index(None)] = champion(identifiant)
                bans_places[cote].add(identifiant)

    postes = [POSTE_PAR_POSITION_CLIENT.get(((joueur_par_cellule.get(cellule) or {}).get("assignedPosition") or "").lower())
              for cellule in lignes[camp]]
    postes += [None] * (5 - len(postes))

    # Phase de bans terminée : bans révélés (classée), ou tous les bans faits quand il n'y a pas de révélation,
    # ou un premier pick validé. Un joueur qui ne bannit pas laisse une case vide : la prévision démarre quand même.
    actions_de_ban = [action for action in actions if action.get("type") == "ban"]
    revelations = [action for action in actions if action.get("type") == "ten_bans_reveal"]
    bans_termines = (any(action.get("type") == "pick" and action.get("completed") for action in actions)
                     or any(action.get("completed") for action in revelations)
                     or (not revelations and bool(actions_de_ban) and all(action.get("completed") for action in actions_de_ban)))

    return {
        "id": str(session.get("gameId") or session.get("id") or ""),
        "camp": camp,
        "localRow": lignes[camp].index(cellule_locale) if cellule_locale in lignes[camp] else None,
        "bansDone": bans_termines,
        "timerPhase": (session.get("timer") or {}).get("phase"),
        "bans": bans,
        "picks": picks,
        "roles": postes[:5],
    }
