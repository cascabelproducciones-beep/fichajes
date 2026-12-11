// P7 · Guarda de arranque. Es el primer script de fichaje.html (antes de version.js) y no depende de ningún otro.
// Si algo falla al arrancar (un archivo que no llega o es de otra versión, un error de código) o la app no termina de
// arrancar en 12 s, cambia «Cargando…» por una pantalla que explica qué pasa y deja reintentar, en vez de quedarse
// colgada. Solo sustituye el marcador de carga (<p id="cargando">): nunca pisa «Esperando a la base de datos…», «No se
// puede usar el almacenamiento» ni la app ya pintada. Cuando app.js termina el primer pintado pone
// window.__arranqueOk = true y la guarda se apaga. app.js le avisa de un fallo con window.__arranqueFallo(e).
// No borra nada: los fichajes están en IndexedDB y no dependen de este código.
(function (w) {
  'use strict';
  const ESPERA_MS = 12000;
  let ok = false, temporizador = null;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function texto(e) {
    if (e && e.target && e.target !== w && e.target.tagName) {                       // un archivo que no se ha podido cargar
      const src = String(e.target.src || e.target.href || '').split('/').pop().split('?')[0];
      return 'No se ha podido cargar ' + (src || 'un archivo de la app') + '.';
    }
    const x = e && 'reason' in e ? e.reason : e && 'error' in e && e.error ? e.error : e;
    if (x && x.message) return String(x.message);
    if (e && e.message) return String(e.message);
    return x == null ? 'Error desconocido.' : String(x);
  }
  function pinta(msg) {
    if (ok) return false;
    const d = w.document, main = d.getElementById('main');
    if (!main || !d.getElementById('cargando')) return false;                 // ya hay otra pantalla: no se pisa
    const ver = typeof w.APP_VERSION === 'string' && w.APP_VERSION ? '<p class="dim small">Versión ' + esc(w.APP_VERSION) + '</p>' : '';
    main.innerHTML = '<section class="card block" id="arranque-error" role="alert"><h2>La app no ha podido arrancar</h2>' + ver
      + '<p class="bad">' + esc(msg) + '</p>'
      + '<p><b>Tus fichajes siguen guardados en este móvil.</b></p>'
      + '<ol class="steps"><li>Cierra la app desde el selector de apps (desliza hacia arriba).</li><li>Vuelve a abrirla con conexión a internet.</li><li>Si sigue igual, espera unos minutos y repite.</li></ol>'
      + '<button class="big" id="arranque-reintentar" type="button">Reintentar</button></section>';
    const b = d.getElementById('arranque-reintentar');
    if (b) b.addEventListener('click', () => w.location.reload());
    return true;
  }
  function apaga() {
    w.removeEventListener('error', alError, true);
    w.removeEventListener('unhandledrejection', alRechazo);
    if (temporizador !== null) { w.clearTimeout(temporizador); temporizador = null; }
  }
  function alError(e) {
    if (e && e.target && e.target !== w && e.target.tagName && e.target.tagName !== 'SCRIPT') return;   // imágenes, iconos…
    pinta(texto(e));
  }
  function alRechazo(e) { pinta(texto(e)); }
  w.addEventListener('error', alError, true);                     // con captura: también los <script> que no cargan
  w.addEventListener('unhandledrejection', alRechazo);
  temporizador = w.setTimeout(() => { temporizador = null; pinta('No ha terminado de arrancar en ' + ESPERA_MS / 1000 + ' segundos.'); }, ESPERA_MS);
  w.__arranqueFallo = e => pinta(texto(e));
  Object.defineProperty(w, '__arranqueOk', {
    configurable: true,
    get: () => ok,
    set: v => { if (v === true && !ok) { ok = true; apaga(); } }
  });
})(typeof window !== 'undefined' ? window : this);
