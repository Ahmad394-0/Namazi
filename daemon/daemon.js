import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getWindowsForDate, getMidpoint } from '../lib/prayerCalc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCATION_FILE = path.join(__dirname, '..', 'data', 'location.json');
const LOCATION_POLL_MS = 60000;

// Standard way to detect Termux from inside a script: Termux exports
// $PREFIX as /data/data/com.termux/files/usr. See
// https://foosel.net/til/how-to-detect-termux-in-a-script/
const isTermux = Boolean(process.env.PREFIX && process.env.PREFIX.includes('com.termux'));

// FAKE_NOW lets dev testing skip waiting real hours for a boundary to
// arrive, per spec section 11. Set FAKE_NOW to an ISO string close to
// a window start or midpoint, e.g.:
//   FAKE_NOW="2026-08-09T13:29:50" node daemon/daemon.js
// The fake clock still advances in real time from that starting point,
// it does not freeze, so scheduling logic still behaves like a real
// clock, just starting from wherever you point it.
const fakeNowClockOffset = process.env.FAKE_NOW
  ? new Date(process.env.FAKE_NOW).getTime() - Date.now()
  : 0;

function getNow() {
  return new Date(Date.now() + fakeNowClockOffset);
}

function capitalize(name) {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

async function loadLocation() {
  const raw = await fs.readFile(LOCATION_FILE, 'utf8');
  const { lat, lng } = JSON.parse(raw);
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    throw new Error('location.json exists but lat/lng are missing or not numbers');
  }
  return { lat, lng };
}

async function waitForLocation() {
  while (true) {
    try {
      return await loadLocation();
    } catch {
      console.log(`no cached location yet, checking again in ${LOCATION_POLL_MS / 1000}s. Open the app once to grant location.`);
      await new Promise(resolve => setTimeout(resolve, LOCATION_POLL_MS));
    }
  }
}

function execFileAsync(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) reject(err);
      else resolve({ stdout, stderr });
    });
  });
}

async function acquireWakeLock() {
  if (!isTermux) return;
  try {
    await execFileAsync('termux-wake-lock', []);
    console.log('termux-wake-lock acquired');
  } catch (err) {
    console.log(`termux-wake-lock failed, notifications will still fire but Doze may delay them: ${err.message}`);
  }
}

async function fireNotification(title, content) {
  if (!isTermux) {
    console.log(`[notification] ${title}: ${content}`);
    return;
  }
  try {
    await execFileAsync('termux-notification', ['--title', title, '--content', content]);
  } catch (err) {
    console.log(`termux-notification failed: ${err.message}`);
  }
}

function buildEventQueue(windows) {
  const events = [];
  for (const w of windows) {
    events.push({
      time: w.start,
      title: `${capitalize(w.name)} has begun`,
      content: `${capitalize(w.name)} time has started.`
    });
    events.push({
      time: getMidpoint(w),
      title: w.name === 'isha' ? 'Isha midpoint' : `${capitalize(w.name)} midpoint`,
      content: w.name === 'isha'
        ? 'Isha time is at its midpoint, the recommended latest time to pray it.'
        : `${capitalize(w.name)} window is halfway through.`
    });
  }
  // The end of the last window (Isha's end) is tomorrow's Fajr start.
  // Firing this doubles as tomorrow's Fajr notification, and scheduling
  // past it is what forces the next loop iteration to recompute for the
  // new calendar date, satisfying the "recompute on day rollover" rule
  // in spec section 6 without needing separate rollover-detection code.
  const last = windows[windows.length - 1];
  events.push({
    time: last.end,
    title: 'Fajr has begun',
    content: 'Fajr time has started.'
  });
  return events.sort((a, b) => a.time - b.time);
}

async function scheduleNext(lat, lng) {
  const now = getNow();
  const windows = getWindowsForDate(lat, lng, now);
  const queue = buildEventQueue(windows);
  const next = queue.find(e => e.time > now);

  if (!next) {
    // Should not happen, the bookend event is always in the future
    // relative to a "now" drawn from the same calendar date. Guard
    // against it anyway rather than crashing the daemon.
    console.log('no future event found for today, retrying in 60s');
    setTimeout(() => scheduleNext(lat, lng), 60000);
    return;
  }

  const delayMs = Math.max(next.time.getTime() - now.getTime(), 0);
  console.log(`sleeping until "${next.title}" at ${next.time.toLocaleString()} (${Math.round(delayMs / 1000)}s)`);

  setTimeout(async () => {
    await fireNotification(next.title, next.content);
    scheduleNext(lat, lng);
  }, delayMs);
}

async function main() {
  console.log(`daemon starting, isTermux=${isTermux}`);
  if (fakeNowClockOffset !== 0) {
    console.log(`FAKE_NOW active, offset from real clock: ${Math.round(fakeNowClockOffset / 1000)}s`);
  }
  await acquireWakeLock();
  const { lat, lng } = await waitForLocation();
  console.log(`location loaded: ${lat}, ${lng}`);
  await scheduleNext(lat, lng);
}

main().catch(err => {
  console.error('daemon crashed:', err);
  process.exit(1);
});
