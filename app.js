// Mini app de fichaje: estado, pantallas Hoy | Histórico y acciones. La lógica está en logic.js, las vistas en view.js
// y el almacenamiento en store.js; aquí solo se conectan con el DOM.
(function () {
  'use strict';
  const F = FichajeCore, L = FichajeLogic, V = FichajeView, ST = FichajeStore, FL = FichajeFiles, FI = FichajeInstall;
  const $ = id => document.getElementById(id), esc = V.esc;
  const S = {
    store: null, dev: null, events: [], catalog: null, persist: null,
    tab: 'hoy', ui: { company: '', firstModel: '', model: '', entModel: '', qty: 1, result: 'reparado', modulo: '' },
    // P6: avisos de la entrega con nº de módulo: «¿sigue vigente?» ({modulo, n, tm, model}) y «Sin nº de módulo» ({res})
    modAviso: null, sinNum: null,
    fold: new Set(), sumOpen: new Set(), recent: null, undo: null, imp: null, corr: null, delAsk: false, ed: null, lastF: null, histLimit: 14, toast: '',
    // pestaña Archivos
    lastBackup: null, exp: { from: '', to: '' }, fileMsg: null, pick: null, catPrev: null, impPrev: null,
    // instalación, sin conexión y versión
    plat: { os: 'otro', installed: false, mustInstall: false, canInstallHere: false }, blocked: false,
    sw: 'comprobando…', waiting: null, installEvt: null, installHidden: false, updating: false,
    // P3: avisos de Hoy (los «✕» solo se recuerdan en memoria) y Diagnóstico
    tz: null, avisoX: {}, hoyMsg: null, resAv: null, caches: [], diagOpen: false, diagMsg: null,
    // P4: versión que espera (leída de su caché), acciones en marcha, «Actualizada a X», base cerrada por otra ventana,
    // versión activada por otra ventana y simulación de los avisos (?sim-ver=)
    reg: null, waitVer: null, enMarcha: 0, actualizada: null, dbCerrada: false, otraVentana: false, simVer: undefined
  };
  // P4: novedades de la versión publicada. Se escriben AL PUBLICAR, junto con version.js; solo se muestran si «version»
  // coincide con la de version.js, así nunca sale un texto viejo (si no coincide: «Actualizada a X» a secas).
  const NOVEDADES = { version: '2026.12.11-1', texto: 'corregir el nº de módulo al editar (✎), pantalla de aviso si la app no arranca, actualizaciones más seguras y la barra Deshacer ya no quita el foco.' };
  const BLOCK_MSG = 'En iPhone hay que abrir la app desde el icono instalado (Compartir → Añadir a pantalla de inicio). Hasta entonces no se puede fichar ni importar.';
  const env = () => ({ nav: navigator, doc: document, URL, Blob, File: typeof File === 'function' ? File : undefined });
  // P7 (D-P7-4): fuera de *.github.io (localhost, la red local) es la app de prueba: exporta con la marca y PRUEBA_,
  // admite al importar los archivos de prueba y lo dice una franja en Archivos. La publicada exporta como siempre.
  const PRUEBA = FL.esPrueba(location.hostname), PR = { prueba: PRUEBA };
  let toastTimer = null;

  // ---------------- mensajes y guardado ----------------
  function toast(msg) {
    S.toast = msg; const el = $('toast'); if (!el) return;
    el.textContent = msg; el.hidden = !msg; clearTimeout(toastTimer);
    if (msg) toastTimer = setTimeout(() => { S.toast = ''; el.hidden = true; }, 6000);
  }
  // Guarda lo que devuelve una acción de logic.js; si falla no cambia nada en pantalla.
  // after (opcional): lo que la acción cambia en el estado al guardar bien, antes del único pintado
  async function commit(r, after) {
    if (S.blocked) { toast(BLOCK_MSG); return false; }
    if (r.error) { toast(r.error); return false; }
    try { await S.store.putEvents(r.put); }
    catch (e) { console.error(e); toast('No se pudo guardar el fichaje: ' + (e && e.message || e)); return false; }
    S.events = L.apply(S.events, r.put); toast(''); if (after) after(); render(); return true;
  }
  const dev = () => S.dev.id;
  // Último fichaje de este móvil: se recalcula solo si cambian los eventos (S.events siempre se sustituye entero)
  function lastF() {
    const c = S.lastF;
    if (c && c.events === S.events && c.dev === dev()) return c.e;
    const e = L.lastFichaje(S.events, dev());
    S.lastF = { events: S.events, dev: dev(), e };
    return e;
  }
  // Tras editar o borrar: «Deshacer» y la ventana de imputación de esa jornada ya no valen
  function tocada(jid) {
    if (S.undo && S.undo.jornadaId === jid) S.undo = null;
    if (S.imp && S.imp.jid === jid) S.imp = null;
  }
  const info = () => L.openInfo(S.events, new Date(), S.catalog, dev());
  // P6 (D-P6-2): el nº de módulo en curso se guarda en meta.moduloActual (no viaja en las copias) para que sobreviva
  // al cierre de la app; si no se puede guardar, sigue en memoria
  function guardaModulo() {
    try { const p = S.store.setMeta('moduloActual', String(S.ui.modulo || '')); if (p && p.catch) p.catch(() => {}); } catch (e) { /* solo en memoria */ }
  }
  // P6: foco al campo del nº de módulo, con el cursor al final
  function enfocaModulo() {
    const el = $('modulo');
    if (enfoca(el)) try { const f = String(el.value || '').length; el.setSelectionRange(f, f); } catch (e) { /* ignorar */ }
  }
  // P6: quita un aviso sin repintar (escribir en el campo conserva el foco y lo escrito)
  function quita(id) { const el = $(id); if (el && el.remove) el.remove(); }

  // ---------------- acciones ----------------
  const act = {
    async start() {
      await commit(L.start(S.events, dev(), S.catalog, { company: S.ui.company, firstModel: S.ui.firstModel }),
        () => { S.ui.entModel = S.ui.firstModel; S.ui.firstModel = ''; S.ui.model = ''; S.ui.qty = 1; S.ui.result = 'reparado'; S.undo = null; });
    },
    async changeModel() {
      const m = S.ui.model;
      await commit(L.changeModel(S.events, dev(), S.catalog, m), () => { S.ui.entModel = m; S.ui.model = ''; });
    },
    async pause() { await commit(L.togglePause(S.events, dev(), S.catalog)); },
    async end() {
      const r = L.end(S.events, dev(), S.catalog); if (r.error) return toast(r.error);
      if (!(await commit(r))) return;
      S.undo = r.undo; S.corr = null; S.delAsk = false;
      const pend = L.pendingImput(S.events, r.undo.jornadaId, new Date(), S.catalog);
      if (pend.length) openImput(r.undo.jornadaId);
      render();
    },
    // sinNumero === true: «Guardar sin número» del aviso (vuelve a leer y validar lo que hay ahora en la tarjeta)
    async entrega(el, sinNumero) {
      // sin modelo elegido, L.entrega usa el de la jornada abierta (y avisa si no hay jornada): no hace falta analizar aquí
      const modulo = String(S.ui.modulo || '').trim(), res = S.ui.result;
      const r = L.entrega(S.events, dev(), S.catalog, { model: S.ui.entModel, qty: S.ui.qty, result: res, modulo });
      S.sinNum = null; S.modAviso = null;
      // P6: un reparado o sin reparar sin nº de módulo no se guarda sin preguntar (aviso en la tarjeta); el descartado no pregunta
      if (!r.error && !S.blocked && !modulo && res !== 'descartado' && sinNumero !== true) {
        S.sinNum = { res }; render(); enfoca($('sinnum-escribir')); return;
      }
      // tras cada entrega: cantidad 1 y «Reparado»; el nº de módulo se queda hasta cambiarlo a mano.
      // P6: si con esta entrega el módulo completa sus tiles por módulo, se pregunta si el número sigue vigente
      await commit(r, () => { S.ui.qty = 1; S.ui.result = 'reparado'; S.modAviso = L.moduloCompleto(S.events, S.catalog, r.put[0]); });
    },
    sinNumGuardar() { const av = S.sinNum; S.sinNum = null; if (av) return act.entrega(null, true); render(); },
    sinNumEscribir() { S.sinNum = null; render(); enfocaModulo(); },
    modMantener() { S.modAviso = null; render(); enfocaModulo(); },
    // «Vaciar» solo vacía el campo si sigue con el número del aviso
    modVaciar() {
      const av = S.modAviso; S.modAviso = null;
      if (av && String(S.ui.modulo || '').trim() === av.modulo) { S.ui.modulo = ''; guardaModulo(); }
      render(); enfocaModulo();
    },
    qty(el) { S.ui.qty = Math.max(1, Math.min(L.MAX_QTY, (Math.round(Number(S.ui.qty)) || 1) + Number(el.dataset.d))); const q = $('qty'); if (q) q.value = S.ui.qty; },
    result(el) { S.ui.result = el.dataset.r; render(); },
    async undoEnd() {
      if (!S.undo || Date.now() > S.undo.until) { S.undo = null; return render(); }
      const ids = S.undo.ids; S.undo = null; S.imp = null;
      await commit(L.undoEnd(S.events, ids));
    },
    fold(el) { const id = el.dataset.jid; S.fold.has(id) ? S.fold.delete(id) : S.fold.add(id); render(); },
    tab(el) { S.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
    more() { S.histLimit += 14; render(); },
    corrOpen() { const e = lastF(); if (e) { S.corr = { hm: V.hm(Date.parse(e.ts)) }; S.delAsk = false; render(); } },
    corrCancel() { S.corr = null; render(); },
    async corrSave() {
      const v = ($('corr-time') || {}).value;
      const r = L.correctLast(S.events, dev(), v, new Date(), S.catalog);
      await commit(r, () => { S.corr = null; tocada(r.event.jornadaId); });
    },
    delAsk() { S.delAsk = true; S.corr = null; render(); },
    delNo() { S.delAsk = false; render(); },
    async delYes() {
      S.delAsk = false; const r = L.deleteLast(S.events, dev(), new Date(), S.catalog);
      await commit(r, () => tocada(r.event.jornadaId));
    },
    // ---- editar o borrar cualquier fichaje de este móvil (botón ✎ del detalle de la jornada) ----
    edOpen(el) {
      const e = S.events.find(x => x.id === el.dataset.eid); if (!e || e.deleted || e.dev !== dev()) return;
      S.ed = { id: e.id, hm: V.hm(Date.parse(e.ts)), company: e.company || '', model: e.model || '', qty: e.qty || 1, result: e.result || 'reparado', modulo: F.normModulo(e.modulo) || '', toModel: e.toModel || '', ask: false, confirm: '', err: '' };
      render();
    },
    edClose() { S.ed = null; render(); },
    edRes(el) { if (S.ed) { S.ed.result = el.dataset.r; render(); } },
    edQty(el) { if (!S.ed) return; S.ed.qty = Math.max(1, Math.min(L.MAX_QTY, (Math.round(Number(S.ed.qty)) || 1) + Number(el.dataset.d))); const q = $('ed-qty'); if (q) q.value = S.ed.qty; },
    async edSave() {
      const E = S.ed; if (!E) return;
      const ev = S.events.find(x => x.id === E.id); if (!ev) { S.ed = null; return render(); }
      const c = {};
      if (ev.type !== 'imputacion') c.hm = E.hm;
      if (ev.type === 'jornada_inicio') c.company = E.company;
      if (ev.type === 'modelo' || ev.type === 'entrega') c.model = E.model;
      if (ev.type === 'entrega') { c.qty = E.qty; c.result = E.result; c.modulo = E.modulo; }     // P7: también el nº de módulo
      if (ev.type === 'imputacion') c.toModel = E.toModel;
      const r = L.editar(S.events, dev(), S.catalog, E.id, c, new Date());
      if (r.error) { E.err = r.error; return render(); }
      await commit(r, () => { S.ed = null; tocada(r.event.jornadaId); });
    },
    edDelAsk() {
      const E = S.ed; if (!E) return;
      const Q = L.aBorrar(S.events, dev(), S.catalog, E.id, new Date()), ev = S.events.find(x => x.id === E.id);
      if (Q.error) { E.err = Q.error; return render(); }
      E.ask = true; E.err = ''; E.confirm = V.borrarTxt(Q, ev); render();
    },
    edDelNo() { if (S.ed) { S.ed.ask = false; render(); } },
    async edDelYes() {
      const E = S.ed; if (!E) return;
      const r = L.borrar(S.events, dev(), S.catalog, E.id, new Date());
      if (r.error) { E.ask = false; E.err = r.error; return render(); }
      await commit(r, () => { S.ed = null; tocada(r.event.jornadaId); });
    },
    imputar(el) { openImput(el.dataset.jid); render(); },
    impLater() { S.imp = null; render(); },
    async impSave() {
      if (!S.imp) return;
      const left = Object.keys(S.imp.sel).filter(m => S.imp.sel[m] === undefined);
      if (left.length) return toast('Elige un modelo (o «Dejar sin asignar») para: ' + left.join(', '));
      const r = L.imputar(S.events, dev(), S.catalog, S.imp.jid, S.imp.sel);
      if (r.error) return toast(r.error);
      const jid = S.imp.jid; S.imp = null;
      // si el fin aún se puede deshacer, deshacerlo quita también estas imputaciones
      if (S.undo && Date.now() < S.undo.until && S.undo.jornadaId === jid) S.undo.ids.push(...r.put.map(e => e.id));
      await commit(r);
    }
  };
  // ---------------- archivos: catálogo, copia, restauración y exportación ----------------
  const msg = (tone, text) => { S.fileMsg = text ? { tone, text } : null; }, msgArchivos = msg;
  Object.assign(act, {
    pickFile(el) { if (S.blocked) { toast(BLOCK_MSG); return; } S.pick = el.dataset.kind; const i = $('file'); i.value = ''; i.click(); },
    async exportFile(el) {
      const what = el.dataset.what, now = new Date();
      // P3: la copia también se comparte desde el aviso de Hoy (data-from="hoy"): misma copia y mismo lastBackup; el
      // mensaje sale en Hoy en vez de en Archivos
      const msg = el.dataset.from === 'hoy' ? (tone, text) => { S.hoyMsg = text ? { tone, text } : null; } : msgArchivos;
      let r, name;
      if (what === 'backup') {
        if (!S.events.length) { msg('err', 'Todavía no hay fichajes que guardar.'); return render(); }
        r = FL.buildBackup(S.events, S.dev, now, PR); name = FL.nameBackup(F.dayOf(now), PR);
      } else {
        const { from, to } = S.exp;
        if (from && to && from > to) { msg('err', 'La fecha «desde» es posterior a «hasta».'); return render(); }
        r = FL.buildEvents(S.events, S.dev, from, to, now, PR); name = FL.nameEvents(from, to, F.dayOf(now), PR);
        if (r.ok && !r.count) { msg('err', 'No hay fichajes en esas fechas.'); return render(); }
      }
      if (!r.ok) { msg('err', 'No se puede generar el archivo: ' + r.errors.join(', ')); return render(); }
      let res;
      try { res = await FL.deliver(env(), name, FL.toText(r.file), el.dataset.mode); }
      catch (e) { console.error(e); msg('err', 'No se pudo entregar el archivo: ' + (e && e.message || e)); return render(); }
      if (res === 'cancelado') { msg(null); return render(); }
      if (what === 'backup') { S.lastBackup = F.localIso(now); try { await S.store.setMeta('lastBackup', S.lastBackup); } catch (e) { /* solo informativo */ } }
      // las ediciones y los borrados solo llegan al escritorio si se importa con «Reemplazar»: se avisa aquí
      const cambios = FL.countChanges(r.file);
      msg(cambios ? 'warn' : 'ok', `${res === 'compartido' ? 'Compartido' : 'Descargado'}: ${name} · ${V.plural(r.count, 'evento', 'eventos')}.` + (res === 'descargado' ? ' Búscalo en la carpeta de descargas del móvil.' : '')
        + (what === 'backup' && res === 'compartido' ? ' Comprueba que el archivo ha llegado.' : '')
        + (cambios ? ` Este archivo lleva ${V.plural(cambios, 'edición o borrado', 'ediciones o borrados')}: impórtalo con Reemplazar.` : ''));
      render();
    },
    catCancel() { S.catPrev = null; render(); },
    async catApply() {
      const P = S.catPrev; if (!P) return;
      if (S.blocked) { S.catPrev = null; toast(BLOCK_MSG); return render(); }
      const cat = { ...P.catalog, importedAt: F.localIso(new Date()) };
      try { await S.store.setMeta('catalog', cat); }
      catch (e) { console.error(e); msg('err', 'No se pudo guardar el catálogo: ' + (e && e.message || e)); S.catPrev = null; return render(); }
      S.catalog = cat; S.catPrev = null;
      if (!cat.companies.includes(S.ui.company)) { S.ui.company = ''; S.ui.firstModel = ''; }
      msg('ok', `Catálogo importado: ${V.plural(cat.companies.length, 'empresa', 'empresas')} y ${V.plural(cat.models.length, 'modelo', 'modelos')}, sin precios.`); render();
    },
    impCancel() { S.impPrev = null; render(); },
    async impApply() {
      const P = S.impPrev; if (!P || P.busy || !P.counts.marcados) return;
      if (S.blocked) { S.impPrev = null; toast(BLOCK_MSG); return render(); }
      P.busy = true; render();
      const ap = FL.applyPreview(S.events, P.cmp, P.selected);
      try {
        if (P.adopt && P.canAdopt) { await S.store.setMeta('device', { id: P.v.device.id, name: P.v.device.name || 'Móvil' }); S.dev = { id: P.v.device.id, name: P.v.device.name || 'Móvil' }; }
        await S.store.putEvents(ap.changed);
      } catch (e) { console.error(e); P.busy = false; msg('err', 'No se pudo guardar la importación: ' + (e && e.message || e)); S.impPrev = null; return render(); }
      S.events = ap.events; S.impPrev = null;
      const pisa = L.analysis(S.events, new Date(), S.catalog).overlaps.some(o => o.crossDevice);
      msg('ok', `Importado: ${V.plural(ap.added, 'nuevo', 'nuevos')} y ${V.plural(ap.replaced, 'reemplazado', 'reemplazados')}.` + (pisa ? ' Hay jornadas que se pisan entre dispositivos: aparece el aviso en Hoy y en Histórico.' : ''));
      render();
    }
  });
  Object.assign(act, {
    async installApp() {
      const e = S.installEvt; if (!e) return;
      S.installEvt = null;
      try { e.prompt(); await e.userChoice; } catch (err) { /* el usuario puede cancelar */ }
      render();
    },
    hideInstall() { S.installHidden = true; render(); },
    // P3: «✕» de un aviso de Hoy, solo en memoria. La copia, hasta el día siguiente (y por tipo: el aviso de cierre
    // vuelve a salir aunque se haya cerrado el de los días); la zona, mientras no cambie
    avisoX(el) {
      const k = el.dataset.aviso, now = new Date();
      if (k === 'zona') S.avisoX.zona = S.tz;
      else if (k === 'copia') { const c = L.avisoCopia(resAv(), S.lastBackup, now); if (c) S.avisoX.copia = F.dayOf(now) + '|' + c.tipo; }
      render();
    },
    async diagCopy() {
      const t = V.diagTexto(diag());
      try { await navigator.clipboard.writeText(t); S.diagMsg = { tone: 'ok', text: 'Diagnóstico copiado. Pégalo en un mensaje o en Notas.' }; S.diagSel = false; }
      catch (e) { S.diagMsg = { tone: 'warn', text: 'No se ha podido copiar solo: mantén pulsado el texto y elige «Copiar».' }; S.diagSel = true; }
      render();
      if (S.diagSel) try { const p = $('diag-txt'), r = document.createRange(), s = window.getSelection(); r.selectNodeContents(p); s.removeAllRanges(); s.addRange(r); } catch (e) { /* seleccionar es solo una ayuda */ }
    },
    updateApp() {
      if (!S.waiting || S.updating || ocupado()) return;
      if (S.simVer) { S.waiting = null; S.actualizada = { ver: self.APP_VERSION, texto: NOVEDADES.texto }; return render(); }   // simulación: no se recarga nada
      S.updating = true; render();
      // Hasta la recarga no se atiende ningún clic (updating); si en 10 s no ha tomado el control, la página vuelve a quedar libre
      FI.applyUpdate(S.waiting, navigator, () => location.reload(), { ms: 10000, setTimeout: (f, ms) => setTimeout(f, ms),
        onTimeout: () => { S.updating = false; S.waiting = (S.reg && S.reg.waiting) || null; render(); } });
    },
    actX() { S.actualizada = null; render(); },
    recargar() { location.reload(); }
  });
  // P4: hay algo abierto o en marcha que una recarga perdería: ventanas (edición ✎, imputación, importación, catálogo),
  // corregir o borrar el último fichaje, la barra «Deshacer» o una acción que aún no ha terminado (guardar, compartir…)
  function ocupado() {
    return !!(S.ed || S.imp || S.impPrev || S.catPrev || S.corr || S.delAsk || (S.undo && Date.now() < S.undo.until) || S.enMarcha > 0
      || S.modAviso || S.sinNum);                                      // P6: una pregunta del nº de módulo a medias
  }
  async function onFile(file) {
    const kind = S.pick; S.pick = null; if (!file) return;
    if (S.blocked) { toast(BLOCK_MSG); return; }
    let text;
    try { text = await file.text(); } catch (e) { msg('err', 'No se pudo leer el archivo.'); return render(); }
    const op = { nombre: file.name, prueba: PRUEBA };          // P7 (D-P7-3, D-P7-5): archivos del MODO PRUEBA
    if (kind === 'catalog') {
      const r = FL.readCatalog(text, op);
      if (!r.ok) { msg('err', r.rechazoPrueba ? r.errors[0] : 'Catálogo rechazado: ' + r.errors.join(' ')); return render(); }
      const O = info(), gone = O && !r.catalog.companies.includes(O.j.company) ? O.j.company : '';
      msg(null); S.catPrev = { catalog: r.catalog, changes: FL.catalogChanges(S.catalog, r.catalog), hadCatalog: !!S.catalog, openCompanyGone: gone };
    } else {
      const v = FL.readEvents(text, op);
      if (!v.ok) { msg('err', v.rechazoPrueba ? v.errors[0] : 'Archivo rechazado: ' + v.errors.join(' ')); return render(); }
      msg(null);
      S.impPrev = { v, mode: 'nuevos', busy: false, adopt: false, canAdopt: !S.events.length && v.kind === 'backup' && !!(v.device && v.device.id && v.device.id !== S.dev.id),
        fileInfo: { kind: v.kind, device: v.device, exportedAt: v.exportedAt, invalid: v.invalid.length } };
      refreshImp(true);
    }
    render();
  }
  // P5 (D-P5-4): inicio de cada jornada que ya está en este móvil, para nombrar en la importación las jornadas cuyo
  // inicio no viene en el archivo. Se arma una vez por pintado y solo con la importación abierta.
  function iniLocal() {
    const m = new Map();
    for (const e of S.events) if (!e.deleted && e.type === 'jornada_inicio') m.set(e.jornadaId, e);
    return jid => m.get(jid) || null;
  }
  // Recalcula la previsualización (con modo nuevo si reset; si no, conserva la selección manual)
  const impOpts = () => ({ now: new Date(), companyOf: L.companyOf(S.catalog) });
  function refreshImp(reset) {
    const P = S.impPrev; if (!P) return;
    if (reset) { const pv = FL.previewImport(S.events, P.v, P.mode, impOpts()); Object.assign(P, { cmp: pv.cmp, selected: pv.selected, groups: pv.groups }); }
    P.counts = F.importCounts(P.cmp.items, P.selected);
    P.overlaps = F.importOverlaps(S.events, P.cmp.items, P.selected, impOpts());
  }

  function openImput(jid) {
    const pend = L.pendingImput(S.events, jid, new Date(), S.catalog);
    if (!pend.length) return toast('Esta jornada no tiene horas pendientes de imputar.');
    S.imp = { jid, sel: Object.fromEntries(pend.map(m => [m, undefined])) };
  }

  // ---------------- pantallas ----------------
  const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;

  function startCard() {
    const cs = L.companies(S.catalog);
    if (!cs.length) return `<section class="card"><h2>Sin catálogo</h2><p class="dim">Esta app aún no tiene empresas ni modelos. El catálogo entra desde el archivo que se exporta en el escritorio («⇩ Catálogo para el móvil»).</p>
      <button class="big go" data-act="tab" data-tab="files">Ir a Archivos para importarlo</button></section>`;
    if (!cs.includes(S.ui.company)) S.ui.company = '';
    const ms = S.ui.company ? L.modelsOf(S.catalog, S.ui.company) : [];
    if (!ms.includes(S.ui.firstModel)) S.ui.firstModel = '';
    return `<section class="card"><h2>Iniciar jornada</h2>
      <label class="lbl" for="company">Empresa</label>
      <select id="company" data-ui="company">${opt('', '— Elige la empresa —', !S.ui.company)}${cs.map(c => opt(c, c, c === S.ui.company)).join('')}</select>
      <label class="lbl" for="firstModel">Primer modelo (opcional)</label>
      <select id="firstModel" data-ui="firstModel"${S.ui.company ? '' : ' disabled'}>${opt('', '— Sin modelo todavía —', !S.ui.firstModel)}${ms.map(m => opt(m, m, m === S.ui.firstModel)).join('')}</select>
      <button class="big go" data-act="start"${S.ui.company ? '' : ' disabled'}><span aria-hidden="true">▶</span> INICIAR JORNADA</button></section>`;
  }

  function workCard(O) {
    const ms = L.modelsOf(S.catalog, O.j.company), paused = !!O.pause;
    const entModel = ms.includes(S.ui.entModel) ? S.ui.entModel : (O.model || '');
    const R = [['reparado', 'Reparado'], ['sin_reparar', 'Sin reparar'], ['descartado', 'Descartado']];
    return `<section class="card">
      <div class="two">
        <button class="big warnbtn" data-act="pause">${paused ? '<span aria-hidden="true">▶</span> REANUDAR' : '<span aria-hidden="true">⏸</span> PAUSA'}</button>
        <button class="big stop" data-act="end"><span aria-hidden="true">⏹</span> FIN DE JORNADA</button></div>
      <h2>Entrega</h2>
      <label class="lbl" for="entModel">Modelo</label>
      <select id="entModel" data-ui="entModel"${paused ? ' disabled' : ''}>${opt('', '— Elige el modelo —', !entModel)}${ms.map(m => opt(m, m, m === entModel)).join('')}</select>
      <div class="seg" role="radiogroup" aria-label="Resultado">${R.map(([k, t]) => `<button role="radio" aria-checked="${S.ui.result === k}" class="${S.ui.result === k ? 'on ' + k : ''}" data-act="result" data-r="${k}"${paused ? ' disabled' : ''}>${t}</button>`).join('')}</div>
      <div class="qty"><button class="step" data-act="qty" data-d="-1" aria-label="Menos"${paused ? ' disabled' : ''}>−</button>
        <input id="qty" data-ui="qty" type="number" inputmode="numeric" min="1" max="${L.MAX_QTY}" value="${S.ui.qty}" aria-label="Cantidad"${paused ? ' disabled' : ''}>
        <button class="step" data-act="qty" data-d="1" aria-label="Más"${paused ? ' disabled' : ''}>+</button></div>
      ${moduloCampo(paused)}
      <button class="big go" data-act="entrega"${paused ? ' disabled' : ''}><span aria-hidden="true">✔</span> REGISTRAR ENTREGA</button>
      ${paused ? '<p class="dim small">En pausa: reanuda para registrar entregas o cambiar de modelo.</p>' : moduloAvisos()}
      <h2>Cambiar de modelo</h2>
      <div class="two"><select id="model" data-ui="model" aria-label="Modelo nuevo"${paused ? ' disabled' : ''}>${opt('', '— Modelo nuevo —', !S.ui.model)}${ms.filter(m => m !== O.model).map(m => opt(m, m, m === S.ui.model)).join('')}</select>
        <button class="big" data-act="changeModel"${paused || !S.ui.model ? ' disabled' : ''}>Cambiar</button></div></section>`;
  }

  // P6: campo del nº de módulo (opcional, texto, máx. 40). Escribir no repinta; se queda tras cada entrega.
  // El bloque va entero en una línea <div class="modnum">…</div> (el arnés lo quita al comparar con el P5b).
  function moduloCampo(paused) {
    return `<div class="modnum"><label class="lbl" for="modulo">Nº de módulo (opcional)</label><input id="modulo" data-ui="modulo" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" inputmode="text" spellcheck="false" placeholder="—" value="${esc(S.ui.modulo)}"${paused ? ' disabled' : ''}></div>`;
  }
  // P6: avisos dentro de la tarjeta, bajo «Registrar entrega»: «¿sigue vigente?» y «Sin nº de módulo»
  function moduloAvisos() {
    let h = '';
    const a = S.modAviso;
    if (a) h += `<div class="modav" id="mod-aviso" role="alert"><b>Módulo completo</b><p>Módulo <b>${esc(a.modulo)}</b>: ya suma ${V.pluralN(a.n, 'tile', 'tiles')} de ${esc(a.model)} entre reparados y sin reparar (${V.num(a.tm)} por módulo). ¿Sigue vigente este número de módulo?</p>
      <div class="two"><button class="big go" data-act="modMantener"><span aria-hidden="true">✔</span> MANTENER</button><button class="big warnbtn" data-act="modVaciar"><span aria-hidden="true">✖</span> VACIAR</button></div></div>`;
    if (S.sinNum) h += `<div class="modav" id="sinnum-aviso" role="alert"><b>Sin nº de módulo</b><p>Esta entrega no lleva nº de módulo. ¿La guardas así o escribes el número?</p>
      <div class="two"><button class="big warnbtn" data-act="sinNumGuardar"><span aria-hidden="true">✔</span> GUARDAR SIN NÚMERO</button><button class="big" id="sinnum-escribir" data-act="sinNumEscribir"><span aria-hidden="true">✎</span> ESCRIBIR NÚMERO</button></div></div>`;
    return h;
  }

  function lastCard() {
    const e = lastF(); if (!e) return '';
    const t = Date.parse(e.ts);
    let what = V.LABEL[e.type];
    if (e.type === 'entrega') what = `${V.RES[e.result]} ×${V.num(e.qty)} · ${e.model}`;
    else if (e.type === 'modelo') what += ' · ' + e.model;
    else if (e.type === 'jornada_inicio') what += ' · ' + e.company;
    let body;
    if (S.corr) body = `<div class="corr"><label class="lbl" for="corr-time">Nueva hora</label><input id="corr-time" type="time" value="${esc(S.corr.hm)}">
      <div class="two"><button class="big go" data-act="corrSave">Guardar hora</button><button class="big" data-act="corrCancel">Cancelar</button></div></div>`;
    else if (S.delAsk) body = `<div class="corr"><p><b>¿Borrar este fichaje?</b>${e.type === 'jornada_fin' ? ' La jornada volverá a estar abierta.' : e.type === 'jornada_inicio' ? ' Se borra la jornada entera.' : ''}</p>
      <div class="two"><button class="big stop" data-act="delYes">Sí, borrar</button><button class="big" data-act="delNo">No</button></div></div>`;
    else body = `<div class="two"><button class="big" data-act="corrOpen"><span aria-hidden="true">✎</span> Corregir hora</button><button class="big" data-act="delAsk"><span aria-hidden="true">🗑</span> Borrar</button></div>`;
    return `<section class="card"><h2>Último fichaje</h2><div class="last"><time>${V.hm(t)}</time><span>${esc(what)}</span></div>${body}</section>`;
  }

  // Contexto de un pintado: un solo «ahora» y un solo análisis completo, que se calcula la primera vez que se pide
  // y se reutiliza en Hoy, Histórico y la ventana de imputación
  function paintCtx() {
    const R = { now: new Date(), A: null };
    R.ana = () => R.A || (R.A = L.analysis(S.events, R.now, S.catalog));
    return R;
  }
  // Bloques de día de las jornadas que cumplen filter, del más reciente al más antiguo. Solo se construyen los «limit»
  // primeros (sin límite: todos); days lleva todos los días, para contar los que faltan por enseñar.
  function daysHtml(R, filter, limit) {
    const A = R.ana(), today = F.dayOf(R.now), byDay = new Map();
    for (const j of A.jornadas) if (j.day && filter(j, today)) (byDay.get(j.day) || byDay.set(j.day, []).get(j.day)).push(j);
    const days = [...byDay.keys()].sort().reverse(), shown = limit === undefined ? days : days.slice(0, limit);
    const vis = new Set(shown.flatMap(d => byDay.get(d).map(j => j.jornadaId))), byJ = new Map();
    for (const e of S.events) if (!e.deleted && vis.has(e.jornadaId)) (byJ.get(e.jornadaId) || byJ.set(e.jornadaId, []).get(e.jornadaId)).push(e);
    const ovIds = new Set(A.overlaps.flatMap(x => [x.a, x.b]));
    return { A, days, html: shown.map(d => V.dayBlock(d, byDay.get(d), byJ, { fold: S.fold, devId: dev(), ovIds, today: d === today, sumOpen: S.sumOpen, edit: !S.blocked })) };
  }

  // P3 · avisos de Hoy: reloj, zona y copia. La pasada por los eventos va en caché mientras no cambien
  function resAv() {
    const c = S.resAv;
    if (c && c.events === S.events && c.dev === dev()) return c.R;
    const R = L.resumenAvisos(S.events, dev());
    S.resAv = { events: S.events, dev: dev(), R };
    return R;
  }
  function avisos(R) {
    if (S.blocked) return '';
    const A = resAv(), hoy = F.dayOf(R.now), copia = L.avisoCopia(A, S.lastBackup, R.now);
    return V.avisosHoy({
      msg: S.hoyMsg,
      reloj: L.relojAdelantado(A, R.now),
      zona: L.zonaDistinta(S.tz) && S.avisoX.zona !== S.tz ? S.tz : null,
      copia: copia && S.avisoX.copia !== hoy + '|' + copia.tipo ? copia : null,
      persistNo: !(S.persist && S.persist.persisted),
      share: FL.canShareFiles(env(), 'a.json', '{}')
    });
  }
  function leeZona() { try { S.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) { S.tz = null; } }

  function viewHoy(R) {
    const O = L.openInfo(S.events, R.now, S.catalog, dev(), R.ana());
    const t = daysHtml(R, (j, today) => j.day === today || j.open);
    return avisos(R) + V.overlapBanner(t.A) + panelHtml(R.now) + (S.blocked ? '' : (O ? workCard(O) : startCard()) + lastCard())
      + `<h2 class="zone">Hoy</h2>` + (t.html.join('') || '<p class="dim">Hoy no hay fichajes.</p>');
  }
  function viewHist(R) {
    const t = daysHtml(R, (j, today) => j.day !== today && !j.open, S.histLimit), shown = t.html;
    return V.overlapBanner(t.A) + `<h2 class="zone">Histórico</h2>` + (shown.length ? shown.join('') : '<p class="dim">Todavía no hay jornadas anteriores.</p>')
      + (t.days.length > shown.length ? `<button class="big" data-act="more">Ver ${V.plural(Math.min(14, t.days.length - shown.length), 'día', 'días')} más</button>` : '');
  }
  // Pestaña Archivos
  function viewFiles() {
    const cat = S.catalog, share = FL.canShareFiles(env(), 'a.json', '{}');
    const when = iso => iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '';
    // P3 (G1): el mismo criterio que el aviso de Hoy, en días de calendario
    const dCopia = L.diasDesde(S.lastBackup, new Date()), stale = !S.lastBackup || dCopia >= L.COPIA_DIAS;
    const P = S.persist || {}, pNo = !P.persisted, mb = b => (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
    const btns = (what) => `<div class="two">${share ? `<button class="big go" data-act="exportFile" data-what="${what}" data-mode="compartir">Compartir</button>` : ''}<button class="big${share ? '' : ' go'}" data-act="exportFile" data-what="${what}" data-mode="descargar">Descargar</button></div>`;
    // P7 (D-P7-4): franja del MODO PRUEBA (solo fuera de *.github.io)
    const franja = PRUEBA ? '<div class="warnbox" id="franja-prueba" role="note"><b>MODO PRUEBA</b>Esta no es la app publicada: lo que exportes lleva la marca de prueba y el nombre «fichaje_PRUEBA_…», y la app real no lo importa.</div>' : '';
    return franja + (S.fileMsg ? `<div class="msg ${S.fileMsg.tone}" role="status">${esc(S.fileMsg.text)}</div>` : '')
      + `<section class="card"><h2>Catálogo</h2>
        ${cat ? `<div class="row2"><span class="dim">Empresas</span><b>${cat.companies.length}</b></div><div class="row2"><span class="dim">Modelos</span><b>${cat.models.length}</b></div>
          <div class="row2"><span class="dim">Generado</span><b>${esc(cat.exportedAt ? String(cat.exportedAt).slice(0, 10) : '—')}</b></div>` : '<p class="dim">Aún no hay catálogo.</p>'}
        <p class="dim small">Es el archivo «⇩ Catálogo para el móvil» del escritorio. No lleva precios.</p>
        <button class="big" data-act="pickFile" data-kind="catalog"${S.blocked ? " disabled" : ""}>${cat ? 'Importar un catálogo nuevo' : 'Importar catálogo'}</button></section>`
      + `<section class="card"><h2>Copia de seguridad</h2>
        <p class="${stale ? 'warn-t' : 'dim'} small">${S.lastBackup ? 'Última copia: ' + esc(when(S.lastBackup)) + (stale ? ` (hace ${V.plural(dCopia, 'día', 'días')})` : '') : 'Aún no has hecho ninguna copia.'}</p>
        <p class="dim small">Guarda todos los fichajes (también los borrados) con el identificador de este móvil. Hazla a menudo.</p>
        <div class="row2"><span class="dim">Almacenamiento persistente</span><b${pNo ? ' class="warn-t"' : ''}>${P.persisted ? 'sí' : P.supported ? 'no concedido' : 'no disponible'}</b></div>
        ${pNo ? '<p class="warn-t small">El móvil puede borrar los datos de la app si le falta espacio: la copia de seguridad es tu protección.</p>' : ''}
        ${P.usage != null && P.quota ? `<p class="dim small">Espacio usado: ${mb(P.usage)} de ${mb(P.quota)}.</p>` : ''}
        ${btns('backup')}
        <h2>Restaurar o importar eventos</h2>
        <p class="dim small">Abre una copia de seguridad o unos eventos exportados. Verás una previsualización antes de importar: no se pisa nada sin que lo marques, y lo que borraste aquí no reaparece.</p>
        <button class="big" data-act="pickFile" data-kind="events"${S.blocked ? " disabled" : ""}>Elegir archivo de eventos</button></section>`
      + `<section class="card"><h2>Exportar eventos por fechas</h2>
        <div class="dates"><div><label class="lbl" for="exp-from">Desde</label><input id="exp-from" type="date" data-exp="from" value="${esc(S.exp.from)}"></div>
          <div><label class="lbl" for="exp-to">Hasta</label><input id="exp-to" type="date" data-exp="to" value="${esc(S.exp.to)}"></div></div>
        <p class="dim small">Vacío = sin límite. Es el archivo que se carga en el escritorio con «⇪ Importar del móvil».</p>
        ${btns('events')}</section>`
      + `<section class="card"><h2>Este móvil</h2><div class="row2"><span class="dim">Dispositivo</span><b>${esc(S.dev.name)} · ${esc(S.dev.id.slice(0, 8))}</b></div>
        <div class="row2"><span class="dim">Fichajes guardados</span><b>${S.events.length}</b></div>
        <div class="row2"><span class="dim">Versión</span><b>${esc(self.APP_VERSION || '—')}</b></div>
        <div class="row2"><span class="dim">Sin conexión</span><b>${esc(S.sw)}</b></div>
        <div class="row2"><span class="dim">Instalada</span><b>${S.plat.installed ? 'sí' : 'no'}</b></div>
        ${S.plat.canInstallHere && !S.installEvt ? '<p class="dim small">Para instalarla en Android: menú ⋮ de Chrome → «Instalar aplicación» (o «Añadir a la pantalla de inicio»).</p>' : ''}
        <details class="diag" id="diag"${S.diagOpen ? ' open' : ''}><summary>Diagnóstico</summary>
          <p class="dim small">Datos técnicos de la app y del móvil, sin fichajes, empresas ni modelos. Cópialo y mándalo si algo falla.</p>
          <pre id="diag-txt">${esc(V.diagTexto(diag()))}</pre>
          ${S.diagMsg ? `<div class="msg ${S.diagMsg.tone}" role="status">${esc(S.diagMsg.text)}</div>` : ''}
          <button class="big" data-act="diagCopy">Copiar el diagnóstico</button></details></section>`;
  }
  // P3 · datos del Diagnóstico (el texto lo compone V.diagTexto)
  function diag() {
    const mm = q => { try { return !!(window.matchMedia && matchMedia(q).matches); } catch (e) { return false; } };
    const sw = navigator.serviceWorker, now = new Date();
    return { now, version: self.APP_VERSION, dbName: ST.DB_NAME, dbVersion: ST.DB_VERSION, cache: 'fichaje-' + self.APP_VERSION, caches: S.caches,
      sw: S.sw, controlled: !!(sw && sw.controller), waiting: !!S.waiting, events: S.events, devId: dev(), catalog: S.catalog, persist: S.persist,
      tz: S.tz, offsetMin: now.getTimezoneOffset(), reloj: L.relojAdelantado(resAv(), now), plat: S.plat, standalone: navigator.standalone === true,
      displayStandalone: mm('(display-mode: standalone)'), sim: FI.simFrom(location.search), lastBackup: S.lastBackup, ua: navigator.userAgent,
      w: window.innerWidth, h: window.innerHeight, secure: !!window.isSecureContext };
  }
  // Panel en vivo (cada segundo): solo con los eventos recientes. liveCounters solo mira la jornada abierta y las de hoy,
  // así que con este subconjunto da lo mismo que con todo el histórico y no crece con los meses.
  function panelHtml(now) {
    now = now || new Date();
    const C = F.liveCounters(recent(now), now, { companyOf: L.companyOf(S.catalog) });
    return V.statusPanel(C, now.getTime());
  }
  // Se recalcula solo si cambian los eventos (S.events siempre se sustituye entero) o el día
  function recent(now) {
    const day = F.dayOf(now), c = S.recent;
    if (c && c.events === S.events && c.day === day) return c.list;
    const list = L.recentEvents(S.events, day);
    S.recent = { events: S.events, day, list };
    return list;
  }

  function impModal(R) {
    if (!S.imp) return '';
    const j = R.ana().jornadas.find(x => x.jornadaId === S.imp.jid); if (!j) { S.imp = null; return ''; }
    const ms = L.modelsOf(S.catalog, j.company);
    const rows = Object.keys(S.imp.sel).map(m => {
      const s = j.models[m], v = S.imp.sel[m];
      return `<div class="mcard"><div class="mc-h"><b class="mc-name">${esc(m)}</b><span class="mc-hours">${V.dur(s.ms)}</span></div>
        <select data-imp="${esc(m)}" aria-label="Destino de las horas de ${esc(m)}">${opt('', '— Elige —', v === undefined)}${ms.filter(x => x !== m).map(x => opt(x, x + (j.models[x] && j.models[x].rep ? ` · ${V.plural(j.models[x].rep, 'reparado', 'reparados')}` : ''), v === x)).join('')}${opt('__none__', 'Dejar sin asignar (solo cuenta en la media)', v === '')}</select></div>`;
    }).join('');
    return `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="imp-t"><h2 id="imp-t" tabindex="-1"><span aria-hidden="true">↪</span> Horas sin ningún reparado</h2>
      <p class="dim small">Jornada de <b>${esc(j.company)}</b> · ${V.hm(j.start)}–${V.hm(j.end)}. ¿A qué modelo imputas estas horas? Solo se ofrecen modelos de ${esc(j.company)}.</p>${rows}
      <div class="two"><button class="big" data-act="impLater">Decidir más tarde</button><button class="big go" data-act="impSave"><span aria-hidden="true">💾</span> Guardar</button></div></div></div>`;
  }
  // Hoja de edición de un fichaje (✎)
  function edModal() {
    if (!S.ed) return '';
    const ev = S.events.find(x => x.id === S.ed.id); if (!ev || ev.deleted) { S.ed = null; return ''; }
    const ini = S.events.find(e => !e.deleted && e.jornadaId === ev.jornadaId && e.type === 'jornada_inicio');
    return V.editSheet(S.ed, ev, { companies: L.companies(S.catalog), models: L.modelsOf(S.catalog, ini ? ini.company : '') });
  }
  let undoPintado = null;            // P7: el «Deshacer» (S.undo) para el que está pintada la barra
  function undoBar() {
    const left = S.undo ? Math.ceil((S.undo.until - Date.now()) / 1000) : 0;
    if (!S.undo || left <= 0) { S.undo = null; return ''; }
    // P5: solo la frase (fija) es región de estado; la cuenta atrás cambia cada segundo y no se anuncia
    return `<div class="undo"><span role="status"><span aria-hidden="true">⏹</span> Jornada de ${esc(S.undo.company)} cerrada a las ${V.hm(S.undo.endMs)} · ${V.dur(S.undo.endMs - S.undo.startMs)}</span><button data-act="undoEnd" aria-label="Deshacer el fin de jornada"><span aria-hidden="true">↶</span> DESHACER <span aria-hidden="true">(${left})</span></button></div>`;
  }

  // Avisos de arriba: iPhone sin instalar (bloquea), versión nueva y oferta de instalación en Android
  function banners() {
    let h = '';
    if (S.blocked) h += `<section class="card block" role="alert"><h2>⛔ Instala la app para fichar</h2>
      <p>Estás en el navegador. En iPhone, Safari y la app instalada guardan los datos <b>por separado</b> y Safari puede borrar los suyos si no se usa unos días. Por eso <b>no se puede fichar ni importar</b> desde aquí.</p>
      <ol class="steps">${FI.IOS_STEPS.map(x => '<li>' + esc(x) + '</li>').join('')}</ol>
      <p class="dim small">Una vez instalada, este aviso desaparece. Si ya la instalaste, ábrela desde su icono.</p></section>`;
    if (S.dbCerrada) h += `<div class="newver" role="alert"><span>${esc(ST.CERRADA)}</span><button data-act="recargar">Recargar</button></div>`;
    // P4: el aviso de versión nueva no sale mientras haya algo abierto o en marcha (vuelve al cerrarlo); con el número si se sabe
    else if (S.updating || (S.waiting && !ocupado())) h += `<div class="newver" role="status"><span>Hay una versión nueva de la app${S.waitVer ? ' (' + esc(S.waitVer) + ')' : ''}.</span><button data-act="updateApp"${S.updating ? ' disabled' : ''}>${S.updating ? 'Actualizando…' : 'Actualizar'}</button></div>`;
    else if (S.otraVentana && !ocupado()) h += `<div class="newver" role="status"><span>La versión nueva ya está activa. Recarga cuando termines para usarla.</span><button data-act="recargar">Recargar</button></div>`;
    if (S.actualizada) h += `<div class="newver hecho" role="status"><span>✓ Actualizada a <b>${esc(S.actualizada.ver)}</b>.${S.actualizada.texto ? ' Novedades: ' + esc(S.actualizada.texto) : ''}</span><button class="x" data-act="actX" aria-label="Cerrar">✕</button></div>`;
    if (S.tab === 'hoy' && S.plat.canInstallHere && !S.installHidden && S.installEvt)
      h += `<div class="newver" role="status"><span>Instala la app en tu móvil para abrirla como cualquier otra y usarla sin conexión.</span><button data-act="installApp">Instalar</button><button class="x" data-act="hideInstall" aria-label="Ocultar">✕</button></div>`;
    return h;
  }
  function render() {
    // P5: nada se pinta hasta que el arranque ha leído el dispositivo (una escucha temprana, p. ej. la zona al hacerse
    // visible la pestaña o versionchange, no pinta con S.dev vacío ni tapa la pantalla de error del arranque)
    if (!S.dev) return;
    const main = $('main'); if (!main) return;
    const act0 = document.activeElement, keep = act0 && act0.id, keepD = !keep ? descriptor(act0) : '', R = paintCtx();
    const tabB = (k, t) => `<button role="tab" id="tab-${k}" aria-controls="vista" aria-selected="${S.tab === k}" tabindex="${S.tab === k ? 0 : -1}" data-act="tab" data-tab="${k}">${t}</button>`;
    main.innerHTML = `<nav class="tabs" role="tablist">${tabB('hoy', 'Hoy')}${tabB('hist', 'Histórico')}${tabB('files', 'Archivos')}</nav>`
      + banners() + `<div id="vista" role="tabpanel" aria-labelledby="tab-${S.tab}">` + (S.tab === 'hoy' ? viewHoy(R) : S.tab === 'hist' ? viewHist(R) : viewFiles()) + '</div>';
    $('overlay').innerHTML = S.impPrev ? V.importPreview(S.impPrev, F, iniLocal()) :S.catPrev ? V.catalogPreview(S.catPrev) : (impModal(R) || edModal());
    $('undo').innerHTML = undoBar(); undoPintado = S.undo; document.body.classList.toggle('has-undo', !!S.undo);
    if (keep && $(keep) && !$(keep).disabled && keep !== 'qty') try { $(keep).focus(); } catch (e) { /* ignorar */ }
    focoVentana(keepD);
  }
  // P5: foco con las ventanas. «Descriptor» = data-act y demás data-* del botón (los botones no tienen id y se recrean
  // en cada pintado). Al abrir una ventana: foco a su título e inert en lo de detrás; al cerrarla: inert fuera y foco al
  // botón que la abrió (o a la pestaña activa si ya no está); si sigue abierta y se repinta, foco al mismo botón.
  let ventana = '', origen = '', ultimo = '';
  function descriptor(el) {
    if (!el || !el.dataset || !el.dataset.act) return '';
    return Object.keys(el.dataset).sort().map(k => '[data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + '="' + String(el.dataset[k]).replace(/["\\]/g, '\\$&') + '"]').join('');
  }
  function enfoca(el) { if (el && !el.disabled) try { el.focus(); return true; } catch (e) { /* ignorar */ } return false; }
  function busca(zona, d) { try { return d ? document.querySelector('#' + zona + ' ' + d) : null; } catch (e) { return null; } }
  function focoVentana(keepD) {
    const ahora = S.impPrev ? 'impPrev' : S.catPrev ? 'catPrev' : S.imp ? 'imp:' + S.imp.jid : S.ed ? 'ed:' + S.ed.id : '';
    const tit = S.impPrev || S.imp ? 'imp-t' : S.catPrev ? 'cat-t' : 'ed-t';
    const inert = v => { for (const id of ['main', 'undo']) { const e = $(id); if (e) e.inert = v; } };
    if (ahora && ahora !== ventana) {                       // se abre (o cambia de ventana: el origen es el primero)
      if (!ventana) origen = ultimo;
      inert(true); enfoca($(tit));
    } else if (!ahora && ventana) {                         // se cierra
      inert(false); enfoca(busca('main', origen)) || enfoca($('tab-' + S.tab));
      origen = '';
    } else if (ahora && keepD) enfoca(busca('overlay', keepD));   // sigue abierta y se repinta
    ventana = ahora;
  }
  // Una vez por segundo: panel en vivo y cuenta atrás del «Deshacer». Todo sale de las horas de los eventos y de «ahora».
  function tick() {
    if (S.tab === 'hoy' && $('panel') && !S.imp) $('panel').outerHTML = panelHtml();
    if (S.undo) {
      // P7 (D-P7-11): con la barra ya pintada para este mismo «Deshacer», solo cambia la cifra. Así el botón no se
      // recrea cada segundo y no pierde el foco (teclado, VoiceOver). Si cambia el «Deshacer» o se acaba, se repinta.
      const left = Math.ceil((S.undo.until - Date.now()) / 1000);
      const n = left > 0 && undoPintado === S.undo ? $('undo').querySelector('button > span[aria-hidden]:last-child') : null;
      if (n) { n.textContent = '(' + left + ')'; return; }
      const u = undoBar(); $('undo').innerHTML = u; undoPintado = S.undo; if (!u) render();
    }
  }

  // ---------------- eventos del DOM ----------------
  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return;
    const f = act[el.dataset.act]; if (!f) return;
    ultimo = descriptor(el);                                        // P5: a dónde vuelve el foco si este clic abre una ventana
    if (S.updating) return;                                        // P4: tras pulsar «Actualizar», nada hasta la recarga (máx. 10 s)
    if (el.dataset.act !== 'exportFile') S.hoyMsg = null;          // P3: el mensaje de la copia hecha desde Hoy dura hasta la siguiente acción
    if (el.dataset.act !== 'diagCopy') S.diagMsg = null;
    if (el.dataset.act !== 'updateApp') S.actualizada = null;      // P4: «Actualizada a X» dura hasta la siguiente acción
    // P6: cualquier otra acción cierra «¿sigue vigente?» sin cambiar nada (como «Mantener»); «Sin nº de módulo» sigue
    // mientras se toca la propia entrega (cantidad, resultado, volver a registrar), que «Guardar» relee
    const a = el.dataset.act;
    if (S.modAviso && a !== 'modMantener' && a !== 'modVaciar') { S.modAviso = null; quita('mod-aviso'); }
    if (S.sinNum && !['sinNumGuardar', 'sinNumEscribir', 'qty', 'result', 'entrega'].includes(a)) { S.sinNum = null; quita('sinnum-aviso'); }
    // P4: una acción que espera (guardar, compartir…) cuenta como «en marcha»; al acabar, si hay versión nueva, vuelve el aviso
    const p = f(el);
    if (p && typeof p.then === 'function') {
      S.enMarcha++;
      if (S.waiting || S.otraVentana) render();                    // quita el aviso de versión mientras dure
      p.then(fin, e => { console.error(e); fin(); });
    }
  });
  function fin() { S.enMarcha = Math.max(0, S.enMarcha - 1); if (!S.enMarcha && (S.waiting || S.otraVentana) && !ocupado()) render(); }
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (el.dataset.ui) {
      const k = el.dataset.ui; S.ui[k] = k === 'qty' ? Math.max(1, Math.min(L.MAX_QTY, Math.round(Number(el.value)) || 1)) : el.value;
      if (k === 'company') { S.ui.firstModel = ''; render(); } else if (k === 'model') render();
    } else if (el.dataset.ed && S.ed) {
      S.ed[el.dataset.ed] = el.value;
    } else if (el.dataset.imp && S.imp) {
      S.imp.sel[el.dataset.imp] = el.value === '' ? undefined : el.value === '__none__' ? '' : el.value;
    } else if (el.dataset.exp) {
      S.exp[el.dataset.exp] = el.value;
    } else if (el.id === 'file') {
      onFile(el.files && el.files[0]);
    } else if (el.dataset.impmode !== undefined && S.impPrev) {
      S.impPrev.mode = el.value; refreshImp(true); render();
    } else if (el.dataset.impadopt !== undefined && S.impPrev) {
      S.impPrev.adopt = el.checked;
    } else if (el.dataset.impj && S.impPrev) {
      const P = S.impPrev, jg = P.groups.flatMap(g => g.jornadas).find(x => x.jornadaId === el.dataset.impj);
      if (jg) for (const it of jg.items) if (it.status !== 'existe' && !F.importBlocked(it)) { el.checked ? P.selected.add(it.ev.id) : P.selected.delete(it.ev.id); }
      refreshImp(false); render();
    }
  });
  // «Resumen del día por modelo»: se recuerda qué días están abiertos para que el pintado siguiente no los cierre
  document.addEventListener('toggle', ev => {
    const d = ev.target;
    if (!d || !d.classList || !d.classList.contains('daysum') || !d.dataset || !d.dataset.day) return;
    if (d.open) S.sumOpen.add(d.dataset.day); else S.sumOpen.delete(d.dataset.day);
  }, true);
  document.addEventListener('input', ev => {
    if (ev.target.id === 'qty') S.ui.qty = Math.max(1, Math.round(Number(ev.target.value)) || 1);
    else if (ev.target.id === 'modulo') {                           // P6: sin repintar (conserva el foco)
      S.ui.modulo = ev.target.value; guardaModulo();
      if (S.modAviso) { S.modAviso = null; quita('mod-aviso'); }      // el aviso ya no vale
      if (S.sinNum && String(ev.target.value || '').trim()) { S.sinNum = null; quita('sinnum-aviso'); }
    } else if (ev.target.dataset && ev.target.dataset.ed && S.ed) S.ed[ev.target.dataset.ed] = ev.target.value;     // lo escrito sobrevive a un repintado
  });
  // P5: flechas ← → entre pestañas (patrón de pestañas de ARIA: la activa es la única con tabindex 0)
  document.addEventListener('keydown', ev => {
    const t = ev.target, k = ev.key;
    if (!t || !/^tab-/.test(t.id || '') || (k !== 'ArrowLeft' && k !== 'ArrowRight')) return;
    const orden = ['hoy', 'hist', 'files'], i = orden.indexOf(S.tab);
    if (i < 0 || S.updating) return;
    if (ev.preventDefault) ev.preventDefault();
    S.hoyMsg = null; S.diagMsg = null; S.actualizada = null;        // como un clic en la pestaña
    S.modAviso = null; S.sinNum = null;                              // P6: también cierra los avisos del nº de módulo
    S.tab =orden[(i + (k === 'ArrowRight' ? 1 : orden.length - 1)) % orden.length];
    render(); enfoca($('tab-' + S.tab)); window.scrollTo(0, 0);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  // P3: la zona se vuelve a leer al volver a primer plano (viajes); se repinta solo si ha cambiado
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; const z = S.tz; leeZona(); if (z !== S.tz) render(); });
  // P3: el Diagnóstico abierto sigue abierto tras un pintado
  document.addEventListener('toggle', ev => { const d = ev.target; if (d && d.id === 'diag') S.diagOpen = !!d.open; }, true);

  // ---------------- arranque ----------------
  // Plataforma, oferta de instalación y service worker (sin conexión y avisos de versión)
  async function startPlatform() {
    const mm = q => { try { return !!(window.matchMedia && matchMedia(q).matches); } catch (e) { return false; } };
    S.plat = FI.detect({ ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints,
      standalone: navigator.standalone === true, displayStandalone: mm('(display-mode: standalone)'), sim: FI.simFrom(location.search) });
    S.blocked = S.plat.mustInstall;
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; render(); });
    window.addEventListener('appinstalled', () => { S.installEvt = null; S.plat.installed = true; S.plat.canInstallHere = false; render(); });
    // P4: ?sim-ver= pinta los avisos de versión sin service worker y sin tocar datos (solo para ver el aspecto)
    if (S.simVer === 'nueva') { S.waiting = { postMessage() {} }; S.waitVer = self.APP_VERSION + '-prueba'; }
    else if (S.simVer === 'actualizada') S.actualizada = { ver: self.APP_VERSION, texto: NOVEDADES.texto };
    if (!('serviceWorker' in navigator)) { S.sw = window.isSecureContext ? 'no disponible en este navegador' : 'requiere HTTPS'; return; }
    try {
      const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      S.reg = reg;
      // P4: el número de la versión que espera sale del nombre de la caché que ha preparado (sin preguntar a sw.js)
      const check = FI.watchUpdates(reg, navigator, w => {
        if (S.simVer) return;
        const nueva = S.waiting !== w; S.waiting = w; render();
        if (nueva) caches.keys().then(k => { const v = FI.waitingVersion(k, self.APP_VERSION); if (S.waiting === w && v !== S.waitVer) { S.waitVer = v; render(); } }).catch(() => {});
      });
      // P4 (R5): otra ventana ha activado la versión nueva. Esta no se recarga sola: lo dice y deja recargar cuando se quiera.
      // Se ignora la primera instalación (no había versión anterior controlando) y la actualización pedida desde aquí.
      let ctrl = navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const antes = ctrl; ctrl = navigator.serviceWorker.controller;
        if (!antes || S.updating) return;
        S.waiting = null; S.waitVer = null; S.otraVentana = true; render();
      });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) { reg.update().catch(() => {}); check(); } });
      await navigator.serviceWorker.ready;
      const ready = async () => (await caches.keys()).includes('fichaje-' + self.APP_VERSION);
      S.sw = (await ready()) ? 'lista (funciona sin red)' : 'preparando…';
      try { S.caches = await caches.keys(); } catch (e) { /* solo para el Diagnóstico */ }
      if (S.sw === 'preparando…') setTimeout(async () => { S.sw = (await ready()) ? 'lista (funciona sin red)' : 'no disponible'; render(); }, 3000);
    } catch (e) { console.error(e); S.sw = 'no se pudo preparar'; }
    render();
  }
  async function init() {
    try {
      // P4: bloqueada por otra ventana = esperar (no es un fallo); otra ventana sube la versión = soltar la base y avisar
      S.store = await ST.openStore(window.indexedDB, undefined, {
        onBlocked: () => { $('main').innerHTML = '<section class="card" role="status"><h2>Esperando a la base de datos…</h2><p>La app está abierta en otra ventana o pestaña con una versión anterior. Ciérrala y esta seguirá sola.</p></section>'; },
        onVersionChange: () => { S.dbCerrada = true; render(); }
      });
      S.dev = await ST.ensureDevice(S.store, F, 'Móvil');
      S.events = await S.store.getAllEvents();
      S.catalog = (await S.store.getMeta('catalog')) || null;
      S.lastBackup = (await S.store.getMeta('lastBackup')) || null;
      const mod = await S.store.getMeta('moduloActual');             // P6 (D-P6-2): el nº de módulo en curso
      if (typeof mod === 'string') S.ui.modulo = mod.slice(0, 40);
      S.persist = await ST.requestPersist(navigator);
      leeZona();
      // P4: ¿se viene de otra versión? meta.appVersion guarda la última vista (no viaja en las copias, que solo llevan
      // eventos y dispositivo). Con ?sim-ver= no se guarda nada.
      S.simVer = FI.simVerFrom(location.search);
      if (!S.simVer) {
        const prev = await S.store.getMeta('appVersion'), up = FI.updatedFrom(prev, self.APP_VERSION, S.events.length > 0);
        if (up) S.actualizada = { ver: self.APP_VERSION, texto: FI.novedades(NOVEDADES, self.APP_VERSION) };
        if (prev !== self.APP_VERSION) try { await S.store.setMeta('appVersion', self.APP_VERSION); } catch (e) { /* solo informativo */ }
      }
    } catch (e) {
      $('main').innerHTML = `<section class="card"><h2>No se puede usar el almacenamiento</h2><p class="bad">${esc(e && e.message || e)}</p><p class="dim">Sin almacenamiento local la app no puede guardar los fichajes. Prueba fuera de la navegación privada.</p></section>`;
      return;
    }
    // P7: si el primer pintado falla, la guarda de arranque (arranque.js) cambia «Cargando…» por la pantalla de error
    try {
      startPlatform();
      render();
      window.__arranqueOk = true;     // primer pintado correcto: la guarda se apaga
      setInterval(tick, 1000);
    } catch (e) {
      console.error(e);
      if (typeof window.__arranqueFallo === 'function') window.__arranqueFallo(e);
      return;
    }
    window.__fichaje = S;          // para depurar en el navegador
  }
  init();
})();
