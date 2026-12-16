import { tripCountryCode } from "./trip-country";

/**
 * Per-destination defaults derived from the trip's country (no stored time zone, no new column).
 * `timeZone` is set only for countries with ONE civil time zone (Spain: the mainland zone;
 * Portugal: the mainland zone). Countries with several zones, and countries not listed here,
 * have no trip time zone: "today" then follows the device clock, which is right for a traveler
 * on the road. `center`/`zoom` are the empty-map view.
 */
export type DestinationProfile = {
  timeZone: string | null;
  center: { lat: number; lng: number };
  zoom: number;
};

export const DESTINATION_PROFILES: Record<string, DestinationProfile> = {
  JP: { timeZone: "Asia/Tokyo", center: { lat: 36.2, lng: 138.25 }, zoom: 5 },
  IL: { timeZone: "Asia/Jerusalem", center: { lat: 31.5, lng: 34.9 }, zoom: 7 },
  IT: { timeZone: "Europe/Rome", center: { lat: 42.8, lng: 12.6 }, zoom: 5 },
  TH: { timeZone: "Asia/Bangkok", center: { lat: 15.1, lng: 101 }, zoom: 5 },
  GR: { timeZone: "Europe/Athens", center: { lat: 39.1, lng: 22.9 }, zoom: 6 },
  ES: { timeZone: "Europe/Madrid", center: { lat: 40.2, lng: -3.7 }, zoom: 5 },
  FR: { timeZone: "Europe/Paris", center: { lat: 46.6, lng: 2.4 }, zoom: 5 },
  DE: { timeZone: "Europe/Berlin", center: { lat: 51.2, lng: 10.4 }, zoom: 5 },
  GB: { timeZone: "Europe/London", center: { lat: 54, lng: -2.5 }, zoom: 5 },
  IE: { timeZone: "Europe/Dublin", center: { lat: 53.2, lng: -8 }, zoom: 6 },
  PT: { timeZone: "Europe/Lisbon", center: { lat: 39.6, lng: -8 }, zoom: 6 },
  NL: { timeZone: "Europe/Amsterdam", center: { lat: 52.2, lng: 5.3 }, zoom: 7 },
  BE: { timeZone: "Europe/Brussels", center: { lat: 50.6, lng: 4.6 }, zoom: 7 },
  CH: { timeZone: "Europe/Zurich", center: { lat: 46.8, lng: 8.2 }, zoom: 7 },
  AT: { timeZone: "Europe/Vienna", center: { lat: 47.6, lng: 14.1 }, zoom: 7 },
  CZ: { timeZone: "Europe/Prague", center: { lat: 49.8, lng: 15.5 }, zoom: 7 },
  HU: { timeZone: "Europe/Budapest", center: { lat: 47.2, lng: 19.5 }, zoom: 7 },
  PL: { timeZone: "Europe/Warsaw", center: { lat: 52.1, lng: 19.4 }, zoom: 6 },
  HR: { timeZone: "Europe/Zagreb", center: { lat: 45.1, lng: 15.2 }, zoom: 7 },
  SI: { timeZone: "Europe/Ljubljana", center: { lat: 46.1, lng: 14.8 }, zoom: 8 },
  SK: { timeZone: "Europe/Bratislava", center: { lat: 48.7, lng: 19.5 }, zoom: 7 },
  RO: { timeZone: "Europe/Bucharest", center: { lat: 45.9, lng: 25 }, zoom: 6 },
  BG: { timeZone: "Europe/Sofia", center: { lat: 42.7, lng: 25.5 }, zoom: 7 },
  RS: { timeZone: "Europe/Belgrade", center: { lat: 44, lng: 21 }, zoom: 7 },
  ME: { timeZone: "Europe/Podgorica", center: { lat: 42.7, lng: 19.4 }, zoom: 8 },
  AL: { timeZone: "Europe/Tirane", center: { lat: 41.1, lng: 20.1 }, zoom: 8 },
  MT: { timeZone: "Europe/Malta", center: { lat: 35.9, lng: 14.4 }, zoom: 10 },
  CY: { timeZone: "Asia/Nicosia", center: { lat: 35.1, lng: 33.4 }, zoom: 8 },
  TR: { timeZone: "Europe/Istanbul", center: { lat: 39, lng: 35 }, zoom: 5 },
  GE: { timeZone: "Asia/Tbilisi", center: { lat: 42.3, lng: 43.4 }, zoom: 7 },
  AM: { timeZone: "Asia/Yerevan", center: { lat: 40.2, lng: 45 }, zoom: 8 },
  DK: { timeZone: "Europe/Copenhagen", center: { lat: 56.2, lng: 10 }, zoom: 6 },
  SE: { timeZone: "Europe/Stockholm", center: { lat: 62, lng: 15 }, zoom: 4 },
  NO: { timeZone: "Europe/Oslo", center: { lat: 64.5, lng: 11 }, zoom: 4 },
  FI: { timeZone: "Europe/Helsinki", center: { lat: 64, lng: 26 }, zoom: 4 },
  IS: { timeZone: "Atlantic/Reykjavik", center: { lat: 64.9, lng: -18.6 }, zoom: 6 },
  EE: { timeZone: "Europe/Tallinn", center: { lat: 58.7, lng: 25.5 }, zoom: 7 },
  LV: { timeZone: "Europe/Riga", center: { lat: 56.9, lng: 24.6 }, zoom: 7 },
  LT: { timeZone: "Europe/Vilnius", center: { lat: 55.3, lng: 23.9 }, zoom: 7 },
  EG: { timeZone: "Africa/Cairo", center: { lat: 26.8, lng: 30.8 }, zoom: 5 },
  JO: { timeZone: "Asia/Amman", center: { lat: 31.2, lng: 36.5 }, zoom: 7 },
  AE: { timeZone: "Asia/Dubai", center: { lat: 24.3, lng: 54.4 }, zoom: 7 },
  MA: { timeZone: "Africa/Casablanca", center: { lat: 31.8, lng: -7.1 }, zoom: 5 },
  ZA: { timeZone: "Africa/Johannesburg", center: { lat: -29, lng: 24 }, zoom: 5 },
  KE: { timeZone: "Africa/Nairobi", center: { lat: 0.2, lng: 37.9 }, zoom: 6 },
  TZ: { timeZone: "Africa/Dar_es_Salaam", center: { lat: -6.4, lng: 34.9 }, zoom: 5 },
  IN: { timeZone: "Asia/Kolkata", center: { lat: 22, lng: 79 }, zoom: 4 },
  NP: { timeZone: "Asia/Kathmandu", center: { lat: 28.3, lng: 84 }, zoom: 6 },
  LK: { timeZone: "Asia/Colombo", center: { lat: 7.8, lng: 80.7 }, zoom: 7 },
  MV: { timeZone: "Indian/Maldives", center: { lat: 3.2, lng: 73.2 }, zoom: 6 },
  VN: { timeZone: "Asia/Ho_Chi_Minh", center: { lat: 16, lng: 106 }, zoom: 5 },
  KH: { timeZone: "Asia/Phnom_Penh", center: { lat: 12.6, lng: 104.9 }, zoom: 6 },
  LA: { timeZone: "Asia/Vientiane", center: { lat: 18.2, lng: 103.9 }, zoom: 6 },
  MM: { timeZone: "Asia/Yangon", center: { lat: 21.9, lng: 96 }, zoom: 5 },
  SG: { timeZone: "Asia/Singapore", center: { lat: 1.35, lng: 103.8 }, zoom: 11 },
  MY: { timeZone: "Asia/Kuala_Lumpur", center: { lat: 4.2, lng: 102 }, zoom: 6 },
  PH: { timeZone: "Asia/Manila", center: { lat: 12.9, lng: 122 }, zoom: 5 },
  CN: { timeZone: "Asia/Shanghai", center: { lat: 35, lng: 103 }, zoom: 4 },
  HK: { timeZone: "Asia/Hong_Kong", center: { lat: 22.3, lng: 114.2 }, zoom: 10 },
  TW: { timeZone: "Asia/Taipei", center: { lat: 23.7, lng: 121 }, zoom: 7 },
  KR: { timeZone: "Asia/Seoul", center: { lat: 36.5, lng: 127.9 }, zoom: 6 },
  PE: { timeZone: "America/Lima", center: { lat: -9.2, lng: -75 }, zoom: 5 },
  CO: { timeZone: "America/Bogota", center: { lat: 4.6, lng: -74.1 }, zoom: 5 },
  AR: { timeZone: "America/Argentina/Buenos_Aires", center: { lat: -38.4, lng: -63.6 }, zoom: 4 },
  CU: { timeZone: "America/Havana", center: { lat: 21.5, lng: -79.5 }, zoom: 6 },
  CR: { timeZone: "America/Costa_Rica", center: { lat: 9.7, lng: -83.8 }, zoom: 7 },
  JM: { timeZone: "America/Jamaica", center: { lat: 18.1, lng: -77.3 }, zoom: 8 },
  DO: { timeZone: "America/Santo_Domingo", center: { lat: 18.7, lng: -70.2 }, zoom: 7 },

  // Several time zones: no single zone, so "today" follows the device clock.
  US: { timeZone: null, center: { lat: 39.8, lng: -98.6 }, zoom: 3 },
  CA: { timeZone: null, center: { lat: 56, lng: -96 }, zoom: 3 },
  AU: { timeZone: null, center: { lat: -25.3, lng: 133.8 }, zoom: 3 },
  BR: { timeZone: null, center: { lat: -14.2, lng: -51.9 }, zoom: 3 },
  MX: { timeZone: null, center: { lat: 23.6, lng: -102.5 }, zoom: 4 },
  RU: { timeZone: null, center: { lat: 61.5, lng: 105 }, zoom: 3 },
  ID: { timeZone: null, center: { lat: -2.5, lng: 118 }, zoom: 4 },
  NZ: { timeZone: null, center: { lat: -41, lng: 172.5 }, zoom: 5 },
  CL: { timeZone: null, center: { lat: -35.7, lng: -71.5 }, zoom: 3 },
  KZ: { timeZone: null, center: { lat: 48, lng: 67 }, zoom: 4 },
};

/** Empty-map view when the destination is unknown: the world, not any one country. */
export const WORLD_VIEW = { center: { lat: 25, lng: 10 }, zoom: 3 };

/** IANA time zone of the trip's country, or null (several zones / unknown): use the device zone. */
export function tripTimeZone(destination: string | null | undefined): string | null {
  const code = tripCountryCode(destination);
  return (code && DESTINATION_PROFILES[code]?.timeZone) || null;
}

/** Map view for a day or recommendations map that has nothing to show yet. */
export function tripMapView(destination: string | null | undefined): { center: { lat: number; lng: number }; zoom: number } {
  const code = tripCountryCode(destination);
  const p = code ? DESTINATION_PROFILES[code] : undefined;
  return p ? { center: p.center, zoom: p.zoom } : WORLD_VIEW;
}

/** The device's own IANA time zone (fallback for "today"). */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
