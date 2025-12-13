// index.js (ESM) — WhatsApp Cloud API webhook → Google Sheet (+ optional reply)
// Works with: "type": "module" in package.json

import express from "express";
import fetch from "node-fetch";

const app = express();
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 10000;

// ENV (set these in Render → Environment Variables)
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;          // e.g. montecchio_verify
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;      // EAAG...
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;    // digits only
const SHEET_WEBHOOK_URL = process.env.SHEET_WEBHOOK_URL; // https://script.google.com/macros/s/.../exec

// ---------- helpers ----------
function parseTextToFields(text = "") {
  const raw = String(text || "").trim();
  const match = raw.match(/\b\d{7,8}\b/); // IL plates often 7-8 digits
  const license_plate = match ? match[0] : "";
  const part_description = match
    ? raw.replace(match[0], "").replace(/\s+/g, " ").trim()
    : raw;

  return { license_plate, part_description, raw_text: raw };
}

async function postToSheet(payload) {
  if (!SHEET_WEBHOOK_URL) {
    console.log("⚠️ SHEET_WEBHOOK_URL missing");
    return;
  }

  const r = await fetch(SHEET_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const t = await r.text();
  console.log("✅ Sheet:", r.status, t);
}

async function sendWhatsAppText(to, body) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.log("⚠️ WHATSAPP_TOKEN or PHONE_NUMBER_ID missing");
    return;
  }

  const url = `https://graph.facebook.com/v22.0/${PHONE_NUMBER_ID}/messages`;

  const r = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to, // e.g. "9725XXXXXXX"
      type: "text",
      text: { body },
    }),
  });

  const t = await r.text();
  console.log("✅ WhatsApp send:", r.status, t);
}

// ---------- routes ----------
app.get("/", (req, res) => res.status(200).send("ok"));

// Webhook verification (Meta sends GET with hub.* params)
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  // Handy manual check in browser:
  if (!mode && !token && !challenge) return res.status(200).send("webhook ok");

  if (mode === "subscribe" && token && VERIFY_TOKEN && token === VERIFY_TOKEN) {
    console.log("✅ Webhook verified");
    return res.status(200).send(challenge);
  }

  console.log("❌ Webhook verify failed", { mode, tokenPresent: !!token, verifyPresent: !!VERIFY_TOKEN });
  return res.sendStatus(403);
});

// Incoming WhatsApp events
app.post("/webhook", async (req, res) => {
  // Always ACK fast
  res.sendStatus(200);

  try {
    const body = req.body;

    const value = body?.entry?.[0]?.changes?.[0]?.value;

    // messages (user text)
    const msg = value?.messages?.[0];

    // statuses (delivery updates) - ignore
    if (!msg) {
      console.log("ℹ️ No message payload (maybe status update).");
      return;
    }

    const from = msg.from || ""; // sender number
    const text =
      msg.text?.body ||
      msg.button?.text ||
      msg.interactive?.button_reply?.title ||
      msg.interactive?.list_reply?.title ||
      "";

    const { license_plate, part_description, raw_text } = parseTextToFields(text);

    const payload = {
      timestamp: new Date().toISOString(),
      phone: from,
      license_plate,
      part_description,
      raw_text,
    };

    console.log("📩 Incoming:", payload);

    // 1) save to Google Sheet
    await postToSheet(payload);

    // 2) optional auto-reply (uncomment to enable)
    // const reply = license_plate
    //   ? `קיבלתי ✅\nמס׳ רישוי: ${license_plate}\nחלק: ${part_description || "(לא צוין)"}\nהעברתי לנציג.`
    //   : `קיבלתי ✅\nשלח מס׳ רישוי (7–8 ספרות) ותיאור חלק.`;
    // await sendWhatsAppText(from, reply);
  } catch (err) {
    console.error("🔥 Webhook error:", err);
  }
});

app.listen(PORT, () => {
  console.log(`Server running on ${PORT}`);
  console.log("ENV check:", {
    has_VERIFY_TOKEN: !!VERIFY_TOKEN,
    has_WHATSAPP_TOKEN: !!WHATSAPP_TOKEN,
    has_PHONE_NUMBER_ID: !!PHONE_NUMBER_ID,
    has_SHEET_WEBHOOK_URL: !!SHEET_WEBHOOK_URL,
  });
});
