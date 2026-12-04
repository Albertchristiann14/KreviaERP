'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  FileDown,
  FileSpreadsheet,
  Lock,
  Plus,
  Settings2,
  Trash2,
  Warehouse,
} from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { SimpleChart } from '@/components/krevia/SimpleChart'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah, formatTanggal } from '@/lib/format'
import { InventoryTransactionsSection } from './InventoryTransactionsSection'
import { WarningsSection } from './WarningsSection'

interface BalanceRow {
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  materialId: string
  materialCode: string
  materialName: string
  baseUnit: string
  conversionUnit: string | null
  conversionFactor: string
  qty: string
  value: string
  avgCost: string
  minStock: string
  isLowStock: boolean
}

interface MovementRow {
  id: string
  warehouseName: string
  materialCode: string
  materialName: string
  baseUnit: string
  movementType: string
  refDocNumber: string
  qtyInput: string
  unitInput: string
  qtyBase: string
  unitCost: string
  totalCost: string
  balanceQtyAfter: string
  balanceValueAfter: string
  catatan: string | null
  createdAt: string
}

interface WarehouseRow {
  id: string
  kode: string
  nama: string
  tipe: 'pusat' | 'proyek'
  projectId: string | null
  alamat: string | null
  rakBin: string | null
}

interface MaterialOption {
  id: string
  kode: string
  nama: string
  baseUnit: string
  conversionUnit: string | null
  conversionFactor: string
  refPrice: string
  isStockItem: boolean
}

interface ProjectOption {
  id: string
  kode: string
  nama: string
}

export function InventoryHubView({
  defaultTab = 'saldo',
}: {
  defaultTab?: 'saldo' | 'kartu' | 'gudang' | 'grn' | 'retur' | 'pemakaian' | 'transfer' | 'opname'
}) {
  const [loading, setLoading] = useState(true)
  const [valuation, setValuation] = useState<{ method: 'average' | 'fifo'; isLocked: boolean }>({
    method: 'average',
    isLocked: false,
  })
  const [kpis, setKpis] = useState({
    totalSku: 0,
    totalInventoryValue: 0,
    lowStockCount: 0,
    totalMovements: 0,
  })
  const [chartData, setChartData] = useState<Array<{ name: string; nilai: number }>>([])
  const [balances, setBalances] = useState<BalanceRow[]>([])
  const [movements, setMovements] = useState<MovementRow[]>([])
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([])
  const [materials, setMaterials] = useState<MaterialOption[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])

  const [filterWh, setFilterWh] = useState('')
  const [filterMat, setFilterMat] = useState('')
  const [filterFrom, setFilterFrom] = useState('')
  const [filterTo, setFilterTo] = useState('')

  const [obOpen, setObOpen] = useState(false)
  const [obWh, setObWh] = useState('')
  const [obMat, setObMat] = useState('')
  const [obQty, setObQty] = useState('')
  const [obUnit, setObUnit] = useState('')
  const [obCost, setObCost] = useState('')
  const [obNote, setObNote] = useState('')

  const [whOpen, setWhOpen] = useState(false)
  const [whNama, setWhNama] = useState('')
  const [whTipe, setWhTipe] = useState<'pusat' | 'proyek'>('pusat')
  const [whProjectId, setWhProjectId] = useState('')
  const [whAlamat, setWhAlamat] = useState('')
  const [whRak, setWhRak] = useState('')

  const [valOpen, setValOpen] = useState(false)
  const [valMethod, setValMethod] = useState<'average' | 'fifo'>('average')
  const [valReason, setValReason] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    const params = new URLSearchParams()
    if (filterWh) params.set('warehouseId', filterWh)
    if (filterMat) params.set('materialId', filterMat)
    if (filterFrom) params.set('from', filterFrom)
    if (filterTo) params.set('to', filterTo)

    const [stockRes, whRes] = await Promise.all([
      fetch(`/api/tenant/inventory/stock?${params.toString()}`),
      fetch('/api/tenant/inventory/warehouses'),
    ])

    if (stockRes.ok) {
      const json = await stockRes.json()
      setValuation(json.valuation ?? { method: 'average', isLocked: false })
      setValMethod(json.valuation?.method ?? 'average')
      setKpis(
        json.kpis ?? { totalSku: 0, totalInventoryValue: 0, lowStockCount: 0, totalMovements: 0 }
      )
      setChartData(json.valueByWarehouse ?? [])
      setBalances(json.balances ?? [])
      setMovements(json.movements ?? [])
      setMaterials(json.materials ?? [])
    }
    if (whRes.ok) {
      const whJson = await whRes.json()
      setWarehouses(whJson.items ?? [])
      setProjects(whJson.projects ?? [])
    }
    setLoading(false)
  }, [filterWh, filterMat, filterFrom, filterTo])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const selectedMat = materials.find((m) => m.id === obMat)

  async function handleSaveOpeningBalance(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/inventory/opening-balance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        warehouseId: obWh,
        materialId: obMat,
        qtyInput: Number(obQty),
        unitInput: obUnit || selectedMat?.baseUnit,
        unitCost: Number(obCost),
        catatan: obNote || null,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan saldo awal.')
      return
    }
    toast.success(`Saldo awal tercatat (${json.docNumber}).`)
    setObOpen(false)
    setObQty('')
    setObCost('')
    setObNote('')
    await loadData()
  }

  async function handleCreateWarehouse(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/inventory/warehouses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: whNama,
        tipe: whTipe,
        projectId: whTipe === 'proyek' ? whProjectId || null : null,
        alamat: whAlamat || null,
        rakBin: whRak || null,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat gudang.')
      return
    }
    toast.success('Gudang berhasil ditambahkan.')
    setWhOpen(false)
    setWhNama('')
    setWhAlamat('')
    setWhRak('')
    await loadData()
  }

  async function handleDeleteWarehouse(id: string) {
    const res = await fetch(`/api/tenant/inventory/warehouses?id=${id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Gudang dinonaktifkan.')
      await loadData()
    }
  }

  async function handleSaveValuation(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/inventory/valuation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: valMethod, reason: valReason || undefined }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal mengubah metode valuasi.')
      return
    }
    toast.success(`Metode valuasi diset ke ${valMethod.toUpperCase()}.`)
    setValOpen(false)
    setValReason('')
    await loadData()
  }

  const exportQuery = new URLSearchParams()
  if (filterWh) exportQuery.set('warehouseId', filterWh)
  if (filterMat) exportQuery.set('materialId', filterMat)
  if (filterFrom) exportQuery.set('from', filterFrom)
  if (filterTo) exportQuery.set('to', filterTo)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
            Inventory &amp; Kartu Stok
          </h1>
          <p className="mt-1 text-sm text-muted">
            Saldo stok berbasis ledger immutable, dual satuan, valuasi {valuation.method.toUpperCase()},
            dan kontrol gudang.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setValOpen(true)}>
            {valuation.isLocked && <Lock className="h-3.5 w-3.5 text-amber-600" />}
            <Settings2 className="h-4 w-4" />
            Valuasi: {valuation.method.toUpperCase()}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWhOpen(true)}>
            <Warehouse className="h-4 w-4" />
            Tambah Gudang
          </Button>
          <Button size="sm" onClick={() => setObOpen(true)}>
            <Plus className="h-4 w-4" />
            Saldo Awal Stok
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="SKU Material Stok" value={kpis.totalSku} iconName="Package" />
        <KpiCard
          label="Nilai Persediaan"
          value={kpis.totalInventoryValue}
          prefix="Rp"
          iconName="Wallet"
        />
        <KpiCard label="Stok Menipis" value={kpis.lowStockCount} iconName="AlertTriangle" />
        <KpiCard label="Total Mutasi Ledger" value={kpis.totalMovements} iconName="History" />
      </div>

      {chartData.length > 0 && (
        <SimpleChart
          title="Nilai Persediaan per Gudang"
          type="bar"
          unit="currency"
          axisKey="name"
          data={chartData}
          series={[{ key: 'nilai', label: 'Nilai Stok (Rp)', color: '#0B1F4B' }]}
        />
      )}

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
            value={filterWh}
            onChange={(e) => setFilterWh(e.target.value)}
          >
            <option value="">Semua Gudang</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.kode} — {w.nama}
              </option>
            ))}
          </select>
          <select
            className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
            value={filterMat}
            onChange={(e) => setFilterMat(e.target.value)}
          >
            <option value="">Semua Material</option>
            {materials
              .filter((m) => m.isStockItem)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.kode} — {m.nama}
                </option>
              ))}
          </select>
          <Input
            type="date"
            className="w-40"
            value={filterFrom}
            onChange={(e) => setFilterFrom(e.target.value)}
            title="Dari tanggal"
          />
          <Input
            type="date"
            className="w-40"
            value={filterTo}
            onChange={(e) => setFilterTo(e.target.value)}
            title="Sampai tanggal"
          />
          <div className="ml-auto flex gap-2">
            <a
              href={`/api/tenant/inventory/stock?${exportQuery.toString()}&format=xlsx`}
              target="_blank"
              rel="noreferrer"
            >
              <Button variant="outline" size="sm">
                <FileSpreadsheet className="h-4 w-4" />
                Excel
              </Button>
            </a>
            <a
              href={`/api/tenant/inventory/stock?${exportQuery.toString()}&format=pdf`}
              target="_blank"
              rel="noreferrer"
            >
              <Button variant="outline" size="sm">
                <FileDown className="h-4 w-4" />
                Cetak Kartu Stok
              </Button>
            </a>
          </div>
        </div>

        <Tabs defaultValue={defaultTab}>
          <TabsList>
            <TabsTrigger value="saldo">Saldo Stok ({balances.length})</TabsTrigger>
            <TabsTrigger value="kartu">Kartu Stok ({movements.length})</TabsTrigger>
            <TabsTrigger value="grn">Penerimaan (GRN)</TabsTrigger>
            <TabsTrigger value="pemakaian">Pemakaian</TabsTrigger>
            <TabsTrigger value="transfer">Transfer</TabsTrigger>
            <TabsTrigger value="retur">Retur Vendor</TabsTrigger>
            <TabsTrigger value="opname">Stock Opname</TabsTrigger>
            <TabsTrigger value="gudang">Gudang ({warehouses.length})</TabsTrigger>
            <TabsTrigger value="warnings">Peringatan</TabsTrigger>
          </TabsList>

          <TabsContent value="saldo" className="pt-3">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted">
                    <th className="py-2 pr-3">Gudang</th>
                    <th className="py-2 pr-3">Material</th>
                    <th className="py-2 pr-3 text-right">Saldo</th>
                    <th className="py-2 pr-3 text-right">Harga Rata-rata</th>
                    <th className="py-2 pr-3 text-right">Nilai Stok</th>
                    <th className="py-2 pr-3">Status Minimum</th>
                    <th className="py-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted">
                        Memuat saldo persediaan…
                      </td>
                    </tr>
                  ) : balances.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-muted">
                        Belum ada mutasi stok. Mulai dengan menambahkan Gudang dan Saldo Awal Stok.
                      </td>
                    </tr>
                  ) : (
                    balances.map((b) => (
                      <tr key={`${b.warehouseId}-${b.materialId}`}>
                        <td className="py-2.5 pr-3 text-xs text-muted">
                          <span className="font-mono font-semibold text-ink">{b.warehouseCode}</span>{' '}
                          {b.warehouseName}
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-ink">
                          <span className="font-mono text-xs text-accent">{b.materialCode}</span>{' '}
                          {b.materialName}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-semibold text-ink">
                          {Number(b.qty).toLocaleString('id-ID')} {b.baseUnit}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-muted">
                          {formatRupiah(Number(b.avgCost))}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold text-ink">
                          {formatRupiah(Number(b.value))}
                        </td>
                        <td className="py-2.5 pr-3">
                          {b.isLowStock ? (
                            <Badge variant="danger">
                              <AlertTriangle className="mr-1 h-3 w-3" />
                              Menipis (Min {Number(b.minStock)})
                            </Badge>
                          ) : (
                            <Badge variant="success">Aman</Badge>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          {b.isLowStock && (
                            <Link href="/module/purchase-procurement">
                              <Button size="sm" variant="outline">
                                Buat MR/PR
                              </Button>
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="kartu" className="pt-3">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border uppercase text-muted">
                    <th className="py-2 pr-3">Tanggal</th>
                    <th className="py-2 pr-3">Gudang</th>
                    <th className="py-2 pr-3">Material</th>
                    <th className="py-2 pr-3">Tipe</th>
                    <th className="py-2 pr-3">Referensi</th>
                    <th className="py-2 pr-3 text-right">Qty Dasar</th>
                    <th className="py-2 pr-3 text-right">Total Nilai</th>
                    <th className="py-2 pr-3 text-right">Saldo Akhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2 pr-3 text-muted">{formatTanggal(m.createdAt)}</td>
                      <td className="py-2 pr-3 text-ink">{m.warehouseName}</td>
                      <td className="py-2 pr-3 font-medium text-ink">
                        {m.materialCode} — {m.materialName}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge>{m.movementType}</Badge>
                      </td>
                      <td className="py-2 pr-3 font-mono text-accent">{m.refDocNumber}</td>
                      <td
                        className={`py-2 pr-3 text-right font-mono font-semibold ${
                          Number(m.qtyBase) >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {Number(m.qtyBase) >= 0 ? '+' : ''}
                        {Number(m.qtyBase).toLocaleString('id-ID')} {m.baseUnit}
                      </td>
                      <td className="py-2 pr-3 text-right text-ink">
                        {formatRupiah(Number(m.totalCost))}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold text-ink">
                        {Number(m.balanceQtyAfter).toLocaleString('id-ID')} {m.baseUnit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="gudang" className="pt-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {warehouses.map((w) => (
                <Card key={w.id} className="flex items-start justify-between p-4">
                  <div>
                    <p className="font-mono text-xs font-semibold text-accent">{w.kode}</p>
                    <p className="font-semibold text-ink">{w.nama}</p>
                    <p className="mt-1 text-xs text-muted">
                      Tipe: {w.tipe.toUpperCase()} {w.rakBin ? `· Rak: ${w.rakBin}` : ''}
                    </p>
                    {w.alamat && <p className="mt-0.5 text-xs text-muted">{w.alamat}</p>}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeleteWarehouse(w.id)}
                  >
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </Card>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="grn" className="pt-3">
            <InventoryTransactionsSection mode="grn" warehouses={warehouses} materials={materials} onPosted={loadData} />
          </TabsContent>
          <TabsContent value="pemakaian" className="pt-3">
            <InventoryTransactionsSection mode="pemakaian" warehouses={warehouses} materials={materials} onPosted={loadData} />
          </TabsContent>
          <TabsContent value="transfer" className="pt-3">
            <InventoryTransactionsSection mode="transfer" warehouses={warehouses} materials={materials} onPosted={loadData} />
          </TabsContent>
          <TabsContent value="retur" className="pt-3">
            <InventoryTransactionsSection mode="retur" warehouses={warehouses} materials={materials} onPosted={loadData} />
          </TabsContent>
          <TabsContent value="opname" className="pt-3">
            <InventoryTransactionsSection mode="opname" warehouses={warehouses} materials={materials} onPosted={loadData} />
          </TabsContent>
          <TabsContent value="warnings" className="pt-3">
            <WarningsSection />
          </TabsContent>
        </Tabs>
      </Card>

      <Dialog open={obOpen} onOpenChange={setObOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Input Saldo Awal Stok</DialogTitle>
            <DialogDescription>
              Mencatat mutasi saldo awal ke ledger immutable stock_movements.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveOpeningBalance} className="space-y-3">
            <select
              className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
              value={obWh}
              onChange={(e) => setObWh(e.target.value)}
              required
            >
              <option value="">Pilih Gudang…</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.kode} — {w.nama}
                </option>
              ))}
            </select>
            <select
              className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
              value={obMat}
              onChange={(e) => {
                setObMat(e.target.value)
                const found = materials.find((m) => m.id === e.target.value)
                if (found) {
                  setObUnit(found.baseUnit)
                  setObCost(found.refPrice)
                }
              }}
              required
            >
              <option value="">Pilih Material…</option>
              {materials
                .filter((m) => m.isStockItem)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.kode} — {m.nama} ({m.baseUnit})
                  </option>
                ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <Input
                type="number"
                step="0.0001"
                placeholder="Kuantitas"
                value={obQty}
                onChange={(e) => setObQty(e.target.value)}
                required
              />
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={obUnit}
                onChange={(e) => setObUnit(e.target.value)}
              >
                {selectedMat && (
                  <>
                    <option value={selectedMat.baseUnit}>{selectedMat.baseUnit} (Dasar)</option>
                    {selectedMat.conversionUnit && (
                      <option value={selectedMat.conversionUnit}>
                        {selectedMat.conversionUnit} (1 = {Number(selectedMat.conversionFactor)}{' '}
                        {selectedMat.baseUnit})
                      </option>
                    )}
                  </>
                )}
              </select>
            </div>
            <Input
              type="number"
              step="0.01"
              placeholder="Harga Satuan per Unit Input (Rp)"
              value={obCost}
              onChange={(e) => setObCost(e.target.value)}
              required
            />
            <Input
              placeholder="Catatan (opsional)"
              value={obNote}
              onChange={(e) => setObNote(e.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setObOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Posting Saldo Awal</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={whOpen} onOpenChange={setWhOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Gudang</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateWarehouse} className="space-y-3">
            <Input
              placeholder="Nama Gudang *"
              value={whNama}
              onChange={(e) => setWhNama(e.target.value)}
              required
            />
            <select
              className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
              value={whTipe}
              onChange={(e) => setWhTipe(e.target.value as 'pusat' | 'proyek')}
            >
              <option value="pusat">Gudang Pusat</option>
              <option value="proyek">Gudang Proyek</option>
            </select>
            {whTipe === 'proyek' && (
              <select
                className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={whProjectId}
                onChange={(e) => setWhProjectId(e.target.value)}
              >
                <option value="">Pilih Proyek…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
            )}
            <Input
              placeholder="Rak / Bin (opsional)"
              value={whRak}
              onChange={(e) => setWhRak(e.target.value)}
            />
            <Input
              placeholder="Alamat Gudang"
              value={whAlamat}
              onChange={(e) => setWhAlamat(e.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setWhOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan Gudang</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={valOpen} onOpenChange={setValOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Metode Valuasi Persediaan</DialogTitle>
            <DialogDescription>
              {valuation.isLocked
                ? 'Metode sudah terkunci karena transaksi stok telah berjalan. Perubahan hanya oleh Super Admin dengan alasan wajib.'
                : 'Pilih metode valuasi sebelum transaksi stok pertama dicatat.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveValuation} className="space-y-3">
            <select
              className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
              value={valMethod}
              onChange={(e) => setValMethod(e.target.value as 'average' | 'fifo')}
            >
              <option value="average">Average Cost (Rata-rata Tertimbang)</option>
              <option value="fifo">FIFO (First-In, First-Out)</option>
            </select>
            {valuation.isLocked && (
              <Input
                placeholder="Alasan perubahan metode valuasi (wajib)…"
                value={valReason}
                onChange={(e) => setValReason(e.target.value)}
                required
              />
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setValOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan Valuasi</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
