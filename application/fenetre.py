"""Fenêtre de LPmaxxing : l'interface dans une vraie fenêtre d'application, sans navigateur.

La fenêtre est ouverte avec pywebview, qui affiche la page servie en local (http://127.0.0.1:52525) avec le moteur
d'Edge déjà installé sur Windows (WebView2). Elle n'a pas de bordure Windows : la barre de titre est dessinée par le site
(fenetre.js) et ses boutons appellent la classe ApiFenetre ci-dessous.

Sous Windows, le déplacement, le redimensionnement et l'agrandissement passent par l'API Win32 (FenetreWindows) :
on suit la souris tant que le bouton est enfoncé et on place la fenêtre en pixels de l'écran, ce qui évite tout calcul
d'échelle côté page. La fenêtre agrandie occupe la zone de travail de l'écran (la barre des tâches reste visible).

La taille, la position, l'agrandissement et l'épingle sont gardés dans %LOCALAPPDATA%\\LPmaxxing\\fenetre.json.
"""

import json
import sys
import threading
import time
import webbrowser

TITRE_FENETRE = "LPmaxxing · Ministère de l'Elo"   # sert aussi à retrouver la fenêtre au second lancement
COULEUR_DE_FOND = "#0b0505"
LARGEUR_PAR_DEFAUT, HAUTEUR_PAR_DEFAUT = 1320, 880
LARGEUR_MINIMALE, HAUTEUR_MINIMALE = 980, 640
HAUTEUR_BARRE_DE_TITRE = 34                         # identique à fenetre.js
DIRECTIONS_DE_REDIMENSIONNEMENT = {"n", "s", "e", "w", "ne", "nw", "se", "sw"}
INTERVALLE_SUIVI_SOURIS_SECONDES = 0.008


# ---------------------------------------------------------------------------------------------------------------
# Géométrie pure (testable partout). Un rectangle est (gauche, haut, droite, bas) en pixels de l'écran.
# ---------------------------------------------------------------------------------------------------------------

def rectangle_redimensionne(rectangle_depart, decalage_x, decalage_y, direction, largeur_minimale, hauteur_minimale):
    """Nouveau rectangle quand on tire le bord (ou le coin) « direction » de decalage_x, decalage_y pixels."""
    gauche, haut, droite, bas = rectangle_depart
    if "w" in direction:
        gauche = min(gauche + decalage_x, droite - largeur_minimale)
    if "e" in direction:
        droite = max(droite + decalage_x, gauche + largeur_minimale)
    if "n" in direction:
        haut = min(haut + decalage_y, bas - hauteur_minimale)
    if "s" in direction:
        bas = max(bas + decalage_y, haut + hauteur_minimale)
    return gauche, haut, droite, bas


def rectangle_restaure_sous_le_curseur(rectangle_agrandi, rectangle_normal, curseur):
    """Comme Windows : quand on tire une fenêtre agrandie, elle reprend sa taille sans quitter le curseur."""
    largeur_agrandie = max(1, rectangle_agrandi[2] - rectangle_agrandi[0])
    largeur = rectangle_normal[2] - rectangle_normal[0]
    hauteur = rectangle_normal[3] - rectangle_normal[1]
    proportion = min(1.0, max(0.0, (curseur[0] - rectangle_agrandi[0]) / largeur_agrandie))
    gauche = curseur[0] - round(proportion * largeur)
    haut = rectangle_agrandi[1]
    return gauche, haut, gauche + largeur, haut + hauteur


def geometrie_de_depart(memoire, zone_proche, barre_visible):
    """Position et taille d'ouverture (unités logiques) : celles de la dernière fois si elles tiennent à l'écran,
    sinon centrée sur l'écran principal, jamais plus grande que la zone de travail (écran en 125 % ou 150 %).
    zone_proche(point) → zone de travail la plus proche ou None ; barre_visible(x, y, largeur) → booléen."""
    largeur = memoire.get("largeur", LARGEUR_PAR_DEFAUT)
    hauteur = memoire.get("hauteur", HAUTEUR_PAR_DEFAUT)
    x, y = memoire.get("x"), memoire.get("y")
    if x is not None and (y is None or not barre_visible(x, y, largeur)):
        x = y = None                                # écran débranché depuis : on recentre
    zone = zone_proche((x, y) if x is not None else (0, 0))     # (0, 0) est sur l'écran principal
    if zone is None:
        return x, y, largeur, hauteur
    marge = 0 if x is not None else 40
    largeur = max(LARGEUR_MINIMALE, min(largeur, zone[2] - zone[0] - marge))
    hauteur = max(HAUTEUR_MINIMALE, min(hauteur, zone[3] - zone[1] - marge))
    if x is None:
        x = zone[0] + (zone[2] - zone[0] - largeur) // 2
        y = zone[1] + max(0, (zone[3] - zone[1] - hauteur) // 2)
    else:
        y = max(y, zone[1])                         # la barre de titre jamais au-dessus du haut de l'écran
    return x, y, largeur, hauteur


def rectangle_centre(zone, largeur, hauteur):
    largeur = min(largeur, zone[2] - zone[0])
    hauteur = min(hauteur, zone[3] - zone[1])
    gauche = zone[0] + (zone[2] - zone[0] - largeur) // 2
    haut = zone[1] + (zone[3] - zone[1] - hauteur) // 2
    return gauche, haut, gauche + largeur, haut + hauteur


# ---------------------------------------------------------------------------------------------------------------
# Mémoire de la fenêtre (unités logiques de pywebview, c'est-à-dire pixels à 100 % d'échelle).
# ---------------------------------------------------------------------------------------------------------------

def lire_etat_memorise(chemin):
    try:
        etat = json.loads(chemin.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(etat, dict):
        return {}
    propre = {"agrandie": bool(etat.get("agrandie")), "epingle": bool(etat.get("epingle"))}
    try:
        largeur, hauteur = int(etat["largeur"]), int(etat["hauteur"])
        propre["largeur"] = max(LARGEUR_MINIMALE, min(largeur, 10000))
        propre["hauteur"] = max(HAUTEUR_MINIMALE, min(hauteur, 10000))
        propre["x"], propre["y"] = int(etat["x"]), int(etat["y"])
    except (KeyError, TypeError, ValueError):
        pass
    return propre


def ecrire_etat_memorise(chemin, etat):
    try:
        chemin.write_text(json.dumps(etat), encoding="utf-8")
    except OSError as erreur:
        print(f"  Fenêtre : position non sauvegardée ({erreur.__class__.__name__}).")


# ---------------------------------------------------------------------------------------------------------------
# Win32 (Windows uniquement)
# ---------------------------------------------------------------------------------------------------------------

if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    # Bibliothèques chargées à part : pywebview utilise ctypes.windll sans déclarer les types, on ne touche pas aux siennes.
    _user32 = ctypes.WinDLL("user32", use_last_error=True)
    _dwmapi = ctypes.WinDLL("dwmapi")

    class _MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT),
                    ("dwFlags", wintypes.DWORD)]

    _user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    _user32.GetWindowRect.restype = wintypes.BOOL
    _user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                     ctypes.c_int, wintypes.UINT]
    _user32.SetWindowPos.restype = wintypes.BOOL
    _user32.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
    _user32.GetCursorPos.restype = wintypes.BOOL
    _user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
    _user32.GetAsyncKeyState.restype = ctypes.c_short
    _user32.GetSystemMetrics.argtypes = [ctypes.c_int]
    _user32.GetSystemMetrics.restype = ctypes.c_int
    _user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
    _user32.MonitorFromWindow.restype = wintypes.HMONITOR
    _user32.MonitorFromPoint.argtypes = [wintypes.POINT, wintypes.DWORD]
    _user32.MonitorFromPoint.restype = wintypes.HMONITOR
    _user32.MonitorFromRect.argtypes = [ctypes.POINTER(wintypes.RECT), wintypes.DWORD]
    _user32.MonitorFromRect.restype = wintypes.HMONITOR
    _user32.GetMonitorInfoW.argtypes = [wintypes.HMONITOR, ctypes.POINTER(_MONITORINFO)]
    _user32.GetMonitorInfoW.restype = wintypes.BOOL
    _user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    _user32.GetWindowLongW.restype = ctypes.c_long
    _user32.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
    _user32.SetWindowLongW.restype = ctypes.c_long
    _user32.IsIconic.argtypes = [wintypes.HWND]
    _user32.IsIconic.restype = wintypes.BOOL
    _user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
    _user32.FindWindowW.restype = wintypes.HWND
    _user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    _user32.ShowWindow.restype = wintypes.BOOL
    _user32.SetForegroundWindow.argtypes = [wintypes.HWND]
    _user32.SetForegroundWindow.restype = wintypes.BOOL
    _user32.MessageBoxW.argtypes = [wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.UINT]
    _user32.MessageBoxW.restype = ctypes.c_int
    _dwmapi.DwmSetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
    _dwmapi.DwmSetWindowAttribute.restype = ctypes.c_long

    _GetDpiForWindow = getattr(_user32, "GetDpiForWindow", None)       # Windows 10 1607 et plus
    _GetDpiForSystem = getattr(_user32, "GetDpiForSystem", None)
    if _GetDpiForWindow is not None:
        _GetDpiForWindow.argtypes = [wintypes.HWND]
        _GetDpiForWindow.restype = wintypes.UINT
    if _GetDpiForSystem is not None:
        _GetDpiForSystem.argtypes = []
        _GetDpiForSystem.restype = wintypes.UINT

    SWP_NOZORDER, SWP_NOACTIVATE = 0x0004, 0x0010
    MONITOR_DEFAULTTONULL, MONITOR_DEFAULTTONEAREST = 0, 2
    VK_LBUTTON, VK_RBUTTON = 0x01, 0x02
    SM_SWAPBUTTON, SM_CXDRAG, SM_CYDRAG = 23, 68, 69
    GWL_STYLE, WS_MINIMIZEBOX = -16, 0x00020000
    SW_RESTORE = 9
    DWMWA_WINDOW_CORNER_PREFERENCE, DWMWA_BORDER_COLOR = 33, 34
    DWMWCP_DONOTROUND, DWMWCP_ROUND = 1, 2
    COULEUR_LISERE = 0x000E0A5A                         # COLORREF (0x00BBGGRR) de #5a0a0e, rouge sang sombre

    def _tuple(rect):
        return rect.left, rect.top, rect.right, rect.bottom

    def _rect(rectangle):
        return wintypes.RECT(*rectangle)

    def position_du_curseur():
        point = wintypes.POINT()
        _user32.GetCursorPos(ctypes.byref(point))
        return point.x, point.y

    def bouton_principal_enfonce():
        touche = VK_RBUTTON if _user32.GetSystemMetrics(SM_SWAPBUTTON) else VK_LBUTTON
        return bool(_user32.GetAsyncKeyState(touche) & 0x8000)

    def zone_de_travail_du_point(point):
        moniteur = _user32.MonitorFromPoint(wintypes.POINT(*point), MONITOR_DEFAULTTONEAREST)
        return _zone_de_travail(moniteur)

    def _zone_de_travail(moniteur):
        info = _MONITORINFO()
        info.cbSize = ctypes.sizeof(_MONITORINFO)
        if not moniteur or not _user32.GetMonitorInfoW(moniteur, ctypes.byref(info)):
            return None
        return _tuple(info.rcWork)

    def echelle_du_systeme():
        """Pixels réels par pixel logique (1.25 pour un écran réglé à 125 %)."""
        try:
            _user32.SetProcessDPIAware()                # pywebview fait de même ; à appeler avant de mesurer
        except Exception:
            pass
        return (_GetDpiForSystem() / 96) if _GetDpiForSystem is not None else 1.0

    def rectangle_visible(rectangle):
        """Vrai si ce rectangle (pixels réels) touche un écran branché."""
        return bool(_user32.MonitorFromRect(ctypes.byref(_rect(rectangle)), MONITOR_DEFAULTTONULL))

    def zone_de_travail_logique(point_logique, echelle):
        """Zone de travail (écran moins la barre des tâches) la plus proche de ce point, en unités logiques."""
        zone = zone_de_travail_du_point((round(point_logique[0] * echelle), round(point_logique[1] * echelle)))
        if zone is None:
            return None
        return tuple(round(valeur / echelle) for valeur in zone)

    def boite_de_message(message, titre="LPmaxxing"):
        _user32.MessageBoxW(None, message, titre, 0x40 | 0x10000)   # MB_ICONINFORMATION | MB_SETFOREGROUND

    def ramener_au_premier_plan():
        """Second lancement : remet devant la fenêtre déjà ouverte. Faux si elle n'existe pas."""
        poignee = _user32.FindWindowW(None, TITRE_FENETRE)
        if not poignee:
            return False
        if _user32.IsIconic(poignee):
            _user32.ShowWindow(poignee, SW_RESTORE)
        _user32.SetForegroundWindow(poignee)
        return True

    class FenetreWindows:
        """Déplacement, redimensionnement et agrandissement d'une fenêtre sans bordure, en pixels réels."""

        def __init__(self, poignee):
            self.poignee = poignee
            self.rectangle_normal = None                # rectangle d'avant l'agrandissement
            self.verrou_suivi = threading.Lock()        # un seul suivi de souris à la fois

        # Lecture et placement
        def rectangle(self):
            rect = wintypes.RECT()
            if not _user32.GetWindowRect(self.poignee, ctypes.byref(rect)):
                return None
            return _tuple(rect)

        def placer(self, rectangle):
            gauche, haut, droite, bas = rectangle
            _user32.SetWindowPos(self.poignee, None, gauche, haut, droite - gauche, bas - haut,
                                 SWP_NOZORDER | SWP_NOACTIVATE)

        def zone_de_travail(self):
            return _zone_de_travail(_user32.MonitorFromWindow(self.poignee, MONITOR_DEFAULTTONEAREST))

        def echelle(self):
            if _GetDpiForWindow is not None:
                dpi = _GetDpiForWindow(self.poignee)
                if dpi:
                    return dpi / 96
            return 1.0

        def est_reduite(self):
            return bool(_user32.IsIconic(self.poignee))

        def taille_minimale(self):
            echelle = self.echelle()
            return round(LARGEUR_MINIMALE * echelle), round(HAUTEUR_MINIMALE * echelle)

        # Apparence
        def habiller(self):
            # Sans ce style, cliquer sur l'icône de la barre des tâches ne réduit pas une fenêtre sans bordure.
            style = _user32.GetWindowLongW(self.poignee, GWL_STYLE)
            _user32.SetWindowLongW(self.poignee, GWL_STYLE, style | WS_MINIMIZEBOX)
            # Windows 11 : liseré rouge sang (ignoré par Windows 10).
            couleur = wintypes.DWORD(COULEUR_LISERE)
            _dwmapi.DwmSetWindowAttribute(self.poignee, DWMWA_BORDER_COLOR, ctypes.byref(couleur), 4)
            self.arrondir(True)

        def arrondir(self, arrondi):
            preference = ctypes.c_int(DWMWCP_ROUND if arrondi else DWMWCP_DONOTROUND)
            _dwmapi.DwmSetWindowAttribute(self.poignee, DWMWA_WINDOW_CORNER_PREFERENCE, ctypes.byref(preference), 4)

        # Agrandissement (dans la zone de travail : la barre des tâches reste visible)
        def est_agrandie(self):
            rectangle, zone = self.rectangle(), self.zone_de_travail()
            return rectangle is not None and rectangle == zone

        def agrandir(self):
            zone, rectangle = self.zone_de_travail(), self.rectangle()
            if zone is None or rectangle is None or self.est_reduite():
                return
            if rectangle == zone:                       # déjà de la taille de l'écran : on prévoit un retour centré
                echelle = self.echelle()
                rectangle = rectangle_centre(zone, round(LARGEUR_PAR_DEFAUT * echelle), round(HAUTEUR_PAR_DEFAUT * echelle))
            self.rectangle_normal = rectangle
            self.arrondir(False)
            self.placer(zone)

        def restaurer(self):
            if self.rectangle_normal is not None:
                self.placer(self.rectangle_normal)
            self.rectangle_normal = None
            self.arrondir(True)

        def basculer_agrandissement(self):
            if self.est_agrandie():
                self.restaurer()
            else:
                self.agrandir()
            return self.est_agrandie()

        # Suivi de la souris (appelé quand on appuie sur la barre de titre ou sur un bord)
        def suivre_deplacement(self):
            if not self.verrou_suivi.acquire(blocking=False):
                return
            try:
                curseur_depart = position_du_curseur()
                rectangle_depart = self.rectangle()
                if rectangle_depart is None:
                    return
                agrandie = self.est_agrandie()
                seuil_x = max(2, _user32.GetSystemMetrics(SM_CXDRAG))
                seuil_y = max(2, _user32.GetSystemMetrics(SM_CYDRAG))
                deplacement_commence = False
                dernier_rectangle = rectangle_depart
                while bouton_principal_enfonce():
                    curseur = position_du_curseur()
                    decalage_x, decalage_y = curseur[0] - curseur_depart[0], curseur[1] - curseur_depart[1]
                    if not deplacement_commence:
                        if abs(decalage_x) < seuil_x and abs(decalage_y) < seuil_y:
                            time.sleep(INTERVALLE_SUIVI_SOURIS_SECONDES)
                            continue                    # simple clic ou double-clic : on ne bouge pas
                        deplacement_commence = True
                        if agrandie and self.rectangle_normal is not None:
                            rectangle_depart = rectangle_restaure_sous_le_curseur(
                                rectangle_depart, self.rectangle_normal, curseur_depart)
                            self.rectangle_normal = None
                            self.arrondir(True)
                    gauche, haut, droite, bas = (rectangle_depart[0] + decalage_x, rectangle_depart[1] + decalage_y,
                                                 rectangle_depart[2] + decalage_x, rectangle_depart[3] + decalage_y)
                    zone = zone_de_travail_du_point(curseur)
                    if zone is not None and haut < zone[1]:     # la barre de titre ne passe pas sous le haut de l'écran
                        bas += zone[1] - haut
                        haut = zone[1]
                    nouveau_rectangle = (gauche, haut, droite, bas)
                    if nouveau_rectangle != dernier_rectangle:
                        self.placer(nouveau_rectangle)
                        dernier_rectangle = nouveau_rectangle
                    time.sleep(INTERVALLE_SUIVI_SOURIS_SECONDES)
                # Comme Windows : lâcher la fenêtre tout en haut de l'écran l'agrandit.
                if deplacement_commence:
                    curseur = position_du_curseur()
                    zone = zone_de_travail_du_point(curseur)
                    if zone is not None and curseur[1] <= zone[1] + 1:
                        self.agrandir()
            finally:
                self.verrou_suivi.release()

        def suivre_redimensionnement(self, direction):
            if direction not in DIRECTIONS_DE_REDIMENSIONNEMENT or self.est_agrandie():
                return
            if not self.verrou_suivi.acquire(blocking=False):
                return
            try:
                curseur_depart = position_du_curseur()
                rectangle_depart = self.rectangle()
                if rectangle_depart is None:
                    return
                largeur_minimale, hauteur_minimale = self.taille_minimale()
                dernier_rectangle = rectangle_depart
                while bouton_principal_enfonce():
                    curseur = position_du_curseur()
                    nouveau_rectangle = rectangle_redimensionne(
                        rectangle_depart, curseur[0] - curseur_depart[0], curseur[1] - curseur_depart[1],
                        direction, largeur_minimale, hauteur_minimale)
                    if nouveau_rectangle != dernier_rectangle:
                        self.placer(nouveau_rectangle)
                        dernier_rectangle = nouveau_rectangle
                    time.sleep(INTERVALLE_SUIVI_SOURIS_SECONDES)
                self.rectangle_normal = None
            finally:
                self.verrou_suivi.release()

        # Mémoire
        def etat_a_memoriser(self):
            """Rectangle normal (pas agrandi) en unités logiques ; None si la fenêtre est réduite."""
            if self.est_reduite():
                return None
            agrandie = self.est_agrandie()
            rectangle = self.rectangle_normal if (agrandie and self.rectangle_normal) else self.rectangle()
            if rectangle is None:
                return None
            echelle = self.echelle()
            return {"x": round(rectangle[0] / echelle), "y": round(rectangle[1] / echelle),
                    "largeur": round((rectangle[2] - rectangle[0]) / echelle),
                    "hauteur": round((rectangle[3] - rectangle[1]) / echelle), "agrandie": agrandie}

else:
    FenetreWindows = None

    def boite_de_message(message, titre="LPmaxxing"):
        print(f"  {titre} : {message}")

    def ramener_au_premier_plan():
        return False


# ---------------------------------------------------------------------------------------------------------------
# Fonctions appelées par la page (window.pywebview.api.<nom> dans fenetre.js)
# ---------------------------------------------------------------------------------------------------------------

class ApiFenetre:
    """Seules les méthodes publiques sont visibles de la page ; les attributs commencent par _ pour rester privés."""

    def __init__(self):
        self._fenetre = None            # webview.Window
        self._natif = None              # FenetreWindows (Windows uniquement)
        self._agrandie_hors_windows = False

    def infos(self):
        return self._etat()

    def reduire(self):
        self._fenetre.minimize()

    def basculer_agrandissement(self):
        if self._natif is not None:
            self._natif.basculer_agrandissement()
        else:
            if self._agrandie_hors_windows:
                self._fenetre.restore()
            else:
                self._fenetre.maximize()
            self._agrandie_hors_windows = not self._agrandie_hors_windows
        return self._etat()

    def basculer_epingle(self):
        self._fenetre.on_top = not self._fenetre.on_top
        return self._etat()

    def fermer(self):
        self._fenetre.destroy()

    def commencer_deplacement(self):
        if self._natif is not None:
            self._natif.suivre_deplacement()
        return self._etat()

    def commencer_redimensionnement(self, direction):
        if self._natif is not None and direction in DIRECTIONS_DE_REDIMENSIONNEMENT:
            self._natif.suivre_redimensionnement(direction)
        return self._etat()

    def ouvrir_lien(self, adresse):
        if isinstance(adresse, str) and adresse.startswith(("https://", "http://")):
            webbrowser.open(adresse)

    def _etat(self):
        agrandie = self._natif.est_agrandie() if self._natif is not None else self._agrandie_hors_windows
        return {"plateforme": sys.platform, "agrandie": bool(agrandie),
                "epingle": bool(self._fenetre.on_top) if self._fenetre is not None else False}


# ---------------------------------------------------------------------------------------------------------------
# Ouverture
# ---------------------------------------------------------------------------------------------------------------

def moteur_disponible():
    """Vrai si pywebview peut afficher la page avec un moteur moderne (WebView2 sous Windows)."""
    try:
        import webview  # noqa: F401
    except Exception as erreur:
        print(f"  Fenêtre : pywebview indisponible ({erreur.__class__.__name__}).")
        return False
    if sys.platform != "win32":
        return True
    try:
        from webview.platforms import winforms     # détecte WebView2 au chargement
    except Exception as erreur:
        print(f"  Fenêtre : composants Windows indisponibles ({erreur.__class__.__name__}: {erreur}).")
        return False
    if getattr(winforms, "renderer", "") != "edgechromium":
        print("  Fenêtre : WebView2 (moteur d'Edge) introuvable sur ce PC.")
        return False
    return True


def ouvrir_fenetre(adresse, dossier_donnees, debogage=False):
    """Ouvre la fenêtre et rend la main quand elle est fermée. Faux si la fenêtre n'a pas pu s'ouvrir."""
    if not moteur_disponible():
        return False
    import webview

    chemin_memoire = dossier_donnees / "fenetre.json"
    memoire = lire_etat_memorise(chemin_memoire)
    if sys.platform == "win32":
        echelle = echelle_du_systeme()

        def barre_visible(x, y, largeur):
            return rectangle_visible((round(x * echelle), round(y * echelle), round((x + largeur) * echelle),
                                      round((y + HAUTEUR_BARRE_DE_TITRE) * echelle)))

        x, y, largeur, hauteur = geometrie_de_depart(
            memoire, lambda point: zone_de_travail_logique(point, echelle), barre_visible)
    else:
        x, y, largeur, hauteur = geometrie_de_depart(memoire, lambda point: None, lambda *position: True)

    webview.settings["ALLOW_FILE_URLS"] = False
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    api = ApiFenetre()
    fenetre = webview.create_window(
        TITRE_FENETRE, url=adresse + "?fenetre=1", js_api=api,
        width=largeur, height=hauteur, x=x, y=y, min_size=(LARGEUR_MINIMALE, HAUTEUR_MINIMALE),
        frameless=True, easy_drag=False, shadow=True, on_top=memoire.get("epingle", False),
        background_color=COULEUR_DE_FOND, text_select=False, zoomable=False)
    api._fenetre = fenetre
    etat_final = {"epingle": memoire.get("epingle", False)}
    for cle in ("x", "y", "largeur", "hauteur", "agrandie"):
        if cle in memoire:
            etat_final[cle] = memoire[cle]

    def avant_affichage(window):
        if FenetreWindows is None:
            return
        try:
            api._natif = FenetreWindows(int(window.native.Handle.ToInt64()))
            api._natif.habiller()
        except Exception as erreur:
            api._natif = None
            print(f"  Fenêtre : réglages Windows ignorés ({erreur.__class__.__name__}: {erreur}).")

    def apres_affichage():
        if memoire.get("agrandie") and api._natif is not None:
            api._natif.agrandir()

    def page_chargee():
        # La fenêtre ne montre que l'interface : un lien vers un autre site part dans le navigateur.
        try:
            actuelle = fenetre.get_current_url() or ""
        except Exception:
            return
        if actuelle.startswith(("https://", "http://")) and not actuelle.startswith(adresse):
            api.ouvrir_lien(actuelle)
            fenetre.load_url(adresse)

    def a_la_fermeture():
        etat_final["epingle"] = bool(fenetre.on_top)
        if api._natif is not None:
            geometrie = api._natif.etat_a_memoriser()
            if geometrie is not None:
                etat_final.update(geometrie)
        else:
            try:
                etat_final.update({"x": fenetre.x, "y": fenetre.y, "largeur": fenetre.width,
                                   "hauteur": fenetre.height, "agrandie": api._agrandie_hors_windows})
            except Exception:
                pass

    fenetre.events.before_show += avant_affichage
    fenetre.events.shown += apres_affichage
    fenetre.events.loaded += page_chargee
    fenetre.events.closing += a_la_fermeture

    options_demarrage = {"private_mode": False, "storage_path": str(dossier_donnees / "WebView2"), "debug": debogage}
    if sys.platform == "win32":
        options_demarrage["gui"] = "edgechromium"
    try:
        webview.start(**options_demarrage)
    except Exception as erreur:
        print(f"  Fenêtre : ouverture impossible ({erreur.__class__.__name__}: {erreur}).")
        return False
    ecrire_etat_memorise(chemin_memoire, etat_final)
    return True
