import { toast } from "sonner";
import { Copy } from "lucide-react";
import { CONNECT_CARDS, MCP_URL } from "@/lib/ai-connect";

/** One "how to connect" card (Claude / ChatGPT): the MCP address with copy, then the steps. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("הכתובת הועתקה");
  } catch {
    toast.error("ההעתקה נכשלה");
  }
}

export function ConnectCardView({ card, prominent }: { card: (typeof CONNECT_CARDS)[number]; prominent: boolean }) {
  return (
    <div className={`space-y-3 rounded-xl border bg-card p-4 ${prominent ? "border-primary shadow-sm" : "border-border"}`}>
      <h3 className="text-base font-semibold">{card.title}</h3>
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">העתיקו את הכתובת</div>
        <div className="flex items-center gap-2">
          <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2.5 text-xs">{MCP_URL}</code>
          <button type="button" onClick={() => copyText(MCP_URL)} aria-label={`העתקת הכתובת ל-${card.title}`}
            className="flex h-11 shrink-0 items-center gap-1 rounded-lg bg-primary px-3 text-sm text-primary-foreground">
            <Copy size={16} /> העתק
          </button>
        </div>
      </div>
      <ol className="space-y-2 text-sm">
        {card.steps.map((step, i) => (
          <li key={i} className="flex gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{i + 1}</span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      {card.note && <p className="text-xs text-muted-foreground">{card.note}</p>}
    </div>
  );
}
