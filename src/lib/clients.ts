import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeSearch } from "@/lib/format";
import { toTitleCase } from "@/lib/import-xlsx";
import { DEFAULT_TARIFF_LB } from "@/lib/types";

export type ClientSummary = {
  id: string;
  nombre: string;
  telefono: string | null;
};

function cleanName(value: string): string {
  return toTitleCase(value.trim().replace(/\s+/g, " ")).trim();
}

export async function findOrCreateClient(
  supabase: SupabaseClient,
  nombre: string
): Promise<{ client?: ClientSummary; error?: string }> {
  const cleaned = cleanName(nombre);
  if (!cleaned) return { error: "Client name is required." };

  const needle = normalizeSearch(cleaned);
  const { data: clients, error } = await supabase
    .from("clients")
    .select("id, nombre, telefono")
    .order("nombre", { ascending: true });
  if (error) return { error: `Could not read clients: ${error.message}` };

  const existing = (clients ?? []).find((c) => normalizeSearch(String(c.nombre)) === needle);
  if (existing) {
    return {
      client: {
        id: String(existing.id),
        nombre: String(existing.nombre),
        telefono: (existing.telefono as string | null) ?? null,
      },
    };
  }

  const { data: created, error: insertError } = await supabase
    .from("clients")
    .insert({ nombre: cleaned, tarifa_lb: DEFAULT_TARIFF_LB })
    .select("id, nombre, telefono")
    .single();
  if (insertError || !created) {
    // Handle race/duplicate by retrying lookup.
    const { data: retry } = await supabase
      .from("clients")
      .select("id, nombre, telefono")
      .order("nombre", { ascending: true });
    const found = (retry ?? []).find((c) => normalizeSearch(String(c.nombre)) === needle);
    if (found) {
      return {
        client: {
          id: String(found.id),
          nombre: String(found.nombre),
          telefono: (found.telefono as string | null) ?? null,
        },
      };
    }
    return { error: `Could not create client: ${insertError?.message ?? "unknown error"}` };
  }

  return {
    client: {
      id: String(created.id),
      nombre: String(created.nombre),
      telefono: (created.telefono as string | null) ?? null,
    },
  };
}
