// laboratorio.ia — cliente web (sin frameworks).
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = window.escaparHtml;
  const app = window.CardonApp; // puente nativo cuando corre dentro del APK

  // ── Preferencias del dispositivo ─────────────────────────────────────────
  const PREF = 'cardon-lab:prefs';
  const prefs = Object.assign(
    { tema: 'oscuro', motor: 'lab-rapido', modo: 'chat', skill: 'asistente-general', modeloTexto: 'auto', fuentes: null, razonamiento: true, avanzado: false, pieMin: false, lateralPlegada: false,
      combinar: { activa: false, modelos: [], integrador: 'auto', mostrar: true } },
    leerPrefs(),
  );
  function leerPrefs() { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } }
  function guardarPrefs() { try { localStorage.setItem(PREF, JSON.stringify(prefs)); } catch { /* sin almacenamiento */ } }

  // ── Tema: noche (por defecto), día o el del sistema ─────────────────────
  const claroDelSistema = window.matchMedia('(prefers-color-scheme: light)');
  function aplicarTema() {
    const t = prefs.tema === 'sistema' ? (claroDelSistema.matches ? 'claro' : 'oscuro') : prefs.tema === 'claro' ? 'claro' : 'oscuro';
    document.documentElement.dataset.tema = t;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'claro' ? '#f5f5f2' : '#000000');
    try { app?.tema?.(t); } catch { /* APK antiguo sin este puente */ }
  }
  claroDelSistema.addEventListener?.('change', () => { if (prefs.tema === 'sistema') aplicarTema(); });
  aplicarTema();

  const est = {
    skills: [], fontes: [], modelos: { texto: [], imagen: [] }, conversaciones: [], tareas: [],
    conv: null, mensajes: [], enviando: null, estadoServidor: null, plan: 'free',
    // Configuración de entrenamiento opt-in
    optin_entrenamiento: false, // Si true, los datos de búsqueda se usan para entrenar skills
    // Datos de contacto
    email_contacto: 'laborator.ia123@proton.me',
  };
let currentAdminHoja = null;

  const ESTILOS = {
    fotorrealista: ['◉', 'Fotorrealista', 'Como una fotografía profesional: cámara, lente e iluminación reales'],
    cientifica: ['⌬', 'Ilustración científica', 'Estilo portada de Nature o Cell, estructuras precisas'],
    render3d: ['◈', 'Render 3D', 'Materiales realistas, iluminación cinematográfica'],
    microscopia: ['⁘', 'Microscopía', 'Fluorescencia, electrónica de barrido o histología'],
    infografia: ['⊞', 'Esquema', 'Diagrama limpio y minimalista, sin texto'],
    arte: ['✦', 'Arte', 'Interpretación artística libre'],
  };
  const MODOS = { chat: 'Chat', investigar: 'Investigar' };

  // ── Motores: lo único que se elige al escribir ───────────────────────────
  // Cada uno fija el modo y la familia de modelos (la tarea). Igual que comun/motores.mjs.
  const MOTORES = [
    { id: 'lab-rapido', nombre: 'Lab Rápido', icono: '⚡', modo: 'chat',
      resumen: 'Responde al instante. Preguntas del día a día, redactar y traducir.',
      placeholder: 'Pregunta lo que quieras…',
      sub: 'Respuesta inmediata con los modelos más rápidos.',
      sugerencias: ['Explícame la diferencia entre mitosis y meiosis con una tabla', 'Redacta un correo pidiendo una colaboración científica', 'Resume en cinco puntos qué es la epigenética'] },
    { id: 'lab-profundo', nombre: 'Lab Profundo', icono: '∑', modo: 'chat',
      resumen: 'Piensa paso a paso. Matemáticas, estadística, código y revisiones.',
      placeholder: 'Plantea el problema con todo el detalle…',
      sub: 'Razona paso a paso antes de responder. Tarda más, acierta más.',
      sugerencias: ['Calcula el tamaño de muestra para detectar una diferencia de 0.5 DE con potencia 0.8', 'Revisa este diseño experimental y dime qué sesgos tiene', 'Escribe y explica un script de Python para analizar un CSV de expresión génica'] },
    { id: 'lab-ciencia', nombre: 'Lab Investigación', icono: '⌕', modo: 'investigar',
      resumen: 'Busca en PubMed, Europe PMC, arXiv y la web, y responde con citas verificadas.',
      placeholder: '¿Qué investigamos? Buscaré en las fuentes…',
      sub: 'Busco en PubMed, Europe PMC, UniProt, arXiv y la web, y respondo con citas verificadas.',
      sugerencias: ['¿Qué se sabe del eje intestino-cerebro en la depresión?', 'Avances recientes en edición de bases con CRISPR', '¿Qué ensayos clínicos hay con semaglutida para Alzheimer?'] },
  ];
  const motorDe = id => MOTORES.find(m => m.id === id) || MOTORES[0];
  const motorActual = () => motorDe(prefs.motor);

  // ── API ──────────────────────────────────────────────────────────────────
  async function api(ruta, opciones = {}) {
    const res = await fetch(ruta, {
      method: opciones.metodo || 'GET',
      headers: opciones.cuerpo ? { 'Content-Type': 'application/json' } : {},
      body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
      credentials: 'same-origin',
    });
    const datos = await res.json().catch(() => ({}));
    if (res.status === 401 && ruta !== '/api/acceso' && !ruta.startsWith('/api/cuenta/')) { mostrarAcceso(); throw new Error('Sin acceso'); }
    if (!res.ok) throw new Error(datos.error || `Error ${res.status}`);
    return datos;
  }

  function aviso(texto, ms = 2200) {
    const a = $('#aviso');
    a.textContent = texto;
    a.hidden = false;
    clearTimeout(aviso.t);
    aviso.t = setTimeout(() => { a.hidden = true; }, ms);
  }

  // ── Arranque ─────────────────────────────────────────────────────────────
  async function iniciar() {
    let estado;
    try { estado = await api('/api/estado'); } catch { aviso('No se pudo conectar con el servidor'); mostrarAcceso({ nube: true, hayUsuarios: true, registroAbierto: false }); return; }
    est.estadoServidor = estado;
    if (!estado.autorizado) return mostrarAcceso(estado);
    $('#acceso').hidden = true;
    $('#app').hidden = false;
    marcarGateway(estado.gateway);
    est.plan = estado.plan || 'free';
    est.uso = estado.uso || null;
    est.pagos = Boolean(estado.pagos);
    aplicarLateral();
    pintarPiePlan();
    const [skills, fuentes] = await Promise.all([api('/api/skills'), api('/api/fuentes')]);
    // Las imágenes están apagadas: sus skills no se muestran.
    est.skills = skills.filter(s => s.modo !== 'imagen');
    est.fuentes = fuentes;
    if (!est.skills.some(s => s.id === prefs.skill)) prefs.skill = est.skills[0]?.id || '';
    aplicarSkill(prefs.skill, false);
    ponerMotor(prefs.motor, false);
    await cargarConversaciones();
    const enlazada = new URLSearchParams(location.search).get('c');
    if (enlazada && est.conversaciones.some(c => c.id === enlazada)) {
      try { await abrirConversacion(enlazada); } catch { pintarMensajes(); }
    } else pintarMensajes();
    if (enlazada) history.replaceState(null, '', location.pathname);
    cargarModelos();
    setInterval(async () => {
      try { marcarGateway((await api('/api/estado')).gateway); } catch { marcarGateway(false); }
    }, 30_000);
  }


  function marcarGateway(ok) {
    const e = $('#estado-gw');
    e.className = 'estado-gw ' + (ok ? 'ok' : 'mal');
    e.title = ok ? 'FreeLLMAPI en línea' : 'FreeLLMAPI no responde';
  }

  // En el teléfono se entra con PIN; en la nube, con cuenta (el primer registro es el administrador).
  let modoCuenta = 'entrar';
  function mostrarAcceso(estado = est.estadoServidor) {
    $('#app').hidden = true;
    $('#acceso').hidden = false;
    const nube = Boolean(estado?.nube);
    $('#form-pin').hidden = nube;
    $('#form-cuenta').hidden = !nube;
    if (nube) {
      modoCuenta = estado.hayUsuarios ? 'entrar' : 'registro';
      pintarCuenta(estado);
      setTimeout(() => $('#cuenta-email').focus(), 50);
    } else {
      $('#acceso-texto').innerHTML = 'Escribe el PIN que aparece en el teléfono<br>(Ajustes → Conexión, o en la terminal de <code>lab</code>).';
      setTimeout(() => $('#pin').focus(), 50);
    }
  }
  function pintarCuenta(estado = est.estadoServidor) {
    const registro = modoCuenta === 'registro';
    $('#acceso-texto').textContent = !estado?.hayUsuarios
      ? 'Crea la cuenta de administrador de este laboratorio.ia. Será la única hasta que abras el registro en Ajustes.'
      : registro ? 'Crea tu cuenta en este laboratorio.ia.' : 'Entra con tu cuenta de laboratorio.ia.';
    $('#cuenta-boton').textContent = registro ? 'Crear cuenta' : 'Entrar';
    $('#cuenta-pass').autocomplete = registro ? 'new-password' : 'current-password';
    const cambiar = $('#cuenta-cambiar');
    cambiar.hidden = !(estado?.hayUsuarios && estado?.registroAbierto);
    cambiar.textContent = registro ? '¿Ya tienes cuenta? Entrar' : '¿No tienes cuenta? Crear una';

    // Añadir checkboxes legales y enlace recuperar contraseña solo en modo registro
    const contenedorForm = $('#form-cuenta');
    let legales = contenedorForm.querySelector('#legales-registro');
    let recuperar = contenedorForm.querySelector('#recuperar-pass');
    if (registro) {
      if (!legales) {
        legales = document.createElement('div');
        legales.id = 'legales-registro';
        legales.style.cssText = 'margin:10px 0 8px;font-size:12px;text-align:left';
        legales.innerHTML = `
          <label class="casilla" style="display:flex;align-items:flex-start;gap:8px;cursor:pointer">
            <input type="checkbox" id="check-terminos" required style="margin-top:2px">
            <span>Acepto los <a href="/terminos" target="_blank" rel="noopener">Términos de servicio</a> y el <a href="/privacidad" target="_blank" rel="noopener">Aviso de privacidad</a></span>
          </label>
          <label class="casilla" style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;margin-top:6px">
            <input type="checkbox" id="check-edad" required style="margin-top:2px">
            <span>Tengo 18 años o más y entiendo que laboratorio.ia es una IA que puede equivocarse, no un servicio médico ni legal</span>
          </label>
        `;
        contenedorForm.querySelector('#cuenta-pass').insertAdjacentElement('afterend', legales);
      }
      if (!recuperar) {
        recuperar = document.createElement('div');
        recuperar.id = 'recuperar-pass';
        recuperar.style.cssText = 'margin:10px 0;text-align:center;font-size:12px';
        recuperar.innerHTML = `
          <button type="button" class="enlace-acceso" data-op="recuperar-pass">¿No recuerdas la contraseña?</button>
        `;
        contenedorForm.querySelector('#cuenta-boton').insertAdjacentElement('afterend', recuperar);
      }
      legales.hidden = false;
      recuperar.hidden = false;
    } else {
      if (legales) legales.hidden = true;
      if (recuperar) recuperar.hidden = true;
    }
  }
  $('#cuenta-cambiar').addEventListener('click', () => { modoCuenta = modoCuenta === 'registro' ? 'entrar' : 'registro'; pintarCuenta(); });
  $('#form-cuenta').addEventListener('submit', async e => {
    e.preventDefault();
    $('#pin-error').textContent = '';
    if (modoCuenta === 'registro') {
      if ($('#cuenta-pass').value.length < 8) {
        $('#pin-error').textContent = 'La contraseña debe tener al menos 8 caracteres.';
        return;
      }
      if (!$('#check-terminos')?.checked) {
        $('#pin-error').textContent = 'Debes aceptar los Términos y el Aviso de privacidad.';
        return;
      }
      if (!$('#check-edad')?.checked) {
        $('#pin-error').textContent = 'Debes confirmar que tienes 16 años o más.';
        return;
      }
    }
    try {
      await api(`/api/cuenta/${modoCuenta === 'registro' ? 'registro' : 'entrar'}`, { metodo: 'POST', cuerpo: { acepta: modoCuenta === 'registro' ? true : undefined, email: $('#cuenta-email').value.trim(), password: $('#cuenta-pass').value } });
      $('#cuenta-pass').value = '';
      iniciar();
    } catch (err) { $('#pin-error').textContent = err.message; }
  });

  // Handler para "recuperar contraseña"
  document.addEventListener('click', e => {
    const op = e.target.closest('[data-op="recuperar-pass"]');
    if (op) { hojaRecuperarPass(); }
  });

  $('#form-pin').addEventListener('submit', async e => {
    e.preventDefault();
    $('#pin-error').textContent = '';
    try {
      await api('/api/acceso', { metodo: 'POST', cuerpo: { pin: $('#pin').value.trim() } });
      $('#pin').value = '';
      iniciar();
    } catch (err) { $('#pin-error').textContent = err.message; }
  });

  async function cargarModelos() {
    try {
      const t = await api('/api/tareas');
      est.modelos = { texto: t.texto, imagen: t.imagen, error: t.error };
      est.tareas = t.tareas;
      if (t.error) aviso(t.error, 4000);
    } catch { /* se reintenta al abrir el selector */ }
    pintarChips();
  }

  // Igual que tareaDe() del servidor: qué tarea (y por tanto qué modelo) usa la petición.
  function tareaActual() {
    // El motor manda: es lo que hace el servidor en comun/nucleo.mjs.
    return { 'lab-rapido': 'rapido', 'lab-profundo': 'razonamiento', 'lab-ciencia': 'investigar' }[prefs.motor] || 'chat';
  }
  const nombreModelo = id => est.modelos.texto.find(m => m.id === id)?.nombre || id;

  // ── Skills y modos ───────────────────────────────────────────────────────
  const skillActual = () => est.skills.find(s => s.id === prefs.skill) || null;

  function aplicarSkill(id, cambiarModo = true) {
    const s = est.skills.find(x => x.id === id);
    if (!s) return;
    prefs.skill = id;
    prefs.fuentes = null; // fuentes, lectura y verificación vuelven a las de la skill
    prefs.leer = null;
    prefs.verificacion = null;
    $('#skill-icono').textContent = s.icono;
    $('#skill-nombre').textContent = s.nombre;
    if (cambiarModo) ponerMotor(s.modo === 'investigar' ? 'lab-ciencia'
      : prefs.motor === 'lab-ciencia' ? 'lab-rapido' : prefs.motor);
    guardarPrefs();
    pintarChips();
    if (!est.mensajes.length) pintarMensajes();
  }

  function pintarMotores() {
    const barra = $('#motores');
    if (!barra) return;
    barra.setAttribute('aria-label', 'Tipo de lab');
    barra.innerHTML = MOTORES.map(m => `<button role="tab" class="modo${m.id === prefs.motor ? ' activo' : ''}" data-motor="${m.id}" title="${esc(m.resumen)}">${m.icono} ${esc(m.nombre.replace('Lab ', ''))}</button>`).join('');
  }

  function ponerMotor(id, guardar = true) {
    const m = motorDe(id);
    prefs.motor = m.id;
    prefs.modo = m.modo; // el resto del código sigue razonando por modo
    pintarMotores();
    $('#texto').placeholder = m.placeholder;
    if (guardar) guardarPrefs();
    pintarChips();
    if (!est.mensajes.length) pintarMensajes();
  }

  function fuentesActivas() {
    if (prefs.fuentes) return prefs.fuentes;
    const s = skillActual();
    return s?.fuentes?.length ? s.fuentes : ['web', 'openalex', 'europepmc', 'wikipedia'];
  }

  function pintarChips() {
    const modo = prefs.modo;
    const avanzado = Boolean(prefs.avanzado);
    $('#chip-fuentes').hidden = modo !== 'investigar';
    const f = fuentesActivas();
    $('#chip-fuentes span').textContent = f.length > 2 ? `${f.length} fuentes` : f.map(id => est.fuentes.find(x => x.id === id)?.nombre || id).join(', ');
    // Elegir modelo a mano y combinar modelos solo aparecen en modo avanzado (Ajustes → Apariencia).
    const c = prefs.combinar;
    const combinando = avanzado && c?.activa && c.modelos.length >= 2;
    let etiqueta = prefs.modeloTexto === 'auto' ? 'auto' : nombreModelo(prefs.modeloTexto);
    if (prefs.modeloTexto === 'auto') {
      const s = skillActual();
      const t = est.tareas.find(x => x.id === tareaActual());
      if (s?.modelo) etiqueta = `skill · ${nombreModelo(s.modelo)}`;
      else if (t && t.modelo !== 'auto') etiqueta = `${t.nombre} · ${nombreModelo(t.modelo)}`;
    }
    $('#chip-modelo span').textContent = etiqueta;
    $('#chip-modelo').hidden = !avanzado || combinando;
    $('#chip-combinar').hidden = !avanzado;
    $('#chip-combinar').classList.toggle('activo', Boolean(combinando));
    $('#chip-combinar span').textContent = combinando ? `${c.modelos.length} modelos${c.mostrar ? ' · por separado' : ''}` : 'Combinar';
  }

  // ── Recomendación según lo que se escribe ────────────────────────────────
  let ultimaRecomendacion = null;
  let relojRecomendacion = null;
  function programarRecomendacion() {
    clearTimeout(relojRecomendacion);
    const t = $('#texto').value.trim();
    if (t.length < 12 || !prefs.avanzado) { $('#recomendacion').hidden = true; return; }
    relojRecomendacion = setTimeout(async () => {
      try {
        const rec = await api('/api/recomendar', { metodo: 'POST', cuerpo: { texto: t, modo: prefs.modo, skill: prefs.skill } });
        ultimaRecomendacion = rec;
        pintarRecomendacion();
      } catch { /* sin recomendación */ }
    }, 700);
  }

  function pintarRecomendacion() {
    const rec = ultimaRecomendacion;
    const caja = $('#recomendacion');
    if (!rec?.modelos?.length || !$('#texto').value.trim()) { caja.hidden = true; return; }
    const corto = id => nombreModelo(id).replace(/ · .*$/, '').replace(/^.*\//, '').slice(0, 28);
    const elegido = prefs.modeloTexto;
    caja.innerHTML = `<span class="rec-tema" title="${esc(rec.motivo)}">${esc(rec.icono || '◈')} ${esc(rec.nombreTarea || rec.tarea)}</span>
      <span class="rec-motivo">${esc(rec.motivo)}</span>
      ${rec.modelos.slice(0, 3).map(m => `<button class="chip rec-modelo${m.id === elegido ? ' activo' : ''}" data-rec="${esc(m.id)}" title="${esc(m.nombre)}">${esc(corto(m.id))}</button>`).join('')}
      ${rec.combinacion?.length >= 2 ? `<button class="chip rec-combinar" data-rec-combinar>⧉ Combinar ${rec.combinacion.length}</button>` : ''}
      <button class="chip rec-cerrar" data-rec-cerrar aria-label="Cerrar">✕</button>`;
    caja.hidden = false;
  }

  $('#recomendacion').addEventListener('click', e => {
    const m = e.target.closest('[data-rec]');
    if (m) {
      // Un modelo concreto: se usa en el próximo envío (y se apaga la combinación).
      prefs.modeloTexto = prefs.modeloTexto === m.dataset.rec ? 'auto' : m.dataset.rec;
      prefs.combinar.activa = false;
      guardarPrefs(); pintarChips(); pintarRecomendacion();
      return;
    }
    if (e.target.closest('[data-rec-combinar]')) {
      prefs.combinar = { ...prefs.combinar, activa: true, modelos: ultimaRecomendacion.combinacion.slice(0, 4) };
      guardarPrefs(); pintarChips();
      aviso(`Combinando ${prefs.combinar.modelos.length} modelos`);
      return;
    }
    if (e.target.closest('[data-rec-cerrar]')) $('#recomendacion').hidden = true;
  });

  async function hojaCombinar() {
    if (!est.modelos.texto.length) await cargarModelos();
    const c = prefs.combinar;
    const elegidos = new Set(c.modelos);
    const sugeridos = ultimaRecomendacion?.modelos?.map(m => m.id) || [];
    const lista = [...new Set([...c.modelos, ...sugeridos, ...est.modelos.texto.map(m => m.id)])].filter(id => id !== 'auto');
    const fila = id => `<label class="casilla"><input type="checkbox" value="${esc(id)}"${elegidos.has(id) ? ' checked' : ''}><span>${esc(nombreModelo(id))}${sugeridos.includes(id) ? ' <small style="color:var(--rojo);display:inline">· recomendado</small>' : ''}<small>${esc(id)}</small></span></label>`;
    abrirHoja('Combinar modelos', `
      <p class="tenue" style="font-size:13px;margin:0 0 8px">Elige de 2 a 4 modelos: responden a la vez y un integrador une lo mejor de cada uno en una sola respuesta. ${ultimaRecomendacion ? `Para lo que escribes (${esc(ultimaRecomendacion.nombreTarea)}) se recomiendan modelos de familias distintas.` : ''}</p>
      <label class="casilla"><input type="checkbox" id="cb-mostrar"${c.mostrar ? ' checked' : ''}><span>Mostrar también la respuesta de cada modelo<small>En pestañas, encima de la respuesta integrada.</small></span></label>
      <label class="campo"><span>Integrador</span><select id="cb-integrador">
        <option value="auto"${c.integrador === 'auto' ? ' selected' : ''}>El de la tarea Razonamiento (recomendado)</option>
        ${est.modelos.texto.filter(m => m.id !== 'auto').map(m => `<option value="${esc(m.id)}"${c.integrador === m.id ? ' selected' : ''}>${esc(m.nombre)}</option>`).join('')}
      </select></label>
      <input class="buscar" id="cb-filtro" type="search" placeholder="Buscar modelo">
      <div id="cb-lista">${lista.slice(0, 60).map(fila).join('')}</div>
      <p id="cb-cuenta" class="tenue" style="font: 12px var(--mono)"></p>
      <div class="fila-botones"><button class="btn primario" data-op="activar">Combinar</button><button class="btn" data-op="desactivar">Un solo modelo</button></div>`, cuerpo => {
      const contar = () => {
        const n = cuerpo.querySelectorAll('#cb-lista input:checked').length;
        cuerpo.querySelector('#cb-cuenta').textContent = n < 2 ? 'Elige al menos 2 modelos.' : n > 4 ? 'Máximo 4 modelos.' : `${n} modelos seleccionados.`;
      };
      contar();
      cuerpo.addEventListener('change', e => { if (e.target.closest('#cb-lista')) { if (e.target.checked) elegidos.add(e.target.value); else elegidos.delete(e.target.value); contar(); } });
      cuerpo.querySelector('#cb-filtro').addEventListener('input', e => {
        const f = e.target.value.toLowerCase();
        cuerpo.querySelector('#cb-lista').innerHTML = lista.filter(id => (id + nombreModelo(id)).toLowerCase().includes(f)).slice(0, 60).map(fila).join('');
      });
      cuerpo.addEventListener('click', e => {
        const op = e.target.closest('[data-op]')?.dataset.op;
        if (op === 'desactivar') { prefs.combinar.activa = false; guardarPrefs(); pintarChips(); cerrarHoja(); }
        if (op === 'activar') {
          const modelos = [...elegidos].slice(0, 4);
          if (modelos.length < 2) { aviso('Elige al menos 2 modelos'); return; }
          prefs.combinar = { activa: true, modelos, integrador: cuerpo.querySelector('#cb-integrador').value, mostrar: cuerpo.querySelector('#cb-mostrar').checked };
          guardarPrefs(); pintarChips(); cerrarHoja();
          aviso(`Combinando ${modelos.length} modelos`);
        }
      });
    }, true);
  }

  $('#motores')?.addEventListener('click', e => { const b = e.target.closest('[data-motor]'); if (b) ponerMotor(b.dataset.motor); });

  // ── Conversaciones ───────────────────────────────────────────────────────
  async function cargarConversaciones() {
    try { est.conversaciones = await api('/api/conversaciones'); } catch { est.conversaciones = []; }
    pintarLista();
  }

  function grupoFecha(ms) {
    const dia = 86_400_000;
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    if (ms >= hoy) return 'Hoy';
    if (ms >= hoy - dia) return 'Ayer';
    if (ms >= hoy - 7 * dia) return 'Últimos 7 días';
    if (ms >= hoy - 30 * dia) return 'Últimos 30 días';
    return 'Antes';
  }

  function pintarLista() {
    const filtro = $('#buscar-conv').value.trim().toLowerCase();
    const lista = est.conversaciones.filter(c => !filtro || c.titulo.toLowerCase().includes(filtro));
    let grupo = '';
    let html = '';
    for (const c of lista) {
      const g = grupoFecha(c.actualizada);
      if (g !== grupo) { html += `<div class="grupo-conv">${g}</div>`; grupo = g; }
      const sk = est.skills.find(s => s.id === c.skill);
      html += `<div class="item-conv${est.conv === c.id ? ' activa' : ''}"><button data-conv="${c.id}" title="${esc(c.titulo)}">${sk ? esc(sk.icono) + ' ' : ''}${esc(c.titulo)}</button><button class="mas" data-menu-conv="${c.id}" aria-label="Opciones">⋯</button></div>`;
    }
    $('#lista-conv').innerHTML = html || '<p class="tenue" style="padding:10px;font-size:14px">Aún no hay conversaciones.</p>';
  }

  $('#buscar-conv').addEventListener('input', pintarLista);
  $('#lista-conv').addEventListener('click', async e => {
    const abrir = e.target.closest('[data-conv]');
    const menu = e.target.closest('[data-menu-conv]');
    if (abrir) { await abrirConversacion(abrir.dataset.conv); cerrarLateral(); }
    if (menu) menuConversacion(menu.dataset.menuConv);
  });

  async function abrirConversacion(id) {
    if (est.enviando) est.enviando.abort();
    const c = await api(`/api/conversaciones/${id}`);
    est.conv = c.id;
    est.mensajes = c.mensajes;
    if (c.skill && est.skills.some(s => s.id === c.skill)) aplicarSkill(c.skill, false);
    pintarLista();
    pintarMensajes();
  }

  function nuevaConversacion() {
    if (est.enviando) est.enviando.abort();
    est.conv = null;
    est.mensajes = [];
    pintarLista();
    pintarMensajes();
    cerrarLateral();
    $('#texto').focus();
  }

  function menuConversacion(id) {
    const c = est.conversaciones.find(x => x.id === id);
    if (!c) return;
    abrirHoja('Conversación', `
      <button class="opcion" data-op="memoria"><span class="ic">◷</span><span class="txt"><span class="nm">Memoria del chat</span><span class="ds">Ver o editar lo que recuerda</span></span></button>
      <button class="opcion" data-op="renombrar"><span class="ic">✎</span><span class="txt"><span class="nm">Renombrar</span></span></button>
      <button class="opcion" data-op="borrar"><span class="ic" style="color:var(--rojo)">✕</span><span class="txt"><span class="nm">Borrar</span></span></button>`, cuerpo => {
      cuerpo.addEventListener('click', async e => {
        const op = e.target.closest('[data-op]')?.dataset.op;
        if (op === 'memoria') { if (est.conv !== id) await abrirConversacion(id); hojaMemoria(); return; }
        if (op === 'renombrar') {
          const titulo = prompt('Nuevo nombre', c.titulo);
          if (titulo?.trim()) { await api(`/api/conversaciones/${id}`, { metodo: 'PATCH', cuerpo: { titulo } }); await cargarConversaciones(); }
          cerrarHoja();
        }
        if (op === 'borrar' && confirm('¿Borrar esta conversación?')) {
          await api(`/api/conversaciones/${id}`, { metodo: 'DELETE' });
          if (est.conv === id) nuevaConversacion();
          await cargarConversaciones();
          cerrarHoja();
        }
      });
    });
  }

  // ── Pintado de mensajes ──────────────────────────────────────────────────
  function pintarMensajes() {
    const cont = $('#mensajes');
    if (!est.mensajes.length) { cont.innerHTML = pantallaInicio(); return; }
    cont.innerHTML = '';
    for (const m of est.mensajes) cont.appendChild(nodoMensaje(m));
    cont.scrollTop = cont.scrollHeight;
  }

  function pantallaInicio() {
    const hora = new Date().getHours();
    const saludo = hora < 6 ? 'Buenas noches' : hora < 13 ? 'Buenos días' : hora < 20 ? 'Buenas tardes' : 'Buenas noches';
    const destacadas = est.skills.filter(s => s.modo === prefs.modo).slice(0, 6);
    const tarjetas = (destacadas.length ? destacadas : est.skills.slice(0, 6)).map(s => `
      <button class="tarjeta" data-usar-skill="${s.id}">
        <span class="ic">${esc(s.icono)}</span>
        <span class="nm">${esc(s.nombre)}</span>
        <span class="ds">${esc(s.descripcion)}</span>
        ${s.modo !== 'chat' ? `<span class="tag">${MODOS[s.modo]}</span>` : ''}
      </button>`).join('');
    const m = motorActual();
    const sugerencias = m.sugerencias.map(t => `<button class="sugerencia" data-sugerencia="${esc(t)}">${esc(t)}</button>`).join('');
    return `<div class="inicio">
      <h1 class="saludo">${saludo}<span>.</span></h1>
      <p class="sub-inicio">${esc(m.icono)} <b>${esc(m.nombre)}</b> · ${esc(m.sub)}</p>
      <div class="titulo-seccion">Skills</div>
      <div class="tarjetas">${tarjetas}</div>
      <div class="titulo-seccion">Prueba con</div>
      <div class="sugerencias">${sugerencias}</div>
    </div>`;
  }

  $('#mensajes').addEventListener('click', e => {
    const usar = e.target.closest('[data-usar-skill]');
    if (usar) { aplicarSkill(usar.dataset.usarSkill); $('#texto').focus(); return; }
    const sug = e.target.closest('[data-sugerencia]');
    if (sug) { $('#texto').value = sug.dataset.sugerencia; ajustarAltura(); $('#texto').focus(); return; }
    const copiarCodigo = e.target.closest('pre .copiar');
    if (copiarCodigo) { copiar(copiarCodigo.parentElement.querySelector('code').textContent); return; }
    const img = e.target.closest('.imagen-gen img');
    if (img) { abrirVisor(img.src); return; }
    const acc = e.target.closest('[data-acc]');
    if (acc) accionMensaje(acc.dataset.acc, acc.closest('.msg'));
    const pe = e.target.closest('[data-pestana]');
    if (pe) {
      const div = pe.closest('.msg');
      div.querySelector('.combinacion').dataset.sel = pe.dataset.pestana;
      const m = est.mensajes.find(x => x.id === div.dataset.id) || est.mensajes[est.mensajes.length - 1];
      pintarCombinacion(div, m);
      return;
    }
    const vf = e.target.closest('[data-verif]');
    if (vf) verificarDeNuevo(vf.closest('.msg'), vf.dataset.verif);
    const pr = e.target.closest('[data-preferir]');
    if (pr) {
      const div = pr.closest('.msg');
      const m = est.mensajes.find(x => x.id === div.dataset.id);
      const k = Number(pr.dataset.preferir);
      if (m) valorar(m, div, { preferido: m.meta.preferido === k ? -1 : k });
    }
  });

  $('#mensajes').addEventListener('change', async e => {
    const rev = e.target.closest('[data-rev]');
    if (!rev) return;
    const div = rev.closest('.msg');
    const m = est.mensajes.find(x => x.id === div.dataset.id);
    if (!m) return;
    try {
      const { revision } = await api(`/api/mensajes/${m.id}/revision`, { metodo: 'PATCH', cuerpo: { n: Number(rev.dataset.rev), revisado: rev.checked } });
      m.meta.revision = revision;
      if (m.meta.verificacion) pintarVerificacion(div, m);
    } catch (err) { aviso(err.message); rev.checked = !rev.checked; }
  });

  $('#mensajes').addEventListener('mouseover', e => {
    const c = e.target.closest('.cita');
    document.querySelectorAll('.fuente.resaltada').forEach(f => f.classList.remove('resaltada'));
    if (c) c.closest('.msg')?.querySelector(`.fuente[data-n="${c.dataset.n}"]`)?.classList.add('resaltada');
  });

  // Visor de los documentos adjuntos a un mensaje ya enviado (PDF embebido, el resto como enlace).
  function documentoHtml(adjuntos) {
    if (!adjuntos?.length) return '';
    return adjuntos.map(a => {
      if (!a.url) {
        const datos = [a.paginas ? `${a.paginas} págs.` : '', a.recortado ? 'leído en parte' : ''].filter(Boolean).join(' · ');
        return `<div class="documento-ficha">📄 ${esc(a.nombre || 'Documento')}${datos ? ` <small>· ${esc(datos)}</small>` : ''}</div>`;
      }
      const esPdf = a.tipo === 'pdf' || a.url.endsWith('.pdf') || /pdf/i.test(a.nombre || '');
      const esImagen = a.tipo === 'imagen';
      if (esImagen) return `<img class="adjunto-imagen" src="${esc(a.url)}" alt="${esc(a.nombre || '')}" style="max-width:100%;border-radius:12px;margin:0 0 8px">`;
      if (esPdf) return `<details class="documento"><summary>📄 ${esc(a.nombre || 'Documento')}</summary>
        <div class="documento-visor"><iframe src="${esc(a.url)}" title="${esc(a.nombre || '')}"></iframe></div>
        <a class="documento-enlace" href="${esc(a.url)}" target="_blank" rel="noopener">Abrir en pestaña nueva ↗</a></details>`;
      return `<a class="documento-enlace" href="${esc(a.url)}" target="_blank" rel="noopener">📄 ${esc(a.nombre || 'Documento')} ↗</a>`;
    }).join('');
  }

  function nodoMensaje(m) {
    const div = document.createElement('div');
    div.className = `msg ${m.rol}`;
    div.dataset.id = m.id || '';
    if (m.rol === 'user') {
      div.innerHTML = `${documentoHtml(m.meta?.adjuntos)}<div class="burbuja">${esc(m.contenido)}</div>
        <div class="acciones-msg acciones-usuario"><button data-acc="editar" title="Editar y volver a enviar">✎ editar</button><button data-acc="copiar">copiar</button></div>`;
      if (m.meta?.edicion) div.querySelector('.acciones-usuario').insertAdjacentHTML('afterbegin', '<span class="editado" title="Editaste esta pregunta">editada</span>');
      return div;
    }
    const meta = m.meta || {};
    const sk = est.skills.find(s => s.id === meta.skill);
    div.innerHTML = `
      <div class="etiqueta-msg"><span class="punto"></span>${esc(sk ? sk.nombre : 'laboratorio.ia')}${meta.modo && meta.modo !== 'chat' ? ' · ' + MODOS[meta.modo] : ''}${meta.combinacion ? ` · ⧉ ${meta.combinacion.respuestas.length} modelos integrados` : ''}</div>
      <div class="estado" hidden><span class="matriz">${'<i></i>'.repeat(9)}</span><span class="estado-texto"></span></div>
      <details class="razon" hidden><summary>Razonamiento</summary><div class="razon-texto"></div></details>
      <details class="fuentes" hidden><summary>Fuentes</summary><div class="consultas"></div><div class="lista-fuentes"></div><div class="fallos"></div></details>
      <details class="verif" hidden><summary>Verificación</summary><div class="verif-cuerpo"></div></details>
      <details class="combinacion" hidden><summary></summary><div class="pestanas"></div><div class="panel-modelo md"></div></details>
      <div class="imagenes"></div>
      <div class="cuerpo md"></div>
      <div class="extendida-sep" hidden>— Versión extendida —</div>
      <div class="extendida md"></div>
      <div class="acciones-msg" hidden></div>`;
    actualizarMensaje(div, m, true);
    return div;
  }

  function actualizarMensaje(div, m, final) {
    const meta = m.meta || {};
    if (meta.razonamiento && prefs.razonamiento) {
      const r = div.querySelector('.razon');
      r.hidden = false;
      // Mientras se genera, se abre sola: ver el razonamiento crecer da sensación de avance
      // (en vez de solo un «Razonando…» estático). Al terminar queda como el usuario la deje.
      if (!final) r.open = true;
      const rt = r.querySelector('.razon-texto');
      rt.textContent = meta.razonamiento;
      if (!final) rt.scrollTop = rt.scrollHeight;
    }
    if (meta.fuentes?.length || meta.fallos?.length) {
      const f = div.querySelector('.fuentes');
      f.hidden = false;
      f.querySelector('summary').textContent = `Fuentes · ${meta.fuentes?.length || 0}`;
      const enlaces = Object.fromEntries((meta.verificacion?.enlaces || []).map(e => [e.n, e]));
      const revision = meta.revision || {};
      f.querySelector('.lista-fuentes').innerHTML = (meta.fuentes || []).map(x => {
        const v = enlaces[x.n];
        const insignia = !v ? '' : v.ok ? '<span class="ins ok" title="Enlace y DOI comprobados">✓</span>'
          : v.enlace === 'roto' || v.doi === 'no existe' ? `<span class="ins mal" title="${esc(v.enlace)}${v.doi ? ' · DOI ' + esc(v.doi) : ''}">✗</span>`
          : `<span class="ins medio" title="${esc(v.enlace)}${v.doi ? ' · DOI ' + esc(v.doi) : ''}">!</span>`;
        return `<div class="fuente" data-n="${x.n}">
          <span class="n">${x.n}</span>
          <a class="t" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titulo)} ${insignia}</a>
          <span class="d">${esc(x.fuente)}${x.detalle ? ' · ' + esc(x.detalle) : ''}${x.leida ? ' · <b>leída</b>' : ''}</span>
          <span class="r">${esc(x.resumen || '')}</span>
          ${m.id ? `<label class="rev"><input type="checkbox" data-rev="${x.n}"${revision[x.n]?.revisado ? ' checked' : ''}> revisada por mí</label>` : ''}
        </div>`;
      }).join('');
      f.querySelector('.consultas').innerHTML = meta.consultas?.length
        ? `<div class="consultas-tit">Repite la búsqueda tú mismo</div>${meta.consultas.map(c => `<a class="chip-consulta" href="${esc(c.url)}" target="_blank" rel="noopener" title="${esc(c.termino)}">${esc(c.fuente)} ↗</a>`).join('')}`
        : '';
      const esAdminViendo = est.estadoServidor?.usuario?.rol === 'admin';
      f.querySelector('.fallos').textContent = (esAdminViendo && meta.fallos?.length) ? `Sin respuesta: ${meta.fallos.join(' · ')}` : '';
    }
    if (meta.verificacion && m.id) pintarVerificacion(div, m);
    if (meta.combinacion) pintarCombinacion(div, m);
    if (meta.imagenes?.length) {
      div.querySelector('.imagenes').innerHTML = meta.imagenes.map(u => `<div class="imagen-gen"><img src="${esc(u)}" alt="${esc(meta.prompt || 'Imagen generada')}" loading="lazy"></div>`).join('')
        + (meta.prompt ? `<div class="prompt-usado">${meta.estilo && ESTILOS[meta.estilo] ? `${esc(ESTILOS[meta.estilo][1])}${meta.calidad === 'alta' ? ' · alta' : meta.calidad === 'premium' ? ' · de pago' : ''} · ` : ''}${esc(meta.prompt)}</div>` : '');
    }
    const cuerpo = div.querySelector('.cuerpo');
    cuerpo.innerHTML = window.renderMd(m.contenido || '', meta.fuentes);
    cuerpo.classList.toggle('cursor', !final);
    if (m.error) cuerpo.innerHTML += `<div class="error-msg">${window.renderMd(m.error)}</div>`;
    if (meta.extendida) {
      div.querySelector('.extendida-sep').hidden = false;
      div.querySelector('.extendida').innerHTML = window.renderMd(meta.extendida, meta.fuentes);
    }
    if (final) {
      const acc = div.querySelector('.acciones-msg');
      acc.hidden = false;
      const esUltimo = est.mensajes[est.mensajes.length - 1] === m;
      // «Ampliar»: solo en Lab Profundo/Investigación (donde la respuesta corta puede quedarse corta),
      // y solo si aún no se pidió la versión larga de ESTA respuesta.
      const puedeAmpliar = m.id && m.contenido && !meta.extendida && (meta.motor === 'lab-profundo' || meta.modo === 'investigar');
      acc.innerHTML = `
        ${m.contenido ? '<button data-acc="copiar">copiar</button><button data-acc="descargar" title="Descargar en PDF o Markdown">↓ descargar</button>' : ''}
        ${meta.imagenes?.length ? '<button data-acc="guardar">guardar</button>' : ''}
        ${puedeAmpliar ? '<button data-acc="ampliar" title="Pide una versión más extendida y detallada, debajo de esta misma respuesta">⊞ ampliar</button>' : ''}
        ${esUltimo ? '<button data-acc="regenerar">regenerar</button>' : ''}
        ${m.id && (m.contenido || meta.imagenes?.length) ? `<button data-acc="bien" class="valorar${meta.valoracion === 1 ? ' activo' : ''}" title="Buena respuesta (sirve para entrenar tu modelo)" aria-label="Buena respuesta">▲</button><button data-acc="mal" class="valorar${meta.valoracion === -1 ? ' activo mal' : ''}" title="Mala respuesta" aria-label="Mala respuesta">▼</button>` : ''}
        ${meta.descartadas?.length ? `<span class="tenue" style="font:11px var(--mono)" title="Respuestas anteriores guardadas como peores">↻${meta.descartadas.length}</span>` : ''}
        ${etiquetaModelo(meta)}`;
    }
  }

  /** En la respuesta se enseña el tipo de lab, no el id del modelo (ese queda en el título). */
  function etiquetaModelo(meta) {
    if (!meta.modelo) return '';
    const m = meta.motor ? motorDe(meta.motor) : meta.modo === 'investigar' ? motorDe('lab-ciencia') : null;
    const nombre = prefs.avanzado || !m ? meta.modelo : m.nombre.replace('Lab ', '');
    const titulo = m ? `${m.nombre} · ${meta.modelo}` : meta.modelo;
    return `<span class="modelo-usado" title="${esc(titulo)}">${esc(nombre)}</span>`;
  }

  // Respuestas de cada modelo en pestañas (la integrada va en el cuerpo del mensaje).
  function pintarCombinacion(div, m) {
    const c = m.meta.combinacion;
    const d = div.querySelector('.combinacion');
    d.hidden = false;
    const etq = div.querySelector('.etiqueta-msg');
    if (etq && !etq.textContent.includes('⧉')) etq.append(` · ⧉ ${c.respuestas.length} modelos integrados`);
    if (d.dataset.inicial !== '1') { d.open = c.mostrar !== false; d.dataset.inicial = '1'; }
    const sel = Math.min(Number(d.dataset.sel || 0), c.respuestas.length - 1);
    const corto = id => String(id || '').replace(/^.*\//, '').replace(/:free$/, '').slice(0, 26);
    const ok = c.respuestas.filter(r => r.texto && !r.error).length;
    d.querySelector('summary').textContent = `⧉ Respuestas por modelo · ${ok}/${c.respuestas.length}${c.integrador ? ` · integradas por ${corto(c.integrador)}` : ''}`;
    d.querySelector('.pestanas').innerHTML = c.respuestas.map((r, i) => `<button class="pestana${i === sel ? ' activa' : ''}" data-pestana="${i}"><span class="pt ${r.error ? 'mal' : r.escribiendo ? 'esc' : 'ok'}"></span>${esc(corto(r.modelo))}</button>`).join('');
    const r = c.respuestas[sel];
    const preferido = m.meta.preferido;
    d.querySelector('.pestanas').querySelectorAll('[data-pestana]').forEach(b => { if (Number(b.dataset.pestana) === preferido) b.insertAdjacentHTML('beforeend', ' ★'); });
    d.querySelector('.panel-modelo').innerHTML = (r.error && !r.texto
      ? `<p class="mal">${esc(r.error)}</p>`
      : window.renderMd(r.texto || '…', m.meta.fuentes) + (r.error ? `<p class="mal">${esc(r.error)}</p>` : ''))
      + (m.id && r.texto && !r.error ? `<div class="fila-botones"><button class="btn chico${preferido === sel ? ' rojo' : ''}" data-preferir="${sel}">${preferido === sel ? '★ Elegida como la mejor' : '☆ Esta fue la mejor'}</button></div>` : '');
  }

  const VEREDICTO = { respaldada: ['ok', '✓ respaldada'], parcial: ['medio', '! parcial'], no_respaldada: ['mal', '✗ no respaldada'], sin_cita: ['mal', '✗ sin cita'] };

  function pintarVerificacion(div, m) {
    const v = m.meta.verificacion;
    const d = div.querySelector('.verif');
    d.hidden = false;
    if (v.error) { d.querySelector('summary').textContent = 'Verificación · error'; d.querySelector('.verif-cuerpo').innerHTML = `<p class="error">${esc(v.error)}</p>`; return; }
    const total = (m.meta.fuentes || []).length;
    const revisadas = Object.values(m.meta.revision || {}).filter(r => r.revisado).length;
    const ok = v.enlaces.filter(e => e.ok).length;
    const marca = { verificada: '✓ fuentes comprobadas', parcial: '! parcialmente verificada', sin_citas: '○ sin fuentes citadas: no verificada' }[v.estado] || '✗ revisar';
    d.querySelector('summary').innerHTML = `<span class="v-${v.estado}">${marca}</span> · enlaces ${ok}/${v.enlaces.length}${v.afirmaciones ? ` · afirmaciones ${v.afirmaciones.filter(a => a.veredicto === 'respaldada').length}/${v.afirmaciones.length}` : ''} · revisadas por ti ${revisadas}/${total}`;
    const lineaEnlace = e => `<li><b>[${e.n}]</b> ${e.ok ? '<span class="ok">✓</span>' : '<span class="mal">✗</span>'} enlace: ${esc(e.enlace)}${e.http ? ` (HTTP ${e.http})` : ''}${e.doi ? ` · DOI ${esc(e.doi)}` : ''}${e.doi === 'registrado con otro título' ? ` — «${esc(e.tituloDoi || '')}»` : ''}</li>`;
    d.querySelector('.verif-cuerpo').innerHTML = `
      ${v.citas.inexistentes.length ? `<p class="mal">✗ Citas a fuentes que no existen: ${v.citas.inexistentes.map(n => `[${n}]`).join(' ')}</p>` : '<p class="ok" style="margin:0 0 6px">✓ Todas las citas corresponden a fuentes reales.</p>'}
      ${v.estado === 'sin_citas' ? '<p class="medio" style="margin:0 0 6px">Esta respuesta no cita ninguna de las fuentes encontradas, así que nada de lo que dice está verificado. Tómala como conocimiento general del modelo.</p>' : ''}
      ${v.sueltas && (v.sueltas.dois.length || v.sueltas.autores.length) ? `<div class="verif-tit">Referencias escritas por el modelo (sin verificar)</div>
        <p class="tenue" style="font-size:13px;margin:4px 0 6px">No vienen de la búsqueda: pueden ser inexactas o inventadas. Compruébalas antes de usarlas.</p>
        <ul class="verif-lista">${v.sueltas.dois.map(d => `<li>${d.existe === false ? '<span class="mal">✗ DOI no existe</span>' : d.existe ? '<span class="medio">! DOI existe</span>' : '<span class="tenue">? sin comprobar</span>'} ${esc(d.doi)}${d.titulo ? ` — «${esc(d.titulo)}»` : ''}</li>`).join('')}${v.sueltas.autores.map(a => `<li><span class="medio">! sin fuente</span> ${esc(a)}</li>`).join('')}</ul>` : ''}
      <div class="verif-tit">Enlaces y DOI de las fuentes citadas</div>
      <ul class="verif-lista">${v.enlaces.map(lineaEnlace).join('')}</ul>
      ${v.afirmaciones ? `<div class="verif-tit">Revisión automática de afirmaciones</div>
        ${v.resumen ? `<p class="tenue" style="font-size:13px;margin:4px 0 8px">${esc(v.resumen)}</p>` : ''}
        <ul class="verif-lista">${v.afirmaciones.map(a => {
          const [cls, txt] = VEREDICTO[a.veredicto] || VEREDICTO.parcial;
          return `<li><span class="${cls}">${txt}</span> ${a.citas.map(n => `[${n}]`).join('')} — ${esc(a.texto)}${a.nota ? `<br><small class="tenue">${esc(a.nota)}</small>` : ''}</li>`;
        }).join('')}</ul>` : v.errorRevision ? `<p class="tenue" style="font-size:13px">La revisión de afirmaciones no se pudo hacer: ${esc(v.errorRevision.slice(0, 200))}</p>` : ''}
      <p class="tenue" style="font-size:12px;margin:8px 0 0">Comprobado ${new Date(v.fecha).toLocaleString()}${v.modeloRevision ? ' · revisión con modelo automático' : ''}. Revisión manual: abre cada fuente y márcala como «revisada por mí».</p>
      <div class="fila-botones">
        <button class="btn chico" data-verif="basica">↻ Comprobar enlaces</button>
        <button class="btn chico rojo" data-verif="completa">✦ Revisar afirmaciones con IA</button>
        <button class="btn chico" data-verif="todas">Marcar todas revisadas</button>
      </div>`;
  }

  async function verificarDeNuevo(div, modo) {
    const m = est.mensajes.find(x => x.id === div.dataset.id);
    if (!m) return;
    if (modo === 'todas') {
      const { revision } = await api(`/api/mensajes/${m.id}/revision`, { metodo: 'PATCH', cuerpo: { todas: true, revisado: true } });
      m.meta.revision = revision;
      actualizarMensaje(div, m, true);
      return;
    }
    const botones = div.querySelectorAll('[data-verif]');
    botones.forEach(b => { b.disabled = true; });
    div.querySelector(`[data-verif="${modo}"]`).textContent = modo === 'completa' ? 'Revisando… (hasta 4 min)' : 'Comprobando…';
    try {
      const { verificacion } = await api(`/api/mensajes/${m.id}/verificar`, { metodo: 'POST', cuerpo: { completa: modo === 'completa' } });
      m.meta.verificacion = verificacion;
    } catch (err) { aviso(err.message, 4000); }
    actualizarMensaje(div, m, true);
    div.querySelector('.verif').open = true;
  }

  function accionMensaje(acc, div) {
    const m = (div.dataset.id && est.mensajes.find(x => x.id === div.dataset.id)) || est.mensajes[est.mensajes.length - 1];
    if (acc === 'copiar') copiar(m.contenido);
    if (acc === 'descargar') hojaDescargar(m);
    if (acc === 'guardar') guardarImagen(m.meta.imagenes[0]);
    if (acc === 'regenerar') enviar({ regenerar: true });
    if (acc === 'editar') editarPregunta(div, m);
    if (acc === 'bien' || acc === 'mal') {
      const v = acc === 'bien' ? 1 : -1;
      valorar(m, div, { valor: m.meta.valoracion === v ? 0 : v });
    }
    if (acc === 'ampliar') ampliar(m, div);
  }

  /** Pide la versión extendida de una respuesta corta (Lab Profundo/Investigación) y la deja debajo,
   * en la misma burbuja — la respuesta corta no se toca. */
  async function ampliar(m, div) {
    if (!m.id) return;
    const btn = div.querySelector('[data-acc="ampliar"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Ampliando…'; }
    try {
      const r = await api(`/api/mensajes/${m.id}/ampliar`, { metodo: 'POST', cuerpo: {} });
      m.meta.extendida = r.extendida;
      actualizarMensaje(div, m, true);
      div.querySelector('.extendida')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      aviso(err.message);
      if (btn) { btn.disabled = false; btn.textContent = '⊞ ampliar'; }
    }
  }

  /** 👍/👎 y «la mejor» de una combinación: señales para entrenar tu propio modelo. */
  async function valorar(m, div, cambios) {
    if (!m.id) return;
    try {
      const r = await api(`/api/mensajes/${m.id}/valoracion`, { metodo: 'PATCH', cuerpo: cambios });
      m.meta.valoracion = r.valoracion;
      m.meta.preferido = r.preferido;
      actualizarMensaje(div, m, true);
      if (cambios.valor === -1) aviso('Anotado. Puedes regenerar o editar la pregunta para mejorarla.');
    } catch (err) { aviso(err.message); }
  }

  /** Convierte la burbuja en un editor; al enviar se borra desde esa pregunta y se responde de nuevo. */
  function editarPregunta(div, m) {
    if (est.enviando) { aviso('Espera a que termine la respuesta'); return; }
    if (!m.id) { aviso('Esta pregunta aún se está guardando'); return; }
    if (div.querySelector('.editor-msg')) return;
    const posteriores = est.mensajes.length - est.mensajes.indexOf(m) - 1;
    div.classList.add('editando');
    div.insertAdjacentHTML('beforeend', `<div class="editor-msg">
      <textarea rows="3" aria-label="Editar pregunta"></textarea>
      <p class="tenue">${posteriores > 1 ? `Se reemplazarán las ${posteriores} respuestas y mensajes que siguen.` : 'Se reemplazará la respuesta.'} La versión anterior se guarda para entrenar tu modelo.</p>
      <div class="fila-botones"><button class="btn chico" data-editor="cancelar">Cancelar</button><button class="btn chico primario" data-editor="enviar">Enviar de nuevo</button></div>
    </div>`);
    const ta = div.querySelector('.editor-msg textarea');
    ta.value = m.contenido;
    ta.style.height = Math.min(ta.scrollHeight + 4, window.innerHeight * 0.4) + 'px';
    ta.focus();
    div.querySelector('.editor-msg').addEventListener('click', ev => {
      const op = ev.target.closest('[data-editor]')?.dataset.editor;
      if (!op) return;
      ev.stopPropagation();
      if (op === 'cancelar') { div.querySelector('.editor-msg').remove(); div.classList.remove('editando'); return; }
      const nuevo = ta.value.trim();
      if (!nuevo) return;
      // Quita de la vista esta pregunta y todo lo que sigue; el servidor hace lo mismo.
      const i = est.mensajes.indexOf(m);
      est.mensajes.splice(i);
      let n = div;
      while (n) { const sig = n.nextElementSibling; n.remove(); n = sig; }
      enviar({ editar: m.id, contenido: nuevo });
    });
  }

  function datosExportar(m) {
    const meta = m.meta || {};
    const i = est.mensajes.indexOf(m);
    const pregunta = est.mensajes.slice(0, i < 0 ? est.mensajes.length : i).reverse().find(x => x.rol === 'user')?.contenido;
    const motor = meta.motor ? motorDe(meta.motor) : meta.modo === 'investigar' ? motorDe('lab-ciencia') : null;
    return {
      pregunta, contenido: m.contenido, extendida: meta.extendida, fuentes: meta.fuentes,
      verificacion: meta.verificacion, lab: motor?.nombre || 'laboratorio.ia',
      modelo: prefs.avanzado ? meta.modelo : '',
      enlace: est.conv ? `${location.origin}/?c=${encodeURIComponent(est.conv)}` : '',
      fecha: m.creado ? new Date(m.creado) : new Date(),
    };
  }

  function hojaDescargar(m) {
    abrirHoja('Descargar respuesta', `
      <div class="lista-opciones">
        <button class="btn" data-op="pdf" style="width:100%;text-align:left;margin-bottom:8px">▤ <b>PDF</b> · documento formal con logo, enlace al chat y referencias</button>
        <button class="btn" data-op="md" style="width:100%;text-align:left">≡ <b>Markdown</b> · texto editable (.md) con las referencias</button>
      </div>
      <p class="tenue" style="font-size:12px;margin:10px 0 0">El PDF se crea con el diálogo de impresión: elige «Guardar como PDF».</p>`, cuerpo => {
      cuerpo.addEventListener('click', ev => {
        const op = ev.target.closest('[data-op]')?.dataset.op;
        if (!op) return;
        const d = datosExportar(m);
        cerrarHoja();
        if (op === 'pdf') descargarPdf(d);
        if (op === 'md') descargarTexto(window.exportarRespuesta.nombreArchivo(d.pregunta, 'md'), window.exportarRespuesta.markdown(d), 'text/markdown');
      });
    });
  }

  function descargarPdf(d) {
    const html = window.exportarRespuesta.html(d);
    const nombre = window.exportarRespuesta.nombreArchivo(d.pregunta, 'pdf');
    if (app) {
      if (app.imprimirPdf) { app.imprimirPdf(html, nombre, location.origin + '/'); return; }
      aviso('Actualiza la app de Android para descargar en PDF. Mientras, usa Markdown.', 5000);
      return;
    }
    const marco = document.createElement('iframe');
    marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(marco);
    const tituloPrevio = document.title;
    marco.onload = async () => {
      try { await marco.contentDocument.fonts?.ready; } catch { /* sin API de fuentes */ }
      // Chrome toma el nombre del archivo del título de la página principal.
      document.title = nombre.replace(/\.pdf$/, '');
      marco.contentWindow.focus();
      marco.contentWindow.print();
      setTimeout(() => { document.title = tituloPrevio; marco.remove(); }, 1000);
    };
    marco.srcdoc = html;
  }

  function descargarTexto(nombre, texto, tipo) {
    if (app) {
      if (app.guardarTexto) { app.guardarTexto(nombre, texto, tipo); return; }
      copiar(texto);
      aviso('Esta versión de la app no guarda archivos: se copió al portapapeles.', 5000);
      return;
    }
    const url = URL.createObjectURL(new Blob([texto], { type: `${tipo};charset=utf-8` }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    aviso('Descargado');
  }

  function copiar(texto) {
    if (app?.copiar) { app.copiar(texto); aviso('Copiado'); return; }
    navigator.clipboard?.writeText(texto).then(() => aviso('Copiado'), () => aviso('No se pudo copiar'));
  }

  function guardarImagen(url) {
    const absoluta = new URL(url, location.href).href;
    if (app?.guardarImagen) { app.guardarImagen(absoluta); return; }
    const a = document.createElement('a');
    a.href = absoluta;
    a.download = absoluta.split('/').pop();
    a.click();
  }

  // ── Enviar y recibir (SSE sobre fetch) ───────────────────────────────────
  const texto = $('#texto');
  function ajustarAltura() { texto.style.height = 'auto'; texto.style.height = Math.min(texto.scrollHeight, window.innerHeight * 0.4) + 'px'; }
  texto.addEventListener('input', () => { ajustarAltura(); programarRecomendacion(); });
  texto.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 900px)').matches) { e.preventDefault(); enviar(); }
  });
  $('#form-msg').addEventListener('submit', e => { e.preventDefault(); est.enviando ? est.enviando.abort() : enviar(); });

  // ── Adjuntos: documentos leídos en el navegador (ver adjuntos.js) ─────────
  // Cada adjunto: { id, nombre, tipo, tamano, estado: 'leyendo'|'listo'|'error', progreso, texto, paginas,
  // recortado, archivo (File), url (copia del PDF/imagen en el servidor), subida (Promise) }.
  const adjuntosEstado = [];
  let vistaAdjunto = null; // { id, url } del adjunto que se está previsualizando
  const A = window.adjuntos;
  $('#adjunto').setAttribute('accept', A.ACEPTA);

  $('#adjunto').addEventListener('change', e => {
    const archivos = [...(e.target.files || [])];
    e.target.value = '';
    agregarArchivos(archivos);
  });
  // Arrastrar y soltar archivos sobre el chat.
  document.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', e => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    agregarArchivos([...e.dataTransfer.files]);
  });

  async function agregarArchivos(archivos) {
    const libres = A.MAX_ADJUNTOS - adjuntosEstado.length;
    if (archivos.length > libres) aviso(`Puedes adjuntar hasta ${A.MAX_ADJUNTOS} archivos por mensaje.`, 3500);
    // El límite de texto se reparte entre los documentos que van en el mismo mensaje.
    const porDoc = Math.floor(A.MAX_TEXTO / Math.max(1, Math.min(archivos.length, libres) + adjuntosEstado.filter(a => a.texto).length));
    await Promise.all(archivos.slice(0, Math.max(0, libres)).map(f => leerUno(f, Math.max(8000, porDoc))));
  }

  async function leerUno(f, maxTexto) {
    const a = { id: Math.random().toString(36).slice(2), nombre: f.name, tipo: A.tipoDe(f), tamano: f.size, estado: 'leyendo', progreso: '' };
    adjuntosEstado.push(a);
    pintarAdjuntos();
    try {
      Object.assign(a, await A.leerArchivo(f, { maxTexto, avance: t => { a.progreso = t; pintarAdjuntos(); } }), { id: a.id, estado: 'listo', progreso: '' });
      // Copia del original para verlo luego en el chat (solo PDF e imágenes; si falla, no pasa nada).
      if (a.tipo === 'pdf' || a.tipo === 'imagen') a.subida = subirOriginal(a);
      if (a.recortado) aviso(`«${a.nombre}» es largo: se leyó solo el principio${a.paginasLeidas ? ` (hasta la página ${a.paginasLeidas})` : ''}.`, 5000);
    } catch (err) {
      a.estado = 'error';
      a.error = err instanceof A.ErrorAdjunto ? err.message : `No se pudo leer «${f.name}»: ${err.message}`;
    }
    pintarAdjuntos();
  }

  async function subirOriginal(a) {
    try {
      const r = await fetch('/api/archivo/guardar', {
        method: 'POST', credentials: 'same-origin', body: a.archivo,
        headers: { 'Content-Type': a.archivo.type || (a.tipo === 'pdf' ? 'application/pdf' : 'application/octet-stream'), 'X-Nombre': encodeURIComponent(a.nombre) },
      });
      if (r.ok) a.url = (await r.json()).url;
    } catch { /* sin copia: el documento se analiza igual */ }
  }

  function quitarAdjunto(id) {
    const i = adjuntosEstado.findIndex(a => a.id === id);
    if (i >= 0) adjuntosEstado.splice(i, 1);
    if (vistaAdjunto?.id === id) cerrarVista();
    pintarAdjuntos();
  }

  function cerrarVista() {
    if (vistaAdjunto) URL.revokeObjectURL(vistaAdjunto.url);
    vistaAdjunto = null;
    pintarVisorAdjunto();
  }

  function detalleAdjunto(a) {
    if (a.estado === 'leyendo') return `leyendo${a.progreso ? ` ${a.progreso}` : ''}…`;
    if (a.estado === 'error') return a.error;
    const partes = [a.paginas ? `${a.paginas} págs.` : '', A.tamanoLegible(a.tamano)];
    if (a.tipo === 'imagen') partes.push('la IA aún no ve imágenes: solo se guarda');
    else if (a.recortado) partes.push(`leído hasta ${a.paginasLeidas ? `la pág. ${a.paginasLeidas}` : 'una parte'}`);
    else if (a.texto) partes.push(a.texto.length < 1000 ? `${a.texto.length} caracteres` : `${Math.round(a.texto.length / 1000)} mil caracteres`);
    return partes.filter(Boolean).join(' · ');
  }

  const ICONO_ADJ = { pdf: '📄', docx: '📝', odt: '📝', texto: '🗒️', imagen: '🖼️' };
  function pintarAdjuntos() {
    const lista = $('#adjuntos-lista');
    lista.hidden = !adjuntosEstado.length;
    lista.innerHTML = adjuntosEstado.map(a => `
      <div class="adjunto-ficha ${a.estado}" data-id="${a.id}">
        <button type="button" class="adjunto-nombre" data-op="ver-adjunto" title="${a.tipo === 'pdf' || a.tipo === 'imagen' ? 'Ver' : esc(a.nombre)}">
          <span aria-hidden="true">${a.estado === 'error' ? '⚠️' : ICONO_ADJ[a.tipo] || '📎'}</span>
          <span class="adjunto-texto"><b>${esc(a.nombre)}</b><small>${esc(detalleAdjunto(a))}</small></span>
        </button>
        <button type="button" class="adjunto-quitar" data-op="quitar-adjunto" aria-label="Quitar ${esc(a.nombre)}">✕</button>
      </div>`).join('');
    const hayDocs = adjuntosEstado.some(a => a.estado === 'listo' && a.texto);
    const acc = $('#acciones-doc');
    acc.hidden = !hayDocs;
    acc.innerHTML = hayDocs ? A.ACCIONES.map(x => `<button type="button" class="chip" data-doc-accion="${x.id}">${esc(x.etiqueta)}</button>`).join('') : '';
  }

  $('#adjuntos-lista').addEventListener('click', e => {
    const ficha = e.target.closest('.adjunto-ficha');
    if (!ficha) return;
    const a = adjuntosEstado.find(x => x.id === ficha.dataset.id);
    if (!a) return;
    if (e.target.closest('[data-op="quitar-adjunto"]')) return quitarAdjunto(a.id);
    if (a.estado === 'error') return aviso(a.error, 5000);
    if (!a.archivo || (a.tipo !== 'pdf' && a.tipo !== 'imagen')) return;
    if (vistaAdjunto?.id === a.id) return cerrarVista();
    if (vistaAdjunto) URL.revokeObjectURL(vistaAdjunto.url);
    vistaAdjunto = { id: a.id, url: URL.createObjectURL(a.archivo), tipo: a.tipo, nombre: a.nombre };
    pintarVisorAdjunto();
  });

  $('#acciones-doc').addEventListener('click', e => {
    const id = e.target.closest('[data-doc-accion]')?.dataset.docAccion;
    const x = A.ACCIONES.find(y => y.id === id);
    if (!x) return;
    if (x.motor && prefs.motor !== x.motor) { ponerMotor(x.motor); aviso('Cambié a Lab Investigación para buscar en las bases científicas.', 3500); }
    texto.value = x.prompt;
    ajustarAltura();
    enviar();
  });

  // Visor del adjunto antes de enviarlo: PDF/imagen con el visor nativo del navegador.
  function pintarVisorAdjunto() {
    const cont = $('#visor-adjunto');
    if (!cont) return;
    if (!vistaAdjunto) { cont.hidden = true; cont.innerHTML = ''; return; }
    cont.hidden = false;
    cont.innerHTML = vistaAdjunto.tipo === 'pdf'
      ? `<iframe src="${vistaAdjunto.url}" title="${esc(vistaAdjunto.nombre)}"></iframe>`
      : `<img src="${vistaAdjunto.url}" alt="${esc(vistaAdjunto.nombre)}">`;
  }

  /** Adjuntos listos para este mensaje (espera las copias que se están subiendo, máx. 20 s). */
  async function tomarAdjuntos() {
    const listos = adjuntosEstado.filter(a => a.estado === 'listo');
    await Promise.race([Promise.all(listos.map(a => a.subida).filter(Boolean)), new Promise(r => setTimeout(r, 20000))]);
    const enviados = listos.map(A.paraEnviar);
    adjuntosEstado.length = 0;
    cerrarVista();
    pintarAdjuntos();
    return enviados;
  }

  function botonEnviar(detener) {
    const b = $('#enviar');
    b.classList.toggle('detener', detener);
    b.setAttribute('aria-label', detener ? 'Detener' : 'Enviar');
    b.innerHTML = detener
      ? '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  async function enviar({ regenerar = false, editar = null, contenido: editado = null } = {}) {
    let contenido = editado ?? texto.value.trim();
    if (est.enviando) return;
    if (!regenerar && !editar && adjuntosEstado.some(a => a.estado === 'leyendo')) { aviso('Espera a que termine de leer los documentos.', 3000); return; }
    const hayDocs = !regenerar && !editar && adjuntosEstado.some(a => a.estado === 'listo');
    // Solo documentos, sin pregunta: se resumen.
    if (!contenido && hayDocs) contenido = A.ACCIONES[0].prompt;
    if (!regenerar && !contenido) return;
    est.enviando = { abort() {} }; // reserva mientras se terminan de subir las copias
    let archivos = [];
    try { if (hayDocs) archivos = await tomarAdjuntos(); } finally { est.enviando = null; }
    const cont = $('#mensajes');
    if (!est.mensajes.length) cont.innerHTML = '';

    if (regenerar) {
      const ultimo = est.mensajes[est.mensajes.length - 1];
      if (ultimo?.rol === 'assistant') { est.mensajes.pop(); cont.lastElementChild?.remove(); }
    } else {
      var mu = { rol: 'user', contenido, meta: editar ? { edicion: {} } : {} };
      if (archivos.length) mu.meta.adjuntos = archivos.map(({ texto: _t, ...ficha }) => ficha);
      est.mensajes.push(mu);
      cont.appendChild(nodoMensaje(mu));
      if (!editar) { texto.value = ''; ajustarAltura(); }
      $('#recomendacion').hidden = true;
    }

    const ma = { rol: 'assistant', contenido: '', meta: { modo: prefs.modo, skill: prefs.skill } };
    est.mensajes.push(ma);
    const nodo = nodoMensaje(ma);
    nodo.querySelector('.acciones-msg').hidden = true;
    cont.appendChild(nodo);
    const estado = nodo.querySelector('.estado');
    const ponerEstado = t => { estado.hidden = !t; nodo.querySelector('.estado-texto').textContent = t || ''; };
    ponerEstado('Conectando…');
    seguir(true);

    const ctl = new AbortController();
    est.enviando = ctl;
    botonEnviar(true);
    let pendiente = false;
    let verificarLuego = null;
    const repintar = () => {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(() => { pendiente = false; actualizarMensaje(nodo, ma, false); seguir(); });
    };

    try {
      const cuerpo = {
        conversacion: est.conv, texto: contenido, regenerar, editar: editar || undefined,
        motor: prefs.motor, modo: prefs.modo, skill: prefs.skill,
        modelo: prefs.avanzado ? prefs.modeloTexto : 'auto',
        combinar: prefs.avanzado && prefs.combinar?.activa && prefs.combinar.modelos.length >= 2
          ? { modelos: prefs.combinar.modelos, integrador: prefs.combinar.integrador, mostrar: prefs.combinar.mostrar } : undefined,
        fuentes: prefs.modo === 'investigar' ? fuentesActivas() : undefined,
        leer: prefs.modo === 'investigar' && prefs.leer != null ? prefs.leer : undefined,
        verificacion: prefs.modo === 'investigar' && prefs.verificacion ? prefs.verificacion : undefined,
      };
      // Documentos de ESTE mensaje (texto extraído en el navegador + copia para verlos luego).
      // El servidor los guarda con el mensaje y el modelo los sigue viendo en las preguntas siguientes.
      if (archivos.length) cuerpo.archivos = archivos;
      cobrarEnPantalla(prefs.motor, cuerpo.combinar?.modelos?.length || 1);
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal: ctl.signal,
        body: JSON.stringify(cuerpo),
      });
      if (res.status === 401) { mostrarAcceso(); return; }
      if (res.status === 402) { // créditos agotados
        const d = await res.json().catch(() => ({}));
        refrescarPlan();
        hojaPlanes(d.error);
        throw new Error(d.error || 'Llegaste al límite de tu plan');
      }
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `Error ${res.status}`);
      }
      const lector = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let corte;
        while ((corte = buf.indexOf('\n\n')) >= 0) {
          const bloque = buf.slice(0, corte);
          buf = buf.slice(corte + 2);
          const ev = bloque.match(/^event: (.+)$/m)?.[1];
          const dato = bloque.match(/^data: (.*)$/m)?.[1];
          if (!ev || dato == null) continue;
          const d = JSON.parse(dato);
          if (ev === 'inicio') {
            if (!est.conv) { est.conv = d.conversacion; cargarConversaciones(); }
            if (d.mensajeUsuario && mu) { mu.id = d.mensajeUsuario; cont.querySelectorAll('.msg.user:not([data-id]), .msg.user[data-id=""]').forEach(n => { n.dataset.id = d.mensajeUsuario; }); }
          } else if (ev === 'estado') {
            ponerEstado(d.texto);
          } else if (ev === 'fuentes') {
            ma.meta.fuentes = d.fuentes; ma.meta.fallos = d.fallos;
            ponerEstado(d.fuentes.length ? `${d.fuentes.length} resultados · redactando…` : 'Sin resultados · respondiendo…');
            repintar();
          } else if (ev === 'razonamiento') {
            ma.meta.razonamiento = (ma.meta.razonamiento || '') + d.t;
            // El estado con la cola en vivo del razonamiento lo manda el servidor (evento 'estado'),
            // throttled; aquí solo repintamos el panel para que se vea crecer el texto completo.
            repintar();
          } else if (ev === 'texto') {
            if (!ma.contenido) ponerEstado('');
            ma.contenido += d.t;
            repintar();
          } else if (ev === 'fin') {
            ma.id = d.id;
            Object.assign(ma.meta, d);
            nodo.dataset.id = d.id;
          } else if (ev === 'combinacion') {
            ma.meta.combinacion = { respuestas: d.modelos.map(m => ({ modelo: m, texto: '', escribiendo: true })), mostrar: d.mostrar };
            repintar();
          } else if (ev === 'parcial') {
            const rr = ma.meta.combinacion?.respuestas[d.i];
            if (rr) { rr.texto += d.t; repintar(); }
          } else if (ev === 'parcial_fin') {
            const rr = ma.meta.combinacion?.respuestas[d.i];
            if (rr) { rr.escribiendo = false; rr.modelo = d.modelo; if (d.error) rr.error = d.error; repintar(); }
          } else if (ev === 'verificar') {
            verificarLuego = d;
          } else if (ev === 'verificacion') {
            ma.meta.verificacion = d.verificacion;
            ponerEstado('');
          } else if (ev === 'error') {
            ma.error = d.mensaje;
          }
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') ma.error = err.message === 'Failed to fetch' ? 'Se perdió la conexión con laboratorio.ia.' : err.message;
      else if (!ma.contenido) ma.error = 'Detenido.';
    } finally {
      est.enviando = null;
      avisarFin(ma, contenido);
      botonEnviar(false);
      ponerEstado('');
      if (!ma.meta.imagenes) nodo.querySelector('.imagenes').innerHTML = '';
      actualizarMensaje(nodo, ma, true);
      seguir();
      cargarConversaciones();
      // En la nube la verificación va en otra petición (límite de subpeticiones de Cloudflare).
      if (verificarLuego && ma.id) {
        ponerEstado(verificarLuego.completa ? 'Verificando citas, enlaces y afirmaciones…' : 'Verificando citas y enlaces…');
        try {
          const { verificacion } = await api(`/api/mensajes/${ma.id}/verificar`, { metodo: 'POST', cuerpo: { completa: verificarLuego.completa } });
          ma.meta.verificacion = verificacion;
        } catch (err) { ma.meta.verificacion = { error: err.message }; }
        ponerEstado('');
        actualizarMensaje(nodo, ma, true);
      }
    }
  }

  // Aviso del sistema cuando termina una respuesta y la app no está a la vista.
  function avisarFin(m, pregunta) {
    if (!document.hidden || !app?.notificar) return;
    const sk = est.skills.find(s => s.id === m.meta.skill);
    const titulo = m.error ? 'laboratorio.ia · error' : m.meta.imagenes ? 'laboratorio.ia · imagen lista' : m.meta.fuentes ? `laboratorio.ia · investigación lista (${m.meta.fuentes.length} fuentes)` : `laboratorio.ia · ${sk ? sk.nombre : 'respuesta lista'}`;
    const plano = (m.error || m.contenido || m.meta.prompt || pregunta || '').replace(/[#*_`>|[\]]/g, '').replace(/\s+/g, ' ').trim();
    app.notificar(titulo, plano.slice(0, 240) || 'Toca para verla');
  }

  let pegado = true;
  $('#mensajes').addEventListener('scroll', () => {
    const c = $('#mensajes');
    pegado = c.scrollHeight - c.scrollTop - c.clientHeight < 80;
  });
  function seguir(forzar) {
    const c = $('#mensajes');
    if (forzar || pegado) c.scrollTop = c.scrollHeight;
  }

  // ── Hoja inferior ────────────────────────────────────────────────────────
  function abrirHoja(titulo, html, alAbrir, completa, atras = null) {
    $('#hoja-titulo').textContent = titulo;
    $('#hoja-cuerpo').innerHTML = html;
    $('#hoja').classList.toggle('completa', Boolean(completa));
    $('#hoja').hidden = false;
    $('#hoja-velo').hidden = false;
    const btnAtras = $('#hoja-btn-atras');
    btnAtras.hidden = !atras;
    btnAtras.onclick = atras || null;
    const btnInicio = $('#hoja-btn-inicio');
    if (btnInicio) btnInicio.hidden = !atras; // ⌂ solo visible cuando hay navegación anidada
    // Se reemplaza el cuerpo para soltar los oyentes de la hoja anterior.
    const viejo = $('#hoja-cuerpo');
    const nuevo = viejo.cloneNode(true);
    viejo.replaceWith(nuevo);
    alAbrir?.(nuevo);
  }
  function cerrarHoja() { $('#hoja').hidden = true; $('#hoja-velo').hidden = true; $('#hoja-btn-atras').hidden = true; const bi = $('#hoja-btn-inicio'); if (bi) bi.hidden = true; }
  $('#hoja-velo').addEventListener('click', cerrarHoja);

  // ── Recuperar contraseña ─────────────────────────────────────────────────
  // ── Planes y suscripción ─────────────────────────────────────────────────
  const NOMBRE_PLAN = { free: 'Gratis', semilla: 'Semilla', laboratorio: 'Laboratorio', instituto: 'Instituto', clave_propia: 'Con tu clave', admin: 'Administrador', total: 'Acceso total' };

  function filaUso(u, etiqueta) {
    if (!u) return '';
    if (!u.limite) return `<p style="margin:6px 0;font-size:13px">${etiqueta}: <b>${u.usados}</b> <span class="tenue">· sin límite</span></p>`;
    const pct = Math.min(100, Math.round((u.usados / u.limite) * 100));
    const color = pct >= 90 ? 'var(--rojo)' : pct >= 70 ? 'orange' : 'var(--verde)';
    return `<p style="margin:8px 0 3px;font-size:13px">${etiqueta}: <b>${u.limite - u.usados}</b> de ${u.limite} <span class="tenue">restantes</span></p>
      <div style="height:6px;border-radius:4px;background:var(--linea2);overflow:hidden"><div style="height:100%;width:${pct}%;background:${color}"></div></div>`;
  }

  /** Créditos de hoy + cuánto cuesta cada tipo de lab. */
  function panelCreditos(u) {
    if (!u) return '';
    const c = u.costes || { 'lab-rapido': 1, 'lab-profundo': 3, 'lab-ciencia': 6 };
    return `${u.dia?.limite ? filaUso(u.dia, 'Créditos de hoy') : `<p style="margin:6px 0;font-size:13px">Créditos: <span class="tenue">sin límite</span></p>`}
      <p class="tenue" style="font-size:12px;margin:10px 0 0">Cuesta ${c['lab-rapido']} crédito con ⚡ Rápido, ${c['lab-profundo']} con ∑ Profundo y ${c['lab-ciencia']} con ⌕ Investigación. Se renuevan cada día a medianoche y no se acumulan.${u.mes ? ` Este mes llevas ${u.mes.usados} gastados.` : ''}</p>`;
  }

  /** Columna de conversaciones plegable (en escritorio; en móvil ya es un cajón). */
  function aplicarLateral() {
    $('#app')?.classList.toggle('plegada', Boolean(prefs.lateralPlegada));
    const b = $('#btn-desplegar');
    if (b) b.hidden = !prefs.lateralPlegada;
  }

  function plegarLateral() {
    prefs.lateralPlegada = !prefs.lateralPlegada;
    guardarPrefs();
    aplicarLateral();
  }

  /** Resumen de lab y créditos al pie del lateral. Se puede minimizar. */
  function pintarPiePlan() {
    const caja = $('#pie-plan');
    if (!caja) return;
    const u = est.uso;
    if (!est.estadoServidor?.nube || !u) { caja.hidden = true; return; }
    caja.hidden = false;
    caja.classList.toggle('minimizada', Boolean(prefs.pieMin));
    const ilimitado = !u.dia?.limite;
    const barra = x => {
      const pct = Math.min(100, Math.round((x.usados / x.limite) * 100));
      const color = pct >= 90 ? 'var(--rojo)' : pct >= 70 ? 'orange' : 'var(--verde)';
      return `<div class="pp-barra"><i style="width:${pct}%;background:${color}"></i></div>`;
    };
    const nombre = NOMBRE_PLAN[est.plan] || est.plan;
    // Además de la clase, se oculta con [hidden]: así no depende solo del CSS.
    caja.innerHTML = `<button class="pp-cab" data-op="pp-toggle" aria-expanded="${!prefs.pieMin}" title="${prefs.pieMin ? 'Mostrar' : 'Ocultar'} tus créditos">
        <span class="pp-nombre">${esc(nombre)}</span>
        ${ilimitado ? '<span class="tenue">sin límite</span>'
          : `<span class="tenue">${u.dia.limite - u.dia.usados} hoy</span>`}
        <span class="pp-chevron">▾</span>
      </button>
      <div class="pp-cuerpo"${prefs.pieMin ? ' hidden' : ''}>
        ${ilimitado ? `
          <div class="pp-fila"><span>Gastados hoy</span><span><b>${u.dia?.usados || 0}</b> créditos</span></div>
          <div class="pp-fila"><span>Este mes</span><span><b>${u.mes?.usados || 0}</b> créditos</span></div>
          <p class="pp-nota">Tu cuenta no tiene cuota.<br>⚡ 1 · ∑ 3 · ⌕ 6 créditos.</p>
          <button class="btn chico" data-op="pp-subir">Ver tipos de lab</button>` : `
          <div class="pp-fila"><span>Créditos de hoy</span><span><b>${u.dia.limite - u.dia.usados}</b> de ${u.dia.limite}</span></div>
          ${barra(u.dia)}
          <p class="pp-nota">Se renuevan cada día a medianoche; no se acumulan.<br>⚡ 1 · ∑ 3 · ⌕ 6 créditos.<br><span class="tenue">Este mes: ${u.mes?.usados || 0} gastados.</span></p>
          <button class="btn chico primario" data-op="pp-subir">Subir de lab</button>`}
      </div>`;
  }

  $('#pie-plan')?.addEventListener('click', e => {
    if (e.target.closest('[data-op="pp-subir"]')) { hojaPlanes(); return; }
    if (e.target.closest('[data-op="pp-toggle"]')) {
      prefs.pieMin = !prefs.pieMin;
      guardarPrefs();
      pintarPiePlan();
    }
  });

  /** Descuenta en la interfaz lo que acaba de costar un envío, sin ir al servidor. */
  function cobrarEnPantalla(motorId, modelos = 1) {
    const u = est.uso;
    if (!u?.dia?.limite) return;
    const coste = ({ 'lab-rapido': 1, 'lab-profundo': 3, 'lab-ciencia': 6 }[motorId] || 1) * Math.max(1, modelos);
    u.dia.usados = Math.min(u.dia.limite, u.dia.usados + coste);
    if (u.mes) u.mes.usados += coste;
    pintarPiePlan();
  }

  /** Vuelve a leer plan y uso del servidor (al arrancar y tras pagar). */
  async function refrescarPlan() {
    try {
      const d = await api('/api/planes');
      est.plan = d.plan;
      est.uso = d.uso;
      est.planEstado = d.planEstado;
      pintarPiePlan();
    } catch { /* sin sesión */ }
  }

  /** Ventana de planes. «motivo» se muestra arriba cuando se abre por haber llegado al límite. */
  async function hojaPlanes(motivo, atras = null) {
    abrirHoja('Tipo de lab', '<p class="tenue">Cargando…</p>', null, true, atras);
    let d;
    try { d = await api('/api/planes'); } catch (e) { abrirHoja('Tipo de lab', `<p class="error">${esc(e.message)}</p>`, null, true, atras); return; }
    est.plan = d.plan;
    est.uso = d.uso;
    pintarPiePlan();
    const moneda = localStorage.getItem('cardon-lab:moneda') === 'MXN' ? 'MXN' : 'USD';
    const precio = (pl, mon) => (mon === 'MXN' ? pl.mxn : pl.usd);
    const tarjeta = pl => {
      const actual = pl.id === d.plan;
      return `<div class="panel" style="border:1px solid ${actual ? 'var(--rojo)' : 'var(--linea2)'};margin:10px 0">
        <h4 style="margin:0 0 2px">${esc(pl.nombre)}${actual ? ' <span class="tenue" style="font-size:12px">· tu plan</span>' : ''}</h4>
        <p style="margin:0 0 8px;font-size:20px;font-weight:600">${pl.usd === 0 ? 'Gratis' : `<span data-precio="${pl.id}">${precio(pl, moneda)}</span> <span class="tenue" style="font-size:13px"><span data-moneda-txt>${moneda}</span>/mes</span>`}</p>
        ${pl.diarios ? `<p class="tenue" style="font-size:12px;margin:0 0 6px">${pl.diarios} créditos al día · ${pl.diarios} preguntas rápidas o ${Math.floor(pl.diarios / 6)} investigaciones cada día</p>` : ''}
        <ul style="margin:0 0 10px;padding-left:18px;font-size:13px;line-height:1.6">${pl.ventajas.map(v => `<li>${esc(v)}</li>`).join('')}</ul>
        ${pl.usd === 0 || actual ? '' : `<button class="btn chico primario" data-plan="${pl.id}" style="width:100%">Elegir ${esc(pl.nombre)}</button>`}
      </div>`;
    };
    const html = `<div class="panel">
        ${motivo ? `<p style="margin:0 0 10px;color:var(--rojo);font-size:14px">${esc(motivo)}</p>` : ''}
        <h3>Tu lab: ${esc(NOMBRE_PLAN[d.plan] || d.plan)}</h3>
        ${panelCreditos(d.uso)}
      </div>
      <div style="display:flex;gap:8px;justify-content:center;margin:12px 0">
        <select id="plan-moneda" style="padding:9px 10px;border-radius:10px;border:1px solid var(--linea2);background:var(--sup);font-size:14px">
          <option value="USD"${moneda === 'USD' ? ' selected' : ''}>USD $</option>
          <option value="MXN"${moneda === 'MXN' ? ' selected' : ''}>MXN $</option>
        </select>
      </div>
      ${d.planes.map(tarjeta).join('')}
      ${d.pagos ? '' : '<p class="error" style="font-size:13px">Los pagos no están configurados en este laboratorio.</p>'}
      <div class="panel">
        <h4 style="margin:0 0 6px">¿Tienes un código?</h4>
        <p class="tenue" style="font-size:12px;margin:0 0 8px">Si te dieron un código de acceso, canjéalo aquí: sustituye tu tipo de lab sin pagar.</p>
        <div class="clave-api"><input type="text" id="codigo-acceso" placeholder="LABIA-XXXX-XXXX" autocapitalize="characters" spellcheck="false" style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font:14px var(--mono);text-transform:uppercase"></div>
        <div class="fila-botones" style="margin-top:8px"><button class="btn chico primario" data-op="canjear-codigo">Canjear código</button></div>
        <p id="codigo-estado" class="tenue" style="font-size:12px;margin:6px 0 0"></p>
      </div>
      <div class="panel">
        <p class="tenue" style="font-size:12px;margin:0">Cobro mensual seguro con Stripe. Cancela cuando quieras; conservas el plan hasta el final del periodo pagado. Sin reembolsos por periodos ya cobrados.</p>
        ${d.planEstado === 'activa' || d.planEstado === 'cancelada' || d.planEstado === 'pago_fallido'
          ? '<div class="fila-botones" style="margin-top:10px"><button class="btn chico" data-op="portal-pago">Gestionar o cancelar</button></div>' : ''}
        <p class="firma" style="margin-top:12px">ResearchLab AI</p>
      </div>`;
    abrirHoja('Tipo de lab', html, cuerpo => {
      cuerpo.addEventListener('change', ev => {
        if (ev.target.id !== 'plan-moneda') return;
        const mon = ev.target.value;
        try { localStorage.setItem('cardon-lab:moneda', mon); } catch { /* sin almacenamiento */ }
        cuerpo.querySelectorAll('[data-precio]').forEach(el => {
          const pl = d.planes.find(x => x.id === el.dataset.precio);
          if (pl) el.textContent = precio(pl, mon);
        });
        cuerpo.querySelectorAll('[data-moneda-txt]').forEach(el => { el.textContent = mon; });
      });
      cuerpo.addEventListener('click', async ev => {
        if (ev.target.closest('[data-op="canjear-codigo"]')) {
          const campo = cuerpo.querySelector('#codigo-acceso');
          const estado = cuerpo.querySelector('#codigo-estado');
          const b = ev.target.closest('button');
          const codigo = campo.value.trim().toUpperCase();
          if (!codigo) { estado.style.color = 'var(--rojo)'; estado.textContent = 'Escribe el código'; return; }
          b.disabled = true;
          estado.style.color = '';
          estado.textContent = 'Comprobando…';
          try {
            const r = await api('/api/codigo', { metodo: 'POST', cuerpo: { codigo } });
            est.plan = r.plan;
            est.uso = r.uso;
            pintarPiePlan();
            aviso(`Código aplicado: ${r.nombre}`, 3500);
            hojaPlanes();
          } catch (e) {
            estado.style.color = 'var(--rojo)';
            estado.textContent = e.message;
            b.disabled = false;
          }
          return;
        }
        if (ev.target.closest('[data-op="portal-pago"]')) {
          const b = ev.target.closest('button');
          b.disabled = true;
          try {
            const r = await api('/api/suscripcion/portal', { metodo: 'POST' });
            location.href = r.url;
          } catch (e) { aviso(e.message, 4000); b.disabled = false; }
          return;
        }
        const boton = ev.target.closest('[data-plan]');
        if (!boton) return;
        const mon = cuerpo.querySelector('#plan-moneda')?.value || 'USD';
        const previo = boton.textContent;
        boton.disabled = true;
        boton.textContent = 'Abriendo pago…';
        try {
          const r = await api('/api/suscripcion/checkout', { metodo: 'POST', cuerpo: { plan: boton.dataset.plan, moneda: mon } });
          if (r.url) { location.href = r.url; return; }
          aviso('No se pudo abrir el pago');
        } catch (e) { aviso(e.message, 4000); }
        boton.disabled = false;
        boton.textContent = previo;
      });
    }, true, atras);
  }

  function hojaRecuperarPass() {
    const html = `<div class="panel">
      <h3>Recuperar contraseña</h3>
      <p class="tenue" style="font-size:13px;margin:0 0 12px">Escribe tu email y te enviaremos un enlace para restablecer la contraseña.</p>
      <label class="campo"><span>Email</span><input id="recuperar-email" type="email" autocomplete="username" placeholder="tu@email.com" required></label>
      <p id="recuperar-error" class="error" style="font-size:12px;min-height:18px"></p>
      <div class="fila-botones" style="margin-top:12px">
        <button class="btn chico primario" data-op="enviar-recuperar">Enviar enlace</button>
        <button class="btn chico" data-op="cerrar-hoja">Cancelar</button>
      </div>
    </div>`;
    abrirHoja('Recuperar contraseña', html, cuerpo => {
      cuerpo.addEventListener('click', async ev => {
        const op = ev.target.closest('[data-op]')?.dataset.op;
        if (op === 'cerrar-hoja') { cerrarHoja(); return; }
        if (op === 'enviar-recuperar') {
          const email = cuerpo.querySelector('#recuperar-email').value.trim();
          const errorEl = cuerpo.querySelector('#recuperar-error');
          if (!email || !email.includes('@')) { errorEl.textContent = 'Email inválido'; return; }
          errorEl.textContent = '';
          ev.target.disabled = true;
          ev.target.textContent = 'Enviando...';
          try {
            await api('/api/cuenta/recuperar', { metodo: 'POST', cuerpo: { email } });
            errorEl.style.color = 'var(--verde)';
            errorEl.textContent = 'Si el email existe, recibirás un enlace en unos minutos.';
            ev.target.textContent = 'Enviado';
            setTimeout(() => cerrarHoja(), 3000);
          } catch (err) {
            errorEl.style.color = 'var(--rojo)';
            errorEl.textContent = err.message;
            ev.target.disabled = false;
            ev.target.textContent = 'Enviar enlace';
          }
        }
      });
    });
  }

  function hojaSkills() {
    const porCat = {};
    for (const s of est.skills) (porCat[s.categoria] ||= []).push(s);
    let html = '';
    for (const [cat, lista] of Object.entries(porCat)) {
      html += `<div class="cat-skill">${esc(cat)}</div>`;
      html += lista.map(s => `<button class="opcion${s.id === prefs.skill ? ' activa' : ''}" data-skill="${s.id}">
        <span class="ic">${esc(s.icono)}</span>
        <span class="txt"><span class="nm">${esc(s.nombre)}</span><span class="ds">${esc(s.descripcion)}</span></span>
        ${s.modo !== 'chat' ? `<span class="tag-modo ${s.modo}">${MODOS[s.modo]}</span>` : ''}</button>`).join('');
    }
    if (!est.demo) html += '<div class="fila-botones"><button class="btn" data-op="gestionar">◇ Gestionar skills</button><button class="btn" data-op="nueva">＋ Nueva skill</button></div>';
    abrirHoja('Skills', html, cuerpo => cuerpo.addEventListener('click', e => {
      const s = e.target.closest('[data-skill]');
      if (s) { aplicarSkill(s.dataset.skill); cerrarHoja(); return; }
      const op = e.target.closest('[data-op]')?.dataset.op;
      if (op === 'gestionar') gestorSkills();
      if (op === 'nueva') editorSkill();
    }), true);
  }

  function gestorSkills() {
    const html = est.skills.map(s => `<button class="opcion" data-ver="${s.id}">
      <span class="ic">${esc(s.icono)}</span>
      <span class="txt"><span class="nm">${esc(s.nombre)}${s.propia ? ' <small class="tenue">· tuya</small>' : ''}</span><span class="ds">${esc(s.categoria)} · ${MODOS[s.modo]}${s.fuentes.length ? ' · ' + s.fuentes.length + ' fuentes' : ''}</span></span></button>`).join('')
      + '<div class="fila-botones"><button class="btn primario" data-op="nueva">＋ Nueva skill</button></div>';
    abrirHoja(`Skills · ${est.skills.length}`, html, cuerpo => cuerpo.addEventListener('click', e => {
      const v = e.target.closest('[data-ver]');
      if (v) verSkill(v.dataset.ver);
      if (e.target.closest('[data-op="nueva"]')) editorSkill();
    }), true);
  }

  function verSkill(id) {
    const s = est.skills.find(x => x.id === id);
    const fuentes = s.fuentes.map(f => est.fuentes.find(x => x.id === f)?.nombre || f).join(', ');
    abrirHoja(s.nombre, `
      <p style="font-size:40px;margin:4px 0">${esc(s.icono)}</p>
      <p>${esc(s.descripcion)}</p>
      <p class="tenue" style="font-size:13px">${esc(s.categoria)} · modo ${MODOS[s.modo]}${fuentes ? ' · ' + esc(fuentes) : ''}${s.referencias?.length ? ' · ' + s.referencias.length + ' referencias' : ''}</p>
      <div class="instrucciones-skill">${esc(s.instrucciones)}</div>
      <div class="fila-botones">
        <button class="btn primario" data-op="usar">Usar</button>
        <button class="btn" data-op="editar">${s.propia ? 'Editar' : 'Duplicar y editar'}</button>
        ${s.propia ? '<button class="btn" data-op="borrar" style="color:var(--rojo)">Borrar</button>' : ''}
      </div>`, cuerpo => cuerpo.addEventListener('click', async e => {
      const op = e.target.closest('[data-op]')?.dataset.op;
      if (op === 'usar') { aplicarSkill(s.id); cerrarHoja(); }
      if (op === 'editar') editorSkill(s.propia ? s : { ...s, id: '', nombre: `${s.nombre} (mía)` });
      if (op === 'borrar' && confirm(`¿Borrar la skill «${s.nombre}»?`)) {
        await api(`/api/skills/${s.id}`, { metodo: 'DELETE' });
        est.skills = await api('/api/skills');
        if (prefs.skill === s.id) aplicarSkill(est.skills[0].id);
        gestorSkills();
      }
    }), true);
  }

  function editorSkill(base = {}) {
    const marcadas = new Set(base.fuentes || []);
    const html = `
      <div class="panel">
        <h3>Crear con IA</h3>
        <p class="tenue" style="font-size:13px;margin:0 0 8px">Describe qué quieres que haga y la IA rellena el formulario.</p>
        <textarea id="sk-idea" rows="3" style="width:100%;padding:10px 12px;border-radius:12px;border:1px solid var(--linea2);background:var(--sup)" placeholder="Ej.: un experto en microbiología de suelos que busque en PubMed y Europe PMC"></textarea>
        <div class="fila-botones"><button class="btn rojo chico" data-op="generar">✦ Generar</button></div>
      </div>
      <div class="dos">
        <label class="campo"><span>Nombre</span><input id="sk-nombre" value="${esc(base.nombre || '')}" required></label>
        <label class="campo"><span>Icono</span><input id="sk-icono" value="${esc(base.icono || '◇')}" maxlength="4"></label>
      </div>
      <label class="campo"><span>Descripción</span><input id="sk-desc" value="${esc(base.descripcion || '')}" placeholder="Cuándo usarla"></label>
      <div class="dos">
        <label class="campo"><span>Modo</span><select id="sk-modo">${Object.entries(MODOS).map(([k, v]) => `<option value="${k}"${(base.modo || 'chat') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="campo"><span>Categoría</span><input id="sk-cat" value="${esc(base.categoria && !base.propia && base.id ? base.categoria : base.categoria || 'Mis skills')}"></label>
      </div>
      <div class="campo"><span>Fuentes (modo investigar)</span>
        <div>${est.fuentes.map(f => `<label class="casilla"><input type="checkbox" value="${f.id}"${marcadas.has(f.id) ? ' checked' : ''}><span>${esc(f.nombre)}<small>${esc(f.area)}</small></span></label>`).join('')}</div>
      </div>
      <label class="campo"><span>Instrucciones (Markdown)</span><textarea id="sk-inst" placeholder="Rol, proceso, formato de respuesta, límites…">${esc(base.instrucciones || '')}</textarea></label>
      <p id="sk-error" class="error"></p>
      <div class="fila-botones"><button class="btn primario" data-op="guardar">Guardar skill</button><button class="btn" data-op="cancelar">Cancelar</button></div>`;
    abrirHoja(base.propia ? 'Editar skill' : 'Nueva skill', html, cuerpo => cuerpo.addEventListener('click', async e => {
      const op = e.target.closest('[data-op]')?.dataset.op;
      const q = s => cuerpo.querySelector(s);
      if (op === 'cancelar') cerrarHoja();
      if (op === 'generar') {
        const idea = q('#sk-idea').value.trim();
        if (!idea) return;
        const b = e.target.closest('button');
        b.disabled = true; b.textContent = 'Generando…';
        try {
          const { skill } = await api('/api/skills/generar', { metodo: 'POST', cuerpo: { descripcion: idea } });
          q('#sk-nombre').value = skill.nombre || '';
          q('#sk-icono').value = skill.icono || '◇';
          q('#sk-desc').value = skill.descripcion || '';
          q('#sk-modo').value = MODOS[skill.modo] ? skill.modo : 'chat';
          q('#sk-cat').value = skill.categoria || 'Mis skills';
          q('#sk-inst').value = skill.instrucciones || '';
          const ids = new Set(skill.fuentes || []);
          cuerpo.querySelectorAll('.casilla input').forEach(i => { i.checked = ids.has(i.value); });
          aviso('Revisa y guarda');
        } catch (err) { q('#sk-error').textContent = err.message; }
        b.disabled = false; b.textContent = '✦ Generar';
      }
      if (op === 'guardar') {
        const datos = {
          id: base.propia ? base.id : undefined,
          nombre: q('#sk-nombre').value.trim(),
          icono: q('#sk-icono').value.trim(),
          descripcion: q('#sk-desc').value.trim(),
          modo: q('#sk-modo').value,
          categoria: q('#sk-cat').value.trim(),
          fuentes: [...cuerpo.querySelectorAll('.casilla input:checked')].map(i => i.value),
          instrucciones: q('#sk-inst').value,
        };
        try {
          const s = await api('/api/skills', { metodo: 'POST', cuerpo: datos });
          est.skills = await api('/api/skills');
          aplicarSkill(s.id);
          cerrarHoja();
          aviso(`Skill «${s.nombre}» guardada`);
        } catch (err) { q('#sk-error').textContent = err.message; }
      }
    }), true);
  }

  function hojaFuentes() {
    const activas = new Set(fuentesActivas());
    const s = skillActual();
    const leer = prefs.leer ?? Boolean(s?.leer);
    const completa = (prefs.verificacion || s?.verificacion) === 'completa';
    const html = `<div class="panel" style="margin-top:0">
        <h3>Navegación y verificación</h3>
        <label class="casilla"><input type="checkbox" data-opt="leer"${leer ? ' checked' : ''}><span>Abrir y leer las páginas<small>Lee el texto de los 5 mejores resultados, no solo el resumen. Más preciso, ~15 s más.</small></span></label>
        <label class="casilla"><input type="checkbox" data-opt="completa"${completa ? ' checked' : ''}><span>Revisar cada afirmación con IA<small>Además de citas, enlaces y DOI (siempre), comprueba que cada afirmación esté en su fuente.</small></span></label>
      </div>`
      + est.fuentes.map(f => `<label class="casilla"><input type="checkbox" value="${f.id}"${activas.has(f.id) ? ' checked' : ''}><span>${esc(f.nombre)}<small>${esc(f.area)}</small></span></label>`).join('')
      + '<div class="fila-botones"><button class="btn primario" data-op="listo">Listo</button><button class="btn" data-op="skill">Las de la skill</button></div>';
    abrirHoja('Fuentes', html, cuerpo => {
      cuerpo.addEventListener('change', e => {
        const opt = e.target.dataset.opt;
        if (opt === 'leer') { prefs.leer = e.target.checked; guardarPrefs(); return; }
        if (opt === 'completa') { prefs.verificacion = e.target.checked ? 'completa' : 'basica'; guardarPrefs(); return; }
        prefs.fuentes = [...cuerpo.querySelectorAll('input[value]:checked')].map(i => i.value);
        if (!prefs.fuentes.length) prefs.fuentes = null;
        guardarPrefs(); pintarChips();
      });
      cuerpo.addEventListener('click', e => {
        const op = e.target.closest('[data-op]')?.dataset.op;
        if (op === 'listo') cerrarHoja();
        if (op === 'skill') { prefs.fuentes = null; prefs.leer = null; prefs.verificacion = null; guardarPrefs(); pintarChips(); hojaFuentes(); }
      });
    });
  }

  async function hojaModelo() {
    if (!est.modelos.texto.length) await cargarModelos();
    const lista = [{ id: 'auto', nombre: 'Automático (lo elige el motor)' }, ...est.modelos.texto.filter(m => m.id !== 'auto')];
    const actual = prefs.modeloTexto;
    const fila = m => `<button class="opcion${m.id === actual ? ' activa' : ''}" data-m="${esc(m.id)}"><span class="txt"><span class="nm">${esc(m.nombre)}</span><span class="ds">${esc(m.id)}${m.contexto ? ' · ' + Math.round(m.contexto / 1000) + 'k contexto' : ''}</span></span>${m.id === actual ? '<span class="marca-ok">●</span>' : ''}</button>`;
    const html = `<p class="tenue" style="font-size:13px;margin:0 0 8px">«Automático» deja que el motor elija (Lab Rápido, Lab Profundo o Lab Investigación). Fijar un modelo a mano solo es útil para probar.</p>
      <input class="buscar" id="filtro-modelo" type="search" placeholder="Buscar modelo" style="margin-bottom:8px">
      <div id="lista-modelos">${lista.map(fila).join('')}</div>
      ${est.modelos.error ? `<p class="error">${esc(est.modelos.error)}</p>` : ''}`;
    abrirHoja(`Modelo de texto · ${lista.length}`, html, cuerpo => {
      cuerpo.addEventListener('click', e => {
        const m = e.target.closest('[data-m]');
        if (!m) return;
        prefs.modeloTexto = m.dataset.m;
        guardarPrefs(); pintarChips(); cerrarHoja();
      });
      cuerpo.querySelector('#filtro-modelo')?.addEventListener('input', e => {
        const f = e.target.value.toLowerCase();
        cuerpo.querySelector('#lista-modelos').innerHTML = lista.filter(m => (m.id + m.nombre).toLowerCase().includes(f)).map(fila).join('');
      });
    }, true);
  }

  function qrSvg(texto) {
    if (typeof qrcode !== 'function') return '';
    const q = qrcode(0, 'M');
    q.addData(texto);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }

  // Solo en Android: en el navegador ofrece instalar la app; dentro del APK, avisa si hay versión nueva.
  // Dentro del APK los enlaces del propio servidor no descargan, por eso se usa el espejo de la landing
  // (otro dominio: el APK lo abre en el navegador, que sí descarga).
  function panelAndroid(apk) {
    if (!apk || !/android/i.test(navigator.userAgent)) return '';
    const instalada = app?.version?.() || '';
    const mayor = (a, b) => {
      const x = a.split('.').map(Number), y = b.split('.').map(Number);
      for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
      return false;
    };
    const hayNueva = instalada && mayor(apk.version, instalada);
    if (app && !hayNueva) return `<div class="panel">
        <h3>App Android</h3>
        <p class="tenue" style="font-size:13px;margin:0">Tienes la última versión (${esc(instalada)}).</p>
      </div>`;
    return `<div class="panel">
        <h3>App Android</h3>
        <p class="tenue" style="font-size:13px;margin:0 0 4px">${hayNueva
          ? (mayor('1.6.0', instalada)
            ? `Hay una versión nueva: <b>${esc(apk.version)}</b> (tienes ${esc(instalada)}). Esta vez cambió la firma de la app: <b>desinstala primero la que tienes</b> y luego instala la nueva. Tus conversaciones están en tu cuenta, solo tendrás que volver a entrar.`
            : `Hay una versión nueva: <b>${esc(apk.version)}</b> (tienes ${esc(instalada)}). Se instala encima y conservas tu sesión.`)
          : `Instala laboratorio.ia ${esc(apk.version)} en este teléfono (${apk.tamanoKB} KB): notificaciones al terminar, descargas en PDF y acceso directo.`}</p>
        <p class="tenue" style="font-size:12px;margin:0">Android te pedirá permitir instalar desde el navegador la primera vez.</p>
        <div class="fila-botones"><a class="btn chico rojo" href="${esc(app ? apk.espejo : apk.url)}"${app ? '' : ' download'}>↓ ${hayNueva ? 'Actualizar la app' : 'Descargar APK'}</a></div>
      </div>`;
  }

  async function hojaAjustes() {
    let e;
    try { e = await api('/api/estado'); } catch { return; }
    const wifi = (e.direcciones || []).filter(d => d.tipo !== 'Datos móviles');
    const conexion = e.local ? `
      <div class="panel">
        <h3>Usar desde otros equipos</h3>
        ${wifi.length ? `<p class="tenue" style="font-size:13px;margin:0 0 6px">Conecta el otro equipo a la misma Wi-Fi (o al punto de acceso de este teléfono) y abre:</p>
          ${wifi.map(d => `<div class="direccion"><small>${esc(d.tipo)}</small><code>${esc(d.url)}</code></div>`).join('')}
          <div class="qr">${qrSvg(wifi[0].url)}</div>
          <p class="tenue" style="font-size:13px;margin:6px 0 0">Para instalar la app en otro teléfono: <code>${esc(wifi[0].url)}/descargar</code></p>`
          : '<p class="tenue" style="font-size:13px">Este teléfono no está en una red Wi-Fi ni compartiendo punto de acceso. Conéctalo a una Wi-Fi para usar laboratorio.ia desde otros equipos.</p>'}
        <p style="margin:10px 0 0">PIN: <span class="pin-grande">${esc(e.pin)}</span></p>
        <div class="fila-botones"><button class="btn chico" data-op="nuevo-pin">Cambiar PIN y cerrar sesiones</button></div>
      </div>` : '<div class="panel"><h3>Conexión</h3><p class="tenue" style="font-size:13px;margin:0">Estás conectado desde otro equipo de la red.</p></div>';
    let cuenta = '';
    let c = {};
    let pl = null; // plan y uso del mes (declarado fuera del if: se usa en la plantilla)
    let esAdmin = !e.nube; // en el teléfono manda quien lo tiene en la mano; en la nube, solo el admin
    if (e.nube) {
      try { c = await api('/api/cuenta'); } catch { /* sin sesión */ }
      try { pl = await api('/api/planes'); est.plan = pl.plan; est.uso = pl.uso; pintarPiePlan(); } catch { /* sin sesión */ }
      esAdmin = c.rol === 'admin';
      const base = `${location.origin}/v1`;
      cuenta = `<div class="panel">
        <h3>Tu cuenta</h3>
        <p style="margin:0 0 8px">${esc(c.email || '')}${c.rol === 'admin' ? ' · <span class="tenue">administrador</span>' : ''}</p>
        ${c.rol === 'admin' ? `<label class="casilla"><input type="checkbox" id="registro-abierto"${c.registroAbierto ? ' checked' : ''}><span>Permitir que otras personas creen cuenta<small>Cada una tendrá sus conversaciones y skills propias. Usan los modelos que configures en Claves globales.</small></span></label>` : ''}
        <div class="fila-botones"><button class="btn chico" data-op="salir">Cerrar sesión</button></div>
      </div>
      <div class="panel">
        <h3>Tus datos</h3>
        <p class="tenue" style="font-size:13px;margin:0 0 8px">Descarga todo lo que guardamos de ti (conversaciones, skills, ajustes y plan) o borra tu cuenta para siempre. Lee la <a href="/privacidad" target="_blank" rel="noopener">política de privacidad</a>.</p>
        <div class="fila-botones">
          <a class="btn chico" href="/api/cuenta/exportar" download>⤓ Descargar mis datos</a>
          ${c.rol === 'admin' ? '' : '<button class="btn chico rojo" data-op="borrar-cuenta">Borrar mi cuenta</button>'}
        </div>
        <div id="borrar-cuenta" hidden style="margin-top:10px">
          <p style="font-size:13px;margin:0 0 6px">Se borrarán tus conversaciones, skills, claves, imágenes y tu suscripción (se cancela en Stripe y no se te vuelve a cobrar). <b>No se puede deshacer.</b></p>
          <input type="password" id="borrar-pass" placeholder="Tu contraseña" autocomplete="current-password" style="width:100%;margin-bottom:6px">
          <input type="text" id="borrar-conf" placeholder="Escribe BORRAR" autocomplete="off" style="width:100%;margin-bottom:6px">
          <div class="fila-botones"><button class="btn chico rojo" data-op="borrar-cuenta-si">Borrar definitivamente</button></div>
          <p id="borrar-estado" class="mal" style="font-size:13px;margin:6px 0 0"></p>
        </div>
      </div>
      ${c.rol === 'admin' || ['laboratorio', 'instituto', 'total'].includes(pl?.plan) ? `<div class="panel">
        <h3>Tu clave de API (compatible con OpenAI)</h3>
        <p class="tenue" style="font-size:13px;margin:0 0 8px">Usa tus modelos de laboratorio.ia desde Codex, Cline, el SDK de OpenAI o cualquier programa compatible.</p>
        <div class="clave-api"><code id="clave-api" data-clave="${esc(c.clave || '')}">${esc(c.clave ? c.clave.slice(0, 12) + '…' : '')}</code><button class="btn chico" data-op="ver-clave">Ver</button><button class="btn chico" data-op="copiar-clave">Copiar</button></div>
        <pre class="codigo-uso">base_url = ${esc(base)}
api_key  = labia-…
model    = auto   (o cualquier id de /v1/models)

curl ${esc(base)}/chat/completions \
  -H "Authorization: Bearer labia-…" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"hola"}]}'</pre>
        <div class="fila-botones"><button class="btn chico" data-op="nueva-clave">Generar otra clave</button></div>
      </div>` : ''}`;
    }
    let termux = '';
    if (app?.permisos && e.local) {
      let p = {};
      try { p = JSON.parse(app.permisos()); } catch { /* puente antiguo */ }
      const fila = (ok, txt) => `<p style="margin:4px 0"><span style="color:var(${ok ? '--verde' : '--rojo'})">●</span> ${txt}</p>`;
      termux = `<div class="panel">
        <h3>Termux y permisos</h3>
        ${fila(p.termuxInstalado, p.termuxInstalado ? 'Termux instalado' : 'Termux no está instalado')}
        ${fila(p.termux, p.termux ? 'Puede controlar el servidor en Termux' : 'Sin permiso para usar Termux')}
        ${fila(p.notificaciones, p.notificaciones ? 'Notificaciones activas' : 'Notificaciones desactivadas')}
        ${!p.termux || !p.notificaciones ? '<div class="fila-botones"><button class="btn chico rojo" data-op="permisos">Activar permisos</button><button class="btn chico" data-op="ajustes-app">Ajustes de Android</button></div>' : ''}
        <div class="fila-botones">
          <button class="btn chico" data-op="t-reiniciar">↻ Reiniciar servidor</button>
          <button class="btn chico" data-op="t-detener">■ Apagar</button>
          <button class="btn chico" data-op="abrir-termux">Abrir Termux</button>
        </div>
      </div>`;
    }
    const plan = e.nube ? `<div class="panel">
        <h3>Tu lab: ${esc(NOMBRE_PLAN[pl?.plan || est.plan] || 'Gratis')}</h3>
        ${panelCreditos(pl?.uso)}
        <div class="fila-botones" style="margin-top:10px">
          <button class="btn chico primario" data-op="ver-planes">Cambiar de lab</button>
          ${pl?.planEstado === 'activa' || pl?.planEstado === 'cancelada' || pl?.planEstado === 'pago_fallido'
            ? '<button class="btn chico" data-op="portal-pago">Gestionar o cancelar</button>' : ''}
        </div>
        ${pl?.planEstado === 'pago_fallido' ? '<p class="error" style="font-size:13px;margin:8px 0 0">El último cobro falló. Actualiza tu tarjeta para no perder el plan.</p>' : ''}
        ${pl?.planEstado === 'cancelada' && pl?.planHasta ? `<p class="tenue" style="font-size:13px;margin:8px 0 0">Suscripción cancelada. Conservas el plan hasta el ${new Date(Number(pl.planHasta)).toLocaleDateString('es-MX')}.</p>` : ''}
      </div>` : '';
    const proyecto = `<div class="panel">
        <p style="font-size:14px;margin:0 0 8px">¿Te sirve? Compártelo.</p>
        <div class="fila-botones" style="justify-content:center">
          <a class="btn chico" href="${esc(e.repo || 'https://github.com/ReserchLab/lab-ia')}" target="_blank" rel="noopener">★ GitHub</a>
        </div>
        <p class="firma">ResearchLab AI</p>
      </div>`;
    const panelDemo = `<div class="panel">
        <h3>Versión de prueba</h3>
        <p style="margin:0 0 6px;font-size:14px">Laboratorio.ia gratis: chat e investigación con límites diarios.</p>
        <p class="tenue" style="font-size:13px;margin:0">Sin límite de neuronas, sin Workers AI: usa FreeLLMAPI.</p>
        <div class="fila-botones"><a class="btn chico rojo" href="https://labia-ciencia.pages.dev" target="_blank" rel="noopener">Crear mi laboratorio.ia</a><a class="btn chico" href="/descargar">App Android</a></div>
      </div>`;
    const html = `${e.demo ? panelDemo : e.nube ? cuenta : conexion}${plan}${termux}${panelAndroid(e.apk)}${proyecto}
      <div class="panel">
        <h3>Apariencia</h3>
        <div class="selector-tema" role="radiogroup" aria-label="Tema">
          ${[['oscuro', '●', 'Noche'], ['claro', '○', 'Día'], ['sistema', '◐', 'Sistema']].map(([id, ic, nom]) => `<button role="radio" aria-checked="${prefs.tema === id}" class="opcion-tema${prefs.tema === id ? ' activa' : ''}" data-tema="${id}"><span class="muestra muestra-${id}">${ic}</span>${nom}${id === 'oscuro' ? '<small>por defecto</small>' : ''}</button>`).join('')}
        </div>
      </div>
      ${e.demo || !(esAdmin || ['instituto', 'total'].includes(pl?.plan)) ? '' : `<div class="panel">
        <h3>Entrenar tu propio modelo</h3>
        <p class="tenue" style="font-size:13px;margin:0">Tus valoraciones ▲▼, las respuestas que regeneras, las preguntas que editas y la mejor de cada combinación de modelos se convierten en datos para ajustar un modelo con tu forma de investigar.</p>
        <div class="fila-botones"><button class="btn chico primario" data-op="entrenar">✦ Datos y modelos propios</button></div>
      </div>`}
      <div class="panel">
        <h3>Preferencias</h3>
        <label class="casilla"><input type="checkbox" id="pref-razon"${prefs.razonamiento ? ' checked' : ''}><span>Mostrar el razonamiento del modelo<small>Cuando el modelo lo envía (p. ej. DeepSeek R1, Qwen QwQ)</small></span></label>
        ${esAdmin ? `<label class="casilla"><input type="checkbox" id="pref-avanzado"${prefs.avanzado ? ' checked' : ''}><span>Modo avanzado<small>Añade al redactor elegir modelo a mano, combinar varios modelos y las recomendaciones. Sin él, el tipo de lab decide.</small></span></label>` : ''}
      </div>
      <div class="panel">
        <h3>Tipos de lab</h3>
        <p class="tenue" style="font-size:13px;margin:0 0 8px">Lo único que eliges al escribir. Cada uno usa los modelos que mejor le van${esAdmin ? ' (los fijas en Modelos y proveedores)' : ''}.</p>
        ${MOTORES.map(m => `<p style="margin:6px 0;font-size:13px"><b>${m.icono} ${esc(m.nombre)}</b> <span class="tenue">· ${({ 'lab-rapido': 1, 'lab-profundo': 3, 'lab-ciencia': 6 })[m.id]} crédito(s)</span><br><span class="tenue">${esc(m.resumen)}</span></p>`).join('')}
      </div>
      ${e.demo || !esAdmin ? '' : `<div class="panel">
        <h3>Modelos y proveedores</h3>
        <p class="tenue" style="font-size:13px;margin:0">Elige qué modelo usa cada tipo de lab y añade claves de proveedores con su enlace.</p>
        <div class="fila-botones"><button class="btn chico primario" data-op="modelos">◈ Configurar modelos</button><button class="btn chico" data-op="proveedores">⚿ Proveedores</button></div>
      </div>`}
      ${c.rol === 'admin' ? `<div class="panel">
        <h3>⚙ Panel de administración</h3>
        <p class="tenue" style="font-size:13px;margin:0 0 8px">Gestiona claves globales (Groq, Gemini, OpenRouter, FreeLLMAPI…) que usan todos los usuarios.</p>
        <div class="fila-botones"><button class="btn chico primario" data-op="admin-globales">Gestionar claves globales</button><button class="btn chico" data-op="admin-dashboard">📊 Dashboard completo</button></div>
      </div>` : ''}
      <p class="tenue" style="font: 12px var(--mono); text-align:center">LABORATORIO.IA ${esc(e.version)} · ${est.skills.length} skills · ${est.fuentes.length} fuentes</p>`;
    abrirHoja('Ajustes', html, cuerpo => {
      cuerpo.addEventListener('change', async ev => {
        if (ev.target.id === 'pref-razon') { prefs.razonamiento = ev.target.checked; guardarPrefs(); }
        if (ev.target.id === 'pref-avanzado') { prefs.avanzado = ev.target.checked; guardarPrefs(); pintarChips(); }
        if (ev.target.id === 'registro-abierto') {
          await api('/api/cuenta/registro-abierto', { metodo: 'PUT', cuerpo: { abierto: ev.target.checked } });
          aviso(ev.target.checked ? 'Registro abierto' : 'Registro cerrado');
        }
      });
      cuerpo.addEventListener('click', async ev => {
        const op = ev.target.closest('[data-op]')?.dataset.op;
        if (op === 'nuevo-pin' && confirm('Los demás equipos tendrán que escribir el PIN nuevo. ¿Continuar?')) {
          await api('/api/sesiones', { metodo: 'DELETE' });
          hojaAjustes();
        }
        if (op === 'servidor') app.cambiarServidor();
        if (op === 'modelos') hojaModelosTareas(hojaAjustes);
        if (op === 'entrenar') hojaEntrenamiento(hojaAjustes);
        const tm = ev.target.closest('[data-tema]')?.dataset.tema;
        if (tm) {
          prefs.tema = tm;
          guardarPrefs();
          aplicarTema();
          cuerpo.querySelectorAll('[data-tema]').forEach(b => { b.classList.toggle('activa', b.dataset.tema === tm); b.setAttribute('aria-checked', b.dataset.tema === tm); });
        }
        if (op === 'guardar-cf-clave') {
          const clave = cuerpo.querySelector('#cf-clave').value.trim();
          if (clave && /^labia-/i.test(clave)) {
            const r = await api('/api/usuario/clave-cloudflare', { metodo: 'POST', cuerpo: { clave } });
            aviso(r.mensaje);
            hojaAjustes();
          } else { aviso('Formato inválido: debe empezar por "labia-"'); }
        }
        if (op === 'guardar-gateway') {
          const url = cuerpo.querySelector('#gw-url').value.trim();
          const key = cuerpo.querySelector('#gw-key').value.trim();
          const status = cuerpo.querySelector('#gw-status');
          status.textContent = 'Validando…';
          try {
            const r = await api('/api/usuario/gateway', { metodo: 'POST', cuerpo: { url, key: key || undefined } });
            status.textContent = '✓ ' + r.mensaje;
            status.style.color = 'var(--verde)';
            hojaAjustes();
          } catch (e) {
            status.textContent = '✗ ' + e.message;
            status.style.color = 'var(--rojo)';
          }
        }
        if (op === 'eliminar-gateway') {
          const status = cuerpo.querySelector('#gw-status');
          try {
            const r = await api('/api/usuario/gateway', { metodo: 'DELETE' });
            status.textContent = '✓ ' + r.mensaje;
            status.style.color = 'var(--verde)';
            hojaAjustes();
          } catch (e) {
            status.textContent = '✗ ' + e.message;
            status.style.color = 'var(--rojo)';
          }
        }
        if (op === 'salir') { await api('/api/cuenta/salir', { metodo: 'POST' }); location.reload(); }
        if (op === 'borrar-cuenta') { const b = cuerpo.querySelector('#borrar-cuenta'); b.hidden = !b.hidden; if (!b.hidden) cuerpo.querySelector('#borrar-pass').focus(); }
        if (op === 'borrar-cuenta-si') {
          const estado = cuerpo.querySelector('#borrar-estado');
          estado.textContent = '';
          try {
            await api('/api/cuenta', { metodo: 'DELETE', cuerpo: { password: cuerpo.querySelector('#borrar-pass').value, confirmacion: cuerpo.querySelector('#borrar-conf').value.trim().toUpperCase() } });
            alert('Tu cuenta y tus datos se borraron.');
            location.reload();
          } catch (e) { estado.textContent = e.message; }
        }
        if (op === 'ver-clave') { const c = cuerpo.querySelector('#clave-api'); c.textContent = c.textContent.endsWith('…') ? c.dataset.clave : c.dataset.clave.slice(0, 12) + '…'; }
        if (op === 'copiar-clave') copiar(cuerpo.querySelector('#clave-api').dataset.clave);
        if (op === 'ver-planes') { hojaPlanes(null, hojaAjustes); return; }
        if (op === 'portal-pago') {
          const b = ev.target.closest('button');
          b.disabled = true;
          try {
            const r = await api('/api/suscripcion/portal', { metodo: 'POST' });
            location.href = r.url;
          } catch (err) { aviso(err.message, 4000); b.disabled = false; }
          return;
        }
        if (op === 'nueva-clave' && confirm('La clave actual dejará de funcionar en los programas que la usen. ¿Generar otra?')) {
          const { clave } = await api('/api/cuenta/clave', { metodo: 'POST' });
          const c = cuerpo.querySelector('#clave-api');
          c.dataset.clave = clave;
          c.textContent = clave;
          aviso('Clave nueva generada');
        }
        if (op === 'proveedores') hojaProveedores();
        if (op === 'admin-globales') hojaAdminGlobales(c, hojaAjustes);
        if (op === 'admin-dashboard') hojaAdminDashboard(hojaAjustes);
        if (op === 'permisos') app.pedirPermisos();
        if (op === 'ajustes-app') app.ajustesApp();
        if (op === 'abrir-termux') app.abrirTermux();
        if (op === 't-reiniciar' && confirm('¿Reiniciar el servidor de laboratorio.ia? Tarda unos segundos.')) app.termux('reiniciar');
        if (op === 't-detener' && confirm('¿Apagar el servidor? Podrás encenderlo desde la app o con «lab» en Termux.')) app.termux('detener');
              });
    }, true);
  }

  // ── Admin: claves globales ───────────────────────────────────────────────────
  async function hojaAdminGlobales(cuenta, atras = null) {
    let r = { globales: [] };
    try { r = await api('/api/admin/globales'); } catch { /* no admin */ }
    const PROV_INFO = {
      groq:        { nombre: 'Groq',                     nota: 'Gratis, muy rápido',                             enlace: 'https://console.groq.com/keys' },
      google:      { nombre: 'Google AI Studio (Gemini)', nota: 'Texto gratis con límites; imágenes de pago',      enlace: 'https://aistudio.google.com/apikey' },
      openrouter:  { nombre: 'OpenRouter',               nota: 'Muchos modelos :free',                           enlace: 'https://openrouter.ai/keys' },
      mistral:     { nombre: 'Mistral',                  nota: 'Plan gratuito de experimentación',               enlace: 'https://console.mistral.ai/api-keys/' },
      nvidia:      { nombre: 'NVIDIA NIM',               nota: 'Créditos gratuitos',                             enlace: 'https://build.nvidia.com/settings/api-keys' },
      github:      { nombre: 'GitHub Models',            nota: 'Token con permiso models:read',                  enlace: 'https://github.com/settings/personal-access-tokens' },
      huggingface: { nombre: 'Hugging Face',             nota: 'Créditos mensuales gratis; texto e imágenes',    enlace: 'https://huggingface.co/settings/tokens' },
      sambanova:   { nombre: 'SambaNova',                nota: 'Gratis con límites',                             enlace: 'https://cloud.sambanova.ai/apis' },
      cohere:      { nombre: 'Cohere',                   nota: 'Clave de prueba gratis',                         enlace: 'https://dashboard.cohere.com/api-keys' },
      llm7:        { nombre: 'LLM7',                     nota: 'Clave gratis',                                   enlace: 'https://dash.llm7.io/#/api-keys' },
      zai:         { nombre: 'Z.ai (GLM)',               nota: 'GLM-4.x Flash gratis',                           enlace: 'https://z.ai/manage-apikey/apikey-list' },
      deepseek:    { nombre: 'DeepSeek',                 nota: 'De pago, muy barato',                            enlace: 'https://platform.deepseek.com/api_keys' },
      openai:      { nombre: 'OpenAI',                   nota: 'De pago: texto y GPT Image',                     enlace: 'https://platform.openai.com/api-keys' },
      stability:   { nombre: 'Stability AI',             nota: '100 imágenes/día gratis (SDXL, SD3.5)',          enlace: 'https://platform.stability.ai/account/keys' },
      alibaba:     { nombre: 'Alibaba DashScope',        nota: 'Qwen-Image gratis con clave',                    enlace: 'https://dashscope.console.aliyun.com/apiKey' },
      cerebras:    { nombre: 'Cerebras',                 nota: 'Gratis, muy rápido',                             enlace: 'https://cloud.cerebras.ai' },
      tavily:      { nombre: 'Tavily (búsqueda web)',    nota: '1000 búsquedas/mes gratis',                      enlace: 'https://app.tavily.com/home' },
      freellmapi:  { nombre: 'FreeLLMAPI',               nota: 'URL de tu servidor FreeLLMAPI (túnel ngrok/CF)', enlace: null },
    };
    const proveedoresDisponibles = ['groq', 'google', 'openrouter', 'mistral', 'nvidia', 'github', 'huggingface', 'sambanova', 'cohere', 'llm7', 'zai', 'deepseek', 'openai', 'stability', 'alibaba', 'cerebras', 'tavily', 'freellmapi'];
    const html = `<div class="panel">
      <h3>Claves globales</h3>
      <p class="tenue" style="font-size:13px;margin:0 0 12px">Estas claves las usan todos los usuarios del laboratorio.</p>
      <div id="globales-lista">${r.globales.length ? r.globales.map(g => `<div class="fila-archivo" style="justify-content:space-between"><span><b>${esc(g.proveedor)}</b><small>${g.base ? 'base: ' + esc(g.base) : ''}</small></span><button class="btn chico rojo" data-eliminar-global="${esc(g.proveedor)}">Eliminar</button></div>`).join('') : '<p class="tenue">No hay claves globales configuradas.</p>'}</div>
      <div class="panel" style="margin-top:12px">
        <h4>Añadir / actualizar clave global</h4>
        <select id="global-proveedor" style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px;margin-bottom:8px">
          <option value="">— Selecciona proveedor —</option>
          ${proveedoresDisponibles.map(p => `<option value="${p}">${PROV_INFO[p]?.nombre || p}</option>`).join('')}
        </select>
        <p id="global-prov-info" style="font-size:13px;margin:0 0 8px;display:none"></p>
        <div class="clave-api" style="margin-bottom:8px"><input type="text" id="global-base" placeholder="Base URL (se rellena automáticamente)" style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px"></div>
        <div class="clave-api"><input type="password" id="global-clave" placeholder="API Key" style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px"></div>
        <div class="fila-botones" style="margin-top:8px"><button class="btn chico primario" data-guardar-global>Guardar clave global</button></div>
        <p id="global-status" class="tenue" style="font-size:12px;margin:6px 0 0"></p>
      </div>
      <div class="panel" style="margin-top:12px">
        <h4>Códigos de acceso</h4>
        <p class="tenue" style="font-size:12px;margin:0 0 8px">Dan un tipo de lab sin pagar. «Acceso total» libera todo (créditos ilimitados, API, entrenamiento) pero NO administra el laboratorio.</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <select id="cod-plan" style="flex:1;min-width:140px;padding:9px 10px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px"></select>
          <input type="number" id="cod-meses" value="0" min="0" max="120" title="Meses que dura (0 = sin caducidad)" style="width:80px;padding:9px 10px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px">
          <input type="number" id="cod-usos" value="1" min="1" max="9999" title="Cuántas personas pueden usarlo" style="width:80px;padding:9px 10px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px">
        </div>
        <p class="tenue" style="font-size:11px;margin:4px 0 0">plan · meses (0 = para siempre) · usos</p>
        <div class="clave-api" style="margin-top:6px"><input type="text" id="cod-nota" placeholder="Nota: para quién es (opcional)" style="flex:1;padding:9px 10px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px"></div>
        <div class="fila-botones" style="margin-top:8px"><button class="btn chico primario" data-op="crear-codigo">Generar código</button></div>
        <p id="cod-estado" class="tenue" style="font-size:12px;margin:6px 0 0;word-break:break-all"></p>
        <div id="cod-lista" style="margin-top:8px"></div>
      </div>
      <div class="panel" style="margin-top:12px">
        <h4>Suscripciones</h4>
        <p id="subs-resumen" class="tenue" style="font-size:13px;margin:0">Cargando…</p>
        <div id="subs-lista" style="margin-top:8px"></div>
      </div>
      <div class="panel" style="margin-top:12px">
        <h4>Recuperar contraseña de un usuario</h4>
        <p class="tenue" style="font-size:13px;margin:0 0 8px">Genera un enlace de un solo uso (caduca en 1 hora) para pasárselo a la persona por donde quieras. Útil si todavía no hay proveedor de correo configurado.</p>
        <div class="clave-api"><input type="email" id="rec-email" placeholder="email de la cuenta" style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--linea2);background:var(--sup);font-size:14px"></div>
        <div class="fila-botones" style="margin-top:8px"><button class="btn chico primario" data-op="admin-recuperar">Generar enlace</button></div>
        <p id="rec-status" class="tenue" style="font-size:12px;margin:6px 0 0;word-break:break-all"></p>
      </div>
    </div>`;
    abrirHoja('Claves globales', html, cuerpo => {
      const pintarCodigos = async () => {
        const lista = cuerpo.querySelector('#cod-lista');
        const sel = cuerpo.querySelector('#cod-plan');
        try {
          const r = await api('/api/admin/codigos');
          if (!sel.options.length) {
            sel.innerHTML = r.planes.filter(p => p.id !== 'admin').map(p => `<option value="${esc(p.id)}"${p.id === 'total' ? ' selected' : ''}>${esc(p.nombre)}</option>`).join('');
          }
          lista.innerHTML = r.codigos.length
            ? r.codigos.map(c => `<div class="fila-archivo" style="justify-content:space-between"><span><code style="font-size:13px">${esc(c.codigo)}</code><small>${esc(NOMBRE_PLAN[c.plan] || c.plan)} · ${c.meses ? c.meses + ' meses' : 'sin caducidad'} · ${c.usos}/${c.usos_max} usos${c.nota ? ' · ' + esc(c.nota) : ''}</small></span><span style="display:flex;gap:4px"><button class="btn chico" data-copiar-codigo="${esc(c.codigo)}">Copiar</button><button class="btn chico rojo" data-borrar-codigo="${esc(c.codigo)}">✕</button></span></div>`).join('')
            : '<p class="tenue" style="font-size:13px;margin:0">Todavía no hay códigos.</p>';
        } catch (e) { lista.innerHTML = `<p class="error" style="font-size:13px">${esc(e.message)}</p>`; }
      };
      pintarCodigos();
      cuerpo.querySelector('#global-proveedor').addEventListener('change', ev => {
        const prov = ev.target.value;
        const info = PROV_INFO[prov];
        const el = cuerpo.querySelector('#global-prov-info');
        if (!info || !prov) { el.style.display = 'none'; return; }
        el.style.display = '';
        el.innerHTML = `<span class="tenue">${esc(info.nota)}</span>${info.enlace ? ` · <a href="${esc(info.enlace)}" target="_blank" rel="noopener" style="color:var(--acento)">Obtener API key ↗</a>` : ''}`;
      });
      (async () => {
        const res = cuerpo.querySelector('#subs-resumen');
        const lista = cuerpo.querySelector('#subs-lista');
        try {
          const s = await api('/api/admin/suscripciones');
          res.textContent = `${s.activas} activa(s) · ${s.ingresoMensualUSD} USD al mes`;
          lista.innerHTML = s.suscripciones.length
            ? s.suscripciones.map(f => `<div class="fila-archivo" style="justify-content:space-between"><span>${esc(f.email)}<small>${esc(NOMBRE_PLAN[f.plan] || f.plan)} · ${esc(f.estado)}</small></span><span class="tenue" style="font-size:12px">${f.periodo_fin ? new Date(Number(f.periodo_fin)).toLocaleDateString('es-MX') : ''}</span></div>`).join('')
            : '<p class="tenue" style="font-size:13px;margin:0">Nadie se ha suscrito todavía.</p>';
        } catch (e) { res.textContent = e.message; }
      })();
      cuerpo.addEventListener('click', async ev => {
        const copiarCod = ev.target.closest('[data-copiar-codigo]');
        if (copiarCod) { copiar(copiarCod.dataset.copiarCodigo); return; }
        const borrarCod = ev.target.closest('[data-borrar-codigo]');
        if (borrarCod) {
          if (!confirm(`¿Borrar el código ${borrarCod.dataset.borrarCodigo}? Quien ya lo canjeó conserva su lab.`)) return;
          try { await api('/api/admin/codigos/' + encodeURIComponent(borrarCod.dataset.borrarCodigo), { metodo: 'DELETE' }); pintarCodigos(); } catch (e) { aviso(e.message); }
          return;
        }
        if (ev.target.closest('[data-op="crear-codigo"]')) {
          const estado = cuerpo.querySelector('#cod-estado');
          const b = ev.target.closest('button');
          b.disabled = true;
          estado.style.color = '';
          estado.textContent = 'Generando…';
          try {
            const r = await api('/api/admin/codigos', { metodo: 'POST', cuerpo: {
              plan: cuerpo.querySelector('#cod-plan').value,
              meses: Number(cuerpo.querySelector('#cod-meses').value) || 0,
              usos_max: Number(cuerpo.querySelector('#cod-usos').value) || 1,
              nota: cuerpo.querySelector('#cod-nota').value.trim() || undefined,
            } });
            estado.style.color = 'var(--verde)';
            estado.textContent = r.codigo;
            try { await navigator.clipboard.writeText(r.codigo); aviso('Código copiado'); } catch { /* sin portapapeles */ }
            cuerpo.querySelector('#cod-nota').value = '';
            pintarCodigos();
          } catch (e) { estado.style.color = 'var(--rojo)'; estado.textContent = e.message; }
          b.disabled = false;
          return;
        }
        if (ev.target.closest('[data-op="admin-recuperar"]')) {
          const email = cuerpo.querySelector('#rec-email').value.trim();
          const status = cuerpo.querySelector('#rec-status');
          if (!email.includes('@')) { status.textContent = 'Escribe el email de la cuenta'; status.style.color = 'var(--rojo)'; return; }
          status.style.color = '';
          status.textContent = 'Generando…';
          try {
            const r = await api('/api/admin/recuperar', { metodo: 'POST', cuerpo: { email } });
            status.style.color = 'var(--verde)';
            status.textContent = r.enlace;
            try { await navigator.clipboard.writeText(r.enlace); aviso('Enlace copiado'); } catch { /* sin permiso de portapapeles */ }
          } catch (e) { status.style.color = 'var(--rojo)'; status.textContent = '✗ ' + e.message; }
          return;
        }
        const op = ev.target.closest('[data-guardar-global]');
        if (op) {
          const prov = cuerpo.querySelector('#global-proveedor').value;
          const clave = cuerpo.querySelector('#global-clave').value.trim();
          const base = cuerpo.querySelector('#global-base').value.trim();
          const status = cuerpo.querySelector('#global-status');
          if (!prov || !clave) { status.textContent = 'Selecciona proveedor y escribe la clave'; status.style.color = 'var(--rojo)'; return; }
          status.textContent = 'Guardando…';
          try {
            await api('/api/admin/globales', { metodo: 'POST', cuerpo: { proveedor: prov, clave, base: base || undefined } });
            status.textContent = '✓ Clave global guardada';
            status.style.color = 'var(--verde)';
            hojaAdminGlobales(cuenta);
          } catch (e) { status.textContent = '✗ ' + e.message; status.style.color = 'var(--rojo)'; }
          return;
        }
        const del = ev.target.closest('[data-eliminar-global]');
        if (del) {
          const prov = del.dataset.eliminarGlobal;
          if (confirm(`Eliminar clave global de ${prov}?`)) {
            try {
              await api('/api/admin/globales/' + prov, { metodo: 'DELETE' });
              hojaAdminGlobales(cuenta);
            } catch (e) { aviso(e.message); }
          }
        }
      });
    }, true, atras);
  }

  // ── Admin Dashboard completo ──────────────────────────────────────────────────
  async function hojaAdminDashboard(atras = null) {
    abrirHoja('📊 Dashboard', '<p class="tenue">Cargando…</p>', null, true, atras);
    const cont = $('#hoja-cuerpo');
    try {
      const fetchConTimeout = (ruta, ms = 15000) => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        return fetch(ruta, { credentials: 'same-origin', signal: ctrl.signal })
          .then(r => r.json()).finally(() => clearTimeout(t));
      };
      const [d, usuarios, alertasResp] = await Promise.all([
        fetchConTimeout('/api/admin/dashboard', 15000).catch(e => { throw new Error(`Dashboard: ${e.name === 'AbortError' ? 'tiempo de espera agotado (15s)' : e.message}`); }),
        api('/api/admin/users').catch(() => ({ users: [] })),
        api('/api/admin/alertas').catch(() => ({ alertas: [] })),
      ]);
      if (!d || d.error) { const el = $('#hoja-cuerpo'); if (el) el.innerHTML = `<p class="error" style="padding:16px">${esc(d?.error || 'Sin respuesta del servidor')}</p>`; return; }
      const s = d.stats || {};
      const hoy = s.hoy || {};
      const globales = d.globales || [];
      const provHtml = globales.length
        ? globales.map(g => `<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--borde);font-size:13px"><span style="font-size:16px">✓</span><span style="flex:1"><b>${esc(g.proveedor)}</b>${g.base ? ` <span class="tenue">${esc(g.base.slice(0,40))}</span>` : ''}</span><span class="tenue" style="font-size:11px">${new Date(g.actualizada).toLocaleDateString()}</span></div>`).join('')
        : '<p class="tenue" style="font-size:13px;margin:0">Sin claves globales configuradas aún. Añade desde <b>Gestionar claves globales</b>.</p>';
      const listaUsuarios = (usuarios?.users || []);
      const usuariosHtml = listaUsuarios.length
        ? `<table class="tabla-admin"><thead><tr><th>Email</th><th>Rol</th><th>Convs</th><th>Registro</th></tr></thead><tbody>${listaUsuarios.map(u => `<tr><td>${esc(u.email)}</td><td>${esc(u.rol)}</td><td>${u.conversaciones||0}</td><td>${new Date(u.creado).toLocaleDateString()}</td></tr>`).join('')}</tbody></table>`
        : '<p class="tenue" style="font-size:13px;margin:0">Sin usuarios registrados aún.</p>';
      cont.innerHTML = `
        <div class="panel">
          <h3>📈 Hoy</h3>
          <div class="cifras">
            <div class="cifra"><b>${hoy.nuevos || 0}</b><small>nuevos usuarios</small></div>
            <div class="cifra"><b>${hoy.nuevas_conv || 0}</b><small>conversaciones</small></div>
            <div class="cifra"><b>${hoy.nuevos_msgs || 0}</b><small>mensajes</small></div>
          </div>
        </div>
        <div class="panel">
          <h3>👥 Total</h3>
          <div class="cifras">
            <div class="cifra"><b>${s.users || 0}</b><small>usuarios</small></div>
            <div class="cifra"><b>${s.conversaciones || 0}</b><small>conversaciones</small></div>
            <div class="cifra"><b>${s.mensajes || 0}</b><small>mensajes</small></div>
            <div class="cifra"><b>${s.sesiones_activas || 0}</b><small>sesiones activas</small></div>
            <div class="cifra"><b>${d.activas || 0}</b><small>suscripciones activas</small></div>
            <div class="cifra"><b>$${d.ingresoMensualUSD || 0}</b><small>ingreso mensual USD</small></div>
          </div>
          ${s.workersai_agotado ? '<p class="error" style="font-size:12px;margin:8px 0 0">⚠ Workers AI agotado (vuelve a las 00:00 UTC)</p>' : ''}
        </div>
        <div class="panel">
          <h3>🔑 Proveedores globales (${globales.length})</h3>
          ${provHtml}
          <div class="fila-botones" style="margin-top:8px"><button class="btn chico primario" data-op="admin-globales">Gestionar claves</button><button class="btn chico" data-op="admin-salud">Ver salud</button></div>
        </div>
        <div class="panel">
          <h3>👤 Usuarios registrados (${listaUsuarios.length})</h3>
          <div style="overflow-x:auto">${usuariosHtml}</div>
        </div>
        ${(() => {
          const alertas = alertasResp?.alertas || [];
          if (!alertas.length) return '';
          const ahora = Date.now();
          const filas = alertas.map(a => {
            const bloqueado = a.bloqueadoHasta && a.bloqueadoHasta > ahora;
            const mins = bloqueado ? Math.ceil((a.bloqueadoHasta - ahora) / 60000) : 0;
            const hace = Math.round((ahora - a.ts) / 60000);
            const estadoBadge = bloqueado
              ? `<span class="ins medio" title="Auto-bloqueado ${mins} min más">⏸ ${mins}m</span>`
              : /429/.test(a.mensaje) ? '<span class="ins mal">429</span>'
              : /404/.test(a.mensaje) ? '<span class="ins mal">404</span>'
              : '<span class="ins medio">!</span>';
            return `<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--borde);font-size:13px">
              ${estadoBadge}
              <span style="flex:1"><b>${esc(a.fuente.replace(/_/g,' '))}</b>: ${esc(a.mensaje)} <span class="tenue">(×${a.count}, hace ${hace<2?'poco':hace+'m'})</span></span>
              <button class="btn chico rojo" data-op="alertas-borrar" data-fuente="${esc(a.fuente)}" style="padding:2px 8px">✕</button>
            </div>`;
          }).join('');
          return `<div class="panel" id="panel-alertas">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              <h3 style="margin:0;flex:1">⚠ Alertas de búsqueda (${alertas.length})</h3>
              <button class="btn chico rojo" data-op="alertas-limpiar">Limpiar todas</button>
            </div>
            <p class="tenue" style="font-size:12px;margin:0 0 6px">Fallos detectados en fuentes de búsqueda. Los HTTP 429 se auto-bloquean 1 hora.</p>
            ${filas}
          </div>`;
        })()}
        <div class="panel">
          <h3>⚡ Gestionar</h3>
          <div class="fila-botones" style="flex-wrap:wrap">
            <button class="btn chico primario" data-op="admin-globales">🔑 Claves y códigos</button>
            <button class="btn chico" data-op="admin-subs">💳 Suscripciones</button>
            <button class="btn chico" data-op="admin-modelos">◈ Modelos</button>
          </div>
        </div>
        <div class="panel">
          <h3>💳 Suscripciones</h3>
          <div style="overflow-x:auto">${pintarTablaSuscripciones(d.suscripciones || [])}</div>
        </div>
      `;
      cont.addEventListener('click', ev => {
        const op = ev.target.closest('[data-op]')?.dataset.op;
        if (op === 'admin-globales') hojaAdminGlobales(null, () => hojaAdminDashboard(atras));
        if (op === 'admin-modelos') hojaModelosTareas(() => hojaAdminDashboard(atras));
        if (op === 'admin-salud') hojaAdminSalud(() => hojaAdminDashboard(atras));
        if (op === 'admin-subs') { /* futuro */ }
        if (op === 'alertas-borrar') {
          const fuente = ev.target.closest('[data-fuente]')?.dataset.fuente;
          if (fuente) api(`/api/admin/alertas/${encodeURIComponent(fuente)}`, { metodo: 'DELETE' }).then(() => hojaAdminDashboard(atras)).catch(e => aviso(e.message));
        }
        if (op === 'alertas-limpiar') {
          api('/api/admin/alertas', { metodo: 'DELETE' }).then(() => hojaAdminDashboard(atras)).catch(e => aviso(e.message));
        }
      });
    } catch (e) {
      console.error('[dashboard]', e);
      const el = $('#hoja-cuerpo');
      if (el) el.innerHTML = `<p class="error" style="padding:16px">${esc(e.message || String(e))}</p>`;
    }
  }

  async function hojaAdminSalud(atras = null) {
    abrirHoja('🏥 Salud de proveedores', '<p class="tenue">Cargando…</p>', null, true, atras);
    const cont = $('#hoja-cuerpo');
    try {
      const d = await api('/api/admin/salud');
      const resumen = d?.resumen || {};
      const resultados = d?.resultados || [];
      const badge = e => e === 'sana' ? 'verde' : e === 'degradada' ? 'naranja' : 'rojo';
      const filas = resultados.map(r => `<tr>
        <td><b>${esc(r.nombre || r.id)}</b></td>
        <td><span style="color:var(--${badge(r.estado)})">${esc(r.estado)}</span></td>
        <td>${r.latencia || '—'} ms</td>
        <td>${r.modelosCount || '—'}</td>
      </tr>`).join('');
      cont.innerHTML = `
        <div class="cifras" style="margin-bottom:12px">
          <div class="cifra"><b>${resumen.sanas || 0}</b><small>sanas</small></div>
          <div class="cifra"><b>${resumen.degradadas || 0}</b><small>degradadas</small></div>
          <div class="cifra"><b>${resumen.caidas || 0}</b><small>caídas</small></div>
        </div>
        <div style="overflow-x:auto">
          <table class="tabla-admin">
            <thead><tr><th>Proveedor</th><th>Estado</th><th>Latencia</th><th>Modelos</th></tr></thead>
            <tbody>${filas || '<tr><td colspan="4" class="tenue">Sin datos</td></tr>'}</tbody>
          </table>
        </div>
        <div class="fila-botones" style="margin-top:12px">
          <button class="btn chico primario" id="btn-escanear">🔄 Escanear ahora</button>
          <span id="scan-status" class="tenue"></span>
        </div>`;
      cont.querySelector('#btn-escanear').addEventListener('click', async () => {
        const st = cont.querySelector('#scan-status');
        st.textContent = 'Escaneando…';
        try {
          const r = await api('/api/admin/salud/reevaluar', { metodo: 'POST' });
          st.textContent = `✓ ${r.resumen?.total || 0} verificados`;
          setTimeout(() => hojaAdminSalud(atras), 1000);
        } catch (err) { st.textContent = '✗ ' + err.message; }
      });
    } catch (e) { cont.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
  }

  function pintarTablaSuscripciones(filas) {
    if (!filas.length) return '<p class="tenue">No hay suscripciones.</p>';
    return `<table class="tabla-admin">
      <thead><tr><th>Plan</th><th>Estado</th><th>Periodo fin</th><th>Moneda</th><th>Email</th></tr></thead>
      <tbody>${filas.map(f => `<tr>
        <td>${esc(NOMBRE_PLAN[f.plan] || f.plan)}</td>
        <td><span class="badge-${f.estado}">${esc(f.estado)}</span></td>
        <td>${f.periodo_fin ? new Date(f.periodo_fin).toLocaleDateString() : '—'}</td>
        <td>${(f.moneda || 'USD').toUpperCase()}</td>
        <td>${esc(f.email || '—')}</td>
      </tr>`).join('')}</tbody></table>`;
  }

  function pintarTablaProveedores(filas) {
    if (!filas.length) return '<p class="tenue">No hay claves de usuarios.</p>';
    return `<table class="tabla-admin">
      <thead><tr><th>Proveedor</th><th>Estado</th><th>Detalle</th><th>Creada</th></tr></thead>
      <tbody>${filas.map(f => `<tr>
        <td>${esc(f.proveedor)}</td>
        <td><span class="badge-${f.estado}">${esc(f.estado)}</span></td>
        <td>${esc(f.detalle || '—')}</td>
        <td>${new Date(f.creada).toLocaleDateString()}</td>
      </tr>`).join('')}</tbody></table>`;
  }

  // ── Entrenamiento: datos y modelos propios ───────────────────────────────
  const COLAB = 'https://colab.research.google.com/github/ReserchLab/lab-ia/blob/main/herramientas/entrenar/entrenar.ipynb';

  function descargarArchivo(ruta) {
    const url = new URL(ruta, location.href).href;
    if (app?.descargar) { app.descargar(url); return; }
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function hojaEntrenamiento(atras = null) {
    abrirHoja('Entrenar tu modelo', '<p class="tenue">Contando tus datos…</p>', null, true, atras);
    let d, loras = null, auto = null;
    try {
      d = await api('/api/entrenamiento');
      if (est.estadoServidor?.nube && !est.estadoServidor?.demo) {
        [loras, auto] = await Promise.all([
          api('/api/entrenamiento/modelos').then(r => r.modelos, () => []),
          api('/api/entrenamiento/auto').catch(() => null),
        ]);
      }
    } catch (err) { $('#hoja-cuerpo').innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
    const cifra = (n, t) => `<div class="cifra"><b>${n}</b><small>${t}</small></div>`;
    const archivo = (id, nombre, n, desc) => `<button class="fila-archivo" data-bajar="${id}"${n ? '' : ' disabled'}><span><b>${nombre}</b><small>${desc}</small></span><code>${n}</code></button>`;
    const html = `
      <p class="tenue" style="font-size:13px;margin:0 0 10px">Todo se queda en tu laboratorio.ia hasta que tú lo descargas. Nada se envía a otros servicios.</p>
      <div class="cifras">
        ${cifra(d.respuestas, 'respuestas')}${cifra(d.buenas, '▲ buenas')}${cifra(d.malas, '▼ malas')}
        ${cifra(d.descartadas, 'regeneradas')}${cifra(d.ediciones, 'editadas')}${cifra(d.sinteticos || 0, 'generadas')}
      </div>
      ${auto ? `<div class="panel panel-auto" id="panel-auto">${htmlAuto(auto)}</div>` : ''}
      <div class="panel">
        <h3>1 · Descarga tus datos (JSONL)</h3>
        ${archivo('sft', 'Ajuste supervisado (SFT)', d.sft, 'Todas tus respuestas salvo las ▼, con su contexto y fuentes')}
        ${archivo('sft-valoradas', 'SFT solo ▲', d.sftValoradas, 'Solo las que marcaste como buenas: menos, pero mejores')}
        ${archivo('dpo', 'Preferencias (DPO)', d.dpo, 'Pares mejor/peor: regeneradas, combinaciones y tu elección ★')}
        ${archivo('senales', 'Señales en crudo', d.senales, 'Ediciones, valoraciones y verificación, para analizar')}
        <p class="tenue" style="font-size:12px;margin:8px 0 0">Formato de chat de OpenAI / Hugging Face: sirve para Unsloth, TRL, Axolotl, AutoTrain o el ajuste fino de OpenAI. Mínimo útil: ~50 ejemplos SFT o ~30 pares DPO.</p>
      </div>
      <div class="panel">
        <h3>2 · Entrena gratis en Google Colab</h3>
        <p style="font-size:14px;margin:0 0 6px">El cuaderno sube tu archivo, entrena un adaptador LoRA sobre ${esc(d.bases[0].nombre)} (o Mistral 7B, Gemma) en la GPU gratuita y lo sube a tu Cloudflare.</p>
        <div class="fila-botones"><a class="btn chico rojo" href="${COLAB}" target="_blank" rel="noopener">▶ Abrir cuaderno en Colab</a><a class="btn chico" href="https://github.com/ReserchLab/lab-ia/blob/main/herramientas/entrenar/LEEME.md" target="_blank" rel="noopener">Guía paso a paso</a></div>
      </div>
      ${loras ? `<div class="panel">
        <h3>3 · Usa tu modelo aquí</h3>
        <p class="tenue" style="font-size:13px;margin:0 0 8px">Cuando el cuaderno termine, escribe el nombre del ajuste fino. Aparecerá como ★ en el selector de modelos y podrás combinarlo con los demás.</p>
        <div id="mis-loras">${loras.length ? loras.map(l => `<div class="fila-archivo"><span><b>★ ${esc(l.etiqueta)}</b><small>${esc(l.lora)} · ${esc(l.base)}</small></span><button class="btn chico" data-quitar-lora="${esc(l.lora)}">Quitar</button></div>`).join('') : '<p class="tenue" style="font-size:13px">Aún no tienes modelos propios.</p>'}</div>
        <form id="form-lora" class="campo" style="display:grid;gap:8px;margin-top:10px">
          <select id="lora-base">${d.bases.map(b => `<option value="${esc(b.id)}">${esc(b.nombre)} — ${esc(b.nota)}</option>`).join('')}</select>
          <input id="lora-nombre" placeholder="nombre del ajuste fino (p. ej. mi-lab-v1)" required pattern="[\w.-]{1,80}">
          <input id="lora-etiqueta" placeholder="nombre visible (opcional)">
          <button class="btn chico primario" type="submit">Añadir y probar</button>
          <p id="lora-res" class="tenue" style="font-size:13px;margin:0"></p>
        </form>
      </div>` : `<div class="panel"><h3>3 · Úsalo</h3><p class="tenue" style="font-size:13px;margin:0">En tu laboratorio.ia de Cloudflare el modelo entrenado se añade aquí mismo. En el teléfono, cárgalo en Ollama o LM Studio con el adaptador que descarga el cuaderno.</p></div>`}`;
    $('#hoja-cuerpo').innerHTML = html;
    const cuerpo = $('#hoja-cuerpo');
    // Progreso en vivo mientras la hoja esté abierta.
    clearInterval(est.relojAuto);
    if (auto) {
      est.relojAuto = setInterval(async () => {
        const panel = document.getElementById('panel-auto');
        if (!panel || $('#hoja').hidden) { clearInterval(est.relojAuto); return; }
        if (panel.querySelector('form :focus')) return; // no borrar lo que el usuario escribe
        try { panel.innerHTML = htmlAuto(await api('/api/entrenamiento/auto')); } catch { /* reintenta en el siguiente */ }
      }, 8000);
    }
    cuerpo.onsubmit = async ev => {
      if (ev.target.id !== 'form-auto') return;
      ev.preventDefault();
      const f = ev.target;
      const boton = f.querySelector('button[type=submit]');
      boton.disabled = true;
      boton.textContent = 'Empezando…';
      try {
        const r = await api('/api/entrenamiento/auto', { metodo: 'POST', cuerpo: {
          objetivo: Number(f.querySelector('#auto-objetivo').value), temas: f.querySelector('#auto-temas').value,
          base: f.querySelector('#auto-base').value, nombre: f.querySelector('#auto-nombre').value, epocas: 2,
        } });
        document.getElementById('panel-auto').innerHTML = htmlAuto({ ...auto, trabajo: r.trabajo });
        aviso('Entrenamiento en marcha. Puedes cerrar la app: sigue en tu nube.', 4000);
      } catch (err) { aviso(err.message, 5000); boton.disabled = false; boton.textContent = '✦ Entrenar automáticamente'; }
    };
    cuerpo.onclick = async ev => {
      if (ev.target.closest('[data-auto="cancelar"]') && confirm('¿Cancelar el entrenamiento? Los ejemplos ya generados se conservan.')) {
        const r = await api('/api/entrenamiento/auto', { metodo: 'DELETE' });
        document.getElementById('panel-auto').innerHTML = htmlAuto({ ...auto, trabajo: r.trabajo });
      }
      if (ev.target.closest('[data-auto="nuevo"]')) { auto.trabajo = null; document.getElementById('panel-auto').innerHTML = htmlAuto(auto); }
      if (ev.target.closest('[data-auto="usar"]')) { cargarModelos(); cerrarHoja(); hojaModelo(); }
      if (ev.target.closest('[data-auto="proveedores"]')) hojaProveedores();
      const b = ev.target.closest('[data-bajar]');
      if (b) { descargarArchivo(`/api/entrenamiento/${b.dataset.bajar}.jsonl`); aviso('Descargando…'); }
      const q = ev.target.closest('[data-quitar-lora]');
      if (q && confirm('¿Quitar este modelo de laboratorio.ia? (El ajuste fino sigue en tu Cloudflare.)')) {
        await api(`/api/entrenamiento/modelos/${encodeURIComponent(q.dataset.quitarLora)}`, { metodo: 'DELETE' });
        cargarModelos();
        hojaEntrenamiento();
      }
    };
    cuerpo.querySelector('#form-lora')?.addEventListener('submit', async ev => {
      ev.preventDefault();
      const res = cuerpo.querySelector('#lora-res');
      res.textContent = 'Guardando y probando el modelo…';
      try {
        const r = await api('/api/entrenamiento/modelos', { metodo: 'POST', cuerpo: { base: cuerpo.querySelector('#lora-base').value, lora: cuerpo.querySelector('#lora-nombre').value.trim(), etiqueta: cuerpo.querySelector('#lora-etiqueta').value } });
        cargarModelos();
        aviso(r.prueba?.ok ? 'Tu modelo responde ✓' : 'Guardado, pero aún no responde');
        await hojaEntrenamiento();
        if (!r.prueba?.ok) $('#hoja-cuerpo').insertAdjacentHTML('afterbegin', `<p class="error">Workers AI no encontró o no pudo usar ese ajuste fino: ${esc(r.prueba?.error || '')}. Comprueba el nombre con «npx wrangler ai finetune list».</p>`);
      } catch (err) { res.textContent = err.message; }
    });
  }

  const FASES = [['destilando', 'Generando datos'], ['lanzar', 'Enviando a Kaggle'], ['entrenando', 'Entrenando en GPU'], ['subiendo', 'Subiendo a Workers AI'], ['listo', 'Listo']];

  const duracion = ms => (ms < 3600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : `${Math.round(ms / 360_000) / 10} h`);

  /** Panel del entrenamiento automático: formulario o progreso del trabajo actual. */
  function htmlAuto(a) {
    const t = a.trabajo;
    const activo = t && ['destilando', 'lanzar', 'entrenando', 'subiendo'].includes(t.fase);
    if (t && (activo || t.fase === 'listo' || t.fase === 'error' || t.fase === 'cancelado')) {
      const i = FASES.findIndex(f => f[0] === t.fase);
      const pct = t.fase === 'destilando' && t.objetivo ? Math.round(100 * t.hechos / t.objetivo) : null;
      return `<h3>✦ Entrenamiento automático</h3>
        <ol class="fases">${FASES.map(([id, nom], k) => `<li class="${k < i || t.fase === 'listo' ? 'hecha' : k === i && activo ? 'actual' : ''}">${nom}${id === 'destilando' && t.objetivo ? ` <small>${t.hechos}/${t.objetivo}</small>` : ''}</li>`).join('')}</ol>
        ${pct != null && activo ? `<div class="barra-prog"><i style="width:${pct}%"></i></div><p class="tenue" style="font-size:12px;margin:4px 0 0">${t.hechos ? `faltan ~${duracion((Date.now() - t.creado) / t.hechos * (t.objetivo - t.hechos))} · ` : 'Investigando cada pregunta en varias fuentes… · '}sigue aunque cierres la app.</p>` : ''}
        ${t.fase === 'entrenando' ? '<p class="tenue" style="font-size:13px;margin:6px 0 0">Kaggle entrena en su GPU: suele tardar 20-60 min (más si hay cola).</p>' : ''}
        ${t.fase === 'listo' ? `<p style="margin:8px 0 0">★ <b>${esc(t.lora || t.nombre)}</b> ${t.prueba?.ok ? 'ya responde.' : 'está subido, pero aún no responde: ' + esc(t.prueba?.error || '')}</p>${t.resultado?.muestra ? `<details style="margin-top:6px"><summary class="tenue" style="font-size:13px">Ejemplo de respuesta</summary><div class="instrucciones-skill">${esc(t.resultado.muestra)}</div></details>` : ''}` : ''}
        ${t.fase === 'error' ? `<p class="error" style="margin:8px 0 0">${esc(t.error || 'Error')}</p>` : ''}
        ${t.kaggle?.url ? `<p style="font-size:13px;margin:6px 0 0"><a href="${esc(t.kaggle.url)}" target="_blank" rel="noopener">Ver el trabajo en Kaggle ↗</a></p>` : ''}
        <details class="registro-auto"><summary class="tenue" style="font-size:13px">Registro</summary>${(t.registro || []).slice().reverse().map(r => `<div><small>${new Date(r.t).toLocaleTimeString()}</small> ${esc(r.texto)}</div>`).join('')}</details>
        <div class="fila-botones">${activo ? '<button class="btn chico" data-auto="cancelar">Cancelar</button>' : `${t.fase === 'listo' ? '<button class="btn chico primario" data-auto="usar">Usar mi modelo</button>' : ''}<button class="btn chico" data-auto="nuevo">Entrenar otro</button>`}</div>`;
    }
    const falta = [!a.kaggle && 'tu clave de <b>Kaggle</b> (GPU gratis, 30 h/semana)', !a.cloudflare && 'una clave de <b>Cloudflare API</b> para subir el modelo'].filter(Boolean);
    return `<h3>✦ Entrenar automáticamente</h3>
      <p style="font-size:14px;margin:0 0 8px">laboratorio.ia genera preguntas de tus temas, las responde investigando con fuentes, junta eso con tus conversaciones, entrena en la GPU gratis de Kaggle y sube el modelo a tu nube. Todo solo.</p>
      ${falta.length ? `<p class="error" style="margin:0 0 8px">Falta ${falta.join(' y ')}.</p><div class="fila-botones" style="margin-top:0"><button class="btn chico rojo" data-auto="proveedores">⚿ Añadir claves</button></div>` : `
      <form id="form-auto" class="campo" style="display:grid;gap:8px">
        <label class="tenue" style="font-size:12px">Ejemplos a generar <select id="auto-objetivo"><option value="0">0: solo mis conversaciones</option><option value="60">60 (~1 h)</option><option value="150" selected>150 (~3 h, recomendado)</option><option value="300">300 (~6 h)</option></select></label>
        <label class="tenue" style="font-size:12px">Temas (separados por comas)<textarea id="auto-temas" rows="3">${esc(a.temas.join(', '))}</textarea></label>
        <label class="tenue" style="font-size:12px">Modelo base <select id="auto-base"><option value="@cf/meta/llama-3.2-3b-instruct">Llama 3.2 3B (recomendado)</option><option value="@cf/mistral/mistral-7b-instruct-v0.2-lora">Mistral 7B</option><option value="@cf/google/gemma-7b-it-lora">Gemma 7B</option><option value="@cf/google/gemma-2b-it-lora">Gemma 2B</option></select></label>
        <input id="auto-nombre" placeholder="nombre (p. ej. mi-laboratorio)" value="mi-laboratorio">
        <button class="btn chico rojo" type="submit">✦ Entrenar automáticamente</button>
      </form>`}
      ${t?.fase === 'error' ? `<p class="tenue" style="font-size:12px">Último intento: ${esc(t.error || '')}</p>` : ''}`;
  }

  // ── Memoria del chat ─────────────────────────────────────────────────────
  async function hojaMemoria() {
    if (!est.conv) { aviso('Empieza una conversación: la memoria se crea con los mensajes.'); return; }
    const c = await api(`/api/conversaciones/${est.conv}`);
    const ultimo = [...c.mensajes].reverse().find(m => m.meta?.memoria);
    const refs = c.mensajes.filter(m => m.rol === 'assistant' && m.meta?.fuentes?.length).length;
    abrirHoja('Memoria del chat', `
      <div class="panel" style="margin-top:0">
        <h3>Qué recuerda laboratorio.ia de esta conversación</h3>
        <p style="margin:4px 0;font-size:14px">${c.mensajes.length} mensajes · ${ultimo ? `${ultimo.meta.memoria.literales} enviados completos al modelo` : 'todos enviados completos'}${c.memoria_hasta ? ` · ${c.memoria_hasta} más antiguos resumidos abajo` : ''}</p>
        <p class="tenue" style="font-size:13px;margin:4px 0">Las referencias citadas (${refs} respuestas con fuentes) se recuerdan siempre con su título y enlace exactos, aunque el chat sea largo.</p>
      </div>
      <label class="campo"><span>Memoria resumida${c.memoria_hasta ? '' : ' (aún vacía: el chat cabe entero)'}</span>
        <textarea id="mem-texto" placeholder="Cuando el chat no quepa entero, aquí aparecerá el resumen de lo anterior. También puedes escribir datos que quieras que recuerde.">${esc(c.memoria || '')}</textarea></label>
      <div class="fila-botones"><button class="btn primario" data-op="guardar">Guardar memoria</button><button class="btn" data-op="borrar">Borrar memoria</button></div>`, cuerpo => cuerpo.addEventListener('click', async e => {
      const op = e.target.closest('[data-op]')?.dataset.op;
      if (op === 'guardar') { await api(`/api/conversaciones/${est.conv}`, { metodo: 'PATCH', cuerpo: { memoria: cuerpo.querySelector('#mem-texto').value } }); aviso('Memoria guardada'); cerrarHoja(); }
      if (op === 'borrar' && confirm('¿Borrar la memoria resumida? Se rehará desde el principio en el próximo mensaje.')) { await api(`/api/conversaciones/${est.conv}`, { metodo: 'PATCH', cuerpo: { memoria: '' } }); aviso('Memoria borrada'); cerrarHoja(); }
    }), true);
  }

  // ── Modelos por tarea ────────────────────────────────────────────────────
  async function hojaModelosTareas(atras = null) {
    abrirHoja('Modelos por tarea', '<div class="estado"><span class="matriz">' + '<i></i>'.repeat(9) + '</span>Cargando modelos…</div>', null, true, atras);
    await cargarModelos();
    const opciones = t => {
      const rec = new Set(t.recomendados.map(m => m.id));
      const op = m => `<option value="${esc(m.id)}"${m.id === t.modelo ? ' selected' : ''}>${esc(m.nombre)}${m.contexto ? ` · ${Math.round(m.contexto / 1000)}k` : ''}</option>`;
      return `<option value="auto"${t.modelo === 'auto' ? ' selected' : ''}>Automático (FreeLLMAPI elige)</option>
        ${t.recomendados.length ? `<optgroup label="Recomendados para ${esc(t.nombre.toLowerCase())}">${t.recomendados.map(op).join('')}</optgroup>` : ''}
        <optgroup label="Todos">${est.modelos.texto.filter(m => m.id !== 'auto' && !rec.has(m.id)).map(op).join('')}</optgroup>`;
    };
    const html = `
      <p class="tenue" style="font-size:13px;margin:0 0 6px">Cada tarea usa su modelo cuando en el chat eliges «auto». Si el modelo falla, laboratorio.ia reintenta con el automático.</p>
      <div class="fila-botones" style="margin-top:4px"><button class="btn chico rojo" data-op="recomendar">✦ Usar los recomendados</button><button class="btn chico" data-op="todo-auto">Todo automático</button></div>
      ${est.modelos.error ? `<p class="error">${esc(est.modelos.error)}</p>` : ''}
      ${est.tareas.filter(t => t.id !== 'imagen').map(t => `
        <div class="panel" data-tarea="${t.id}">
          <h3>${esc(t.icono)} ${esc(t.nombre)}</h3>
          <p class="tenue" style="font-size:13px;margin:0 0 8px">${esc(t.descripcion)}</p>
          <label class="campo" style="margin:0"><select data-sel="${t.id}">${opciones(t)}</select></label>
          <div class="fila-botones" style="margin-top:8px;align-items:center"><button class="btn chico" data-probar="${t.id}">Probar</button><span class="tenue" data-res="${t.id}" style="font: 12px var(--mono)"></span></div>
        </div>`).join('')}`;
    abrirHoja(`Modelos por tarea · ${est.modelos.texto.length}`, html, cuerpo => {
      cuerpo.addEventListener('change', async e => {
        const id = e.target.dataset.sel;
        if (!id) return;
        await api('/api/tareas', { metodo: 'PUT', cuerpo: { id, modelo: e.target.value } });
        const t = est.tareas.find(x => x.id === id);
        if (t) t.modelo = e.target.value;
        pintarChips();
        aviso(`${t?.nombre}: ${e.target.value === 'auto' ? 'automático' : nombreModelo(e.target.value)}`);
      });
      cuerpo.addEventListener('click', async e => {
        const op = e.target.closest('[data-op]')?.dataset.op;
        if (op === 'recomendar') {
          const b = e.target.closest('button');
          b.disabled = true;
          b.textContent = 'Probando modelos… (hasta 1 min)';
          try { await api('/api/tareas/recomendar', { metodo: 'POST' }); aviso('Modelos asignados y probados'); } catch (err) { aviso(err.message, 4000); }
          hojaModelosTareas();
          return;
        }
        if (op === 'todo-auto') {
          for (const t of est.tareas) await api('/api/tareas', { metodo: 'PUT', cuerpo: { id: t.id, modelo: 'auto' } });
          hojaModelosTareas();
          return;
        }
        const b = e.target.closest('[data-probar]');
        if (!b) return;
        const id = b.dataset.probar;
        const res = cuerpo.querySelector(`[data-res="${id}"]`);
        const modelo = cuerpo.querySelector(`[data-sel="${id}"]`).value;
        b.disabled = true;
        res.textContent = 'probando…';
        try {
          const r = await api('/api/tareas/probar', { metodo: 'POST', cuerpo: { modelo, tipo: id === 'imagen' ? 'imagen' : 'texto' } });
          res.innerHTML = r.ok
            ? `<span style="color:var(--verde)">● ${(r.ms / 1000).toFixed(1)} s</span> · ${esc(r.modelo || modelo)}${r.respuesta ? ' · «' + esc(r.respuesta) + '»' : ''}`
            : `<span style="color:var(--rojo)">● ${esc(r.error)}</span>`;
        } catch (err) { res.textContent = err.message; }
        b.disabled = false;
      });
    }, true);
  }

  // ── Proveedores de FreeLLMAPI ────────────────────────────────────────────
  async function hojaProveedores(filtro = '') {
    let d;
    try { d = await api('/api/proveedores'); } catch (err) { abrirHoja('Proveedores', `<p class="error">${esc(err.message)}</p>`); return; }
    if (d.sesion !== 'ok') {
      const nueva = d.sesion === 'setup';
      abrirHoja('Proveedores', `
        <div class="panel">
          <h3>${nueva ? 'Crear la cuenta de FreeLLMAPI' : 'Iniciar sesión en FreeLLMAPI'}</h3>
          <p class="tenue" style="font-size:13px;margin:0 0 8px">${nueva ? 'Solo la primera vez. Después se activan solos los proveedores gratis que no piden clave.' : 'La sesión caducó o aún no se ha iniciado. Es la misma cuenta del dashboard y de <code>ia</code>.'}</p>
          <label class="campo"><span>Email</span><input id="pv-email" type="email" autocomplete="username"></label>
          <label class="campo"><span>Contraseña</span><input id="pv-pass" type="password" autocomplete="${nueva ? 'new-password' : 'current-password'}"></label>
          <p id="pv-error" class="error"></p>
          <div class="fila-botones"><button class="btn primario" data-op="entrar">${nueva ? 'Crear cuenta' : 'Entrar'}</button></div>
        </div>`, cuerpo => cuerpo.addEventListener('click', async e => {
        if (e.target.closest('[data-op]')?.dataset.op !== 'entrar') return;
        try {
          const r = await api('/api/proveedores/sesion', { metodo: 'POST', cuerpo: { email: cuerpo.querySelector('#pv-email').value.trim(), password: cuerpo.querySelector('#pv-pass').value } });
          if (r.activados?.length) aviso(`Activados: ${r.activados.join(', ')}`, 4000);
          hojaProveedores();
        } catch (err) { cuerpo.querySelector('#pv-error').textContent = err.message; }
      }), true);
      return;
    }
    const lista = d.proveedores;
    const orden = p => (p.configurado ? 0 : p.sinClave ? 1 : 2);
    // Configuración de FreeLLMAPI (URL y clave)
    let cfg = { url: '', clave: '' };
    try { cfg = await api('/api/usuario/freellmapi-config'); } catch { /* sin cuenta */ }
    const configFreellmapi = `<div class="panel" style="margin-bottom:12px">
      <h3>FreeLLMAPI</h3>
      <p class="tenue" style="font-size:13px;margin:0 0 8px">Servidor local con varios modelos. Por defecto usa <code>http://localhost:31415/v1</code>.</p>
      <label class="campo"><span>URL del servidor</span><input id="flm-url" type="text" placeholder="http://localhost:31415/v1" value="${esc(cfg.url || '')}" style="width:100%;box-sizing:border-box"></label>
      <label class="campo"><span>Clave (si la tiene)</span><input id="flm-clave" type="password" placeholder="sk-…" autocomplete="off" style="width:100%;box-sizing:border-box"></label>
      <div class="fila-botones"><button class="btn chico primario" data-op="guardar-flm">Guardar</button><button class="btn chico" data-op="probar-flm">Probar</button></div>
      <p id="flm-estado" class="tenue" style="font: 12px var(--mono);margin:8px 0 0"></p>
    </div>`;
    const fila = p => `
      <div class="panel prov" data-prov="${p.id}" style="padding:10px 12px;margin:8px 0">
        <button class="opcion" data-abrir="${p.id}" style="padding:4px 0">
          <span class="ic" style="color:var(${p.configurado ? (p.estado === 'sana' || p.estado === 'healthy' ? '--verde' : '--texto') : '--apagado'})">${p.configurado ? '●' : p.sinClave ? '○' : '·'}</span>
          <span class="txt"><span class="nm">${esc(p.nombre)}${p.tipo && p.tipo !== 'chat' ? ` <small class="tenue">· ${esc(p.tipo)}</small>` : ''}</span>
          <span class="ds">${p.configurado ? 'Configurado' + (p.estado ? ' · ' + esc(p.estado) : '') : p.sinClave ? 'Funciona sin clave' : 'Necesita clave'}${p.nota ? ' · ' + esc(p.nota) : ''}</span></span>
        </button>
        <div class="detalle-prov" hidden>
          ${p.enlace ? `<p style="margin:6px 0;font-size:14px">1. Consigue la clave: <a href="${esc(p.enlace)}" target="_blank" rel="noopener">${esc(p.enlace.replace(/^https?:\/\//, ''))}</a></p>` : ''}
          <p style="margin:6px 0;font-size:14px">${p.enlace ? '2. ' : ''}Pégala aquí:</p>
          <div class="fila" style="display:flex;gap:8px"><input type="password" data-clave="${p.id}" placeholder="API key" autocomplete="off" style="flex:1;min-width:0;padding:10px 12px;border-radius:12px;border:1px solid var(--linea2);background:var(--negro)"><button class="btn chico primario" data-guardar="${p.id}">Guardar y probar</button></div>
          <p class="tenue" data-resultado="${p.id}" style="font: 12px var(--mono);margin:8px 0 0">${p.detalle ? esc(p.detalle) : ''}</p>
          ${p.recomendado ? `<p style="font-size:13px;margin:6px 0 0"><span style="color:var(--rojo)">✦</span> ${esc(p.recomendado)}</p>` : ''}
          ${p.propia ? `<div class="fila-botones" style="margin-top:8px"><button class="btn chico" data-quitar="${p.id}">Quitar mi clave</button></div>` : ''}
        </div>
      </div>`;
    const pintar = f => [...lista].filter(p => !f || (p.nombre + p.id + p.nota).toLowerCase().includes(f)).sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre)).map(fila).join('');
    abrirHoja(`Proveedores · ${d.resumen.configured}/${d.resumen.total}`, `
      ${configFreellmapi}
      <p class="tenue" style="font-size:13px;margin:0 0 8px">● configurado · ○ gratis sin clave · toca uno para añadir su clave. ${d.nube ? 'Las claves se guardan cifradas en tu laboratorio.ia (D1) y solo las usas tú.' : 'Las claves se guardan cifradas en FreeLLMAPI.'}</p>
      ${d.nube ? '' : '<div class="fila-botones" style="margin-top:0"><button class="btn chico rojo" data-op="gratis">Activar los gratis sin clave</button></div>'}
      <input class="buscar" id="pv-filtro" type="search" placeholder="Buscar proveedor (groq, gemini, cloudflare…)" value="${esc(filtro)}" style="margin-top:10px">
      <div id="pv-lista">${pintar(filtro)}</div>`, cuerpo => {
      cuerpo.querySelector('#pv-filtro').addEventListener('input', e => { cuerpo.querySelector('#pv-lista').innerHTML = pintar(e.target.value.toLowerCase()); });
      cuerpo.addEventListener('click', async e => {
        const flm = e.target.closest('[data-op="guardar-flm"]');
        if (flm) {
          const url = cuerpo.querySelector('#flm-url').value.trim();
          const clave = cuerpo.querySelector('#flm-clave').value.trim();
          const out = cuerpo.querySelector('#flm-estado');
          if (!url) { out.textContent = 'Pega la URL primero.'; return; }
          try {
            await api('/api/proveedores/clave', { metodo: 'POST', cuerpo: { plataforma: 'freellmapi', clave: url } });
            out.innerHTML = `<span style="color:var(--verde)">●</span> URL guardada`;
          } catch (err) { out.textContent = err.message; }
          return;
        }
        const pt = e.target.closest('[data-op="probar-flm"]');
        if (pt) {
          const url = cuerpo.querySelector('#flm-url').value.trim();
          const out = cuerpo.querySelector('#flm-estado');
          if (!url) { out.textContent = 'Pega la URL primero.'; return; }
          out.textContent = 'Probando…';
          try {
            const r = await fetch(`${url}/models`, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(10_000) });
            if (!r.ok) { out.innerHTML = `<span style="color:var(--rojo)">●</span> HTTP ${r.status}`; return; }
            const d = await r.json();
            const n = (d.data || d.models || []).length;
            out.innerHTML = `<span style="color:var(--verde)">●</span> En línea · ${n} modelos`;
          } catch (err) { out.innerHTML = `<span style="color:var(--rojo)">●</span> ${esc(err.message)}`; }
          return;
        }
        if (e.target.closest('[data-op="gratis"]')) {
          const r = await api('/api/proveedores/gratis', { metodo: 'POST' });
          aviso(r.activados.length ? `Activados: ${r.activados.join(', ')}` : 'Ya estaban todos activos', 4000);
          hojaProveedores();
          return;
        }
        const quitar = e.target.closest('[data-quitar]');
        if (quitar && confirm('¿Quitar esta clave?')) {
          await api(`/api/proveedores/clave/${quitar.dataset.quitar}`, { metodo: 'DELETE' });
          aviso('Clave quitada');
          cargarModelos();
          hojaProveedores();
          return;
        }
        const abrir = e.target.closest('[data-abrir]');
        if (abrir) { const det = abrir.parentElement.querySelector('.detalle-prov'); det.hidden = !det.hidden; return; }
        const g = e.target.closest('[data-guardar]');
        if (!g) return;
        const id = g.dataset.guardar;
        const clave = cuerpo.querySelector(`[data-clave="${id}"]`).value.trim();
        const out = cuerpo.querySelector(`[data-resultado="${id}"]`);
        if (!clave) { out.textContent = 'Pega la clave primero.'; return; }
        g.disabled = true;
        out.textContent = 'Guardando y probando…';
        try {
          const r = await api('/api/proveedores/clave', { metodo: 'POST', cuerpo: { plataforma: id, clave } });
          const ok = r.estado === 'válida';
          out.innerHTML = `<span style="color:var(${ok ? '--verde' : '--rojo'})">●</span> ${esc(r.enmascarada || '')} · ${esc(r.estado)}${r.modelos != null ? ' · ' + r.modelos + ' modelos' : ''}${r.detalle ? ' · ' + esc(r.detalle) : ''}`;
          cuerpo.querySelector(`[data-clave="${id}"]`).value = '';
          cargarModelos();
        } catch (err) { out.textContent = err.message; }
        g.disabled = false;
      });
    }, true);
  }

  // ── Lateral, visor y acciones globales ───────────────────────────────────
  function abrirLateral() { $('#lateral').classList.add('abierta'); $('#velo').hidden = false; }
  function cerrarLateral() { $('#lateral').classList.remove('abierta'); $('#velo').hidden = true; }
  function abrirVisor(src) {
    $('#visor img').src = src;
    $('#visor-guardar').href = src;
    $('#visor').hidden = false;
  }
  $('#visor-guardar').addEventListener('click', e => {
    if (app?.guardarImagen) { e.preventDefault(); app.guardarImagen(new URL($('#visor img').src, location.href).href); }
  });

  document.addEventListener('click', e => {
    const a = e.target.closest('[data-accion]')?.dataset.accion;
    if (!a) return;
    ({
      nueva: nuevaConversacion,
      'abrir-lateral': abrirLateral,
      'cerrar-lateral': cerrarLateral,
      'cerrar-hoja': cerrarHoja,
      'cerrar-visor': () => { $('#visor').hidden = true; },
      'elegir-skill': hojaSkills,
      memoria: hojaMemoria,
      skills: () => { cerrarLateral(); gestorSkills(); },
      ajustes: () => { cerrarLateral(); hojaAjustes(); },
      instrucciones: () => { location.href = '/instrucciones'; },
      fuentes: hojaFuentes,
      combinar: hojaCombinar,
      modelo: hojaModelo,
      'plegar-lateral': plegarLateral,
      adjunto: () => $('#adjunto').click(),
      'admin-dashboard': hojaAdminDashboard,
    })[a]?.();
  });

  window.permisosCambiados = () => { if (!$('#hoja').hidden && $('#hoja-titulo').textContent === 'Ajustes') hojaAjustes(); };

  // Botón «atrás» de Android: cierra lo que esté abierto antes de salir.
  window.cardonAtras = function () {
    if (!$('#visor').hidden) { $('#visor').hidden = true; return true; }
    if (!$('#hoja').hidden) { cerrarHoja(); return true; }
    if ($('#lateral').classList.contains('abierta')) { cerrarLateral(); return true; }
    return false;
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') window.cardonAtras(); });

  iniciar();
})();
