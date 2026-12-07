import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  equipmentAssignments,
  equipmentFuelLogs,
  equipmentMaintenances,
  equipmentOperationLogs,
  equipmentOperators,
  heavyEquipments,
  masterMaterials,
  masterVendors,
  materialIssueItems,
  materialIssues,
  projects,
  tenantProfiles,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { emitAccountingOutbox, recordProjectCostEntry } from '@/lib/cost-ledger'
import { addMoney, normalizeMoney, normalizeQty } from '@/lib/decimal'
import {
  calculateFuelEfficiency,
  evaluateServiceDue,
  validateHourMeterReading,
} from '@/lib/equipment-calc'
import { assertWarehouseAccess, recordStockMovement } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createEquipmentSchema = z.object({
  actionType: z.literal('create_equipment'),
  kode: z.string().trim().min(2).max(50),
  nama: z.string().trim().min(2).max(160),
  kategori: z.string().trim().min(2).max(80),
  merek: z.string().trim().max(80).optional().nullable(),
  tipe: z.string().trim().max(80).optional().nullable(),
  nomorSeri: z.string().trim().max(80).optional().nullable(),
  nomorPolisi: z.string().trim().max(40).optional().nullable(),
  tahunBeli: z.coerce.number().int().min(1970).max(2100).optional().nullable(),
  kepemilikan: z.enum(['milik_sendiri', 'sewa_vendor']).default('milik_sendiri'),
  vendorId: z.string().uuid().optional().nullable(),
  tarifSewaJam: z.coerce.number().min(0).default(0),
  tarifSewaHari: z.coerce.number().min(0).default(0),
  kapasitasTangki: z.coerce.number().min(0).default(0),
  hmSaatIni: z.coerce.number().min(0).default(0),
  kmSaatIni: z.coerce.number().min(0).default(0),
  intervalServisHm: z.coerce.number().positive().default(250),
  batasKonsumsiBbm: z.coerce.number().min(0).default(0),
  lokasiProjectId: z.string().uuid().optional().nullable(),
  dokumenStnkExp: z.string().optional().nullable(),
  dokumenKirExp: z.string().optional().nullable(),
  dokumenSioAlatExp: z.string().optional().nullable(),
})

const assignEquipmentSchema = z.object({
  actionType: z.literal('assign_equipment'),
  equipmentId: z.string().uuid(),
  projectId: z.string().uuid(),
  tanggalMulai: z.string().optional(),
  catatan: z.string().trim().max(400).optional().nullable(),
})

const createOperatorSchema = z.object({
  actionType: z.literal('create_operator'),
  kode: z.string().trim().min(2).max(40),
  nama: z.string().trim().min(2).max(120),
  nik: z.string().trim().max(32).optional().nullable(),
  noHp: z.string().trim().max(32).optional().nullable(),
  nomorSio: z.string().trim().max(80).optional().nullable(),
  jenisAlatSio: z.string().trim().max(120).optional().nullable(),
  sioBerlakuSampai: z.string().optional().nullable(),
  assignedEquipmentId: z.string().uuid().optional().nullable(),
})

const logOperationSchema = z.object({
  actionType: z.literal('log_operation'),
  clientId: z.string().trim().max(100).optional().nullable(),
  equipmentId: z.string().uuid(),
  projectId: z.string().uuid(),
  operatorId: z.string().uuid().optional().nullable(),
  wbsItemId: z.string().uuid().optional().nullable(),
  tanggal: z.string().optional(),
  hmAwal: z.coerce.number().min(0),
  hmAkhir: z.coerce.number().min(0),
  jamStandby: z.coerce.number().min(0).default(0),
  jamBreakdown: z.coerce.number().min(0).default(0),
  kmAwal: z.coerce.number().min(0).default(0),
  kmAkhir: z.coerce.number().min(0).default(0),
  pekerjaan: z.string().trim().min(2).max(300),
  fotoHourmeterUrl: z.string().trim().max(2000).optional().nullable(),
  catatan: z.string().trim().max(500).optional().nullable(),
})

const logFuelSchema = z.object({
  actionType: z.literal('log_fuel'),
  clientId: z.string().trim().max(100).optional().nullable(),
  equipmentId: z.string().uuid(),
  projectId: z.string().uuid(),
  warehouseId: z.string().uuid().optional().nullable(),
  materialId: z.string().uuid().optional().nullable(),
  tanggal: z.string().optional(),
  liter: z.coerce.number().positive(),
  hmSaatIsi: z.coerce.number().min(0),
  biayaBbm: z.coerce.number().min(0).default(0),
  fotoDispenserUrl: z.string().trim().max(2000).optional().nullable(),
  catatan: z.string().trim().max(500).optional().nullable(),
})

const createMaintenanceSchema = z.object({
  actionType: z.literal('create_maintenance'),
  equipmentId: z.string().uuid(),
  projectId: z.string().uuid().optional().nullable(),
  jenis: z.enum(['preventive', 'corrective', 'breakdown']).default('preventive'),
  hmSaatServis: z.coerce.number().min(0).default(0),
  deskripsi: z.string().trim().min(3).max(1000),
  vendorId: z.string().uuid().optional().nullable(),
  warehouseId: z.string().uuid().optional().nullable(),
  sparePartMaterialId: z.string().uuid().optional().nullable(),
  sparePartQty: z.coerce.number().min(0).default(0),
  biayaJasa: z.coerce.number().min(0).default(0),
})

const postSchema = z.discriminatedUnion('actionType', [
  createEquipmentSchema,
  assignEquipmentSchema,
  createOperatorSchema,
  logOperationSchema,
  logFuelSchema,
  createMaintenanceSchema,
])

const patchSchema = z.discriminatedUnion('actionType', [
  z.object({
    actionType: z.literal('complete_maintenance'),
    id: z.string().uuid(),
    biayaJasa: z.coerce.number().min(0).optional(),
  }),
  z.object({
    actionType: z.literal('verify_operation_log'),
    id: z.string().uuid(),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'manajemen-alat-berat', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [
      equipments,
      assignments,
      operators,
      operationLogs,
      fuelLogs,
      maintenances,
      projRows,
      vendorRows,
      whRows,
      matRows,
    ] = await Promise.all([
      tdb
        .select()
        .from(heavyEquipments)
        .where(isNull(heavyEquipments.deletedAt))
        .orderBy(heavyEquipments.kode),
      tdb.select().from(equipmentAssignments).orderBy(desc(equipmentAssignments.tanggalMulai)).limit(200),
      tdb
        .select()
        .from(equipmentOperators)
        .where(isNull(equipmentOperators.deletedAt))
        .orderBy(equipmentOperators.nama),
      tdb
        .select()
        .from(equipmentOperationLogs)
        .orderBy(desc(equipmentOperationLogs.tanggal))
        .limit(200),
      tdb.select().from(equipmentFuelLogs).orderBy(desc(equipmentFuelLogs.tanggal)).limit(200),
      tdb
        .select()
        .from(equipmentMaintenances)
        .orderBy(desc(equipmentMaintenances.tanggalLapor))
        .limit(150),
      tdb
        .select({ id: projects.id, kode: projects.kode, nama: projects.nama })
        .from(projects)
        .where(isNull(projects.deletedAt)),
      tdb
        .select({ id: masterVendors.id, nama: masterVendors.nama })
        .from(masterVendors)
        .where(isNull(masterVendors.deletedAt)),
      tdb
        .select({ id: warehouses.id, kode: warehouses.kode, nama: warehouses.nama })
        .from(warehouses)
        .where(isNull(warehouses.deletedAt)),
      tdb
        .select({
          id: masterMaterials.id,
          kode: masterMaterials.kode,
          nama: masterMaterials.nama,
          baseUnit: masterMaterials.baseUnit,
        })
        .from(masterMaterials)
        .where(isNull(masterMaterials.deletedAt)),
    ])

    const projMap = new Map(projRows.map((p) => [p.id, p]))
    const eqMap = new Map(equipments.map((e) => [e.id, e]))
    const opMap = new Map(operators.map((o) => [o.id, o]))

    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

    const equipmentsEnriched = equipments.map((e) => {
      const serviceDue = evaluateServiceDue({
        currentHm: Number(e.hmSaatIni),
        lastServiceHm: Number(e.hmServisTerakhir),
        serviceIntervalHm: Number(e.intervalServisHm),
      })
      return {
        ...e,
        projectName: e.lokasiProjectId ? (projMap.get(e.lokasiProjectId)?.nama ?? '-') : 'Pool / Gudang',
        serviceDue,
      }
    })

    const jamKerjaBulanIni = operationLogs
      .filter((l) => new Date(l.tanggal) >= monthStart)
      .reduce((acc, l) => acc + Number(l.jamKerja), 0)

    const bbmBulanIni = fuelLogs
      .filter((f) => new Date(f.tanggal) >= monthStart)
      .reduce((acc, f) => acc + Number(f.liter), 0)

    return {
      equipments: equipmentsEnriched,
      assignments: assignments.map((a) => ({
        ...a,
        equipmentName: eqMap.get(a.equipmentId)?.nama ?? '-',
        projectName: projMap.get(a.projectId)?.nama ?? '-',
      })),
      operators: operators.map((o) => ({
        ...o,
        equipmentName: o.assignedEquipmentId ? (eqMap.get(o.assignedEquipmentId)?.nama ?? '-') : '-',
      })),
      operationLogs: operationLogs.map((l) => ({
        ...l,
        equipmentName: eqMap.get(l.equipmentId)?.nama ?? '-',
        equipmentKode: eqMap.get(l.equipmentId)?.kode ?? '-',
        projectName: projMap.get(l.projectId)?.nama ?? '-',
        operatorName: l.operatorId ? (opMap.get(l.operatorId)?.nama ?? '-') : '-',
      })),
      fuelLogs: fuelLogs.map((f) => ({
        ...f,
        equipmentName: eqMap.get(f.equipmentId)?.nama ?? '-',
        projectName: projMap.get(f.projectId)?.nama ?? '-',
      })),
      maintenances: maintenances.map((m) => ({
        ...m,
        equipmentName: eqMap.get(m.equipmentId)?.nama ?? '-',
        projectName: m.projectId ? (projMap.get(m.projectId)?.nama ?? '-') : '-',
      })),
      projects: projRows,
      vendors: vendorRows,
      warehouses: whRows,
      materials: matRows,
      kpi: {
        totalAlat: equipments.length,
        alatBeroperasi: equipments.filter((e) => e.status === 'beroperasi').length,
        alatMaintenance: equipments.filter((e) => e.status === 'maintenance' || e.status === 'rusak')
          .length,
        totalJamKerjaBulanIni: Number(jamKerjaBulanIni.toFixed(1)),
        totalBbmBulanIni: Number(bbmBulanIni.toFixed(1)),
        servisJatuhTempo: equipmentsEnriched.filter((e) => e.serviceDue.isDue || e.serviceDue.isWarning)
          .length,
        anomaliCount:
          operationLogs.filter((l) => l.anomaliHm).length +
          fuelLogs.filter((f) => f.isAnomali).length,
      },
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'manajemen-alat-berat',
    action: 'create',
    schema: postSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const companyCode = profile?.companyCode ?? 'KRV'

      if (input.actionType === 'create_equipment') {
        const [created] = await tdb
          .insert(heavyEquipments)
          .values({
            kode: input.kode.toUpperCase(),
            nama: input.nama,
            kategori: input.kategori,
            merek: input.merek || null,
            tipe: input.tipe || null,
            nomorSeri: input.nomorSeri || null,
            nomorPolisi: input.nomorPolisi || null,
            tahunBeli: input.tahunBeli ?? null,
            kepemilikan: input.kepemilikan,
            vendorId: input.vendorId || null,
            tarifSewaJam: normalizeMoney(input.tarifSewaJam),
            tarifSewaHari: normalizeMoney(input.tarifSewaHari),
            kapasitasTangki: input.kapasitasTangki.toFixed(2),
            hmSaatIni: input.hmSaatIni.toFixed(2),
            kmSaatIni: input.kmSaatIni.toFixed(2),
            intervalServisHm: input.intervalServisHm.toFixed(2),
            batasKonsumsiBbm: input.batasKonsumsiBbm.toFixed(2),
            lokasiProjectId: input.lokasiProjectId || null,
            dokumenStnkExp: input.dokumenStnkExp ? new Date(input.dokumenStnkExp) : null,
            dokumenKirExp: input.dokumenKirExp ? new Date(input.dokumenKirExp) : null,
            dokumenSioAlatExp: input.dokumenSioAlatExp ? new Date(input.dokumenSioAlatExp) : null,
            createdBy: session.userId,
          })
          .returning()

        await recordAuditTrail(tdb, {
          tableName: 'heavy_equipments',
          recordId: created.id,
          action: 'INSERT',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: null,
          newValues: created as unknown as Record<string, unknown>,
        })
        return { item: created }
      }

      if (input.actionType === 'assign_equipment') {
        await tdb
          .update(equipmentAssignments)
          .set({ status: 'selesai', tanggalSelesai: new Date() })
          .where(eq(equipmentAssignments.equipmentId, input.equipmentId))

        const [created] = await tdb
          .insert(equipmentAssignments)
          .values({
            equipmentId: input.equipmentId,
            projectId: input.projectId,
            tanggalMulai: input.tanggalMulai ? new Date(input.tanggalMulai) : new Date(),
            catatan: input.catatan || null,
            createdBy: session.userId,
          })
          .returning()

        await tdb
          .update(heavyEquipments)
          .set({ lokasiProjectId: input.projectId, status: 'beroperasi' })
          .where(eq(heavyEquipments.id, input.equipmentId))

        return { item: created }
      }

      if (input.actionType === 'create_operator') {
        const [created] = await tdb
          .insert(equipmentOperators)
          .values({
            kode: input.kode.toUpperCase(),
            nama: input.nama,
            nik: input.nik || null,
            noHp: input.noHp || null,
            nomorSio: input.nomorSio || null,
            jenisAlatSio: input.jenisAlatSio || null,
            sioBerlakuSampai: input.sioBerlakuSampai ? new Date(input.sioBerlakuSampai) : null,
            assignedEquipmentId: input.assignedEquipmentId || null,
            createdBy: session.userId,
          })
          .returning()
        return { item: created }
      }

      if (input.actionType === 'log_operation') {
        if (input.clientId) {
          const [existing] = await tdb
            .select()
            .from(equipmentOperationLogs)
            .where(eq(equipmentOperationLogs.clientId, input.clientId))
            .limit(1)
          if (existing) return { item: existing, deduplicated: true }
        }

        const [eqRow] = await tdb
          .select()
          .from(heavyEquipments)
          .where(eq(heavyEquipments.id, input.equipmentId))
          .limit(1)
        if (!eqRow) throw new BusinessRuleError('Alat berat tidak ditemukan.')

        const hmCheck = validateHourMeterReading({
          prevRecordedHm: Number(eqRow.hmSaatIni),
          hmAwal: input.hmAwal,
          hmAkhir: input.hmAkhir,
        })
        if (!hmCheck.valid) {
          throw new BusinessRuleError(hmCheck.reason || 'Pembacaan Hour Meter tidak valid.')
        }

        const [created] = await tdb
          .insert(equipmentOperationLogs)
          .values({
            clientId: input.clientId || null,
            equipmentId: input.equipmentId,
            projectId: input.projectId,
            operatorId: input.operatorId || null,
            wbsItemId: input.wbsItemId || null,
            tanggal: input.tanggal ? new Date(input.tanggal) : new Date(),
            hmAwal: input.hmAwal.toFixed(2),
            hmAkhir: input.hmAkhir.toFixed(2),
            jamKerja: hmCheck.jamKerja.toFixed(2),
            jamStandby: input.jamStandby.toFixed(2),
            jamBreakdown: input.jamBreakdown.toFixed(2),
            kmAwal: input.kmAwal.toFixed(2),
            kmAkhir: input.kmAkhir.toFixed(2),
            pekerjaan: input.pekerjaan,
            fotoHourmeterUrl: input.fotoHourmeterUrl || null,
            anomaliHm: hmCheck.anomaliHm,
            catatan: input.catatan || null,
            createdBy: session.userId,
          })
          .returning()

        await tdb
          .update(heavyEquipments)
          .set({
            hmSaatIni: input.hmAkhir.toFixed(2),
            kmSaatIni: Math.max(Number(eqRow.kmSaatIni), input.kmAkhir).toFixed(2),
            lokasiProjectId: input.projectId,
            status: 'beroperasi',
          })
          .where(eq(heavyEquipments.id, input.equipmentId))

        return { item: created }
      }

      if (input.actionType === 'log_fuel') {
        if (input.clientId) {
          const [existing] = await tdb
            .select()
            .from(equipmentFuelLogs)
            .where(eq(equipmentFuelLogs.clientId, input.clientId))
            .limit(1)
          if (existing) return { item: existing, deduplicated: true }
        }

        const [eqRow] = await tdb
          .select()
          .from(heavyEquipments)
          .where(eq(heavyEquipments.id, input.equipmentId))
          .limit(1)
        if (!eqRow) throw new BusinessRuleError('Alat berat tidak ditemukan.')

        const [prevFuel] = await tdb
          .select()
          .from(equipmentFuelLogs)
          .where(eq(equipmentFuelLogs.equipmentId, input.equipmentId))
          .orderBy(desc(equipmentFuelLogs.hmSaatIsi))
          .limit(1)

        const prevFuelHm = prevFuel ? Number(prevFuel.hmSaatIsi) : Number(eqRow.hmSaatIni)
        const efficiency = calculateFuelEfficiency({
          liter: input.liter,
          currentHm: input.hmSaatIsi,
          prevFuelHm,
          thresholdLiterPerHm: Number(eqRow.batasKonsumsiBbm),
        })

        let materialIssueId: string | null = null
        let biayaBbm = normalizeMoney(input.biayaBbm)

        if (input.warehouseId && input.materialId) {
          await assertWarehouseAccess(tdb, session.userId, input.warehouseId)
          const [mat] = await tdb
            .select()
            .from(masterMaterials)
            .where(eq(masterMaterials.id, input.materialId))
            .limit(1)
          if (!mat) throw new BusinessRuleError('Material BBM tidak ditemukan di master.')

          const issueNomor = await nextDocumentNumber(client, {
            docType: 'pemakaian_material',
            defaultPrefix: 'PMK',
            companyCode,
          })

          const [issue] = await tdb
            .insert(materialIssues)
            .values({
              nomor: issueNomor,
              warehouseId: input.warehouseId,
              projectId: input.projectId,
              tanggalKeluar: input.tanggal ? new Date(input.tanggal) : new Date(),
              catatan: `Pengisian BBM alat ${eqRow.kode} - ${eqRow.nama}`,
              status: 'posted',
              postedAt: new Date(),
              createdBy: session.userId,
            })
            .returning()

          const moved = await recordStockMovement(tdb, client, {
            warehouseId: input.warehouseId,
            materialId: input.materialId,
            movementType: 'pemakaian',
            refDocType: 'material_issue',
            refDocId: issue.id,
            refDocNumber: issueNomor,
            direction: 'out',
            qtyInput: input.liter,
            unitInput: mat.baseUnit,
            catatan: `BBM Alat ${eqRow.kode}`,
            actorId: session.userId,
          })

          await tdb.insert(materialIssueItems).values({
            issueId: issue.id,
            materialId: input.materialId,
            uraian: mat.nama,
            satuan: mat.baseUnit,
            qty: normalizeQty(input.liter),
            unitCost: moved.unitCost,
            totalCost: moved.totalCost,
          })

          await tdb
            .update(materialIssues)
            .set({ totalNilai: moved.totalCost })
            .where(eq(materialIssues.id, issue.id))

          await recordProjectCostEntry(tdb, {
            projectId: input.projectId,
            kategoriBiaya: 'alat',
            sourceType: 'pemakaian',
            sourceId: issue.id,
            sourceNumber: issueNomor,
            jumlah: moved.totalCost,
            tanggal: issue.tanggalKeluar,
            catatan: `BBM ${eqRow.kode} (${input.liter} L)`,
            actorId: session.userId,
          })

          await emitAccountingOutbox(tdb, {
            eventType: 'material_issue_posted',
            sourceDocType: 'material_issue',
            sourceDocId: issue.id,
            sourceDocNumber: issueNomor,
            payload: { projectId: input.projectId, totalNilai: moved.totalCost },
          })

          materialIssueId = issue.id
          if (Number(biayaBbm) <= 0) biayaBbm = moved.totalCost
        }

        const nomor = await nextDocumentNumber(client, {
          docType: 'bbm_alat',
          defaultPrefix: 'BBM',
          companyCode,
        })

        const [created] = await tdb
          .insert(equipmentFuelLogs)
          .values({
            clientId: input.clientId || null,
            nomor,
            equipmentId: input.equipmentId,
            projectId: input.projectId,
            warehouseId: input.warehouseId || null,
            materialId: input.materialId || null,
            materialIssueId,
            tanggal: input.tanggal ? new Date(input.tanggal) : new Date(),
            liter: input.liter.toFixed(2),
            hmSaatIsi: input.hmSaatIsi.toFixed(2),
            konsumsiLiterPerHm: efficiency.literPerHm.toFixed(2),
            isAnomali: efficiency.isAnomali,
            biayaBbm,
            fotoDispenserUrl: input.fotoDispenserUrl || null,
            catatan: input.catatan || null,
            createdBy: session.userId,
          })
          .returning()

        return { item: created }
      }

      // create_maintenance
      const [eqRow] = await tdb
        .select()
        .from(heavyEquipments)
        .where(eq(heavyEquipments.id, input.equipmentId))
        .limit(1)
      if (!eqRow) throw new BusinessRuleError('Alat berat tidak ditemukan.')

      let materialIssueId: string | null = null
      let biayaSparepart = '0.00'

      if (input.warehouseId && input.sparePartMaterialId && input.sparePartQty > 0) {
        const projId = input.projectId ?? eqRow.lokasiProjectId
        if (!projId) {
          throw new BusinessRuleError(
            'Proyek wajib dipilih saat mengambil spare part dari gudang.'
          )
        }
        await assertWarehouseAccess(tdb, session.userId, input.warehouseId)
        const [mat] = await tdb
          .select()
          .from(masterMaterials)
          .where(eq(masterMaterials.id, input.sparePartMaterialId))
          .limit(1)
        if (!mat) throw new BusinessRuleError('Material spare part tidak ditemukan.')

        const issueNomor = await nextDocumentNumber(client, {
          docType: 'pemakaian_material',
          defaultPrefix: 'PMK',
          companyCode,
        })

        const [issue] = await tdb
          .insert(materialIssues)
          .values({
            nomor: issueNomor,
            warehouseId: input.warehouseId,
            projectId: projId,
            catatan: `Spare part maintenance ${eqRow.kode}`,
            status: 'posted',
            postedAt: new Date(),
            createdBy: session.userId,
          })
          .returning()

        const moved = await recordStockMovement(tdb, client, {
          warehouseId: input.warehouseId,
          materialId: input.sparePartMaterialId,
          movementType: 'pemakaian',
          refDocType: 'material_issue',
          refDocId: issue.id,
          refDocNumber: issueNomor,
          direction: 'out',
          qtyInput: input.sparePartQty,
          unitInput: mat.baseUnit,
          catatan: `Spare part ${eqRow.kode}`,
          actorId: session.userId,
        })

        await tdb.insert(materialIssueItems).values({
          issueId: issue.id,
          materialId: input.sparePartMaterialId,
          uraian: mat.nama,
          satuan: mat.baseUnit,
          qty: normalizeQty(input.sparePartQty),
          unitCost: moved.unitCost,
          totalCost: moved.totalCost,
        })

        await tdb
          .update(materialIssues)
          .set({ totalNilai: moved.totalCost })
          .where(eq(materialIssues.id, issue.id))

        await recordProjectCostEntry(tdb, {
          projectId: projId,
          kategoriBiaya: 'alat',
          sourceType: 'pemakaian',
          sourceId: issue.id,
          sourceNumber: issueNomor,
          jumlah: moved.totalCost,
          tanggal: issue.tanggalKeluar,
          catatan: `Spare part ${eqRow.kode}: ${mat.nama}`,
          actorId: session.userId,
        })

        await emitAccountingOutbox(tdb, {
          eventType: 'material_issue_posted',
          sourceDocType: 'material_issue',
          sourceDocId: issue.id,
          sourceDocNumber: issueNomor,
          payload: { projectId: projId, totalNilai: moved.totalCost },
        })

        materialIssueId = issue.id
        biayaSparepart = moved.totalCost
      }

      const nomor = await nextDocumentNumber(client, {
        docType: 'wo_maintenance',
        defaultPrefix: 'MNT',
        companyCode,
      })

      const biayaJasa = normalizeMoney(input.biayaJasa)
      const totalBiaya = addMoney(biayaJasa, biayaSparepart)

      const [created] = await tdb
        .insert(equipmentMaintenances)
        .values({
          nomor,
          equipmentId: input.equipmentId,
          projectId: input.projectId ?? eqRow.lokasiProjectId ?? null,
          jenis: input.jenis,
          hmSaatServis: (input.hmSaatServis || Number(eqRow.hmSaatIni)).toFixed(2),
          deskripsi: input.deskripsi,
          vendorId: input.vendorId || null,
          warehouseId: input.warehouseId || null,
          sparePartMaterialId: input.sparePartMaterialId || null,
          sparePartQty: normalizeQty(input.sparePartQty),
          materialIssueId,
          biayaJasa,
          biayaSparepart,
          totalBiaya,
          createdBy: session.userId,
        })
        .returning()

      await tdb
        .update(heavyEquipments)
        .set({ status: input.jenis === 'breakdown' ? 'rusak' : 'maintenance' })
        .where(eq(heavyEquipments.id, input.equipmentId))

      return { item: created }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'manajemen-alat-berat',
    action: 'approve',
    schema: patchSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.actionType === 'complete_maintenance') {
        const [wo] = await tdb
          .select()
          .from(equipmentMaintenances)
          .where(eq(equipmentMaintenances.id, input.id))
          .limit(1)
        if (!wo) throw new BusinessRuleError('Work order maintenance tidak ditemukan.')
        if (wo.status === 'selesai') {
          throw new BusinessRuleError('Work order ini sudah selesai.')
        }

        const biayaJasa =
          input.biayaJasa !== undefined ? normalizeMoney(input.biayaJasa) : wo.biayaJasa
        const totalBiaya = addMoney(biayaJasa, wo.biayaSparepart)

        const [updated] = await tdb
          .update(equipmentMaintenances)
          .set({
            status: 'selesai',
            tanggalSelesai: new Date(),
            biayaJasa,
            totalBiaya,
            version: wo.version + 1,
          })
          .where(eq(equipmentMaintenances.id, wo.id))
          .returning()

        const [eqRow] = await tdb
          .select()
          .from(heavyEquipments)
          .where(eq(heavyEquipments.id, wo.equipmentId))
          .limit(1)

        if (eqRow) {
          await tdb
            .update(heavyEquipments)
            .set({
              status: eqRow.lokasiProjectId ? 'beroperasi' : 'tersedia',
              hmServisTerakhir:
                wo.jenis === 'preventive' ? wo.hmSaatServis : eqRow.hmServisTerakhir,
            })
            .where(eq(heavyEquipments.id, eqRow.id))
        }

        await recordAuditTrail(tdb, {
          tableName: 'equipment_maintenances',
          recordId: wo.id,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: wo as unknown as Record<string, unknown>,
          newValues: updated as unknown as Record<string, unknown>,
        })

        return { item: updated }
      }

      // verify_operation_log
      const [log] = await tdb
        .select()
        .from(equipmentOperationLogs)
        .where(eq(equipmentOperationLogs.id, input.id))
        .limit(1)
      if (!log) throw new BusinessRuleError('Catatan jam operasi tidak ditemukan.')

      const [updated] = await tdb
        .update(equipmentOperationLogs)
        .set({ status: 'diverifikasi' })
        .where(eq(equipmentOperationLogs.id, log.id))
        .returning()

      return { item: updated }
    },
  })
}
