// Vistas de la mini app: funciones puras que devuelven HTML (texto). No tocan el DOM, así se prueban en Node.
// Pensadas para pantalla estrecha (375 px): nada de tablas anchas; el resumen por modelo son tarjetas apiladas
// cuyas cifras se parten en varias líneas, y la barra de tiempo va en porcentajes.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./fichaje-core.js'));
  else root.FichajeView = factory(root.FichajeCore);
})(typeof self !== 'undefined' ? self : this, function (F) {
  'use strict';

  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hm = ms => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const dur = ms => { const m = Math.max(0, Math.round(ms / 60000)); return Math.floor(m / 60) + ' h ' + pad(m % 60) + ' min'; };
  const durS = ms => { const m = Math.max(0, Math.round(ms / 60000)); return Math.floor(m / 60) + ':' + pad(m % 60) + ' h'; };
  const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); };
  const num = (n, d) => (Number(n) || 0).toLocaleString('es-ES', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  // P5: singular con 1. forma = solo la palabra; pluralN = cifra con separador de miles (num) y palabra. Con n ≠ 1 el texto
  // sale igual que antes del P5 (donde la cifra iba sin num se usa plural, más abajo, que no pone separador).
  const forma = (n, uno, varios) => (Number(n) === 1 ? uno : varios);
  const pluralN = (n, uno, varios) => num(n) + ' ' + forma(n, uno, varios);
  // Tiempo por tile: horas ÷ reparados, en minutos si es menos de una hora
  const perTile = h => { if (h === null || h === undefined || !isFinite(h)) return '—'; const m = h * 60; return m < 60 ? num(m, m < 10 ? 1 : 0) + ' min' : dur(h * 3600000); };
  const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const dayLabel = iso => { const [y, m, d] = iso.split('-').map(Number), dt = new Date(y, m - 1, d); return `${DOW[dt.getDay()]} ${pad(d)}/${pad(m)}/${y}`; };
  const RES = { reparado: 'Reparado', sin_reparar: 'Sin reparar', descartado: 'Descartado' };
  const LABEL = { jornada_inicio: 'Inicio de jornada', jornada_fin: 'Fin de jornada', pausa_inicio: 'Pausa', pausa_fin: 'Fin de pausa', modelo: 'Cambio de modelo', entrega: 'Entrega', imputacion: 'Horas imputadas' };
  const CFG = { priceOf: () => 0, jornada: 0, baremo: 0 };   // la app del móvil no maneja precios

  // ---------------- panel de estado en vivo ----------------
  // C = FichajeCore.liveCounters(...). Verde = en marcha, ámbar = en pausa, gris = sin jornada.
  function statusPanel(C, now) {
    if (C.state === 'sin') {
      return `<section class="panel st-sin" id="panel" aria-live="off"><div class="st-top"><span class="st-dot"></span><b>SIN JORNADA</b></div>
        <div class="st-sub">Hoy: ${pluralN(C.jornadasHoy, 'jornada', 'jornadas')} · ${dur(C.dayMs)} · ${pluralN(C.rep, 'reparado', 'reparados')}</div></section>`;
    }
    const paused = C.state === 'pausa';
    return `<section class="panel ${paused ? 'st-pausa' : 'st-marcha'}" id="panel" aria-live="off">
      <div class="st-top"><span class="st-dot"></span><b>${paused ? 'EN PAUSA' : 'EN MARCHA'}</b><span class="st-co">${esc(C.company)}</span></div>
      <div class="st-clock">${clock(C.jornadaMs)}</div>
      <div class="st-sub">Jornada desde las ${hm(C.jornadaStart)}${C.pauseMs ? ` · pausas ${dur(C.pauseMs)}` : ''}${paused ? ` · en pausa desde las ${hm(C.pauseSince)} (${clock(now - C.pauseSince)})` : ''}</div>
      <div class="st-model">${C.model ? `<b>${esc(C.model)}</b> <span class="dim">desde las ${hm(C.modelSince)} · ${dur(C.modelMs)}</span>` : '<span class="dim">Aún sin modelo: elige uno al entregar o cambia de modelo</span>'}</div>
      <div class="st-cnt">
        <div><b>${num(C.rep)}</b><span>${forma(C.rep, 'reparado', 'reparados')}</span></div>
        <div><b>${num(C.sinRep)}</b><span>sin reparar</span></div>
        <div><b>${num(C.desc)}</b><span>${forma(C.desc, 'descartado', 'descartados')}</span></div>
        <div><b>${num(C.ent)}</b><span>${forma(C.ent, 'entregado', 'entregados')}</span></div>
      </div>
      <div class="st-sub">${C.sinceEntregaMs !== null ? `Última entrega hace ${dur(C.sinceEntregaMs)}` : 'Aún sin entregas hoy'}${C.tilesHora !== null ? ` · ${num(C.tilesHora, 2)} tiles/h` : ''}</div></section>`;
  }

  // ---------------- barra de tiempo de los día ----------------
  function timeline(js) {
    const T = F.dayTimeline(js); if (!T.span) return '';
    const H = 3600000, s0 = Math.floor(T.span.start / H) * H, s1 = Math.max(s0 + H, Math.ceil(T.span.end / H) * H), W = s1 - s0;
    const pos = (a, b) => `left:${((a - s0) / W * 100).toFixed(2)}%;width:${Math.max(0.5, (b - a) / W * 100).toFixed(2)}%`;
    const inOv = new Set(T.overlaps.flatMap(x => [x.a, x.b]));
    const bar = T.jornadas.map(j => `<i class="tl-j${j.open ? ' open' : ''}${inOv.has(j.jornadaId) ? ' ov' : ''}" style="${pos(j.start, j.end)}"></i>`).join('')
      + T.gaps.map(g => `<i class="tl-gap" style="${pos(g.start, g.end)}"></i>`).join('')
      + T.overlaps.map(x => `<i class="tl-ov" style="${pos(x.start, x.end)}"></i>`).join('');
    const name = id => { const j = T.jornadas.find(x => x.jornadaId === id); return j ? `${esc(j.company)} ${hm(j.start)}` : '¿?'; };
    const notes = [
      ...T.overlaps.map(x => `<span class="tl-n ov">⚠ Solape ${hm(x.start)}–${hm(x.end)} · ${durS(x.ms)} (${name(x.a)} y ${name(x.b)}${x.crossDevice ? ', dos dispositivos' : ''})</span>`),
      ...T.gaps.map(g => `<span class="tl-n">↔ Hueco ${hm(g.start)}–${hm(g.end)} · ${durS(g.ms)}</span>`)];
    return `<div class="tl"><div class="tl-bar" role="img" aria-label="Jornadas del día de ${hm(s0)} a ${hm(s1)}">${bar}</div>
      <div class="tl-axis"><span>${hm(s0)}</span><span>${hm(s1)}</span></div>${notes.length ? `<div class="tl-notes">${notes.join('')}</div>` : ''}</div>`;
  }

  // ---------------- resumen por modelo: tarjetas apiladas (sin tabla) ----------------
  // D = FichajeCore.dayStats(...) o jornadaStats(...): {order, models:{m:{hours, rep, sinRep, desc, horasPorTile}}}
  function modelCards(D, notes) {
    if (!D.order.length) return '<div class="dim small">Sin modelos trabajados.</div>';
    return D.order.map(m => {
      const s = D.models[m];
      return `<div class="mcard"><div class="mc-h"><b class="mc-name">${esc(m)}</b><span class="mc-hours">${num(s.hours, 2)} h</span></div>
        <div class="mc-chips"><span><b>${num(s.rep)}</b> ${forma(s.rep, 'reparado', 'reparados')}</span><span><b>${num(s.sinRep)}</b> sin reparar</span><span><b>${num(s.desc)}</b> ${forma(s.desc, 'descartado', 'descartados')}</span></div>
        <div class="mc-t">Tiempo por tile: <b>${perTile(s.horasPorTile)}</b>${notes && notes[m] ? `<div class="dim small">${notes[m].map(esc).join(' · ')}</div>` : ''}</div></div>`;
    }).join('');
  }
  // Notas de imputación de las jornadas de un día, por modelo
  function impNotes(js) {
    const n = Object.create(null), add = (m, t) => (n[m] = n[m] || []).push(t);     // P5: sin prototipo (modelo «constructor»)
    for (const j of js) for (const x of j.imputations) {
      if (x.to) { add(x.from, `horas imputadas a ${x.to}`); add(x.to, `+${dur(x.ms)} imputadas de ${x.from}`); }
      else add(x.from, 'horas sin asignar: solo cuentan en la media');
    }
    return n;
  }

  // ---------------- una jornada: línea contraída y detalle ----------------
  // j = análisis; events = eventos vivos de esa jornada; o = {open, expanded, devId, overlap}
  function jornadaItem(j, events, o) {
    const endDays = j.open ? 0 : Math.round((new Date(new Date(j.end).getFullYear(), new Date(j.end).getMonth(), new Date(j.end).getDate()) - new Date(+j.day.slice(0, 4), +j.day.slice(5, 7) - 1, +j.day.slice(8, 10))) / 86400000);
    const endTxt = j.open ? '<span class="tag-curso">en curso</span>' : hm(j.end) + (endDays > 0 ? `<small>+${endDays} día${endDays > 1 ? 's' : ''}</small>` : '');
    const rep = j.order.reduce((s, m) => s + j.models[m].rep, 0), ent = rep + j.order.reduce((s, m) => s + j.models[m].sinRep, 0);
    const hard = j.warnings.filter(w => !w.soft);
    const meta = [o.overlap ? '<span class="tag-warn"><span aria-hidden="true">⚠</span> SOLAPE</span>' : '', j.dev === o.devId ? 'este móvil' : 'otro dispositivo',
      hard.length ? `<span class="tag-warn"><span aria-hidden="true">⚠</span> ${plural(hard.length, 'aviso', 'avisos')}</span>` : ''].filter(Boolean).join(' · ');
    const impBtn = !j.open && j.pendingImput.length ? `<button class="mini warn" data-act="imputar" data-jid="${esc(j.jornadaId)}"><span aria-hidden="true">↪</span> Imputar horas</button>` : '';
    let html = `<article class="jor${j.open ? ' open' : ''}${o.overlap ? ' ovl' : ''}" data-jid="${esc(j.jornadaId)}">
      <button class="jor-line" data-act="fold" data-jid="${esc(j.jornadaId)}" aria-expanded="${!!o.expanded}">
        <span class="tbox"><b>${hm(j.start)}</b><b class="e">${endTxt}</b></span>
        <span class="jbody"><span class="jtop"><b>${esc(j.company || '¿sin empresa?')}</b> · ${durS(j.durMs)}</span>
          <span class="jsub">${pluralN(rep, 'reparado', 'reparados')} · ${pluralN(ent, 'entregado', 'entregados')}</span><span class="jsub">${meta}</span></span>
        <span class="chev" aria-hidden="true">${o.expanded ? '▾' : '▸'}</span></button>`;
    if (hard.length) html += `<div class="jwarn">${hard.map(w => '⚠ ' + esc(w.msg)).join('<br>')}</div>`;
    if (impBtn) html += `<div class="jact">${impBtn}</div>`;
    if (o.expanded) {
      const D = F.jornadaStats(j, CFG);
      html += `<div class="jdet">${modelCards(D, impNotes([j]))}
        <div class="evl-t">Fichajes de la jornada</div>${eventList(j, events, o)}</div>`;
    }
    return html + '</article>';
  }
  // P6: nº de módulo de una entrega ('' si no lleva); puede venir del móvil o del escritorio. Solo se usa con entregas.
  const modTxt = e => (typeof e.modulo === 'string' ? e.modulo.trim() : '');
  // o = {devId, edit}: con edit, cada fichaje de ESTE dispositivo lleva su botón ✎ (editar o borrar)
  function eventList(j, events, o) {
    const ord = { jornada_inicio: 0, modelo: 1, pausa_fin: 1, entrega: 1, pausa_inicio: 1, jornada_fin: 2, imputacion: 3 };
    const list = events.slice().sort((a, b) => (Date.parse(a.ts) - Date.parse(b.ts)) || ((ord[a.type] ?? 9) - (ord[b.type] ?? 9)));
    return `<ul class="evl">${list.map(e => {
      const t = Date.parse(e.ts), nd = F.dayOf(new Date(t)) !== j.day ? ' <small>+1 día</small>' : '';
      let what = LABEL[e.type] || e.type;
      if (e.type === 'jornada_inicio') what += ' · ' + esc(e.company);
      else if (e.type === 'entrega') what = `${esc(RES[e.result] || e.result)} ×${num(e.qty)} · ${esc(e.model)}${modTxt(e) ? ' · mód. ' + esc(modTxt(e)) : ''}`;
      else if (e.type === 'modelo') what += ' · ' + esc(e.model);
      else if (e.type === 'imputacion') what += ` · ${esc(e.model)} → ${e.toModel ? esc(e.toModel) : 'sin asignar'}`;
      const ed = o && o.edit && e.dev === o.devId ? `<button class="ed" data-act="edOpen" data-eid="${esc(e.id)}" aria-label="Editar el fichaje de las ${hm(t)}">✎</button>` : '';
      return `<li><time>${hm(t)}${nd}</time><span>${what}</span>${ed}</li>`;
    }).join('')}</ul>`;
  }

  // ---------------- un día completo ----------------
  // js = jornadas (análisis) del día; byJ = Map(jornadaId → eventos vivos); o = {fold:Set, devId, ovIds:Set, today, sumOpen:Set}
  // sumOpen: días con el «Resumen del día por modelo» abierto (se conserva entre pintados mientras la app está abierta)
  function dayBlock(day, js, byJ, o) {
    const D = F.dayStats(js, CFG), T = D.total, durMs = js.reduce((s, j) => s + j.durMs, 0);
    const head = `<header class="day-h"><div><b>${o.today ? '<span class="tag-hoy">HOY</span> ' : ''}${dayLabel(day)}</b>
      <div class="dim small">${plural(js.length, 'jornada', 'jornadas')} · ${dur(durMs)}</div></div>
      <div class="day-k"><b>${num(T.rep)}</b> rep. · <b>${num(T.ent)}</b> ent.${T.repHora !== null ? `<div class="dim small">${num(T.repHora, 2)} tiles/h</div>` : ''}</div></header>`;
    const items = js.map(j => jornadaItem(j, byJ.get(j.jornadaId) || [], { expanded: o.fold.has(j.jornadaId), devId: o.devId, edit: o.edit, overlap: o.ovIds && o.ovIds.has(j.jornadaId) })).join('');
    return `<section class="day">${head}${timeline(js)}${items}
      <details class="daysum" data-day="${esc(day)}"${o.sumOpen && o.sumOpen.has(day) ? ' open' : ''}><summary>Resumen del día por modelo</summary>${modelCards(D, impNotes(js))}</details></section>`;
  }


  // ---------------- solapes entre jornadas de dispositivos distintos ----------------
  // A = FichajeCore.analyzeAll(...): lista cada tramo en que dos jornadas de dispositivos distintos se pisan
  function overlapBanner(A) {
    const by = new Map(A.jornadas.map(j => [j.jornadaId, j])), list = A.overlaps.filter(o => o.crossDevice);
    if (!list.length) return '';
    const name = j => j ? `${esc(j.company || '¿?')} ${hm(j.start)}–${j.open ? 'en curso' : hm(j.end)}` : '¿?';
    return `<div class="warnbox" role="alert"><b>⚠ Jornadas que se pisan entre dispositivos</b>${list.map(o => {
      const a = by.get(o.a), b = by.get(o.b);
      const ms = a && b ? Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)) : 0;     // el núcleo no da la duración del solape
      return `<div>· ${a ? dayLabel(a.day) : ''}: ${name(a)} y ${name(b)} · ${durS(ms)} en común</div>`;
    }).join('')}<div class="dim small">Revísalo y corrige las horas en el escritorio (o corrígelo aquí con ✎ en el fichaje).</div></div>`;
  }

  // ---------------- editar o borrar un fichaje de este dispositivo: hoja inferior ----------------
  // E = estado de la hoja {hm, company, model, qty, result, modulo, toModel, ask, confirm, err}; ev = el evento;
  // c = {companies, models (de la empresa de la jornada)}. La confirmación del borrado va dentro de la hoja.
  function editSheet(E, ev, c) {
    const t = Date.parse(ev.ts), nd = F.dayOf(new Date(t)) !== ev.day ? ' <small>+1 día</small>' : '', ty = ev.type;
    const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
    const list = (arr, cur) => (arr.includes(cur) || !cur ? arr : [cur].concat(arr));
    let f = '';
    if (ty !== 'imputacion') f += `<label class="lbl" for="ed-hm">Hora</label><input id="ed-hm" type="time" data-ed="hm" value="${esc(E.hm)}">`;
    if (ty === 'jornada_inicio') f += `<label class="lbl" for="ed-company">Empresa</label><select id="ed-company" data-ed="company">${list(c.companies, E.company).map(x => opt(x, x, x === E.company)).join('')}</select>`;
    if (ty === 'modelo' || ty === 'entrega') f += `<label class="lbl" for="ed-model">Modelo</label><select id="ed-model" data-ed="model">${list(c.models, E.model).map(x => opt(x, x, x === E.model)).join('')}</select>`;
    if (ty === 'entrega') {
      f += `<div class="seg" role="radiogroup" aria-label="Resultado">${Object.keys(RES).map(k => `<button role="radio" aria-checked="${E.result === k}" class="${E.result === k ? 'on ' + k : ''}" data-act="edRes" data-r="${k}">${RES[k]}</button>`).join('')}</div>
      <div class="qty"><button class="step" data-act="edQty" data-d="-1" aria-label="Menos">−</button><input id="ed-qty" data-ed="qty" type="number" inputmode="numeric" min="1" max="999" value="${esc(E.qty)}" aria-label="Cantidad"><button class="step" data-act="edQty" data-d="1" aria-label="Más">+</button></div>`;
      // P7 (7.4): el nº de módulo se cambia aquí (antes, P6 D-P6-1, era una línea de solo lectura). Vacío = sin número.
      const mv = E.modulo !== undefined ? E.modulo : modTxt(ev);
      f += `<label class="lbl" for="ed-modulo">Nº de módulo (opcional)</label><input id="ed-modulo" data-ed="modulo" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" inputmode="text" spellcheck="false" placeholder="—" value="${esc(mv)}">`;
    }
    if (ty === 'imputacion') f += `<label class="lbl" for="ed-to">Imputar las horas de ${esc(ev.model)} a</label><select id="ed-to" data-ed="toModel">${opt('', '— Sin asignar —', !E.toModel)}${list(c.models.filter(m => m !== ev.model), E.toModel).map(x => opt(x, x, x === E.toModel)).join('')}</select>`;
    const body = E.ask
      ? `<div class="corr"><p><b>${esc(E.confirm)}</b></p><div class="two"><button class="big stop" data-act="edDelYes">Sí, borrar</button><button class="big" data-act="edDelNo">No</button></div></div>`
      : `${f}<div class="two"><button class="big go" data-act="edSave"><span aria-hidden="true">💾</span> Guardar</button><button class="big stop" data-act="edDelAsk"><span aria-hidden="true">🗑</span> Borrar</button></div><button class="big" data-act="edClose">Cancelar</button>`;
    return `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="ed-t"><h2 id="ed-t" tabindex="-1"><span aria-hidden="true">✎</span> ${esc(LABEL[ty] || ty)}</h2>
      <p class="dim small">${dayLabel(ev.day)} · ${hm(t)}${nd}</p>${E.err ? `<div class="msg err" role="alert">${esc(E.err)}</div>` : ''}${body}</div></div>`;
  }
  // Qué se va a borrar, en palabras. Q = FichajeLogic.aBorrar(...) = {lista, kind}; ev = el fichaje elegido
  function borrarTxt(Q, ev) {
    const L2 = Q.lista;
    if (Q.kind === 'jornada') {
      const ini = L2.find(e => e.type === 'jornada_inicio') || ev, fin = L2.find(e => e.type === 'jornada_fin');
      return `Se borra la jornada entera de ${ini.company || '¿sin empresa?'} (${hm(Date.parse(ini.ts))}–${fin ? hm(Date.parse(fin.ts)) : 'en curso'}): ${plural(L2.length, 'fichaje', 'fichajes')}.`;
    }
    if (Q.kind === 'reabrir') { const n = L2.length - 1; return 'La jornada volverá a estar abierta' + (n === 1 ? ' y se borrará su imputación' : n ? ` y se borrarán sus ${n} imputaciones` : '') + '.'; }
    if (Q.kind === 'pausa' && L2.length === 2) return `Se borra la pausa entera (${hm(Date.parse(L2[0].ts))}–${hm(Date.parse(L2[1].ts))}).`;
    if (Q.kind === 'pausa' && ev.type === 'pausa_inicio') return 'Se borra esta pausa, que sigue abierta: la jornada vuelve a estar en marcha.';
    if (ev.type === 'modelo') return '¿Borrar este cambio de modelo?';
    if (ev.type === 'entrega') return '¿Borrar esta entrega?';
    if (ev.type === 'imputacion') return `Las horas de «${ev.model}» volverán a quedar pendientes de imputar.`;
    return '¿Borrar este fichaje?';
  }

  // ---------------- previsualización de una importación de eventos ----------------
  // P = {fileInfo:{kind, device, exportedAt, invalid}, counts, mode, groups, selected:Set, overlaps, canAdopt, adopt, busy}
  // iniLocal (opcional, P5): jornadaId → inicio de esa jornada en este móvil, para nombrar una jornada cuyo inicio no
  // viene en el archivo pero ya está aquí
  function importPreview(P, F2, iniLocal) {
    const c = P.counts, fi = P.fileInfo;
    const kindTxt = fi.kind === 'backup' ? 'Copia de seguridad' : 'Eventos exportados';
    const groups = P.groups.map(g => `<div class="ig-day"><div class="evl-t">${dayLabel(g.day)}</div>${g.jornadas.map(jg => {
      const ini = jg.items.find(it => it.ev.type === 'jornada_inicio'), sel = jg.items.filter(it => it.status !== 'existe' && !F2.importBlocked(it));
      const marked = sel.filter(it => P.selected.has(it.ev.id)).length, n = { nuevo: 0, existe: 0, difiere: 0 };
      for (const it of jg.items) n[it.status]++;
      const blocked = jg.items.filter(F2.importBlocked).length;
      const chips = [n.nuevo ? plural(n.nuevo, 'nuevo', 'nuevos') : '', n.existe ? plural(n.existe, 'ya existe', 'ya existen') : '', n.difiere ? plural(n.difiere, 'difiere', 'difieren') : '',
        blocked ? plural(blocked, 'borrado aquí (no reaparece)', 'borrados aquí (no reaparecen)') : ''].filter(Boolean).join(' · ');
      const aqui = !ini && iniLocal ? iniLocal(jg.jornadaId) : null;
      const titulo = ini ? hm(Date.parse(ini.ev.ts)) + ' · ' + esc(ini.ev.company) : aqui ? `Jornada de las ${hm(Date.parse(aqui.ts))} (ya en este móvil)` : 'Jornada sin inicio';
      return `<label class="ig-j${sel.length ? '' : ' off'}"><input type="checkbox" data-impj="${esc(jg.jornadaId)}"${marked === sel.length && sel.length ? ' checked' : ''}${sel.length ? '' : ' disabled'}>
        <span><b>${titulo}</b><span class="jsub">${plural(jg.items.length, 'evento', 'eventos')} · ${chips}</span></span></label>`;
    }).join('')}</div>`).join('');
    const ov = P.overlaps.length ? `<div class="warnbox"><b>⚠ Al importar se pisarían jornadas de dispositivos distintos</b>${P.overlaps.map(o =>
      `<div>· ${dayLabel(o.day)}: ${esc(o.ja.company)} ${hm(o.ja.start)}–${hm(o.ja.end)} y ${esc(o.jb.company)} ${hm(o.jb.start)}–${hm(o.jb.end)} · ${durS(o.ms)}</div>`).join('')}
      <div class="dim small">Puedes importar igualmente: quedará como aviso para corregirlo.</div></div>` : '';
    return `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="imp-t"><h2 id="imp-t" tabindex="-1"><span aria-hidden="true">⇪</span> Importar eventos</h2>
      <p class="dim small">${kindTxt}${fi.device ? ' de «' + esc(fi.device.name || 'dispositivo') + '»' : ''}${fi.exportedAt ? ' · exportado el ' + esc(String(fi.exportedAt).slice(0, 10)) : ''}.</p>
      <div class="st-cnt cnt3"><div><b>${num(c.nuevo)}</b><span>${forma(c.nuevo, 'nuevo', 'nuevos')}</span></div><div><b>${num(c.existe)}</b><span>${forma(c.existe, 'ya existe', 'ya existen')}</span></div><div><b>${num(c.difiere)}</b><span>${forma(c.difiere, 'difiere', 'difieren')}</span></div></div>
      ${fi.invalid ? `<p class="bad small">${fi.invalid === 1 ? '1 evento del archivo no es válido y se ha ignorado.' : num(fi.invalid) + ' eventos del archivo no son válidos y se han ignorado.'}</p>` : ''}
      ${c.bloqueados ? `<p class="dim small">${c.bloqueados === 1 ? '1 evento borrado en este móvil no se restaura.' : num(c.bloqueados) + ' eventos borrados en este móvil no se restauran.'}</p>` : ''}
      <label class="lbl" for="imp-mode">Qué marcar</label>
      <select id="imp-mode" data-impmode><option value="nuevos"${P.mode === 'nuevos' ? ' selected' : ''}>Solo los nuevos</option><option value="reemplazar"${P.mode === 'reemplazar' ? ' selected' : ''}>Nuevos y reemplazar los más recientes</option><option value="saltar"${P.mode === 'saltar' ? ' selected' : ''}>No marcar nada</option></select>
      ${ov}
      ${P.canAdopt ? `<label class="chk"><input type="checkbox" data-impadopt${P.adopt ? ' checked' : ''}><span>Esta copia es de <b>este móvil</b>: seguir como el mismo dispositivo</span></label>` : ''}
      <div class="ig">${groups || '<p class="dim">No hay nada que importar.</p>'}</div>
      <div class="two"><button class="big" data-act="impCancel"${P.busy ? ' disabled' : ''}>Cancelar</button><button class="big go" data-act="impApply"${P.busy || !c.marcados ? ' disabled' : ''}>Importar ${num(c.marcados)}</button></div></div></div>`;
  }
  // Confirmación de un catálogo nuevo: qué entra y qué cambia
  function catalogPreview(P) {
    const ch = P.changes, cat = P.catalog, warn = [];
    if (ch.removedCompanies.length) warn.push(`Empresas que ya no están: ${ch.removedCompanies.map(esc).join(', ')}.`);
    if (P.openCompanyGone) warn.push(`La jornada abierta es de ${esc(P.openCompanyGone)}, que no está en este catálogo.`);
    return `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="cat-t"><h2 id="cat-t" tabindex="-1">Catálogo a importar</h2>
      <div class="st-cnt cnt3"><div><b>${num(cat.companies.length)}</b><span>${forma(cat.companies.length, 'empresa', 'empresas')}</span></div><div><b>${num(cat.models.length)}</b><span>${forma(cat.models.length, 'modelo', 'modelos')}</span></div><div><b>${P.hadCatalog ? num(ch.addedModels) : '—'}</b><span>${P.hadCatalog ? forma(ch.addedModels, 'modelo nuevo', 'modelos nuevos') : 'modelos nuevos'}</span></div></div>
      <p class="dim small">${cat.exportedAt ? 'Generado el ' + esc(String(cat.exportedAt).slice(0, 10)) + '. ' : ''}Sin precios.${P.hadCatalog ? ` Cambios: ${pluralN(ch.addedModels, 'nuevo', 'nuevos')}, ${pluralN(ch.removedModels, 'quitado', 'quitados')}, ${pluralN(ch.movedModels, 'cambia de empresa', 'cambian de empresa')}.` : ''}</p>
      ${warn.length ? `<div class="warnbox">${warn.map(w => '<div>⚠ ' + w + '</div>').join('')}</div>` : ''}
      <div class="two"><button class="big" data-act="catCancel">Cancelar</button><button class="big go" data-act="catApply">${P.hadCatalog ? 'Sustituir catálogo' : 'Usar este catálogo'}</button></div></div></div>`;
  }

  // ---------------- lote P3: plurales, avisos de Hoy y Diagnóstico ----------------
  // «1 evento» / «2 eventos» (sin separador de miles, como los mensajes de antes)
  const plural = (n, uno, varios) => `${n} ${Number(n) === 1 ? uno : varios}`;
  const ddmm = ms => { const d = new Date(ms); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
  const cerrar = que => `<button class="x" data-act="avisoX" data-aviso="${que}" aria-label="Ocultar este aviso">✕</button>`;
  // Avisos de la pantalla Hoy, en el flujo de la página (nunca fijos). a = {reloj, zona, copia, persistNo, share, msg};
  // sin ninguno devuelve '' y Hoy queda exactamente como antes.
  function avisosHoy(a) {
    let h = '';
    if (a.msg) h += `<div class="msg ${a.msg.tone}" role="status">${esc(a.msg.text)}</div>`;
    if (a.reloj) h += `<section class="aviso grave" role="alert"><div class="av-h"><p><b>⚠ Hora del móvil</b> Hay fichajes guardados con una hora posterior a la de este móvil (hasta las ${hm(a.reloj.at)} del ${ddmm(a.reloj.at)}). O el reloj estaba adelantado al fichar, o ahora va atrasado. Revisa la fecha y la hora en Ajustes y, si hace falta, corrige esos fichajes con ✎.</p></div></section>`;
    if (a.zona) h += `<section class="aviso" role="status"><div class="av-h"><p><b>⚠ Zona horaria</b> La zona horaria de este móvil es ${esc(a.zona)}, no la de Madrid. Los fichajes se guardan con la hora de este móvil y en el escritorio se verán con otra hora. Revísalo en Ajustes → General → Fecha y hora.</p>${cerrar('zona')}</div></section>`;
    if (a.copia) {
      const c = a.copia, txt = c.tipo === 'cierre' ? 'Jornada cerrada. Comparte ahora una copia de seguridad de los fichajes.'
        : c.tipo === 'nunca' ? 'Aún no has hecho ninguna copia de seguridad de los fichajes.'
        : `Tu última copia de seguridad es de hace ${plural(c.dias, 'día', 'días')} y has fichado desde entonces.`;
      h += `<section class="aviso" role="status"><div class="av-h"><p><b>💾 Copia de seguridad</b> ${txt}${a.persistNo ? ' Este móvil no garantiza conservar los datos: la copia es tu protección.' : ''}</p>${cerrar('copia')}</div>`
        + `<button class="big go" data-act="exportFile" data-what="backup" data-mode="${a.share ? 'compartir' : 'descargar'}" data-from="hoy">${a.share ? 'Compartir copia' : 'Descargar copia'}</button></section>`;
    }
    return h;
  }
  // Diagnóstico (Archivos): solo datos de la app y del móvil. Nunca empresas, modelos, horas de fichajes ni cantidades.
  // d = {version, dbName, dbVersion, cache, caches[], sw, controlled, waiting, events[], devId, catalog, persist, tz,
  //      offsetMin, reloj, plat, standalone, displayStandalone, sim, lastBackup, ua, w, h, secure, now}
  function diagTexto(d) {
    const si = b => (b ? 'sí' : 'no'), ev = d.events || [];
    let borr = 0, mios = 0;
    for (const e of ev) { if (e.deleted) borr++; if (e.dev === d.devId) mios++; }
    const p = d.persist || {}, mb = b => (b / 1048576).toFixed(1) + ' MB';
    const off = -Number(d.offsetMin) || 0, offTxt = 'UTC' + (off < 0 ? '−' : '+') + pad(Math.floor(Math.abs(off) / 60)) + ':' + pad(Math.abs(off) % 60);
    const filas = [
      ['Fecha del informe', d.now ? F.localIso(d.now) : '—'],
      ['Versión', d.version || '—'],
      ['Base de datos', `${d.dbName} · versión ${d.dbVersion}`],
      ['Caché', `${d.cache} · presentes: ${(d.caches && d.caches.length) ? d.caches.join(', ') : '—'}`],
      ['Service worker', `${d.sw || '—'} · controla la página: ${si(d.controlled)} · versión esperando: ${si(d.waiting)}`],
      ['Eventos', `${ev.length} · borrados ${borr} · de este móvil ${mios} · de otros ${ev.length - mios}`],
      ['Catálogo', d.catalog ? `sí · ${plural(d.catalog.companies.length, 'empresa', 'empresas')} · ${plural(d.catalog.models.length, 'modelo', 'modelos')}` : 'no'],
      ['Almacenamiento persistente', (p.persisted ? 'concedido' : p.supported ? 'no concedido' : 'no disponible') + (p.usage != null && p.quota ? ` · usado ${mb(p.usage)} de ${mb(p.quota)}` : '')],
      ['Zona horaria', `${d.tz || 'desconocida'} (${offTxt})`],
      ['Reloj', d.reloj ? `fichajes de este móvil hasta ${Math.round(d.reloj.ms / 60000)} min por delante de ahora` : 'sin fichajes por delante de ahora'],
      ['Plataforma', `${d.plat.os} · instalada ${si(d.plat.installed)} · navigator.standalone ${si(d.standalone)} · display-mode standalone ${si(d.displayStandalone)}${d.sim ? ' · sim ' + d.sim : ''}`],
      ['Última copia', d.lastBackup || 'nunca'],
      ['Navegador', d.ua || '—'],
      ['Pantalla', `${d.w}×${d.h} · contexto seguro ${si(d.secure)}`],
      ['Dispositivo', String(d.devId || '').slice(0, 8)]
    ];
    return filas.map(([k, v]) => k + ': ' + v).join('\n');
  }

  return { overlapBanner, importPreview, catalogPreview, esc, hm, dur, durS, clock, num, forma, pluralN, perTile, dayLabel, RES, LABEL, statusPanel, timeline, modelCards, jornadaItem, eventList, dayBlock, editSheet, borrarTxt,
    plural, avisosHoy, diagTexto };
});
