import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { hebDate } from "@/lib/format";
import { useCurrentWeather, useDayWeather } from "@/hooks/use-weather";
import { WeatherIcon } from "@/components/WeatherIcon";
import { WEATHER_LABELS_HE, weatherForecastUrl } from "@/lib/weather";
import { useOnline } from "@/hooks/use-online";
import type { LatLng } from "@/lib/coords";
import { tripCountryCode } from "@/lib/weather-location";
import { getDestinationPhoto, PLACE_NOT_FOUND } from "@/lib/places.functions";
import { useCoverUrl } from "@/hooks/use-trip-cover";
import {
  browserDestPlaceStorage,
  forgetDestPlace,
  readDestPlace,
  rememberDestPlace,
} from "@/lib/destination-place-cache";
import ambienceImage from "@/assets/travel-ambience.jpg";
import { Info, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/BottomSheet";

export function ActiveTripHero({
  title,
  dayNumber,
  daysTotal,
  date,
  city,
  weatherLocation,
  weatherPoint: storedWeatherPoint = null,
  photoLocation,
  imageUrls,
  fallbackBackground,
  destination,
  tripId = null,
  coverPath = null,
}: {
  title: string;
  dayNumber: number | null;
  daysTotal: number;
  date: string;
  city: string | null;
  weatherLocation: string | null;
  /** Coordinates of today's stop / tonight's hotel; preferred over geocoding the label. */
  weatherPoint?: LatLng | null;
  photoLocation: string | null;
  imageUrls: string[];
  fallbackBackground: string;
  destination?: string | null;
  tripId?: string | null;
  /** trips.cover_photo_path: the uploaded cover comes first, with no Google request at all. */
  coverPath?: string | null;
}) {
  const [loadedImageUrl, setLoadedImageUrl] = useState<string | null>(null);
  const [dayImagesExhausted, setDayImagesExhausted] = useState(false);
  const [ambienceFailed, setAmbienceFailed] = useState(false);
  const [attributionOpen, setAttributionOpen] = useState(false);
  const imageKey = imageUrls.join("|");
  const isOnline = useOnline();
  const fetchDestinationPhoto = useServerFn(getDestinationPhoto);

  const destinationTerm = destination?.trim() || null;
  const photoLocationTerm = photoLocation?.trim() || null;
  const cover = useCoverUrl(tripId, coverPath);
  // While the cover is being signed its url is null and the theme background shows.
  const coverActive = !!coverPath && !cover.failed;

  useEffect(() => {
    let cancelled = false;
    setLoadedImageUrl(null);
    setDayImagesExhausted(false);
    const candidates = imageKey ? imageKey.split("|") : [];
    if (candidates.length === 0) setDayImagesExhausted(true);
    const loadAt = (index: number) => {
      if (cancelled) return;
      if (index >= candidates.length) {
        setDayImagesExhausted(true);
        return;
      }
      const url = candidates[index];
      if (!url) return;
      const image = new Image();
      image.onload = () => {
        if (!cancelled) setLoadedImageUrl(url);
      };
      image.onerror = () => loadAt(index + 1);
      image.src = url;
    };
    loadAt(0);
    return () => {
      cancelled = true;
    };
  }, [imageKey]);

  const { data: destinationPhoto } = useQuery({
    queryKey: ["destination-photo", destinationTerm, photoLocationTerm],
    enabled: !coverActive && dayImagesExhausted && isOnline && !!destinationTerm,
    retry: false,
    // Memory only ("destination-photo" is never persisted): Google photo URIs are short-lived.
    gcTime: 60 * 60 * 1000,
    staleTime: 60 * 60 * 1000,
    queryFn: async () => {
      const storage = browserDestPlaceStorage();
      const placeId = readDestPlace(storage, destinationTerm, photoLocationTerm);
      const ask = (id: string | null) =>
        fetchDestinationPhoto({
          data: { city: photoLocationTerm, destination: destinationTerm!, placeId: id },
        });
      let result = await ask(placeId);
      if (placeId && result.error === PLACE_NOT_FOUND) {
        forgetDestPlace(storage, destinationTerm, photoLocationTerm);
        result = await ask(null);
      }
      if (!result.error && result.placeId && result.placeId !== placeId) {
        rememberDestPlace(storage, destinationTerm, photoLocationTerm, result.placeId);
      }
      return result;
    },
  });

  const [destinationPhotoFailed, setDestinationPhotoFailed] = useState(false);
  const destinationUrl =
    !coverActive && dayImagesExhausted && !destinationPhotoFailed
      ? (destinationPhoto?.url ?? null)
      : null;

  useEffect(() => {
    setDestinationPhotoFailed(false);
  }, [destinationPhoto?.url]);

  const backgroundUrl = coverActive
    ? cover.url
    : (loadedImageUrl ??
      destinationUrl ??
      (dayImagesExhausted && !ambienceFailed ? ambienceImage : null));
  const showsPlacesPhoto = !coverActive && !loadedImageUrl && !!destinationUrl;
  const attributions = showsPlacesPhoto ? destinationPhoto?.attributions ?? [] : [];

  const reliableWeatherLocation = weatherLocation?.trim() || null;
  const weatherPlace = { point: storedWeatherPoint, countryCode: tripCountryCode(destination) };
  const forecast = useDayWeather(reliableWeatherLocation, date, weatherPlace);
  const current = useCurrentWeather(reliableWeatherLocation, null, weatherPlace);
  const condition = forecast?.condition ?? current?.condition ?? null;
  const temperature = forecast?.tempMax ?? current?.temp ?? null;
  const weatherLabel = condition ? WEATHER_LABELS_HE[condition] : null;
  // Link to the same coordinates as the data actually displayed (forecast first, like temperature).
  const weatherPoint = forecast ?? current;
  const forecastUrl = weatherPoint ? weatherForecastUrl(weatherPoint.lat, weatherPoint.lng) : null;
  const showWeather = !!reliableWeatherLocation && (temperature != null || !!condition);

  return (
    <>
      <section
        className="relative isolate flex overflow-hidden rounded-2xl px-4 py-4 text-primary-foreground shadow-sm sm:px-5 sm:py-5"
        style={backgroundUrl ? undefined : { backgroundColor: "var(--warning-foreground)", backgroundImage: fallbackBackground }}
      >
        {backgroundUrl && (
          <img
            src={backgroundUrl}
            alt=""
            className="absolute inset-0 -z-20 h-full w-full object-cover"
            onError={() => {
              if (coverActive) cover.onError();
              else if (destinationUrl && backgroundUrl === destinationUrl)
                setDestinationPhotoFailed(true);
              else if (backgroundUrl === ambienceImage) setAmbienceFailed(true);
            }}
          />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-l from-warning-foreground/85 via-warning-foreground/45 to-transparent" />

        <div className="flex w-full min-w-0 flex-col gap-5">
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="break-words text-[25px] font-bold leading-tight text-primary-foreground drop-shadow-sm">
                {title}
              </h1>
              <p className="mt-0.5 break-words text-[12px] leading-snug text-primary-foreground/85">
                {dayNumber ? `יום ${dayNumber} מתוך ${daysTotal}` : "היום בטיול"} · {hebDate(date)}
                {city ? ` · ${city}` : ""}
              </p>
            </div>

            {showWeather && (
              <a
                href={forecastUrl ?? undefined}
                target={forecastUrl ? "_blank" : undefined}
                rel={forecastUrl ? "noreferrer" : undefined}
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-primary-foreground/25 bg-foreground/35 px-3 text-[12px] text-primary-foreground backdrop-blur-sm"
                aria-label={`${temperature != null ? `${temperature} מעלות` : "מזג אוויר"}${weatherLabel ? `, ${weatherLabel}` : ""}, ${reliableWeatherLocation}`}
              >
                <WeatherIcon condition={condition ?? "unknown"} size="sm" />
                <span className="min-w-0">
                  {temperature != null ? <span className="font-semibold tabular-nums" dir="ltr">{temperature}°</span> : weatherLabel && <span className="font-medium">{weatherLabel}</span>}
                  <span className="mr-1.5 inline-block max-w-24 truncate align-middle font-medium">{reliableWeatherLocation}</span>
                </span>
              </a>
            )}
          </div>

          <div className="flex min-h-11 items-end justify-end">
            {showsPlacesPhoto && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setAttributionOpen(true)}
                aria-label="פרטי התמונה והצלם"
                className="h-11 w-11 min-h-11 shrink-0 border-0 bg-transparent p-0 text-primary-foreground/65 shadow-none hover:bg-transparent hover:text-primary-foreground focus-visible:ring-primary-foreground"
              >
                <Info aria-hidden="true" className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </section>

      <BottomSheet open={attributionOpen} onOpenChange={setAttributionOpen} title="פרטי התמונה">
        {destinationUrl && (
          <div className="space-y-4 pb-2">
            <img
              src={destinationUrl}
              alt="תמונת היעד המוצגת בפתיחת הטיול"
              className="aspect-[16/10] w-full rounded-lg object-cover"
            />

            <div className="space-y-3">
              {attributions.map((attribution, index) => (
                <div key={`${attribution.name}-${index}`} className="flex min-w-0 items-center gap-3">
                  {attribution.photoUri && (
                    <img
                      src={attribution.photoUri}
                      alt=""
                      className="h-10 w-10 shrink-0 rounded-full object-cover"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">צילום</p>
                    {attribution.uri ? (
                      <a
                        href={attribution.uri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-foreground hover:text-primary"
                      >
                        <span className="break-words">{attribution.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      </a>
                    ) : (
                      <p className="py-2 text-sm font-medium text-foreground">{attribution.name}</p>
                    )}
                  </div>
                </div>
              ))}

              {destinationPhoto?.googleMapsUri ? (
                <Button variant="outline" className="w-full" asChild>
                  <a href={destinationPhoto.googleMapsUri} target="_blank" rel="noreferrer">
                    הצגת התמונה ב־Google Maps
                    <ExternalLink aria-hidden="true" />
                  </a>
                </Button>
              ) : (
                <p className="text-sm font-medium text-muted-foreground">Google Maps</p>
              )}
            </div>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
