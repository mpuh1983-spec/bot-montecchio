const express = require("express");
const bodyParser = require("body-parser");

const app = express();
app.use(bodyParser.json());

const PORT = process.env.PORT || 3000;

const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "montecchio_verify";
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || "";
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || "";
const SHEET_WEBHOOK_URL = process.env.SHEET_WEBHOOK_URL || "";

function extractLicenseAndPart(text = "") {
  const match = text.match(/\b\d{7,8}\b/); // 7-8 ספרות
  let license_plate = "";
  let part_description = text.trim();

  if (match) {
    license_plate = match[0];
    part_description = text.replace(license_plate, "").trim();
  }
  return { license_plate, part_description };
}

// ===== WEBHOOK VERIFY (GET) =====
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// ===== WEBHOOK RECEIVE (POST) =====
app.post("/webhook", async (req, res) => {
  try {
    const body = req.body;

    // תמיד להחזיר 200 מהר כדי שמטא לא תסמן כ-failed
    res.sendStatus(200);

    const entry = body?.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;

    const message = value?.messages?.[0];
    if (!message) return;

    const from = message.from; // המספר של השולח (ללא +)
    const text =
      message?.text?.body ||
      message?.button?.text ||
      message?.interactive?.button_reply?.title ||
      message?.interactive?.list_reply?.title ||
      "";

    const { license_plate, part_description } = extractLicenseAndPart(text);

    // שולחים לשיט (Google Apps Script webhook)
    if (SHEET_WEBHOOK_URL) {
      await fetch(SHEET_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timestamp: new Date().toISOString(),
          phone: from,
          license_plate,
          part_description,
          raw_text: text
        })
      });
    }

    // (אופציונלי) תשובת וואטסאפ אוטומטית
    if (WHATSAPP_TOKEN && PHONE_NUMBER_ID && from) {
      const replyText = license_plate
        ? `קיבלתי ✅\nרכב: ${license_plate}\nחלק: ${part_description || "(לא צוין)"}`
        : `קיבלתי ✅\nשלחי מספר רישוי (7-8 ספרות) ואז תיאור חלק.`;

      await fetch(`https://graph.facebook.com/v22.0/${PHONE_NUMBER_ID}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${WHATSAPP_TOKEN}`
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: from,
          type: "text",
          text: { body: replyText }
        })
      });
    }
  } catch (err) {
    // כבר החזרנו 200, רק לוג
    console.error("Webhook error:", err);
  }
});

app.get("/", (req, res) => res.status(200).send("OK"));

app.listen(PORT, () => {
  console.log(`Running on ${PORT}`);
});
