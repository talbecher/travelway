import { Link, createFileRoute } from "@tanstack/react-router";
import { LegalList, LegalPage, LegalSection } from "@/components/LegalPage";
import { LEGAL_CONTACT_EMAIL } from "@/lib/legal";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "תנאי שימוש · TravelWay" },
      { name: "description", content: "תנאי השימוש בשירות TravelWay" },
      { property: "og:title", content: "תנאי שימוש · TravelWay" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage title="תנאי שימוש">
      <p>TravelWay היא אפליקציה לתכנון טיולים. השימוש בה מהווה הסכמה לתנאים הקצרים האלה.</p>

      <LegalSection title="שירות בגרסת בטא">
        <p>
          השירות נמצא בבטא ומסופק כפי שהוא (AS IS), ללא אחריות מכל סוג. ייתכנו באגים, שינויים בנתונים או אי־זמינות זמנית.
          מומלץ לשמור לעצמכם גיבוי של מידע קריטי, כמו כרטיסים והזמנות.
        </p>
      </LegalSection>

      <LegalSection title="התוכן שלכם">
        <LegalList items={[
          "אתם אחראים לתוכן שאתם מעלים או מזינים: טיולים, מסמכים, תמונות והוצאות.",
          "העלו רק תוכן שמותר לכם להעלות, ושאין בו פגיעה בצד שלישי או הפרת חוק.",
          "מי שמשתתף בטיול משותף רואה את תוכן הטיול. שתפו קישור הצטרפות רק עם מי שאתם רוצים שיראה אותו.",
        ]} />
      </LegalSection>

      <LegalSection title="בדקו לפני שמסתמכים">
        <p>
          שעות פתיחה, מחירים, שערי מטבע, תחזית מזג אוויר, מרחקים ומסלולים מגיעים משירותים חיצוניים או מהזנה של משתמשים,
          ועלולים להיות לא מדויקים או לא עדכניים. יש לאמת מידע חשוב מול הגורם הרשמי (העסק, חברת התעופה, המלון)
          לפני שמסתמכים עליו. האחריות להחלטות בטיול היא שלכם.
        </p>
      </LegalSection>

      <LegalSection title="שימוש הוגן">
        <p>
          חלק מהפעולות, כמו חיפוש מקומות, מוגבלות במכסות יומיות לכל משתמש ולכל השירות. מי שמנסה לעקוף מכסות,
          לפגוע בשירות או לגשת לנתונים של אחרים, עלול להיחסם.
        </p>
      </LegalSection>

      <LegalSection title="שינוי והפסקת השירות">
        <p>
          אפשר לשנות את השירות או את התנאים, ולהפסיק אותו או חלקים ממנו, בכל עת. אם התנאים ישתנו מהותית,
          נעדכן את תאריך העדכון בראש העמוד.
        </p>
      </LegalSection>

      <LegalSection title="פרטיות ויצירת קשר">
        <p>
          על המידע שנשמר ועל מחיקתו ראו את <Link to="/privacy" className="underline">מדיניות הפרטיות</Link>.
          לשאלות: <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="underline" dir="ltr">{LEGAL_CONTACT_EMAIL}</a>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
