'use client'

import React, { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Construction,
  Fuel,
  Gauge,
  Plus,
  Receipt,
  RefreshCw,
  UserCheck,
  Wrench,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { FieldExecutivePanel } from '@/components/krevia/modules/FieldExecutivePanel'

export type EquipmentTabKey =
  | 'alat'
  | 'jam-operasi'
  | 'bbm'
  | 'operator'
  | 'maintenance'
  | 'biaya'

interface EquipmentItem {
  id: string
  kode: string
  nama: string
  kategori: string
  merek: string | null
  tipe: string | null
  kepemilikan: string
  tarifSewaJam: string
  tarifSewaHari: string
  hmSaatIni: string
  intervalServisHm: string
  hmServisTerakhir: string
  batasKonsumsiBbm: string
  lokasiProjectId: string | null
  projectName: string
  status: string
  serviceDue: {
    nextServiceHm: number
    remainingHm: number
    isDue: boolean
    isWarning: boolean
  }
}

interface OperatorItem {
  id: string
  kode: string
  nama: string
  nomorSio: string | null
  jenisAlatSio: string | null
  sioBerlakuSampai: string | null
  status: string
  equipmentName: string
}

interface OperationLogItem {
  id: string
  equipmentId: string
  equipmentName: string
  equipmentKode: string
  projectName: string
  operatorName: string
  tanggal: string
  hmAwal: string
  hmAkhir: string
  jamKerja: string
  jamStandby: string
  jamBreakdown: string
  pekerjaan: string
  anomaliHm: boolean
  status: string
}

interface FuelLogItem {
  id: string
  nomor: string
  equipmentName: string
  projectName: string
  tanggal: string
  liter: string
  hmSaatIsi: string
  konsumsiLiterPerHm: string
  isAnomali: boolean
  biayaBbm: string
}

interface MaintenanceItem {
  id: string
  nomor: string
  equipmentName: string
  projectName: string
  jenis: string
  tanggalLapor: string
  hmSaatServis: string
  deskripsi: string
  biayaJasa: string
  biayaSparepart: string
  totalBiaya: string
  status: string
}

interface PeriodicChargeItem {
  id: string
  nomor: string
  equipmentName: string
  equipmentKode: string
  projectName: string
  periodeMulai: string
  periodeSelesai: string
  totalJamKerja: string
  tarifJam: string
  totalBiaya: string
  status: string
}

interface VendorRentalItem {
  id: string
  nomor: string
  equipmentName: string
  vendorName: string
  projectName: string
  nomorKontrakSewa: string | null
  tarifSewa: string
  satuanSewa: string
  totalPemakaian: string
  totalTagihan: string
  status: string
}

interface LookupOption {
  id: string
  kode?: string
  nama: string
  baseUnit?: string
}

interface EquipmentResponse {
  equipments: EquipmentItem[]
  operators: OperatorItem[]
  operationLogs: OperationLogItem[]
  fuelLogs: FuelLogItem[]
  maintenances: MaintenanceItem[]
  projects: LookupOption[]
  vendors: LookupOption[]
  warehouses: LookupOption[]
  materials: LookupOption[]
  kpi: {
    totalAlat: number
    alatBeroperasi: number
    alatMaintenance: number
    totalJamKerjaBulanIni: number
    totalBbmBulanIni: number
    servisJatuhTempo: number
    anomaliCount: number
  }
}

function fmtDate(val: string | null | undefined): string {
  if (!val) return '-'
  const d = new Date(val)
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('id-ID')
}

function fmtRp(val: string | number): string {
  const n = typeof val === 'string' ? Number(val) : val
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0)
}

export function EquipmentHubView({
  defaultTab = 'alat',
}: {
  defaultTab?: EquipmentTabKey
}) {
  const [tab, setTab] = useState<EquipmentTabKey>(defaultTab)
  const [data, setData] = useState<EquipmentResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Form states
  const [eqForm, setEqForm] = useState({
    kode: '',
    nama: '',
    kategori: 'Excavator',
    merek: '',
    kepemilikan: 'milik_sendiri',
    tarifSewaJam: '350000',
    hmSaatIni: '0',
    intervalServisHm: '250',
    batasKonsumsiBbm: '18',
    lokasiProjectId: '',
  })

  const [opLogForm, setOpLogForm] = useState({
    equipmentId: '',
    projectId: '',
    operatorId: '',
    hmAwal: '',
    hmAkhir: '',
    jamStandby: '0',
    jamBreakdown: '0',
    pekerjaan: '',
  })

  const [fuelForm, setFuelForm] = useState({
    equipmentId: '',
    projectId: '',
    warehouseId: '',
    materialId: '',
    liter: '',
    hmSaatIsi: '',
    biayaBbm: '0',
  })

  const [operatorForm, setOperatorForm] = useState({
    kode: '',
    nama: '',
    nomorSio: '',
    jenisAlatSio: 'Excavator',
    sioBerlakuSampai: '',
    assignedEquipmentId: '',
  })

  const [woForm, setWoForm] = useState({
    equipmentId: '',
    projectId: '',
    jenis: 'preventive',
    deskripsi: '',
    warehouseId: '',
    sparePartMaterialId: '',
    sparePartQty: '0',
    biayaJasa: '0',
  })

  const [chargesData, setChargesData] = useState<{
    periodicCharges: PeriodicChargeItem[]
    vendorRentals: VendorRentalItem[]
  }>({ periodicCharges: [], vendorRentals: [] })

  const [chargeForm, setChargeForm] = useState({
    equipmentId: '',
    projectId: '',
    periodeMulai: new Date(new Date().getFullYear(), new Date().getMonth(), 1)
      .toISOString()
      .slice(0, 10),
    periodeSelesai: new Date().toISOString().slice(0, 10),
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [res, chRes] = await Promise.all([
        fetch('/api/tenant/equipment'),
        fetch('/api/tenant/equipment/charges'),
      ])
      if (!res.ok) throw new Error('Gagal memuat data alat berat.')
      const json: EquipmentResponse = await res.json()
      setData(json)
      if (chRes.ok) {
        const chJson = await chRes.json()
        setChargesData({
          periodicCharges: chJson.periodicCharges ?? [],
          vendorRentals: chJson.vendorRentals ?? [],
        })
      }
      if (json.equipments.length > 0 && !opLogForm.equipmentId) {
        const firstEq = json.equipments[0]
        setOpLogForm((p) => ({
          ...p,
          equipmentId: firstEq.id,
          projectId: firstEq.lokasiProjectId ?? json.projects[0]?.id ?? '',
          hmAwal: firstEq.hmSaatIni,
        }))
        setFuelForm((p) => ({
          ...p,
          equipmentId: firstEq.id,
          projectId: firstEq.lokasiProjectId ?? json.projects[0]?.id ?? '',
          hmSaatIsi: firstEq.hmSaatIni,
        }))
        setWoForm((p) => ({
          ...p,
          equipmentId: firstEq.id,
          projectId: firstEq.lokasiProjectId ?? json.projects[0]?.id ?? '',
        }))
        setChargeForm((p) => ({
          ...p,
          equipmentId: firstEq.id,
          projectId: firstEq.lokasiProjectId ?? json.projects[0]?.id ?? '',
        }))
      }
      if (json.projects.length > 0 && !eqForm.lokasiProjectId) {
        setEqForm((p) => ({ ...p, lokasiProjectId: json.projects[0].id }))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan.')
    } finally {
      setLoading(false)
    }
  }, [opLogForm.equipmentId, eqForm.lokasiProjectId])

  useEffect(() => {
    loadData()
  }, [loadData])

  const submitPost = async (payload: Record<string, unknown>, onSuccess?: () => void) => {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/tenant/equipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.message || 'Gagal menyimpan data.')
      onSuccess?.()
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data.')
    } finally {
      setSubmitting(false)
    }
  }

  const submitPatch = async (payload: Record<string, unknown>) => {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/tenant/equipment', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.message || 'Gagal memperbarui data.')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui data.')
    } finally {
      setSubmitting(false)
    }
  }

  const submitChargeAction = async (
    method: 'POST' | 'PATCH',
    payload: Record<string, unknown>
  ) => {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/tenant/equipment/charges', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.message || 'Gagal memproses biaya alat.')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses biaya alat.')
    } finally {
      setSubmitting(false)
    }
  }

  const tabs: { key: EquipmentTabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'alat', label: 'Master Alat & Lokasi', icon: <Construction className="h-4 w-4" /> },
    { key: 'jam-operasi', label: 'Jam Operasi (HM)', icon: <Gauge className="h-4 w-4" /> },
    { key: 'bbm', label: 'BBM & Efisiensi', icon: <Fuel className="h-4 w-4" /> },
    { key: 'operator', label: 'Operator & SIO', icon: <UserCheck className="h-4 w-4" /> },
    { key: 'maintenance', label: 'Maintenance & WO', icon: <Wrench className="h-4 w-4" /> },
    { key: 'biaya', label: 'Biaya & Sewa Internal', icon: <Receipt className="h-4 w-4" /> },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manajemen Alat Berat</h1>
          <p className="text-sm text-slate-600">
            Registrasi alat, penugasan proyek, catatan Hour Meter (HM), konsumsi BBM terhubung
            Inventory, SIO operator, dan maintenance.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Muat Ulang
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Total Alat / Beroperasi</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {data?.kpi.totalAlat ?? 0}{' '}
            <span className="text-sm font-medium text-emerald-700">
              ({data?.kpi.alatBeroperasi ?? 0} aktif)
            </span>
          </div>
        </Card>
        <Card className="border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Jam Kerja Bulan Ini</div>
          <div className="mt-1 text-2xl font-bold text-blue-900">
            {data?.kpi.totalJamKerjaBulanIni ?? 0} HM
          </div>
        </Card>
        <Card className="border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">BBM Bulan Ini</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {data?.kpi.totalBbmBulanIni ?? 0} L
          </div>
        </Card>
        <Card className="border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Servis Jatuh Tempo / Anomali</div>
          <div className="mt-1 text-2xl font-bold text-amber-700">
            {data?.kpi.servisJatuhTempo ?? 0} servis · {data?.kpi.anomaliCount ?? 0} anomali
          </div>
        </Card>
      </div>

      <FieldExecutivePanel />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
              tab === t.key
                ? 'bg-[#0F2744] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Master Alat */}
      {tab === 'alat' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200 p-4 lg:col-span-1">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Registrasi Alat Baru</h3>
            <div className="space-y-3">
              <input
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="Kode Alat (mis. EXC-01)"
                value={eqForm.kode}
                onChange={(e) => setEqForm({ ...eqForm, kode: e.target.value })}
              />
              <input
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="Nama Alat (mis. Excavator Komatsu PC200)"
                value={eqForm.nama}
                onChange={(e) => setEqForm({ ...eqForm, nama: e.target.value })}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Kategori"
                  value={eqForm.kategori}
                  onChange={(e) => setEqForm({ ...eqForm, kategori: e.target.value })}
                />
                <select
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                  value={eqForm.kepemilikan}
                  onChange={(e) => setEqForm({ ...eqForm, kepemilikan: e.target.value })}
                >
                  <option value="milik_sendiri">Milik Sendiri</option>
                  <option value="sewa_vendor">Sewa Vendor</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-500">HM Awal</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={eqForm.hmSaatIni}
                    onChange={(e) => setEqForm({ ...eqForm, hmSaatIni: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Interval Servis (HM)</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={eqForm.intervalServisHm}
                    onChange={(e) => setEqForm({ ...eqForm, intervalServisHm: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-500">Tarif Internal / Jam</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={eqForm.tarifSewaJam}
                    onChange={(e) => setEqForm({ ...eqForm, tarifSewaJam: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Batas BBM (L/HM)</label>
                  <input
                    type="number"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={eqForm.batasKonsumsiBbm}
                    onChange={(e) => setEqForm({ ...eqForm, batasKonsumsiBbm: e.target.value })}
                  />
                </div>
              </div>
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={eqForm.lokasiProjectId}
                onChange={(e) => setEqForm({ ...eqForm, lokasiProjectId: e.target.value })}
              >
                <option value="">-- Pool / Gudang --</option>
                {data?.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama}
                  </option>
                ))}
              </select>
              <Button
                className="w-full bg-[#0F2744] hover:bg-[#16365D]"
                disabled={submitting || !eqForm.kode || !eqForm.nama}
                onClick={() =>
                  submitPost(
                    {
                      actionType: 'create_equipment',
                      ...eqForm,
                      lokasiProjectId: eqForm.lokasiProjectId || null,
                    },
                    () => setEqForm((p) => ({ ...p, kode: '', nama: '' }))
                  )
                }
              >
                <Plus className="mr-2 h-4 w-4" />
                Simpan Alat Berat
              </Button>
            </div>
          </Card>

          <Card className="border-slate-200 p-4 lg:col-span-2">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Daftar Alat Berat ({data?.equipments.length ?? 0})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Kode / Nama</th>
                    <th className="py-2 pr-3">Lokasi Proyek</th>
                    <th className="py-2 pr-3">HM Saat Ini</th>
                    <th className="py-2 pr-3">Servis Berikut</th>
                    <th className="py-2 pr-3">Tarif/Jam</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.equipments.map((eq) => (
                    <tr key={eq.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900">
                          {eq.kode} — {eq.nama}
                        </div>
                        <div className="text-xs text-slate-500">
                          {eq.kategori} · {eq.kepemilikan === 'milik_sendiri' ? 'Milik' : 'Sewa'}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">{eq.projectName}</td>
                      <td className="py-2.5 pr-3 font-mono font-medium">{eq.hmSaatIni} HM</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                            eq.serviceDue.isDue
                              ? 'bg-red-100 text-red-700'
                              : eq.serviceDue.isWarning
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {eq.serviceDue.nextServiceHm} HM (sisa {eq.serviceDue.remainingHm})
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">{fmtRp(eq.tarifSewaJam)}</td>
                      <td className="py-2.5">
                        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                          {eq.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {(!data || data.equipments.length === 0) && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        Belum ada alat berat terdaftar.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 2: Jam Operasi */}
      {tab === 'jam-operasi' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200 p-4 lg:col-span-1">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Catat Jam Operasi (HM)</h3>
            <div className="space-y-3">
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={opLogForm.equipmentId}
                onChange={(e) => {
                  const chosen = data?.equipments.find((x) => x.id === e.target.value)
                  setOpLogForm({
                    ...opLogForm,
                    equipmentId: e.target.value,
                    hmAwal: chosen?.hmSaatIni ?? '0',
                    projectId: chosen?.lokasiProjectId ?? opLogForm.projectId,
                  })
                }}
              >
                <option value="">-- Pilih Alat --</option>
                {data?.equipments.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.kode} - {eq.nama} (HM {eq.hmSaatIni})
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={opLogForm.projectId}
                onChange={(e) => setOpLogForm({ ...opLogForm, projectId: e.target.value })}
              >
                <option value="">-- Pilih Proyek --</option>
                {data?.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama}
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={opLogForm.operatorId}
                onChange={(e) => setOpLogForm({ ...opLogForm, operatorId: e.target.value })}
              >
                <option value="">-- Operator (Opsional) --</option>
                {data?.operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nama} ({o.nomorSio || 'Tanpa SIO'})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-500">HM Awal</label>
                  <input
                    type="number"
                    step="0.1"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={opLogForm.hmAwal}
                    onChange={(e) => setOpLogForm({ ...opLogForm, hmAwal: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">HM Akhir</label>
                  <input
                    type="number"
                    step="0.1"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={opLogForm.hmAkhir}
                    onChange={(e) => setOpLogForm({ ...opLogForm, hmAkhir: e.target.value })}
                  />
                </div>
              </div>
              <input
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="Pekerjaan (mis. Galian pondasi zona B)"
                value={opLogForm.pekerjaan}
                onChange={(e) => setOpLogForm({ ...opLogForm, pekerjaan: e.target.value })}
              />
              <Button
                className="w-full bg-[#0F2744] hover:bg-[#16365D]"
                disabled={
                  submitting ||
                  !opLogForm.equipmentId ||
                  !opLogForm.projectId ||
                  !opLogForm.hmAkhir ||
                  !opLogForm.pekerjaan
                }
                onClick={() =>
                  submitPost(
                    {
                      actionType: 'log_operation',
                      ...opLogForm,
                      operatorId: opLogForm.operatorId || null,
                    },
                    () => setOpLogForm((p) => ({ ...p, hmAkhir: '', pekerjaan: '' }))
                  )
                }
              >
                Simpan Jam Operasi
              </Button>
            </div>
          </Card>

          <Card className="border-slate-200 p-4 lg:col-span-2">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Riwayat Jam Operasi</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Tanggal & Alat</th>
                    <th className="py-2 pr-3">HM Awal - Akhir</th>
                    <th className="py-2 pr-3">Jam Kerja</th>
                    <th className="py-2 pr-3">Pekerjaan</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.operationLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">
                          {l.equipmentKode} · {l.projectName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {fmtDate(l.tanggal)} · {l.operatorName}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">
                        {l.hmAwal} → {l.hmAkhir}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">
                        {l.jamKerja} HM
                        {l.anomaliHm && (
                          <span className="ml-1 inline-flex items-center text-xs text-amber-700">
                            <AlertTriangle className="mr-0.5 h-3 w-3" /> Anomali
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">{l.pekerjaan}</td>
                      <td className="py-2.5">
                        {l.status === 'dicatat' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={submitting}
                            onClick={() =>
                              submitPatch({ actionType: 'verify_operation_log', id: l.id })
                            }
                          >
                            Verifikasi
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> {l.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 3: BBM */}
      {tab === 'bbm' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200 p-4 lg:col-span-1">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Catat Pengisian BBM</h3>
            <div className="space-y-3">
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={fuelForm.equipmentId}
                onChange={(e) => setFuelForm({ ...fuelForm, equipmentId: e.target.value })}
              >
                <option value="">-- Pilih Alat --</option>
                {data?.equipments.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.kode} - {eq.nama}
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={fuelForm.projectId}
                onChange={(e) => setFuelForm({ ...fuelForm, projectId: e.target.value })}
              >
                <option value="">-- Pilih Proyek --</option>
                {data?.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-500">Gudang BBM (Opsional)</label>
                  <select
                    className="w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
                    value={fuelForm.warehouseId}
                    onChange={(e) => setFuelForm({ ...fuelForm, warehouseId: e.target.value })}
                  >
                    <option value="">Tanpa potong stok</option>
                    {data?.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.nama}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-500">Material BBM</label>
                  <select
                    className="w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
                    value={fuelForm.materialId}
                    onChange={(e) => setFuelForm({ ...fuelForm, materialId: e.target.value })}
                  >
                    <option value="">-- Material --</option>
                    {data?.materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nama} ({m.baseUnit})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-500">Jumlah (Liter)</label>
                  <input
                    type="number"
                    step="0.1"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={fuelForm.liter}
                    onChange={(e) => setFuelForm({ ...fuelForm, liter: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">HM Saat Isi</label>
                  <input
                    type="number"
                    step="0.1"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={fuelForm.hmSaatIsi}
                    onChange={(e) => setFuelForm({ ...fuelForm, hmSaatIsi: e.target.value })}
                  />
                </div>
              </div>
              <Button
                className="w-full bg-[#0F2744] hover:bg-[#16365D]"
                disabled={submitting || !fuelForm.equipmentId || !fuelForm.projectId || !fuelForm.liter}
                onClick={() =>
                  submitPost(
                    {
                      actionType: 'log_fuel',
                      ...fuelForm,
                      warehouseId: fuelForm.warehouseId || null,
                      materialId: fuelForm.materialId || null,
                    },
                    () => setFuelForm((p) => ({ ...p, liter: '' }))
                  )
                }
              >
                Simpan Log BBM
              </Button>
            </div>
          </Card>

          <Card className="border-slate-200 p-4 lg:col-span-2">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Log Pengisian BBM</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Nomor & Alat</th>
                    <th className="py-2 pr-3">Liter</th>
                    <th className="py-2 pr-3">HM Isi</th>
                    <th className="py-2 pr-3">Efisiensi</th>
                    <th className="py-2">Biaya</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.fuelLogs.map((f) => (
                    <tr key={f.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">
                          {f.nomor} — {f.equipmentName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {fmtDate(f.tanggal)} · {f.projectName}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{f.liter} L</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{f.hmSaatIsi} HM</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            f.isAnomali ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {f.konsumsiLiterPerHm} L/HM {f.isAnomali ? '(Boros!)' : ''}
                        </span>
                      </td>
                      <td className="py-2.5">{fmtRp(f.biayaBbm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 4: Operator */}
      {tab === 'operator' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200 p-4 lg:col-span-1">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Tambah Operator & SIO</h3>
            <div className="space-y-3">
              <input
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="Kode Operator (mis. OPR-01)"
                value={operatorForm.kode}
                onChange={(e) => setOperatorForm({ ...operatorForm, kode: e.target.value })}
              />
              <input
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="Nama Lengkap Operator"
                value={operatorForm.nama}
                onChange={(e) => setOperatorForm({ ...operatorForm, nama: e.target.value })}
              />
              <input
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="Nomor SIO Kemnaker"
                value={operatorForm.nomorSio}
                onChange={(e) => setOperatorForm({ ...operatorForm, nomorSio: e.target.value })}
              />
              <div>
                <label className="text-xs text-slate-500">Masa Berlaku SIO</label>
                <input
                  type="date"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  value={operatorForm.sioBerlakuSampai}
                  onChange={(e) =>
                    setOperatorForm({ ...operatorForm, sioBerlakuSampai: e.target.value })
                  }
                />
              </div>
              <Button
                className="w-full bg-[#0F2744] hover:bg-[#16365D]"
                disabled={submitting || !operatorForm.kode || !operatorForm.nama}
                onClick={() =>
                  submitPost(
                    {
                      actionType: 'create_operator',
                      ...operatorForm,
                      assignedEquipmentId: operatorForm.assignedEquipmentId || null,
                    },
                    () => setOperatorForm((p) => ({ ...p, kode: '', nama: '', nomorSio: '' }))
                  )
                }
              >
                Simpan Operator
              </Button>
            </div>
          </Card>

          <Card className="border-slate-200 p-4 lg:col-span-2">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Daftar Operator Alat Berat</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Kode & Nama</th>
                    <th className="py-2 pr-3">Nomor SIO</th>
                    <th className="py-2 pr-3">Berlaku Sampai</th>
                    <th className="py-2">Alat Ditugaskan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.operators.map((op) => (
                    <tr key={op.id}>
                      <td className="py-2.5 pr-3 font-medium">
                        {op.kode} — {op.nama}
                      </td>
                      <td className="py-2.5 pr-3">{op.nomorSio || '-'}</td>
                      <td className="py-2.5 pr-3">{fmtDate(op.sioBerlakuSampai)}</td>
                      <td className="py-2.5">{op.equipmentName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 5: Maintenance */}
      {tab === 'maintenance' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200 p-4 lg:col-span-1">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Buat Work Order Maintenance</h3>
            <div className="space-y-3">
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={woForm.equipmentId}
                onChange={(e) => setWoForm({ ...woForm, equipmentId: e.target.value })}
              >
                <option value="">-- Pilih Alat --</option>
                {data?.equipments.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.kode} - {eq.nama}
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={woForm.jenis}
                onChange={(e) => setWoForm({ ...woForm, jenis: e.target.value })}
              >
                <option value="preventive">Preventive (Servis Berkala)</option>
                <option value="corrective">Corrective</option>
                <option value="breakdown">Breakdown (Kerusakan)</option>
              </select>
              <textarea
                rows={2}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="Deskripsi perbaikan / penggantian oli & filter"
                value={woForm.deskripsi}
                onChange={(e) => setWoForm({ ...woForm, deskripsi: e.target.value })}
              />
              <div>
                <label className="text-xs text-slate-500">Biaya Jasa (Rp)</label>
                <input
                  type="number"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  value={woForm.biayaJasa}
                  onChange={(e) => setWoForm({ ...woForm, biayaJasa: e.target.value })}
                />
              </div>
              <Button
                className="w-full bg-[#0F2744] hover:bg-[#16365D]"
                disabled={submitting || !woForm.equipmentId || !woForm.deskripsi}
                onClick={() =>
                  submitPost(
                    {
                      actionType: 'create_maintenance',
                      ...woForm,
                      projectId: woForm.projectId || null,
                      warehouseId: woForm.warehouseId || null,
                      sparePartMaterialId: woForm.sparePartMaterialId || null,
                    },
                    () => setWoForm((p) => ({ ...p, deskripsi: '', biayaJasa: '0' }))
                  )
                }
              >
                Buat Work Order
              </Button>
            </div>
          </Card>

          <Card className="border-slate-200 p-4 lg:col-span-2">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Daftar Work Order Maintenance</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Nomor & Alat</th>
                    <th className="py-2 pr-3">Jenis</th>
                    <th className="py-2 pr-3">Deskripsi</th>
                    <th className="py-2 pr-3">Total Biaya</th>
                    <th className="py-2">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.maintenances.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">
                          {m.nomor} — {m.equipmentName}
                        </div>
                        <div className="text-xs text-slate-500">{fmtDate(m.tanggalLapor)}</div>
                      </td>
                      <td className="py-2.5 pr-3 capitalize">{m.jenis}</td>
                      <td className="py-2.5 pr-3 text-slate-700">{m.deskripsi}</td>
                      <td className="py-2.5 pr-3 font-medium">{fmtRp(m.totalBiaya)}</td>
                      <td className="py-2.5">
                        {m.status !== 'selesai' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={submitting}
                            onClick={() =>
                              submitPatch({ actionType: 'complete_maintenance', id: m.id })
                            }
                          >
                            Selesaikan WO
                          </Button>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-700">Selesai</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 6: Biaya & Sewa Internal */}
      {tab === 'biaya' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200 p-4 lg:col-span-1">
            <h3 className="mb-3 text-base font-semibold text-slate-900">
              Buat Pembebanan Alat Periodik
            </h3>
            <p className="mb-3 text-xs text-slate-500">
              Menghitung total jam operasi alat yang belum dibebankan x tarif internal alat (perlu
              divalidasi akuntan untuk pemetaan akun biaya & alokasi alat).
            </p>
            <div className="space-y-3">
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={chargeForm.equipmentId}
                onChange={(e) => setChargeForm({ ...chargeForm, equipmentId: e.target.value })}
              >
                <option value="">-- Pilih Alat --</option>
                {data?.equipments.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.kode} - {eq.nama} ({fmtRp(eq.tarifSewaJam)}/HM)
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={chargeForm.projectId}
                onChange={(e) => setChargeForm({ ...chargeForm, projectId: e.target.value })}
              >
                <option value="">-- Pilih Proyek --</option>
                {data?.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-500">Periode Mulai</label>
                  <input
                    type="date"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={chargeForm.periodeMulai}
                    onChange={(e) =>
                      setChargeForm({ ...chargeForm, periodeMulai: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Periode Selesai</label>
                  <input
                    type="date"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    value={chargeForm.periodeSelesai}
                    onChange={(e) =>
                      setChargeForm({ ...chargeForm, periodeSelesai: e.target.value })
                    }
                  />
                </div>
              </div>
              <Button
                className="w-full bg-[#0F2744] hover:bg-[#16365D]"
                disabled={submitting || !chargeForm.equipmentId || !chargeForm.projectId}
                onClick={() =>
                  submitChargeAction('POST', {
                    actionType: 'create_periodic_charge',
                    ...chargeForm,
                  })
                }
              >
                Hitung & Buat Pembebanan
              </Button>
            </div>
          </Card>

          <Card className="border-slate-200 p-4 lg:col-span-2">
            <h3 className="mb-3 text-base font-semibold text-slate-900">
              Daftar Pembebanan Biaya Alat & Sewa Vendor
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Nomor & Alat</th>
                    <th className="py-2 pr-3">Proyek</th>
                    <th className="py-2 pr-3">Jam x Tarif</th>
                    <th className="py-2 pr-3">Total Biaya</th>
                    <th className="py-2">Status & Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {chargesData.periodicCharges.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">
                          {c.nomor} — {c.equipmentKode}
                        </div>
                        <div className="text-xs text-slate-500">
                          {fmtDate(c.periodeMulai)} s/d {fmtDate(c.periodeSelesai)}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">{c.projectName}</td>
                      <td className="py-2.5 pr-3 text-xs">
                        {c.totalJamKerja} HM x {fmtRp(c.tarifJam)}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{fmtRp(c.totalBiaya)}</td>
                      <td className="py-2.5 space-x-1">
                        {c.status === 'draft' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={submitting}
                            onClick={() =>
                              submitChargeAction('PATCH', {
                                actionType: 'submit_charge',
                                id: c.id,
                              })
                            }
                          >
                            Ajukan
                          </Button>
                        )}
                        {(c.status === 'diajukan' || c.status === 'disetujui') && (
                          <Button
                            size="sm"
                            className="bg-[#0F2744] hover:bg-[#16365D]"
                            disabled={submitting}
                            onClick={() =>
                              submitChargeAction('PATCH', {
                                actionType: 'approve_charge',
                                id: c.id,
                                decision: 'setuju',
                              })
                            }
                          >
                            Setujui & Posting
                          </Button>
                        )}
                        {c.status === 'posted' && (
                          <span className="text-xs font-semibold text-emerald-700">Posted</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {chargesData.periodicCharges.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        Belum ada pembebanan alat periodik.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
