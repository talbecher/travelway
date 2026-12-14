import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { identityInput, searchBusiness, placesRequest, signReview } from './place-identity.server';
import { isGooglePhoto } from './place-identity';
import { applyReviewedIdentity } from './place-identity-apply.server';
import { QUOTA_EXCEEDED } from "./google-quota";
import { consumeGoogleQuota } from "./google-quota.server";
import { setResponseHeader } from '@tanstack/react-start/server';

const scope = z.object({ tripId: z.string().uuid(), id: z.string().uuid() });
export const matchNewRecommendation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => identityInput.parse(input))
  .handler(async ({ data, context }) => {
    setResponseHeader('Cache-Control', 'private, no-store');
    const { data: trip } = await context.supabase.from('trips').select('id').eq('id', data.tripId).maybeSingle();
    if (!trip) throw new Error('אין גישה לטיול');
    const key = process.env['GOOGLE_MAPS_API_KEY'] ?? process.env['GOOGLE_PLACES_KEY'];
    const reserve = () => consumeGoogleQuota(context.userId, "identity");
    return searchBusiness(data, key ? { key, gatewayKey: process.env['GOOGLE_MAPS_API_KEY'] ? process.env['LOVABLE_API_KEY'] : undefined } : null, reserve);
  });

export const reviewRecommendationIdentities = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ tripId: z.string().uuid(), after: z.string().uuid().nullable().optional(), ids: z.array(z.string().uuid()).min(1).max(5).optional(), limit: z.number().int().min(1).max(5).default(5) }).parse(input))
  .handler(async ({ data, context }) => {
    setResponseHeader('Cache-Control', 'private, no-store');
    const { data: trip } = await context.supabase.from('trips').select('id').eq('id', data.tripId).maybeSingle();
    if (!trip) throw new Error('אין גישה לטיול');
    let query = context.supabase.from('recommendations').select('*').eq('trip_id', data.tripId).is('provider_place_id', null).order('id').limit(data.limit + 1);
    if (data.ids) query = query.in('id', data.ids);
    if (data.after) query = query.gt('id', data.after);
    const { data: rows, error } = await query;
    if (error) throw error;
    const key = process.env['GOOGLE_MAPS_API_KEY'] ?? process.env['GOOGLE_PLACES_KEY'];
    const credentials = key ? { key, gatewayKey: process.env['GOOGLE_MAPS_API_KEY'] ? process.env['LOVABLE_API_KEY'] : undefined } : null;
    const secret = process.env['API_CURSOR_SECRET'];
    const results = [];
    let requests = 0;
    for (const row of (rows ?? []).slice(0, data.limit)) {
      const missingPhoto = !row.photo_url || isGooglePhoto(row.photo_url);
      if (row.provider_place_id) {
        results.push({ id: row.id, name: row.name, status: 'existing' as const, candidates: [], proposed: null, review: null, missingPhoto });
        continue;
      }
      const reserve = () => consumeGoogleQuota(context.userId, "identity");
      const match = await searchBusiness({ tripId: data.tripId, ...row }, credentials, reserve);
      requests += match.requests;
      if (match.status === 'api_failure') {
        const error = match.error === QUOTA_EXCEEDED ? QUOTA_EXCEEDED : undefined;
        return { results, requests, next: results.at(-1)?.id ?? data.after ?? null, stopped: true, deferred: row.id, error };
      }
      const expires = Date.now() + 30 * 60 * 1000;
      const review = match.proposed && secret ? await signReview({ userId: context.userId, tripId: data.tripId, row, placeId: match.proposed.id, expires }, secret) : null;
      const candidates = match.status === 'ambiguous' && secret
        ? await Promise.all(match.candidates.slice(0, 5).map(async candidate => ({ ...candidate, review: await signReview({ userId: context.userId, tripId: data.tripId, row, placeId: candidate.id, expires }, secret) })))
        : match.candidates.map(candidate => ({ ...candidate, review: null as Awaited<ReturnType<typeof signReview>> | null }));
      results.push({ id: row.id, name: row.name, status: match.status, candidates, proposed: match.proposed, review, missingPhoto, error: match.error });
    }
    const last = results.at(-1);
    return { results, requests, next: !data.ids && last && rows?.length === data.limit + 1 ? last.id : null, stopped: false, deferred: null, error: undefined };
  });

export const applyRecommendationIdentity = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ text: z.string().max(30000), signature: z.string().length(64) }).parse(input))
  .handler(async ({ data, context }) => {
    setResponseHeader('Cache-Control', 'private, no-store');
    const result = await applyReviewedIdentity(data, context, process.env['API_CURSOR_SECRET']);
    if (result.status !== 'applied') throw new Error(result.error ?? 'ההמלצה השתנתה; יש לבדוק מחדש');
    return { applied: true };
  });

export const applyRecommendationIdentities = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ tripId: z.string().uuid(), receipts: z.array(z.object({ text: z.string().max(30000), signature: z.string().length(64) })).min(1).max(5) }).parse(input))
  .handler(async ({ data, context }) => {
    setResponseHeader('Cache-Control', 'private, no-store');
    const { data: trip } = await context.supabase.from('trips').select('id').eq('id', data.tripId).maybeSingle();
    if (!trip) throw new Error('אין גישה לטיול');
    const results = [];
    for (const receipt of data.receipts) results.push(await applyReviewedIdentity(receipt, context, process.env['API_CURSOR_SECRET'], data.tripId));
    return { results };
  });

// photoOnly (the summary's HeroPicker): only the photo is shown, so only `photos` is requested
// (Place Details Essentials); rating and opening hours (Enterprise) are not.
const mediaInput = scope.extend({ photoOnly: z.boolean().optional() });
const PHOTO_MASK = "photos";
const RATING_MASK = "rating,userRatingCount,currentOpeningHours.openNow";
const FULL_MASK = "photos,rating,userRatingCount,currentOpeningHours.openNow";

export const recommendationBusinessMedia = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => mediaInput.parse(input))
  .handler(async ({ data, context }) => {
    setResponseHeader('Cache-Control', 'private, no-store');
    const { data: row } = await context.supabase.from('recommendations').select('provider_place_id,photo_url').eq('id', data.id).eq('trip_id', data.tripId).maybeSingle();
    if (!row?.provider_place_id || !/^[A-Za-z0-9_-]{5,300}$/.test(row.provider_place_id)) return { photo: null, rating: null, count: null, openNow: null, authors: [], error: null };
    const key = process.env['GOOGLE_MAPS_API_KEY'] ?? process.env['GOOGLE_PLACES_KEY'];
    if (!key) return { photo: null, rating: null, count: null, openNow: null, authors: [], error: 'Google Places אינו מוגדר' };
    const credentials = { key, gatewayKey: process.env['GOOGLE_MAPS_API_KEY'] ? process.env['LOVABLE_API_KEY'] : undefined };
    try {
      const ownPhoto = row.photo_url && !isGooglePhoto(row.photo_url);
      if (data.photoOnly && ownPhoto) {
        return { photo: null, rating: null, count: null, openNow: null, authors: [], error: null };
      }
      const mask = data.photoOnly ? PHOTO_MASK : ownPhoto ? RATING_MASK : FULL_MASK;
      // Details, plus the photo media request when photos are asked for.
      if (!(await consumeGoogleQuota(context.userId, "media", mask === RATING_MASK ? 1 : 2))) {
        return {
          photo: null,
          rating: null,
          count: null,
          openNow: null,
          authors: [],
          error: QUOTA_EXCEEDED,
        };
      }
      const place = await placesRequest(credentials, `places/${encodeURIComponent(row.provider_place_id)}`, mask);
      const first = place.photos?.[0];
      let photo: string | null = null;
      if (first?.name && new RegExp(`^places/${row.provider_place_id}/photos/[A-Za-z0-9_-]+$`).test(first.name)) {
        const media = await placesRequest(credentials, `${first.name}/media?maxWidthPx=400&skipHttpRedirect=true`, '');
        photo = media.photoUri ?? null;
      }
      return { photo, rating: place.rating ?? null, count: place.userRatingCount ?? null, openNow: typeof place.currentOpeningHours?.openNow === 'boolean' ? place.currentOpeningHours.openNow : null, authors: (first?.authorAttributions ?? []).map((a: { displayName?: string; uri?: string }) => ({ name: a.displayName ?? '', uri: a.uri ?? null })), error: null };
    } catch { return { photo: null, rating: null, count: null, openNow: null, authors: [], error: 'פרטי Google לא זמינים כרגע' }; }
  });