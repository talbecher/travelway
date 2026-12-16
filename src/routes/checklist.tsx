import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, Plus, MoreHorizontal, Trash2, Pencil, ChevronDown, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { assertOnline } from "@/hooks/use-online";
import { BottomSheet, useFormDirty } from "@/components/BottomSheet";
import { deleteConfirmOpts, showUndoToast, useConfirm, useEmptiedGuard } from "@/components/DataGuard";
import { emptiedFields } from "@/lib/edit-guard";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/DateField";
import { ImportChecklistSheet } from "@/components/ImportChecklistSheet";
import {
  CHECKLIST_CATEGORIES,
  templateItemsFor,
  TEMPLATE_CATEGORIES,
  CHECKLIST_PRIORITIES,
  PRIORITY_LABEL,
  categoryMeta,
  displayCategory,
  isKnownCategory,
  type ChecklistPriority,
} from "@/lib/checklist-templates";
import { sortChecklistTasks, sortChecklistByPriority, taskUrgency } from "@/lib/checklist-sort";
import { todayLocal } from "@/lib/format";
import { useTrip } from "@/hooks/use-trip";
import {
  celebrate,
  useAddChecklistItem,
  useBulkAddItems,
  useChecklistItems,
  useDeleteChecklistItem,
  useToggleChecklistItem,
  useUpdateChecklistItem,
  type ChecklistItem,
} from "@/hooks/use-checklist";

export const Route = createFileRoute("/checklist")({
  head: () => ({
    meta: [
      { title: "צ'קליסט לטיול — TravelWay" },
      { name: "description", content: "ניהול משימות והכנות לפני הטיול: מסמכים, כספים, הזמנות, אריזה ועוד." },
      { property: "og:title", content: "צ'קליסט לטיול — TravelWay" },
      { property: "og:description", content: "ניהול משימות והכנות לפני הטיול, עם צ'קליסט חכם מוכן מראש." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChecklistPage,
});


function Progress({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const complete = total > 0 && done === total;
  return (
    <div className="space-y-1.5">
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <motion.div
          className="h-full rounded-full"
          style={{ background: complete ? "#10B981" : "var(--accent)" }}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.4, ease: "easeOut" }}
        />
      </div>
      <div className="text-xs text-muted-foreground">
        {done} מתוך {total} הושלמו
      </div>
    </div>
  );
}

function Checkbox({ done, onToggle }: { done: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-label={done ? "בטל סימון" : "סמן כבוצע"}
      className="shrink-0 w-11 h-11 flex items-center justify-center min-h-0"
    >
      <motion.span
        whileTap={{ scale: 0.85 }}
        className="w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors"
        style={{
          borderColor: done ? "var(--accent)" : "var(--border)",
          background: done ? "var(--accent)" : "transparent",
        }}
      >
        {done && <Check size={14} className="text-white" strokeWidth={3} />}
      </motion.span>
    </button>
  );
}

function Tag({ tone, children }: { tone: "danger" | "accent" | "muted"; children: React.ReactNode }) {
  const cls =
    tone === "danger"
      ? "text-[color:var(--destructive)] border-[color:var(--destructive)]/40"
      : tone === "accent"
        ? "text-[color:var(--accent)] border-[color:var(--accent)]/40"
        : "text-muted-foreground border-border";
  return <span className={`inline-flex items-center rounded-full border px-1.5 text-[11px] leading-5 ${cls}`}>{children}</span>;
}

function ItemRow({
  item,
  today,
  onToggle,
  onMenu,
  onDetails,
}: {
  item: ChecklistItem;
  today: string;
  onToggle: () => void;
  onMenu: () => void;
  onDetails: () => void;
}) {
  const urgency = taskUrgency(item, today);
  return (
    <div className="cl-row flex items-center gap-1 min-h-[52px] px-1.5 border-b border-border/60 last:border-b-0">
      <Checkbox done={item.is_done} onToggle={onToggle} />
      <Button variant="ghost" onClick={onDetails} aria-label={`פרטי משימה: ${item.title}`} className="flex-1 min-w-0 h-auto min-h-11 block whitespace-normal px-1 py-1.5 text-right text-foreground font-normal">
        <div
          className={`cl-title text-[15px] leading-snug transition-all ${
            item.is_done ? "line-through text-muted-foreground" : ""
          }`}
        >
          <bdi>{item.title}</bdi>
        </div>
        {!item.is_done && (urgency === "overdue" || urgency === "today" || item.priority === "high") && (
          <div className="mt-0.5 flex flex-wrap gap-1">
            {urgency === "overdue" && <Tag tone="danger">באיחור</Tag>}
            {urgency === "today" && <Tag tone="accent">להיום</Tag>}
            {item.priority === "high" && <HighPriorityBadge />}
          </div>
        )}
        {(item.due_date || item.notes) && (
          <div className="text-[12px] text-muted-foreground truncate mt-0.5">
            {item.due_date && <span>עד {item.due_date.split("-").reverse().join("/")}</span>}
            {item.due_date && item.notes && " · "}
            {item.notes}
          </div>
        )}
      </Button>
      <button
        onClick={onMenu}
        aria-label="אפשרויות"
        className="shrink-0 w-11 h-11 flex items-center justify-center text-muted-foreground min-h-0"
      >
        <MoreHorizontal size={18} />
      </button>
    </div>
  );
}

function HighPriorityBadge() {
  return <span className="cl-high inline-flex items-center rounded-lg border border-accent-text/40 bg-accent-soft px-2 py-0.5 text-xs leading-5 font-semibold text-foreground">עדיפות גבוהה</span>;
}

function Onboarding({ onSkip, onImport }: { onSkip: () => void; onImport: () => void }) {
  const bulkAdd = useBulkAddItems();
  const { data: trip } = useTrip();
  const destination = trip?.destination_country ?? null;
  const [selected, setSelected] = useState<string[]>(TEMPLATE_CATEGORIES.map((c) => c.id));

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  function create() {
    if (!assertOnline()) return;
    const items = TEMPLATE_CATEGORIES.filter((c) => selected.includes(c.id)).flatMap((c) =>
      templateItemsFor(c.id, destination).map((t, i) => ({
        title: t.title,
        category: c.id,
        priority: t.priority,
        display_order: i,
      })),
    );
    bulkAdd.mutate(items, {
      onSuccess: () => toast.success("הצ'קליסט מוכן ✅"),
      onError: (e: Error) => toast.error(e.message),
    });
  }

  return (
    <div className="checklist-page pt-6 pb-8 space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5 text-center space-y-1">
        <div className="text-4xl">✅</div>
        <h1 className="text-xl font-semibold">צ'קליסט לטיול</h1>
        <p className="text-sm text-muted-foreground">נוסיף לך משימות חכמות לפי היעד שלך</p>
      </div>

      <div className="space-y-2">
        {TEMPLATE_CATEGORIES.map((c) => {
          const on = selected.includes(c.id);
          return (
            <button
              key={c.id}
              onClick={() => toggle(c.id)}
              className="w-full flex items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-right min-h-0"
              style={{ borderColor: on ? "var(--accent)" : "var(--border)" }}
            >
              <span
                className="w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0"
                style={{
                  borderColor: on ? "var(--accent)" : "var(--border)",
                  background: on ? "var(--accent)" : "transparent",
                }}
              >
                {on && <Check size={12} className="text-white" strokeWidth={3} />}
              </span>
              <span className="text-lg">{c.emoji}</span>
              <span className="flex-1 text-sm font-medium">{c.label}</span>
              <span className="text-xs text-muted-foreground">
                {templateItemsFor(c.id, destination).length} משימות
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex gap-2">
        <button
          onClick={create}
          disabled={bulkAdd.isPending || selected.length === 0}
          className="flex-1 h-12 rounded-xl bg-[color:var(--accent)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <Sparkles size={16} />
          {bulkAdd.isPending ? "מכין..." : "צור צ'קליסט"}
        </button>
        <button
          onClick={onSkip}
          className="h-12 px-4 rounded-xl border border-border text-sm text-muted-foreground"
        >
          התחל מאפס
        </button>
      </div>
      <button
        type="button"
        onClick={onImport}
        className="w-full h-11 rounded-xl border border-border text-sm inline-flex items-center justify-center gap-1.5"
      >
        <Sparkles className="h-4 w-4" /> ייבוא מ־AI
      </button>
    </div>
  );
}

function ChecklistPage() {
  const { data: items = [], isLoading } = useChecklistItems();
  const toggleItem = useToggleChecklistItem();
  const addItem = useAddChecklistItem();
  const updateItem = useUpdateChecklistItem();
  const deleteItem = useDeleteChecklistItem();
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();
  const qcList = useQueryClient();
  const refreshList = () => qcList.invalidateQueries({ queryKey: ["checklist"] });

  const [skippedOnboarding, setSkippedOnboarding] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [menuItem, setMenuItem] = useState<ChecklistItem | null>(null);
  const [editItem, setEditItem] = useState<ChecklistItem | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<"category" | "priority">("category");
  const detailItem = items.find((item) => item.id === detailId);

  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("other");
  const [importOpen, setImportOpen] = useState(false);

  const doneCount = items.filter((i) => i.is_done).length;

  const visible = useMemo(() => {
    if (filter === "all") return items;
    if (filter === "open") return items.filter((i) => !i.is_done);
    if (filter === "done") return items.filter((i) => i.is_done);
    return items.filter((i) => displayCategory(i.category) === filter);
  }, [items, filter]);

  const today = todayLocal();
  const groups = useMemo(() => {
    return CHECKLIST_CATEGORIES.map((c) => {
      const all = items.filter((i) => displayCategory(i.category) === c.id);
      return {
        cat: c,
        items: sortChecklistTasks(
          visible.filter((i) => displayCategory(i.category) === c.id),
          today,
        ),
        open: all.filter((i) => !i.is_done).length,
      };
    }).filter((g) => g.items.length > 0);
  }, [visible, items, today]);

  const displayGroups = useMemo(() => {
    if (sortMode === "category") return groups;
    const ordered = sortChecklistByPriority(groups.flatMap((group) => group.items));
    return [false, true].map((done) => ({
      cat: { id: done ? "priority-done" : "priority-open", label: done ? "בוצע" : "פתוח", emoji: "" },
      items: ordered.filter((item) => item.is_done === done),
      open: done ? 0 : ordered.filter((item) => !item.is_done).length,
    })).filter((group) => group.items.length > 0);
  }, [groups, sortMode]);

  function handleToggle(item: ChecklistItem) {
    const next = !item.is_done;
    toggleItem.mutate(
      { id: item.id, done: next },
      {
        onSuccess: () => {
          if (!next) return;
          const after = items.map((i) => (i.id === item.id ? { ...i, is_done: true } : i));
          const allDone = after.every((i) => i.is_done);
          const catItems = after.filter((i) => displayCategory(i.category) === displayCategory(item.category));
          const catDone = catItems.every((i) => i.is_done);
          if (allDone) {
            void celebrate("all");
            toast.success("הכל מוכן לטיול! 🎉✈️");
          } else if (catDone) {
            void celebrate("category");
            toast.success(`${categoryMeta(item.category).label} — קטגוריה הושלמה! 🎉`);
          } else {
            void celebrate("small");
          }
        },
        onError: (e: Error) => toast.error(e.message),
      },
    );
  }

  function quickAdd() {
    if (!assertOnline()) return;
    const title = newTitle.trim();
    if (!title) return;
    addItem.mutate(
      { title, category: newCategory, display_order: items.length },
      {
        onSuccess: () => setNewTitle(""),
        onError: (e: Error) => toast.error(e.message),
      },
    );
  }

  if (isLoading) {
    return (
      <div className="pt-6 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-14 rounded-xl bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  if (items.length === 0 && !skippedOnboarding) {
    return (
      <>
        <Onboarding onSkip={() => setSkippedOnboarding(true)} onImport={() => setImportOpen(true)} />
        <ImportChecklistSheet open={importOpen} onOpenChange={setImportOpen} />
      </>
    );
  }

  return (
    <div className="checklist-page pt-4 pb-28">
      <div className="space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h1 className="text-xl font-semibold">צ'קליסט</h1>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="h-11 px-3 rounded-xl border border-border text-sm inline-flex items-center gap-1.5"
            >
              <Sparkles className="h-4 w-4" /> ייבוא מ־AI
            </button>
          </div>
          <ImportChecklistSheet open={importOpen} onOpenChange={setImportOpen} />
          <Progress done={doneCount} total={items.length} />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 scrollbar-none">
          {[
            { id: "all", label: "הכל" },
            { id: "open", label: "פתוח" },
            { id: "done", label: "בוצע" },
          ].map((f) => (
            <FilterPill key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </FilterPill>
          ))}
          {CHECKLIST_CATEGORIES.filter((c) => items.some((i) => displayCategory(i.category) === c.id)).map((c) => (
            <FilterPill key={c.id} active={filter === c.id} onClick={() => setFilter(c.id)}>
              {c.emoji} {c.label}
            </FilterPill>
          ))}
        </div>

        <div className="cl-sort flex gap-1 rounded-xl border border-border p-1" role="group" aria-label="מיון משימות">
          {(["category", "priority"] as const).map((mode) => (
            <Button key={mode} variant={sortMode === mode ? "secondary" : "ghost"} aria-pressed={sortMode === mode} onClick={() => setSortMode(mode)} className="flex-1">
              {mode === "category" ? "לפי קטגוריה" : "לפי עדיפות"}
            </Button>
          ))}
        </div>

        {displayGroups.length === 0 && (
          <div className="text-center text-sm text-muted-foreground py-10">אין משימות בתצוגה הזו</div>
        )}

        {displayGroups.map((g) => {
          const open = !collapsed.includes(g.cat.id);
          return (
            <div key={g.cat.id} data-cat={g.cat.id} className="cl-group rounded-xl border border-border bg-card overflow-hidden">
              <button
                onClick={() =>
                  setCollapsed((c) =>
                    c.includes(g.cat.id) ? c.filter((x) => x !== g.cat.id) : [...c, g.cat.id],
                  )
                }
                aria-expanded={open}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-3 text-right min-h-11"
              >
                <span className="cl-group-head text-sm font-semibold">
                  <span className="cl-cat-ico" aria-hidden>{g.cat.emoji}</span>
                  {g.cat.label}{" "}
                  <span className="text-muted-foreground font-normal">
                    · {g.open > 0 ? `${g.open} פתוחות` : "הכל בוצע"}
                  </span>
                </span>
                <ChevronDown
                  size={16}
                  className="text-muted-foreground transition-transform"
                  style={{ transform: open ? "rotate(180deg)" : undefined }}
                />
              </button>
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    {g.items.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        today={today}
                        onToggle={() => handleToggle(item)}
                        onMenu={() => setMenuItem(item)}
                        onDetails={() => setDetailId(item.id)}
                      />
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* Quick add bar */}
      <div
        className="fixed bottom-[68px] inset-x-0 z-30 border-t border-border backdrop-blur-xl"
        style={{ background: "color-mix(in oklab, var(--surface) 88%, transparent)" }}
      >
        <div className="max-w-md mx-auto px-4 py-2 flex items-center gap-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && quickAdd()}
            placeholder="הוסף משימה..."
            dir="rtl"
            className="flex-1 min-w-0 h-10 rounded-lg bg-background border border-input px-3 text-sm outline-none focus:border-[color:var(--accent)]"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            className="h-10 rounded-lg bg-background border border-input px-1.5 text-sm shrink-0"
            aria-label="קטגוריה"
          >
            {CHECKLIST_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.emoji} {c.label}
              </option>
            ))}
          </select>
          <button
            onClick={quickAdd}
            disabled={!newTitle.trim() || addItem.isPending}
            className="h-10 px-3 rounded-lg bg-[color:var(--accent)] text-white text-sm inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
          >
            <Plus size={16} />
            הוסף
          </button>
        </div>
      </div>

      <BottomSheet open={!!detailItem} onOpenChange={(open) => !open && setDetailId(null)} title="פרטי משימה">
        {detailItem && (
          <div className="space-y-4 text-right">
            <h2 className="text-lg font-semibold whitespace-pre-wrap break-words [overflow-wrap:anywhere]"><bdi>{detailItem.title}</bdi></h2>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">קטגוריה</dt><dd><bdi>{categoryMeta(detailItem.category).label}</bdi></dd>
              <dt className="text-muted-foreground">עדיפות</dt><dd>{detailItem.priority === "high" ? <HighPriorityBadge /> : PRIORITY_LABEL[detailItem.priority]}</dd>
              <dt className="text-muted-foreground">מצב</dt><dd>{detailItem.is_done ? "בוצע" : "פתוח"}</dd>
              {detailItem.due_date && <><dt className="text-muted-foreground">תאריך יעד</dt><dd><bdi>{detailItem.due_date.split("-").reverse().join("/")}</bdi></dd></>}
              {detailItem.is_done && detailItem.done_at && <><dt className="text-muted-foreground">הושלם בתאריך</dt><dd><bdi>{new Date(detailItem.done_at).toLocaleDateString("he-IL")}</bdi></dd></>}
            </dl>
            {detailItem.notes && <div className="space-y-1"><h3 className="text-sm text-muted-foreground">הערות</h3><p className="text-sm leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]"><bdi>{detailItem.notes}</bdi></p></div>}
          </div>
        )}
      </BottomSheet>

      {confirmDialog}
      {/* Item menu */}
      <BottomSheet open={!!menuItem} onOpenChange={(o) => !o && setMenuItem(null)} title={menuItem?.title}>
        <div className="space-y-2 pb-2">
          <button
            onClick={() => {
              setEditItem(menuItem);
              setMenuItem(null);
            }}
            className="w-full flex items-center gap-2 rounded-xl border border-border px-3.5 py-3 text-right text-sm"
          >
            <Pencil size={16} /> ערוך משימה
          </button>
          <button
            onClick={async () => {
              const item = menuItem!;
              if (!(await askConfirm(deleteConfirmOpts(`למחוק את "${item.title}"?`, "אפשר לבטל מיד אחרי המחיקה.")))) return;
              if (!assertOnline()) return;
              setMenuItem(null);
              deleteItem.mutate(item.id, {
                onSuccess: ({ undo }) => showUndoToast("נמחק", undo, { onUndone: refreshList, undoneMessage: "שוחזר" }),
                onError: (e: Error) => toast.error(e.message),
              });
            }}
            className="w-full flex items-center gap-2 rounded-xl border border-border px-3.5 py-3 text-right text-sm text-[color:var(--destructive)]"
          >
            <Trash2 size={16} /> מחק
          </button>
        </div>
      </BottomSheet>

      {/* Edit sheet */}
      <BottomSheet open={!!editItem} onOpenChange={(o) => !o && setEditItem(null)} title="עריכת משימה">
        {editItem && (
          <EditForm
            item={editItem}
            saving={updateItem.isPending}
            onSave={(patch) =>
              updateItem.mutate(
                { id: editItem.id, patch },
                {
                  onSuccess: (res) => {
                    if (res.changed) showUndoToast("עודכן", res.undo, { onUndone: refreshList });
                    else toast.success("עודכן");
                    setEditItem(null);
                  },
                  onError: (e: Error) => toast.error(e.message),
                },
              )
            }
          />
        )}
      </BottomSheet>
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 h-8 px-3 rounded-full text-xs border transition-colors min-h-0 ${
        active
          ? "bg-[color:var(--accent)] text-white border-transparent"
          : "border-border text-muted-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function EditForm({
  item,
  saving,
  onSave,
}: {
  item: ChecklistItem;
  saving: boolean;
  onSave: (patch: {
    title: string;
    category?: string;
    priority: ChecklistPriority;
    notes: string | null;
    due_date: string | null;
  }) => void;
}) {
  const [title, setTitle] = useState(item.title);
  const unknownCategory = !isKnownCategory(item.category);
  // "" = keep the stored (unknown) value; never shown as "other".
  const [category, setCategory] = useState(unknownCategory ? "" : item.category);
  const [priority, setPriority] = useState<ChecklistPriority>(item.priority);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [dueDate, setDueDate] = useState(item.due_date ?? "");
  const emptied = useEmptiedGuard();
  useFormDirty({ title, category, priority, notes, dueDate });

  return (
    <div className="space-y-3 pb-2">
      {emptied.dialog}
      <label className="block">
        <span className="text-xs text-muted-foreground">כותרת</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          dir="rtl"
          className="mt-1 w-full h-11 rounded-lg bg-background border border-input px-3 text-sm outline-none focus:border-[color:var(--accent)]"
        />
      </label>

      <label className="block">
        <span className="text-xs text-muted-foreground">קטגוריה</span>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="mt-1 w-full h-11 rounded-lg bg-background border border-input px-3 text-sm"
        >
          {unknownCategory && <option value="">קטגוריה קיימת לא מוכרת — ללא שינוי</option>}
          {CHECKLIST_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.emoji} {c.label}
            </option>
          ))}
        </select>
        {unknownCategory && category === "" && (
          <span className="mt-1 block text-[12px] text-muted-foreground">
            קטגוריה קיימת לא מוכרת — מוצגת תחת אחר. אפשר לבחור קטגוריה תקינה.
          </span>
        )}
      </label>

      <div>
        <span className="text-xs text-muted-foreground">עדיפות</span>
        <div className="mt-1 flex gap-2">
          {CHECKLIST_PRIORITIES.map((p) => (
            <button
              type="button"
              key={p}
              onClick={() => setPriority(p)}
              className={`flex-1 h-11 rounded-lg text-xs border ${
                priority === p
                  ? "bg-[color:var(--accent)] text-white border-transparent"
                  : "border-border text-muted-foreground"
              }`}
            >
              {PRIORITY_LABEL[p]}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="text-xs text-muted-foreground">תאריך יעד</span>
        <div className="mt-1">
          <DateField value={dueDate} onChange={setDueDate} />
        </div>
      </div>

      <label className="block">
        <span className="text-xs text-muted-foreground">הערה</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          dir="rtl"
          rows={2}
          className="mt-1 w-full rounded-lg bg-background border border-input px-3 py-2 text-sm outline-none focus:border-[color:var(--accent)]"
        />
      </label>

      <button
        onClick={async () => {
          if (!assertOnline()) return;
          // Clearing a note asks first (an empty title keeps the old one).
          if (!(await emptied.check(emptiedFields(item, { notes: notes.trim() || null })))) return;
          onSave({
            title: title.trim() || item.title,
            // Send category only when the user actually changed it.
            ...(category && category !== item.category ? { category } : {}),
            priority,
            notes: notes.trim() || null,
            due_date: dueDate || null,
          });
        }}
        disabled={saving}
        className="w-full h-12 rounded-xl bg-[color:var(--accent)] text-white text-sm font-semibold disabled:opacity-60"
      >
        {saving ? "שומר..." : "שמור"}
      </button>
    </div>
  );
}
