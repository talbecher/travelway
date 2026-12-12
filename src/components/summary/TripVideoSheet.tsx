import { useMemo, useState } from "react";
import { toast } from "sonner";
import { BottomSheet, BottomSheetFooter } from "@/components/BottomSheet";
import type { TripSummary } from "@/lib/trip-summary";
import {
  buildVideoPrompt,
  VIDEO_STYLES,
  VIDEO_TOOLS,
  type VideoLength,
  type VideoStyle,
  type VideoTool,
} from "@/lib/trip-video-prompt";

const LENGTHS: VideoLength[] = [30, 60];

/** One row of single-choice chips (radio group), each at least 44px high. */
function ChipGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
  testId,
}: {
  label: string;
  options: ReadonlyArray<{ id: T; label: string }>;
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
              key={String(o.id)}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.id)}
              className={`min-h-11 rounded-full border px-4 text-[14px] font-medium transition-colors ${
                on
                  ? "border-[color:var(--accent)] bg-[color:var(--accent)] text-[color:var(--accent-foreground)]"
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

/**
 * "הפכו את הטיול לסרטון": chooses a tool, length, style and whether to include money, shows the
 * prompt (folded) and copies it, opening the chosen chat like ExportAISheet. Read-only.
 */
export function TripVideoSheet({
  open,
  onOpenChange,
  summary,
  money,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  summary: TripSummary;
  money: (n: number) => string;
}) {
  const [tool, setTool] = useState<VideoTool>("chatgpt");
  const [seconds, setSeconds] = useState<VideoLength>(30);
  const [style, setStyle] = useState<VideoStyle>("energetic");
  const [includeMoney, setIncludeMoney] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [copied, setCopied] = useState(false);

  const prompt = useMemo(
    () => buildVideoPrompt(summary, { tool, seconds, style, includeMoney, money }),
    [summary, tool, seconds, style, includeMoney, money],
  );
  const toolInfo = VIDEO_TOOLS.find((t) => t.id === tool) ?? VIDEO_TOOLS[0];

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
      return true;
    } catch {
      toast.error("ההעתקה נכשלה");
      return false;
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="🎬 הפכו את הטיול לסרטון" handleOnly>
      <div className="flex flex-col gap-4 pb-2 text-right" data-testid="trip-video-sheet">
        <p className="-mt-1 text-[13px] text-muted-foreground">פרומפט מוכן לסרטון סיכום קצר. בחרו כלי וסגנון, העתיקו והדביקו בצ׳אט.</p>

        <ChipGroup label="כלי" options={VIDEO_TOOLS} value={tool} onChange={setTool} testId="trip-video-tool" />
        <ChipGroup
          label="אורך"
          options={LENGTHS.map((s) => ({ id: s, label: `${s} שניות` }))}
          value={seconds}
          onChange={setSeconds}
          testId="trip-video-length"
        />
        <ChipGroup label="סגנון" options={VIDEO_STYLES} value={style} onChange={setStyle} testId="trip-video-style" />

        <button
          type="button"
          role="switch"
          aria-checked={includeMoney}
          onClick={() => setIncludeMoney((v) => !v)}
          data-testid="trip-video-money"
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-[color:var(--surface-2)] px-3.5 text-[14px] font-medium"
        >
          <span>כולל הוצאות</span>
          <span
            aria-hidden
            className={`relative h-[22px] w-10 shrink-0 rounded-full transition-colors ${includeMoney ? "bg-[color:var(--accent)]" : "bg-muted-foreground/40"}`}
          >
            <span className={`absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all ${includeMoney ? "left-[20px]" : "left-[2px]"}`} />
          </span>
        </button>

        <div className="rounded-xl bg-[color:var(--accent)]/10 border border-[color:var(--accent)]/20 p-3 text-[13px] leading-relaxed">
          💡 צרפו לצ׳אט 10–20 תמונות מהטיול, לפי הסדר
        </div>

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
          <div className="mt-1.5 text-[11px] text-muted-foreground">
            <bdi>{prompt.length.toLocaleString("en-US")}</bdi> תווים
          </div>
        </div>
      </div>

      <BottomSheetFooter>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            data-testid="trip-video-open"
            onClick={async () => {
              const ok = await copyPrompt();
              if (ok) window.open(toolInfo.url, "_blank", "noopener");
            }}
            className="h-12 min-h-11 rounded-xl bg-[color:var(--accent)] text-[15px] font-semibold text-[color:var(--accent-foreground)]"
          >
            העתק ופתח {toolInfo.label} ↗
          </button>
          <button
            type="button"
            data-testid="trip-video-copy"
            onClick={() => void copyPrompt()}
            className="h-11 min-h-11 rounded-xl border border-border bg-card text-[14px] text-foreground"
          >
            {copied ? "✅ הועתק!" : "📋 העתק בלבד"}
          </button>
          <div className="text-center text-[12px] text-muted-foreground" role="status" aria-live="polite">
            {copied ? "הפרומפט הועתק ✓ צרפו את התמונות והדביקו בצ׳אט" : " "}
          </div>
        </div>
      </BottomSheetFooter>
    </BottomSheet>
  );
}

export default TripVideoSheet;
