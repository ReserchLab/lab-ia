import { extractText, getDocumentProxy } from "unpdf";

import * as import_mammoth__ns from "mammoth";
const import_mammoth = { default: import_mammoth__ns.default ?? import_mammoth__ns };

async function leerPDF(buffer) {
  try {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const doc = await getDocumentProxy(bytes);
    const { text } = await extractText(doc, { mergePages: true });
    return text?.trim() || "";
  } catch (e2) {
    console.warn("[pdf] No se pudo leer:", e2.message);
    return null;
  }
}

async function leerWord(buffer) {
  try {
    const result = await import_mammoth.default.extractRawText({ buffer });
    return result.value?.trim() || "";
  } catch (e2) {
    return null;
  }
}

async function procesarArchivo(buffer, nombre, tipoMime) {
  const ext = nombre?.split(".").pop()?.toLowerCase() || "";
  if (tipoMime === "application/pdf" || ext === "pdf") {
    const texto = await leerPDF(buffer);
    if (texto === null) return { error: "No se pudo leer este PDF (puede estar cifrado, escaneado sin texto, o dañado). Conviértelo a .docx/.txt o usa uno con texto seleccionable.", tipo: "pdf", nombre };
    return { texto, tipo: "pdf", nombre };
  }
  if (tipoMime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || ext === "docx") {
    return { texto: await leerWord(buffer), tipo: "docx", nombre };
  }
  if (ext === "doc") {
    return { error: "Los archivos .doc antiguos no están soportados. Conviértelo a .docx.", tipo: "doc", nombre };
  }
  if (tipoMime?.startsWith("text/") || ["txt", "md", "csv", "json", "xml", "html", "htm"].includes(ext)) {
    try {
      const texto = new TextDecoder().decode(buffer);
      return { texto: texto.trim(), tipo: ext, nombre };
    } catch {
      return { error: "No se pudo leer el texto del archivo.", tipo: ext, nombre };
    }
  }
  if (tipoMime?.startsWith("image/")) {
    return {
      texto: `![${esc(nombre)}](${nombre})`,
      tipo: "imagen",
      nombre,
      info: { mimeType: tipoMime }
    };
  }
  return { error: `Tipo de archivo no soportado: ${tipoMime || ext}`, tipo: ext, nombre };
}

// Solo páginas públicas http(s): impide que el servidor lea localhost, redes privadas o metadatos (SSRF).
function urlSegura(texto) {
  let u;
  try { u = new URL(String(texto || "").trim()); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || /\.(localhost|local|internal|localdomain)$/.test(h)) return null;
  if (h.includes(":")) return null;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return null;
  }
  return u;
}

async function leerUrl(url, max = 5e4) {
  const destino = urlSegura(url);
  if (!destino) return { error: "URL no permitida: solo páginas públicas http(s)", url };
  try {
    const res = await fetch(destino.href, {
      redirect: "manual",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; laboratorio.ia/1.0; +https://laborator-ia.pages.dev)"
      },
      signal: AbortSignal.timeout(15e3)
    });
    if (res.status >= 300 && res.status < 400) return { error: "Redirección no seguida por seguridad", url };
    if (!res.ok) return { error: `HTTP ${res.status}`, url };
    const tipo = res.headers.get("content-type") || "";
    let texto = "";
    if (tipo.includes("html")) {
      const html = await res.text();
      texto = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, " ").replace(/<header[^>]*>[\s\S]*?<\/header>/gi, " ").replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, " ").replace(/<aside[^>]*>[\s\S]*?<\/aside>/gi, " ").replace(/<\/(p|div|li|h\d|tr|section|article|td|th)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
    } else if (tipo.includes("text")) {
      texto = await res.text();
    } else {
      return { error: "Tipo de contenido no soportado para scraping", url, tipo };
    }
    return { texto: texto.slice(0, max), url };
  } catch (e2) {
    return { error: e2.message || "Error al cargar la URL", url };
  }
}

async function procesarURLs(urls) {
  const resultados = [];
  for (const url of urls) {
    resultados.push(await leerUrl(url));
  }
  return resultados;
}

export { procesarArchivo, procesarURLs };
