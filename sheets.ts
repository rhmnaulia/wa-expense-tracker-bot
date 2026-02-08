import type {
  ExpenseRow,
  GoogleAuthToken,
  ServiceAccountCredentials,
  BudgetInfo,
} from "./types";

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";

let cachedToken: GoogleAuthToken | null = null;
let credentials: ServiceAccountCredentials | null = null;

function base64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlEncode(str: string): string {
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function loadCredentials(): Promise<ServiceAccountCredentials> {
  if (credentials) return credentials;
  const path = process.env.GOOGLE_SERVICE_ACCOUNT_PATH || "./service-account.json";
  const text = await Bun.file(path).text();
  credentials = JSON.parse(text) as ServiceAccountCredentials;
  return credentials;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");
  const binary = atob(b64);
  const buf = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    buf[i] = binary.charCodeAt(i);
  }
  return buf.buffer;
}

async function getAccessToken(): Promise<string> {
  // Return cached token if still valid (with 60s buffer)
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.accessToken;
  }

  const creds = await loadCredentials();
  const now = Math.floor(Date.now() / 1000);

  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: creds.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };

  const headerB64 = base64urlEncode(JSON.stringify(header));
  const claimsB64 = base64urlEncode(JSON.stringify(claims));
  const unsigned = `${headerB64}.${claimsB64}`;

  const keyData = pemToArrayBuffer(creds.private_key);
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signatureBuffer = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(unsigned)
  );
  const signatureB64 = base64url(signatureBuffer);
  const jwt = `${unsigned}.${signatureB64}`;

  const resp = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Token exchange failed: ${resp.status} ${text}`);
  }

  const data = (await resp.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  return cachedToken.accessToken;
}

async function sheetsRequest(
  path: string,
  options: RequestInit = {}
): Promise<any> {
  const token = await getAccessToken();
  const resp = await fetch(`${SHEETS_API}/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Sheets API error: ${resp.status} ${text}`);
  }

  return resp.json();
}

function getSpreadsheetId(): string {
  const id = process.env.SPREADSHEET_ID;
  if (!id) throw new Error("SPREADSHEET_ID not set in environment");
  return id;
}

export async function appendExpense(row: ExpenseRow): Promise<void> {
  const spreadsheetId = getSpreadsheetId();
  const values = [
    [row.tanggal, row.kategori, row.deskripsi, row.jumlah, row.dibayarOleh, row.catatan],
  ];

  await sheetsRequest(
    `${spreadsheetId}/values/Pengeluaran!A:F:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: "POST",
      body: JSON.stringify({ values }),
    }
  );
}

export async function getMonthlyExpenses(
  month?: number,
  year?: number
): Promise<ExpenseRow[]> {
  const spreadsheetId = getSpreadsheetId();
  const now = new Date();
  const targetMonth = month ?? now.getMonth() + 1;
  const targetYear = year ?? now.getFullYear();

  const data = await sheetsRequest(
    `${spreadsheetId}/values/Pengeluaran!A:F`
  );

  const rows: string[][] = data.values || [];
  if (rows.length <= 1) return []; // Only header or empty

  const expenses: ExpenseRow[] = [];
  // Skip header row
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 5) continue;

    const [tanggal, kategori, deskripsi, jumlahStr, dibayarOleh, catatan] = row;

    // Parse date in DD/MM/YYYY format
    const dateParts = tanggal?.split("/");
    if (!dateParts || dateParts.length !== 3) continue;

    const rowMonth = parseInt(dateParts[1] ?? "", 10);
    const rowYear = parseInt(dateParts[2] ?? "", 10);

    if (rowMonth === targetMonth && rowYear === targetYear) {
      expenses.push({
        tanggal: tanggal ?? "",
        kategori: kategori || "",
        deskripsi: deskripsi || "",
        jumlah: parseFloat(jumlahStr?.replace(/[^0-9.-]/g, "") || "0"),
        dibayarOleh: dibayarOleh || "",
        catatan: catatan || "",
      });
    }
  }

  return expenses;
}

export async function getMonthlyTotal(
  month?: number,
  year?: number
): Promise<number> {
  const expenses = await getMonthlyExpenses(month, year);
  return expenses.reduce((sum, e) => sum + e.jumlah, 0);
}

export async function getBudget(): Promise<BudgetInfo | null> {
  const spreadsheetId = getSpreadsheetId();

  try {
    const data = await sheetsRequest(
      `${spreadsheetId}/values/Pengaturan!A:B`
    );

    const rows: string[][] = data.values || [];
    let anggaranBulanan = 0;
    let bulanAnggaran = "";

    for (const row of rows) {
      if (!row || row.length < 2) continue;
      const key = row[0]?.toLowerCase().trim();
      if (key === "anggaran_bulanan") {
        anggaranBulanan = parseFloat(row[1]?.replace(/[^0-9.-]/g, "") || "0");
      } else if (key === "bulan_anggaran") {
        bulanAnggaran = row[1] || "";
      }
    }

    if (anggaranBulanan <= 0) return null;

    return { anggaranBulanan, bulanAnggaran };
  } catch {
    return null;
  }
}

export async function setBudget(amount: number): Promise<void> {
  const spreadsheetId = getSpreadsheetId();
  const now = new Date();
  const bulan = `${now.getMonth() + 1}/${now.getFullYear()}`;

  const values = [
    ["anggaran_bulanan", amount.toString()],
    ["bulan_anggaran", bulan],
  ];

  await sheetsRequest(
    `${spreadsheetId}/values/Pengaturan!A1:B2?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      body: JSON.stringify({ values }),
    }
  );
}
