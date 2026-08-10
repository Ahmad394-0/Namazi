import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCurrentPrayerInfo, isValidCoordinate, looksLikePakistan } from './lib/prayerCalc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const LOCATION_FILE = path.join(__dirname, 'data', 'location.json');
const HOST = '127.0.0.1';
const PORT = 3000;

const CONTENT_TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

async function serveStatic(req, res) {
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(PUBLIC_DIR, filePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': CONTENT_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

async function handleGetLocation(req, res) {
  try {
    const data = await fs.readFile(LOCATION_FILE, 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'no cached location' }));
  }
}

// Browsers silently drop any custom User-Agent set from fetch(), so the
// Nominatim reverse-geocode call has to happen here, server-side, not
// in the frontend, or Nominatim's usage policy identification requirement
// can't actually be satisfied.
//
// FIX: this fetch previously had no timeout. If Nominatim is slow,
// rate-limiting, or unreachable, the await would hang indefinitely with
// no error and no timeout, which stalls the entire POST /api/location
// request forever. That leaves the frontend's "Requesting location..."
// screen stuck with nothing to catch and nothing to show. AbortSignal.timeout
// forces this to give up after 5 seconds so the request always completes,
// city just comes back null in the slow/unreachable case.
async function reverseGeocode(lat, lng) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'personal-prayer-app/1.0 (single-user, non-commercial; contact: REPLACE_WITH_YOUR_EMAIL)' },
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) {
      console.log(`geocode: nominatim returned ${response.status}, city will be null`);
      return null;
    }
    const data = await response.json();
    const address = data.address || {};
    return address.city || address.town || address.village || address.county || null;
  } catch (err) {
    console.log(`geocode: nominatim request failed (${err.name}: ${err.message}), city will be null`);
    return null;
  }
}

async function readCachedLocation() {
  try {
    const raw = await fs.readFile(LOCATION_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// ~0.01 degrees is roughly 1km at this latitude, close enough to call
// "still at the same spot" for a personal app that mostly sits still.
// Reusing the last known city avoids re-hitting Nominatim on every
// refresh, which matters because their usage policy treats repeated
// requests from the same client as abusive traffic and can block you.
function isSameLocation(lat1, lng1, lat2, lng2) {
  return Math.abs(lat1 - lat2) < 0.01 && Math.abs(lng1 - lng2) < 0.01;
}

async function handlePostLocation(req, res) {
  try {
    const body = await readJsonBody(req);
    if (!isValidCoordinate(body.lat, body.lng)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'lat must be -90 to 90 and lng must be -180 to 180, both numbers' }));
      return;
    }
    if (!looksLikePakistan(body.lat, body.lng)) {
      console.log(`location warning: (${body.lat}, ${body.lng}) doesn't look like Pakistan, could be a lat/lng swap or genuine travel`);
    }

    const cached = await readCachedLocation();
    const canReuseCity = cached && cached.city &&
      isSameLocation(body.lat, body.lng, cached.lat, cached.lng);
    const city = canReuseCity ? cached.city : await reverseGeocode(body.lat, body.lng);

    const record = { lat: body.lat, lng: body.lng, city, cachedAt: new Date().toISOString() };
    await fs.mkdir(path.dirname(LOCATION_FILE), { recursive: true });
    await fs.writeFile(LOCATION_FILE, JSON.stringify(record, null, 2));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(record));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: String(err) }));
  }
}

async function handlePrayerTimes(req, res) {
  try {
    const raw = await fs.readFile(LOCATION_FILE, 'utf8');
    const { lat, lng } = JSON.parse(raw);
    const info = getCurrentPrayerInfo(lat, lng, new Date());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(info));
  } catch {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'no cached location, POST /api/location first' }));
  }
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/api/location' && req.method === 'GET') return handleGetLocation(req, res);
  if (req.url === '/api/location' && req.method === 'POST') return handlePostLocation(req, res);
  if (req.url === '/api/prayer-times' && req.method === 'GET') return handlePrayerTimes(req, res);
  return serveStatic(req, res);
});

server.listen(PORT, HOST, () => {
  console.log(`listening on http://${HOST}:${PORT}`);
});
