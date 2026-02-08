import type { ParsedExpense } from "./types";

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  "Makanan & Minuman": [
    "makan", "sayur", "buah", "daging", "ikan", "beras", "minum", "kopi",
    "snack", "jajan", "lauk", "nasi", "ayam", "tahu", "tempe", "telur",
    "susu", "roti", "mie", "bakso", "sate", "soto", "gado", "pecel",
    "rendang", "sambal", "kerupuk", "es", "teh", "jus", "air mineral",
    "warung", "restoran", "resto", "cafe", "kafe",
  ],
  "Transportasi": [
    "bensin", "bbm", "parkir", "tol", "grab", "gojek", "ojol", "ojek",
    "taksi", "taxi", "bus", "kereta", "mrt", "lrt", "transjakarta",
    "angkot", "solar", "pertalite", "pertamax",
  ],
  "Tagihan": [
    "listrik", "air", "internet", "wifi", "pulsa", "gas", "iuran",
    "pln", "pdam", "indihome", "telkom", "pajak", "pbb", "bpjs",
    "asuransi", "cicilan", "kredit", "tagihan",
  ],
  "Belanja Rumah": [
    "belanja", "sabun", "deterjen", "detergen", "tisu", "galon",
    "sapu", "pel", "ember", "pewangi", "shampo", "shampoo", "pasta gigi",
    "sikat gigi", "tissue",
  ],
  "Kesehatan": [
    "obat", "dokter", "apotek", "vitamin", "rumah sakit", "rs", "klinik",
    "lab", "cek darah", "rontgen", "vaksin",
  ],
  "Langganan": [
    "netflix", "spotify", "youtube", "langganan", "disney", "hbo",
    "vidio", "viu", "prime", "subscription",
  ],
};

const WHO_PAID_KEYWORDS: Record<string, "aul" | "nica"> = {
  aul: "aul",
  nica: "nica",
};

export function parseAmount(token: string): number | null {
  let cleaned = token.toLowerCase().trim();

  // 1. juta: 1.5juta, 2j, 1,5jt
  let m = cleaned.match(/^(\d+[.,]?\d*)\s*j(uta|t)?$/);
  if (m && m[1]) {
    const num = parseFloat(m[1].replace(",", "."));
    return isNaN(num) ? null : num * 1_000_000;
  }

  // 2. k: 50k, 100k
  m = cleaned.match(/^(\d+[.,]?\d*)\s*k$/);
  if (m && m[1]) {
    const num = parseFloat(m[1].replace(",", "."));
    return isNaN(num) ? null : num * 1_000;
  }

  // 3. rb/rbu/ribu: 50rb, 100rbu, 75ribu
  m = cleaned.match(/^(\d+[.,]?\d*)\s*r(b|bu|ibu)$/);
  if (m && m[1]) {
    const num = parseFloat(m[1].replace(",", "."));
    return isNaN(num) ? null : num * 1_000;
  }

  // 4. formatted number with separators: 1.000.000 or 1,000,000
  // Must have at least one separator group
  m = cleaned.match(/^(\d{1,3}([.,]\d{3})+)$/);
  if (m && m[1]) {
    const stripped = m[1].replace(/[.,]/g, "");
    const num = parseInt(stripped, 10);
    return isNaN(num) ? null : num;
  }

  // 5. plain integer
  m = cleaned.match(/^(\d+)$/);
  if (m && m[1]) {
    const num = parseInt(m[1], 10);
    return isNaN(num) ? null : num;
  }

  return null;
}

export function detectWhoPaid(text: string): "aul" | "nica" | null {
  const lower = text.toLowerCase();
  for (const [keyword, role] of Object.entries(WHO_PAID_KEYWORDS)) {
    // Word boundary check using regex
    const re = new RegExp(`\\b${keyword}\\b`, "i");
    if (re.test(lower)) {
      return role;
    }
  }
  return null;
}

export function detectCategory(deskripsi: string): string {
  const lower = deskripsi.toLowerCase();
  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    for (const keyword of keywords) {
      if (lower.includes(keyword)) {
        return category;
      }
    }
  }
  return "Lainnya";
}

export function formatRupiah(amount: number): string {
  const formatted = Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `Rp ${formatted}`;
}

export function parseExpense(text: string): ParsedExpense | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Split into tokens
  const tokens = trimmed.split(/\s+/);
  if (tokens.length === 0) return null;

  // Find the first token that parses as an amount
  let amountIndex = -1;
  let jumlah: number | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const parsed = parseAmount(tokens[i]!);
    if (parsed !== null && parsed > 0) {
      amountIndex = i;
      jumlah = parsed;
      break;
    }
  }

  if (jumlah === null || amountIndex === -1) return null;

  // Detect who paid from the full text
  const dibayarOleh = detectWhoPaid(trimmed);

  // Build description from non-amount, non-who-paid tokens
  const whoPaidKeywords = new Set(Object.keys(WHO_PAID_KEYWORDS));
  const descTokens: string[] = [];
  const noteTokens: string[] = [];
  let foundNote = false;

  for (let i = 0; i < tokens.length; i++) {
    if (i === amountIndex) continue;
    const token = tokens[i]!;
    const lower = token.toLowerCase();

    // Check if this is a "catatan" / note marker
    if (lower === "catatan:" || lower === "note:" || lower === "catatan") {
      foundNote = true;
      continue;
    }

    if (foundNote) {
      noteTokens.push(token);
      continue;
    }

    // Skip who-paid keywords
    if (whoPaidKeywords.has(lower)) continue;

    descTokens.push(token);
  }

  const deskripsi = descTokens.join(" ").trim();
  if (!deskripsi) return null;

  const catatan = noteTokens.length > 0 ? noteTokens.join(" ").trim() : null;

  return { deskripsi, jumlah, dibayarOleh, catatan };
}
