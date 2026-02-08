# WhatsApp Expense Bot

A WhatsApp bot that tracks shared household expenses through natural language messages, with automatic categorization and Google Sheets integration.

Built with **Bun** + **TypeScript** — zero database, zero framework, just clean code and the Sheets API.

## Background

My fiancee and I needed a simple way to track our shared expenses — groceries, bills, dining out, and everything in between. We tried expense apps, but they always felt like extra work: open the app, pick a category, type the amount, save. Half the time we'd forget.

Since we already have a WhatsApp group for daily conversations, I built a bot that lives right there. Now tracking an expense is as easy as sending a message: `makan siang 25rb aul`. The bot parses it, categorizes it, logs it to Google Sheets, and confirms — all in seconds. Google Sheets was a deliberate choice over a database because my fiancee can open the spreadsheet anytime to see our spending without needing any technical knowledge.

## Features

- **Natural language parsing** — send `belanja sayur 75rb aul` and the bot understands the description, amount, and who paid
- **Flexible amount formats** — supports `50000`, `50rb`, `50k`, `1.5j`, `75.000`
- **Auto-categorization** — detects categories (Food, Transport, Bills, etc.) from keywords
- **Sender detection** — identifies who paid from the sender's phone number or message keywords
- **Budget tracking** — set monthly budgets with automatic warnings at 80% and 100% usage
- **Monthly summaries** — view totals per category and per person
- **Google Sheets storage** — all data stored in a shareable, human-readable spreadsheet

## Tech Stack

| Technology | Purpose |
|---|---|
| [Bun](https://bun.sh) | Runtime & package manager |
| TypeScript | Type safety |
| [Baileys](https://github.com/WhiskeySockets/Baileys) | WhatsApp Web API (multi-device) |
| Google Sheets API | Data storage (JWT auth, no OAuth flow) |
| Web Crypto API | JWT signing for Google auth (no external crypto libs) |

## Architecture

```
WhatsApp Message
      │
      ▼
┌─────────────┐     ┌────────────┐     ┌──────────────┐
│   index.ts   │────▶│  parser.ts  │────▶│  sheets.ts   │
│  Connection  │     │  NLP Parse  │     │  Google API   │
│  & Routing   │     │  & Classify │     │  JWT Auth     │
└─────────────┘     └────────────┘     └──────────────┘
      │
      ▼
┌─────────────┐
│ commands.ts  │
│  /total      │
│  /ringkasan  │
│  /anggaran   │
└─────────────┘
```

**Key design decisions:**
- **No database** — Google Sheets serves as both storage and UI, making data instantly accessible to non-technical users
- **No OAuth flow** — uses JWT-based service account auth with Web Crypto API for signing (zero external crypto dependencies)
- **Message deduplication** — bounded set prevents memory leaks while handling duplicate delivery from WhatsApp

## Commands

| Command | Description |
|---|---|
| `total` | Total expenses for the current month |
| `ringkasan` | Breakdown by category and person |
| `anggaran 5j` | Set monthly budget |
| `anggaran` | View current budget |
| `sisa` | Remaining budget this month |
| `bantuan` | Show usage guide |

## Setup

### Prerequisites

- [Bun](https://bun.sh) runtime
- Google Cloud project with Sheets API enabled
- WhatsApp account for the bot

### 1. Install dependencies

```bash
bun install
```

### 2. Configure Google Cloud

1. Create a project in [Google Cloud Console](https://console.cloud.google.com)
2. Enable **Google Sheets API**
3. Create a **Service Account** and download the JSON key
4. Save the key as `service-account.json` in the project root

### 3. Set up Google Sheets

Create a spreadsheet with two sheets:

**Sheet 1: `Pengeluaran`** (Expenses)

| Tanggal | Kategori | Deskripsi | Jumlah | Dibayar Oleh | Catatan |
|---------|----------|-----------|--------|--------------|---------|

**Sheet 2: `Pengaturan`** (Settings) — leave empty, the bot manages this.

Share the spreadsheet with the service account email (from the JSON key `client_email` field) as **Editor**.

### 4. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with your values:

```env
GOOGLE_SERVICE_ACCOUNT_PATH=./service-account.json
SPREADSHEET_ID=your_spreadsheet_id_here
GROUP_CHAT_ID=1234567890@g.us
AUL_PHONE=6281234567890
NICA_PHONE=6289876543210
```

### 5. Run

```bash
bun run start
```

Scan the QR code with WhatsApp (Linked Devices) on first run.

## Project Structure

```
├── index.ts          # Entry point: WhatsApp connection, message routing
├── parser.ts         # NLP: amount extraction, category detection, payer identification
├── sheets.ts         # Google Sheets: JWT auth with Web Crypto, CRUD operations
├── commands.ts       # Bot command handlers (total, summary, budget)
├── types.ts          # TypeScript interfaces
├── .env.example      # Environment template
└── .gitignore
```

## License

MIT
