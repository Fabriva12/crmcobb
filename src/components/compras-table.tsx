"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Card, EmptyState, ErrorMessage, Field, Input } from "@/components/ui";
import { createCompraAction, deleteCompraAction, updateCompraAction, type CompraActionState } from "@/lib/actions/compras";
import { formatDateNumeric, normalizeSearch } from "@/lib/format";

export type CompraRow = {
  id: string;
  persona_nombre: string;
  descripcion_producto: string | null;
  tracking_number: string | null;
  client_id: string | null;
  client_nombre: string | null;
  package_id: string | null;
  package_tracking: string | null;
  matched_at: string | null;
  created_at: string;
};

type Filter = "en_espera" | "vinculadas" | "todas";

export function ComprasTable({
  compras,
  loadError,
}: {
  compras: CompraRow[];
  loadError: string | null;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("en_espera");
  const [q, setQ] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState<CompraActionState, FormData>(
    async (_prev, formData) => {
      const result = await createCompraAction(formData);
      if (!result?.error) {
        setFormKey((k) => k + 1);
        router.refresh();
        return { };
      }
      return result;
    },
    undefined
  );

  const filtered = useMemo(() => {
    const needle = normalizeSearch(q.trim());
    return compras.filter((c) => {
      if (filter === "en_espera" && c.package_id) return false;
      if (filter === "vinculadas" && !c.package_id) return false;
      if (!needle) return true;
      const haystack = normalizeSearch(
        `${c.persona_nombre} ${c.tracking_number} ${c.descripcion_producto ?? ""}`
      );
      return haystack.includes(needle);
    });
  }, [compras, filter, q]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Compras</h1>
        <p className="mt-1 text-sm text-gray-500">
          Guardá compras con nombre de la persona para que, cuando el tracking aparezca en la lista, el paquete tome ese nombre en vez del contacto del Excel.
        </p>
      </div>

      {loadError && (
        <Card>
          <EmptyState message={`No se pudieron cargar las compras. Ejecutá la migración 00010 en Supabase. Detalle: ${loadError}`} />
        </Card>
      )}

      <Card>
        <h2 className="mb-4 text-lg font-semibold text-gray-900">Nueva compra</h2>
        <form key={formKey} action={formAction} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nombre de la persona *">
              <Input name="persona_nombre" required placeholder="Nombre y apellido" />
            </Field>
            <Field label="Tracking">
              <Input name="tracking_number" placeholder="Opcional (se agrega después)" />
            </Field>
            <Field label="Descripción del producto">
              <Input name="descripcion_producto" placeholder="Ej: Zapatos Nike" />
            </Field>
          </div>
          <ErrorMessage message={state?.error} />
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>{pending ? "Guardando..." : "Guardar compra"}</Button>
          </div>
        </form>
      </Card>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {([
            ["en_espera", "En espera"],
            ["vinculadas", "Vinculadas"],
            ["todas", "Todas"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                filter === value ? "bg-brand-500 text-white" : "bg-white text-gray-700 border border-gray-300 hover:bg-gray-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="sm:w-72">
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por persona, tracking o producto..."
            aria-label="Buscar compras"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState message={compras.length === 0 ? "Todavía no hay compras registradas." : "Sin compras que coincidan con el filtro."} />
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((compra) => (
            <CompraCard key={compra.id} compra={compra} />
          ))}
        </div>
      )}
    </div>
  );
}

function CompraCard({ compra }: { compra: CompraRow }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDeleting, startDelete] = useTransition();
  const [isSaving, startSave] = useTransition();

  function handleDelete() {
    if (!window.confirm(`¿Eliminar la compra de ${compra.persona_nombre}?`)) return;
    setError(null);
    startDelete(async () => {
      const fd = new FormData();
      fd.set("id", compra.id);
      const result = await deleteCompraAction(fd);
      if (result?.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function handleSave(formData: FormData) {
    setError(null);
    startSave(async () => {
      formData.set("id", compra.id);
      const result = await updateCompraAction(formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-gray-900">{compra.persona_nombre}</p>
            {compra.package_id ? (
              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                Vinculada
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                En espera
              </span>
            )}
          </div>
          {compra.tracking_number ? (
            <p className="break-all font-mono text-xs text-brand-700">{compra.tracking_number}</p>
          ) : (
            <p className="text-xs text-gray-400">Sin tracking</p>
          )}
          <p className="text-sm text-gray-700">{compra.descripcion_producto || <span className="text-gray-400">Sin descripción</span>}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500">
            <span>Creada: {formatDateNumeric(compra.created_at)}</span>
            {compra.package_id && (
              <Link href={`/paquetes/${compra.package_id}`} className="font-medium text-brand-600 hover:underline">
                Ver paquete{compra.package_tracking ? ` (${compra.package_tracking})` : ""}
              </Link>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => setEditing((v) => !v)} disabled={isDeleting || isSaving}>
            {editing ? "Cancelar" : "Editar"}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" onClick={handleDelete} disabled={isDeleting || isSaving}>
            {isDeleting ? "..." : "Eliminar"}
          </Button>
        </div>
      </div>

      {editing && (
        <form action={handleSave} className="grid gap-3 border-t border-gray-100 pt-3 sm:grid-cols-3">
          <Field label="Nombre de la persona *">
            <Input name="persona_nombre" defaultValue={compra.persona_nombre} required />
          </Field>
          <Field label="Tracking">
            <Input name="tracking_number" defaultValue={compra.tracking_number ?? ""} placeholder="Opcional (se agrega despu�s)" />
          </Field>
          <Field label="Descripción">
            <Input name="descripcion_producto" defaultValue={compra.descripcion_producto ?? ""} />
          </Field>
          <div className="sm:col-span-3 flex justify-end">
            <Button type="submit" size="sm" disabled={isSaving}>{isSaving ? "Guardando..." : "Guardar cambios"}</Button>
          </div>
        </form>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </Card>
  );
}
