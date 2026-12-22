// FileForge Pro Service Worker - Offline-First PWA Cache
const CACHE_NAME = 'fileforge-v18';

const STATIC_PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/manifest.json',
  '/pdf.worker.min.mjs',
  '/tesseract/worker.min.js',
  '/tesseract/lang/eng.traineddata.gz',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/favicon.ico',
  '/favicon.png',
];

const TOOL_SLUGS = [
  'fraud-detector',
  'ocr-extract-text',
  'batch-pipeline',
  'scan-to-pdf',
  'merge-pdf',
  'split-pdf',
  'compress-pdf',
  'rotate-pdf',
  'reorder-pdf',
  'pdf-to-images',
  'images-to-pdf',
  'lock-pdf',
  'unlock-pdf',
  'watermark-pdf',
  'page-numbers-pdf',
  'remove-pages-pdf',
  'pdf-metadata',
  'grayscale-pdf',
  'compress-image',
  'convert-image',
  'resize-image',
  'crop-image',
  'rotate-image',
  'image-filters',
  'blur-image',
  'color-palette',
  'image-to-base64',
  'svg-to-png',
  'ppt-to-pdf',
  'word-to-pdf',
  'excel-to-pdf',
  'csv-to-excel',
  'excel-to-csv',
  'json-to-csv',
  'markdown-to-pdf',
  'text-to-pdf',
  'compress-files',
  'zip-files',
  'unzip-files',
  'qr-code-studio',
  'file-hash',
  'file-inspector',
  'password-generator',
  'text-diff',
];

// Explicit user/app message listener for controlled SW activation
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Install: Pre-cache shell, static core assets, and all tool routes safely (non-atomic)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        STATIC_PRECACHE.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
        )
      );

      const toolUrls = TOOL_SLUGS.map((slug) => `/tools/${slug}`);
      await Promise.allSettled(
        toolUrls.map((url) => cache.add(url).catch(() => undefined))
      );
    })
  );
});

// Activate: Purge old cache versions cleanly
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((name) => {
            if (name !== CACHE_NAME) {
              return caches.delete(name);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Fetch: Same-origin offline caching without RSC poisoning or immutable chunk re-fetching
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Only intercept same-origin http/https requests
  if (url.origin !== self.location.origin) return;
  if (!url.protocol.startsWith('http')) return;

  // Never cache Next.js App Router RSC payloads (avoids stale chunk/payload mismatches)
  if (url.searchParams.has('_rsc')) return;

  // 1. Navigation requests (HTML pages): Network-First with offline cache fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedResponse = await caches.match(request);
          if (cachedResponse) return cachedResponse;

          const pathOnly = await caches.match(url.pathname);
          if (pathOnly) return pathOnly;

          const rootFallback = await caches.match('/');
          if (rootFallback) return rootFallback;

          return new Response('FileForge Pro is offline and this view is not cached yet.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        })
    );
    return;
  }

  // 2. Immutable hashed Next.js static chunks: Cache-First (never re-fetch)
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // 3. Static local workers, pdfjs cmaps/fonts/wasm, tesseract wasm/traineddata, icons
  const isStaticAsset =
    url.pathname.startsWith('/pdfjs/') ||
    url.pathname.startsWith('/tesseract/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(?:js|mjs|wasm|bcmap|gz|css|svg|png|ico|ttf|pfb|woff2?)$/i.test(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return networkResponse;
        });
      })
    );
  }
});
