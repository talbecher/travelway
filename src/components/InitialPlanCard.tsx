import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Copy, Sparkles } from "lucide-react";
import { INITIAL_PLAN_MESSAGE } from "@/lib/planning-brief";

/**
 * "בנו מסלול ראשוני עם AI" on a mostly empty itinerary: a connected AI (MCP) gets a ready message
 * to send; without a connection, the three-step paste sheet opens with the planning brief.
 */
export function InitialPlanCard({ onPaste }: { onPaste: () => void }) {
  const [connected, setConnected] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(INITIAL_PLAN_MESSAGE);
      toast.success("ההודעה הועתקה");
    } catch {
      toast.error("ההעתקה נכשלה");
    }
  }
  return (
    <section className="space-y-3 rounded-2xl border border-primary bg-card p-4" aria-label="מסלול ראשוני עם AI">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-base font-semibold"><Sparkles size={18} aria-hidden="true" /> בנו מסלול ראשוני עם AI</h2>
        <p className="text-[13px] text-muted-foreground">ה-AI ישבץ את המקומות השמורים לפי המלונות והערים. שום דבר לא משתנה בלי אישור שלכם.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setConnected((v) => !v)} aria-expanded={connected}
          className={`h-11 rounded-lg border text-sm font-medium ${connected ? "border-primary bg-primary/10" : "border-border"}`}>
          יש לי AI מחובר
        </button>
        <button type="button" onClick={onPaste} className="h-11 rounded-lg bg-primary text-sm font-medium text-primary-foreground">
          בלי חיבור
        </button>
      </div>
      {connected && (
        <div className="space-y-2 rounded-xl bg-muted/50 p-3">
          <p className="text-[13px] text-muted-foreground">שלחו את ההודעה הזו בצ'אט שבו TravelWay מחובר:</p>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 rounded-lg bg-surface px-3 py-2.5 text-sm">{INITIAL_PLAN_MESSAGE}</p>
            <button type="button" onClick={copy} aria-label="העתקת ההודעה"
              className="flex h-11 shrink-0 items-center gap-1 rounded-lg border border-border px-3 text-sm">
              <Copy size={16} aria-hidden="true" /> העתק
            </button>
          </div>
          <Link to="/ai-access" className="inline-flex min-h-11 items-center text-[13px] underline underline-offset-2">
            עוד לא חיברתם? לדף "חיבור AI"
          </Link>
        </div>
      )}
    </section>
  );
}
