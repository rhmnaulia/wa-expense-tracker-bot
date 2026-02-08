import type { CommandResult } from "./types";
import { formatRupiah, parseAmount } from "./parser";
import {
  getMonthlyTotal,
  getMonthlyExpenses,
  getBudget,
  setBudget,
} from "./sheets";

const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function currentMonthName(): string {
  return MONTH_NAMES[new Date().getMonth()] ?? "Unknown";
}

export async function handleTotal(): Promise<CommandResult> {
  const total = await getMonthlyTotal();
  const bulan = currentMonthName();
  return {
    text: `Total pengeluaran ${bulan}: ${formatRupiah(total)}`,
  };
}

export async function handleRingkasan(): Promise<CommandResult> {
  const expenses = await getMonthlyExpenses();
  const bulan = currentMonthName();

  if (expenses.length === 0) {
    return { text: `Belum ada pengeluaran di bulan ${bulan}.` };
  }

  // Per-category totals
  const byCategory: Record<string, number> = {};
  let totalAul = 0;
  let totalNica = 0;
  let grandTotal = 0;

  for (const e of expenses) {
    const cat = e.kategori || "Lainnya";
    byCategory[cat] = (byCategory[cat] || 0) + e.jumlah;
    grandTotal += e.jumlah;

    if (e.dibayarOleh.toLowerCase() === "aul") {
      totalAul += e.jumlah;
    } else if (e.dibayarOleh.toLowerCase() === "nica") {
      totalNica += e.jumlah;
    }
  }

  // Sort categories by total descending
  const sorted = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);

  let text = `Ringkasan Pengeluaran ${bulan}\n\n`;
  text += "Per Kategori:\n";
  for (const [cat, total] of sorted) {
    text += `  ${cat}: ${formatRupiah(total)}\n`;
  }

  text += `\nPer Orang:\n`;
  text += `  Aul: ${formatRupiah(totalAul)}\n`;
  text += `  Nica: ${formatRupiah(totalNica)}\n`;
  text += `\nTotal: ${formatRupiah(grandTotal)}`;
  text += ` (${expenses.length} transaksi)`;

  return { text };
}

export async function handleBantuan(): Promise<CommandResult> {
  const text = `*Bot Pengeluaran Rumah Tangga*

Cara mencatat pengeluaran:
Kirim pesan dengan format: [deskripsi] [jumlah] [siapa]

Contoh:
  belanja sayur 75rb aul
  listrik 350k nica
  makan siang 25000
  bensin 1.5j

Format jumlah yang didukung:
  50000 (angka biasa)
  50rb / 50rbu (ribu)
  50k (ribu)
  1.5j / 1.5jt / 1.5juta (juta)
  75.000 (dengan titik)

Perintah:
  *total* - Total pengeluaran bulan ini
  *ringkasan* - Rincian per kategori & per orang
  *anggaran [jumlah]* - Atur/lihat anggaran bulanan
  *sisa* - Sisa anggaran bulan ini
  *bantuan* - Tampilkan pesan ini`;

  return { text };
}

export async function handleAnggaran(args: string): Promise<CommandResult> {
  const trimmed = args.trim();

  // If no argument, show current budget
  if (!trimmed) {
    const budget = await getBudget();
    if (!budget) {
      return {
        text: "Belum ada anggaran yang diatur. Gunakan: anggaran [jumlah]\nContoh: anggaran 5j",
      };
    }
    return {
      text: `Anggaran bulanan: ${formatRupiah(budget.anggaranBulanan)}\nDiatur untuk: ${budget.bulanAnggaran}`,
    };
  }

  // Parse the budget amount
  const amount = parseAmount(trimmed);
  if (!amount || amount <= 0) {
    return {
      text: "Format jumlah tidak valid. Contoh: anggaran 5j, anggaran 5000000, anggaran 5000k",
    };
  }

  await setBudget(amount);
  return {
    text: `Anggaran bulanan diatur ke ${formatRupiah(amount)}`,
  };
}

export async function handleSisa(): Promise<CommandResult> {
  const budget = await getBudget();
  if (!budget) {
    return {
      text: "Belum ada anggaran yang diatur. Gunakan: anggaran [jumlah]",
    };
  }

  const total = await getMonthlyTotal();
  const sisa = budget.anggaranBulanan - total;
  const persen = Math.round((total / budget.anggaranBulanan) * 100);
  const bulan = currentMonthName();

  let text = `Sisa Anggaran ${bulan}\n\n`;
  text += `Anggaran: ${formatRupiah(budget.anggaranBulanan)}\n`;
  text += `Terpakai: ${formatRupiah(total)} (${persen}%)\n`;

  if (sisa >= 0) {
    text += `Sisa: ${formatRupiah(sisa)}`;
  } else {
    text += `Melebihi anggaran: ${formatRupiah(Math.abs(sisa))}`;
  }

  if (persen >= 100) {
    text += "\n\nAnggaran sudah terlampaui!";
  } else if (persen >= 80) {
    text += "\n\nPerhatian: Anggaran hampir habis!";
  }

  return { text };
}

export async function handleCommand(
  commandText: string
): Promise<CommandResult | null> {
  const lower = commandText.toLowerCase().trim();

  if (lower === "total") return handleTotal();
  if (lower === "ringkasan" || lower === "summary") return handleRingkasan();
  if (lower === "bantuan" || lower === "help") return handleBantuan();
  if (lower === "sisa" || lower === "remaining") return handleSisa();

  if (lower.startsWith("anggaran") || lower.startsWith("budget")) {
    const args = commandText.replace(/^(anggaran|budget)\s*/i, "");
    return handleAnggaran(args);
  }

  return null;
}
