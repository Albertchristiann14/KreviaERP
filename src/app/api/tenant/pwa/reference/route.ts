import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  projects,
  pwaOfflineSettings,
  wbsItems,
} from '@/db/tenant/schema'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const projList = await tdb
      .select({
        id: projects.id,
        kode: projects.kode,
        nama: projects.nama,
        lokasi: projects.lokasi,
        status: projects.status,
      })
      .from(projects)
      .where(isNull(projects.deletedAt))

    const wbsList = await tdb
      .select({
        id: wbsItems.id,
        projectId: wbsItems.projectId,
        kodeWbs: wbsItems.kodeWbs,
        nama: wbsItems.nama,
      })
      .from(wbsItems)

    const subcons = await tdb
      .select({
        id: masterVendors.id,
        kode: masterVendors.kode,
        nama: masterVendors.nama,
        kategori: masterVendors.kategori,
      })
      .from(masterVendors)
      .where(and(isNull(masterVendors.deletedAt), eq(masterVendors.isActive, true)))

    const [settings] = await tdb.select().from(pwaOfflineSettings).limit(1)

    return {
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
        nama: tenant.nama,
        status: tenant.status,
      },
      user: {
        userId: session.userId,
        email: session.email,
      },
      offlineSettings: settings ?? {
        offlineSessionMaxDays: 7,
        dataSaverDefault: true,
        maxPhotoWidthPx: 1280,
        photoQuality: '0.72',
      },
      projects: projList,
      wbsItems: wbsList,
      subcons,
      cachedAt: new Date().toISOString(),
    }
  })

  return NextResponse.json(data)
}
