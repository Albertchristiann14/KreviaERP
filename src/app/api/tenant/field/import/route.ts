import { NextRequest } from 'next/server'
import { z } from 'zod'
import {
  equipmentOperators,
  heavyEquipments,
  hseSiteWorkers,
} from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'

const importSchema = z.discriminatedUnion('target', [
  z.object({
    target: z.literal('equipments'),
    rows: z
      .array(
        z.object({
          kode: z.string().trim().min(2),
          nama: z.string().trim().min(2),
          kategori: z.string().trim().default('Alat Berat'),
          merek: z.string().trim().optional().nullable(),
          tarifSewaJam: z.coerce.number().min(0).default(0),
          hmSaatIni: z.coerce.number().min(0).default(0),
          intervalServisHm: z.coerce.number().positive().default(250),
        })
      )
      .min(1),
  }),
  z.object({
    target: z.literal('operators'),
    rows: z
      .array(
        z.object({
          kode: z.string().trim().min(2),
          nama: z.string().trim().min(2),
          nomorSio: z.string().trim().optional().nullable(),
          jenisAlatSio: z.string().trim().optional().nullable(),
          sioBerlakuSampai: z.string().optional().nullable(),
        })
      )
      .min(1),
  }),
  z.object({
    target: z.literal('workers'),
    projectId: z.string().uuid(),
    rows: z
      .array(
        z.object({
          nama: z.string().trim().min(2),
          jabatan: z.string().trim().default('Pekerja'),
          nomorSertifikat: z.string().trim().optional().nullable(),
          sertifikatBerlakuSampai: z.string().optional().nullable(),
        })
      )
      .min(1),
  }),
])

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'manajemen-alat-berat',
    action: 'create',
    schema: importSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      let inserted = 0

      if (input.target === 'equipments') {
        for (const r of input.rows) {
          const [created] = await tdb
            .insert(heavyEquipments)
            .values({
              kode: r.kode.toUpperCase(),
              nama: r.nama,
              kategori: r.kategori,
              merek: r.merek || null,
              tarifSewaJam: normalizeMoney(r.tarifSewaJam),
              hmSaatIni: r.hmSaatIni.toFixed(2),
              intervalServisHm: r.intervalServisHm.toFixed(2),
              createdBy: session.userId,
            })
            .onConflictDoNothing()
            .returning()
          if (created) inserted++
        }
      } else if (input.target === 'operators') {
        for (const r of input.rows) {
          const [created] = await tdb
            .insert(equipmentOperators)
            .values({
              kode: r.kode.toUpperCase(),
              nama: r.nama,
              nomorSio: r.nomorSio || null,
              jenisAlatSio: r.jenisAlatSio || null,
              sioBerlakuSampai: r.sioBerlakuSampai ? new Date(r.sioBerlakuSampai) : null,
              createdBy: session.userId,
            })
            .onConflictDoNothing()
            .returning()
          if (created) inserted++
        }
      } else if (input.target === 'workers') {
        for (const r of input.rows) {
          const [created] = await tdb
            .insert(hseSiteWorkers)
            .values({
              projectId: input.projectId,
              nama: r.nama,
              jabatan: r.jabatan,
              nomorSertifikat: r.nomorSertifikat || null,
              sertifikatBerlakuSampai: r.sertifikatBerlakuSampai
                ? new Date(r.sertifikatBerlakuSampai)
                : null,
            })
            .returning()
          if (created) inserted++
        }
      }

      await recordAuditTrail(tdb, {
        tableName: input.target,
        recordId: session.userId,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: { importedTarget: input.target, inserted },
      })

      return { inserted }
    },
  })
}
