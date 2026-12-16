import { useEffect, useState } from "react";
import { dateKeyInTimeZone } from "@/lib/documents-by-date";
import { tripTimeZone } from "@/lib/destination-profile";
import { useTrip } from "@/hooks/use-trip";

const CHECK_MS = 60_000;

/**
 * Today's date (YYYY-MM-DD) on the trip's clock: the time zone of the trip's country when it has
 * exactly one (Japan: Asia/Tokyo, Italy: Europe/Rome), else the device's zone. Not UTC.
 * Re-checked every minute and when the page becomes visible, so it rolls over at the trip's midnight.
 */
export function useTripTodayKey(): string {
  const { data: trip } = useTrip();
  const timeZone = tripTimeZone(trip?.destination_country);
  const [key, setKey] = useState(() => dateKeyInTimeZone(new Date(), timeZone));
  useEffect(() => {
    const check = () => setKey(dateKeyInTimeZone(new Date(), timeZone));
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [timeZone]);
  return key;
}
