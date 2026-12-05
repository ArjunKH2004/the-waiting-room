// Weather outside the lounge window. Each visitor sees the weather where they are (roughly,
// from their connection), or one they pick in Options. Dependency-free: used by the server
// (to turn a forecast into a kind) and the client (to draw it).

export const WEATHER = {
  clear: { label: 'Clear' },
  cloudy: { label: 'Cloudy' },
  fog: { label: 'Fog' },
  drizzle: { label: 'Drizzle' },
  rain: { label: 'Rain' },
  storm: { label: 'Thunderstorm' },
  snow: { label: 'Snow' },
};
export const WEATHER_KINDS = Object.keys(WEATHER);

/** A WMO weather code (as Open-Meteo reports it) -> { kind, intensity 0..1 }. */
export function weatherFromCode(code) {
  const c = Number(code);
  if (!Number.isFinite(c)) return null;
  if (c <= 1) return { kind: 'clear', intensity: 0 };
  if (c <= 3) return { kind: 'cloudy', intensity: c === 3 ? 1 : 0.5 };
  if (c === 45 || c === 48) return { kind: 'fog', intensity: 1 };
  if (c >= 51 && c <= 57) return { kind: 'drizzle', intensity: c >= 55 ? 0.5 : 0.3 };
  if (c >= 61 && c <= 67) return { kind: 'rain', intensity: c === 61 || c === 66 ? 0.5 : c === 63 ? 0.75 : 1 };
  if (c >= 71 && c <= 77) return { kind: 'snow', intensity: c === 71 ? 0.5 : c === 73 ? 0.75 : 1 };
  if (c >= 80 && c <= 82) return { kind: 'rain', intensity: c === 80 ? 0.55 : c === 81 ? 0.8 : 1 };
  if (c === 85 || c === 86) return { kind: 'snow', intensity: c === 85 ? 0.6 : 1 };
  if (c >= 95) return { kind: 'storm', intensity: 1 };
  return { kind: 'cloudy', intensity: 0.5 };
}

/** Words for the weather, e.g. "Light rain". */
export function weatherWords(kind, intensity = 1) {
  if (kind === 'rain') return intensity < 0.6 ? 'Light rain' : intensity < 0.9 ? 'Rain' : 'Heavy rain';
  if (kind === 'snow') return intensity < 0.6 ? 'Light snow' : 'Snow';
  if (kind === 'cloudy') return intensity < 0.8 ? 'Partly cloudy' : 'Overcast';
  return WEATHER[kind]?.label || 'Clear';
}
