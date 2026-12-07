import Link from 'next/link'
import { ArrowRight, Layers, Sparkles } from 'lucide-react'
import { assertModuleAccess } from '@/lib/access'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { MODULE_HUB_DATA } from '@/lib/module-hub-data'
import { KpiCard } from '@/components/krevia/KpiCard'
import { SimpleChart } from '@/components/krevia/SimpleChart'
import { DataTable } from '@/components/krevia/DataTable'
import { IconByName } from '@/components/krevia/IconResolver'
import { WorkflowApprovalView } from '@/components/krevia/modules/WorkflowApprovalView'
import { UserSecurityView } from '@/components/krevia/modules/UserSecurityView'
import { MasterDataView } from '@/components/krevia/modules/MasterDataView'
import { ProjectHubView } from '@/components/krevia/modules/ProjectHubView'
import { RabHubView } from '@/components/krevia/modules/RabHubView'
import { VendorManagementView } from '@/components/krevia/modules/VendorManagementView'
import { InventoryHubView } from '@/components/krevia/modules/InventoryHubView'
import { ProcurementHubView } from '@/components/krevia/modules/ProcurementHubView'
import { FinanceHubView } from '@/components/krevia/modules/FinanceHubView'
import { SubconHubView } from '@/components/krevia/modules/SubconHubView'
import { TerminOwnerHubView } from '@/components/krevia/modules/TerminOwnerHubView'
import { VariationOrderHubView } from '@/components/krevia/modules/VariationOrderHubView'
import { DailyReportHubView } from '@/components/krevia/modules/DailyReportHubView'
import { ProjectDocsHubView } from '@/components/krevia/modules/ProjectDocsHubView'
import { QcHubView } from '@/components/krevia/modules/QcHubView'
import { HseHubView } from '@/components/krevia/modules/HseHubView'
import { EquipmentHubView } from '@/components/krevia/modules/EquipmentHubView'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

export const dynamic = 'force-dynamic'

export default async function ModuleHubPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return null

  const { module } = await assertModuleAccess(tenant.id, slug, session.userId, 'view')

  if (module.slug === 'workflow-approval') {
    return <WorkflowApprovalView defaultTab="inbox" />
  }
  if (module.slug === 'user-security') {
    return <UserSecurityView defaultTab="pengguna" />
  }
  if (module.slug === 'master-data-management') {
    return <MasterDataView />
  }
  if (module.slug === 'project-management') {
    return <ProjectHubView />
  }
  if (module.slug === 'rab-estimasi-biaya') {
    return <RabHubView defaultTab="daftar" />
  }
  if (module.slug === 'vendor-management-system') {
    return <VendorManagementView defaultMode="database" />
  }
  if (module.slug === 'inventory') {
    return <InventoryHubView defaultTab="saldo" />
  }
  if (module.slug === 'purchase-procurement') {
    return <ProcurementHubView defaultTab="pr" />
  }
  if (module.slug === 'finance') {
    return <FinanceHubView defaultTab="setup" />
  }
  if (module.slug === 'subkontraktor-opname') {
    return <SubconHubView defaultTab="kontrak" />
  }
  if (module.slug === 'termin-penagihan-owner') {
    return <TerminOwnerHubView defaultTab="kontrak" />
  }
  if (module.slug === 'variation-order-addendum') {
    return <VariationOrderHubView defaultTab="vo" />
  }
  if (module.slug === 'laporan-harian-lapangan') {
    return <DailyReportHubView defaultTab="harian" />
  }
  if (module.slug === 'dokumen-proyek') {
    return <ProjectDocsHubView defaultTab="gambar" />
  }
  if (module.slug === 'qc-lapangan') {
    return <QcHubView defaultTab="inspeksi" />
  }
  if (module.slug === 'k3-konstruksi') {
    return <HseHubView defaultTab="insiden" />
  }
  if (module.slug === 'manajemen-alat-berat') {
    return <EquipmentHubView defaultTab="alat" />
  }

  const hub = MODULE_HUB_DATA[module.slug]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
            <IconByName name={module.ikon} className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              {module.nama}
            </h1>
            <p className="mt-1 text-sm text-muted">{module.deskripsi}</p>
          </div>
        </div>

        <Badge variant="success">Modul Aktif</Badge>
      </div>

      {hub ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {hub.kpis.map((kpi) => (
              <KpiCard
                key={kpi.label}
                label={kpi.label}
                value={kpi.value}
                prefix={kpi.prefix}
                suffix={kpi.suffix}
                delta={kpi.delta}
                iconName={kpi.iconName}
              />
            ))}
          </div>

          <div
            className={
              hub.charts.length > 1
                ? 'grid grid-cols-1 gap-4 lg:grid-cols-2'
                : 'grid grid-cols-1 gap-4'
            }
          >
            {hub.charts.map((chart) => (
              <SimpleChart key={chart.title} {...chart} />
            ))}
          </div>

          <DataTable spec={hub.activity} />
        </>
      ) : (
        <Card className="p-6">
          <p className="text-sm font-semibold text-ink">Hub Modul {module.nama}</p>
          <p className="mt-1 text-xs text-muted">
            Modul ini aktif untuk {tenant.nama}. Pilih salah satu fitur di bawah untuk melihat
            detail ruang kerja.
          </p>
        </Card>
      )}

      {/* Fitur Modul */}
      <section aria-labelledby="fitur-modul" className="pt-2">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="fitur-modul" className="text-[15px] font-semibold text-ink sm:text-base">
            Fitur Modul
          </h2>
          <span className="text-xs text-muted">{module.features.length} fitur</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {module.features.map((feat) => (
            <Link
              key={feat.slug}
              href={`/module/${module.slug}/${feat.slug}`}
              className="group flex items-center gap-3 rounded-card border border-line bg-white p-4 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-card-hover"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] bg-tint text-primary">
                <Layers className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink">
                {feat.nama}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-accent" />
            </Link>
          ))}
        </div>
      </section>

      <p className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-slate-400">
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        Data pada halaman ini adalah data dummy untuk pratinjau fondasi Fase 1.
      </p>
    </div>
  )
}
