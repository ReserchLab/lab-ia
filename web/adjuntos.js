// Adjuntos del chat: PDF, Word (.docx), OpenDocument (.odt), texto/código e imágenes.
// Basado en el módulo de adjuntos de LibreIA. Los documentos se leen EN EL NAVEGADOR con librerías
// de código abierto incluidas en /vendor/documentos (se cargan solo la primera vez que hacen falta):
//   · PDF  → pdf.js de Mozilla (Apache-2.0), con marcas [Página N] para poder citar la página
//   · DOCX → mammoth (BSD-2-Clause)
//   · ODT  → JSZip (MIT), leyendo el content.xml del documento
// Al servidor solo va el texto extraído (más una copia del PDF/imagen para verlo luego en el chat).
(() => {
  const MAX_ADJUNTOS = 5;
  const MAX_BYTES = 25 * 1024 * 1024;
  /** Caracteres de documento por mensaje (el servidor admite 60 000 en total). */
  const MAX_TEXTO = 45000;
  const VENDOR = '/vendor/documentos';

  const EXT_TEXTO = new Set([
    'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'html', 'htm', 'yaml', 'yml', 'toml', 'ini', 'log', 'srt', 'vtt', 'tex', 'bib', 'ris', 'nbib', 'rst',
    'fasta', 'fa', 'fastq', 'gff', 'gtf', 'bed', 'vcf', 'sam', 'pdb', 'mol', 'sdf', 'smi', 'nf', 'config',
    'js', 'mjs', 'ts', 'py', 'ipynb', 'r', 'rmd', 'qmd', 'jl', 'java', 'c', 'h', 'cpp', 'hpp', 'go', 'rs', 'rb', 'php', 'sh', 'bash', 'sql', 'm', 'do', 'sas', 'css',
  ]);
  const ACEPTA = ['.pdf', '.docx', '.odt', '.doc', ...[...EXT_TEXTO].map(e => '.' + e), 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/*'].join(',');

  class ErrorAdjunto extends Error {}

  const extension = n => (n.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '');
  const nuevoId = () => globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);

  function tipoDe(f) {
    const ext = extension(f.name);
    if (f.type.startsWith('image/') && f.type !== 'image/svg+xml') return 'imagen';
    if (ext === 'pdf' || f.type === 'application/pdf') return 'pdf';
    if (ext === 'docx') return 'docx';
    if (ext === 'odt') return 'odt';
    if (EXT_TEXTO.has(ext) || f.type.startsWith('text/')) return 'texto';
    return null;
  }

  function tamanoLegible(b) {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
    return `${(b / 1024 / 1024).toFixed(1)} MB`;
  }

  /** Normaliza espacios sin destruir la estructura (párrafos, listas, tablas en texto). */
  const limpiarTexto = t => String(t || '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();

  // ── carga perezosa de librerías ─────────────────────────────────────────────
  const scripts = new Map();
  function cargarScript(src, global) {
    if (window[global]) return Promise.resolve(window[global]);
    if (!scripts.has(src)) {
      scripts.set(src, new Promise((ok, mal) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => (window[global] ? ok(window[global]) : mal(new Error(`${global} no se cargó`)));
        s.onerror = () => { scripts.delete(src); mal(new ErrorAdjunto('No se pudo cargar el lector de documentos. Revisa tu conexión.')); };
        document.head.appendChild(s);
      }));
    }
    return scripts.get(src);
  }
  let pdfjs = null;
  function cargarPdfjs() {
    pdfjs ??= import(`${VENDOR}/pdf.min.mjs`).then(lib => {
      lib.GlobalWorkerOptions.workerSrc = `${VENDOR}/pdf.worker.min.mjs`;
      return lib;
    }).catch(e => { pdfjs = null; throw new ErrorAdjunto('No se pudo cargar el lector de PDF. Revisa tu conexión.'); });
    return pdfjs;
  }

  // ── PDF ─────────────────────────────────────────────────────────────────────
  async function leerPdf(f, maxTexto, avance) {
    const lib = await cargarPdfjs();
    let doc;
    try {
      doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
    } catch (e) {
      if (e?.name === 'PasswordException') throw new ErrorAdjunto(`«${f.name}» tiene contraseña. Quítala y vuelve a adjuntarlo.`);
      throw new ErrorAdjunto(`No se pudo abrir «${f.name}» (¿está dañado?).`);
    }
    try {
      const partes = [];
      let total = 0;
      let recortado = false;
      let leidas = 0;
      for (let n = 1; n <= doc.numPages; n++) {
        avance?.(`página ${n} de ${doc.numPages}`);
        const pag = await doc.getPage(n);
        const cont = await pag.getTextContent();
        // Une los trozos respetando los saltos de línea que marca pdf.js.
        let linea = '';
        for (const it of cont.items) {
          if (typeof it.str !== 'string') continue;
          linea += it.str + (it.hasEOL ? '\n' : '');
        }
        const t = limpiarTexto(linea);
        if (t) partes.push(`[Página ${n}]\n${t}`);
        total += t.length;
        leidas = n;
        pag.cleanup();
        if (total > maxTexto * 1.2) { recortado = n < doc.numPages; break; }
      }
      const texto = partes.join('\n\n');
      // PDF escaneado (solo imágenes): no hay texto que leer.
      if (texto.replace(/\[Página \d+\]/g, '').trim().length < 30) {
        throw new ErrorAdjunto(`«${f.name}» es un PDF escaneado (sin texto seleccionable). Pásalo por un OCR o exporta el original a PDF con texto.`);
      }
      return { texto, paginas: doc.numPages, paginasLeidas: leidas, recortado };
    } finally {
      doc.destroy();
    }
  }

  // ── Word (.docx) ────────────────────────────────────────────────────────────
  async function leerDocx(f) {
    const mammoth = await cargarScript(`${VENDOR}/mammoth.browser.min.js`, 'mammoth');
    try {
      // A HTML y de ahí a texto con estructura: títulos (#), listas (•) y tablas fila a fila (a | b | c).
      const r = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }, { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })) });
      return { texto: limpiarTexto(htmlATexto(String(r.value || ''))) };
    } catch {
      throw new ErrorAdjunto(`No se pudo leer «${f.name}». Si es un .doc antiguo, guárdalo como .docx o PDF.`);
    }
  }

  function htmlATexto(html) {
    const dom = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    const out = [];
    const celda = el => el.textContent.replace(/\s+/g, ' ').trim();
    const recorrer = n => {
      for (const h of Array.from(n.children)) {
        const t = h.tagName.toLowerCase();
        if (/^h[1-6]$/.test(t)) out.push(`${'#'.repeat(Number(t[1]))} ${celda(h)}\n`);
        else if (t === 'p') { const x = celda(h); if (x) out.push(x + '\n'); }
        else if (t === 'ul' || t === 'ol') Array.from(h.children).forEach((li, i) => out.push(`${t === 'ol' ? `${i + 1}.` : '•'} ${celda(li)}\n`));
        else if (t === 'table') {
          const filas = Array.from(h.querySelectorAll('tr')).map(tr => Array.from(tr.children).map(celda));
          filas.forEach((f, i) => { out.push(`| ${f.join(' | ')} |\n`); if (i === 0 && filas.length > 1) out.push(`|${f.map(() => ' --- ').join('|')}|\n`); });
          out.push('\n');
        } else if (t === 'img') out.push('[imagen]\n');
        else recorrer(h);
      }
    };
    recorrer(dom.body);
    return out.join('');
  }

  // ── OpenDocument (.odt) ────────────────────────────────────────────────────
  async function leerOdt(f) {
    const JSZip = await cargarScript(`${VENDOR}/jszip.min.js`, 'JSZip');
    let xml;
    try {
      const zip = await JSZip.loadAsync(await f.arrayBuffer());
      xml = await zip.file('content.xml').async('string');
    } catch {
      throw new ErrorAdjunto(`No se pudo leer «${f.name}» (OpenDocument).`);
    }
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    const out = [];
    const recorrer = n => {
      for (const h of Array.from(n.childNodes)) {
        if (h.nodeType === Node.TEXT_NODE) out.push(h.textContent || '');
        else if (h.nodeType === Node.ELEMENT_NODE) {
          const nombre = h.localName;
          if (nombre === 's') out.push(' '.repeat(Number(h.getAttribute('text:c')) || 1));
          else if (nombre === 'tab') out.push('\t');
          else if (nombre === 'line-break') out.push('\n');
          else {
            if (nombre === 'list-item') out.push('• ');
            recorrer(h);
            if (nombre === 'p' || nombre === 'h') out.push('\n');
            if (nombre === 'table-cell') out.push(' | ');
            if (nombre === 'table-row') out.push('\n');
          }
        }
      }
    };
    const cuerpo = dom.getElementsByTagNameNS('urn:oasis:names:tc:opendocument:xmlns:office:1.0', 'text')[0];
    if (cuerpo) recorrer(cuerpo);
    return { texto: limpiarTexto(out.join('')) };
  }

  // ── Jupyter: solo celdas y salidas de texto ─────────────────────────────────
  function textoDeNotebook(crudo) {
    try {
      const nb = JSON.parse(crudo);
      return (nb.cells || []).map((c, i) => {
        const src = Array.isArray(c.source) ? c.source.join('') : String(c.source || '');
        const salidas = (c.outputs || []).map(o => (Array.isArray(o.text) ? o.text.join('') : o.text) || (o.data?.['text/plain'] ? [].concat(o.data['text/plain']).join('') : '')).filter(Boolean).join('\n');
        return `# Celda ${i + 1} (${c.cell_type})\n${src}${salidas ? `\n# Salida\n${salidas}` : ''}`;
      }).join('\n\n');
    } catch { return crudo; }
  }

  /**
   * Lee un archivo y devuelve el adjunto listo para el chat.
   * avance(texto) informa del progreso (p. ej. «página 3 de 20»).
   */
  async function leerArchivo(f, { maxTexto = MAX_TEXTO, avance } = {}) {
    const tipo = tipoDe(f);
    if (!tipo) {
      if (extension(f.name) === 'doc') throw new ErrorAdjunto(`«${f.name}» es un Word antiguo (.doc). Guárdalo como .docx o PDF.`);
      throw new ErrorAdjunto(`«${f.name}»: tipo no admitido. Puedes adjuntar PDF, Word (.docx), OpenDocument (.odt), texto, datos, código e imágenes.`);
    }
    if (f.size > MAX_BYTES) throw new ErrorAdjunto(`«${f.name}» pesa ${tamanoLegible(f.size)}; el máximo es ${tamanoLegible(MAX_BYTES)}.`);
    const a = { id: nuevoId(), nombre: f.name.slice(0, 120) || 'archivo', tipo, tamano: f.size, archivo: f };
    if (tipo === 'imagen') return a;
    let extra;
    if (tipo === 'pdf') extra = await leerPdf(f, maxTexto, avance);
    else if (tipo === 'docx') extra = await leerDocx(f);
    else if (tipo === 'odt') extra = await leerOdt(f);
    else {
      const crudo = await f.text();
      extra = { texto: limpiarTexto(extension(f.name) === 'ipynb' ? textoDeNotebook(crudo) : crudo) };
    }
    Object.assign(a, extra);
    if (!a.texto) throw new ErrorAdjunto(`«${f.name}» no tiene texto que leer.`);
    if (a.texto.length > maxTexto) { a.texto = a.texto.slice(0, maxTexto); a.recortado = true; }
    return a;
  }

  /** Lo que se guarda en el mensaje y va al servidor (sin el File). */
  const paraEnviar = a => ({ nombre: a.nombre, tipo: a.tipo, tamano: a.tamano, paginas: a.paginas, paginasLeidas: a.paginasLeidas, recortado: a.recortado || undefined, texto: a.texto, url: a.url || undefined });

  /** Acciones rápidas para documentos científicos. */
  const ACCIONES = [
    { id: 'resumen', etiqueta: 'Resumir', prompt: 'Resume el documento adjunto: objetivo, métodos, resultados principales (con cifras) y conclusiones. Indica la página de cada dato.' },
    { id: 'critica', etiqueta: 'Revisión crítica', prompt: 'Haz una revisión crítica del documento adjunto como revisorx de una revista: diseño y métodos, tamaño de muestra y estadística, posibles sesgos, si las conclusiones se sostienen en los resultados y qué falta. Cita la página de cada punto.' },
    { id: 'datos', etiqueta: 'Extraer datos', prompt: 'Extrae del documento adjunto en una tabla los datos clave: población o muestra, intervenciones o variables, resultados con cifras (efecto, IC, p), y la página donde aparece cada uno.' },
    { id: 'evidencia', etiqueta: 'Buscar evidencia', prompt: 'Identifica las 3 afirmaciones principales del documento adjunto y busca evidencia publicada que las confirme o las contradiga.', motor: 'lab-ciencia' },
    { id: 'redaccion', etiqueta: 'Revisar redacción', prompt: 'Revisa la redacción científica del documento adjunto: claridad, estructura, terminología y errores. Cita cada fragmento y propone cómo mejorarlo.' },
  ];

  window.adjuntos = { MAX_ADJUNTOS, MAX_TEXTO, ACEPTA, ACCIONES, ErrorAdjunto, leerArchivo, paraEnviar, tamanoLegible, tipoDe };
})();
