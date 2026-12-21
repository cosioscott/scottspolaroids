// Écran de mot de passe de l'aperçu (en ligne, c'est Cloudflare qui vérifie : voir _worker.js).
// Ici on ne garde que l'empreinte SHA-256 du mot de passe de l'aperçu, jamais le mot de passe lui-même.
(() => {
  const EMPREINTE = '466737d70de6a6165e8ce873b20bfb3bc6ea5e3847d6c58648b01acee12e4762';
  const html = document.documentElement;
  let ouvrir;
  window.gateOuverte = new Promise(r => { ouvrir = r; });
  if (!html.classList.contains('locked')) { ouvrir(); return; }

  const gate = document.getElementById('gate'), form = document.getElementById('gateForm');
  const pw = document.getElementById('gatePw'), err = document.getElementById('gateErr');
  setTimeout(() => pw.focus(), 50);
  // même bouton clair/sombre que le site (le site relit body.light au déverrouillage)
  document.getElementById('gateTheme').addEventListener('click', () => {
    const clair = !document.body.classList.contains('light');
    document.body.classList.toggle('light', clair);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = clair ? '#efede7' : '#0b0b0a';
    try { localStorage.setItem('theme', clair ? 'light' : 'dark'); } catch (_) {}
    try { Sons.jouer('theme', clair); } catch (_) {}
    pw.focus();
  });
  const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (await sha(pw.value) === EMPREINTE) {
      gate.classList.add('out');
      pw.blur();
      setTimeout(() => { html.classList.remove('locked'); gate.remove(); }, 650);
      ouvrir();
    } else {
      err.classList.add('on');
      form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
      pw.select();
    }
  });
  // le dos s'incline vers la souris (même réglage que la photo ouverte)
  const card = gate.querySelector('.g-card i');
  let x = 0, y = 0, tx = 0, ty = 0, lift = 0, on = false;
  addEventListener('pointermove', e => {
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width * 2 - 1, py = (e.clientY - r.top) / r.height * 2 - 1;
    on = Math.abs(px) < 1.6 && Math.abs(py) < 1.4;
    tx = on ? Math.max(-1, Math.min(1, px)) : 0; ty = on ? Math.max(-1, Math.min(1, py)) : 0;
  });
  (function tick() {
    if (!gate.isConnected) return;
    x += (tx - x) * .12; y += (ty - y) * .12; lift += ((on ? 1 : 0) - lift) * .12;
    card.style.setProperty('--ry', `${x * 0.16}rad`);
    card.style.setProperty('--rx', `${-y * 0.13}rad`);
    card.style.setProperty('--s', 1 + .025 * lift);
    card.style.setProperty('--sx', `${-x * 6}px`);
    card.style.setProperty('--sy', `${8 + (6 + y * 4) * lift}px`);
    requestAnimationFrame(tick);
  })();
})();
