import { Coordinates, CalculationMethod, PrayerTimes, Madhab } from 'adhan';

export const HALFWAY_FRACTION = 0.5;
export const PRAYER_ORDER = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

function buildParams() {
  const params = CalculationMethod.Karachi();
  params.madhab = Madhab.Hanafi;
  return params;
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

// Basic sanity check, not a Pakistan-only lock. Section 3 anticipates travel,
// so this never blocks a request, it only lets a caller log a warning when
// coordinates look like an accidental lat/lng swap or bad input, without
// breaking the app for a real trip abroad.
export function isValidCoordinate(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number' &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

// Rough Pakistan bounding box (approximate, sourced from city-level lat/lng
// ranges, not a precise border polygon). This is a soft plausibility check
// only, used for logging a warning, never for rejecting a request.
export function looksLikePakistan(lat, lng) {
  return lat >= 23 && lat <= 37 && lng >= 60 && lng <= 78;
}

export function getWindowsForDate(lat, lng, date) {
  if (!isValidCoordinate(lat, lng)) {
    throw new Error(`invalid coordinates: lat=${lat}, lng=${lng}`);
  }
  const coordinates = new Coordinates(lat, lng);
  const params = buildParams();

  const today = new PrayerTimes(coordinates, date, params);
  const tomorrow = new PrayerTimes(coordinates, addDays(date, 1), params);

  return [
    { name: 'fajr', start: today.fajr, end: today.sunrise },
    { name: 'dhuhr', start: today.dhuhr, end: today.asr },
    { name: 'asr', start: today.asr, end: today.maghrib },
    { name: 'maghrib', start: today.maghrib, end: today.isha },
    { name: 'isha', start: today.isha, end: tomorrow.fajr }
  ];
}

export function getMidpoint(window) {
  const duration = window.end.getTime() - window.start.getTime();
  return new Date(window.start.getTime() + duration * HALFWAY_FRACTION);
}

export function findActiveWindow(windows, now) {
  return windows.find(w => now >= w.start && now < w.end) || null;
}

// Handles the day-rollover edge case: if "now" is before today's Fajr,
// the active window is actually yesterday's Isha, which correctly ends
// at today's Fajr.
// There is a real gap in the window table above: Fajr ends at sunrise,
// Dhuhr does not start until dhuhr, and nothing covers the stretch between
// them. findActiveWindow legitimately returns null there. When that
// happens, "next" carries the upcoming window so a caller can show
// something honest ("Next: Dhuhr, starts 12:14 PM") instead of nothing.
export function getCurrentPrayerInfo(lat, lng, now = new Date()) {
  const todayWindows = getWindowsForDate(lat, lng, now);

  if (now < todayWindows[0].start) {
    const yesterday = addDays(now, -1);
    const yesterdayWindows = getWindowsForDate(lat, lng, yesterday);
    const ishaWindow = yesterdayWindows[yesterdayWindows.length - 1];
    return { current: ishaWindow, next: null, all: yesterdayWindows, dateUsed: yesterday };
  }

  const current = findActiveWindow(todayWindows, now);
  const next = current ? null : (todayWindows.find(w => w.start > now) || null);
  return { current, next, all: todayWindows, dateUsed: now };
}
