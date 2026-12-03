const CACHE_NAME = "villaconecta-v4";
const TILE_CACHE_NAME = "villaconecta-osm-tiles-v1";

const PRECACHE_URLS = [
  "/",
  "/manifest.json",
  "/logo.png",
  "/logo-mark.png",
  "/icon-192x192.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/apple-touch-icon.png",
];

// Villa Carolina (Barranquilla) bounding box with comfortable margin for offline map tiles
const VILLA_TILE_BOUNDS = {
  south: 11.0155,
  north: 11.0275,
  west: -74.823,
  east: -74.8075,
};
const VILLA_TILE_ZOOMS = [15, 16, 17];

// Clean 256x256 fallback tile (never shows broken-image icon when a tile isn't cached offline)
const FALLBACK_TILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" fill="#eef4f6"/><path d="M 64 0 V 256 M 128 0 V 256 M 192 0 V 256 M 0 64 H 256 M 0 128 H 256 M 0 192 H 256" stroke="#dde7ec" stroke-width="1"/></svg>`;

function createFallbackTileResponse() {
  return new Response(FALLBACK_TILE_SVG, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function lngToTileX(lng, zoom) {
  return Math.floor(((lng + 180) / 360) * Math.pow(2, zoom));
}

function latToTileY(lat, zoom) {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      Math.pow(2, zoom)
  );
}

function buildVillaCarolinaTileUrls() {
  const urls = [];
  for (const z of VILLA_TILE_ZOOMS) {
    const xMin = lngToTileX(VILLA_TILE_BOUNDS.west, z);
    const xMax = lngToTileX(VILLA_TILE_BOUNDS.east, z);
    const yMin = latToTileY(VILLA_TILE_BOUNDS.north, z);
    const yMax = latToTileY(VILLA_TILE_BOUNDS.south, z);

    for (let x = xMin; x <= xMax; x += 1) {
      for (let y = yMin; y <= yMax; y += 1) {
        urls.push(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`);
      }
    }
  }
  return urls;
}

function isOsmTileRequest(url) {
  return (
    (url.hostname === "tile.openstreetmap.org" ||
      url.hostname.endsWith(".tile.openstreetmap.org")) &&
    /^\/\d+\/\d+\/\d+\.png$/i.test(url.pathname)
  );
}

function canonicalTileUrl(url) {
  return `https://tile.openstreetmap.org${url.pathname}`;
}

let precachingTilesPromise = null;

async function precacheVillaCarolinaTiles() {
  if (precachingTilesPromise) return precachingTilesPromise;

  precachingTilesPromise = (async () => {
    try {
      const cache = await caches.open(TILE_CACHE_NAME);
      const urls = buildVillaCarolinaTileUrls();
      const missing = [];

      for (const tileUrl of urls) {
        const existing = await cache.match(tileUrl);
        if (!existing) {
          missing.push(tileUrl);
        }
      }

      if (missing.length === 0) return;

      // Gentle batched downloads (4 at a time) so background precache stays lightweight (~1.5-2.5 MB total)
      const batchSize = 4;
      for (let i = 0; i < missing.length; i += batchSize) {
        const batch = missing.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (tileUrl) => {
            try {
              const res = await fetch(tileUrl, { mode: "cors" });
              if (res && (res.ok || res.type === "opaque")) {
                await cache.put(tileUrl, res.clone());
              }
            } catch {
              try {
                const opaqueRes = await fetch(tileUrl, { mode: "no-cors" });
                if (opaqueRes) {
                  await cache.put(tileUrl, opaqueRes.clone());
                }
              } catch {
                // Ignore individual tile fetch failures while offline/flaky
              }
            }
          })
        );
        if (i + batchSize < missing.length) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
    } catch {
      // Ignore cache quota or network errors
    } finally {
      precachingTilesPromise = null;
    }
  })();

  return precachingTilesPromise;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== TILE_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "PRECACHE_VILLA_TILES") {
    event.waitUntil(precacheVillaCarolinaTiles());
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // OpenStreetMap tiles: CacheFirst with canonical URL key + clean SVG fallback offline
  if (isOsmTileRequest(url)) {
    const cacheKey = canonicalTileUrl(url);
    event.respondWith(
      caches.open(TILE_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(cacheKey);
        if (cached) {
          return cached;
        }

        try {
          const networkRes = await fetch(request);
          if (networkRes && (networkRes.ok || networkRes.type === "opaque")) {
            cache.put(cacheKey, networkRes.clone()).catch(() => undefined);
            return networkRes;
          }
          return createFallbackTileResponse();
        } catch {
          return createFallbackTileResponse();
        }
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Never cache dynamic API routes
  if (url.pathname.startsWith("/api/")) return;

  // Navigation requests: network-first, fallback to cached app shell so "Sin señal" works offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          return (await caches.match("/")) || Response.error();
        })
    );
    return;
  }

  // Static images & icons: cache-first with background refresh
  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname.endsWith(".png") ||
    url.pathname.endsWith(".svg") ||
    url.pathname === "/manifest.json"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
    return;
  }

  // Next.js JS/CSS chunks & other same-origin GET: network-first with cache fallback
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});

// Web Push: show native notification when a new VillaNoticias event is published
self.addEventListener("push", (event) => {
  let payload = {
    title: "📢 Nuevo evento en Villa Carolina",
    body: "Toca para ver los detalles en VillaNoticias.",
    icon: "/icon-192x192.png",
    badge: "/icon-192x192.png",
    url: "/?tab=noticias",
    tag: "villaconecta-event",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/icon-192x192.png",
      badge: payload.badge || "/icon-192x192.png",
      tag: payload.tag || "villaconecta-event",
      renotify: true,
      vibrate: [150, 80, 150],
      data: {
        url: payload.url || "/?tab=noticias",
        eventId: payload.eventId || null,
      },
    })
  );
});

// Notification click: focus open VillaConecta window on VillaNoticias or open new window
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) ||
    "/?tab=noticias";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          if (
            client.url.startsWith(self.location.origin) &&
            "focus" in client
          ) {
            await client.focus();
            client.postMessage({ type: "OPEN_TAB", tab: "noticias" });
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
