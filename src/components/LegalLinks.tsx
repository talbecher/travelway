import { Link } from "@tanstack/react-router";

/** Small "terms + privacy" links. Plain links: they never block or confirm anything. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <span className={className}>
      <Link to="/terms" className="underline underline-offset-2">תנאי השימוש</Link>
      {" · "}
      <Link to="/privacy" className="underline underline-offset-2">מדיניות הפרטיות</Link>
    </span>
  );
}
