import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import * as webpush from "web-push";

interface NewEventNotificationBody {
  eventId?: string;
  title?: string;
  startsAt?: string | null;
  location?: string | null;
  isImportant?: boolean;
}

interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

function formatEventDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Bogota",
  });
}

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
  const vapidSubject =
    process.env.VAPID_SUBJECT || "mailto:contacto@villaconecta.app";

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json(
      {
        error:
          "Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor para enviar notificaciones push.",
      },
      { status: 503 }
    );
  }

  if (!vapidPublicKey || !vapidPrivateKey) {
    return NextResponse.json(
      {
        error:
          "Faltan las llaves VAPID (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).",
      },
      { status: 503 }
    );
  }

  // Verify caller is an authenticated Admin
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!token) {
    return NextResponse.json(
      { error: "Se requiere sesión de administrador." },
      { status: 401 }
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);

  if (userError || !user) {
    return NextResponse.json(
      { error: "Token de sesión inválido o expirado." },
      { status: 401 }
    );
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || profile?.role !== "admin") {
    return NextResponse.json(
      { error: "Solo los administradores pueden enviar alertas globales." },
      { status: 403 }
    );
  }

  let body: NewEventNotificationBody;
  try {
    body = (await request.json()) as NewEventNotificationBody;
  } catch {
    return NextResponse.json(
      { error: "Cuerpo JSON inválido." },
      { status: 400 }
    );
  }

  const cleanTitle = (body.title ?? "").trim();
  if (!cleanTitle) {
    return NextResponse.json(
      { error: "El título del evento es obligatorio." },
      { status: 400 }
    );
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const { data: subscriptions, error: fetchErr } = await supabaseAdmin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth");

  if (fetchErr) {
    return NextResponse.json(
      { error: `Error leyendo suscripciones: ${fetchErr.message}` },
      { status: 500 }
    );
  }

  const rows = (subscriptions ?? []) as PushSubscriptionRow[];
  if (rows.length === 0) {
    return NextResponse.json({
      sent: 0,
      failed: 0,
      removed: 0,
      total: 0,
    });
  }

  const formattedDate = formatEventDate(body.startsAt);
  const cleanLocation = (body.location ?? "").trim();
  const detailParts = [formattedDate, cleanLocation].filter(Boolean);

  const notificationPayload = JSON.stringify({
    title: body.isImportant
      ? `🚨 Evento Importante: ${cleanTitle}`
      : `📢 Nuevo evento: ${cleanTitle}`,
    body:
      detailParts.length > 0
        ? `${detailParts.join(" · ")} — Toca para ver en VillaNoticias`
        : "Villa Carolina · Toca para ver todos los detalles en VillaNoticias",
    icon: "/icon-192x192.png",
    badge: "/icon-192x192.png",
    url: "/?tab=noticias",
    eventId: body.eventId ?? null,
    tag: body.eventId ? `villaconecta-event-${body.eventId}` : "villaconecta-event",
  });

  const expiredEndpoints: string[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    rows.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          notificationPayload
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(sub.endpoint);
        }
      }
    })
  );

  let removed = 0;
  if (expiredEndpoints.length > 0) {
    const { error: deleteErr } = await supabaseAdmin
      .from("push_subscriptions")
      .delete()
      .in("endpoint", expiredEndpoints);

    if (!deleteErr) {
      removed = expiredEndpoints.length;
    }
  }

  return NextResponse.json({
    sent,
    failed,
    removed,
    total: rows.length,
  });
}
