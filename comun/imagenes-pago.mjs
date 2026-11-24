var b64aBytes = (b642) => Uint8Array.from(atob(b642), (c2) => c2.charCodeAt(0));

var MODELOS_GEMINI = ["gemini-3.1-flash-image-preview", "gemini-2.5-flash-image", "gemini-2.5-flash-image-preview"];

async function stabilityImage(clave, prompt2, { ancho = 1024, alto = 1024, modelo = "sdxl-v1.0" } = {}) {
  const url = modelo === "sd3.5-large" ? "https://api.stability.ai/v2beta/stable-image/generate/sd3.5-large" : "https://api.stability.ai/v2beta/stable-image/generate/sdxl-v1.0";
  const r2 = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${clave}`, Accept: "image/*" },
    body: new FormData().append("prompt", prompt2).append("width", String(ancho)).append("height", String(alto)).append("output_format", "png"),
    signal: AbortSignal.timeout(18e4)
  });
  if (!r2.ok) {
    const t2 = await r2.text().catch(() => "");
    throw new Error(`Stability AI: HTTP ${r2.status} ${t2.slice(0, 200)}`);
  }
  return { datos: new Uint8Array(await r2.arrayBuffer()), tipo: r2.headers.get("content-type") || "image/png", modelo: `stability/${modelo}` };
}

async function qwenImage(clave, prompt2, { ancho = 1024, alto = 1024, modelo = "qwen-image" } = {}) {
  const r2 = await fetch("https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${clave}`,
      "Content-Type": "application/json",
      "X-DashScope-Async": "enable"
    },
    body: JSON.stringify({
      model: modelo,
      input: { prompt: prompt2 },
      parameters: { size: `${ancho}*${alto}`, n: 1 }
    }),
    signal: AbortSignal.timeout(18e4)
  });
  if (!r2.ok) {
    const t2 = await r2.text().catch(() => "");
    throw new Error(`Qwen-Image: HTTP ${r2.status} ${t2.slice(0, 200)}`);
  }
  const d2 = await r2.json().catch(() => ({}));
  const result = d2.output?.results?.[0];
  if (!result?.url) throw new Error("Qwen-Image: sin URL en respuesta");
  const imgR = await fetch(result.url, { signal: AbortSignal.timeout(6e4) });
  if (!imgR.ok) throw new Error(`Qwen-Image: HTTP ${imgR.status}`);
  const datos = new Uint8Array(await imgR.arrayBuffer());
  return { datos, tipo: result.mime_type || "image/png", modelo: `alibaba/${modelo}` };
}

function proporcion(ancho, alto) {
  const r2 = ancho / alto;
  return r2 > 1.3 ? "16:9" : r2 < 0.77 ? "9:16" : "1:1";
}

async function nanoBanana(clave, prompt2, { ancho = 1024, alto = 1024, modelo } = {}) {
  const errores = [];
  for (const m2 of modelo ? [modelo] : MODELOS_GEMINI) {
    const r2 = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m2}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": clave },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt2 }] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: proporcion(ancho, alto) } }
      }),
      signal: AbortSignal.timeout(18e4)
    });
    const d2 = await r2.json().catch(() => ({}));
    if (r2.status === 404) {
      errores.push(`${m2}: no existe`);
      continue;
    }
    if (!r2.ok) throw new Error(`Nano Banana: ${d2.error?.message || `HTTP ${r2.status}`}`);
    const parte = (d2.candidates?.[0]?.content?.parts || []).find((p2) => p2.inlineData?.data);
    if (!parte) throw new Error(`Nano Banana no devolvió imagen${d2.candidates?.[0]?.finishReason ? ` (${d2.candidates[0].finishReason})` : ""}`);
    return { datos: b64aBytes(parte.inlineData.data), tipo: parte.inlineData.mimeType || "image/png", modelo: `google/${m2}` };
  }
  throw new Error(`Nano Banana: ningún modelo disponible (${errores.join(" · ")})`);
}

async function gptImage(clave, prompt2, { ancho = 1024, alto = 1024, modelo = "gpt-image-1-mini", calidad = "medium" } = {}) {
  const size = ancho > alto * 1.3 ? "1536x1024" : alto > ancho * 1.3 ? "1024x1536" : "1024x1024";
  const r2 = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${clave}` },
    body: JSON.stringify({ model: modelo, prompt: prompt2, size, quality: calidad, n: 1 }),
    signal: AbortSignal.timeout(18e4)
  });
  const d2 = await r2.json().catch(() => ({}));
  if (!r2.ok) throw new Error(`GPT Image: ${d2.error?.message || `HTTP ${r2.status}`}`);
  const b642 = d2.data?.[0]?.b64_json;
  if (!b642) throw new Error("GPT Image no devolvió imagen");
  return { datos: b64aBytes(b642), tipo: "image/png", modelo: `openai/${modelo}` };
}

async function generarDePago(claves, modelo, prompt2, opciones) {
  const intentos = modelo === "premium" ? [
    ...claves.google ? ["google/nano-banana"] : [],
    ...claves.openai ? ["openai/gpt-image-1"] : [],
    ...claves.stability ? ["stability/sdxl-v1.0"] : [],
    ...claves.alibaba ? ["alibaba/qwen-image"] : []
  ] : [modelo];
  if (!intentos.length) return null;
  const errores = [];
  for (const m2 of intentos) {
    try {
      if (m2 === "google/nano-banana") {
        if (!claves.google) throw new Error("falta la clave de Google AI Studio");
        return await nanoBanana(claves.google, prompt2, opciones);
      }
      if (m2.startsWith("openai/")) {
        if (!claves.openai) throw new Error("falta la clave de OpenAI");
        return await gptImage(claves.openai, prompt2, { ...opciones, modelo: m2.slice(7), calidad: m2.endsWith("mini") ? "medium" : "high" });
      }
      if (m2.startsWith("stability/")) {
        if (!claves.stability) throw new Error("falta la clave de Stability AI");
        return await stabilityImage(claves.stability, prompt2, { ...opciones, modelo: m2.slice(10) });
      }
      if (m2.startsWith("alibaba/")) {
        if (!claves.alibaba) throw new Error("falta la clave de Alibaba DashScope");
        return await qwenImage(claves.alibaba, prompt2, { ...opciones, modelo: m2.slice(9) });
      }
    } catch (e2) {
      errores.push(e2.message);
    }
  }
  throw Object.assign(new Error(`No se pudo generar la imagen de pago: ${errores.join(" · ")}`), { imagen: true });
}

var esDePago = (m2) => m2 === "premium" || m2 === "google/nano-banana" || m2?.startsWith("openai/gpt-image") || m2?.startsWith("stability/") || m2?.startsWith("alibaba/");

export { esDePago, generarDePago };
