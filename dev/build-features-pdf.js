// Dev only: builds FEATURES.pdf (screenshots of the browser preview + Hebrew captions).
// Usage: node dev/preview-server.js 5199 &  then  node dev/build-features-pdf.js
// Screenshots live in dev/feature-shots/ (taken from the preview, 480x900 @2x).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const shots = path.join(__dirname, 'feature-shots');
const F = [
  ['01-main', 'מסך פתיחה ושורת קלט חכמה', ['מסך פתיחה עם שלושת הצעדים הראשונים.', 'צ\'יפים אוטומטיים: הקובץ הפתוח בעורך ושורות הקוד המסומנות מצורפים להודעה בלי הקלדה.', 'שורת קלט עם בורר מודל, מצב הרשאות, כפתור צירוף ופקודות, ומד הקשר.']],
  ['10-chat', 'שיחה עם Claude – הכול מוצג בשרשור', ['חשיבה, קריאות כלים (Read, Bash, Edit) ורשימת משימות חיה.', 'תשובות Markdown עם טבלאות ובלוקי קוד עם הדגשת תחביר וכפתור העתקה.', 'שורת סיכום: משך, טוקנים ומספר סבבים. שורות פעילות של ה-CLI (הוקים, ניסיונות חוזרים) כשורות מקופלות.']],
  ['11-permission', 'בקשות הרשאה', ['כל פעולה רגישה מציגה כרטיס אישור עם הפקודה המלאה.', 'אישור חד-פעמי, אישור קבוע לאותה פעולה, או דחייה עם הסבר ל-Claude.', 'עובד גם עם מקלדת (מספרים 1–3).']],
  ['12-plan', 'מצב תוכנית', ['Claude מציג תוכנית לפני שהוא משנה משהו.', 'אפשר לאשר, להמשיך לתכנן, או להוסיף הערה.']],
  ['13-question', 'שאלות מ-Claude', ['כשחסר מידע, Claude שואל שאלה עם אפשרויות ותיאור לכל אחת.', 'אפשר לבחור, לכתוב תשובה חופשית, או לדלג.']],
  ['07-mode', 'מצבי הרשאות', ['לפני עריכה (שואל), עריכה אוטומטית, תוכנית, וללא הרשאות (מופעל רק בהגדרה מפורשת).', 'ברירת המחדל נקבעת בהגדרות התוסף.']],
  ['03-drawer', 'ריבוי שיחות והיסטוריה', ['מגירה עם כל השיחות הפתוחות והישנות, חיפוש ומסננים.', 'סימון מצב לכל שיחה: רצה, ממתינה לאישור, לא נקראה.', 'מעבר בין שיחות גם כשאחת עובדת ברקע; שינוי שם וסגירה.']],
  ['05-slash', 'תפריט פקודות וסקילים', ['הקלדת / פותחת תפריט של פקודות, סקילים ופקודות פרויקט.', 'כולל /btw לשאלה צדדית, /diff, /plan, /review ועוד.']],
  ['06-attach', 'צירוף קבצים ותמונות', ['כפתור + לצירוף תמונה או אזכור קובץ.', 'הקלדת @ פותחת השלמה של קבצים ותיקיות בפרויקט.']],
  ['04-mcp', 'ניהול שרתי MCP', ['חלון עם כל השרתים, מצב חיבור, מספר כלים ושגיאות.', 'השבתה, הפעלה, חיבור מחדש, הסרה והוספת שרת חדש.']],
  ['14-changes', 'כרטיס שינויים מצטבר', ['בסוף סבב: כל הקבצים ששונו עם מספר שורות שנוספו ונמחקו.', 'לחיצה על קובץ פותחת אותו בעורך; אישור או דחייה של השינויים.']],
  ['17-gauge', 'מד הקשר', ['אחוז ניצול חלון ההקשר עם פירוט: הודעות, כלים, זיכרון, MCP, וחיץ דחיסה.', 'צבע אזהרה ב-70% וצבע סכנה ב-85%.']],
  ['15-error', 'כרטיס שגיאה וניסיון חוזר', ['כשה-CLI נכשל (למשל לא מחובר) מוצגת הודעה ברורה.', 'כפתור "נסה שוב" וזמן הריצה.']],
  ['18-light-chat', 'ערכת נושא בהירה ונגישות', ['מתאים אוטומטית לערכת הנושא של VS Code, או נקבע ידנית.', 'תצוגת מיקוד, חותמות זמן, גודל גופן, הפחתת תנועה ויישור RTL מלא.']],
];

const img = (n) => 'data:image/png;base64,' + fs.readFileSync(path.join(shots, n + '.png')).toString('base64');
const card = ([n, t, pts], i) => `<div class="f"><img src="${img(n)}"><div><h2><span>${i + 1}</span>${t}</h2><ul>${pts.map((p) => `<li>${p}</li>`).join('')}</ul></div></div>`;
let body = '';
for (let i = 0; i < F.length; i += 2) body += `<section>${card(F[i], i)}${F[i + 1] ? card(F[i + 1], i + 1) : ''}</section>`;

const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>
@page{size:A4;margin:0}
*{box-sizing:border-box}body{margin:0;font-family:'DejaVu Sans','FreeSans',sans-serif;color:#1f1f1f}
.cover{height:297mm;background:#1a1a1a;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;page-break-after:always;text-align:center}
.cover h1{font-size:44px;margin:0 0 12px}.cover p{font-size:20px;color:#d97757;margin:4px 0}.cover small{color:#aaa;margin-top:40px}
section{height:297mm;padding:14mm 14mm;page-break-after:always;display:flex;flex-direction:column;gap:10mm}
.f{flex:1;display:flex;gap:9mm;align-items:center;min-height:0}
.f img{height:100%;max-height:118mm;width:auto;border:1px solid #ccc;border-radius:8px;box-shadow:0 2px 10px #0003}
h2{font-size:19px;margin:0 0 10px;display:flex;gap:10px;align-items:center}
h2 span{background:#d97757;color:#fff;border-radius:50%;width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;font-size:15px;flex:none}
ul{margin:0;padding-inline-start:18px;font-size:14px;line-height:1.7}
</style><body>
<div class="cover"><h1>Claude Code Local</h1><p>תוסף VS Code בעברית ל-Claude Code CLI</p><p>סקירת פיצ'רים עם צילומי מסך</p><small>צילומי המסך נלקחו מתצוגת הדפדפן של התוסף (מארח מדומה)</small></div>
${body}</body></html>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent(html);
  await p.pdf({ path: path.join(__dirname, '..', 'FEATURES.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await b.close();
  console.log('FEATURES.pdf written');
})();
