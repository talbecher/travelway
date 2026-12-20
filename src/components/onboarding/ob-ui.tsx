/**
 * Shared look of the trip screens (the edit form in onboarding.tsx and the creation wizard):
 * the ob-* palette, tiles, fields, the creating overlay and the profile options.
 */
import { Plane } from "lucide-react";
import type { FoodBudget, TravelPace } from "@/lib/trip-create";

export const PACE_OPTIONS = [
  ["relaxed", "🌿 רגוע"],
  ["balanced", "⚖️ מאוזן"],
  ["intensive", "⚡ אינטנסיבי"],
] as const satisfies readonly (readonly [TravelPace, string])[];

export const INTEREST_OPTIONS = [
  ["food", "🍜 אוכל"],
  ["culture", "⛩ תרבות"],
  ["nature", "🌿 טבע"],
  ["shopping", "🛍 קניות"],
  ["experiences", "🎭 חוויות"],
  ["history", "🏛 היסטוריה"],
] as const;

export const FOOD_OPTIONS = [
  ["budget", "₪ חסכוני"],
  ["medium", "₪₪ בינוני"],
  ["splurge", "₪₪₪ פרמיום"],
] as const satisfies readonly (readonly [FoodBudget, string])[];

export function flagEmoji(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

export function Tile({ label, icon, htmlFor, children }: { label: string; icon: React.ReactNode; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="ob-tile min-w-0">
      <label htmlFor={htmlFor} className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--ob-muted)]">
        <span aria-hidden="true" className="text-[color:var(--ob-green)]">{icon}</span>
        {label}
      </label>
      <div className="mt-1 min-w-0">{children}</div>
    </div>
  );
}

export const OB_CSS = `
.ob-root{--ob-paper:#F1E8DA;--ob-card:#FFFDF8;--ob-tile:#F8F2E9;--ob-line:#DCCFBE;--ob-ink:#24312D;--ob-muted:#5F5850;--ob-green:#245F55;--ob-green-soft:color-mix(in oklab,#3E8577 16%,transparent);--ob-on-green:#FFFFFF;--ob-chip:#F1E8DA;--ob-coral:#E7614C;--ob-coral-text:#B4422F;background:var(--ob-paper);color:var(--ob-ink);min-height:100%;}
.dark .ob-root{--ob-paper:#1B1E1C;--ob-card:#242826;--ob-tile:#2C302D;--ob-line:#3D433F;--ob-ink:#F3EEE6;--ob-muted:#B7AFA4;--ob-green:#7CC3B3;--ob-green-soft:color-mix(in oklab,#7CC3B3 18%,transparent);--ob-on-green:#132320;--ob-chip:#333834;--ob-coral:#E7614C;--ob-coral-text:#F0907F;}
.ob-card{background:var(--ob-card);border:1px solid var(--ob-line);border-radius:22px;}
.ob-card-selected{border-color:var(--ob-green);border-width:1.5px;}
.ob-tile{background:var(--ob-tile);border:1px solid var(--ob-line);border-radius:14px;padding:8px 4px;}
.ob-input{width:100%;height:44px;border-radius:12px;background:var(--ob-card);border:1px solid var(--ob-line);padding-inline:12px;color:var(--ob-ink);min-width:0;}
.ob-input:focus-visible{outline:2px solid var(--ob-green);outline-offset:1px;}
.ob-cta{background:var(--ob-coral);color:#fff;box-shadow:0 6px 18px -6px color-mix(in oklab,var(--ob-coral) 60%,transparent);}
.ob-stamp{flex:none;width:64px;height:64px;border-radius:9999px;border:2px solid var(--ob-coral);color:var(--ob-coral);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font-size:9px;font-weight:700;letter-spacing:.12em;transform:rotate(-10deg);opacity:.9;}
`;

export function CreatingOverlay({ destination }: { destination: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-background/90 backdrop-blur-sm px-6"
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8 text-center shadow-lg">
        <div className="relative mx-auto mb-5 h-20 w-20">
          <div className="absolute inset-0 rounded-full bg-[color:var(--accent)]/15 motion-safe:animate-ping" />
          <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-[color:var(--accent)]/20 text-[color:var(--accent)]">
            <Plane size={34} className="motion-safe:animate-bounce" />
          </div>
        </div>
        <h2 className="text-lg font-medium">
          {destination ? `מכינים את הטיול שלך ל־${destination}…` : "מכינים את הטיול שלך…"}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">רק רגע, זה לא ייקח הרבה זמן</p>
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs text-muted-foreground">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
