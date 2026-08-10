import { Coordinates, CalculationMethod, PrayerTimes, Madhab } from 'adhan';
import * as calc from './lib/prayerCalc.js';

const LAT = 31.5204;
const LNG = 74.3587;
const TZ = 'Asia/Karachi';

function fmt(d) {
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
}

console.log('--- Test 1: windows for a fixed August date, chronological order, Asia/Karachi ---');
const testDate = new Date('2026-08-09T12:00:00Z');
const windows = calc.getWindowsForDate(LAT, LNG, testDate);
windows.forEach(w => console.log(`${w.name}: ${fmt(w.start)} -> ${fmt(w.end)}`));

let chronological = true;
for (let i = 0; i < windows.length; i++) {
  if (windows[i].start >= windows[i].end) chronological = false;
  if (i > 0 && windows[i].start < windows[i - 1].end) chronological = false;
}
console.log('Chronological order correct:', chronological);

console.log('\n--- Test 2: current prayer detection at various times (Asia/Karachi clock times) ---');
const testTimes = [
  '2026-08-09T00:30:00+05:00', // 00:30 PKT, should be isha (yesterday rollover)
  '2026-08-09T05:00:00+05:00', // 05:00 PKT, should be fajr
  '2026-08-09T13:00:00+05:00', // 13:00 PKT, should be dhuhr
  '2026-08-09T17:00:00+05:00', // 17:00 PKT, should be asr
  '2026-08-09T20:00:00+05:00', // 20:00 PKT, should be maghrib or isha
  '2026-08-09T22:00:00+05:00'  // 22:00 PKT, should be isha
];
testTimes.forEach(t => {
  const now = new Date(t);
  const info = calc.getCurrentPrayerInfo(LAT, LNG, now);
  if (!info.current) {
    console.log(`${t} -> NO MATCH FOUND (bug)`);
  } else {
    console.log(`${t} -> ${info.current.name} (${fmt(info.current.start)} -> ${fmt(info.current.end)})`);
  }
});

console.log('\n--- Test 3: midpoint calculation sanity ---');
const ishaWindow = windows[4];
const midpoint = calc.getMidpoint(ishaWindow);
console.log(`isha: ${fmt(ishaWindow.start)} -> ${fmt(ishaWindow.end)}, midpoint: ${fmt(midpoint)}`);
console.log('Midpoint falls strictly between start and end:', midpoint > ishaWindow.start && midpoint < ishaWindow.end);

console.log('\n--- Test 4: Hanafi Asr should be later than Shafi Asr ---');
const coords = new Coordinates(LAT, LNG);
const hanafiParams = CalculationMethod.Karachi();
hanafiParams.madhab = Madhab.Hanafi;
const shafiParams = CalculationMethod.Karachi();
shafiParams.madhab = Madhab.Shafi;
const hanafiTimes = new PrayerTimes(coords, testDate, hanafiParams);
const shafiTimes = new PrayerTimes(coords, testDate, shafiParams);
console.log('Hanafi Asr:', fmt(hanafiTimes.asr));
console.log('Shafi Asr:', fmt(shafiTimes.asr));
console.log('Hanafi later than Shafi:', hanafiTimes.asr > shafiTimes.asr);

console.log('\n--- Test 5: day rollover, yesterday isha end should equal today fajr start ---');
const yesterday = new Date('2026-08-08T12:00:00Z');
const yesterdayWindows = calc.getWindowsForDate(LAT, LNG, yesterday);
console.log('yesterday isha end:', fmt(yesterdayWindows[4].end));
console.log('today fajr start:', fmt(windows[0].start));
console.log('Match:', yesterdayWindows[4].end.getTime() === windows[0].start.getTime());
