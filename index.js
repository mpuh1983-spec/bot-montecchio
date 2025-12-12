import express from "express";
import bodyParser from "body-parser";
import fetch from "node-fetch";

const app = express();
app.use(bodyParser.json());
const PORT = process.env.PORT || 3000;

const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "montecchio_verify";
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || "";
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || "";
const SHEET_WEBHOOK_URL = process.env.SHEET_WEBHOOK_URL || "";

function extractLicenseAndPart(text) {
  const match = text.match(/\b\d{7,8}\b/);
  let licensePlate = null;
  let partDescription = text.trim();
  if (match) {
    licensePlate = match[0];
    partDescription = text.replace(licensePlate, "").trim();
  }
  return { licensePlate, partDescription };
}

app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

app.post("/webhook", async (req, res) => {
  try {
    const msg =
      req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!msg) return res.sendStatus(200);

    const from = msg.from;
    const text = msg.text?.body || "";
    const { licensePlate, partDescription } =
      extractLicenseAndPart(text);

    if (SHEET_WEBHOOK_URL) {
      await fetch(SHEET_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timestamp: new Date().toISOString(),
          phone: from,
          license_plate: licensePlate || "",
          part_description: partDescription || "",
          raw_text: text
        })
      });
    }

    if (WHATSAPP_TOKEN && PHONE_NUMBER_ID) {
      const reply = [
        "👌 קיבלתי את הבקשה שלך.",
        licensePlate && `• מספר רכב: ${licensePlate}`,
        partDescription && `• חלק מבוקש: ${partDescription}`,
        "",
        "העברתי את הפנייה לנציג שירות."
      ]
        .filter(Boolean)
        .join("\n");

      await fetch(
        `https://graph.facebook.com/v20.0/${PHONE_NUMBER_ID}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${WHATSAPP_TOKEN}`
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: from,
            type: "text",
            text: { body: reply }
          })
        }
      );
    }

    return res.sendStatus(200);
  } catch (e) {
    console.error(e);
    return res.sendStatus(500);
  }
});

app.get("/", (req, res) => res.send("Bot Montecchio is running"));
app.listen(PORT, () => console.log("Running on", PORT));
