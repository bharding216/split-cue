/**
 * Formatting helpers for MCP tool responses.
 *
 * Replicates pace/distance formatting from the SplitCue app so ChatGPT
 * receives human-readable values alongside raw numbers.
 */

/** Format pace as "M:SS/mi" from decimal minutes per mile. */
export function formatPace(paceMinPerMile: number | null | undefined): string | null {
  if (paceMinPerMile == null || !isFinite(paceMinPerMile)) return null;
  const m = Math.floor(paceMinPerMile);
  const s = Math.round((paceMinPerMile - m) * 60);
  return `${m}:${s.toString().padStart(2, '0')}/mi`;
}

/** Format pace as "M:SS/km" from decimal minutes per km. */
export function formatPaceKm(paceMinPerKm: number | null | undefined): string | null {
  if (paceMinPerKm == null || !isFinite(paceMinPerKm)) return null;
  const m = Math.floor(paceMinPerKm);
  const s = Math.round((paceMinPerKm - m) * 60);
  return `${m}:${s.toString().padStart(2, '0')}/km`;
}

/** Format milliseconds as "Hh Mm Ss" or "Mm Ss". */
export function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Format meters to miles, rounded to 2 decimal places. */
export function metersToMiles(meters: number | null | undefined): number | null {
  if (meters == null) return null;
  return Math.round((meters / 1609.344) * 100) / 100;
}

/** Format meters to km, rounded to 2 decimal places. */
export function metersToKm(meters: number | null | undefined): number | null {
  if (meters == null) return null;
  return Math.round((meters / 1000) * 100) / 100;
}

/** Format a unix timestamp (ms) as an ISO 8601 string. */
export function formatTimestamp(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

/** Format weather conditions to a readable summary. */
export function formatWeather(weather: {
  conditionCode: string;
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windSpeedKph: number;
}): string {
  const tempF = Math.round(weather.temperatureC * 9 / 5 + 32);
  const feelsF = Math.round(weather.feelsLikeC * 9 / 5 + 32);
  const humPct = Math.round(weather.humidity * 100);
  const windMph = Math.round(weather.windSpeedKph * 0.621371);
  return `${weather.conditionCode}, ${tempF}°F (feels like ${feelsF}°F), ${humPct}% humidity, wind ${windMph} mph`;
}
