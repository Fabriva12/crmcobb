"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import { findOrCreateClient } from "@/lib/clients";
import { normalizeTracking } from "@/lib/import-xlsx";

export type CompraActionState = { error?: string } | undefined;

function cleanText(value: FormDataEntryValue | null, max = 500): string | null {
  const raw = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!raw) return null;
  return raw.slice(0, max);
}

function cleanTracking(value: FormDataEntryValue | null): string | null {
  const normalized = normalizeTracking(value);
  return normalized || null;
}

function revalidateCompraPaths() {
  revalidatePath("/compras");
  revalidatePath("/paquetes");
  revalidatePath("/clientes");
  revalidatePath("/");
}

async function matchCompraToPackage(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  compraId: string;
  trackingNumber: string;
  clientId: string;
}) {
  const { supabase, compraId, trackingNumber, clientId } = params;
  const { data: pkg } = await supabase
    .from("packages")
    .select("id")
    .eq("tracking_number", trackingNumber)
    .maybeSingle();
  if (!pkg?.id) return;

  await supabase.from("packages").update({ client_id: clientId }).eq("id", pkg.id);
  await supabase
    .from("compras")
    .update({ package_id: pkg.id, matched_at: new Date().toISOString() })
    .eq("id", compraId);
}

export async function createCompraAction(
  formData: FormData
): Promise<CompraActionState> {
  await requireUser();
  const supabase = await createClient();

  const personaNombre = cleanText(formData.get("persona_nombre"), 160);
  if (!personaNombre) return { error: "Person name is required." };

  const trackingNumber = cleanTracking(formData.get("tracking_number"));
  const descripcion = cleanText(formData.get("descripcion_producto"), 500);
  const clientResult = await findOrCreateClient(supabase, personaNombre);
  if (clientResult.error || !clientResult.client) {
    return { error: clientResult.error ?? "Could not resolve client." };
  }

  const { data, error } = await supabase
    .from("compras")
    .insert({
      persona_nombre: clientResult.client.nombre,
      descripcion_producto: descripcion,
      tracking_number: trackingNumber,
      client_id: clientResult.client.id,
    })
    .select("id")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      return { error: "A compra with this tracking number already exists." };
    }
    return { error: `Could not save compra: ${error?.message ?? "unknown error"}` };
  }

  if (trackingNumber) {
    await matchCompraToPackage({
      supabase,
      compraId: data.id,
      trackingNumber,
      clientId: clientResult.client.id,
    });
  }

  revalidateCompraPaths();
  return {};
}

export async function updateCompraAction(
  formData: FormData
): Promise<CompraActionState> {
  await requireUser();
  const supabase = await createClient();

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { error: "Missing compra id." };

  const personaNombre = cleanText(formData.get("persona_nombre"), 160);
  if (!personaNombre) return { error: "Person name is required." };

  const trackingNumber = cleanTracking(formData.get("tracking_number"));
  const descripcion = cleanText(formData.get("descripcion_producto"), 500);
  const clientResult = await findOrCreateClient(supabase, personaNombre);
  if (clientResult.error || !clientResult.client) {
    return { error: clientResult.error ?? "Could not resolve client." };
  }

  const { error } = await supabase
    .from("compras")
    .update({
      persona_nombre: clientResult.client.nombre,
      descripcion_producto: descripcion,
      tracking_number: trackingNumber,
      client_id: clientResult.client.id,
      // reset match; re-link below if package exists
      package_id: null,
      matched_at: null,
    })
    .eq("id", id);

  if (error) {
    if (error.code === "23505") {
      return { error: "A compra with this tracking number already exists." };
    }
    return { error: `Could not update compra: ${error.message}` };
  }

  if (trackingNumber) {
    await matchCompraToPackage({
      supabase,
      compraId: id,
      trackingNumber,
      clientId: clientResult.client.id,
    });
  }

  revalidateCompraPaths();
  return {};
}

export async function deleteCompraAction(
  formData: FormData
): Promise<CompraActionState> {
  await requireUser();
  const supabase = await createClient();

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { error: "Missing compra id." };

  const { error } = await supabase.from("compras").delete().eq("id", id);
  if (error) return { error: `Could not delete compra: ${error.message}` };

  revalidateCompraPaths();
  return {};
}
