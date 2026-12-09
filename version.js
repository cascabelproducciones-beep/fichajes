// Versión de la app: al publicar se sube UNA vez y se pone NOVEDADES.version (app.js) igual.
// La leen la página (se muestra en Archivos) y sw.js (nombre de la caché). Al cambiarla, sw.js también cambia a ojos
// del navegador (importScripts se vigila) y los móviles ven el aviso «hay una versión nueva».
self.APP_VERSION = '2026.12.09-1';
