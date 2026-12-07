import Link from 'next/link'
import { ArrowLeft, Hammer, LayoutGrid } from 'lucide-react'
import { assertModuleAccess } from '@/lib/access'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { WorkflowApprovalView } from '@/components/krevia/modules/WorkflowApprovalView'
import { UserSecurityView } from '@/components/krevia/modules/UserSecurityView'
import { MasterDataView } from '@/components/krevia/modules/MasterDataView'
import { ProjectHubView } from '@/components/krevia/modules/ProjectHubView'
import { ProjectDetailView } from '@/components/krevia/modules/ProjectDetailView'
import { RabHubView } from '@/components/krevia/modules/RabHubView'
import { RabDetailView } from '@/components/krevia/modules/RabDetailView'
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
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export const dynamic = 'force-dynamic'

export default async function FeaturePlaceholderPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; featureSlug: string }>
  searchParams: Promise<{ projectId?: string; rabId?: string }>
}) {
  const { slug, featureSlug } = await params
  const { projectId, rabId } = await searchParams
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return null

  const { module } = await assertModuleAccess(tenant.id, slug, session.userId, 'view')

  if (module.slug === 'workflow-approval') {
    const tab =
      featureSlug === 'matriks-otorisasi'
        ? 'alur'
        : featureSlug === 'delegasi-approval'
          ? 'delegasi'
          : 'inbox'
    return <WorkflowApprovalView defaultTab={tab} />
  }

  if (module.slug === 'user-security') {
    const tab = featureSlug === 'peran-hak-akses' ? 'rbac' : 'pengguna'
    return <UserSecurityView defaultTab={tab} />
  }
  if (module.slug === 'master-data-management') {
    return <MasterDataView />
  }
  if (module.slug === 'project-management') {
    if (projectId) {
      const tab =
        featureSlug === 'wbs'
          ? 'wbs'
          : featureSlug === 'jadwal-gantt'
            ? 'gantt'
            : featureSlug === 'progres-fisik' || featureSlug === 's-curve'
              ? 'progres'
              : featureSlug === 'milestone'
                ? 'milestone'
                : 'ringkasan'
      return <ProjectDetailView projectId={projectId} defaultTab={tab} />
    }
    return <ProjectHubView />
  }
  if (module.slug === 'rab-estimasi-biaya') {
    if (rabId) return <RabDetailView rabId={rabId} />
    const tab =
      featureSlug === 'master-ahsp' || featureSlug === 'analisis-harga-satuan'
        ? 'ahsp'
        : 'daftar'
    return <RabHubView defaultTab={tab} />
  }
  if (module.slug === 'vendor-management-system') {
    return <VendorManagementView defaultMode={featureSlug === 'evaluasi-kinerja' ? 'evaluasi' : 'database'} />
  }
  if (module.slug === 'inventory') {
    const invTab =
      featureSlug === 'stok-kartu-stok'
        ? 'kartu'
        : featureSlug === 'penerimaan-barang'
          ? 'grn'
          : featureSlug === 'transfer-antar-gudang'
            ? 'transfer'
            : featureSlug === 'stock-opname'
              ? 'opname'
              : featureSlug === 'retur'
                ? 'retur'
                : 'saldo'
    return <InventoryHubView defaultTab={invTab} />
  }
  if (module.slug === 'subkontraktor-opname') {
    const subconTab =
      featureSlug === 'opname-progres'
        ? 'opname'
        : featureSlug === 'termin-subkon'
          ? 'termin'
          : featureSlug === 'retensi' || featureSlug === 'potongan-denda'
            ? 'retensi'
            : 'kontrak'
    return <SubconHubView defaultTab={subconTab} />
  }
  if (module.slug === 'termin-penagihan-owner') {
    const ownerTab =
      featureSlug === 'berita-acara-progres'
        ? 'bap'
        : featureSlug === 'uang-muka'
          ? 'uang-muka'
          : featureSlug === 'retensi-owner'
            ? 'retensi'
            : featureSlug === 'progress-billing' || featureSlug === 'faktur-pelacakan-pembayaran'
              ? 'billing'
              : 'kontrak'
    return <TerminOwnerHubView defaultTab={ownerTab} />
  }
  if (module.slug === 'variation-order-addendum') {
    const voTab =
      featureSlug === 'evaluasi-dampak'
        ? 'evaluasi'
        : featureSlug === 'addendum-kontrak'
          ? 'addendum'
          : 'vo'
    return <VariationOrderHubView defaultTab={voTab} />
  }
  if (module.slug === 'laporan-harian-lapangan') {
    const repTab =
      featureSlug === 'laporan-mingguan'
        ? 'mingguan'
        : featureSlug === 'foto-progres'
          ? 'galeri'
          : 'harian'
    return <DailyReportHubView defaultTab={repTab} />
  }
  if (module.slug === 'dokumen-proyek') {
    const docTab =
      featureSlug === 'transmittal'
        ? 'transmittal'
        : featureSlug === 'rfi'
          ? 'rfi'
          : featureSlug === 'submittal' || featureSlug === 'shop-drawing'
            ? 'submittal'
            : featureSlug === 'notulen'
              ? 'notulen'
              : 'gambar'
    return <ProjectDocsHubView defaultTab={docTab} />
  }
  if (module.slug === 'qc-lapangan') {
    const qcTab =
      featureSlug === 'punch-list'
        ? 'punch'
        : featureSlug === 'ncr'
          ? 'ncr'
          : featureSlug === 'uji-material'
            ? 'uji'
            : 'inspeksi'
    return <QcHubView defaultTab={qcTab} />
  }
  if (module.slug === 'k3-konstruksi') {
    const hseTab =
      featureSlug === 'izin-kerja'
        ? 'ptw'
        : featureSlug === 'inspeksi-k3'
          ? 'inspeksi'
          : featureSlug === 'toolbox-meeting'
            ? 'toolbox'
            : featureSlug === 'pekerja-sertifikat'
              ? 'pekerja'
              : 'insiden'
    return <HseHubView defaultTab={hseTab} />
  }
  if (module.slug === 'manajemen-alat-berat') {
    const eqTab =
      featureSlug === 'jam-operasi'
        ? 'jam-operasi'
        : featureSlug === 'bbm'
          ? 'bbm'
          : featureSlug === 'operator'
            ? 'operator'
            : featureSlug === 'maintenance-alat'
              ? 'maintenance'
              : featureSlug === 'biaya-sewa-internal'
                ? 'biaya'
                : 'alat'
    return <EquipmentHubView defaultTab={eqTab} />
  }
  if (module.slug === 'purchase-procurement') {
    return (
      <ProcurementHubView
        defaultTab={
          featureSlug === 'purchase-order'
            ? 'po'
            : featureSlug === 'perbandingan-penawaran'
              ? 'rfq'
              : 'pr'
        }
      />
    )
  }
  if (module.slug === 'finance') {
    const finTab =
      featureSlug === 'jurnal-posting'
        ? 'jurnal'
        : featureSlug === 'payable'
          ? 'ap'
          : featureSlug === 'cash-bank' || featureSlug === 'cash-advance-realization'
            ? 'cash'
            : featureSlug === 'receivable'
              ? 'ar'
              : featureSlug === 'laporan-keuangan'
                ? 'reports'
                : 'setup'
    return <FinanceHubView defaultTab={finTab} />
  }

  const feature = module.features.find((f) => f.slug === featureSlug)

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
          {module.nama}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-[-0.02em] text-ink">
          {feature?.nama ?? 'Fitur Modul'}
        </h1>
      </div>

      <Card className="flex flex-col items-center justify-center px-6 py-16 text-center">
        <span className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-tint text-primary">
          <Hammer className="h-6 w-6" aria-hidden="true" />
        </span>

        <h2 className="text-base font-semibold text-ink">Halaman ini sedang dikembangkan</h2>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
          Logika bisnis detail untuk fitur{' '}
          <span className="font-semibold text-ink">{feature?.nama ?? featureSlug}</span> akan
          hadir pada fase pengembangan modul berikutnya.
        </p>

        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href={`/module/${module.slug}`}>
              <ArrowLeft className="h-4 w-4" />
              Kembali ke {module.nama}
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/home">
              <LayoutGrid className="h-4 w-4" />
              Semua Modul
            </Link>
          </Button>
        </div>
      </Card>
    </div>
  )
}
