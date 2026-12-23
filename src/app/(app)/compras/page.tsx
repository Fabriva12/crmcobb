import { requireUser } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import { relationSingle } from "@/lib/types";
import { ComprasTable, type CompraRow } from "@/components/compras-table";

export default async function ComprasPage() {
  await requireUser();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("compras")
    .select("id, persona_nombre, descripcion_producto, tracking_number, client_id, package_id, matched_at, created_at, clients(nombre), packages(tracking_number)")
    .order("created_at", { ascending: false });

  const rows: CompraRow[] = (data ?? []).map((row) => {
    const client = relationSingle(row.clients as { nombre?: string | null } | { nombre?: string | null }[] | null);
    const pkg = relationSingle(row.packages as { tracking_number?: string | null } | { tracking_number?: string | null }[] | null);
    return {
      id: String(row.id),
      persona_nombre: String(row.persona_nombre ?? ""),
      descripcion_producto: (row.descripcion_producto as string | null) ?? null,
      tracking_number: String(row.tracking_number ?? ""),
      client_id: (row.client_id as string | null) ?? null,
      client_nombre: client?.nombre ?? null,
      package_id: (row.package_id as string | null) ?? null,
      package_tracking: pkg?.tracking_number ?? null,
      matched_at: (row.matched_at as string | null) ?? null,
      created_at: String(row.created_at ?? ""),
    };
  });

  return <ComprasTable compras={rows} loadError={error?.message ?? null} />;
}
