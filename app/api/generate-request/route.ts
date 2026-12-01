import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";

interface GenerateRequestBody {
  reportType?: "light_outage" | "trash_can" | "debris_trash" | string;
  title?: string;
  description?: string;
  lat?: number;
  lng?: number;
  supportsCount?: number;
  wasteType?: string | null;
  createdAt?: string | null;
}

const GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.5-flash",
];

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY no está configurada en el servidor (.env.local).",
      },
      { status: 500 }
    );
  }

  let body: GenerateRequestBody;
  try {
    body = (await request.json()) as GenerateRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Cuerpo de solicitud JSON inválido." },
      { status: 400 }
    );
  }

  const title = (body.title ?? "").trim();
  const description = (body.description ?? "").trim();
  const reportType = body.reportType ?? "light_outage";
  const supportsCount = Number.isFinite(body.supportsCount)
    ? Math.max(1, Number(body.supportsCount))
    : 1;
  const coordsText =
    typeof body.lat === "number" && typeof body.lng === "number"
      ? `${body.lat.toFixed(6)}, ${body.lng.toFixed(6)}`
      : "Barrio Villa Carolina, Barranquilla";

  if (!title) {
    return NextResponse.json(
      { error: "Falta el título del reporte para redactar la solicitud." },
      { status: 400 }
    );
  }

  const today = new Date().toLocaleDateString("es-CO", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const isLighting =
    reportType === "light_outage" || reportType === "no_light";
  const isDebris = reportType === "debris_trash" || reportType === "debris";
  const recipient = isLighting
    ? "Alcaldía Distrital de Barranquilla — Secretaría de Obras Públicas y Concesión de Alumbrado Público de Barranquilla (APBAQ)"
    : "Alcaldía Distrital de Barranquilla — Oficina de Servicios Públicos, Barranquilla Verde y Triple A S.A. E.S.P.";

  const prompt = `Redacta una solicitud ciudadana formal (Derecho de Petición respetuoso conforme al artículo 23 de la Constitución Política de Colombia y la Ley 1755 de 2015) en español claro, conciso y listo para copiar y radicar.

Datos del reporte vecinal:
- Fecha: ${today}
- Ciudad y barrio: Barranquilla, Atlántico — Barrio Villa Carolina
- Destinatario: ${recipient}
- Tipo de reporte: ${
    isLighting
      ? "Falla de alumbrado público / zona oscura con riesgo de seguridad"
      : isDebris
        ? "Acumulación de escombros o basuras en espacio público"
        : "Gestión / instalación de caneca pública de residuos"
  }
- Asunto / Título del reporte: ${title}
- Detalle reportado por vecinos: ${description || "Sin descripción adicional"}
${body.wasteType ? `- Tipo de residuo: ${body.wasteType}` : ""}
- Coordenadas GPS exactas: ${coordsText} (https://www.google.com/maps?q=${coordsText.replace(/\s+/g, "")})
- Respaldo comunitario en VillaConecta: ${supportsCount} vecino(s) reportan verse afectados directamente.

Instrucciones de formato:
- Incluye encabezado con fecha, ciudad y destinatario.
- Incluye Asunto claro, Hechos breves (mencionando ubicación GPS y respaldo vecinal), Petición concreta con solicitud de pronta intervención técnica y espacio final para firma del ciudadano / Junta de Acción Comunal de Villa Carolina (nombre, cédula, teléfono y correo entre corchetes para rellenar).
- No uses bloques Markdown ni asteriscos excesivos; entrega texto limpio listo para pegar en correo o radicado PQRS.`;

  const ai = new GoogleGenAI({ apiKey });
  let lastError = "Error desconocido al consultar Gemini API.";

  for (const model of GEMINI_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
      });

      const text = response.text?.trim();
      if (text) {
        return NextResponse.json({ text, model });
      }
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : "Error al generar la solicitud.";
    }
  }

  return NextResponse.json(
    {
      error: `No se pudo generar la solicitud con Gemini API en este momento. Detalle: ${lastError}`,
    },
    { status: 502 }
  );
}
