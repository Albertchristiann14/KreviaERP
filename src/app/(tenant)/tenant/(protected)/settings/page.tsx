'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { PrintConfig, RabConfig } from '@/db/tenant/schema'

interface SequenceItem {
  docType: string
  prefix: string
  format: string
  resetPeriod: 'never' | 'yearly' | 'monthly'
}

interface ProfileState {
  companyName: string
  companyCode: string
  npwp: string
  address: string
  phone: string
  email: string
  currency: string
  fiscalYearStart: number
  printConfig: PrintConfig
  rabConfig: RabConfig
}

const DEFAULT_SEQUENCES: SequenceItem[] = [
  { docType: 'PROYEK', prefix: 'PRJ', format: '{KODE}/{PERUSAHAAN}/{TAHUN}/{URUT:4}', resetPeriod: 'yearly' },
  { docType: 'RAB', prefix: 'RAB', format: '{KODE}/{PERUSAHAAN}/{TAHUN}/{BULAN}/{URUT:4}', resetPeriod: 'monthly' },
  { docType: 'AHSP', prefix: 'AHSP', format: '{KODE}/{URUT:4}', resetPeriod: 'never' },
]

export default function TenantSettingsPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [profile, setProfile] = useState<ProfileState | null>(null)
  const [sequences, setSequences] = useState<SequenceItem[]>(DEFAULT_SEQUENCES)

  useEffect(() => {
    async function load() {
      const res = await fetch('/api/tenant/settings')
      if (res.ok) {
        const data = (await res.json()) as {
          profile: ProfileState
          sequences: SequenceItem[]
        }
        setProfile({
          ...data.profile,
          npwp: data.profile.npwp ?? '',
          address: data.profile.address ?? '',
          phone: data.profile.phone ?? '',
          email: data.profile.email ?? '',
        })
        if (data.sequences.length > 0) {
          setSequences(data.sequences)
        }
      }
      setLoading(false)
    }
    void load()
  }, [])

  async function handleSave() {
    if (!profile) return
    setSaving(true)
    const res = await fetch('/api/tenant/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...profile, sequences }),
    })
    setSaving(false)
    if (res.ok) {
      toast.success('Pengaturan perusahaan berhasil disimpan.')
    } else {
      const err = (await res.json().catch(() => ({}))) as { message?: string }
      toast.error(err.message ?? 'Gagal menyimpan pengaturan.')
    }
  }

  if (loading || !profile) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 text-sm text-muted">
        Memuat pengaturan perusahaan…
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <Link
        href="/home"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        Kembali ke Launcher
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
            Pengaturan Perusahaan
          </h1>
          <p className="mt-1 text-sm text-muted">
            Profil kop surat, NPWP, format penomoran dokumen, konfigurasi RAB, dan template cetak.
          </p>
        </div>

        <Button type="button" onClick={handleSave} disabled={saving}>
          <Save className="h-4 w-4" />
          {saving ? 'Menyimpan…' : 'Simpan Pengaturan'}
        </Button>
      </div>

      <Tabs defaultValue="profil">
        <TabsList>
          <TabsTrigger value="profil">Profil &amp; Kop</TabsTrigger>
          <TabsTrigger value="penomoran">Penomoran Dokumen</TabsTrigger>
          <TabsTrigger value="rab">Konfigurasi RAB</TabsTrigger>
          <TabsTrigger value="cetak">Template Cetak</TabsTrigger>
        </TabsList>

        <TabsContent value="profil">
          <Card className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">Nama Perusahaan</label>
              <Input
                value={profile.companyName}
                onChange={(e) => setProfile({ ...profile, companyName: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">Kode Perusahaan</label>
              <Input
                value={profile.companyCode}
                onChange={(e) => setProfile({ ...profile, companyCode: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">NPWP</label>
              <Input
                placeholder="01.234.567.8-901.000"
                value={profile.npwp}
                onChange={(e) => setProfile({ ...profile, npwp: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">Telepon</label>
              <Input
                value={profile.phone}
                onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-ink">Alamat Lengkap</label>
              <Input
                value={profile.address}
                onChange={(e) => setProfile({ ...profile, address: e.target.value })}
              />
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="penomoran">
          <Card className="space-y-4 p-6">
            <p className="text-xs text-muted">
              Token tersedia: <code>{'{KODE}'}</code>, <code>{'{PERUSAHAAN}'}</code>,{' '}
              <code>{'{TAHUN}'}</code>, <code>{'{BULAN}'}</code>, <code>{'{URUT:4}'}</code>.
            </p>
            {sequences.map((seq, idx) => (
              <div key={seq.docType} className="grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-primary">
                    {seq.docType}
                  </label>
                  <Input
                    value={seq.prefix}
                    onChange={(e) => {
                      const next = [...sequences]
                      next[idx] = { ...seq, prefix: e.target.value }
                      setSequences(next)
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs text-muted">Format</label>
                  <Input
                    value={seq.format}
                    onChange={(e) => {
                      const next = [...sequences]
                      next[idx] = { ...seq, format: e.target.value }
                      setSequences(next)
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Reset</label>
                  <select
                    value={seq.resetPeriod}
                    onChange={(e) => {
                      const next = [...sequences]
                      next[idx] = {
                        ...seq,
                        resetPeriod: e.target.value as SequenceItem['resetPeriod'],
                      }
                      setSequences(next)
                    }}
                    className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
                  >
                    <option value="monthly">Bulanan</option>
                    <option value="yearly">Tahunan</option>
                    <option value="never">Tidak Reset</option>
                  </select>
                </div>
              </div>
            ))}
          </Card>
        </TabsContent>

        <TabsContent value="rab">
          <Card className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">
                Default Overhead (%)
              </label>
              <Input
                value={profile.rabConfig.defaultOverheadPercent}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    rabConfig: { ...profile.rabConfig, defaultOverheadPercent: e.target.value },
                  })
                }
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">
                Default Profit (%)
              </label>
              <Input
                value={profile.rabConfig.defaultProfitPercent}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    rabConfig: { ...profile.rabConfig, defaultProfitPercent: e.target.value },
                  })
                }
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">Default PPN (%)</label>
              <Input
                value={profile.rabConfig.defaultPpnPercent}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    rabConfig: { ...profile.rabConfig, defaultPpnPercent: e.target.value },
                  })
                }
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink">Pembulatan Total</label>
              <select
                value={profile.rabConfig.roundingMode}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    rabConfig: {
                      ...profile.rabConfig,
                      roundingMode: e.target.value as RabConfig['roundingMode'],
                    },
                  })
                }
                className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                <option value="none">Tanpa Pembulatan</option>
                <option value="hundred">Kelipatan 100</option>
                <option value="thousand">Kelipatan 1.000</option>
              </select>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="cetak">
          <Card className="space-y-4 p-6">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={profile.printConfig.preset === 'ringkas' ? 'default' : 'secondary'}
                onClick={() =>
                  setProfile({
                    ...profile,
                    printConfig: {
                      ...profile.printConfig,
                      preset: 'ringkas',
                      showAnalysisBreakdown: false,
                    },
                  })
                }
              >
                Preset: Standar Ringkas
              </Button>
              <Button
                type="button"
                size="sm"
                variant={profile.printConfig.preset === 'rinci' ? 'default' : 'secondary'}
                onClick={() =>
                  setProfile({
                    ...profile,
                    printConfig: {
                      ...profile.printConfig,
                      preset: 'rinci',
                      showAnalysisBreakdown: true,
                    },
                  })
                }
              >
                Preset: Rinci dengan Analisis
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-2">
              {(
                [
                  ['showLetterhead', 'Tampilkan Kop Surat Perusahaan'],
                  ['showCode', 'Tampilkan Kolom Kode'],
                  ['showUnit', 'Tampilkan Kolom Satuan'],
                  ['showVolume', 'Tampilkan Kolom Volume'],
                  ['showUnitPrice', 'Tampilkan Harga Satuan'],
                  ['showAnalysisBreakdown', 'Sertakan Rincian Koefisien AHSP'],
                  ['showTerbilang', 'Tampilkan Teks Terbilang'],
                  ['showPageNumbers', 'Tampilkan Nomor Halaman'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 py-1 text-sm text-ink">
                  <span>{label}</span>
                  <Switch
                    checked={profile.printConfig[key]}
                    onCheckedChange={(v) =>
                      setProfile({
                        ...profile,
                        printConfig: { ...profile.printConfig, [key]: v },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
