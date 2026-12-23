"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import { getExchangeRate } from "@/lib/settings";
import { roundMoney } from "@/lib/finanzas";

export type FinanceActionState = { error?: string } | undefined;

function parseDate(value: FormDataEntryValue | null): string | null {
  const raw = String(value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

function parseAmount(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim().replace(",", ".");
  if (!raw) return null;
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return roundMoney(numeric);
}

function parseCurrency(value: FormDataEntryValue | null): "USD" | "CRC" | null {
  const raw = String(value ?? "").trim().toUpperCase();
  return raw === "USD" || raw === "CRC" ? raw : null;
}

function monthFromDate(fecha: string): string {
  return `${fecha.slice(0, 7)}-01`;
}

function revalidateFinancePaths() {
  revalidatePath("/finanzas");
  revalidatePath("/");
}

export async function createFinanceExpenseAction(
  formData: FormData
): Promise<FinanceActionState> {
  await requireUser();
  const supabase = await createClient();

  const concepto = String(formData.get("concepto") ?? "").trim();
  if (!concepto) return { error: "Concept is required." };

  const monto = parseAmount(formData.get("monto"));
  if (monto === null) return { error: "Amount must be greater than 0." };

  const moneda = parseCurrency(formData.get("moneda"));
  if (!moneda) return { error: "Currency must be USD or CRC." };

  const fecha = parseDate(formData.get("fecha"));
  if (!fecha) return { error: "Date is required." };

  const notas = String(formData.get("notas") ?? "").trim() || null;
  const trackingNumber = String(formData.get("tracking_number") ?? "").trim() || null;

  const tipoCambio = await getExchangeRate(supabase);
  const montoUsd = moneda === "USD" ? monto : roundMoney(monto / tipoCambio);
  const montoCrc = moneda === "CRC" ? monto : roundMoney(monto * tipoCambio);

  const { error } = await supabase.from("finance_expenses").insert({
    concepto,
    monto,
    moneda,
    tipo_cambio: tipoCambio,
    monto_usd: montoUsd,
    monto_crc: montoCrc,
    fecha,
    mes: monthFromDate(fecha),
    tracking_number: trackingNumber,
    notas,
  });

  if (error) return { error: `Could not save expense: ${error.message}` };

  revalidateFinancePaths();
  return {};
}

export async function deleteFinanceExpenseAction(
  formData: FormData
): Promise<FinanceActionState> {
  await requireUser();
  const supabase = await createClient();

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { error: "Missing expense id." };

  const { error } = await supabase.from("finance_expenses").delete().eq("id", id);
  if (error) return { error: `Could not delete expense: ${error.message}` };

  revalidateFinancePaths();
  return {};
}

export async function updateFinanceSettingsAction(
  formData: FormData
): Promise<FinanceActionState> {
  await requireUser();
  const supabase = await createClient();

  const fleteRaw = String(formData.get("flete_usd_por_kg") ?? "").trim().replace(",", ".");
  const lbPorKgRaw = String(formData.get("lb_por_kg") ?? "").trim().replace(",", ".");
  const fleteUsdPorKg = Number(fleteRaw);
  const lbPorKg = Number(lbPorKgRaw);

  if (!Number.isFinite(fleteUsdPorKg) || fleteUsdPorKg <= 0) {
    return { error: "Freight per kg must be greater than 0." };
  }
  if (!Number.isFinite(lbPorKg) || lbPorKg <= 0) {
    return { error: "Pounds per kg must be greater than 0." };
  }

  const rows = [
    { key: "flete_usd_por_kg", value: String(fleteUsdPorKg) },
    { key: "lb_por_kg", value: String(lbPorKg) },
  ];

  const { error } = await supabase.from("settings").upsert(rows, { onConflict: "key" });
  if (error) return { error: `Could not save settings: ${error.message}` };

  revalidateFinancePaths();
  return {};
}
