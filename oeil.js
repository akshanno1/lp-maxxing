'use strict';
/* Œil du Ministère de l'Elo.
   Dessiné en SVG ; les veines, les fibres de l'iris et les poils du sourcil sont générés avec un hasard à graine
   fixe : l'œil est identique à chaque chargement. Usage : <div data-oeil style="width:150px"></div> puis <script src="oeil.js" defer>.
   Comportement : l'iris suit le curseur, la pupille se resserre quand on s'approche, la paupière s'ouvre grand
   (alerte) puis retombe, clignements irréguliers ; sans mouvement de souris l'œil finit par fixer le visiteur. */
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const EYE_CENTER = { x: 100, y: 60 };            // centre de l'amande, dans le repère du groupe décalé de 24
  const IRIS_RADIUS = 34;
  const PUPIL_RADIUS = 12;
  const MAX_LOOK_OFFSET = { x: 20, y: 7 };
  const LID_CLOSED = 0;
  const LID_REST = -74;                            // paupière lourde : couvre le haut de l'iris
  const LID_WIDE_OPEN = -102;                      // alerte : œil grand ouvert
  const PUPIL_RELAXED = 1;
  const PUPIL_FOCUSED = 0.58;
  const CURSOR_NEAR_DISTANCE_PX = 240;
  const IDLE_BEFORE_WANDERING_MS = 3000;

  // Générateur pseudo-aléatoire reproductible (mulberry32).
  function makeRandom(seed) {
    let state = seed >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Point d'un bord de l'amande (courbe de Bézier cubique), côté haut ou bas.
  function edgePoint(isTopEdge, t) {
    const controlY = isTopEdge ? 4 : 116;
    const p0 = { x: 4, y: 60 }, p1 = { x: 38, y: controlY }, p2 = { x: 162, y: controlY }, p3 = { x: 196, y: 60 };
    const u = 1 - t;
    return {
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    };
  }

  // Chemin lissé qui passe par une liste de points (courbes quadratiques entre milieux).
  function smoothPath(points) {
    let path = 'M' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1);
    for (let index = 1; index < points.length - 1; index++) {
      const middleX = (points[index].x + points[index + 1].x) / 2;
      const middleY = (points[index].y + points[index + 1].y) / 2;
      path += ' Q' + points[index].x.toFixed(1) + ' ' + points[index].y.toFixed(1) + ' ' + middleX.toFixed(1) + ' ' + middleY.toFixed(1);
    }
    const last = points[points.length - 1];
    return path + ' L' + last.x.toFixed(1) + ' ' + last.y.toFixed(1);
  }

  // Une veine : marche irrégulière du bord de l'œil vers l'iris.
  function walkVein(random, start, stepCount) {
    const points = [start];
    let position = start;
    for (let step = 0; step < stepCount; step++) {
      const toCenterX = EYE_CENTER.x - position.x;
      const toCenterY = EYE_CENTER.y - position.y;
      const distance = Math.hypot(toCenterX, toCenterY);
      if (distance <= IRIS_RADIUS + 2) break;
      const heading = Math.atan2(toCenterY, toCenterX) + (random() - 0.5) * 1.2;
      const length = Math.min(distance - IRIS_RADIUS, (distance / (stepCount - step)) * (0.75 + random() * 0.4));
      position = { x: position.x + Math.cos(heading) * length, y: position.y + Math.sin(heading) * length };
      points.push(position);
    }
    return points;
  }

  function veinsMarkup(random) {
    const paths = [];
    for (let veinIndex = 0; veinIndex < 30; veinIndex++) {
      const isTopEdge = random() < 0.5;
      const isLeftSide = random() < 0.5;
      const edgeT = isLeftSide ? 0.04 + random() * 0.28 : 0.68 + random() * 0.28;
      const start = edgePoint(isTopEdge, edgeT);
      const mainVein = walkVein(random, start, 5 + Math.floor(random() * 3));
      const width = 0.7 + random() * 0.9;
      paths.push('<path d="' + smoothPath(mainVein.length > 2 ? mainVein : [mainVein[0], mainVein[0], mainVein[mainVein.length - 1]]) + '" stroke="#8f0f14" stroke-opacity=".16" stroke-width="' + (width * 3).toFixed(2) + '"/>');
      paths.push('<path d="' + smoothPath(mainVein.length > 2 ? mainVein : [mainVein[0], mainVein[0], mainVein[mainVein.length - 1]]) + '" stroke="#b3141b" stroke-opacity="' + (0.5 + random() * 0.35).toFixed(2) + '" stroke-width="' + width.toFixed(2) + '"/>');
      if (mainVein.length > 3 && random() < 0.6) {
        const branch = walkVein(random, mainVein[2], 3);
        if (branch.length > 2) paths.push('<path d="' + smoothPath(branch) + '" stroke="#b3141b" stroke-opacity=".55" stroke-width="' + (width * 0.55).toFixed(2) + '"/>');
      }
    }
    return '<g fill="none" stroke-linecap="round" stroke-linejoin="round">' + paths.join('') + '</g>';
  }

  function irisFibersMarkup(random) {
    const lines = [];
    for (let fiberIndex = 0; fiberIndex < 130; fiberIndex++) {
      const angle = random() * Math.PI * 2;
      const innerRadius = PUPIL_RADIUS + 1 + random() * 5;
      const outerRadius = 22 + random() * (IRIS_RADIUS - 24);
      const isLight = random() < 0.55;
      lines.push('<line x1="' + (Math.cos(angle) * innerRadius).toFixed(1) + '" y1="' + (Math.sin(angle) * innerRadius).toFixed(1)
        + '" x2="' + (Math.cos(angle) * outerRadius).toFixed(1) + '" y2="' + (Math.sin(angle) * outerRadius).toFixed(1)
        + '" stroke="' + (isLight ? 'rgba(255,206,110,.42)' : 'rgba(45,0,0,.6)') + '" stroke-width="' + (0.45 + random() * 0.8).toFixed(2) + '"/>');
    }
    return '<g stroke-linecap="round">' + lines.join('') + '</g>';
  }

  function browHairsMarkup(random) {
    const hairs = [];
    for (let hairIndex = 0; hairIndex < 90; hairIndex++) {
      const along = random();
      const x = 6 + along * 190;
      const ridgeTop = 18 - Math.sin(along * Math.PI) * 38 + (1 - along) * 14;
      const y = ridgeTop + 4 + random() * 16;
      const length = 7 + random() * 9;
      const slant = -0.5 + along * 0.9 + (random() - 0.5) * 0.4;
      hairs.push('<line x1="' + x.toFixed(1) + '" y1="' + y.toFixed(1) + '" x2="' + (x + Math.cos(slant) * length).toFixed(1) + '" y2="' + (y + Math.sin(slant) * length).toFixed(1)
        + '" stroke="' + (random() < 0.5 ? '#000' : '#3d1511') + '" stroke-opacity="' + (0.4 + random() * 0.5).toFixed(2) + '" stroke-width="' + (0.6 + random() * 0.9).toFixed(2) + '"/>');
    }
    return '<g stroke-linecap="round">' + hairs.join('') + '</g>';
  }

  const ALMOND_PATH = 'M4 60 C38 4 162 4 196 60 C162 116 38 116 4 60Z';

  function eyeMarkup() {
    const random = makeRandom(1984);
    return '<svg viewBox="0 0 200 150" xmlns="' + SVG_NS + '" aria-hidden="true" focusable="false">'
      + '<defs>'
      + '<clipPath id="oeil-clip"><path d="' + ALMOND_PATH + '"/></clipPath>'
      + '<radialGradient id="oeil-sclera" gradientUnits="userSpaceOnUse" cx="100" cy="60" r="104"><stop offset="0" stop-color="#f2e6cf"/><stop offset=".55" stop-color="#e5cdb0"/><stop offset=".82" stop-color="#c58f6c"/><stop offset="1" stop-color="#7d2f24"/></radialGradient>'
      + '<radialGradient id="oeil-iris" cx=".5" cy=".5" r=".5"><stop offset=".3" stop-color="#ffc233"/><stop offset=".46" stop-color="#f0641a"/><stop offset=".74" stop-color="#b3121a"/><stop offset="1" stop-color="#3f0407"/></radialGradient>'
      + '<radialGradient id="oeil-skin" cx=".5" cy=".5" r=".5"><stop offset=".55" stop-color="#2e0c09"/><stop offset="1" stop-color="#2e0c09" stop-opacity="0"/></radialGradient>'
      + '<linearGradient id="oeil-top-shadow" gradientUnits="userSpaceOnUse" x1="0" y1="14" x2="0" y2="58"><stop offset="0" stop-color="#0a0000" stop-opacity=".95"/><stop offset=".5" stop-color="#1a0202" stop-opacity=".5"/><stop offset="1" stop-color="#1a0202" stop-opacity="0"/></linearGradient>'
      + '<linearGradient id="oeil-bottom-shadow" gradientUnits="userSpaceOnUse" x1="0" y1="72" x2="0" y2="104"><stop offset="0" stop-color="#2a0000" stop-opacity="0"/><stop offset="1" stop-color="#2a0000" stop-opacity=".65"/></linearGradient>'
      + '<radialGradient id="oeil-corner-left" gradientUnits="userSpaceOnUse" cx="8" cy="60" r="46"><stop offset="0" stop-color="#a01218" stop-opacity=".75"/><stop offset="1" stop-color="#a01218" stop-opacity="0"/></radialGradient>'
      + '<radialGradient id="oeil-corner-right" gradientUnits="userSpaceOnUse" cx="192" cy="60" r="46"><stop offset="0" stop-color="#a01218" stop-opacity=".75"/><stop offset="1" stop-color="#a01218" stop-opacity="0"/></radialGradient>'
      + '<linearGradient id="oeil-brow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050000"/><stop offset="1" stop-color="#2b0b08"/></linearGradient>'
      + '<linearGradient id="oeil-lid-skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#120303"/><stop offset=".7" stop-color="#2e0d0a"/><stop offset="1" stop-color="#4a1612"/></linearGradient>'
      + '<filter id="oeil-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.6"/></filter>'
      + '<filter id="oeil-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.2" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
      + '</defs>'
      + '<g transform="translate(0 24)">'
      // peau autour de l'œil, poches et plis
      + '<ellipse cx="100" cy="62" rx="106" ry="66" fill="url(#oeil-skin)"/>'
      + '<path d="M26 98 C60 124 140 124 176 98" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="2.2" stroke-linecap="round"/>'
      + '<path d="M40 108 C72 130 130 130 164 108" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="1.6" stroke-linecap="round"/>'
      // intérieur de l'œil
      + '<g clip-path="url(#oeil-clip)">'
      + '<rect x="0" y="0" width="200" height="120" fill="url(#oeil-sclera)"/>'
      + veinsMarkup(random)
      + '<g class="oeil-look"><g transform="translate(100 60)">'
      + '<circle r="' + IRIS_RADIUS + '" fill="url(#oeil-iris)"/>'
      + irisFibersMarkup(random)
      + '<circle r="27" fill="none" stroke="#2a0204" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="14 5 3 9"/>'
      + '<circle r="' + (IRIS_RADIUS - 1) + '" fill="none" stroke="#120001" stroke-opacity=".85" stroke-width="3.2"/>'
      + '<g class="oeil-pupil"><circle r="' + PUPIL_RADIUS + '" fill="#000"/>'
      + '<circle r="' + (PUPIL_RADIUS + 1.5) + '" fill="none" stroke="#2a0204" stroke-width="1.6"/>'
      + '<path d="M0 -6.8 L1.6 -2.1 L6.5 -2.1 L2.6 0.9 L4 5.5 L0 2.7 L-4 5.5 L-2.6 0.9 L-6.5 -2.1 L-1.6 -2.1Z" fill="#e3121b" fill-opacity=".8" filter="url(#oeil-glow)"/></g>'
      + '</g></g>'
      // reflets humides (ils ne bougent pas avec l'iris)
      + '<ellipse cx="128" cy="38" rx="15" ry="8" transform="rotate(-24 128 38)" fill="#fff" fill-opacity=".5" filter="url(#oeil-soft)"/>'
      + '<circle cx="121" cy="43" r="3.2" fill="#fff" fill-opacity=".92"/>'
      + '<ellipse cx="78" cy="86" rx="9" ry="2.6" fill="#fff" fill-opacity=".22" filter="url(#oeil-soft)"/>'
      // ombres des paupières et rougeur des coins
      + '<rect x="0" y="0" width="200" height="120" fill="url(#oeil-corner-left)"/>'
      + '<rect x="0" y="0" width="200" height="120" fill="url(#oeil-corner-right)"/>'
      + '<rect x="0" y="0" width="200" height="64" fill="url(#oeil-top-shadow)"/>'
      + '<rect x="0" y="64" width="200" height="56" fill="url(#oeil-bottom-shadow)"/>'
      // paupière supérieure (clignement et paupière lourde)
      + '<g class="oeil-lid" style="transform:translateY(' + LID_REST + 'px)">'
      + '<path d="M-10 -90 H210 V70 Q100 150 -10 70 Z" fill="url(#oeil-lid-skin)"/>'
      + '<path d="M-10 70 Q100 150 210 70" fill="none" stroke="#0a0000" stroke-width="5"/>'
      + '<path d="M-10 66 Q100 146 210 66" fill="none" stroke="#e3121b" stroke-opacity=".35" stroke-width="1.4"/>'
      + '</g>'
      + '</g>'
      // contour, ligne humide, sourcil
      + '<path d="' + ALMOND_PATH + '" fill="none" stroke="#0b0101" stroke-width="5"/>'
      + '<path d="M26 82 C60 104 140 104 174 82" fill="none" stroke="#ff6a52" stroke-opacity=".3" stroke-width="1.3" stroke-linecap="round"/>'
      + '<path d="M-2 24 C34 -22 150 -30 204 12 L206 30 C152 0 56 4 10 50 Z" fill="url(#oeil-brow)"/>'
      + browHairsMarkup(random)
      + '</g></svg>';
  }

  // Style commun : lueur rouge qui pulse, transitions douces.
  function injectStyle() {
    if (document.getElementById('oeil-style')) return;
    const style = document.createElement('style');
    style.id = 'oeil-style';
    style.textContent =
      '[data-oeil]{flex:none;align-self:center;line-height:0}'
      + '[data-oeil] svg{display:block;width:100%;height:auto;overflow:visible;animation:oeil-pulse 4.5s ease-in-out infinite}'
      + '@keyframes oeil-pulse{0%,100%{filter:drop-shadow(0 0 7px rgba(227,18,27,.45))}50%{filter:drop-shadow(0 0 18px rgba(227,18,27,.8))}}'
      + '.oeil-look{transition:transform .13s ease-out}'
      + '.oeil-pupil{transform-box:fill-box;transform-origin:center;transition:transform .3s ease-out}'
      + '@media (prefers-reduced-motion:reduce){[data-oeil] svg{animation:none;filter:drop-shadow(0 0 10px rgba(227,18,27,.55))}.oeil-look,.oeil-pupil,.oeil-lid{transition:none}}';
    document.head.appendChild(style);
  }

  function createSurveillanceEye(mount) {
    injectStyle();
    mount.innerHTML = eyeMarkup();
    mount.setAttribute('aria-hidden', 'true');
    const look = mount.querySelector('.oeil-look');
    const pupil = mount.querySelector('.oeil-pupil');
    const lid = mount.querySelector('.oeil-lid');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let restingLid = LID_REST;
    let lastPointerTime = 0;

    function setLook(offsetX, offsetY) {
      look.style.transform = 'translate(' + offsetX.toFixed(1) + 'px,' + offsetY.toFixed(1) + 'px)';
    }
    function setPupil(scale) {
      pupil.style.transform = 'scale(' + scale + ')';
    }
    function setLid(position, durationMs) {
      lid.style.transition = reduceMotion ? 'none' : 'transform ' + durationMs + 'ms ease-in-out';
      lid.style.transform = 'translateY(' + position + 'px)';
    }

    window.addEventListener('pointermove', event => {
      lastPointerTime = Date.now();
      const box = mount.getBoundingClientRect();
      const deltaX = event.clientX - (box.left + box.width / 2);
      const deltaY = event.clientY - (box.top + box.height / 2);
      const distance = Math.hypot(deltaX, deltaY) || 1;
      const reach = Math.min(1, distance / 260);
      setLook(deltaX / distance * MAX_LOOK_OFFSET.x * reach, deltaY / distance * MAX_LOOK_OFFSET.y * reach);
      const isCursorNear = distance < CURSOR_NEAR_DISTANCE_PX;
      setPupil(isCursorNear ? PUPIL_FOCUSED : PUPIL_RELAXED);
      restingLid = isCursorNear ? LID_WIDE_OPEN : LID_REST;
      setLid(restingLid, 220);
    }, { passive: true });

    setLook(0, 0);
    if (reduceMotion) return;

    // Sans souris : regards en coin, puis l'œil se fixe droit devant, sur le visiteur.
    setInterval(() => {
      if (Date.now() - lastPointerTime < IDLE_BEFORE_WANDERING_MS) return;
      if (Math.random() < 0.45) {
        setLook(0, 0);
        setPupil(PUPIL_FOCUSED);
        restingLid = LID_WIDE_OPEN * 0.6 + LID_REST * 0.4;
      } else {
        setLook((Math.random() * 2 - 1) * MAX_LOOK_OFFSET.x, (Math.random() * 2 - 1) * MAX_LOOK_OFFSET.y);
        setPupil(PUPIL_RELAXED + Math.random() * 0.15);
        restingLid = LID_REST;
      }
      setLid(restingLid, 300);
    }, 1900);

    (function scheduleBlink() {
      setTimeout(() => {
        const blinkCount = Math.random() < 0.2 ? 2 : 1;
        let blinksDone = 0;
        (function blinkOnce() {
          setLid(LID_CLOSED, 85);
          setTimeout(() => {
            setLid(restingLid, 170);
            blinksDone += 1;
            if (blinksDone < blinkCount) setTimeout(blinkOnce, 260);
          }, 120);
        })();
        scheduleBlink();
      }, 2500 + Math.random() * 5500);
    })();
  }

  function mountAll() {
    document.querySelectorAll('[data-oeil]').forEach(createSurveillanceEye);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
  window.createSurveillanceEye = createSurveillanceEye;
})();
