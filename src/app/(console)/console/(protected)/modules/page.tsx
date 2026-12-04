import { db } from '@/db'
import { moduleFeatures, modules } from '@/db/control/schema'
import { ModulesCatalogClient } from './ModulesCatalogClient'

export const dynamic = 'force-dynamic'

export default async function ConsoleModulesPage() {
  const [modRows, featRows] = await Promise.all([
    db.select().from(modules).orderBy(modules.urutan),
    db.select().from(moduleFeatures).orderBy(moduleFeatures.urutan),
  ])

  const featCount = new Map<number, number>()
  for (const f of featRows) {
    featCount.set(f.moduleId, (featCount.get(f.moduleId) ?? 0) + 1)
  }

  return (
    <ModulesCatalogClient
      modules={modRows.map((m) => ({
        ...m,
        featureCount: featCount.get(m.id) ?? 0,
      }))}
    />
  )
}
