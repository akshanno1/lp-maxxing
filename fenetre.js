/* LPmaxxing · barre de titre de la fenêtre d'application (LPmaxxing.exe).
   L'application ouvre l'interface dans une fenêtre sans bordure (pywebview) avec l'adresse ?fenetre=1 : ce script
   dessine alors la barre de titre (déplacer, épingler, réduire, agrandir, fermer) et les bords pour redimensionner.
   Partout ailleurs (site public, navigateur), il ne fait rien.
   Les boutons appellent window.pywebview.api.<fonction> (classe ApiFenetre dans application/fenetre.py). */
(function () {
  'use strict';

  const HAUTEUR_BARRE = 34;                       // identique à HAUTEUR_BARRE_DE_TITRE dans fenetre.py
  const CLE_SESSION = 'lpmaxxing-fenetre';
  const DELAI_PYWEBVIEW_MS = 6000;
  const parametres = new URLSearchParams(location.search);
  const servieEnLocal = ['127.0.0.1', 'localhost'].includes(location.hostname);

  let modeFenetre = false;
  try {
    if (parametres.get('fenetre') === '1') sessionStorage.setItem(CLE_SESSION, '1');
    modeFenetre = sessionStorage.getItem(CLE_SESSION) === '1';
  } catch (erreur) {
    modeFenetre = parametres.get('fenetre') === '1';
  }
  if (parametres.has('fenetre')) {                 // adresse propre ; les autres paramètres (?dev=1) restent
    parametres.delete('fenetre');
    const reste = parametres.toString();
    history.replaceState(history.state, '', location.pathname + (reste ? '?' + reste : '') + location.hash);
  }
  if (!modeFenetre || !servieEnLocal) {
    window.LPMFenetre = { active: false };
    return;
  }

  const racine = document.documentElement;
  racine.classList.add('lpm-fenetre');
  racine.style.setProperty('--barre-fenetre', HAUTEUR_BARRE + 'px');

  // La page défile sous la barre (le corps devient la zone de défilement) : l'ascenseur commence sous la barre,
  // comme dans une application.
  const STYLE_PAGE = `
html.lpm-fenetre{height:100%;overflow:hidden;scrollbar-color:#5a1416 #0b0505;scrollbar-width:thin}
html.lpm-fenetre body{position:fixed;inset:var(--barre-fenetre) 0 0 0;height:auto;min-height:0;margin:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}`;

  const STYLE_BARRE = `
:host{all:initial;position:fixed;top:0;left:0;right:0;z-index:2147483000;height:${HAUTEUR_BARRE}px;view-transition-name:lpm-barre-fenetre}
*{box-sizing:border-box}
.barre{display:flex;align-items:stretch;height:100%;background:linear-gradient(#140808,#0b0505);border-bottom:1px solid rgba(227,18,27,.38);box-shadow:0 1px 0 rgba(0,0,0,.6),0 6px 18px rgba(0,0,0,.35);color:#f3e6d3;font:500 12px/1 Inter,system-ui,sans-serif;user-select:none;-webkit-user-select:none;cursor:default}
.titre{flex:1;display:flex;align-items:center;gap:9px;min-width:0;padding:0 12px;overflow:hidden;white-space:nowrap}
.sceau{width:18px;height:18px;flex:none;filter:drop-shadow(0 0 5px rgba(227,18,27,.55))}
.nom{font:400 15px/1 Anton,Impact,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:#f3e6d3}
.etoile{color:#e3121b;font-size:10px}
.ministere{font:600 11px/1.6 Oswald,"Arial Narrow",sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#b19d93;overflow:hidden;text-overflow:ellipsis}
.boutons{display:flex;flex:none}
button{all:unset;display:grid;place-items:center;width:46px;height:100%;color:rgba(243,230,211,.82);cursor:default;transition:background-color .12s ease,color .12s ease}
button svg{width:12px;height:12px;overflow:visible}
button:hover{background:rgba(243,230,211,.09);color:#f3e6d3}
button:active{background:rgba(243,230,211,.16)}
button:focus-visible{outline:2px solid #e3121b;outline-offset:-3px}
.fermer:hover{background:#e3121b;color:#fff}
.fermer:active{background:#b30d15}
.epingle svg{width:14px;height:14px;transform:rotate(45deg);transition:transform .18s ease}
.epingle[aria-pressed="true"],:host(.inactive) .epingle[aria-pressed="true"]{color:#e3121b}
.epingle[aria-pressed="true"] svg{transform:rotate(0deg)}
.epingle[aria-pressed="true"] .tete{fill:currentColor}
.restaurer{display:none}
:host(.agrandie) .agrandir-icone{display:none}
:host(.agrandie) .restaurer{display:block}
:host(.inactive) .barre{color:#8f7d74}
:host(.inactive) .nom{color:#b19d93}
:host(.inactive) .etoile{color:#8e0b10}
:host(.inactive) button{color:rgba(243,230,211,.45)}`;

  const STYLE_BORDS = `
:host{all:initial}
.bord{position:fixed;z-index:2147483001}
.n{top:0;left:10px;right:10px;height:4px;cursor:ns-resize}
.s{bottom:0;left:10px;right:10px;height:5px;cursor:ns-resize}
.w{left:0;top:10px;bottom:10px;width:5px;cursor:ew-resize}
.e{right:0;top:10px;bottom:10px;width:5px;cursor:ew-resize}
.nw{left:0;top:0;width:10px;height:10px;cursor:nwse-resize}
.se{right:0;bottom:0;width:12px;height:12px;cursor:nwse-resize}
.ne{right:0;top:0;width:10px;height:10px;cursor:nesw-resize}
.sw{left:0;bottom:0;width:12px;height:12px;cursor:nesw-resize}
:host(.cache) .bord{display:none}`;

  const ICONES = {
    epingle: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">'
      + '<path class="tete" d="M5.2 1.8h5.6l-.9 4.4 2.6 2.4H3.5l2.6-2.4z"/><path d="M8 8.6v5.8" stroke-linecap="round"/></svg>',
    reduire: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 6.5h10" stroke="currentColor" stroke-width="1.2"/></svg>',
    agrandir: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">'
      + '<rect class="agrandir-icone" x="1.5" y="1.5" width="9" height="9"/>'
      + '<g class="restaurer"><rect x="1.5" y="3.5" width="7" height="7"/><path d="M3.5 3.5v-2h7v7h-2"/></g></svg>',
    fermer: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" stroke-width="1.3"/></svg>'
  };

  let hoteBarre = null;
  let hoteBords = null;
  let boutonEpingle = null;
  let boutonAgrandir = null;
  let plateforme = '';

  function api() {
    return (window.pywebview && window.pywebview.api) || null;
  }

  function appeler(nom, ...argumentsFonction) {
    const fonctions = api();
    if (!fonctions || typeof fonctions[nom] !== 'function') return Promise.resolve(null);
    try {
      return Promise.resolve(fonctions[nom](...argumentsFonction)).catch(() => null);
    } catch (erreur) {
      return Promise.resolve(null);
    }
  }

  function appliquerEtat(etat) {
    if (!etat || !hoteBarre) return;
    if (etat.plateforme && etat.plateforme !== plateforme) {
      plateforme = etat.plateforme;
      // Hors Windows (tests sous Linux) : pywebview déplace lui-même la fenêtre ; pas de bords maison.
      hoteBarre.classList.toggle('pywebview-drag-region', plateforme !== 'win32');
    }
    const agrandie = Boolean(etat.agrandie);
    hoteBarre.classList.toggle('agrandie', agrandie);
    racine.classList.toggle('lpm-fenetre-agrandie', agrandie);
    boutonAgrandir.title = agrandie ? 'Restaurer' : 'Agrandir';
    boutonAgrandir.setAttribute('aria-label', boutonAgrandir.title);
    const epinglee = Boolean(etat.epingle);
    boutonEpingle.setAttribute('aria-pressed', String(epinglee));
    boutonEpingle.title = epinglee ? 'Ne plus garder au premier plan' : 'Garder au premier plan (à côté du client)';
    boutonEpingle.setAttribute('aria-label', boutonEpingle.title);
    if (hoteBords) hoteBords.classList.toggle('cache', agrandie || plateforme !== 'win32');
  }

  function construireBarre() {
    hoteBarre = document.createElement('div');
    hoteBarre.id = 'lpm-barre-fenetre';
    const ombre = hoteBarre.attachShadow({ mode: 'open' });
    ombre.innerHTML = `<style>${STYLE_BARRE}</style>
<div class="barre" role="banner">
  <div class="titre">
    <svg class="sceau" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" fill="#1c0606" stroke="#e3121b" stroke-width="8"/><path d="M50 18 L58.4 40.5 L83.3 41.1 L63.5 56.3 L70.6 80.2 L50 66 L29.4 80.2 L36.5 56.3 L16.7 41.1 L41.6 40.5Z" fill="#e3121b" stroke="#f3e6d3" stroke-width="5" stroke-linejoin="round"/></svg>
    <span class="nom">LPmaxxing</span><span class="etoile" aria-hidden="true">★</span><span class="ministere">Ministère de l'Elo</span>
  </div>
  <div class="boutons">
    <button type="button" class="epingle" data-action="epingle" aria-pressed="false">${ICONES.epingle}</button>
    <button type="button" class="reduire" data-action="reduire" title="Réduire" aria-label="Réduire">${ICONES.reduire}</button>
    <button type="button" class="agrandir" data-action="agrandir" title="Agrandir" aria-label="Agrandir">${ICONES.agrandir}</button>
    <button type="button" class="fermer" data-action="fermer" title="Fermer LPmaxxing" aria-label="Fermer LPmaxxing">${ICONES.fermer}</button>
  </div>
</div>`;
    boutonEpingle = ombre.querySelector('.epingle');
    boutonAgrandir = ombre.querySelector('.agrandir');
    boutonEpingle.title = 'Garder au premier plan (à côté du client)';

    const actions = {
      epingle: () => appeler('basculer_epingle').then(appliquerEtat),
      reduire: () => appeler('reduire'),
      agrandir: () => appeler('basculer_agrandissement').then(appliquerEtat),
      fermer: () => appeler('fermer')
    };
    ombre.querySelector('.boutons').addEventListener('click', (evenement) => {
      const bouton = evenement.target.closest('button[data-action]');
      if (bouton) actions[bouton.dataset.action]();
    });

    const titre = ombre.querySelector('.titre');
    titre.addEventListener('mousedown', (evenement) => {
      if (evenement.button !== 0 || evenement.detail > 1 || plateforme !== 'win32') return;
      evenement.preventDefault();
      appeler('commencer_deplacement').then(appliquerEtat);
    });
    titre.addEventListener('dblclick', () => appeler('basculer_agrandissement').then(appliquerEtat));
    document.body.prepend(hoteBarre);
  }

  function construireBords() {
    hoteBords = document.createElement('div');
    hoteBords.id = 'lpm-bords-fenetre';
    hoteBords.className = 'cache';
    const ombre = hoteBords.attachShadow({ mode: 'open' });
    ombre.innerHTML = `<style>${STYLE_BORDS}</style>`
      + ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((direction) => `<div class="bord ${direction}" data-direction="${direction}"></div>`).join('');
    ombre.addEventListener('mousedown', (evenement) => {
      const bord = evenement.target.closest('[data-direction]');
      if (!bord || evenement.button !== 0) return;
      evenement.preventDefault();
      appeler('commencer_redimensionnement', bord.dataset.direction).then(appliquerEtat);
    });
    document.body.append(hoteBords);
  }

  // Les liens vers d'autres sites s'ouvrent dans le navigateur, la fenêtre reste sur l'interface.
  document.addEventListener('click', (evenement) => {
    const lien = evenement.composedPath().find((element) => element instanceof HTMLAnchorElement && element.href);
    if (!lien) return;
    let adresse;
    try { adresse = new URL(lien.href, location.href); } catch (erreur) { return; }
    if (adresse.origin === location.origin || !/^https?:$/.test(adresse.protocol)) return;
    evenement.preventDefault();
    appeler('ouvrir_lien', adresse.href);
  }, true);

  window.addEventListener('blur', () => hoteBarre && hoteBarre.classList.add('inactive'));
  window.addEventListener('focus', () => hoteBarre && hoteBarre.classList.remove('inactive'));

  // Place réservée dès maintenant (le script est dans <head>) : la page ne saute pas quand la barre apparaît.
  const stylePage = document.createElement('style');
  stylePage.textContent = STYLE_PAGE;
  (document.head || racine).append(stylePage);

  function demarrer() {
    construireBarre();
    construireBords();
    // Les pages écoutent le défilement de window (placement du menu des champions) : on relaie celui du corps.
    document.body.addEventListener('scroll', () => window.dispatchEvent(new Event('scroll')), { passive: true });
    if (!document.hasFocus()) hoteBarre.classList.add('inactive');

    let pret = false;
    const quandPret = () => {
      if (pret) return;
      pret = true;
      appeler('infos').then(appliquerEtat);
    };
    if (api() && typeof api().infos === 'function') quandPret();
    else window.addEventListener('pywebviewready', quandPret, { once: true });
    // Ouverte avec ?fenetre=1 dans un vrai navigateur : pas de pywebview, on retire la barre.
    setTimeout(() => {
      if (pret || api()) return;
      hoteBarre.remove();
      hoteBords.remove();
      racine.classList.remove('lpm-fenetre');
      racine.style.removeProperty('--barre-fenetre');
      stylePage.remove();
      try { sessionStorage.removeItem(CLE_SESSION); } catch (erreur) { /* rien */ }
    }, DELAI_PYWEBVIEW_MS);
  }

  window.LPMFenetre = { active: true, appliquerEtat };
  if (document.body) demarrer();
  else document.addEventListener('DOMContentLoaded', demarrer, { once: true });
})();
