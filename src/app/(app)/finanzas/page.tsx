import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import { getExchangeRate } from "@/lib/settings";
import { getFinanceSettings, type FinanceExpense, type FinanceMonthlyEarning, type FinancePackageLine } from "@/lib/finanzas";
import { relationSingle } from "@/lib/types";
import { formatCurrencyCRC, formatDateNumeric } from "@/lib/format";
import { Card, EmptyState } from "@/components/ui";
import { ExchangeRateInput } from "@/components/exchange-rate-input";
import { CollapsibleSection, FinanceExpenseForm, FinanceSettingsForm, MarkPaidButton, ExpenseDeleteButton } from "@/components/finanzas-client";

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);
}

function formatKg(value: number): string {
  return `${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 3 }).format(value)} kg`;
}

function monthLabel(mes: string): string {
  const d = new Date(`${mes}T00:00:00Z`);
  return new Intl.DateTimeFormat("es-CR", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

function monthParamToDate(param: string): string {
  return `${param}-01`;
}

export default async function FinanzasPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  await requireUser();
  const supabase = await createClient();
  const rate = await getExchangeRate(supabase);
  const settings = await getFinanceSettings(supabase);
  const { mes } = await searchParams;
  const selectedMonth = mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? monthParamToDate(mes) : null;

  const [monthlyRes, expensesRes, linesRes, pendingRes] = await Promise.all([
    supabase.from("finance_monthly_earnings").select("*").order("mes", { ascending: false }),
    supabase.from("finance_expenses").select("*").order("fecha", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("finance_package_lines").select("*").order("mes", { ascending: false }).order("created_at", { ascending: false }).limit(500),
    supabase
      .from("packages")
      .select("id, tracking_number, total, peso_lb, tarifa_lb, tipo_cambio, clients(nombre)")
      .eq("status", "entregado")
      .not("pagado", "is", true)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const queryError =
    monthlyRes.error?.message ||
    expensesRes.error?.message ||
    linesRes.error?.message ||
    pendingRes.error?.message ||
    null;

  const monthly = (monthlyRes.data ?? []) as FinanceMonthlyEarning[];
  const expenses = (expensesRes.data ?? []) as FinanceExpense[];
  const lines = (linesRes.data ?? []) as FinancePackageLine[];
  const pending = (pendingRes.data ?? []) as Array<{
    id: string;
    tracking_number: string | null;
    total: number | string | null;
    peso_lb: number | string | null;
    tarifa_lb: number | string | null;
    tipo_cambio: number | string | null;
    clients: { nombre?: string | null } | { nombre?: string | null }[] | null;
  }>;

  const scopedMonthly = selectedMonth ? monthly.filter((m) => m.mes === selectedMonth) : monthly;
  const scopedExpenses = selectedMonth ? expenses.filter((e) => e.mes === selectedMonth) : expenses;
  const scopedLines = selectedMonth ? lines.filter((l) => l.mes === selectedMonth) : lines.slice(0, 200);

  const totals = scopedMonthly.reduce(
    (acc, row) => {
      acc.ingresoUsd += Number(row.ingreso_usd ?? 0);
      acc.fleteUsd += Number(row.flete_usd ?? 0);
      acc.otrosGastosUsd += Number(row.otros_gastos_usd ?? 0);
      acc.otrosGastosCrc += Number(row.otros_gastos_crc ?? 0);
      acc.gananciaUsd += Number(row.ganancia_usd ?? 0);
      acc.gananciaCrc += Number(row.ganancia_crc ?? 0);
      acc.pesoKg += Number(row.peso_kg ?? 0);
      acc.paquetes += Number(row.paquetes_pagados ?? 0);
      return acc;
    },
    { ingresoUsd: 0, fleteUsd: 0, otrosGastosUsd: 0, otrosGastosCrc: 0, gananciaUsd: 0, gananciaCrc: 0, pesoKg: 0, paquetes: 0 }
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Finanzas</h1>
          <p className="mt-1 text-sm text-gray-500">
            Ganancias por mes, flete real y otros gastos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="mb-1 text-xs font-medium text-gray-500">Tipo de cambio</p>
            <ExchangeRateInput currentRate={rate} />
          </div>
          <Link href="/paquetes" className="text-sm font-medium text-brand-600 hover:underline">
            Ir a paquetes
          </Link>
        </div>
      </div>

      {queryError && (
        <Card>
          <EmptyState message={`No se pudieron cargar las finanzas. Ejecutá las migraciones 00009/00010 en Supabase. Detalle: ${queryError}`} />
        </Card>
      )}

      {selectedMonth && (
        <Card className="border-brand-200 bg-brand-50/40">
          <p className="text-sm text-brand-800">
            Mostrando detalle de <span className="font-semibold">{monthLabel(selectedMonth)}</span>. <Link href="/finanzas" className="font-medium underline">Ver todos</Link>
          </p>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Card>
          <p className="text-2xl font-bold text-gray-900">{formatUsd(totals.gananciaUsd)}</p>
          <p className="mt-1 text-sm text-gray-500">Ganancia neta (USD)</p>
          <p className="mt-1 text-xs text-gray-400">{formatCurrencyCRC(totals.gananciaCrc)}</p>
        </Card>
        <Card>
          <p className="text-2xl font-bold text-gray-900">{formatUsd(totals.ingresoUsd)}</p>
          <p className="mt-1 text-sm text-gray-500">Ingreso bruto (USD)</p>
          <p className="mt-1 text-xs text-gray-400">{totals.paquetes} paquete(s) pagados</p>
        </Card>
        <Card>
          <p className="text-2xl font-bold text-gray-900">{formatUsd(totals.fleteUsd)}</p>
          <p className="mt-1 text-sm text-gray-500">Flete a pagar (USD)</p>
          <p className="mt-1 text-xs text-gray-400">{formatKg(totals.pesoKg)}</p>
        </Card>
        <Card>
          <p className="text-2xl font-bold text-gray-900">{formatUsd(totals.otrosGastosUsd)}</p>
          <p className="mt-1 text-sm text-gray-500">Otros gastos (USD)</p>
          <p className="mt-1 text-xs text-gray-400">{formatCurrencyCRC(totals.otrosGastosCrc)}</p>
        </Card>
        <Card>
          <p className="text-2xl font-bold text-gray-900">{formatKg(totals.pesoKg)}</p>
          <p className="mt-1 text-sm text-gray-500">Peso total</p>
          <p className="mt-1 text-xs text-gray-400">Base para flete</p>
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-gray-900">Resumen mensual</h2>
          {selectedMonth && <Link href="/finanzas" className="text-sm font-medium text-brand-600 hover:underline">Ver todos</Link>}
        </div>
        {monthly.length === 0 ? (
          <EmptyState message="Todavía no hay meses con ganancias o gastos registrados." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-brand-200 text-xs uppercase tracking-wide text-brand-700">
                  <th className="px-3 py-2 font-semibold">Mes</th>
                  <th className="px-3 py-2 font-semibold">Paquetes</th>
                  <th className="px-3 py-2 font-semibold">Peso</th>
                  <th className="px-3 py-2 font-semibold">Ingreso</th>
                  <th className="px-3 py-2 font-semibold">Flete</th>
                  <th className="px-3 py-2 font-semibold">Otros gastos</th>
                  <th className="px-3 py-2 font-semibold">Ganancia neta</th>
                  <th className="px-3 py-2 font-semibold">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((row) => {
                  const isActive = selectedMonth === row.mes;
                  return (
                    <tr key={row.mes} className={`border-b border-gray-100 last:border-0 ${isActive ? "bg-brand-50/50" : "hover:bg-gray-50"}`}>
                      <td className="px-3 py-2 font-medium text-gray-900">{monthLabel(row.mes)}</td>
                      <td className="px-3 py-2 text-gray-700">{row.paquetes_pagados}</td>
                      <td className="px-3 py-2 text-gray-700">{formatKg(Number(row.peso_kg ?? 0))}</td>
                      <td className="px-3 py-2 text-gray-700">{formatUsd(Number(row.ingreso_usd ?? 0))}</td>
                      <td className="px-3 py-2 text-gray-700">{formatUsd(Number(row.flete_usd ?? 0))}</td>
                      <td className="px-3 py-2 text-gray-700">{formatUsd(Number(row.otros_gastos_usd ?? 0))}</td>
                      <td className="px-3 py-2 font-medium text-gray-900">
                        <div>{formatUsd(Number(row.ganancia_usd ?? 0))}</div>
                        <div className="text-xs text-gray-500">{formatCurrencyCRC(Number(row.ganancia_crc ?? 0))}</div>
                      </td>
                      <td className="px-3 py-2">
                        <Link href={`/finanzas?mes=${String(row.mes).slice(0, 7)}`} className="text-sm font-medium text-brand-600 hover:underline">
                          {isActive ? "Viendo" : "Ver detalle"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-gray-900">Detalle de paquetes pagados</h2>
          <p className="mt-1 text-sm text-gray-500">
            {selectedMonth ? `Paquetes incluidos en ${monthLabel(selectedMonth)}.` : "Últimos paquetes pagados registrados en el ledger (máx. 200)."}
          </p>
        </div>
        {scopedLines.length === 0 ? (
          <EmptyState message="No hay paquetes pagados para el período seleccionado." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-brand-200 text-xs uppercase tracking-wide text-brand-700">
                  <th className="px-3 py-2 font-semibold">Tracking</th>
                  <th className="px-3 py-2 font-semibold">Cliente</th>
                  <th className="px-3 py-2 font-semibold">Peso</th>
                  <th className="px-3 py-2 font-semibold">Tarifa</th>
                  <th className="px-3 py-2 font-semibold">Ingreso</th>
                  <th className="px-3 py-2 font-semibold">Flete</th>
                  <th className="px-3 py-2 font-semibold">Ganancia</th>
                  <th className="px-3 py-2 font-semibold">Mes</th>
                </tr>
              </thead>
              <tbody>
                {scopedLines.map((line) => (
                  <tr key={line.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                    <td className="px-3 py-2 font-mono text-xs text-brand-700">{line.tracking_number ?? "-"}</td>
                    <td className="px-3 py-2 text-gray-700">{line.cliente_nombre ?? "Sin asignar"}</td>
                    <td className="px-3 py-2 text-gray-700">{Number(line.peso_lb ?? 0).toFixed(2)} lb</td>
                    <td className="px-3 py-2 text-gray-700">{formatUsd(Number(line.tarifa_lb ?? 0))}</td>
                    <td className="px-3 py-2 text-gray-700">{formatUsd(Number(line.ingreso_usd ?? 0))}</td>
                    <td className="px-3 py-2 text-gray-700">{formatUsd(Number(line.flete_usd ?? 0))}</td>
                    <td className="px-3 py-2 font-medium text-gray-900">
                      <div>{formatUsd(Number(line.ganancia_usd ?? 0))}</div>
                      <div className="text-xs text-gray-500">{formatCurrencyCRC(Number(line.ganancia_crc ?? 0))}</div>
                    </td>
                    <td className="px-3 py-2 text-gray-700">{monthLabel(line.mes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <CollapsibleSection
          title="Otros gastos"
          description="Registrá gastos del negocio (bolsas, stickers, etc.). Se descuentan de la ganancia neta."
        >
          <FinanceExpenseForm />
          <div className="mt-6 space-y-3">
            {scopedExpenses.length === 0 ? (
              <EmptyState message="No hay gastos para el período seleccionado." />
            ) : (
              scopedExpenses.map((expense) => (
                <div key={expense.id} className="flex items-start justify-between gap-3 rounded-md border border-gray-200 px-3 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{expense.concepto}</p>
                    <p className="mt-0.5 text-sm text-gray-600">
                      {formatDateNumeric(expense.fecha)} • {expense.moneda === "USD" ? formatUsd(Number(expense.monto ?? 0)) : formatCurrencyCRC(Number(expense.monto ?? 0))}
                      <span className="text-gray-400"> ({formatUsd(Number(expense.monto_usd ?? 0))} / {formatCurrencyCRC(Number(expense.monto_crc ?? 0))})</span>
                    </p>
                    {(expense.tracking_number || expense.notas) && (
                      <p className="mt-1 text-xs text-gray-500">
                        {expense.tracking_number ? `Tracking: ${expense.tracking_number}` : ""}
                        {expense.tracking_number && expense.notas ? " • " : ""}
                        {expense.notas ?? ""}
                      </p>
                    )}
                  </div>
                  <ExpenseDeleteButton id={expense.id} />
                </div>
              ))
            )}
          </div>
        </CollapsibleSection>

        <div className="space-y-6">
          <CollapsibleSection
            title="Ajustes de flete"
            description="Estos valores se usan para calcular el costo de flete en USD."
          >
            <FinanceSettingsForm fleteUsdPorKg={settings.fleteUsdPorKg} lbPorKg={settings.lbPorKg} />
          </CollapsibleSection>

          <Card>
            <div className="mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Por cobrar</h2>
              <p className="mt-1 text-sm text-gray-500">Paquetes entregados que todavía no están marcados como pagados.</p>
            </div>
            {pending.length === 0 ? (
              <EmptyState message="No hay paquetes entregados pendientes de pago." />
            ) : (
              <div className="space-y-3">
                {pending.map((pkg) => {
                  const clientName = relationSingle(pkg.clients)?.nombre ?? "Sin asignar";
                  const totalCrc = Number(pkg.total ?? 0) * (Number(pkg.tipo_cambio ?? 0) > 0 ? Number(pkg.tipo_cambio) : rate);
                  return (
                    <div key={pkg.id} className="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50/40 px-3 py-3">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-medium text-brand-700">{pkg.tracking_number ?? "-"}</p>
                        <p className="text-sm text-gray-700">{clientName}</p>
                        <p className="text-xs text-gray-500">{formatCurrencyCRC(totalCrc)}</p>
                      </div>
                      <MarkPaidButton packageId={pkg.id} />
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
