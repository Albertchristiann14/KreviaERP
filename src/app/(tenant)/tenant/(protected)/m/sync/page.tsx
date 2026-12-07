import { FieldMobileShell } from '@/components/krevia/pwa/FieldMobileShell'
import { SyncQueueView } from '@/components/krevia/pwa/SyncQueueView'

export default function MobileFieldSyncPage() {
  return (
    <FieldMobileShell title="Antrean Sinkron">
      <SyncQueueView />
    </FieldMobileShell>
  )
}
