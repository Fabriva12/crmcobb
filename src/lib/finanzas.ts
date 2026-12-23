import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getExchangeRate } from "@/lib/settings";

export const DEFAULT_FLETE_USD_POR_KG = 10;
export const DEFAULT_LB_POR_KG = 2.20462;

export const SETTINGS_KEY_FLETE_USD_POR_KG = "flete_usd_por_kg";
export const SETTINGS_KEY_LB_POR_KG = "lb_por_kg";

export type FinanceCurrency = "USD" | "CRC";

export type FinancePackageLine = {
  id: string;
  package_id: string;
  tracking_number: string | null;
  cliente_nombre: string | null;
  peso_lb: number | string | null;
  tarifa_lb: number | string | null;
  flete_usd_por_kg: number | string;
  lb_por_kg: number | string;
  tipo_cambio: number | string;
  ingreso_usd: number | string;
  flete_usd: number | string;
  ganancia_usd: number | string;
  ganancia_crc: number | string;
  mes: string;
  paid_at: string | null;
  created_at: string;
};

export type FinanceExpense = {
  id: string;
  concepto: string;
  monto: number | string;
  moneda: FinanceCurrency;
  tipo_cambio: number | string;
  monto_usd: number | string;
  monto_crc: number | string;
  fecha: string;
  mes: string;
  package_id: string | null;
  tracking_number: string | null;
  notas: string | null;
  created_at: string;
};

export type FinanceMonthlyEarning = {
  mes: string;
  paquetes_pagados: number;
  peso_kg: number | string;
  ingreso_usd: number | string;
  flete_usd: number | string;
  otros_gastos_usd: number | string;
  otros_gastos_crc: number | string;
  ganancia_usd: number | string;
  ganancia_crc: number | string;
  updated_at: string;
};

export type FinanceSettings = {
  exchangeRateCRC: number;
  fleteUsdPorKg: number;
  lbPorKg: number;
};

function parsePositiveNumber(value: unknown, fallback: number): number {
  const numeric = typeof value === "string" ? Number(value) : (value as number);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

export function monthKeyInCostaRica(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${year}-${month}-01`;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export async function getFinanceSettings(
  supabase: SupabaseClient
): Promise<FinanceSettings> {
  const [exchangeRateCRC, settingsRes] = await Promise.all([
    getExchangeRate(supabase),
    supabase
      .from("settings")
      .select("key, value")
      .in("key", [SETTINGS_KEY_FLETE_USD_POR_KG, SETTINGS_KEY_LB_POR_KG]),
  ]);

  const values = new Map<string, unknown>();
  for (const row of settingsRes.data ?? []) {
    values.set(String((row as { key: string }).key), (row as { value: unknown }).value);
  }

  return {
    exchangeRateCRC,
    fleteUsdPorKg: parsePositiveNumber(
      values.get(SETTINGS_KEY_FLETE_USD_POR_KG),
      DEFAULT_FLETE_USD_POR_KG
    ),
    lbPorKg: parsePositiveNumber(values.get(SETTINGS_KEY_LB_POR_KG), DEFAULT_LB_POR_KG),
  };
}
