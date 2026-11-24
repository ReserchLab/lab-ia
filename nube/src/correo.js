function partirRemitente(bruto) {
  const m2 = /^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/.exec(bruto || "");
  return m2 ? { nombre: m2[1] || "laboratorio.ia", email: m2[2] } : { nombre: "laboratorio.ia", email: (bruto || "").trim() };
}

async function enviarCorreo(env, { para, asunto, html, texto }) {
  texto = texto || html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const remitente = partirRemitente(env.CORREO_REMITENTE || REMITENTE_POR_DEFECTO);
  if (env.BREVO_API_KEY) {
    const r2 = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { name: remitente.nombre, email: remitente.email },
        to: [{ email: para }],
        subject: asunto,
        htmlContent: html,
        textContent: texto
      })
    });
    if (!r2.ok) {
      const detalle = await r2.text().catch(() => "");
      return { enviado: false, motivo: `Brevo ${r2.status}: ${detalle.slice(0, 300)}` };
    }
    return { enviado: true, via: "brevo" };
  }
  if (env.RESEND_API_KEY) {
    const r2 = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${remitente.nombre} <${remitente.email}>`,
        to: [para],
        subject: asunto,
        html,
        text: texto
      })
    });
    if (!r2.ok) {
      const detalle = await r2.text().catch(() => "");
      return { enviado: false, motivo: `Resend ${r2.status}: ${detalle.slice(0, 300)}` };
    }
    return { enviado: true, via: "resend" };
  }
  return { enviado: false, motivo: "sin BREVO_API_KEY ni RESEND_API_KEY" };
}

function plantillaRecuperar(enlace) {
  return `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#111">
  <h2 style="font-weight:600">Restablecer tu contraseña</h2>
  <p>Pediste recuperar el acceso a <strong>laboratorio.ia</strong>. Pulsa el botón para elegir una
  contraseña nueva. El enlace caduca en <strong>1 hora</strong> y solo sirve una vez.</p>
  <p style="margin:24px 0">
    <a href="${enlace}" style="background:#111;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;display:inline-block">Elegir contraseña nueva</a>
  </p>
  <p style="font-size:13px;color:#666">Si el botón no funciona, copia esta dirección:<br>
  <span style="word-break:break-all">${enlace}</span></p>
  <p style="font-size:13px;color:#666">Si no fuiste tú, ignora este mensaje: tu contraseña no cambia
  hasta que se use el enlace.</p>
  <p style="font-size:12px;color:#999;margin-top:28px">ResearchLab AI</p>
</div>`;
}

let REMITENTE_POR_DEFECTO = "laboratorio.ia <onboarding@resend.dev>";

let hayCorreo = (env) => Boolean(env.BREVO_API_KEY || env.RESEND_API_KEY);

export { enviarCorreo, hayCorreo, plantillaRecuperar };
