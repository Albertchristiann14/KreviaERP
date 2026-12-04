import { db } from '@/db'
import { modules, planModules, plans } from '@/db/control/schema'
import { PlansClient } from './PlansClient'

export const dynamic = 'force-dynamic'

export default async function ConsolePlansPage() {
  const [planRows, pmRows, modRows] = await Promise.all([
    db.select().from(plans),
    db.select().from(planModules),
    db.select().from(modules).orderBy(modules.urutan),
  ])

  return (
    <PlansClient
      plans={planRows.map((p) => ({
        ...p,
        moduleIds: pmRows.filter((pm) => pm.planId === p.id).map((pm) => pm.moduleId),
      }))}
      modules={modRows.map((m) => ({ id: m.id, nama: m.nama, tipe: m.tipe }))}
    />
  )
}
