/* Effets sonores, tous synthétisés dans le navigateur (aucun fichier audio).
 * Sons.jouer('pas' | 'souleve' | 'ouvrir' | 'fermer' | 'declic' | 'theme')
 * Le son démarre au premier geste de l'utilisateur (règle des navigateurs). */
window.Sons = (() => {
  let ctx = null, bruit = null, actif = true;
  try { actif = localStorage.getItem('son') !== 'off'; } catch (_) {}
  const tactile = matchMedia('(pointer: coarse)').matches;

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';  // ne coupe pas la musique sur iPhone
    ctx = new AC();
    // une demi-seconde de bruit blanc, filtré ensuite pour chaque son
    bruit = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = bruit.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(ev, () => { init(); if (ctx && ctx.state !== 'running') ctx.resume(); }, { capture: true, passive: true });
  }

  // Un souffle de bruit passé dans un filtre : frottement de papier, clic, glissement…
  function souffle(t, { duree, f1, f2, volume, q = 1, type = 'bandpass', attaque = 0.004 }) {
    const src = ctx.createBufferSource();
    src.buffer = bruit;
    const filtre = ctx.createBiquadFilter();
    filtre.type = type; filtre.Q.value = q;
    filtre.frequency.setValueAtTime(f1, t);
    filtre.frequency.exponentialRampToValueAtTime(f2, t + duree);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + attaque);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
    src.connect(filtre).connect(g).connect(ctx.destination);
    src.start(t, Math.random() * Math.max(0, 0.44 - duree), duree + 0.05);
  }
  function grave(t, freq, duree, volume) { // petit choc sourd
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + duree);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + duree + 0.02);
  }

  let dernierPas = 0;
  const SONS = {
    // une photo passe devant (défilement du ruban, photo suivante)
    pas(t) {
      if (t - dernierPas < 0.035) return;
      dernierPas = t;
      souffle(t, { duree: 0.03, f1: 2600 + Math.random() * 600, f2: 1700, volume: 0.13, q: 1.6, attaque: 0.002 });
    },
    // survol : la photo glisse un peu hors du paquet
    souleve(t) {
      if (t - dernierPas < 0.05) return;
      dernierPas = t;
      souffle(t, { duree: 0.09, f1: 1200, f2: 2400, volume: 0.07, q: 1.2, attaque: 0.02 });
    },
    // on tire une photo du paquet
    ouvrir(t) {
      souffle(t, { duree: 0.22, f1: 700, f2: 2600, volume: 0.22, q: 0.9, attaque: 0.03 });
      souffle(t + 0.17, { duree: 0.05, f1: 2200, f2: 1400, volume: 0.12, q: 1.5 });
    },
    // on la repose
    fermer(t) {
      souffle(t, { duree: 0.18, f1: 2200, f2: 600, volume: 0.18, q: 0.9, attaque: 0.02 });
      grave(t + 0.15, 140, 0.09, 0.18);
      souffle(t + 0.15, { duree: 0.05, f1: 900, f2: 500, volume: 0.1, q: 1 });
    },
    // déclencheur d'appareil instantané (changement de vue)
    declic(t) {
      souffle(t, { duree: 0.012, f1: 5000, f2: 3500, volume: 0.35, type: 'highpass', q: 0.7, attaque: 0.001 });
      souffle(t + 0.012, { duree: 0.06, f1: 1400, f2: 900, volume: 0.12, q: 2 });
      souffle(t + 0.07, { duree: 0.014, f1: 4200, f2: 3000, volume: 0.25, type: 'highpass', q: 0.7, attaque: 0.001 });
      // moteur qui éjecte le film
      souffle(t + 0.12, { duree: 0.32, f1: 380, f2: 520, volume: 0.07, q: 6, attaque: 0.03 });
    },
    // interrupteur du thème
    theme(t, clair) {
      souffle(t, { duree: 0.028, f1: clair ? 2100 : 3200, f2: clair ? 1500 : 2600, volume: 0.2, q: 2.2, attaque: 0.002 });
    },
  };
  const VIBRE = { souleve: 4, pas: 5, ouvrir: 10, fermer: [6, 60, 10], declic: [8, 40, 8], theme: 6 };

  // retour haptique : Android a navigator.vibrate ; l'iPhone (Safari 18+) n'a pas cette API, mais un
  // interrupteur <input switch> touché par le code fait un petit « tic » du moteur haptique
  let tic = null;
  function haptique(motif) {
    if (!tactile) return;
    if (navigator.vibrate) { navigator.vibrate(motif); return; }
    try {
      if (!tic) {
        tic = document.createElement('label');
        tic.setAttribute('aria-hidden', 'true');
        tic.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
        const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1;
        tic.appendChild(i);
        tic.addEventListener('click', e => e.stopPropagation());   // ce clic ne doit rien fermer sur la page
        document.body.appendChild(tic);
      }
      tic.click();
    } catch (_) {}
  }
  function jouer(nom, ...args) {
    if (VIBRE[nom]) haptique(VIBRE[nom]);   // le retour haptique marche même son coupé
    if (!actif) return;
    if (!ctx || ctx.state !== 'running') return;
    SONS[nom](ctx.currentTime + 0.005, ...args);
  }
  function basculer() {
    actif = !actif;
    try { localStorage.setItem('son', actif ? 'on' : 'off'); } catch (_) {}
    document.dispatchEvent(new CustomEvent('sp:son', { detail: { on: actif } }));   // la musique suit le bouton son
    return actif;
  }
  return { jouer, basculer, haptique, get actif() { return actif; } };
})();
