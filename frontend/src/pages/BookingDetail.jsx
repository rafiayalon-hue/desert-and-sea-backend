import { useState } from "react";
import { useBooking } from "../hooks/useBookings";
import { WHATSAPP_MESSAGES } from "../data/whatsappMessages";
import BillingCalculator from "../components/BillingCalculator"; // NEW (29.11.26)

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/api`
  : "https://selfless-happiness-production.up.railway.app/api";

const LANGUAGES = [
  { value: "he", label: "🇮🇱 עברית" },
  { value: "en", label: "🇬🇧 English" },
  { value: "es", label: "🇪🇸 Español" },
  { value: "fr", label: "🇫🇷 Français" },
];

const MESSAGES = [
  { type: "booking_confirmation", label: "1. אישור הזמנה",    templateId: 1 },
  { type: "pre_arrival",          label: "2. לפני הגעה",      templateId: 2 },
  { type: "checkin_code",         label: "3. כניסה + קוד",    templateId: 3 },
  { type: "checkout_payment",     label: "4. יציאה + תשלום",  templateId: 4 },
  { type: "review_request",       label: "5. ביקורת",         templateId: 5 },
];

// NEW (9.10.26): שיוך צימר — הערכים כפי שמגיעים מ-MiniHotel (כולל שגיאת הכתיב Sesert)
const ROOM_OPTIONS = [
  { value: "Sea",     label: "🌊 ים" },
  { value: "Sesert",  label: "🏜️ מדבר" },
  { value: "Des_Sea", label: "🏜️🌊 שני הצימרים" },
];
const IMPORT_STATUSES = ["channel manager", "homepage", "הקצאה"];
const VERIFIED_MARK = "[נבדק ב-MiniHotel]";

function currentRoomValue(booking) {
  const r = booking.rooms || [];
  if (r.includes("desert") && r.includes("sea")) return "Des_Sea";
  if (r.includes("desert")) return "Sesert";
  if (r.includes("sea")) return "Sea";
  return "";
}

const CANCELLATION_TAGS = [
  { value: "internal_block", label: "🔒 חסימה פנימית" },
  { value: "guest_cancel",   label: "❌ ביטול אורח" },
  { value: "direct_switch",  label: "🔄 מעבר ישיר מ-Airbnb" },
];

function Section({ title, children }) {
  return (
    <div className="detail-section">
      <div className="detail-section-title">{title}</div>
      {children}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{children || "—"}</span>
    </div>
  );
}

function buildMessageBody(templateId, lang, booking, ttlockCode, paymentLink, checkinTime, checkoutTime) {
  const tpl = WHATSAPP_MESSAGES.find(m => m.id === templateId);
  if (!tpl) return "";
  const text = tpl.langs[lang] || tpl.langs["he"] || "";
  const roomDisplay = booking.rooms?.includes("desert") && booking.rooms?.includes("sea")
    ? "מדבר + ים" : booking.rooms?.includes("desert") ? "מדבר" : "ים";
  return text
    .replace(/\{שם_אורח\}/g,      booking.full_name || "")
    .replace(/\{צימר\}/g,          roomDisplay)
    .replace(/\{תאריך_כניסה\}/g,   booking.checkin_label  || booking.checkin  || "")
    .replace(/\{תאריך_יציאה\}/g,   booking.checkout_label || booking.checkout || "")
    .replace(/\{שעת_כניסה\}/g,     checkinTime  || "14:00")
    .replace(/\{שעת_יציאה\}/g,     checkoutTime || "14:00")
    .replace(/\{קוד\}/g,           ttlockCode || "____")
    .replace(/\{מחיר\}/g,          booking.total_price?.toLocaleString() || "")
    .replace(/\{לינק_סליקה\}/g,    paymentLink || "");
}

// NEW (30.9.26): מספר לקישור wa.me — 0541234567 → 972541234567
function waNumber(phone) {
  let p = (phone || "").replace(/\D/g, "");
  if (p.startsWith("0")) p = "972" + p.slice(1);
  return p;
}

async function patchBooking(bookingId, data) {
  const res = await fetch(`${API_BASE}/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return res.ok;
}

// ─── Inline time editor (reusable) ─────────────────────────────────────────
function TimeEditor({ label, value, onSave }) {
  const [editing, setEditing] = useState(false);
  const [input,   setInput]   = useState(value);
  const [saving,  setSaving]  = useState(false);

  const handleSave = async () => {
    setSaving(true);
    await onSave(input);
    setSaving(false);
    setEditing(false);
  };

  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">
        {editing ? (
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="time"
              className="input"
              style={{ width: 110, padding: "4px 8px", fontSize: ".85rem" }}
              value={input}
              onChange={e => setInput(e.target.value)}
              autoFocus
            />
            <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
              {saving ? "..." : "שמור"}
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setEditing(false)}>ביטול</button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span>{value}</span>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: ".72rem", padding: "2px 6px" }}
              onClick={() => { setInput(value); setEditing(true); }}>✏️</button>
          </div>
        )}
      </span>
    </div>
  );
}

// ─── Inline adults/children editor ─────────────────────────────────────────
// עריכה ידנית של מספר מבוגרים/ילדים. נשמר ל-DB דרך patchBooking (adults/children).
// שימושי לתיקון הזמנות ישנות שנכנסו עם ברירת המחדל (1/0) לפני שה-webhook
// התחיל למפות את מספר האורחים.
function CountEditor({ label, adults, children, onSave }) {
  const [editing, setEditing] = useState(false);
  const [a,       setA]       = useState(adults);
  const [c,       setC]       = useState(children);
  const [saving,  setSaving]  = useState(false);

  const handleSave = async () => {
    setSaving(true);
    await onSave(Number(a), Number(c));
    setSaving(false);
    setEditing(false);
  };

  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">
        {editing ? (
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: ".68rem", color: "var(--text-muted)" }}>
              מבוגרים
              <input type="number" min={0} className="input"
                style={{ width: 56, padding: "4px 8px", fontSize: ".85rem", textAlign: "center" }}
                value={a} onChange={e => setA(e.target.value)} autoFocus />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: ".68rem", color: "var(--text-muted)" }}>
              ילדים
              <input type="number" min={0} className="input"
                style={{ width: 56, padding: "4px 8px", fontSize: ".85rem", textAlign: "center" }}
                value={c} onChange={e => setC(e.target.value)} />
            </label>
            <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
              {saving ? "..." : "שמור"}
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setEditing(false)}>ביטול</button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span dir="ltr">{adults} / {children}</span>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: ".72rem", padding: "2px 6px" }}
              onClick={() => { setA(adults); setC(children); setEditing(true); }}>✏️</button>
          </div>
        )}
      </span>
    </div>
  );
}

export default function BookingDetail({ bookingId, navigate }) {
  const { booking, loading } = useBooking(bookingId);

  const [language,      setLanguage]      = useState("");
  const [cancelTag,     setCancelTag]     = useState("");
  const [backupOpen,    setBackupOpen]    = useState(false);
  const [backup,        setBackup]        = useState({ first_name: "", phone: "", language: "he" });
  const [sentMessages,  setSentMessages]  = useState([]);
  const [sendingType,   setSendingType]   = useState(null);
  const [previewMsg,    setPreviewMsg]    = useState(null);

  // שם אורח
  const [editingName,  setEditingName]  = useState(false);
  const [nameInput,    setNameInput]    = useState("");
  const [savingName,   setSavingName]   = useState(false);
  const [localName,    setLocalName]    = useState(null);

  // טלפון
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneInput,   setPhoneInput]   = useState("");
  const [savingPhone,  setSavingPhone]  = useState(false);
  const [localPhone,   setLocalPhone]   = useState(null);

  // שעות כניסה/יציאה
  const [localCheckinTime,  setLocalCheckinTime]  = useState(null);
  const [localCheckoutTime, setLocalCheckoutTime] = useState(null);

  // מבוגרים/ילדים
  const [localAdults,   setLocalAdults]   = useState(null);
  const [localChildren, setLocalChildren] = useState(null);

  // הערות
  const [internalNotes, setInternalNotes] = useState(null);
  const [savingNotes,   setSavingNotes]   = useState(false);
  const [notesSaved,    setNotesSaved]    = useState(false);

  // תשלום
  const [paymentMethod, setPaymentMethod] = useState(null);
  const [paymentLink,   setPaymentLink]   = useState(null);
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentSaved,  setPaymentSaved]  = useState(false);

  // קוד כניסה — TTLock
  const [localTtlockCode, setLocalTtlockCode] = useState(null); // עדכון מהשרת בסשן הנוכחי
  const [showCodeForm,    setShowCodeForm]    = useState(false); // הצגת טופס יצירה מחדש
  const [manualCode,      setManualCode]      = useState("");
  const [creatingCode,    setCreatingCode]    = useState(false);
  const [codeError,       setCodeError]       = useState(null);

  // מחיקת הזמנה
  const [deleting, setDeleting] = useState(false);

  // NEW (9.10.26): שינוי צימר
  const [roomInput,  setRoomInput]  = useState(null);
  const [savingRoom, setSavingRoom] = useState(false);

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>טוען...</div>;
  if (!booking) return (
    <div style={{ padding: 40, textAlign: "center" }}>
      <div style={{ color: "var(--text-muted)", marginBottom: 16 }}>הזמנה לא נמצאה</div>
      <button className="btn btn-secondary" onClick={() => navigate("bookings")}>← חזרה</button>
    </div>
  );

  const displayName   = localName     !== null ? localName     : (booking.full_name     || "");
  const notes         = internalNotes !== null ? internalNotes : (booking.notes         || "");
  const curPayMethod  = paymentMethod !== null ? paymentMethod : (booking.payment_method || "credit_link");
  const curPayLink    = paymentLink   !== null ? paymentLink   : (booking.payment_link   || "");
  const phone         = localPhone    !== null ? localPhone    : (booking.guest_phone    || "");
  const checkinTime   = localCheckinTime  !== null ? localCheckinTime  : (booking.checkin_time  || "14:00");
  const checkoutTime  = localCheckoutTime !== null ? localCheckoutTime : (booking.checkout_time || "14:00");
  const adults        = localAdults   !== null ? localAdults   : (booking.adults   ?? 0);
  const children      = localChildren !== null ? localChildren : (booking.children ?? 0);
  // קוד פעיל: אם לחצו "צור קוד חדש" מציגים את הטופס גם אם יש כבר קוד קיים
  const ttlockCode    = showCodeForm ? null : (localTtlockCode !== null ? localTtlockCode : (booking.entry_code || null));

  const isCancelled = booking.status === "cancelled";

  // NEW (9.10.26): בעיות שמונעות קוד / הודעות
  const roomValue   = currentRoomValue(booking);
  const isImported  = IMPORT_STATUSES.includes((booking.status || "").trim().toLowerCase());
  const issues = isCancelled ? [] : [
    !roomValue && "אין צימר משויך — לא ניתן ליצור קוד כניסה",
    !phone && "אין טלפון — לא יישלחו הודעות וקוד",
    isImported && !notes.includes(VERIFIED_MARK) && "נכנסה מייבוא — לוודא ב-MiniHotel שלא בוטלה או הוחלפה",
  ].filter(Boolean);
  const milkMatch = notes.match(/^חלב:\s*(.+)$/m);
  const milk = milkMatch ? milkMatch[1].trim() : null;

  const saveRoom = async () => {
    const val = roomInput ?? roomValue;
    if (!val || val === roomValue) return;
    if (!window.confirm("לשנות צימר? אם יש קוד כניסה הוא יועבר למנעול החדש והישן יימחק.")) return;
    setSavingRoom(true);
    try {
      const ok = await patchBooking(booking.id, { room_name: val });
      if (ok) window.location.reload();
      else alert("שמירה נכשלה");
    } catch { alert("שגיאת רשת"); }
    finally { setSavingRoom(false); }
  };

  const markVerified = async () => {
    const newNotes = notes ? `${notes}\n${VERIFIED_MARK}` : VERIFIED_MARK;
    const ok = await patchBooking(booking.id, { notes: newNotes });
    if (ok) setInternalNotes(newNotes);
    else alert("שמירה נכשלה");
  };
  const isAirbnb    = (booking.source || "").toLowerCase() === "airbnb";
  const lang        = language || "he";

  // יוצר קוד כניסה בפועל — קורא ל-backend שמתכנת את המנעול ב-TTLock.
  // אם אין manualCode/proposed_entry_code, השרת קובע ברירת מחדל (4 ספרות אחרונות של הטלפון).
  const createCode = async () => {
    setCreatingCode(true);
    setCodeError(null);
    try {
      const codeToUse = (manualCode || booking.proposed_entry_code || "").trim();
      const params = new URLSearchParams();
      if (codeToUse) params.set("passcode", codeToUse);
      const qs = params.toString();
      const res = await fetch(
        `${API_BASE}/locks/bookings/${booking.id}/assign-code${qs ? `?${qs}` : ""}`,
        { method: "POST" }
      );
      const data = await res.json();
      if (res.ok && data.entry_code) {
        setLocalTtlockCode(data.entry_code);
        setShowCodeForm(false);
        setManualCode("");
      } else {
        setCodeError(data.detail || "יצירת קוד נכשלה — נסה שוב");
      }
    } catch {
      setCodeError("שגיאת רשת — נסה שוב");
    } finally {
      setCreatingCode(false);
    }
  };

  const openPreview = (type, templateId) => {
    const body = buildMessageBody(templateId, lang, booking, ttlockCode, curPayLink, checkinTime, checkoutTime);
    setPreviewMsg({ type, templateId, body });
  };

  const confirmSend = async () => {
    if (!previewMsg) return;
    setSendingType(previewMsg.type);
    try {
      const res = await fetch(`${API_BASE}/messages/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, body: previewMsg.body, booking_id: booking.id, message_type: previewMsg.type }),
      });
      const data = await res.json();
      if (data.status === "sent") setSentMessages(prev => [...prev, previewMsg.type]);
      else alert("שליחה נכשלה — בדוק יומן הודעות");
    } catch { alert("שגיאת רשת"); }
    finally { setSendingType(null); setPreviewMsg(null); }
  };

  // NEW (30.9.26): פותח וואטסאפ (wa.me) עם ההודעה מוכנה — בלי Twilio.
  // נשלח מהוואטסאפ של המכשיר שלוחץ (לא מהמספר העסקי).
  const openInWhatsApp = () => {
    if (!previewMsg) return;
    window.open(`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(previewMsg.body)}`, "_blank", "noopener");
    setSentMessages(prev => [...prev, previewMsg.type]);
    setPreviewMsg(null);
  };

  const saveName = async () => {
    if (!nameInput.trim()) return;
    setSavingName(true);
    try {
      const ok = await patchBooking(booking.id, { guest_name: nameInput.trim() });
      if (ok) { setLocalName(nameInput.trim()); setEditingName(false); }
      else alert("שמירה נכשלה");
    } catch { alert("שגיאת רשת"); }
    finally { setSavingName(false); }
  };

  const savePhone = async () => {
    if (!phoneInput.trim()) return;
    setSavingPhone(true);
    try {
      const res = await fetch(
        `${API_BASE}/guests/by-name/phone?name=${encodeURIComponent(booking.full_name)}`,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: phoneInput.trim() }) }
      );
      if (res.ok) { setLocalPhone(phoneInput.trim()); setEditingPhone(false); }
      else alert("שמירה נכשלה");
    } catch { alert("שגיאת רשת"); }
    finally { setSavingPhone(false); }
  };

  const saveCheckinTime = async (val) => {
    const ok = await patchBooking(booking.id, { checkin_time: val });
    if (ok) setLocalCheckinTime(val);
    else alert("שמירה נכשלה");
  };

  const saveCheckoutTime = async (val) => {
    const ok = await patchBooking(booking.id, { checkout_time: val });
    if (ok) setLocalCheckoutTime(val);
    else alert("שמירה נכשלה");
  };

  const saveGuestCount = async (newAdults, newChildren) => {
    const ok = await patchBooking(booking.id, { adults: newAdults, children: newChildren });
    if (ok) { setLocalAdults(newAdults); setLocalChildren(newChildren); }
    else alert("שמירה נכשלה");
  };

  const saveNotes = async () => {
    setSavingNotes(true);
    const ok = await patchBooking(booking.id, { notes });
    setSavingNotes(false);
    if (ok) { setNotesSaved(true); setTimeout(() => setNotesSaved(false), 2000); }
    else alert("שמירה נכשלה");
  };

  const savePayment = async () => {
    setSavingPayment(true);
    const ok = await patchBooking(booking.id, { payment_method: curPayMethod, payment_link: curPayLink });
    setSavingPayment(false);
    if (ok) { setPaymentSaved(true); setTimeout(() => setPaymentSaved(false), 2000); }
    else alert("שמירה נכשלה");
  };

  const deleteBooking = async () => {
    const confirmed = window.confirm(
      `למחוק לצמיתות את ההזמנה של ${displayName} (#${booking.minihotel_id || booking.id})?\n\nפעולה זו בלתי הפיכה.`
    );
    if (!confirmed) return;
    setDeleting(true);
    try {
      const res = await fetch(`${API_BASE}/bookings/${booking.id}`, { method: "DELETE" });
      if (res.ok) {
        navigate("bookings");
      } else {
        alert("מחיקה נכשלה");
        setDeleting(false);
      }
    } catch {
      alert("שגיאת רשת");
      setDeleting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate("bookings")}>← הזמנות</button>
          <div>
            <div className="page-title" style={{ fontSize: "1.3rem" }}>{displayName}</div>
            <div className="page-subtitle">הזמנה #{booking.minihotel_id || booking.id}</div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className={`room-tag ${booking.room_color}`} style={{ fontSize: ".85rem" }}>{booking.room_display}</span>
          <span className={`status-badge ${booking.status}`}>{booking.status_label}</span>
          <button className="btn btn-secondary btn-sm" style={{ color: "#c0392b", borderColor: "#c0392b" }}
            onClick={deleteBooking} disabled={deleting}>
            {deleting ? "מוחק..." : "🗑️ מחק הזמנה"}
          </button>
        </div>
      </div>

      {issues.length > 0 && (
        <div style={{ background: "#fdecea", border: "1px solid #e74c3c", borderRadius: 10, padding: "10px 14px", marginBottom: 14, fontSize: ".88rem" }}>
          <div style={{ fontWeight: 700, color: "#c0392b", marginBottom: 4 }}>⚠ ההזמנה דורשת טיפול</div>
          {issues.map(i => <div key={i}>• {i}</div>)}
          {isImported && !notes.includes(VERIFIED_MARK) && (
            <button className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={markVerified}>
              ✔ בדקתי ב-MiniHotel — ההזמנה תקינה
            </button>
          )}
        </div>
      )}

      {previewMsg && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}>
          <div style={{ background: "white", borderRadius: 16, padding: 24, maxWidth: 480, width: "90%", maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 12 }}>
              תצוגה מקדימה — {MESSAGES.find(m => m.type === previewMsg.type)?.label}
            </div>
            <div style={{ background: "#DCF8C6", borderRadius: 12, padding: "12px 16px", fontSize: ".88rem", whiteSpace: "pre-wrap", lineHeight: 1.6, fontFamily: "sans-serif", marginBottom: 16, direction: lang === "he" ? "rtl" : "ltr" }}>
              {previewMsg.body}
            </div>
            <div style={{ fontSize: ".8rem", color: "var(--text-muted)", marginBottom: 16 }}>נשלח אל: {phone}</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={confirmSend} disabled={!!sendingType}>
                {sendingType ? "שולח..." : "✅ שלח"}
              </button>
              <button className="btn btn-secondary" style={{ flex: 1, background: "#25D366", color: "#fff", borderColor: "#25D366" }}
                onClick={openInWhatsApp}>
                📱 פתח בוואטסאפ
              </button>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setPreviewMsg(null)}>ביטול</button>
            </div>
          </div>
        </div>
      )}

      <div className="detail-grid">
        <div>
          <Section title="פרטי אורח">

            {/* ── עריכת שם ── */}
            <div className="detail-row">
              <span className="detail-label">שם</span>
              <span className="detail-value">
                {editingName ? (
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input className="input"
                      style={{ width: 180, padding: "4px 8px", fontSize: ".85rem" }}
                      value={nameInput}
                      onChange={e => setNameInput(e.target.value)}
                      autoFocus
                      onKeyDown={e => e.key === "Enter" && saveName()}
                    />
                    <button className="btn btn-primary btn-sm" onClick={saveName} disabled={savingName}>
                      {savingName ? "..." : "שמור"}
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => setEditingName(false)}>ביטול</button>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span>{displayName}</span>
                    <button className="btn btn-ghost btn-sm" style={{ fontSize: ".72rem", padding: "2px 6px" }}
                      onClick={() => { setNameInput(displayName); setEditingName(true); }}>✏️</button>
                  </div>
                )}
              </span>
            </div>

            <div className="detail-row">
              <span className="detail-label">טלפון</span>
              <span className="detail-value">
                {editingPhone ? (
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input className="input" style={{ width: 140, padding: "4px 8px", fontSize: ".85rem" }}
                      placeholder="05X-XXXXXXX" value={phoneInput} onChange={e => setPhoneInput(e.target.value)}
                      dir="ltr" autoFocus onKeyDown={e => e.key === "Enter" && savePhone()} />
                    <button className="btn btn-primary btn-sm" onClick={savePhone} disabled={savingPhone}>
                      {savingPhone ? "..." : "שמור"}
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => setEditingPhone(false)}>ביטול</button>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {phone
                      ? <a href={`tel:${phone}`} style={{ color: "var(--terra)", textDecoration: "none" }}>{phone}</a>
                      : <span style={{ color: "var(--text-muted)" }}>לא קיים</span>
                    }
                    <button className="btn btn-ghost btn-sm" style={{ fontSize: ".72rem", padding: "2px 6px" }}
                      onClick={() => { setPhoneInput(phone || ""); setEditingPhone(true); }}>✏️</button>
                  </div>
                )}
              </span>
            </div>

            <Row label="אימייל">{booking.guest_email || "—"}</Row>
            <Row label="מדינה">{booking.country || "—"}</Row>
            <CountEditor label="מבוגרים / ילדים" adults={adults} children={children} onSave={saveGuestCount} />
          </Section>

          <Section title="פרטי שהייה">
            <Row label="כניסה">{booking.checkin_label}</Row>
            <TimeEditor label="שעת כניסה" value={checkinTime} onSave={saveCheckinTime} />
            <Row label="יציאה">{booking.checkout_label}</Row>
            <TimeEditor label="שעת יציאה" value={checkoutTime} onSave={saveCheckoutTime} />
            <Row label="לילות">
              {booking.checkin && booking.checkout
                ? Math.round((new Date(booking.checkout) - new Date(booking.checkin)) / (1000*60*60*24))
                : "—"}
            </Row>
            <div className="detail-row">
              <span className="detail-label">צימר</span>
              <span className="detail-value" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <select className="input" style={{ padding: "4px 8px", fontSize: ".85rem", width: "auto" }}
                  value={roomInput ?? roomValue} onChange={e => setRoomInput(e.target.value)} disabled={isCancelled}>
                  {!roomValue && <option value="">— לא משויך —</option>}
                  {ROOM_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {roomInput && roomInput !== roomValue && (
                  <button className="btn btn-primary btn-sm" onClick={saveRoom} disabled={savingRoom}>
                    {savingRoom ? "..." : "שמור"}
                  </button>
                )}
              </span>
            </div>
            <Row label="חלב">{milk}</Row>
            <Row label="מקור">{booking.source_label}</Row>
            <Row label="מחיר">₪{booking.total_price?.toLocaleString()}</Row>
          </Section>

          {isCancelled && (
            <Section title="סיווג ביטול">
              <div style={{ fontSize: ".82rem", color: "var(--text-muted)", marginBottom: 8 }}>
                סווג את הביטול כדי לשמור על סטטיסטיקות נקיות
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {CANCELLATION_TAGS.map(t => (
                  <button key={t.value} className={`filter-btn ${cancelTag === t.value ? "active" : ""}`}
                    onClick={() => setCancelTag(t.value)}>{t.label}</button>
                ))}
              </div>
              {cancelTag && (
                <button className="btn btn-primary btn-sm" style={{ marginTop: 10 }}
                  onClick={() => alert("נשמר!")}>שמור סיווג</button>
              )}
            </Section>
          )}

          <Section title="הערות">
            <textarea className="textarea"
              placeholder="הערות פנימיות (לא נשלחות לאורח)..."
              value={notes}
              onChange={e => { setInternalNotes(e.target.value); setNotesSaved(false); }}
              rows={4}
            />
            <button className="btn btn-secondary btn-sm" style={{ marginTop: 8 }}
              onClick={saveNotes} disabled={savingNotes}>
              {savingNotes ? "שומר..." : notesSaved ? "✅ נשמר" : "שמור הערות"}
            </button>
          </Section>
        </div>

        <div>
          <Section title="שפת אורח">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {LANGUAGES.map(l => (
                <button key={l.value} className={`filter-btn ${lang === l.value ? "active" : ""}`}
                  onClick={() => setLanguage(l.value)}>{l.label}</button>
              ))}
            </div>
          </Section>

          <Section title="הודעות WhatsApp">
            {!phone && (
              <div className="alert alert-warning" style={{ marginBottom: 10 }}>
                ⚠️ אין מספר טלפון — לא ניתן לשלוח הודעות
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {MESSAGES.map(m => {
                const sent        = sentMessages.includes(m.type);
                const disabled    = !phone || isCancelled;
                const skipPayment = m.type === "checkout_payment" && isAirbnb;
                return (
                  <div key={m.type} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border-card)" }}>
                    <span style={{ fontSize: ".85rem", color: skipPayment ? "var(--text-muted)" : "inherit" }}>
                      {m.label}
                      {skipPayment && <span style={{ fontSize: ".72rem", marginRight: 6 }}>(Airbnb — לא רלוונטי)</span>}
                    </span>
                    {sent
                      ? <span style={{ fontSize: ".75rem", color: "var(--success)", fontWeight: 600 }}>✅ נשלח</span>
                      : <button className="btn btn-teal btn-sm" disabled={disabled || skipPayment}
                          style={{ opacity: disabled || skipPayment ? .4 : 1 }}
                          onClick={() => openPreview(m.type, m.templateId)}>שלח</button>
                    }
                  </div>
                );
              })}
            </div>
          </Section>

          {!isAirbnb && !isCancelled && (
            <Section title="תשלום">
              <BillingCalculator
                booking={booking}
                paymentLink={curPayLink}
                phone={phone}
                guestName={displayName}
                waNumber={waNumber}
              />
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                {["credit_link", "cash", "bank"].map(pm => (
                  <button key={pm} className={`filter-btn ${curPayMethod === pm ? "active" : ""}`}
                    onClick={() => { setPaymentMethod(pm); setPaymentSaved(false); }}>
                    {{ credit_link: "💳 לינק", cash: "💵 מזומן", bank: "🏦 העברה" }[pm]}
                  </button>
                ))}
              </div>
              {curPayMethod === "credit_link" && (
                <input className="input" placeholder="הדבק לינק ישראכרט 360..."
                  value={curPayLink}
                  onChange={e => { setPaymentLink(e.target.value); setPaymentSaved(false); }}
                  style={{ marginBottom: 8 }} />
              )}
              <button className="btn btn-secondary btn-sm" onClick={savePayment} disabled={savingPayment}>
                {savingPayment ? "שומר..." : paymentSaved ? "✅ נשמר" : "שמור"}
              </button>
            </Section>
          )}

          {!isCancelled && (
            <Section title="קוד כניסה — TTLock">
              {ttlockCode
                ? <>
                    <div className="code-display">{ttlockCode}#</div>
                    <div style={{ fontSize: ".78rem", color: "var(--text-muted)", textAlign: "center" }}>
                      פעיל מ-{booking.checkin_label} {checkinTime} עד {booking.checkout_label} {checkoutTime}
                    </div>
                    <button className="btn btn-secondary btn-sm" style={{ marginTop: 10, width: "100%" }}
                      onClick={() => { setShowCodeForm(true); setCodeError(null); }}>צור קוד חדש</button>
                    <div style={{ fontSize: ".72rem", color: "var(--text-muted)", marginTop: 6, textAlign: "center" }}>
                      ⚠️ יצירת קוד חדש לא מוחקת אוטומטית את הקוד הקיים מהמנעול
                    </div>
                  </>
                : <>
                    {booking.proposed_entry_code && (
                      <div className="alert alert-info" style={{ marginBottom: 10, fontSize: ".8rem" }}>
                        קוד מוצע: <strong dir="ltr">{booking.proposed_entry_code}</strong> — ייווצר וישלח
                        אוטומטית 4 שעות לפני ההגעה אם לא תיצור/תערוך ידנית קודם.
                      </div>
                    )}
                    <div style={{ fontSize: ".82rem", color: "var(--text-muted)", marginBottom: 10 }}>
                      {booking.proposed_entry_code
                        ? "אשר את הקוד המוצע או ערוך אותו:"
                        : "השאר ריק לקוד אוטומטי (4 הספרות האחרונות של הטלפון), או הקלד קוד משלך:"}
                    </div>
                    <input className="input" placeholder="קוד מותאם אישית (אופציונלי)"
                      value={manualCode || booking.proposed_entry_code || ""}
                      onChange={e => setManualCode(e.target.value)}
                      dir="ltr"
                      style={{ marginBottom: 8, textAlign: "center" }}
                      maxLength={9}
                    />
                    {codeError && (
                      <div className="alert alert-warning" style={{ marginBottom: 8, fontSize: ".8rem" }}>{codeError}</div>
                    )}
                    <button className="btn btn-primary" style={{ width: "100%" }} onClick={createCode} disabled={creatingCode}>
                      {creatingCode ? "יוצר..." : booking.proposed_entry_code ? "🔑 אשר ושלח קוד" : "🔑 צור קוד כניסה"}
                    </button>
                  </>
              }
            </Section>
          )}

          {!isCancelled && (
            <Section title="אורח גיבוי">
              {!backupOpen
                ? <button className="btn btn-secondary" style={{ width: "100%" }}
                    onClick={() => setBackupOpen(true)}>+ הוסף אורח גיבוי</button>
                : <div>
                    <div className="alert alert-info" style={{ marginBottom: 10 }}>
                      אורח גיבוי מנוהל בדשבורד בלבד — לא נשלח למיניהוטל
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <input className="input" placeholder="שם פרטי" value={backup.first_name}
                        onChange={e => setBackup({...backup, first_name: e.target.value})} />
                      <input className="input" placeholder="טלפון" value={backup.phone}
                        onChange={e => setBackup({...backup, phone: e.target.value})} />
                      <select className="select" value={backup.language}
                        onChange={e => setBackup({...backup, language: e.target.value})}>
                        {LANGUAGES.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
                      </select>
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                      <button className="btn btn-primary btn-sm" onClick={() => alert("גיבוי נשמר!")}>שמור גיבוי</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setBackupOpen(false)}>ביטול</button>
                    </div>
                  </div>
              }
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
