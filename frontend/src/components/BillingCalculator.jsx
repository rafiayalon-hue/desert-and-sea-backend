import { useMemo, useState } from "react";
import {
  calculateCharge, defaultExtraPersons, formatILS, listNights,
  loadPrices, savePrices, resetPrices, DEFAULT_PRICES,
} from "../utils/pricing";

// מחשבון חיוב (NEW 29.11.26) — מחשב סכום לגבייה מתוך מחירון, ומאפשר לשלוח
// את הסכום + לינק התשלום לאורח בוואטסאפ (wa.me, בלי Twilio).
//
// props:
//   booking      — ההזמנה (checkin, checkout, rooms, adults, children, total_price)
//   paymentLink  — לינק התשלום הנוכחי (מהשדה שבעמוד ההזמנה)
//   phone        — טלפון האורח
//   guestName    — שם האורח להודעה
//   waNumber     — פונקציה שממירה 05X... ל-972...

const box = {
  border: "1px solid var(--border-card)", borderRadius: 10,
  padding: 12, marginBottom: 12, background: "var(--bg-card)",
};
const small = { fontSize: ".76rem", color: "var(--text-muted)" };

function initialCabins(booking) {
  const r = booking.rooms || [];
  return ["sea", "desert"].filter((c) => r.includes(c));
}

function shortDate(iso) {
  const [, m, d] = iso.split("-");
  return `${d}.${m}`;
}

export default function BillingCalculator({ booking, paymentLink, phone, guestName, waNumber }) {
  const [open, setOpen] = useState(false);
  const [prices, setPrices] = useState(loadPrices);
  const [editPrices, setEditPrices] = useState(false);

  const [cabins, setCabins] = useState(() => initialCabins(booking));
  const [checkIn, setCheckIn] = useState(booking.checkin || "");
  const [checkOut, setCheckOut] = useState(booking.checkout || "");
  const [holidays, setHolidays] = useState([]);
  const [extraOverride, setExtraOverride] = useState(null);
  const [discount, setDiscount] = useState("");
  const [discountType, setDiscountType] = useState("ils");

  const nights = useMemo(() => listNights(checkIn, checkOut), [checkIn, checkOut]);
  const extraPersons =
    extraOverride !== null
      ? extraOverride
      : defaultExtraPersons(booking.adults, booking.children, cabins.length, prices);

  const result = useMemo(
    () => calculateCharge({
      cabins, nights, holidayDates: holidays, extraPersons,
      discount, discountType, prices,
    }),
    [cabins, nights, holidays, extraPersons, discount, discountType, prices],
  );

  const toggleCabin = (c) =>
    setCabins((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  const toggleHoliday = (date) =>
    setHolidays((prev) => (prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date]));

  const mhTotal = Number(booking.total_price) || 0;
  const diff = mhTotal ? result.total - mhTotal : null;

  const message =
    `שלום ${guestName || ""},\n` +
    `לינק לתשלום עבור השהות שלכם ב"מדבר וים"` +
    (checkIn && checkOut ? ` (${shortDate(checkIn)}–${shortDate(checkOut)})` : "") +
    `:\nסכום לתשלום: ${formatILS(result.total)} (כולל מע"מ)\n` +
    `${paymentLink || ""}`;

  const canSend = !!paymentLink && !!phone && result.total > 0;
  const sendWhatsApp = () => {
    window.open(
      `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(message)}`,
      "_blank", "noopener",
    );
  };

  const copyAmount = async () => {
    try { await navigator.clipboard.writeText(String(result.total)); }
    catch { /* ignore — המשתמש יכול להעתיק ידנית */ }
  };

  const setPrice = (cabin, kind, v) =>
    setPrices((p) => ({ ...p, [cabin]: { ...p[cabin], [kind]: v === "" ? "" : Number(v) } }));

  const persistPrices = () => {
    const clean = {
      ...prices,
      sea: { weekend: Number(prices.sea.weekend) || 0, midweek: Number(prices.sea.midweek) || 0 },
      desert: { weekend: Number(prices.desert.weekend) || 0, midweek: Number(prices.desert.midweek) || 0 },
      extraPerson: Number(prices.extraPerson) || 0,
    };
    setPrices(clean);
    if (!savePrices(clean)) alert("לא ניתן לשמור במכשיר הזה — המחירון יחזור לברירת מחדל ברענון");
    setEditPrices(false);
  };

  if (!open) {
    return (
      <button className="btn btn-secondary btn-sm" style={{ width: "100%", marginBottom: 10 }}
        onClick={() => setOpen(true)}>🧮 מחשבון חיוב</button>
    );
  }

  return (
    <div style={box} dir="rtl">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <strong>🧮 מחשבון חיוב</strong>
        <button className="btn btn-secondary btn-sm" onClick={() => setOpen(false)}>סגור</button>
      </div>

      {/* צימר */}
      <div style={{ ...small, marginBottom: 4 }}>צימר</div>
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <button className={`filter-btn ${cabins.includes("desert") ? "active" : ""}`}
          onClick={() => toggleCabin("desert")}>🏜️ מדבר</button>
        <button className={`filter-btn ${cabins.includes("sea") ? "active" : ""}`}
          onClick={() => toggleCabin("sea")}>🌊 ים</button>
      </div>

      {/* תאריכים */}
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <label style={{ flex: 1 }}>
          <div style={small}>כניסה</div>
          <input className="input" type="date" value={checkIn}
            onChange={(e) => { setCheckIn(e.target.value); setHolidays([]); }} />
        </label>
        <label style={{ flex: 1 }}>
          <div style={small}>יציאה</div>
          <input className="input" type="date" value={checkOut}
            onChange={(e) => { setCheckOut(e.target.value); setHolidays([]); }} />
        </label>
      </div>

      {/* לילות + חג */}
      {nights.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ ...small, marginBottom: 4 }}>
            {nights.length} לילות — סמן "חג" ללילות שמתומחרים כחג
          </div>
          {nights.map((n) => {
            const isHoliday = holidays.includes(n.date);
            const type = n.weekend ? "סופ״ש" : isHoliday ? "חג" : "אמצע שבוע";
            return (
              <div key={n.date} style={{
                display: "flex", alignItems: "center", gap: 8, padding: "3px 0",
                fontSize: ".82rem", borderBottom: "1px dashed var(--border-card)",
              }}>
                <span style={{ width: 78 }}>{n.dayName} {shortDate(n.date)}</span>
                <span style={{ flex: 1, color: n.weekend || isHoliday ? "var(--terra)" : "var(--text-muted)" }}>
                  {type}
                </span>
                {!n.weekend && (
                  <label style={{ display: "flex", gap: 4, alignItems: "center", cursor: "pointer" }}>
                    <input type="checkbox" checked={isHoliday} onChange={() => toggleHoliday(n.date)} />
                    חג
                  </label>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* אנשים נוספים + הנחה */}
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <label style={{ flex: 1 }}>
          <div style={small}>אנשים נוספים (מעל 2 לצימר)</div>
          <input className="input" type="number" min="0" value={extraPersons}
            onChange={(e) => setExtraOverride(e.target.value === "" ? 0 : Number(e.target.value))} />
        </label>
        <label style={{ flex: 1 }}>
          <div style={small}>הנחה</div>
          <div style={{ display: "flex", gap: 4 }}>
            <input className="input" type="number" min="0" value={discount} placeholder="0"
              onChange={(e) => setDiscount(e.target.value)} />
            <button className="filter-btn" onClick={() => setDiscountType(discountType === "ils" ? "pct" : "ils")}
              title="החלף בין שקלים לאחוזים">
              {discountType === "ils" ? "₪" : "%"}
            </button>
          </div>
        </label>
      </div>

      {/* פירוט */}
      <div style={{ background: "var(--terra-bg)", borderRadius: 8, padding: 10, marginBottom: 10 }}>
        {result.lines.map((l, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: ".82rem", padding: "2px 0" }}>
            <span>
              {l.label} · {l.qty} × {formatILS(l.unit)}
              {l.note && <span style={small}> ({l.note})</span>}
            </span>
            <span>{formatILS(l.amount)}</span>
          </div>
        ))}
        {result.discountAmount > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".82rem", padding: "2px 0", color: "var(--success)" }}>
            <span>הנחה{discountType === "pct" ? ` (${discount}%)` : ""}</span>
            <span>−{formatILS(result.discountAmount)}</span>
          </div>
        )}
        <div style={{
          display: "flex", justifyContent: "space-between", marginTop: 6, paddingTop: 6,
          borderTop: "1px solid var(--border-card)", fontWeight: 700, fontSize: "1rem",
        }}>
          <span>סה״כ לתשלום (כולל מע״מ)</span>
          <span>{formatILS(result.total)}</span>
        </div>
      </div>

      {/* אזהרות + השוואה למיניהוטל */}
      {result.warnings.map((w, i) => (
        <div key={i} style={{ fontSize: ".78rem", color: "var(--warning)", marginBottom: 4 }}>⚠️ {w}</div>
      ))}
      {diff !== null && diff !== 0 && (
        <div style={{ fontSize: ".78rem", color: "var(--warning)", marginBottom: 6 }}>
          ⚠️ במיניהוטל: {formatILS(mhTotal)} · הפרש מהמחשבון: {diff > 0 ? "+" : "−"}{formatILS(Math.abs(diff))}
        </div>
      )}
      {diff === 0 && (
        <div style={{ fontSize: ".78rem", color: "var(--success)", marginBottom: 6 }}>✓ זהה לסכום במיניהוטל</div>
      )}

      {/* פעולות */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
        <button className="btn btn-secondary btn-sm" onClick={copyAmount}>📋 העתק סכום ללינק</button>
        <button className="btn btn-primary btn-sm" disabled={!canSend} onClick={sendWhatsApp}
          title={canSend ? "" : "דרוש לינק תשלום וטלפון"}>
          💬 שלח לאורח בוואטסאפ
        </button>
      </div>
      {!paymentLink && (
        <div style={small}>צור לינק בסכום הזה ב-360, הדבק אותו בשדה שלמטה ושמור — ואז יופעל כפתור השליחה.</div>
      )}

      {/* מחירון */}
      <div style={{ marginTop: 10 }}>
        <button className="btn btn-secondary btn-sm" onClick={() => setEditPrices(!editPrices)}>
          ⚙️ מחירון
        </button>
        {editPrices && (
          <div style={{ marginTop: 8 }}>
            <div style={{ ...small, marginBottom: 6 }}>נשמר במכשיר הזה בלבד. כל המחירים כוללים מע״מ.</div>
            {[["sea", "ים"], ["desert", "מדבר"]].map(([c, label]) => (
              <div key={c} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
                <span style={{ width: 50 }}>{label}</span>
                <input className="input" type="number" value={prices[c].midweek}
                  onChange={(e) => setPrice(c, "midweek", e.target.value)} title="אמצע שבוע" />
                <input className="input" type="number" value={prices[c].weekend}
                  onChange={(e) => setPrice(c, "weekend", e.target.value)} title="סופ״ש/חג" />
              </div>
            ))}
            <div style={{ ...small, marginBottom: 4 }}>(שמאל: סופ״ש/חג · ימין: אמצע שבוע)</div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
              <span style={{ width: 50 }}>אדם נוסף</span>
              <input className="input" type="number" value={prices.extraPerson}
                onChange={(e) => setPrices((p) => ({ ...p, extraPerson: e.target.value === "" ? "" : Number(e.target.value) }))} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-primary btn-sm" onClick={persistPrices}>שמור מחירון</button>
              <button className="btn btn-secondary btn-sm"
                onClick={() => { resetPrices(); setPrices(DEFAULT_PRICES); }}>איפוס</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
