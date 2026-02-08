export interface ParsedExpense {
  deskripsi: string;
  jumlah: number;
  dibayarOleh: "aul" | "nica" | null;
  catatan: string | null;
}

export interface ExpenseRow {
  tanggal: string;
  kategori: string;
  deskripsi: string;
  jumlah: number;
  dibayarOleh: string;
  catatan: string;
}

export interface GoogleAuthToken {
  accessToken: string;
  expiresAt: number;
}

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  token_uri: string;
}

export interface BotConfig {
  spreadsheetId: string;
  groupChatId: string;
  aulPhone: string;
  nicaPhone: string;
  serviceAccountPath: string;
}

export type CommandName = "total" | "ringkasan" | "summary" | "bantuan" | "help" | "anggaran" | "budget" | "sisa" | "remaining";

export interface CommandResult {
  text: string;
}

export interface BudgetInfo {
  anggaranBulanan: number;
  bulanAnggaran: string;
}
