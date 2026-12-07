import Link from 'next/link'
import {
  ClipboardList,
  HardHat,
  RefreshCw,
  ShieldAlert,
  Truck,
  Wrench,
} from 'lucide-react'
import { FieldMobileShell } from '@/components/krevia/pwa/FieldMobileShell'
import { Card } from '@/components/ui/card'

const FIELD_MENUS = [
  {
    href: '/m/sync',
    title: 'Antrean Sinkron & Foto',
    desc: 'Status sinkronisasi offline & unggah foto GPS',
    icon: RefreshCw,
  },
  {
    href: '/module/laporan-harian-lapangan',
    title: 'Laporan Harian Lapangan',
    desc: 'Cuaca, tenaga kerja, kegiatan WBS & foto progres',
    icon: ClipboardList,
  },
  {
    href: '/module/qc-lapangan',
    title: 'QC Lapangan',
    desc: 'Inspeksi checklist, punch list, NCR & uji material',
    icon: Wrench,
  },
  {
    href: '/module/k3-konstruksi',
    title: 'K3 Konstruksi (HSE)',
    desc: 'Inspeksi K3, insiden/near-miss, izin kerja & toolbox',
    icon: ShieldAlert,
  },
  {
    href: '/module/manajemen-alat-berat',
    title: 'Alat Berat & BBM',
    desc: 'Jam operasi (HM/Km), BBM & pemeliharaan alat',
    icon: Truck,
  },
  {
    href: '/tenant/home',
    title: 'Mode Desktop ERP',
    desc: 'Kembali ke dashboard utama Krevia ERP',
    icon: HardHat,
  },
]

export default function MobileFieldHomePage() {
  return (
    <FieldMobileShell title="Operasional Lapangan">
      <div className="grid grid-cols-1 gap-3">
        {FIELD_MENUS.map((m) => {
          const Icon = m.icon
          return (
            <Link key={m.href} href={m.href}>
              <Card className="flex items-center gap-3.5 p-4 active:scale-[0.99]">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0F2942]/10 text-[#0F2942]">
                  <Icon className="h-6 w-6" />
                </span>
                <div>
                  <div className="text-sm font-bold text-ink">{m.title}</div>
                  <div className="text-xs text-muted">{m.desc}</div>
                </div>
              </Card>
            </Link>
          )
        })}
      </div>
    </FieldMobileShell>
  )
}
