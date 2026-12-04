import { db } from '@/db'
import { plans } from '@/db/control/schema'
import { NewTenantWizard } from './NewTenantWizard'

export const dynamic = 'force-dynamic'

export default async function NewTenantPage() {
  const planRows = await db.select().from(plans)
  return <NewTenantWizard plans={planRows} />
}
