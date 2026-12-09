// Instalación y actualizaciones: detección de plataforma, bloqueo en iOS fuera de la app instalada, oferta de instalación
// en Android y aviso de versión nueva. Código puro (el navegador se pasa como parámetro), probado en Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FichajeInstall = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // env = {ua, platform, maxTouchPoints, standalone (navigator.standalone), displayStandalone (display-mode: standalone), sim}
  // sim (solo para probar): 'ios-safari' | 'ios-app' | 'android' fuerza la plataforma.
  // Devuelve {os:'ios'|'android'|'otro', installed, mustInstall, canInstallHere}
  //  · iOS: si se abre desde Safari (o cualquier navegador) y no desde el icono instalado, hay que instalar primero:
  //    Safari y la app instalada guardan los datos por separado, y Safari puede borrar los suyos si no se usa unos días.
  //  · Android: no se bloquea nada; Chrome ofrece instalar.
  function detect(env) {
    env = env || {};
    const ua = String(env.ua || ''), sim = env.sim;
    let os = 'otro';
    if (/iPhone|iPad|iPod/i.test(ua) || (env.platform === 'MacIntel' && Number(env.maxTouchPoints) > 1)) os = 'ios';   // iPadOS dice «Macintosh»
    else if (/Android/i.test(ua)) os = 'android';
    let installed = env.standalone === true || env.displayStandalone === true;
    if (sim === 'ios-safari') { os = 'ios'; installed = false; }
    else if (sim === 'ios-app') { os = 'ios'; installed = true; }
    else if (sim === 'android') { os = 'android'; installed = false; }
    return { os, installed, mustInstall: os === 'ios' && !installed, canInstallHere: os === 'android' && !installed };
  }
  const SIMS = ['ios-safari', 'ios-app', 'android'];
  const simFrom = search => { const m = /[?&]sim=([a-z-]+)/.exec(String(search || '')); return m && SIMS.includes(m[1]) ? m[1] : undefined; };

  // ---------------- actualizaciones del service worker ----------------
  // reg = ServiceWorkerRegistration, nav = navigator. Llama a onWaiting(worker) cuando hay una versión nueva ya
  // instalada y esperando (y la página está controlada por la anterior). Devuelve una función que lo comprueba ahora.
  function watchUpdates(reg, nav, onWaiting) {
    const check = () => { if (reg.waiting && nav.serviceWorker && nav.serviceWorker.controller) onWaiting(reg.waiting); };
    reg.addEventListener('updatefound', () => {
      const w = reg.installing; if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed') check(); });
    });
    check();
    return check;
  }
  // Pide a la versión que espera que tome el control y recarga UNA vez cuando lo haga.
  // P4: o (opcional) = { ms, setTimeout, onTimeout }: si en ms no ha tomado el control, se llama a onTimeout y ya no se
  // recarga desde aquí (la página ha vuelto a quedar libre y una recarga tardía podría perder lo que se esté escribiendo).
  function applyUpdate(worker, nav, reload, o) {
    let done = false;
    nav.serviceWorker.addEventListener('controllerchange', () => { if (done) return; done = true; reload(); });
    if (o && o.ms && o.setTimeout) o.setTimeout(() => { if (done) return; done = true; if (o.onTimeout) o.onTimeout(); }, o.ms);
    worker.postMessage('SKIP_WAITING');
  }

  // ---------------- P4: versión nueva y «Actualizada a X» ----------------
  const CACHE_PREFIX = 'fichaje-';                     // el mismo que sw.js (hay un test que lo comprueba)
  // Compara versiones como «2026.12.01-1» por trozos numéricos (así -10 va después de -9). <0, 0 o >0.
  function compareVersions(a, b) {
    const pa = String(a).match(/\d+|\D+/g) || [], pb = String(b).match(/\d+|\D+/g) || [];
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i], y = pb[i];
      if (x === undefined) return -1;
      if (y === undefined) return 1;
      const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
      const c = nx && ny ? Number(x) - Number(y) : x < y ? -1 : x > y ? 1 : 0;
      if (c) return c;
    }
    return 0;
  }
  // La versión que espera se lee del nombre de la caché que ha preparado («fichaje-<versión>»): la más alta distinta de
  // la actual. null si no hay ninguna (entonces el aviso sale sin número).
  function waitingVersion(keys, current) {
    const vs = (keys || []).filter(k => typeof k === 'string' && k.startsWith(CACHE_PREFIX)).map(k => k.slice(CACHE_PREFIX.length))
      .filter(v => v && v !== current);
    return vs.length ? vs.sort(compareVersions)[vs.length - 1] : null;
  }
  // Al arrancar: ¿se viene de otra versión? prev = meta.appVersion (la última vista). Sin prev pero con fichajes guardados:
  // se viene de una versión anterior al P4, que no la guardaba. Sin prev ni fichajes: instalación nueva (sin aviso).
  // Devuelve { from } (from puede ser null) o null.
  function updatedFrom(prev, current, hasEvents) {
    if (typeof prev === 'string' && prev) return prev === current ? null : { from: prev };
    return hasEvents ? { from: null } : null;
  }
  // Línea de novedades: solo si se escribió para ESTA versión (nunca un texto viejo)
  const novedades = (N, current) => (N && N.version === current && typeof N.texto === 'string' ? N.texto : '');
  // ?sim-ver=nueva | actualizada (solo para probar el aspecto, p. ej. en el iPhone por la red local, sin service worker)
  const SIM_VER = ['nueva', 'actualizada'];
  const simVerFrom = search => { const m = /[?&]sim-ver=([a-z]+)/.exec(String(search || '')); return m && SIM_VER.includes(m[1]) ? m[1] : undefined; };

  // Texto de ayuda para instalar en iPhone
  const IOS_STEPS = ['Toca el botón Compartir (el cuadrado con la flecha hacia arriba) de Safari.', 'Elige «Añadir a pantalla de inicio».', 'Abre «Fichaje» desde el icono nuevo de tu pantalla de inicio.'];

  return { detect, simFrom, SIMS, watchUpdates, applyUpdate, IOS_STEPS,
    CACHE_PREFIX, compareVersions, waitingVersion, updatedFrom, novedades, simVerFrom, SIM_VER };
});
