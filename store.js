// Capa de almacenamiento de la mini app de fichaje: IndexedDB muy fina.
// Solo usa open / createObjectStore / transaction / put / get / getAll / clear, para poder simularla en Node.
// Dos almacenes: «events» (clave id, los eventos ledrc.fichaje) y «meta» (clave key: dispositivo, ajustes).
// Los eventos nunca se borran de aquí: un evento borrado es un evento con deleted:true (lo decide el núcleo).
// REGLA DE DB_VERSION (P4): solo sube con cambios que AÑADEN (un almacén o un índice nuevo, creado siempre tras comprobar
// objectStoreNames.contains). NUNCA se borra ni se renombra un almacén ni se cambia su keyPath: los datos de los móviles
// no se migran, se leen como están. La app abierta en otra ventana suelta la base al recibir «versionchange».
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FichajeStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DB_NAME = 'ledrc-fichaje', DB_VERSION = 1, EVENTS = 'events', META = 'meta';

  // Convierte una petición de IndexedDB en promesa
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error || new Error('error de IndexedDB')); });
  // Espera a que una transacción termine de verdad (no solo a que se encolen las operaciones)
  const done = tx => new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('error de transacción'));
    tx.onabort = () => rej(tx.error || new Error('transacción cancelada'));
  });

  const CERRADA = 'La base de datos se ha cerrado porque la app se ha actualizado en otra ventana. Recarga para seguir.';

  // idb = indexedDB (o el simulado de las pruebas). Devuelve la API del almacén.
  // opts (opcional, P4): { onBlocked() } — otra ventana tiene la base abierta con una versión anterior: NO es un fallo,
  //   la apertura sigue esperando y termina sola cuando esa ventana la suelte;
  //   { onVersionChange() } — otra ventana quiere subir la versión (o borrar la base): esta la cierra y avisa.
  async function openStore(idb, name, opts) {
    opts = opts || {};
    let cerrada = false;
    const db = await new Promise((res, rej) => {
      const r = idb.open(name || DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const d = r.result, existe = n => !!(d.objectStoreNames && d.objectStoreNames.contains(n));
        if (!existe(EVENTS)) d.createObjectStore(EVENTS, { keyPath: 'id' });
        if (!existe(META)) d.createObjectStore(META, { keyPath: 'key' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error || new Error('no se pudo abrir la base de datos'));
      r.onblocked = () => { if (opts.onBlocked) opts.onBlocked(); };
    });
    db.onversionchange = () => {
      cerrada = true;
      try { db.close(); } catch (e) { /* ya cerrada */ }
      if (opts.onVersionChange) opts.onVersionChange();
    };
    const abierta = () => { if (cerrada) throw new Error(CERRADA); };

    async function getAllEvents() { abierta(); return req(db.transaction([EVENTS], 'readonly').objectStore(EVENTS).getAll()); }
    // Guarda (inserta o reemplaza por id) una lista de eventos en una sola transacción: o entran todos o ninguno.
    async function putEvents(list) {
      abierta();
      const tx = db.transaction([EVENTS], 'readwrite'), st = tx.objectStore(EVENTS);
      for (const ev of list) st.put(ev);
      await done(tx);
    }
    // Sustituye TODOS los eventos por los de la lista, en una sola transacción (restaurar una copia)
    async function replaceEvents(list) {
      abierta();
      const tx = db.transaction([EVENTS], 'readwrite'), st = tx.objectStore(EVENTS);
      st.clear();
      for (const ev of list) st.put(ev);
      await done(tx);
    }
    async function getMeta(key) {
      abierta();
      const row = await req(db.transaction([META], 'readonly').objectStore(META).get(key));
      return row ? row.value : undefined;
    }
    async function setMeta(key, value) {
      abierta();
      const tx = db.transaction([META], 'readwrite'); tx.objectStore(META).put({ key, value });
      await done(tx);
    }
    function close() { if (db.close) db.close(); }
    return { getAllEvents, putEvents, replaceEvents, getMeta, setMeta, close };
  }

  // Dispositivo de este móvil: se crea una vez y se guarda (el id va en cada evento que se ficha).
  // F = FichajeCore. Si ya existe se devuelve tal cual.
  async function ensureDevice(store, F, defaultName) {
    let dev = await store.getMeta('device');
    if (!dev || !dev.id) { dev = F.makeDevice(defaultName || 'Móvil'); await store.setMeta('device', dev); }
    return dev;
  }

  // Pide almacenamiento persistente (que el navegador no borre los datos por falta de espacio).
  // nav = navigator. Devuelve {supported, persisted, usage, quota}; nunca lanza.
  async function requestPersist(nav) {
    const out = { supported: false, persisted: false, usage: null, quota: null };
    try {
      const s = nav && nav.storage;
      if (!s) return out;
      if (typeof s.persist === 'function') {
        out.supported = true;
        out.persisted = (typeof s.persisted === 'function' && await s.persisted()) || await s.persist();
      }
      if (typeof s.estimate === 'function') { const e = await s.estimate(); out.usage = e.usage == null ? null : e.usage; out.quota = e.quota == null ? null : e.quota; }
    } catch (e) { /* el navegador puede negarlo: la app funciona igual */ }
    return out;
  }

  return { DB_NAME, DB_VERSION, EVENTS, META, CERRADA, openStore, ensureDevice, requestPersist };
});
