'use strict';
/* Dossier du citoyen-joueur, partagé par l'accueil (index.html) et la draft (draft.html).
   Contient les grades et leurs médailles, la lecture et l'écriture du profil (localStorage),
   et l'onglet « Dossier » rangé sur le bord droit de l'écran.
   Tout est exposé dans window.LPMDossier pour ne pas entrer en conflit avec les noms des pages. */
(function () {
  const LEVEL_STORAGE_KEY = 'lpmaxxing-niveau-v1';   // lu aussi par le moteur de la draft
  const PROFILE_STORAGE_KEY = 'lpmaxxing-profil-v1';
  const ALL_LEVELS = 'Tous niveaux';
  const RANKS = [
    { name: 'Fer',      colour: '#8a7f78' },
    { name: 'Bronze',   colour: '#b8703c' },
    { name: 'Argent',   colour: '#c3c8ce' },
    { name: 'Or',       colour: '#e0b43a' },
    { name: 'Platine',  colour: '#46b3a8' },
    { name: 'Émeraude', colour: '#2fb26e' },
    { name: 'Diamant',  colour: '#6ea6f0' },
    { name: 'Master+',  colour: '#c04ee0' },
  ];
  const ROLES = ['Top', 'Jungle', 'Mid', 'ADC', 'Support'];
  const REGIONS = ['EUW', 'EUNE', 'NA', 'KR', 'BR', 'LAN', 'LAS', 'OCE', 'TR', 'RU', 'JP'];
  const DEFAULT_REGION = 'EUW';

  // Médaille du Parti dessinée ici (les emblèmes officiels de Riot ne sont pas utilisés).
  // Plus le grade est haut, plus le disque a de pointes de rayonnement.
  function rankEmblemMarkup(rankIndex) {
    const { colour } = RANKS[rankIndex];
    const burstPointCount = 8 + rankIndex;
    const burstPoints = [];
    for (let pointIndex = 0; pointIndex < burstPointCount * 2; pointIndex++) {
      const radius = pointIndex % 2 === 0 ? 47 : 40;
      const angle = (pointIndex / (burstPointCount * 2)) * 2 * Math.PI - Math.PI / 2;
      burstPoints.push((50 + radius * Math.cos(angle)).toFixed(1) + ',' + (50 + radius * Math.sin(angle)).toFixed(1));
    }
    const starPoints = [];
    for (let pointIndex = 0; pointIndex < 10; pointIndex++) {
      const radius = pointIndex % 2 === 0 ? 20 : 8.5;
      const angle = (pointIndex / 10) * 2 * Math.PI - Math.PI / 2;
      starPoints.push((50 + radius * Math.cos(angle)).toFixed(1) + ',' + (50 + radius * Math.sin(angle)).toFixed(1));
    }
    return '<svg viewBox="0 0 100 100" aria-hidden="true">'
      + '<polygon points="' + burstPoints.join(' ') + '" fill="#1c0606" stroke="' + colour + '" stroke-width="3" stroke-linejoin="round"/>'
      + '<circle cx="50" cy="50" r="31" fill="none" stroke="' + colour + '" stroke-width="2"/>'
      + '<polygon points="' + starPoints.join(' ') + '" fill="' + colour + '" stroke="#f3e6d3" stroke-width="1.2" stroke-linejoin="round"/>'
      + '</svg>';
  }

  /* ---------- Profil enregistré sur l'appareil ---------- */
  function readProfile() {
    try {
      const profile = JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) || 'null');
      if (profile && profile.pseudo && RANKS.some(rank => rank.name === profile.level) && ROLES.includes(profile.role)) return profile;
    } catch (error) { /* profil illisible : on repart d'une fiche vierge */ }
    return null;
  }
  function writeProfile(profile) {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
      localStorage.setItem(LEVEL_STORAGE_KEY, profile.level);
    } catch (error) { /* stockage indisponible : le profil vaut pour cette visite seulement */ }
  }
  function clearProfile() {
    try { localStorage.removeItem(PROFILE_STORAGE_KEY); } catch (error) { /* rien à effacer */ }
  }

  /* ---------- Onglet « Dossier » sur le bord droit ---------- */
  function injectTabStyle() {
    if (document.getElementById('dossier-tab-style')) return;
    const style = document.createElement('style');
    style.id = 'dossier-tab-style';
    style.textContent =
      '.dossier-tab{position:fixed;z-index:20;right:0;top:50%;display:none;align-items:center;gap:10px;padding:12px 8px 12px 10px;border:0;border-radius:10px 0 0 10px;'
      + 'background:linear-gradient(90deg,#b8935a,#c9a56a);color:#2a1a10;cursor:pointer;text-decoration:none;box-shadow:-4px 6px 18px rgba(0,0,0,.55);'
      + 'writing-mode:vertical-rl;transform:translate(26px,-50%);transition:transform .25s ease}'
      + '.dossier-tab.shown{display:flex;animation:dossier-tab-in .5s ease-out both}'
      + '.dossier-tab:hover,.dossier-tab:focus-visible{transform:translate(0,-50%)}'
      + '.dossier-tab.shown:hover,.dossier-tab.shown:focus-visible{animation:none}'
      + '.dossier-tab:focus-visible{outline:2px solid #f3e6d3;outline-offset:-4px}'
      + '.dossier-tab-text{font:600 14px/1 Oswald,"Arial Narrow",sans-serif;letter-spacing:.12em;text-transform:uppercase;white-space:nowrap;max-height:60vh;overflow:hidden;text-overflow:ellipsis}'
      + '.dossier-tab-medal{width:34px;height:34px;writing-mode:horizontal-tb;flex:none}'
      + '.dossier-tab-medal svg{width:100%;height:100%}'
      + '@keyframes dossier-tab-in{from{opacity:0;transform:translate(90px,-50%)}to{opacity:1;transform:translate(26px,-50%)}}'
      // sur mobile, l'onglet descend en bas de l'écran pour ne pas cacher le texte central
      + '@keyframes dossier-tab-fade{from{opacity:0}to{opacity:1}}'
      + '@media (max-width:720px){.dossier-tab{top:auto;bottom:18px;transform:translate(26px,0)}'
      + '.dossier-tab:hover,.dossier-tab:focus-visible{transform:translate(0,0)}.dossier-tab.shown{animation-name:dossier-tab-fade}}'
      + '@media (prefers-reduced-motion:reduce){.dossier-tab.shown{animation:none}}';
    document.head.appendChild(style);
  }

  // options.href : l'onglet est un lien (page de draft) ; options.onClick : un bouton (accueil).
  function createTab(options) {
    injectTabStyle();
    const element = document.createElement(options.href ? 'a' : 'button');
    element.className = 'dossier-tab';
    if (options.href) element.href = options.href;
    else element.type = 'button';
    element.innerHTML = '<span class="dossier-tab-medal" aria-hidden="true"></span><span class="dossier-tab-text">Dossier</span>';
    if (options.onClick) element.addEventListener('click', options.onClick);
    document.body.appendChild(element);
    const medal = element.querySelector('.dossier-tab-medal');
    const text = element.querySelector('.dossier-tab-text');
    return {
      element,
      render(profile) {
        const rankIndex = profile ? RANKS.findIndex(rank => rank.name === profile.level) : -1;
        medal.innerHTML = rankIndex >= 0 ? rankEmblemMarkup(rankIndex) : '';
        text.textContent = profile ? 'Dossier · ' + profile.pseudo : 'Dossier à établir';
        element.setAttribute('aria-label', profile ? 'Rouvrir ton dossier pour le modifier' : 'Établir ton dossier');
      },
      show() { element.classList.add('shown'); },
      hide() { element.classList.remove('shown'); },
    };
  }

  window.LPMDossier = {
    LEVEL_STORAGE_KEY, PROFILE_STORAGE_KEY, ALL_LEVELS, RANKS, ROLES, REGIONS, DEFAULT_REGION,
    rankEmblemMarkup, readProfile, writeProfile, clearProfile, createTab,
  };
})();
