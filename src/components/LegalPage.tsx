import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LEGAL_CONTACT_EMAIL, LEGAL_UPDATED } from "@/lib/legal";

/** Shared layout of the public legal pages: Hebrew, RTL, existing colours, no app shell. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen min-h-dvh bg-background text-foreground" dir="rtl">
      <main className="mx-auto max-w-xl px-5 pt-[calc(24px+env(safe-area-inset-top))] pb-[calc(40px+env(safe-area-inset-bottom))] space-y-6">
        <header className="space-y-1">
          <Link to="/" className="text-sm text-muted-foreground underline underline-offset-2">
            חזרה ל־TravelWay
          </Link>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-xs text-muted-foreground">עודכן לאחרונה: {LEGAL_UPDATED}</p>
        </header>
        <div className="space-y-6 text-sm leading-relaxed">{children}</div>
        <footer className="border-t border-border pt-4 text-xs text-muted-foreground space-y-2">
          <p>
            שאלות או בקשות: <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="underline" dir="ltr">{LEGAL_CONTACT_EMAIL}</a>
          </p>
          <p>
            <Link to="/terms" className="underline underline-offset-2">תנאי השימוש</Link>
            {" · "}
            <Link to="/privacy" className="underline underline-offset-2">מדיניות הפרטיות</Link>
          </p>
        </footer>
      </main>
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pr-5 text-muted-foreground marker:text-foreground/40">
      {items.map((it, i) => <li key={i}>{it}</li>)}
    </ul>
  );
}
