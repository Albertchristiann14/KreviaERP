import { Badge } from '@/components/ui/badge'

const STATUS_MAP: Record<
  string,
  { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'muted' }
> = {
  aktif: { label: 'Aktif', variant: 'success' },
  trial: { label: 'Trial', variant: 'default' },
  jatuh_tempo: { label: 'Jatuh Tempo', variant: 'warning' },
  suspended: { label: 'Suspended', variant: 'danger' },
  dihentikan: { label: 'Dihentikan', variant: 'muted' },
  lunas: { label: 'Lunas', variant: 'success' },
  terkirim: { label: 'Terkirim', variant: 'default' },
  draft: { label: 'Draft', variant: 'muted' },
  menunggu_persetujuan: { label: 'Menunggu Persetujuan', variant: 'warning' },
  nonaktif: { label: 'Nonaktif', variant: 'muted' },
}

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] ?? { label: status, variant: 'muted' as const }
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>
}
