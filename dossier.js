'use strict';
/* Dossier du citoyen-joueur, partagé par l'accueil (index.html) et la draft (draft.html).
   - les grades et leurs médailles, la lecture et l'écriture du profil (localStorage) ;
   - la fiche d'identification (tampon VALIDE compris), ouverte en surcouche sur la page courante :
     on la remplit ou on la modifie sans jamais changer de page ;
   - l'onglet « Dossier » rangé sur le bord droit, d'où la fiche sort et où elle retourne.
   La fiche vit dans un Shadow DOM : ses styles ne touchent pas la page, et ceux de la page ne la touchent pas.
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
  // Numéro de dossier stable, déduit du nom : le même citoyen retrouve toujours le même numéro.
  function fileNumberFor(pseudo) {
    let hash = 0;
    for (const character of pseudo) hash = (hash * 31 + character.charCodeAt(0)) % 10000;
    return 'LP-' + String(hash).padStart(4, '0');
  }
  function todayLabel() {
    return new Date().toLocaleDateString('fr-FR');
  }

  /* ---------- Onglet « Dossier » sur le bord droit ---------- */
  function injectTabStyle() {
    if (document.getElementById('dossier-tab-style')) return;
    const style = document.createElement('style');
    style.id = 'dossier-tab-style';
    style.textContent =
      '.dossier-tab{position:fixed;z-index:20;right:0;top:50%;display:none;align-items:center;gap:10px;padding:12px 8px 12px 10px;border:0;border-radius:10px 0 0 10px;'
      + 'background:linear-gradient(90deg,#b8935a,#c9a56a);color:#2a1a10;cursor:pointer;text-decoration:none;box-shadow:-4px 6px 18px rgba(0,0,0,.55);'
      + 'writing-mode:vertical-rl;transform:translate(26px,-50%);transition:transform .25s ease;view-transition-name:dossier-tab}'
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

  function createTab(options) {
    injectTabStyle();
    const element = document.createElement('button');
    element.className = 'dossier-tab';
    element.type = 'button';
    element.innerHTML = '<span class="dossier-tab-medal" aria-hidden="true"></span><span class="dossier-tab-text">Dossier</span>';
    element.addEventListener('click', options.onClick);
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

  /* ---------- Fiche d'identification (surcouche) ---------- */
  const SHEET_FONTS_URL = 'https://fonts.googleapis.com/css2?family=Special+Elite&family=Caveat:wght@600;700&display=swap';
  function ensureSheetFonts() {
    const alreadyLoaded = [...document.querySelectorAll('link[rel="stylesheet"]')].some(link => link.href.includes('Special+Elite'));
    if (alreadyLoaded) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = SHEET_FONTS_URL;
    document.head.appendChild(link);
  }

  const SHEET_CSS = `
:host{all:initial;--paper:#f1e4cd;--paper-ink:#1b1311;--paper-muted:#6b5a50;--pen:#1a2a5e;--red:#e3121b;--blood:#8e0b10;--ink:#f3e6d3;--muted:#b19d93}
*{box-sizing:border-box;min-width:0}
button,input,select{font:inherit;color:inherit}
.layer{position:fixed;inset:var(--barre-fenetre,0px) 0 0;z-index:30;display:flex;overflow:auto;overscroll-behavior:contain;padding:18px;background:rgba(5,2,2,.82);backdrop-filter:blur(2px);
  font:15px/1.45 Inter,system-ui,sans-serif;color:var(--ink);transition:opacity .35s ease}
.layer.is-filed{opacity:0;pointer-events:none}
.layer.no-anim,.layer.no-anim .sheet{transition:none}
/* la fiche sort de l'onglet en ralentissant, puis y retourne en accélérant */
.sheet{position:relative;width:min(780px,100%);margin:auto;background:
    radial-gradient(ellipse at 12% 8%,rgba(255,255,255,.35),transparent 55%),
    radial-gradient(ellipse at 90% 95%,rgba(120,80,40,.18),transparent 55%),
    var(--paper);
  color:var(--paper-ink);font:15px/1.4 "Special Elite","Courier New",monospace;transform:rotate(-.6deg);
  box-shadow:0 2px 0 #d8c8a8,0 18px 50px rgba(0,0,0,.7);transition:transform .55s cubic-bezier(.2,.8,.2,1),opacity .35s ease}
.sheet.fly{transform:translate(52vw,0) rotate(11deg) scale(.16);opacity:0;transition:transform .7s cubic-bezier(.45,0,.75,.35),opacity .7s ease}
.sheet.thud{animation:thud .38s ease-out}
@keyframes thud{0%{transform:rotate(-.6deg) translateY(0)}28%{transform:rotate(-.6deg) translateY(9px) scale(.992)}60%{transform:rotate(-.9deg) translateY(-2px)}100%{transform:rotate(-.6deg) translateY(0)}}
.sheet.is-stamping{pointer-events:none}
.clip{position:absolute;top:-16px;left:34px;width:26px;height:74px;z-index:3;pointer-events:none}
.letterhead{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 22px;background:#0b0505;border-bottom:5px solid var(--red)}
.letterhead-logo{display:block;width:auto;height:84px}
.letterhead-text{text-align:right;color:var(--ink)}
.ministry{margin:0;font:400 24px/1.05 Anton,Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase}
.dept{margin:4px 0 0;font:500 12px/1.3 Oswald,"Arial Narrow",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.file-number{margin:6px 0 0;font:700 15px/1 "Special Elite","Courier New",monospace;letter-spacing:.08em;color:var(--red)}
.sheet-body{position:relative;padding:20px 26px 24px}
.sheet-title{margin:0 0 2px;font:700 24px/1.1 Oswald,"Arial Narrow",sans-serif;letter-spacing:.06em;text-transform:uppercase}
.sheet-sub{margin:0 0 16px;font-size:12px;color:var(--paper-muted)}
.sheet-close{position:absolute;top:-16px;right:-16px;z-index:6;width:40px;height:40px;display:none;place-items:center;padding:0;background:var(--red);border:2px solid #0b0505;border-radius:50%;color:#fff;cursor:pointer;box-shadow:2px 3px 0 #0b0505}
.sheet-close:hover{background:#ff2a33}
.sheet-close.shown{display:grid}
.sheet-close:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.columns{display:grid;grid-template-columns:168px minmax(0,1fr);gap:22px;margin-bottom:14px}
.photo{display:flex;flex-direction:column;gap:6px;align-items:center}
.photo-frame{position:relative;width:150px;height:170px;display:grid;place-items:center;padding:8px;background:#e7d8bb;border:2px dashed #7a6656;cursor:pointer;color:#7a6656;font:400 54px/1 Anton,Impact,sans-serif}
.photo-frame:hover{border-color:var(--red);color:var(--red)}
.photo-frame.filled{border-style:solid;border-color:var(--paper-ink);background:#d9c8a6}
.photo-frame svg{width:100%;height:100%}
.photo-frame .corner{position:absolute;right:-2px;bottom:-2px;width:0;height:0;border-style:solid;border-width:0 0 16px 16px;border-color:transparent transparent #cdb98f transparent}
.photo-caption{font:600 11px/1.2 Oswald,"Arial Narrow",sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--paper-muted);text-align:center}
.photo-name{font:700 22px/1 Caveat,cursive;color:var(--pen);min-height:22px}
.field{display:flex;flex-direction:column;gap:2px;margin-bottom:14px}
.field>label,.field>.legend{font:600 11px/1.2 Oswald,"Arial Narrow",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--paper-muted)}
.line-input{width:100%;padding:0 4px 1px;background:transparent;border:0;border-bottom:2px solid #3a2c26;border-radius:0;font:700 28px/1.15 Caveat,cursive;color:var(--pen)}
.line-input:focus{outline:0;border-bottom-color:var(--red);background:rgba(227,18,27,.05)}
.line-input::placeholder{color:#8f7f72}
select.line-input{appearance:none;cursor:pointer;background:transparent url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='7'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%231b1311' stroke-width='2'/%3E%3C/svg%3E") no-repeat right 6px center}
select.line-input option{font:600 16px Inter,sans-serif;color:#1b1311;background:#f1e4cd}
.roles{display:flex;flex-wrap:wrap;gap:6px 14px;padding-top:4px}
.role-choice{position:relative;display:flex;align-items:center;gap:7px;cursor:pointer;font:400 14px/1 "Special Elite","Courier New",monospace;text-transform:uppercase}
.role-choice input{position:absolute;opacity:0;width:1px;height:1px}
.role-box{position:relative;width:22px;height:22px;border:2px solid #3a2c26;background:rgba(255,255,255,.35)}
.role-box::after{content:"✕";position:absolute;inset:-5px 0 0 3px;font:700 26px/1 Caveat,cursive;color:var(--pen);opacity:0;transform:scale(.4) rotate(-12deg);transition:opacity .12s,transform .12s}
.role-choice input:checked+.role-box::after{opacity:1;transform:scale(1) rotate(-6deg)}
.role-choice input:focus-visible+.role-box{outline:2px solid var(--red);outline-offset:2px}
.role-choice:hover .role-box{border-color:var(--red)}
.rank-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:2px 0 16px;padding:12px;background:#e7d8bb;border:1px solid #bba784}
.rank-grid[hidden]{display:none}
.rank-option{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px 6px;background:rgba(255,255,255,.35);border:2px solid transparent;cursor:pointer;font:600 12px/1.1 Oswald,"Arial Narrow",sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--paper-ink)}
.rank-option svg{width:58px;height:58px}
.rank-option:hover{border-color:var(--rank-colour,var(--red))}
.rank-option[aria-pressed=true]{border-color:var(--paper-ink);background:rgba(255,255,255,.7)}
.rank-option:focus-visible,.photo-frame:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.status-line{display:flex;flex-wrap:wrap;gap:6px 22px;margin:2px 0 18px;padding:8px 0;border-block:1px dashed #9c8a74;font-size:12px;color:var(--paper-muted);text-transform:uppercase;letter-spacing:.06em}
.status-line strong{color:var(--paper-ink);font-weight:400}
.oath{margin:0 0 12px;font-size:13px}
.sign-row{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px}
.signature{flex:1;min-width:200px}
.signature-line{min-height:42px;border-bottom:2px solid #3a2c26;font:700 34px/1.2 Caveat,cursive;color:var(--pen);transform:rotate(-2deg);transform-origin:left bottom;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.signature-caption{margin-top:3px;font:600 11px/1.2 Oswald,"Arial Narrow",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--paper-muted)}
.submit{min-height:52px;padding:0 24px;background:var(--red);border:2px solid #0b0505;color:#fff;cursor:pointer;font:400 20px/1 Anton,Impact,sans-serif;letter-spacing:.06em;text-transform:uppercase;box-shadow:4px 4px 0 #0b0505}
.submit:hover:not(:disabled){background:#ff2a33}
.submit:active:not(:disabled){transform:translate(2px,2px);box-shadow:2px 2px 0 #0b0505}
.submit:disabled{background:#a89a8a;color:#e9dfd0;cursor:not-allowed;box-shadow:none}
.submit:focus-visible{outline:3px solid var(--paper-ink);outline-offset:3px}
.missing{margin:8px 0 0;min-height:18px;font-size:12px;color:var(--blood)}
.privacy{margin:10px 0 0;font-size:11px;color:var(--paper-muted)}
.stamp{position:absolute;left:50%;top:54%;z-index:5;width:min(360px,70%);aspect-ratio:1;display:none;place-items:center;border:14px solid var(--red);color:var(--red);font:400 clamp(54px,12vw,108px)/1 Anton,Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase;mix-blend-mode:multiply;filter:url(#ink);transform:translate(-50%,-50%) rotate(-12deg);pointer-events:none}
.stamp::before{content:"";position:absolute;inset:10px;border:3px solid var(--red)}
.stamp::after{content:"MINISTÈRE DE L'ELO";position:absolute;left:0;right:0;bottom:15%;text-align:center;font:600 clamp(11px,2.4vw,17px)/1 Oswald,"Arial Narrow",sans-serif;letter-spacing:.3em}
.sheet.stamped .stamp{display:grid;animation:stamp-drop .7s cubic-bezier(.3,.7,.35,1) both}
@keyframes stamp-drop{0%{opacity:0;transform:translate(-50%,-50%) rotate(-12deg) scale(3.6)}55%{opacity:1;transform:translate(-50%,-50%) rotate(-12deg) scale(1)}68%{transform:translate(-50%,-50%) rotate(-12deg) scale(.94)}100%{opacity:.92;transform:translate(-50%,-50%) rotate(-12deg) scale(1)}}
.layer.shake{animation:shake .3s linear}
@keyframes shake{0%,100%{transform:translate(0,0)}20%{transform:translate(-5px,3px)}40%{transform:translate(4px,-4px)}60%{transform:translate(-3px,-2px)}80%{transform:translate(2px,3px)}}
@media (max-width:720px){
  .columns{grid-template-columns:minmax(0,1fr)}
  .photo{flex-direction:row;align-items:center;justify-content:flex-start;gap:14px}
  .photo-frame{width:110px;height:126px;font-size:40px;flex:none}
  .photo-caption{text-align:left}
  .letterhead-logo{height:60px}
  .ministry{font-size:18px}
  .rank-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .sheet-body{padding:16px 16px 20px}
  .sheet.fly{transform:translate(40vw,45vh) rotate(11deg) scale(.16)}
  .sheet-close{top:8px;right:8px}
}
@media (prefers-reduced-motion:reduce){
  .layer.shake,.sheet.thud{animation:none}
  .sheet,.sheet.fly,.layer{transition:none}
  .sheet.stamped .stamp{animation:none;opacity:.92}
}`;

  const SHEET_MARKUP = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
  <defs>
    <!-- encre de tampon : bords irréguliers et manques de matière -->
    <filter id="ink" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="noise"/>
      <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -9 5.4" result="speckle"/>
      <feComposite in="SourceGraphic" in2="speckle" operator="in" result="worn"/>
      <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="3" result="warp"/>
      <feDisplacementMap in="worn" in2="warp" scale="5"/>
    </filter>
  </defs>
</svg>
<div class="layer is-filed no-anim" id="dossier-layer" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
  <form class="sheet fly" id="sheet" autocomplete="off" novalidate>
    <svg class="clip" viewBox="0 0 26 74" aria-hidden="true"><path d="M5 60 V14 Q5 3 13 3 Q21 3 21 14 V62 Q21 71 13 71 Q8 71 8 64 V20" fill="none" stroke="#9a9fa6" stroke-width="3" stroke-linecap="round"/></svg>
    <button class="sheet-close" id="sheet-close" type="button" aria-label="Fermer le dossier sans rien changer" title="Fermer sans rien changer"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button>
    <div class="letterhead">
      <img class="letterhead-logo" src="logo.png" alt="LPmaxxing">
      <div class="letterhead-text">
        <p class="ministry">Ministère de l'Elo</p>
        <p class="dept">Direction de la Draft · Formulaire LP-25</p>
        <p class="file-number" id="file-number">DOSSIER N° LP-0000</p>
      </div>
    </div>
    <div class="sheet-body">
      <h2 class="sheet-title" id="sheet-title">Fiche d'identification du citoyen-joueur</h2>
      <p class="sheet-sub">À remplir en lettres lisibles. Toute omission sera notée.</p>
      <div class="columns">
        <div class="photo">
          <button class="photo-frame" id="photo-frame" type="button" aria-expanded="false" aria-controls="rank-grid" aria-label="Choisir ton grade">?<span class="corner"></span></button>
          <div>
            <div class="photo-caption">Grade (photo)</div>
            <div class="photo-name" id="photo-name"></div>
          </div>
        </div>
        <div>
          <div class="field">
            <label for="field-pseudo">Nom du citoyen-joueur (Riot ID)</label>
            <input class="line-input" id="field-pseudo" name="pseudo" type="text" maxlength="40" placeholder="Nom#TAG" spellcheck="false">
          </div>
          <div class="field">
            <span class="legend" id="legend-role">Poste principal</span>
            <div class="roles" role="radiogroup" aria-labelledby="legend-role" id="roles"></div>
          </div>
          <div class="field">
            <label for="field-region">Région d'affectation</label>
            <select class="line-input" id="field-region" name="region"></select>
          </div>
        </div>
      </div>
      <div class="rank-grid" id="rank-grid" hidden></div>
      <div class="status-line">
        <span>Statut : <strong>en observation</strong></span>
        <span>Enrôlé le : <strong id="enrol-date">--/--/----</strong></span>
        <span>Dossier ouvert par : <strong>Ministère de l'Elo</strong></span>
      </div>
      <p class="oath">Je déclare sur l'honneur que ces renseignements sont exacts. Le Parti en prend note.</p>
      <div class="sign-row">
        <div class="signature">
          <div class="signature-line" id="signature-line"></div>
          <div class="signature-caption">Signature du citoyen-joueur</div>
        </div>
        <button class="submit" id="submit" type="submit" disabled>Soumettre au Ministère</button>
      </div>
      <p class="missing" id="missing" role="status"></p>
      <p class="privacy">Le Ministère ne conserve rien : ce dossier reste sur cet appareil et n'est envoyé à personne.</p>
      <div class="stamp" aria-hidden="true">Valide</div>
    </div>
  </form>
</div>`;

  const STAMP_IMPACT_DELAY_MS = 400;          // le tampon touche la feuille à 55 % de son animation (0,7 s)
  const FIRST_FILE_AWAY_DELAY_MS = 2300;      // première fois : on laisse savourer le tampon
  const EDIT_FILE_AWAY_DELAY_MS = 1300;       // modification : on va plus vite
  const FLY_DURATION_MS = 700;
  const STAMP_VERTICAL_POSITION = 0.54;       // même valeur que top:54% du tampon dans la feuille

  // options.onSaved(profile) : appelé dès que le dossier est tamponné (la page peut se mettre à jour dessous).
  // options.onOpenChange(isOpen) : appelé quand la fiche s'ouvre ou se range.
  function mountSheet(options = {}) {
    ensureSheetFonts();
    const host = document.createElement('div');
    host.id = 'dossier-host';
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>' + SHEET_CSS + '</style>' + SHEET_MARKUP;

    const byId = id => root.getElementById(id);
    const layer = byId('dossier-layer');
    const sheet = byId('sheet');
    const fieldPseudo = byId('field-pseudo');
    const fieldRegion = byId('field-region');
    const rolesGroup = byId('roles');
    const photoFrame = byId('photo-frame');
    const photoName = byId('photo-name');
    const rankGrid = byId('rank-grid');
    const signatureLine = byId('signature-line');
    const submitButton = byId('submit');
    const missingMessage = byId('missing');
    const closeButton = byId('sheet-close');
    const fileNumberElement = byId('file-number');
    const enrolDateElement = byId('enrol-date');
    const tab = createTab({ onClick: () => open(false) });

    let savedProfile = readProfile();
    let draftLevel = null;
    let isOpen = false;
    let focusBeforeOpening = null;

    rolesGroup.innerHTML = ROLES.map(role =>
      '<label class="role-choice"><input type="radio" name="role" value="' + role + '"><span class="role-box"></span>' + role + '</label>').join('');
    fieldRegion.innerHTML = REGIONS.map(region => '<option value="' + region + '">' + region + '</option>').join('');
    rankGrid.innerHTML = RANKS.map((rank, rankIndex) =>
      '<button class="rank-option" type="button" data-level="' + rank.name + '" style="--rank-colour:' + rank.colour + '" aria-pressed="false">'
      + rankEmblemMarkup(rankIndex) + '<span>' + rank.name + '</span></button>').join('');
    layer.inert = true;

    function setRankGridOpen(isGridOpen) {
      rankGrid.hidden = !isGridOpen;
      photoFrame.setAttribute('aria-expanded', String(isGridOpen));
    }
    function renderGrade() {
      const rankIndex = RANKS.findIndex(rank => rank.name === draftLevel);
      if (rankIndex >= 0) {
        photoFrame.classList.add('filled');
        photoFrame.innerHTML = rankEmblemMarkup(rankIndex) + '<span class="corner"></span>';
        photoName.textContent = draftLevel;
      } else {
        photoFrame.classList.remove('filled');
        photoFrame.innerHTML = '?<span class="corner"></span>';
        photoName.textContent = '';
      }
      rankGrid.querySelectorAll('.rank-option').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.level === draftLevel));
      });
    }
    function selectedRole() {
      const checked = rolesGroup.querySelector('input:checked');
      return checked ? checked.value : '';
    }
    // Liste ce qu'il reste à remplir ; le bouton n'est actif que lorsque la liste est vide.
    function missingFields() {
      const missing = [];
      if (!fieldPseudo.value.trim()) missing.push('nom');
      if (!draftLevel) missing.push('grade');
      if (!selectedRole()) missing.push('poste');
      return missing;
    }
    function refreshSheet() {
      const pseudo = fieldPseudo.value.trim();
      signatureLine.textContent = pseudo;
      fileNumberElement.textContent = 'DOSSIER N° ' + (pseudo ? fileNumberFor(pseudo) : 'LP-0000');
      const missing = missingFields();
      submitButton.disabled = missing.length > 0;
      missingMessage.textContent = missing.length ? 'À compléter : ' + missing.join(', ') + '.' : '';
    }
    function fillFormFrom(profile) {
      fieldPseudo.value = profile ? profile.pseudo : '';
      fieldRegion.value = profile && REGIONS.includes(profile.region) ? profile.region : DEFAULT_REGION;
      rolesGroup.querySelectorAll('input').forEach(input => { input.checked = Boolean(profile) && input.value === profile.role; });
      draftLevel = profile ? profile.level : null;
      enrolDateElement.textContent = profile ? profile.enrolledOn : todayLabel();
      renderGrade();
      refreshSheet();
    }

    function setOpenState(nextIsOpen) {
      isOpen = nextIsOpen;
      layer.inert = !nextIsOpen;
      document.documentElement.style.overflow = nextIsOpen ? 'hidden' : '';   // la page ne défile pas sous la fiche
      if (options.onOpenChange) options.onOpenChange(nextIsOpen);
    }

    function open(withoutAnimation) {
      if (isOpen) return;
      focusBeforeOpening = document.activeElement;
      tab.hide();
      fillFormFrom(savedProfile);
      setRankGridOpen(false);
      closeButton.classList.toggle('shown', Boolean(savedProfile));
      if (withoutAnimation) layer.classList.add('no-anim');
      layer.classList.remove('is-filed');
      sheet.classList.remove('fly');
      if (withoutAnimation) requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.remove('no-anim')));
      setOpenState(true);
      fieldPseudo.focus({ preventScroll: true });
    }

    function fileAway() {
      sheet.classList.add('fly');
      layer.classList.add('is-filed');
      setOpenState(false);
      setTimeout(() => {
        sheet.classList.remove('stamped', 'thud', 'is-stamping');
        tab.render(savedProfile);
        tab.show();
        const returnFocusTo = focusBeforeOpening && focusBeforeOpening !== document.body && document.contains(focusBeforeOpening)
          ? focusBeforeOpening : tab.element;
        returnFocusTo.focus({ preventScroll: true });
      }, FLY_DURATION_MS);
    }

    photoFrame.addEventListener('click', () => setRankGridOpen(rankGrid.hidden));
    rankGrid.addEventListener('click', event => {
      const button = event.target.closest('.rank-option');
      if (!button) return;
      draftLevel = button.dataset.level;
      renderGrade();
      refreshSheet();
      setRankGridOpen(false);
      photoFrame.focus();
    });
    fieldPseudo.addEventListener('input', refreshSheet);
    rolesGroup.addEventListener('change', refreshSheet);

    sheet.addEventListener('submit', event => {
      event.preventDefault();
      if (missingFields().length > 0 || sheet.classList.contains('is-stamping')) return;
      const isFirstFiling = !savedProfile;
      const pseudo = fieldPseudo.value.trim();
      savedProfile = {
        pseudo,
        level: draftLevel,
        role: selectedRole(),
        region: fieldRegion.value,
        fileNumber: fileNumberFor(pseudo),
        enrolledOn: savedProfile ? savedProfile.enrolledOn : todayLabel(),
      };
      writeProfile(savedProfile);
      if (options.onSaved) options.onSaved(savedProfile);
      setRankGridOpen(false);
      sheet.classList.remove('stamped');
      void sheet.offsetWidth;                          // relance l'animation si le dossier est retamponné
      sheet.classList.add('is-stamping', 'stamped');
      // Sur petit écran la feuille dépasse de la fenêtre : on centre la zone où le tampon va tomber.
      const stampCenterY = sheet.offsetTop + sheet.offsetHeight * STAMP_VERTICAL_POSITION;
      layer.scrollTo({ top: stampCenterY - layer.clientHeight / 2, behavior: 'smooth' });
      setTimeout(() => {
        sheet.classList.add('thud');
        layer.classList.add('shake');
        setTimeout(() => layer.classList.remove('shake'), 320);
      }, STAMP_IMPACT_DELAY_MS);
      setTimeout(fileAway, isFirstFiling ? FIRST_FILE_AWAY_DELAY_MS : EDIT_FILE_AWAY_DELAY_MS);
    });

    closeButton.addEventListener('click', () => { if (savedProfile) fileAway(); });

    // Clavier : Échap ferme (si un dossier existe), Tab reste dans la fiche tant qu'elle est ouverte.
    document.addEventListener('keydown', event => {
      if (!isOpen) return;
      if (event.key === 'Escape') {
        if (!rankGrid.hidden) { setRankGridOpen(false); photoFrame.focus(); return; }
        if (savedProfile && !sheet.classList.contains('is-stamping')) fileAway();
        return;
      }
      if (event.key !== 'Tab') return;
      const hasCheckedRole = Boolean(selectedRole());
      const focusables = [...root.querySelectorAll('button, input, select')].filter(control =>
        !control.disabled && control.getClientRects().length > 0
        && !(control.type === 'radio' && hasCheckedRole && !control.checked));   // un groupe radio = un seul arrêt
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = root.activeElement;
      if (event.shiftKey && (!active || active === first)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (!active || active === last)) { event.preventDefault(); first.focus(); }
    });

    // Démarrage : pas encore de dossier (ou lien …#dossier) = fiche ouverte ; sinon, rangée dans l'onglet.
    tab.render(savedProfile);
    if (!savedProfile || location.hash === '#dossier') {
      if (location.hash === '#dossier') history.replaceState(null, '', location.pathname + location.search);
      open(true);
    } else {
      tab.show();
    }

    return {
      open: () => open(false),
      isOpen: () => isOpen,
      profile: () => savedProfile,
    };
  }

  window.LPMDossier = {
    LEVEL_STORAGE_KEY, PROFILE_STORAGE_KEY, ALL_LEVELS, RANKS, ROLES, REGIONS, DEFAULT_REGION,
    rankEmblemMarkup, readProfile, writeProfile, clearProfile, mountSheet,
  };
})();
