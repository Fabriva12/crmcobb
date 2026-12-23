"use client";

import { useActionState, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, ErrorMessage, Field, Input, Select, Textarea } from "@/components/ui";
import { createFinanceExpenseAction, deleteFinanceExpenseAction, updateFinanceSettingsAction } from "@/lib/actions/finanzas";
import { updatePackageStatus } from "@/lib/actions/packages";

type ActionState = { error?: string; ok?: boolean } | undefined;

export function CollapsibleSection({
  title,
  description,
  defaultOpen = false,
  children,
}: {
  title: string;
  description?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start justify-between gap-3 text-left"
        aria-expanded={open}
      >
        <div>
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
        </div>
        <span className="mt-1 shrink-0 text-sm font-medium text-brand-600">
          {open ? "Ocultar" : "Mostrar"}
        </span>
      </button>
      {open && <div className="mt-4 border-t border-gray-100 pt-4">{children}</div>}
    </Card>
  );
}

export function FinanceExpenseForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    async (_prev, formData) => {
      const result = await createFinanceExpenseAction(formData);
      if (!result?.error) {
        formRef.current?.reset();
        router.refresh();
        return { ok: true };
      }
      return result;
    },
    undefined
  );

  return (
    <form ref={formRef} action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Concepto *">
          <Input name="concepto" required placeholder="Ej: Bolsas, stickers..." />
        </Field>
        <Field label="Monto *">
          <Input name="monto" type="number" step="0.01" min="0.01" required placeholder="0.00" />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Moneda *">
          <Select name="moneda" defaultValue="USD">
            <option value="USD">USD</option>
            <option value="CRC">CRC</option>
          </Select>
        </Field>
        <Field label="Fecha *">
          <Input name="fecha" type="date" required />
        </Field>
        <Field label="Tracking (opcional)">
          <Input name="tracking_number" placeholder="Opcional" />
        </Field>
      </div>
      <Field label="Notas">
        <Textarea name="notas" placeholder="Comentario opcional" rows={2} />
      </Field>
      <ErrorMessage message={state?.error} />
      {state?.ok && <p className="text-xs text-emerald-600">Gasto guardado.</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending ? "Guardando..." : "Agregar gasto"}</Button>
      </div>
    </form>
  );
}

export function ExpenseDeleteButton({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    if (!window.confirm("¿Eliminar este gasto?")) return;
    setError(null);
    startTransition(async () => {
      const fd = new FormData();
      fd.set("id", id);
      const result = await deleteFinanceExpenseAction(fd);
      if (result?.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" onClick={handleDelete} disabled={isPending}>
        {isPending ? "..." : "Eliminar"}
      </Button>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function FinanceSettingsForm({
  fleteUsdPorKg,
  lbPorKg,
}: {
  fleteUsdPorKg: number;
  lbPorKg: number;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    async (_prev, formData) => {
      const result = await updateFinanceSettingsAction(formData);
      if (!result?.error) {
        router.refresh();
        return { ok: true };
      }
      return result;
    },
    undefined
  );

  return (
    <form action={formAction} className="space-y-3">
      <Field label="Flete (USD por kg) *">
        <Input name="flete_usd_por_kg" type="number" step="0.01" min="0.01" defaultValue={fleteUsdPorKg} required />
      </Field>
      <Field label="Libras por kg *">
        <Input name="lb_por_kg" type="number" step="0.00001" min="0.00001" defaultValue={lbPorKg} required />
      </Field>
      <ErrorMessage message={state?.error} />
      {state?.ok && <p className="text-xs text-emerald-600">Ajustes guardados.</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending ? "Guardando..." : "Guardar ajustes"}</Button>
      </div>
    </form>
  );
}

export function MarkPaidButton({ packageId }: { packageId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    setError(null);
    startTransition(async () => {
      const result = await updatePackageStatus(packageId, "entregado", true);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" size="sm" onClick={handleClick} disabled={isPending}>
        {isPending ? "Guardando..." : "Marcar pagado"}
      </Button>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
