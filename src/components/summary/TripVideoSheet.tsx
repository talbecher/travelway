import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Camera, Copy, Video } from "lucide-react";
import { BottomSheet, BottomSheetFooter } from "@/components/BottomSheet";
import type { TripSummary } from "@/lib/trip-summary";
import { buildReelPlan, captionText, planText, REEL_FORMATS, slotTime, type ReelFormat } from "@/lib/trip-reel-plan";
import { buildVideoPrompt, VIDEO_TOOLS, type VideoTool } from "@/lib/trip-video-prompt";

type Tab = "plan" | "ai";

const HOW_TO = [
  "פותחים רילס חדש באינסטגרם.",
  "בוחרים את המדיה לפי סדר הסלוטים.",
  "מוסיפים שיר טרנדי מספריית המוזיקה.",
  "מתאימים את הקאטים לביט. אם יש סנכרון אוטומטי לביט, משתמשים בו.",
  "מוסיפים את הכיתובים מהרשימה.",
];

const WOW_TIPS = [
  "קליפים עדיפים על תמונות.",
  "תנועה כבר בשנייה הראשונה.",
  "קאט בכל ביט.",
  "כיתוב גדול בשליש העליון.",
  "מסיימים בתמונה הכי חזקה.",
];

/** One row of single-choice chips (radio group), each at least 44px high. */
function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  testId,
}: {
  label: string;
  options: ReadonlyArray<{ id: T; label: string; disabled?: boolean }>;
  value: T;
  onChange: (v: T) => void;
  testId: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId}>
      <div className="mb-1.5 text-[12px] font-medium text-muted-foreground">{label}</div>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-disabled={o.disabled || undefined}
              onClick={() => !o.disabled && onChange(o.id)}
              className={`min-h-11 rounded-full border px-4 text-[14px] font-medium transition-colors ${
                on
                  ? "border-[color:var(--accent)] bg-[color:var(--accent)] text-[color:var(--accent-foreground)]"
                  : o.disabled
                    ? "border-dashed border-border bg-card text-muted-foreground opacity-60"
                    : "border-border bg-card text-foreground"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

async function copy(text: string, done?: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    if (done) toast.success(done);
    return true;
  } catch {
    toast.error("ההעתקה נכשלה");
    return false;
  }
}

/**
 * "הפכו את הטיול לסרטון": a reel plan to edit in Instagram (format, hook, timed slots with what
 * to pick and the caption, post caption and hashtags), and a prompt asking an AI chat to fit the
 * user's media into that plan (opens ChatGPT / Claude / Gemini like ExportAISheet). Read-only.
 */
export function TripVideoSheet({
  open,
  onOpenChange,
  summary,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  summary: TripSummary;
}) {
  const [tab, setTab] = useState<Tab>("plan");
  const [format, setFormat] = useState<ReelFormat>("daily");
  const [hook, setHook] = useState(0);
  const [tool, setTool] = useState<VideoTool>("chatgpt");
  const [showPrompt, setShowPrompt] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const plans = useMemo(
    () => Object.fromEntries(REEL_FORMATS.map((f) => [f.id, buildReelPlan(summary, f.id, hook)])) as Record<ReelFormat, ReturnType<typeof buildReelPlan>>,
    [summary, hook],
  );
  const plan = plans[format];
  const unavailable = REEL_FORMATS.map((f) => plans[f.id]).find((p) => !p.available);
  const prompt = useMemo(() => buildVideoPrompt(summary, plan, tool), [summary, plan, tool]);
  const toolInfo = VIDEO_TOOLS.find((t) => t.id === tool) ?? VIDEO_TOOLS[0];

  const flash = (key: string) => {
    setCopied(key);
    setTimeout(() => setCopied((k) => (k === key ? null : k)), 3000);
  };
  const tabBtn = (id: Tab, label: string) => (
    <button
      key={id}
      type="button"
      role="tab"
      id={`trip-video-tab-${id}`}
      aria-selected={tab === id}
      aria-controls={`trip-video-panel-${id}`}
      data-testid={`trip-video-tab-${id}`}
      onClick={() => setTab(id)}
      className={`min-h-11 flex-1 rounded-full text-[14px] font-semibold transition-colors ${
        tab === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
      }`}
    >
      {label}
    </button>
  );

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="🎬 הפכו את הטיול לסרטון" handleOnly>
      <div className="flex flex-col gap-4 pb-2 text-right" data-testid="trip-video-sheet">
        <div role="tablist" aria-label="סוג" className="flex gap-1 rounded-full bg-[color:var(--surface-2)] p-1">
          {tabBtn("plan", "תוכנית רילס")}
          {tabBtn("ai", "פרומפט ל-AI")}
        </div>

        <ChipGroup
          label="פורמט"
          options={REEL_FORMATS.map((f) => ({ ...f, disabled: !plans[f.id].available }))}
          value={format}
          onChange={(f) => {
            setFormat(f);
            setHook(0);
          }}
          testId="trip-video-format"
        />
        {unavailable && (
          <p className="-mt-2 text-[12px] text-muted-foreground" data-testid="trip-video-unavailable">
            {unavailable.label}: {unavailable.reason}
          </p>
        )}

        {tab === "plan" ? (
          <div id="trip-video-panel-plan" role="tabpanel" aria-labelledby="trip-video-tab-plan" className="flex flex-col gap-4">
            <div role="radiogroup" aria-label="הוק לשנייה הראשונה" data-testid="trip-video-hook">
              <div className="mb-1.5 text-[12px] font-medium text-muted-foreground">הוק לשנייה הראשונה</div>
              <div className="flex flex-col gap-1.5">
                {plan.hooks.map((h, i) => (
                  <button
                    key={h}
                    type="button"
                    role="radio"
                    aria-checked={hook === i}
                    onClick={() => setHook(i)}
                    className={`min-h-11 rounded-xl border px-3.5 text-right text-[14px] font-medium ${
                      hook === i ? "border-[color:var(--accent)] bg-[color:var(--accent)]/10" : "border-border bg-card"
                    }`}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-baseline justify-between text-[12px] text-muted-foreground">
                <span className="font-medium">סלוטים</span>
                <span><bdi>{plan.total}</bdi> שנ׳ · 9:16</span>
              </div>
              <ol className="flex flex-col gap-1.5" data-testid="trip-video-slots">
                {plan.slots.map((x) => (
                  <li key={x.n} className="flex items-center gap-2.5 rounded-xl bg-card px-3 py-2 shadow-sm">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:var(--accent)]/12 text-[12px] font-bold text-[color:var(--accent)]">
                      {x.n}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                        <bdi className="shrink-0 whitespace-nowrap tabular-nums">{slotTime(x)}</bdi>
                        <span aria-hidden>·</span>
                        {x.media === "clip" ? <Video size={14} className="shrink-0" aria-label="קליפ" /> : <Camera size={14} className="shrink-0" aria-label="תמונה" />}
                        <span className="min-w-0 truncate">{x.pick}</span>
                      </div>
                      <div className="mt-0.5 text-[14px] font-semibold leading-snug">{x.text}</div>
                      {x.note && <div className="text-[12px] text-foreground/80">{x.note}</div>}
                    </div>
                    <button
                      type="button"
                      aria-label={`העתק כיתוב ${x.n}`}
                      data-testid="trip-video-slot-copy"
                      onClick={() => void copy(x.text, "הכיתוב הועתק")}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-[color:var(--surface-2)]"
                    >
                      <Copy size={16} aria-hidden />
                    </button>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-xl bg-[color:var(--surface-2)] p-3" data-testid="trip-video-caption">
              <div className="mb-1 text-[12px] font-medium text-muted-foreground">כיתוב לפוסט</div>
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed">{plan.caption}</p>
              <p className="mt-1.5 text-left text-[12px] leading-relaxed text-[color:var(--accent)]" dir="ltr">{plan.hashtags.join(" ")}</p>
            </div>

            <section className="rounded-xl border border-border bg-card p-3" aria-labelledby="trip-video-howto">
              <h3 id="trip-video-howto" className="text-[14px] font-semibold">📱 איך עושים באינסטגרם</h3>
              <ol className="mt-1.5 list-decimal space-y-1 pr-5 text-[13px] leading-snug">
                {HOW_TO.map((s) => <li key={s}>{s}</li>)}
              </ol>
            </section>

            <section className="rounded-xl border border-[color:var(--accent)]/20 bg-[color:var(--accent)]/10 p-3" aria-labelledby="trip-video-wow">
              <h3 id="trip-video-wow" className="text-[14px] font-semibold">✨ טיפים ל"וואו"</h3>
              <ul className="mt-1.5 list-disc space-y-1 pr-5 text-[13px] leading-snug">
                {WOW_TIPS.map((s) => <li key={s}>{s}</li>)}
              </ul>
            </section>
          </div>
        ) : (
          <div id="trip-video-panel-ai" role="tabpanel" aria-labelledby="trip-video-tab-ai" className="flex flex-col gap-4">
            <p className="-mt-1 text-[13px] text-muted-foreground">
              הפרומפט מבקש מה-AI לשבץ את התמונות והקליפים שתצרפו בתוכנית "{plan.label}", ולשפר את הכיתובים וההוק.
            </p>
            <ChipGroup label="כלי" options={VIDEO_TOOLS} value={tool} onChange={setTool} testId="trip-video-tool" />
            <div>
              <button
                type="button"
                onClick={() => setShowPrompt((v) => !v)}
                aria-expanded={showPrompt}
                aria-controls="trip-video-prompt"
                data-testid="trip-video-toggle"
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 text-[14px]"
              >
                <span>תצוגה מקדימה של הפרומפט</span>
                <span className="text-[13px] font-medium text-[color:var(--accent)]">{showPrompt ? "הסתר" : "הצג"}</span>
              </button>
              {showPrompt && (
                <div
                  id="trip-video-prompt"
                  dir="rtl"
                  tabIndex={0}
                  data-testid="trip-video-prompt"
                  className="mt-2 max-h-[40vh] overflow-auto whitespace-pre-wrap rounded-xl bg-[color:var(--surface-2)] p-3 text-[12px] leading-relaxed"
                >
                  {prompt}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <BottomSheetFooter>
        {tab === "plan" ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-testid="trip-video-copy-caption"
              disabled={!plan.available}
              onClick={async () => (await copy(captionText(plan))) && flash("caption")}
              className="h-12 min-h-11 rounded-xl bg-[color:var(--accent)] text-[15px] font-semibold text-[color:var(--accent-foreground)] disabled:opacity-50"
            >
              {copied === "caption" ? "✅ הועתק!" : "העתק כיתוב ותגיות"}
            </button>
            <button
              type="button"
              data-testid="trip-video-copy-plan"
              disabled={!plan.available}
              onClick={async () => (await copy(planText(plan))) && flash("plan")}
              className="h-11 min-h-11 rounded-xl border border-border bg-card text-[14px] text-foreground disabled:opacity-50"
            >
              {copied === "plan" ? "✅ הועתק!" : "📋 העתק את כל התוכנית"}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-testid="trip-video-open"
              onClick={async () => {
                if (await copy(prompt)) {
                  flash("prompt");
                  window.open(toolInfo.url, "_blank", "noopener");
                }
              }}
              className="h-12 min-h-11 rounded-xl bg-[color:var(--accent)] text-[15px] font-semibold text-[color:var(--accent-foreground)]"
            >
              העתק ופתח {toolInfo.label} ↗
            </button>
            <button
              type="button"
              data-testid="trip-video-copy"
              onClick={async () => (await copy(prompt)) && flash("prompt")}
              className="h-11 min-h-11 rounded-xl border border-border bg-card text-[14px] text-foreground"
            >
              {copied === "prompt" ? "✅ הועתק!" : "📋 העתק בלבד"}
            </button>
            <div className="text-center text-[12px] text-muted-foreground" role="status" aria-live="polite">
              {copied === "prompt" ? "הפרומפט הועתק ✓ צרפו את התמונות והקליפים והדביקו בצ׳אט" : " "}
            </div>
          </div>
        )}
      </BottomSheetFooter>
    </BottomSheet>
  );
}

export default TripVideoSheet;
