import { Mail } from "lucide-react";
import { buildFeedbackMailto } from "@/lib/feedback";

function isStandalone(): boolean {
  try {
    return (
      window.matchMedia?.("(display-mode: standalone)").matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

/** "שלחו משוב או דווחו על באג": opens the mail app with technical details only (see lib/feedback). */
export function FeedbackLink({ className = "" }: { className?: string }) {
  function open() {
    window.location.href = buildFeedbackMailto({
      pathname: window.location.pathname,
      userAgent: navigator.userAgent,
      standalone: isStandalone(),
    });
  }
  return (
    <button
      type="button"
      onClick={open}
      className={`inline-flex items-center justify-center gap-1.5 min-h-11 px-2 text-xs underline underline-offset-2 ${className}`}
    >
      <Mail size={14} aria-hidden="true" /> שלחו משוב או דווחו על באג
    </button>
  );
}
