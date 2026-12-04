"""Faux client League of Legends, pour tester l'application sans lancer le jeu.

Il imite l'API locale (mêmes chemins, même format) et déroule une partie classée complète :
salon -> recherche -> partie trouvée -> champ select (10 bans, révélation, picks 1-2-2-2-2-1) -> partie en cours.
Il écrit un lockfile ; on lance ensuite l'application avec --lockfile.

    python application/faux_client.py --lockfile /tmp/lockfile --rythme 1.5
    python application/lpmaxxing_app.py --lockfile /tmp/lockfile

--https CERT.pem CLE.pem : sert en HTTPS comme le vrai client (certificat auto-signé).
"""

import argparse
import base64
import json
import ssl
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MOT_DE_PASSE = "faux-mot-de-passe"
CHAMPIONS = {266: ("Aatrox", "Aatrox"), 103: ("Ahri", "Ahri"), 64: ("LeeSin", "Lee Sin"), 222: ("Jinx", "Jinx"),
             238: ("Zed", "Zed"), 157: ("Yasuo", "Yasuo"), 11: ("MasterYi", "Maître Yi"), 122: ("Darius", "Darius"),
             17: ("Teemo", "Teemo"), 25: ("Morgana", "Morgana"), 53: ("Blitzcrank", "Blitzcrank"),
             35: ("Shaco", "Shaco"), 777: ("Yone", "Yone"), 555: ("Pyke", "Pyke"), 62: ("MonkeyKing", "Wukong"),
             412: ("Thresh", "Thresh"), 145: ("Kaisa", "Kai'Sa"), 86: ("Garen", "Garen"), 117: ("Lulu", "Lulu"),
             99: ("Lux", "Lux"), 236: ("Lucian", "Lucian"), 89: ("Leona", "Leona"), 54: ("Malphite", "Malphite")}
# Joueur local : cellule 2 (milieu de l'équipe bleue), poste Mid.
MON_EQUIPE = [{"cellId": c, "team": 1, "assignedPosition": p, "championId": 0, "puuid": f"secret-{c}"}
              for c, p in zip(range(5), ["top", "jungle", "middle", "bottom", "utility"])]
EQUIPE_ADVERSE = [{"cellId": c, "team": 2, "assignedPosition": "", "championId": 0} for c in range(5, 10)]
BANS = {0: 238, 1: 157, 2: 11, 3: 122, 4: 17, 5: 25, 6: 53, 7: 35, 8: 777, 9: 555}
# Ordre des picks : bleu 0, rouge 5-6, bleu 1-2, rouge 7-8, bleu 3-4, rouge 9.
TOURS_DE_PICK = [[(0, 103)], [(5, 64), (6, 222)], [(1, 62), (2, 99)], [(7, 54), (8, 412)], [(3, 145), (4, 89)], [(9, 86)]]


class Simulation:
    def __init__(self):
        self.verrou = threading.Lock()
        self.phase = "None"
        self.session = None

    def nouvelle_session(self):
        actions = [[{"id": i, "actorCellId": c, "championId": 0, "completed": False, "type": "ban", "isInProgress": True}
                    for i, c in enumerate(range(10))],
                   [{"id": 10, "actorCellId": -1, "championId": 0, "completed": False, "type": "ten_bans_reveal"}]]
        numero = 11
        for tour in TOURS_DE_PICK:
            actions.append([{"id": numero + k, "actorCellId": c, "championId": 0, "completed": False, "type": "pick"}
                            for k, (c, _champion) in enumerate(tour)])
            numero += len(tour)
        return {"gameId": 424242, "localPlayerCellId": 2, "myTeam": json.loads(json.dumps(MON_EQUIPE)),
                "theirTeam": json.loads(json.dumps(EQUIPE_ADVERSE)), "actions": actions,
                "bans": {"myTeamBans": [], "theirTeamBans": [], "numBans": 10}, "timer": {"phase": "PLANNING"}}

    def derouler(self, rythme):
        etapes = [("Lobby", None), ("Matchmaking", None), ("ReadyCheck", None)]
        for phase, _ in etapes:
            with self.verrou:
                self.phase = phase
            time.sleep(rythme)
        with self.verrou:
            self.phase, self.session = "ChampSelect", self.nouvelle_session()
        time.sleep(rythme)
        with self.verrou:                       # bans faits (ceux d'en face restent cachés jusqu'à la révélation)
            self.session["timer"]["phase"] = "BAN_PICK"
            for action in self.session["actions"][0]:
                action["completed"] = True
                action["championId"] = BANS[action["actorCellId"]] if action["actorCellId"] < 5 else 0
            self.session["bans"]["myTeamBans"] = [BANS[c] for c in range(5)]
        time.sleep(rythme)
        with self.verrou:                       # révélation des 10 bans
            self.session["actions"][1][0]["completed"] = True
            for action in self.session["actions"][0]:
                action["championId"] = BANS[action["actorCellId"]]
            self.session["bans"]["theirTeamBans"] = [BANS[c] for c in range(5, 10)]
        for index_tour, tour in enumerate(TOURS_DE_PICK):
            time.sleep(rythme)
            with self.verrou:
                for action, (cellule, champion) in zip(self.session["actions"][2 + index_tour], tour):
                    action.update(completed=True, championId=champion)
                    for joueur in self.session["myTeam"] + self.session["theirTeam"]:
                        if joueur["cellId"] == cellule:
                            joueur["championId"] = champion
        time.sleep(rythme)
        with self.verrou:
            self.session["timer"]["phase"] = "FINALIZATION"
        time.sleep(rythme * 2)
        with self.verrou:
            self.phase, self.session = "InProgress", None


def fabriquer_gestionnaire(simulation):
    attendu = "Basic " + base64.b64encode(("riot:" + MOT_DE_PASSE).encode()).decode()

    class Gestionnaire(BaseHTTPRequestHandler):
        def log_message(self, *arguments):
            return

        def do_GET(self):
            if self.headers.get("Authorization") != attendu:
                return self.repondre(401, {"message": "non autorisé"})
            with simulation.verrou:
                if self.path == "/lol-gameflow/v1/gameflow-phase":
                    return self.repondre(200, simulation.phase)
                if self.path == "/lol-champ-select/v1/session":
                    if simulation.session is None:
                        return self.repondre(404, {"message": "No active delegate"})
                    return self.repondre(200, simulation.session)
                if self.path == "/lol-game-data/assets/v1/champion-summary.json":
                    return self.repondre(200, [{"id": -1, "alias": "None", "name": "Aucun"}]
                                         + [{"id": i, "alias": a, "name": n} for i, (a, n) in CHAMPIONS.items()])
            self.repondre(404, {"message": "inconnu"})

        def repondre(self, code, contenu):
            corps = json.dumps(contenu).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(corps)))
            self.end_headers()
            self.wfile.write(corps)

    return Gestionnaire


def main():
    parseur = argparse.ArgumentParser()
    parseur.add_argument("--lockfile", required=True)
    parseur.add_argument("--port", type=int, default=50999)
    parseur.add_argument("--rythme", type=float, default=2.0, help="secondes entre deux étapes de la draft")
    parseur.add_argument("--https", nargs=2, metavar=("CERT", "CLE"))
    options = parseur.parse_args()
    simulation = Simulation()
    serveur = ThreadingHTTPServer(("127.0.0.1", options.port), fabriquer_gestionnaire(simulation))
    protocole = "http"
    if options.https:
        contexte = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        contexte.load_cert_chain(*options.https)
        serveur.socket = contexte.wrap_socket(serveur.socket, server_side=True)
        protocole = "https"
    with open(options.lockfile, "w", encoding="utf-8") as fichier:
        fichier.write(f"LeagueClient:12345:{options.port}:{MOT_DE_PASSE}:{protocole}")
    threading.Thread(target=simulation.derouler, args=(options.rythme,), daemon=True).start()
    print(f"Faux client sur {protocole}://127.0.0.1:{options.port} (lockfile : {options.lockfile})")
    serveur.serve_forever()


if __name__ == "__main__":
    main()
