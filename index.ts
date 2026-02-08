import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  type WAMessage,
  type WASocket,
} from "@whiskeysockets/baileys";
import pino from "pino";
// @ts-ignore - no type declarations available
import qrcode from "qrcode-terminal";
import { parseExpense, detectCategory, formatRupiah } from "./parser";
import { appendExpense, getMonthlyTotal, getBudget } from "./sheets";
import { handleCommand } from "./commands";
import type { ExpenseRow } from "./types";

const logger = pino({ level: "silent" });

const GROUP_CHAT_ID = process.env.GROUP_CHAT_ID || "";
const AUL_PHONE = process.env.AUL_PHONE || "";
const NICA_PHONE = process.env.NICA_PHONE || "";

if (!GROUP_CHAT_ID || !AUL_PHONE || !NICA_PHONE) {
  console.error("Missing required env vars: GROUP_CHAT_ID, AUL_PHONE, NICA_PHONE");
  process.exit(1);
}

// Track message IDs sent by the bot to avoid processing own replies
const botSentMessages = new Set<string>();
// Message deduplication
const processedMessages = new Set<string>();
const MAX_DEDUP_SIZE = 1000;

function addToSet(set: Set<string>, id: string) {
  set.add(id);
  if (set.size > MAX_DEDUP_SIZE) {
    const first = set.values().next().value;
    if (first) set.delete(first);
  }
}

function extractText(msg: WAMessage): string | null {
  const m = msg.message;
  if (!m) return null;

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    null
  );
}

function resolveSenderRole(jid: string): "aul" | "nica" | null {
  // jid format: 6281234567890@s.whatsapp.net or 6281234567890:12@s.whatsapp.net
  const phone = jid.split("@")[0]?.split(":")[0];
  if (phone === AUL_PHONE) return "aul";
  if (phone === NICA_PHONE) return "nica";
  return null;
}

async function sendBotMessage(sock: WASocket, chatId: string, text: string) {
  const sent = await sock.sendMessage(chatId, { text });
  if (sent?.key?.id) {
    addToSet(botSentMessages, sent.key.id);
  }
}

async function handleMessage(sock: WASocket, msg: WAMessage) {
  try {
    const chatId = msg.key.remoteJid;
    if (!chatId || chatId !== GROUP_CHAT_ID) return;

    const msgId = msg.key.id;
    if (!msgId) return;

    // Skip messages sent by the bot itself
    if (botSentMessages.has(msgId)) return;

    // Deduplication
    if (processedMessages.has(msgId)) return;
    addToSet(processedMessages, msgId);

    const text = extractText(msg);
    if (!text || !text.trim()) return;

    const senderJid = msg.key.participant || msg.key.remoteJid || "";
    const senderRole = resolveSenderRole(senderJid);

    // Try as command first
    const commandResult = await handleCommand(text);
    if (commandResult) {
      await sendBotMessage(sock, chatId, commandResult.text);
      return;
    }

    // Try as expense
    const parsed = parseExpense(text);
    if (!parsed) return; // Silent ignore

    // Determine who paid: message keyword > sender phone > null
    const dibayarOleh = parsed.dibayarOleh || senderRole || "tidak diketahui";
    const kategori = detectCategory(parsed.deskripsi);
    const now = new Date();
    const tanggal = `${now.getDate().toString().padStart(2, "0")}/${(now.getMonth() + 1).toString().padStart(2, "0")}/${now.getFullYear()}`;

    const row: ExpenseRow = {
      tanggal,
      kategori,
      deskripsi: parsed.deskripsi,
      jumlah: parsed.jumlah,
      dibayarOleh: dibayarOleh.charAt(0).toUpperCase() + dibayarOleh.slice(1),
      catatan: parsed.catatan || "",
    };

    await appendExpense(row);

    // Build confirmation
    let reply = `Tercatat!\n${parsed.deskripsi} - ${formatRupiah(parsed.jumlah)}\nKategori: ${kategori}\nDibayar oleh: ${row.dibayarOleh}`;

    if (parsed.catatan) {
      reply += `\nCatatan: ${parsed.catatan}`;
    }

    // Check budget after logging
    try {
      const budget = await getBudget();
      if (budget && budget.anggaranBulanan > 0) {
        const total = await getMonthlyTotal();
        const sisa = budget.anggaranBulanan - total;

        if (sisa < 0) {
          reply += `\n\nPeringatan! Pengeluaran bulan ini sudah melebihi anggaran sebesar ${formatRupiah(Math.abs(sisa))}`;
        } else {
          const persen = Math.round((total / budget.anggaranBulanan) * 100);
          if (persen >= 80) {
            reply += `\n\nPerhatian: Anggaran sudah terpakai ${persen}%. Sisa ${formatRupiah(sisa)}`;
          }
        }
      }
    } catch {
      // Budget check is non-critical, don't fail the expense log
    }

    await sendBotMessage(sock, chatId, reply);
  } catch (err) {
    console.error("Error handling message:", err);
  }
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("./auth");

  const sock = makeWASocket({
    auth: state,
    logger,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log("Scan this QR code with WhatsApp:");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "close") {
      const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;

      if (statusCode === DisconnectReason.loggedOut) {
        console.error("Logged out from WhatsApp. Delete ./auth folder and restart.");
        process.exit(1);
      }

      console.log("Connection closed, reconnecting...");
      startBot();
    } else if (connection === "open") {
      console.log("Connected to WhatsApp!");
      console.log(`Monitoring group: ${GROUP_CHAT_ID}`);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    // Only process real-time messages, not history sync
    if (type !== "notify") return;

    for (const msg of messages) {
      await handleMessage(sock, msg);
    }
  });
}

console.log("Starting WhatsApp Expense Bot...");
startBot();
