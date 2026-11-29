// מחירון וחישוב חיוב — מדבר וים (NEW 29.11.26)
//
// כללים (נקבעו ע"י רפי):
//  - לילה של חמישי וגם לילה של שישי = סופ"ש. לילה של שבת (מוצ"ש) = אמצע שבוע.
//  - חג: מסומן ידנית לכל לילה (מחירי חג מוזנים ידנית במיניהוטל) ומתומחר כמו סופ"ש.
//  - כל המחירים כוללים מע"מ — לא מוסיפים מע"מ מעבר לזה.
//  - זוג או בודד בצימר — אותו מחיר. אדם נוסף בצימר (מבוגר או ילד) — 150 ₪ ללילה.
//  - לשני הצימרים — סכום שני הצימרים.
//  - הנחה: בדרך כלל בשקלים, לפעמים באחוזים.
//  - סופ"ש/חג: בדרך כלל מינימום 2 לילות (אזהרה בלבד, לא חוסם).

export const DEFAULT_PRICES = {
  sea:    { weekend: 900, midweek: 800 },
  desert: { weekend: 850, midweek: 750 },
  extraPerson: 150,
  includedPerCabin: 2,
};

const PRICES_KEY = "ds_price_list_v1";

// localStorage עלול להיכשל (חלון פרטי / חסימה) — תמיד נופלים חזרה לברירת המחדל.
export function loadPrices() {
  try {
    const raw = localStorage.getItem(PRICES_KEY);
    if (!raw) return DEFAULT_PRICES;
    const p = JSON.parse(raw);
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
    return {
      sea:    { weekend: num(p?.sea?.weekend, 900),    midweek: num(p?.sea?.midweek, 800) },
      desert: { weekend: num(p?.desert?.weekend, 850), midweek: num(p?.desert?.midweek, 750) },
      extraPerson: num(p?.extraPerson, 150),
      includedPerCabin: DEFAULT_PRICES.includedPerCabin,
    };
  } catch {
    return DEFAULT_PRICES;
  }
}

export function savePrices(prices) {
  try { localStorage.setItem(PRICES_KEY, JSON.stringify(prices)); return true; }
  catch { return false; }
}

export function resetPrices() {
  try { localStorage.removeItem(PRICES_KEY); } catch { /* ignore */ }
}

const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

// "2026-12-03" → Date מקומי בצהריים (נמנע מהזזת יום בגלל אזור זמן)
function parseDate(str) {
  if (!str) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

function isoDate(d) {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// חמישי(4) ושישי(5) = סופ"ש
export function isWeekendNight(date) {
  const d = date.getDay();
  return d === 4 || d === 5;
}

// רשימת הלילות בין צ'ק-אין (כולל) לצ'ק-אאוט (לא כולל)
export function listNights(checkIn, checkOut) {
  const start = parseDate(checkIn);
  const end = parseDate(checkOut);
  if (!start || !end || end <= start) return [];
  const nights = [];
  const cur = new Date(start);
  while (cur < end && nights.length < 120) {
    nights.push({
      date: isoDate(cur),
      dayName: DAY_NAMES[cur.getDay()],
      weekend: isWeekendNight(cur),
    });
    cur.setDate(cur.getDate() + 1);
  }
  return nights;
}

// מספר האנשים הנוספים ברירת מחדל: סה"כ אורחים פחות 2 לכל צימר
export function defaultExtraPersons(adults, children, cabinCount, prices = DEFAULT_PRICES) {
  const guests = (Number(adults) || 0) + (Number(children) || 0);
  return Math.max(0, guests - prices.includedPerCabin * Math.max(1, cabinCount));
}

/**
 * חישוב חיוב.
 * input: {
 *   cabins: ["sea"] | ["desert"] | ["sea","desert"],
 *   nights: [{date, dayName, weekend}],
 *   holidayDates: Set<string> | string[]   // לילות שסומנו כחג
 *   extraPersons: number,                  // סה"כ אנשים נוספים (לכל הלילות)
 *   discount: number, discountType: "ils" | "pct",
 *   prices
 * }
 * מחזיר: { lines, subtotal, discountAmount, total, warnings, nightsCount }
 */
export function calculateCharge({
  cabins = [],
  nights = [],
  holidayDates = [],
  extraPersons = 0,
  discount = 0,
  discountType = "ils",
  prices = DEFAULT_PRICES,
}) {
  const holidays = holidayDates instanceof Set ? holidayDates : new Set(holidayDates);
  const lines = [];
  const warnings = [];
  const cabinLabel = { sea: "צימר ים", desert: "צימר מדבר" };

  const priceTypeOf = (n) => (n.weekend || holidays.has(n.date) ? "weekend" : "midweek");
  const weekendNights = nights.filter((n) => priceTypeOf(n) === "weekend");
  const midweekNights = nights.filter((n) => priceTypeOf(n) === "midweek");

  for (const cabin of cabins) {
    const p = prices[cabin];
    if (!p) continue;
    if (midweekNights.length) {
      lines.push({
        label: `${cabinLabel[cabin]} — אמצע שבוע`,
        qty: midweekNights.length, unit: p.midweek,
        amount: midweekNights.length * p.midweek,
      });
    }
    if (weekendNights.length) {
      const holidayCount = weekendNights.filter((n) => holidays.has(n.date) && !n.weekend).length;
      lines.push({
        label: `${cabinLabel[cabin]} — סופ"ש/חג`,
        qty: weekendNights.length, unit: p.weekend,
        amount: weekendNights.length * p.weekend,
        note: holidayCount ? `מתוכם ${holidayCount} לילות חג` : undefined,
      });
    }
  }

  const extra = Math.max(0, Math.floor(Number(extraPersons) || 0));
  if (extra > 0 && nights.length) {
    lines.push({
      label: `אדם נוסף (${extra} × ${nights.length} לילות)`,
      qty: extra * nights.length, unit: prices.extraPerson,
      amount: extra * nights.length * prices.extraPerson,
    });
  }

  const subtotal = lines.reduce((s, l) => s + l.amount, 0);

  const d = Math.max(0, Number(discount) || 0);
  let discountAmount = discountType === "pct" ? Math.round((subtotal * Math.min(d, 100)) / 100) : d;
  if (discountAmount > subtotal) {
    warnings.push("ההנחה גדולה מהסכום — הוגבלה לסכום המלא");
    discountAmount = subtotal;
  }
  const total = Math.max(0, subtotal - discountAmount);

  if (!cabins.length) warnings.push("לא נבחר צימר");
  if (!nights.length) warnings.push("אין לילות — בדוק תאריכי כניסה/יציאה");
  if (weekendNights.length && nights.length < 2) {
    warnings.push('לילה בודד של סופ"ש/חג — בדרך כלל מינימום 2 לילות');
  }

  return { lines, subtotal, discountAmount, total, warnings, nightsCount: nights.length };
}

export function formatILS(n) {
  return `₪${Math.round(Number(n) || 0).toLocaleString("he-IL")}`;
}
