// Lógica de fichaje de la mini app: código puro (sin DOM ni almacenamiento), probado en Node.
// Cada acción recibe los eventos actuales y devuelve {error} o {put: [eventos]}: los eventos nuevos o modificados
// que hay que guardar (insertar o reemplazar por id). Quien llama guarda y actualiza su lista.
// Las reglas son las del núcleo (fichaje-core.js): empresa de la jornada, modelos de esa empresa, tres resultados.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./fichaje-core.js'));
  else root.FichajeLogic = factory(root.FichajeCore);
})(typeof self !== 'undefined' ? self : this, function (F) {
  'use strict';

  const UNDO_S = 10;               // segundos para deshacer el fin de jornada
  const MAX_QTY = 999;
  const FUTURE_MS = 60000;         // margen de reloj: una hora no puede estar en el futuro
  const err = error => ({ error });
  // Orden de eventos de una jornada (igual que el núcleo): por hora y, a igual hora, inicio primero y fin último
  const TYPE_ORDER = { jornada_inicio: 0, modelo: 1, pausa_fin: 1, entrega: 1, pausa_inicio: 1, jornada_fin: 2, imputacion: 3 };
  const msOf = ts => Date.parse(ts);
  const byTime = (a, b) => (msOf(a.ts) - msOf(b.ts)) || ((TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9));

  // ---------------- catálogo ----------------
  // catalog = {companies:[…], models:[{model, company, …}]} (el que valida el núcleo) o null
  const companies = cat => cat ? [...cat.companies].sort((a, b) => a.localeCompare(b, 'es')) : [];
  const modelsOf = (cat, company) => cat ? cat.models.filter(m => m.company === F.normCompany(company)).map(m => m.model).sort((a, b) => a.localeCompare(b, 'es')) : [];
  function companyOf(cat) {
    const map = new Map(cat ? cat.models.map(m => [m.model, m.company]) : []);
    return model => map.get(model) || '';
  }

  // ---------------- estado ----------------
  const analysis = (events, now, cat) => F.analyzeAll(events, { now, companyOf: companyOf(cat) });
  // Jornada abierta (la de este dispositivo si hay varias) con su evento de inicio, modelo actual y pausa
  // A (opcional): un análisis ya hecho de esos eventos con ese «now»; así el pintado no vuelve a analizarlo todo
  function openInfo(events, now, cat, devId, A) {
    A = A || analysis(events, now, cat);
    const open = A.jornadas.filter(j => j.open);
    const j = open.filter(x => x.dev === devId).pop() || open.pop() || null;
    if (!j) return null;
    const ini = events.find(e => !e.deleted && e.jornadaId === j.jornadaId && e.type === 'jornada_inicio') || null;
    const seg = j.segments[j.segments.length - 1];
    const pause = j.pauses.find(p => p.open) || null;
    return { j, ini, model: seg ? seg.model : '', modelSince: seg ? seg.start : null, pause, analysis: A };
  }

  // Eventos de las jornadas recientes: las que tienen algún evento de hoy o de ayer y las abiertas (sin fin vivo) de
  // cualquier día. Es todo lo que necesita el panel en vivo (FichajeCore.liveCounters), que con esto da lo mismo que con
  // el histórico entero. Una sola pasada, sin ordenar. today = 'AAAA-MM-DD'.
  function recentEvents(events, today) {
    const [y, m, d] = String(today).split('-').map(Number), ayer = F.dayOf(new Date(y, m - 1, d - 1));
    const keep = new Set(), closed = new Set(), seen = new Set();
    for (const e of events) {
      if (e.deleted) continue;
      seen.add(e.jornadaId);
      if (e.day >= ayer) keep.add(e.jornadaId);
      if (e.type === 'jornada_fin') closed.add(e.jornadaId);
    }
    for (const id of seen) if (!closed.has(id)) keep.add(id);
    return events.filter(e => keep.has(e.jornadaId));
  }
  // Jornada abierta para validar una acción: basta analizar los eventos recientes, donde están todas las abiertas
  // (openInfo solo usa la jornada abierta, que se analiza sola). Da lo mismo que analizarlo todo y no crece con los meses.
  const abierta = (events, now, cat, devId) => openInfo(events, now, cat, devId, analysis(recentEvents(events, F.dayOf(now)), now, cat));
  // Eventos de las jornadas que comparten algún día con la jornada jornadaId (incluida ella). El reparto de horas sin
  // reparados (resolveDayImput) solo cruza jornadas del mismo día, así que su análisis da lo mismo que el completo.
  function mismoDia(events, jornadaId) {
    const days = new Set(), ids = new Set();
    for (const e of events) if (e.jornadaId === jornadaId && !e.deleted) days.add(e.day);
    for (const e of events) if (days.has(e.day)) ids.add(e.jornadaId);
    return events.filter(e => ids.has(e.jornadaId));
  }

  // ---------------- acciones ----------------
  function build(events, devId, ini, fields, now) {
    const ev = ini ? F.makeJornadaEvent(ini, fields, devId, now) : F.makeEvent(fields, devId, now);
    const bad = F.validateEvent(ev);
    return bad.length ? { error: 'No se puede guardar el fichaje: ' + bad.join(', ') } : { ev };
  }

  function start(events, devId, cat, o, now) {
    now = now || new Date();
    if (!cat || !cat.companies.length) return err('Falta el catálogo: impórtalo desde el archivo que exporta el escritorio.');
    if (abierta(events, now, cat, devId)) return err('Ya hay una jornada abierta. Ciérrala antes de abrir otra.');
    const company = F.normCompany(o && o.company);
    if (!company || !cat.companies.includes(company)) return err('Elige la empresa de la jornada.');
    const first = F.normModel(o && o.firstModel);
    if (first && !modelsOf(cat, company).includes(first)) return err(`«${first}» no es un modelo de ${company}.`);
    const a = build(events, devId, null, { type: 'jornada_inicio', company, ts: now }, now);
    if (a.error) return a;
    const put = [a.ev];
    if (first) { const m = build(events, devId, a.ev, { type: 'modelo', model: first, ts: now }, now); if (m.error) return m; put.push(m.ev); }
    return { put, jornadaId: a.ev.jornadaId };
  }

  function changeModel(events, devId, cat, model, now) {
    now = now || new Date();
    const O = abierta(events, now, cat, devId);
    if (!O) return err('No hay jornada abierta.');
    if (O.pause) return err('Estás en pausa: reanuda antes de cambiar de modelo.');
    model = F.normModel(model);
    if (!model) return err('Elige el modelo nuevo.');
    if (!modelsOf(cat, O.j.company).includes(model)) return err(`«${model}» no es un modelo de ${O.j.company}.`);
    if (model === O.model) return err('Ya estás con ese modelo.');
    const r = build(events, devId, O.ini, { type: 'modelo', model, ts: now }, now);
    return r.error ? r : { put: [r.ev] };
  }

  function togglePause(events, devId, cat, now) {
    now = now || new Date();
    const O = abierta(events, now, cat, devId);
    if (!O) return err('No hay jornada abierta.');
    const r = build(events, devId, O.ini, { type: O.pause ? 'pausa_fin' : 'pausa_inicio', ts: now }, now);
    return r.error ? r : { put: [r.ev], paused: !O.pause };
  }

  function entrega(events, devId, cat, o, now) {
    now = now || new Date();
    const O = abierta(events, now, cat, devId);
    if (!O) return err('No hay jornada abierta.');
    if (O.pause) return err('Estás en pausa: reanuda antes de registrar una entrega.');
    const model = F.normModel((o && o.model) || O.model);
    if (!model) return err('Elige el modelo de la entrega.');
    if (!modelsOf(cat, O.j.company).includes(model)) return err(`«${model}» no es un modelo de ${O.j.company}.`);
    const qty = Math.round(Number(o && o.qty));
    if (!(qty >= 1) || qty > MAX_QTY) return err(`La cantidad tiene que estar entre 1 y ${MAX_QTY}.`);
    if (!F.RESULTS.includes(o && o.result)) return err('Elige el resultado: reparado, sin reparar o descartado.');
    const r = build(events, devId, O.ini, { type: 'entrega', model, qty, result: o.result, ts: now }, now);
    if (r.error) return r;
    // P6: nº de módulo opcional, como en el escritorio: fuera de makeEvent, recortado y solo si no queda vacío
    const modulo = String((o && o.modulo) || '').trim();
    if (modulo) r.ev.modulo = modulo;
    return { put: [r.ev] };
  }

  // ---------------- P6: nº de módulo ----------------
  // Tiles de un módulo para un modelo: reparados + sin reparar de las entregas no borradas con ese número y ese modelo,
  // de todos los dispositivos (como el escritorio). El descartado guarda el número pero no cuenta.
  function moduloTiles(events, modulo, model) {
    let n = 0;
    for (const e of events) if (!e.deleted && e.type === 'entrega' && e.modulo === modulo && e.model === model && e.result !== 'descartado') n += Number(e.qty) || 0;
    return n;
  }
  // Tiles por módulo del modelo según el catálogo; null si no hay un valor válido (catálogo antiguo): no se supone 4
  function tpmDe(cat, model) {
    const m = cat && cat.models ? cat.models.find(x => x.model === model) : null, t = m ? Number(m.tpm) : NaN;
    return t > 0 ? t : null;
  }
  // ¿La entrega ev (ya guardada en events) cruza un múltiplo de los tiles por módulo? → {modulo, n, tm, model} o null.
  // Una entrega que cruza varios múltiplos de golpe pregunta una sola vez.
  function moduloCompleto(events, cat, ev) {
    if (!ev || ev.type !== 'entrega' || !ev.modulo || ev.result === 'descartado') return null;
    const tm = tpmDe(cat, ev.model); if (!tm) return null;
    const n = moduloTiles(events, ev.modulo, ev.model), qty = Number(ev.qty) || 0;
    return Math.floor(n / tm) > Math.floor((n - qty) / tm) ? { modulo: ev.modulo, n, tm, model: ev.model } : null;
  }

  // Fin de jornada: si estaba en pausa, la pausa se cierra a la misma hora. Devuelve los ids para poder deshacerlo.
  function end(events, devId, cat, now) {
    now = now || new Date();
    const O = abierta(events, now, cat, devId);
    if (!O) return err('No hay jornada abierta.');
    const put = [];
    if (O.pause) { const p = build(events, devId, O.ini, { type: 'pausa_fin', ts: now }, now); if (p.error) return p; put.push(p.ev); }
    const f = build(events, devId, O.ini, { type: 'jornada_fin', ts: now }, now);
    if (f.error) return f;
    put.push(f.ev);
    return { put, undo: { ids: put.map(e => e.id), jornadaId: O.j.jornadaId, until: now.getTime() + UNDO_S * 1000, company: O.j.company, endMs: now.getTime(), startMs: O.j.start } };
  }
  // Deshacer el fin: marca como borrados los eventos de ese cierre (y las imputaciones que se hubieran añadido)
  function undoEnd(events, ids, now) {
    const set = new Set(ids), put = events.filter(e => set.has(e.id) && !e.deleted).map(e => F.deleteEvent(e, now));
    return put.length ? { put } : err('No hay nada que deshacer.');
  }

  // ---------------- imputación de horas (modelo con horas y ningún reparado) ----------------
  const pendingImput = (events, jornadaId, now, cat) => { const j = analysis(mismoDia(events, jornadaId), now, cat).jornadas.find(x => x.jornadaId === jornadaId); return j && !j.open ? j.pendingImput : []; };
  // choices: {modelo: destino | '' (sin asignar)}
  function imputar(events, devId, cat, jornadaId, choices, now) {
    now = now || new Date();
    const j = analysis(mismoDia(events, jornadaId), now, cat).jornadas.find(x => x.jornadaId === jornadaId);
    if (!j || j.open) return err('La jornada tiene que estar cerrada para imputar sus horas.');
    const valid = new Set(modelsOf(cat, j.company)), put = [];
    for (const m of j.pendingImput) {
      if (!(m in (choices || {}))) return err(`Elige un modelo (o «Dejar sin asignar») para «${m}».`);
      const to = F.normModel(choices[m]);
      if (to && (!valid.has(to) || to === m)) return err(`Destino no válido para «${m}».`);
      const ev = F.makeEvent({ type: 'imputacion', model: m, toModel: to, ts: new Date(j.end), jornadaId, day: j.day }, devId, now);
      const bad = F.validateEvent(ev); if (bad.length) return err('No se puede guardar: ' + bad.join(', '));
      put.push(ev);
    }
    return put.length ? { put } : err('Esta jornada no tiene horas pendientes de imputar.');
  }

  // ---------------- último fichaje: corregir la hora o borrarlo ----------------
  // «Último» = el último que ficha ESTE dispositivo (por fecha de guardado; a igual segundo, el posterior en la jornada).
  // Las imputaciones no cuentan: se deshacen junto con el fin de su jornada.
  function lastFichaje(events, devId) {
    const mine = events.filter(e => !e.deleted && e.dev === devId && e.type !== 'imputacion');
    if (!mine.length) return null;
    return mine.slice().sort((a, b) => (msOf(b.updatedAt) - msOf(a.updatedAt)) || byTime(b, a))[0];
  }
  // Atajos de la tarjeta «Último fichaje»: las mismas reglas que editar y borrar (cat opcional: sin él, la red de
  // seguridad compara sin empresas, que es lo mismo antes y después). hm = 'HH:MM'.
  function correctLast(events, devId, hm, now, cat) {
    const ev = lastFichaje(events, devId);
    if (!ev) return err('No hay ningún fichaje que corregir.');
    return editar(events, devId, cat || null, ev.id, { hm }, now);
  }
  // Como hoy, si el último es un fin (o un inicio) de pausa se borra solo ese evento: borrar el fin de pausa devuelve
  // la jornada a la pausa. Con ✎ (borrar) se borra la pareja.
  function deleteLast(events, devId, now, cat) {
    const ev = lastFichaje(events, devId);
    if (!ev) return err('No hay ningún fichaje que borrar.');
    return borrar(events, devId, cat || null, ev.id, now, { pareja: false });
  }

  // ---------------- editar y borrar cualquier fichaje de ESTE dispositivo ----------------
  // Borrado siempre lógico (deleted:true, rev+1, updatedAt) y edición con editEvent del núcleo, que conserva los campos
  // que no conoce (p. ej. el nº de módulo puesto en el escritorio). Nada cambia el «day» de un evento.
  function propio(events, devId, id) {
    const ev = events.find(e => e.id === id);
    if (!ev || ev.deleted) return err('Ese fichaje ya no existe o está borrado.');
    if (ev.dev !== devId) return err('Solo se pueden cambiar los fichajes de este móvil.');
    return { ev };
  }
  const vivosDe = (events, jornadaId) => events.filter(e => !e.deleted && e.jornadaId === jornadaId);
  const vecinos = (events, ev) => vivosDe(events, ev.jornadaId).filter(e => e.id !== ev.id && e.type !== 'imputacion').sort(byTime);
  const iniDe = (events, jornadaId) => vivosDe(events, jornadaId).find(e => e.type === 'jornada_inicio') || null;
  const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const diaTxt = day => { const [y, m, d] = day.split('-').map(Number); return `${DOW[new Date(y, m - 1, d).getDay()]} ${pad(d)}/${pad(m)}/${y}`; };

  // Hora nueva de un fichaje (hm = 'HH:MM'): se prueba en la fecha actual del evento, en la siguiente y en la anterior,
  // y vale la que queda entre el fichaje anterior y el siguiente de la jornada (sin las imputaciones), no está en el
  // futuro y no es anterior al día de la jornada; si valen varias, la más cercana a la hora actual. El inicio no cambia
  // de fecha. Así una jornada que cruza la medianoche se corrige con solo la hora. Devuelve {ts} (ISO local) o {error}.
  function horaNueva(ev, hm, sib, now) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
    if (!m || +m[1] > 23 || +m[2] > 59) return err('Escribe la hora como HH:MM.');
    const before = sib.filter(e => byTime(e, ev) < 0).pop(), after = sib.find(e => byTime(e, ev) > 0);
    const cur = new Date(ev.ts), [y, mo, d] = ev.day.split('-').map(Number), dayStart = new Date(y, mo - 1, d).getTime();
    const at = k => new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + k, +m[1], +m[2], 0).getTime();
    const why = t => {
      if (t < dayStart) return 'dia';
      if (before && t < msOf(before.ts)) return `La hora no puede ser anterior al fichaje anterior (${hmOf(msOf(before.ts))}).`;
      if (after && t > msOf(after.ts)) return `La hora no puede ser posterior al fichaje siguiente (${hmOf(msOf(after.ts))}).`;
      if (t > now.getTime() + FUTURE_MS) return 'La hora no puede estar en el futuro.';
      return '';
    };
    const ks = ev.type === 'jornada_inicio' ? [0] : [0, 1, -1];
    const ok = ks.map(at).filter(t => !why(t)).sort((a, b) => Math.abs(a - cur.getTime()) - Math.abs(b - cur.getTime()));
    if (ok.length && (ev.type !== 'jornada_inicio' || F.dayOf(new Date(ok[0])) === ev.day)) return { ts: F.localIso(new Date(ok[0])) };
    const w = why(at(0));
    return err(w && w !== 'dia' ? w : `El inicio tiene que quedar el ${diaTxt(ev.day)}.`);
  }

  // Red de seguridad: compara la jornada antes y después (solo las jornadas cercanas: ±2 días y las abiertas). Rechaza
  // si aparece un aviso duro que no estaba (salvo «horas sin reparados», que tiene su botón de imputar) o si la jornada
  // pasa a pisarse con otra de ESTE dispositivo. reabrir: se borra el fin (texto propio si quedaría de más de 14 h).
  const NO_CUENTA = new Set(['horas_sin_reparados']);
  function entorno(events, day) {
    const [y, m, d] = String(day).split('-').map(Number), lo = F.dayOf(new Date(y, m - 1, d - 2)), hi = F.dayOf(new Date(y, m - 1, d + 2));
    const keep = new Set(), closed = new Set(), seen = new Set();
    for (const e of events) {
      if (e.deleted) continue;
      seen.add(e.jornadaId);
      if (e.day >= lo && e.day <= hi) keep.add(e.jornadaId);
      if (e.type === 'jornada_fin') closed.add(e.jornadaId);
    }
    for (const j of seen) if (!closed.has(j)) keep.add(j);
    return events.filter(e => keep.has(e.jornadaId));
  }
  function red(antes, despues, ev, devId, cat, now, reabrir) {
    const jid = ev.jornadaId, A = analysis(entorno(antes, ev.day), now, cat), B = analysis(entorno(despues, ev.day), now, cat);
    const ja = A.jornadas.find(j => j.jornadaId === jid), jb = B.jornadas.find(j => j.jornadaId === jid);
    if (!jb) return null;
    const key = w => w.code + '|' + (w.eventId || '') + '|' + (w.model || ''), had = new Map();
    for (const w of ja ? ja.warnings : []) if (!w.soft) had.set(key(w), (had.get(key(w)) || 0) + 1);
    for (const w of jb.warnings) {
      if (w.soft || NO_CUENTA.has(w.code)) continue;
      const n = had.get(key(w)) || 0;
      if (n > 0) { had.set(key(w), n - 1); continue; }
      if (w.code === 'jornada_larga' && reabrir) return 'No se puede reabrir: la jornada quedaría abierta más de 14 h. Si la hora del fin está mal, corrígela con ✎.';
      return 'No se puede guardar: ' + w.msg;
    }
    const otra = (R, o) => o.a === jid ? o.b : o.b === jid ? o.a : null;
    const antesS = new Set(A.overlaps.map(o => otra(A, o)).filter(Boolean)), byId = new Map(B.jornadas.map(j => [j.jornadaId, j]));
    for (const o of B.overlaps) {
      const x = otra(B, o), oj = x && byId.get(x);
      if (!oj || oj.dev !== devId || antesS.has(x)) continue;
      return `No se puede guardar: se pisaría con la jornada de ${oj.company || '¿sin empresa?'} de ${hmOf(oj.start)} a ${oj.open ? 'ahora (en curso)' : hmOf(oj.end)}.`;
    }
    return null;
  }

  // cambios: {hm, company, model, qty, result, modulo, toModel} según el tipo:
  //  inicio: hora y empresa · fin y pausas: hora · modelo: hora y modelo · entrega: hora, modelo, resultado, cantidad y nº de módulo ·
  //  imputación: destino. Devuelve {put:[evento], event} o {error}.
  function editar(events, devId, cat, id, cambios, now) {
    now = now || new Date(); const c = cambios || {};
    const P = propio(events, devId, id); if (P.error) return P;
    const ev = P.ev, ch = {}, t = ev.type, ini = iniDe(events, ev.jornadaId), company = ini ? ini.company : '';
    const sinCat = () => err('Falta el catálogo: impórtalo desde el archivo que exporta el escritorio.');
    if (c.hm !== undefined && t !== 'imputacion' && String(c.hm).trim() !== hmOf(msOf(ev.ts))) {
      const h = horaNueva(ev, c.hm, vecinos(events, ev), now); if (h.error) return h;
      if (h.ts !== ev.ts) ch.ts = h.ts;
    }
    if (c.company !== undefined && t === 'jornada_inicio' && F.normCompany(c.company) !== ev.company) {
      const co = F.normCompany(c.company);
      if (!cat) return sinCat();
      if (!co || !cat.companies.includes(co)) return err('Elige una empresa del catálogo.');
      const of = companyOf(cat), ms = new Set();
      for (const e of vivosDe(events, ev.jornadaId)) { if (e.model) ms.add(e.model); if (e.toModel) ms.add(e.toModel); }
      for (const m of [...ms].sort((a, b) => a.localeCompare(b, 'es'))) if (of(m) !== co) return err(`No se puede cambiar a ${co}: «${m}» es de ${of(m) || 'ninguna empresa del catálogo'}.`);
      ch.company = co;
    }
    if (c.model !== undefined && (t === 'modelo' || t === 'entrega') && F.normModel(c.model) !== ev.model) {
      const mo = F.normModel(c.model);
      if (!mo) return err(t === 'modelo' ? 'Elige el modelo nuevo.' : 'Elige el modelo de la entrega.');
      if (!cat) return sinCat();
      if (!modelsOf(cat, company).includes(mo)) return err(`«${mo}» no es un modelo de ${company}.`);
      ch.model = mo;
    }
    if (c.qty !== undefined && t === 'entrega') {
      const q = Math.round(Number(c.qty));
      if (!(q >= 1) || q > MAX_QTY) return err(`La cantidad tiene que estar entre 1 y ${MAX_QTY}.`);
      if (q !== ev.qty) ch.qty = q;
    }
    if (c.result !== undefined && t === 'entrega' && c.result !== ev.result) {
      if (!F.RESULTS.includes(c.result)) return err('Elige el resultado: reparado, sin reparar o descartado.');
      ch.result = c.result;
    }
    // P7 (D-P7-7): nº de módulo de una entrega, comparado recortado (normModulo del núcleo: vacío, espacios y ausente son
    // «sin número»). Vaciarlo lo quita: editEvent no deja la clave. No pregunta «¿sigue vigente?»: eso es solo al registrar.
    if (c.modulo !== undefined && t === 'entrega' && F.normModulo(c.modulo) !== F.normModulo(ev.modulo)) ch.modulo = F.normModulo(c.modulo) || '';
    if (c.toModel !== undefined && t === 'imputacion' && F.normModel(c.toModel) !== ev.toModel) {
      const to = F.normModel(c.toModel);
      if (to && !cat) return sinCat();
      if (to && (!modelsOf(cat, company).includes(to) || to === ev.model)) return err(`Destino no válido para «${ev.model}».`);
      ch.toModel = to;
    }
    if (!Object.keys(ch).length) return err('No has cambiado nada.');
    const next = F.editEvent(ev, ch, now), bad = F.validateEvent(next);
    if (bad.length) return err('No se puede guardar: ' + bad.join(', '));
    if (t === 'modelo' && ch.model) {      // un cambio de modelo no puede repetir el modelo del cambio anterior o del siguiente
      const ms = vecinos(events, ev).concat([next]).sort(byTime).filter(e => e.type === 'modelo'), k = ms.indexOf(next);
      if (k > 0 && ms[k - 1].model === next.model) return err(`Ese cambio de modelo repetiría «${next.model}», que ya está elegido en el cambio anterior.`);
      if (k + 1 < ms.length && ms[k + 1].model === next.model) return err(`Ese cambio de modelo repetiría «${next.model}», que es el del cambio siguiente.`);
    }
    const r = red(events, apply(events, [next]), ev, devId, cat, now, false);
    return r ? err(r) : { put: [next], event: next };
  }

  // Qué se borra al borrar un fichaje (D5). o.pareja === false: una pausa se borra sola (atajo «Último fichaje»).
  // Devuelve {lista:[eventos vivos], kind} o {error}. kind: jornada | reabrir | pausa | uno
  function aBorrar(events, devId, cat, id, now, o) {
    const P = propio(events, devId, id); if (P.error) return P;
    const ev = P.ev, sib = vecinos(events, ev);
    if (ev.type === 'jornada_inicio') {
      const lista = vivosDe(events, ev.jornadaId);
      if (lista.some(e => e.dev !== devId)) return err('La jornada tiene fichajes de otro dispositivo: bórrala en el escritorio.');
      return { lista, kind: 'jornada' };
    }
    if (ev.type === 'jornada_fin') {
      const otra = analysis(recentEvents(events, F.dayOf(now)), now, cat).jornadas.find(j => j.open && j.dev === devId && j.jornadaId !== ev.jornadaId);
      if (otra) return err(`Ya hay otra jornada abierta en este móvil (${otra.company || '¿sin empresa?'} desde las ${hmOf(otra.start)}): ciérrala antes de reabrir esta.`);
      // sus imputaciones ya no tienen sentido con la jornada abierta: se borran con el fin
      return { lista: [ev, ...vivosDe(events, ev.jornadaId).filter(e => e.type === 'imputacion')], kind: 'reabrir' };
    }
    if ((ev.type === 'pausa_inicio' || ev.type === 'pausa_fin') && !(o && o.pareja === false)) {
      let par = null;
      if (ev.type === 'pausa_inicio') { for (const e of sib.filter(x => byTime(x, ev) > 0)) { if (e.type === 'pausa_inicio') break; if (e.type === 'pausa_fin') { par = e; break; } } }
      else { for (const e of sib.filter(x => byTime(x, ev) < 0).reverse()) { if (e.type === 'pausa_fin') break; if (e.type === 'pausa_inicio') { par = e; break; } } }
      return { lista: par ? (ev.type === 'pausa_inicio' ? [ev, par] : [par, ev]) : [ev], kind: 'pausa' };
    }
    return { lista: [ev], kind: 'uno' };
  }
  function borrar(events, devId, cat, id, now, o) {
    now = now || new Date();
    const Q = aBorrar(events, devId, cat, id, now, o); if (Q.error) return Q;
    const ev = events.find(e => e.id === id), put = Q.lista.map(e => F.deleteEvent(e, now));
    if (Q.kind !== 'jornada') { const r = red(events, apply(events, put), ev, devId, cat, now, Q.kind === 'reabrir'); if (r) return err(r); }
    return { put, event: ev, kind: Q.kind };
  }

  // ---------------- avisos de la pantalla Hoy (lote P3): solo leen, nunca cambian datos ----------------
  const COPIA_DIAS = 3;               // recordatorio de copia a partir de 3 días de calendario sin copia (G1, G2)
  const RELOJ_MS = 5 * 60000;         // reloj: fichajes de este móvil guardados más de 5 min por delante de «ahora» (G8)
  const ZONA = 'Europe/Madrid';
  // Días de calendario de a a b ('AAAA-MM-DD'); en UTC para que el cambio de hora no reste ni sume un día
  const diasEntre = (a, b) => { const t = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((t(b) - t(a)) / 86400000); };
  // Días de calendario desde una fecha guardada (ISO con desfase) hasta «ahora»; null si no hay fecha válida
  const diasDesde = (iso, now) => { const t = iso ? msOf(iso) : NaN; return isFinite(t) ? diasEntre(F.dayOf(new Date(t)), F.dayOf(now)) : null; };
  // Una sola pasada por los eventos (la app la guarda en caché mientras no cambien) con lo que necesitan los avisos:
  // último cambio guardado (de cualquier dispositivo), primer día de jornada de este móvil, la hora guardada más tardía
  // de este móvil (ts o updatedAt, también de los borrados) y el último fin de jornada vivo de este móvil.
  function resumenAvisos(events, devId) {
    let ultimoCambio = -Infinity, primerDia = null, maxPropio = -Infinity, ultimoFin = -Infinity;
    for (const e of events) {
      const u = msOf(e.updatedAt), t = msOf(e.ts);
      if (u > ultimoCambio) ultimoCambio = u;
      if (e.dev !== devId) continue;
      if (u > maxPropio) maxPropio = u;
      if (t > maxPropio) maxPropio = t;
      if (e.deleted) continue;
      if (e.day && (primerDia === null || e.day < primerDia)) primerDia = e.day;
      if (e.type === 'jornada_fin' && t > ultimoFin) ultimoFin = t;
    }
    return { ultimoCambio, primerDia, maxPropio, ultimoFin };
  }
  // Recordatorio de copia. R = resumenAvisos; lastBackup = meta.lastBackup (o null). Devuelve null o {tipo, dias}:
  //  · 'cierre': hoy se ha cerrado una jornada de este móvil después de la última copia (o sin copia);
  //  · 'nunca': nunca hubo copia y el primer fichaje de este móvil tiene N días o más;
  //  · 'dias': la última copia tiene N días o más y desde entonces se ha guardado algo (G3).
  function avisoCopia(R, lastBackup, now, n) {
    n = n || COPIA_DIAS;
    if (!R || R.ultimoCambio === -Infinity) return null;                       // sin eventos: nada que copiar
    const hoy = F.dayOf(now), lb = lastBackup ? msOf(lastBackup) : NaN, conCopia = isFinite(lb);
    if (isFinite(R.ultimoFin) && F.dayOf(new Date(R.ultimoFin)) === hoy && !(conCopia && R.ultimoFin <= lb)) return { tipo: 'cierre', dias: conCopia ? Math.max(0, diasEntre(F.dayOf(new Date(lb)), hoy)) : null };
    if (!conCopia) { if (!R.primerDia) return null; const d = diasEntre(R.primerDia, hoy); return d >= n ? { tipo: 'nunca', dias: d } : null; }
    if (!(R.ultimoCambio > lb)) return null;                                   // nada nuevo desde la copia
    const d = Math.max(0, diasEntre(F.dayOf(new Date(lb)), hoy));
    return d >= n ? { tipo: 'dias', dias: d } : null;
  }
  // Reloj: la hora guardada más tardía de este móvil va más de 5 min por delante de «ahora». O el reloj estaba adelantado
  // al fichar o ahora va atrasado; sin red no se puede saber cuál. Solo aviso. Devuelve null o {ms (adelanto), at}.
  function relojAdelantado(R, now) {
    const t = now.getTime();
    return R && R.maxPropio > t + RELOJ_MS ? { ms: R.maxPropio - t, at: R.maxPropio } : null;
  }
  // Zona horaria del móvil distinta de la de Madrid (desconocida: sin aviso)
  const zonaDistinta = tz => typeof tz === 'string' && tz !== '' && tz !== ZONA;

  const pad = n => String(n).padStart(2, '0');
  const hmOf = ms => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  // Aplica a una lista de eventos lo que devuelve una acción (reemplaza por id o añade)
  function apply(events, put) {
    const idx = new Map(events.map((e, i) => [e.id, i])), out = events.slice();
    for (const e of put) { if (idx.has(e.id)) out[idx.get(e.id)] = e; else { idx.set(e.id, out.length); out.push(e); } }
    return out;
  }

  return { UNDO_S, MAX_QTY, companies, modelsOf, companyOf, analysis, openInfo, recentEvents, start, changeModel, togglePause, entrega, moduloTiles, tpmDe, moduloCompleto, end, undoEnd,
    pendingImput, imputar, lastFichaje, correctLast, deleteLast, editar, borrar, aBorrar, apply, hmOf,
    COPIA_DIAS, RELOJ_MS, ZONA, diasEntre, diasDesde, resumenAvisos, avisoCopia, relojAdelantado, zonaDistinta };
});
