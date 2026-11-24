// Exporta una respuesta a PDF (documento HTML que imprime el motor del navegador o de Android)
// y a Markdown. El PDF siempre va en papel claro, con el logo, el enlace al chat y las referencias.
(() => {
  const esc = window.escaparHtml;
  const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="34" height="34" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#000"/><g fill="#f2f2f2"><circle cx="150" cy="150" r="20"/><circle cx="150" cy="206" r="20"/><circle cx="150" cy="262" r="20"/><circle cx="150" cy="318" r="20"/><circle cx="150" cy="374" r="20"/><circle cx="206" cy="374" r="20"/><circle cx="262" cy="374" r="20"/><circle cx="262" cy="150" r="20"/><circle cx="318" cy="150" r="20"/><circle cx="318" cy="206" r="20"/><circle cx="318" cy="262" r="20"/><circle cx="318" cy="318" r="20"/></g><circle cx="374" cy="374" r="26" fill="#ff2d2d"/></svg>';

  const fechaLarga = d => d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });

  function nombreArchivo(titulo, ext) {
    const base = (titulo || 'respuesta').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'respuesta';
    return `laboratorio-ia-${base}-${new Date().toISOString().slice(0, 10)}.${ext}`;
  }

  function veredicto(v) {
    if (!v || v.error) return '';
    const ok = v.enlaces.filter(e => e.ok).length;
    const marca = v.estado === 'verificada' ? 'Verificada' : v.estado === 'parcial' ? 'Parcialmente verificada' : 'Requiere revisión';
    const afirm = v.afirmaciones ? ` · afirmaciones respaldadas ${v.afirmaciones.filter(a => a.veredicto === 'respaldada').length}/${v.afirmaciones.length}` : '';
    return `${marca} · enlaces y DOI comprobados ${ok}/${v.enlaces.length}${afirm}`;
  }

  /** d = { pregunta, contenido, extendida, fuentes, verificacion, lab, modelo, enlace, fecha } */
  function html(d) {
    const fecha = d.fecha || new Date();
    const titulo = (d.pregunta || 'Respuesta').replace(/\s+/g, ' ').trim();
    const tituloCorto = titulo.length > 140 ? titulo.slice(0, 137) + '…' : titulo;
    const limpiar = h => h.replace(/<button class="copiar"[^>]*>.*?<\/button>/g, '');
    const cuerpo = limpiar(window.renderMd(d.contenido || '', d.fuentes));
    const extendida = d.extendida ? limpiar(window.renderMd(d.extendida, d.fuentes)) : '';
    const fuentes = d.fuentes || [];
    const ver = veredicto(d.verificacion);
    const base = location.origin;
    return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<title>${esc(nombreArchivo(titulo, 'pdf').replace(/\.pdf$/, ''))}</title>
<link rel="stylesheet" href="${base}/fuentes/fuentes.css">
<style>
  @page { size: A4; margin: 22mm 20mm 20mm;
    @bottom-left { content: "laboratorio.ia · ${esc(fechaLarga(fecha))}"; font: 7.5pt 'Space Mono', monospace; color: #8a8a8a; }
    @bottom-right { content: counter(page) " / " counter(pages); font: 7.5pt 'Space Mono', monospace; color: #8a8a8a; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { background: #fff; margin: 0; }
  body { color: #161616; font: 10.5pt/1.62 Charter, 'Iowan Old Style', 'Source Serif Pro', Georgia, 'Times New Roman', serif; }
  .cab { display: flex; align-items: center; gap: 12px; padding-bottom: 10px; border-bottom: 2px solid #111; }
  .marca { font: 700 13pt 'Space Mono', monospace; letter-spacing: .14em; }
  .marca i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #ff2d2d; margin: 0 4px 2px; }
  .lema { font: 7.5pt 'Space Mono', monospace; color: #777; letter-spacing: .06em; text-transform: uppercase; }
  .cab .der { margin-left: auto; text-align: right; font: 8pt/1.5 'Space Mono', monospace; color: #555; }
  .tipo { margin: 26px 0 6px; font: 700 7.5pt 'Space Mono', monospace; letter-spacing: .18em; text-transform: uppercase; color: #d61f1f; }
  h1.titulo { font: 600 19pt/1.25 'Space Grotesk', system-ui, sans-serif; margin: 0 0 12px; letter-spacing: -.01em; }
  .ficha { display: grid; grid-template-columns: auto 1fr; gap: 3px 14px; font: 8.5pt/1.5 'Space Mono', monospace; color: #444;
    border-left: 3px solid #ff2d2d; background: #f6f6f3; padding: 9px 12px; margin: 0 0 22px; }
  .ficha b { color: #111; font-weight: 700; }
  .ficha a { color: #c41a1a; word-break: break-all; }
  .cuerpo { text-align: justify; hyphens: auto; }
  .cuerpo h1, .cuerpo h2, .cuerpo h3, .cuerpo h4 { font-family: 'Space Grotesk', system-ui, sans-serif; text-align: left; line-height: 1.3; break-after: avoid; }
  .cuerpo h1 { font-size: 15pt; margin: 22px 0 8px; }
  .cuerpo h2 { font-size: 13pt; margin: 20px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #ddd; }
  .cuerpo h3 { font-size: 11.5pt; margin: 16px 0 4px; }
  .cuerpo h4 { font-size: 10.5pt; margin: 14px 0 4px; }
  .cuerpo p { margin: 0 0 9px; orphans: 3; widows: 3; }
  .cuerpo ul, .cuerpo ol { margin: 0 0 10px; padding-left: 22px; }
  .cuerpo li { margin: 2px 0; }
  .cuerpo blockquote { margin: 10px 0; padding: 4px 14px; border-left: 3px solid #bbb; color: #444; font-style: italic; }
  .cuerpo a { color: #c41a1a; text-decoration: none; }
  .cuerpo a.cita { font: 700 7pt 'Space Mono', monospace; vertical-align: super; line-height: 0; padding: 0 1px; }
  .cuerpo a.cita::before { content: "["; } .cuerpo a.cita::after { content: "]"; }
  .cuerpo code { font: 8.8pt 'Space Mono', monospace; background: #f1f1ee; padding: 1px 4px; border-radius: 3px; }
  .cuerpo pre { background: #f6f6f3; border: 1px solid #e2e2dd; border-radius: 4px; padding: 10px 12px; white-space: pre-wrap; word-break: break-word; break-inside: avoid; text-align: left; }
  .cuerpo pre code { background: none; padding: 0; font-size: 8.3pt; line-height: 1.5; }
  .cuerpo pre .lenguaje { display: block; font: 700 7pt 'Space Mono', monospace; letter-spacing: .1em; text-transform: uppercase; color: #999; margin-bottom: 4px; }
  .cuerpo table { border-collapse: collapse; width: 100%; margin: 12px 0 14px; font: 9pt/1.45 'Space Grotesk', system-ui, sans-serif; text-align: left; break-inside: avoid; }
  .cuerpo thead th { border-top: 1.5px solid #111; border-bottom: 1px solid #111; padding: 5px 8px; font-weight: 700; }
  .cuerpo td { padding: 4px 8px; border-bottom: 1px solid #e3e3e3; vertical-align: top; }
  .cuerpo tbody tr:last-child td { border-bottom: 1.5px solid #111; }
  .cuerpo hr { border: 0; border-top: 1px solid #ddd; margin: 16px 0; }
  .cuerpo img { max-width: 100%; }
  .sep { margin: 26px 0 10px; font: 700 7.5pt 'Space Mono', monospace; letter-spacing: .18em; text-transform: uppercase; color: #d61f1f; border-top: 1px solid #ddd; padding-top: 12px; }
  .refs { break-before: auto; margin-top: 28px; }
  .refs h2 { font: 700 12pt 'Space Grotesk', system-ui, sans-serif; margin: 0 0 8px; padding-bottom: 4px; border-bottom: 2px solid #111; }
  .refs ol { list-style: none; padding: 0; margin: 0; font-size: 9pt; line-height: 1.45; }
  .refs li { display: grid; grid-template-columns: 30px 1fr; margin: 0 0 7px; break-inside: avoid; }
  .refs .n { font: 700 8pt 'Space Mono', monospace; color: #d61f1f; }
  .refs .det { color: #555; }
  .refs a { color: #c41a1a; word-break: break-all; font: 7.8pt 'Space Mono', monospace; text-decoration: none; }
  .verif { margin-top: 14px; font: 8.3pt 'Space Mono', monospace; color: #333; background: #f6f6f3; padding: 7px 10px; border-left: 3px solid #1f9d55; }
  .colofon { margin-top: 30px; padding-top: 10px; border-top: 1px solid #ddd; font: 7.8pt/1.55 'Space Mono', monospace; color: #777; display: flex; gap: 12px; align-items: flex-start; }
  .colofon a { color: #c41a1a; word-break: break-all; }
  .colofon svg { flex: none; width: 22px; height: 22px; }
</style></head>
<body>
  <header class="cab">
    ${LOGO}
    <div><div class="marca">LABORATORIO<i></i>IA</div><div class="lema">De científicxs, para científicxs</div></div>
    <div class="der">${esc(fechaLarga(fecha))}<br>${esc(d.lab || 'Respuesta')}</div>
  </header>

  <div class="tipo">Informe de consulta</div>
  <h1 class="titulo">${esc(tituloCorto)}</h1>
  <div class="ficha">
    ${titulo !== tituloCorto ? `<b>Consulta</b><span>${esc(titulo)}</span>` : ''}
    <b>Tipo de lab</b><span>${esc(d.lab || '—')}${d.modelo ? ` · ${esc(d.modelo)}` : ''}</span>
    <b>Fecha</b><span>${esc(fecha.toLocaleString('es'))}</span>
    ${fuentes.length ? `<b>Fuentes</b><span>${fuentes.length} referencias citadas</span>` : ''}
    ${d.enlace ? `<b>Chat</b><a href="${esc(d.enlace)}">${esc(d.enlace)}</a>` : ''}
  </div>

  <main class="cuerpo">${cuerpo}</main>
  ${extendida ? `<div class="sep">Versión extendida</div><main class="cuerpo">${extendida}</main>` : ''}

  ${fuentes.length ? `<section class="refs"><h2>Referencias</h2><ol>${fuentes.map(f => `
    <li><span class="n">[${f.n}]</span><div><b>${esc(f.titulo || '')}</b>${f.fuente || f.detalle ? `. <span class="det">${esc([f.fuente, f.detalle].filter(Boolean).join(' · '))}</span>` : ''}${f.url ? `<br><a href="${esc(f.url)}">${esc(f.url)}</a>` : ''}</div></li>`).join('')}
  </ol>${ver ? `<div class="verif">✓ Verificación automática: ${esc(ver)}</div>` : ''}</section>` : ''}

  <footer class="colofon">
    ${LOGO}
    <div>Generado con laboratorio.ia${d.enlace ? ` · <a href="${esc(d.enlace)}">${esc(d.enlace)}</a>` : ` · <a href="${esc(base)}">${esc(base)}</a>`}<br>
    Respuesta elaborada por modelos de lenguaje: puede contener errores. Verifica las fuentes antes de citarla o tomar decisiones.</div>
  </footer>
</body></html>`;
  }

  function markdown(d) {
    const fecha = d.fecha || new Date();
    const titulo = (d.pregunta || 'Respuesta').replace(/\s+/g, ' ').trim();
    const partes = [
      `# ${titulo}`,
      '',
      `> **laboratorio.ia** · ${d.lab || 'Respuesta'}${d.modelo ? ` · ${d.modelo}` : ''} · ${fecha.toLocaleString('es')}`,
      d.enlace ? `> Chat: ${d.enlace}` : null,
      '',
      d.contenido || '',
    ];
    if (d.extendida) partes.push('', '---', '', '## Versión extendida', '', d.extendida);
    if (d.fuentes?.length) {
      partes.push('', '## Referencias', '');
      for (const f of d.fuentes) partes.push(`${f.n}. **${f.titulo || ''}**${f.fuente || f.detalle ? ` — ${[f.fuente, f.detalle].filter(Boolean).join(' · ')}` : ''}${f.url ? `. <${f.url}>` : ''}`);
      const ver = veredicto(d.verificacion);
      if (ver) partes.push('', `_Verificación automática: ${ver}_`);
    }
    partes.push('', '---', `_Generado con laboratorio.ia (${location.origin}). Puede contener errores: verifica las fuentes._`, '');
    return partes.filter(x => x !== null).join('\n');
  }

  window.exportarRespuesta = { html, markdown, nombreArchivo };
})();
