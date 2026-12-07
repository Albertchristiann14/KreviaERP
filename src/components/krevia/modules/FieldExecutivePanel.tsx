'use client'

import React, { useEffect, useState } from 'react'
import { AlertTriangle, Download, FileSpreadsheet, Printer } from 'lucide-react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  addPageNumbers,
  drawCompanyLetterhead,
  drawSignatureBlocks,
  type CompanyProfileForPrint,
} from '@/lib/pdf-export'

interface FieldWarningItem {
  category: string
  severity: 'critical' | 'warning'
  title: string
  detail: string
  projectName?: string
  dueDate?: string
}

interface ExecutiveOverviewData {
  overview: {
    activeProjects: number
    dailyReportsToday: number
    openPunchLists: number
    openNcrs: number
    openRfis: number
    totalEquipment: number
    equipmentMaintenance: number
    postedEquipmentCostTotal: number
    hseSummary: {
      totalIncidents: number
      nearMissCount: number
      lostTimeInjuryCount: number
      totalLostWorkDays: number
    }
  }
  warnings: FieldWarningItem[]
  profile: CompanyProfileForPrint | null
}

export function FieldExecutivePanel() {
  const [data, setData] = useState<ExecutiveOverviewData | null>(null)
  const [showWarnings, setShowWarnings] = useState(false)

  useEffect(() => {
    fetch('/api/tenant/field/overview')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.overview) setData(json)
      })
      .catch(() => null)
  }, [])

  const handlePrintExecutivePdf = () => {
    if (!data) return
    const doc = new jsPDF()
    let y = data.profile ? drawCompanyLetterhead(doc, data.profile) : 16

    doc.setFontSize(13)
    doc.setFont('helvetica', 'bold')
    doc.text('RINGKASAN OPERASIONAL LAPANGAN & K3 (DIREKSI)', 14, y)
    y += 7

    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.text(
      `Tanggal Cetak: ${new Date().toLocaleDateString('id-ID')} · Catatan: Data cedera personal disamarkan sesuai privasi K3.`,
      14,
      y
    )
    y += 6

    autoTable(doc, {
      startY: y,
      head: [['Indikator Operasional', 'Nilai']],
      body: [
        ['Proyek Berjalan', String(data.overview.activeProjects)],
        ['Laporan Harian Hari Ini', String(data.overview.dailyReportsToday)],
        ['Punch List Terbuka', String(data.overview.openPunchLists)],
        ['NCR Terbuka', String(data.overview.openNcrs)],
        ['RFI Terbuka', String(data.overview.openRfis)],
        ['Total Alat Berat / Maintenance', `${data.overview.totalEquipment} / ${data.overview.equipmentMaintenance}`],
        [
          'Total Pembebanan Biaya Alat Posted',
          `Rp ${data.overview.postedEquipmentCostTotal.toLocaleString('id-ID')}`,
        ],
        [
          'Insiden K3 / Near-miss / LTI',
          `${data.overview.hseSummary.totalIncidents} / ${data.overview.hseSummary.nearMissCount} / ${data.overview.hseSummary.lostTimeInjuryCount}`,
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [15, 39, 68] },
    })

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 60
    drawSignatureBlocks(doc, finalY + 12, ['Manajer Lapangan', 'Direktur Operasional'], [])
    addPageNumbers(doc)
    doc.save(`ringkasan-lapangan-${new Date().toISOString().slice(0, 10)}.pdf`)
  }

  if (!data) return null

  return (
    <Card className="border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          <span className="text-sm font-semibold text-slate-900">
            Peringatan Dini Lapangan ({data.warnings.length})
          </span>
          <span className="text-xs text-slate-600">
            · NCR Terbuka: {data.overview.openNcrs} · Punch List: {data.overview.openPunchLists} ·
            RFI: {data.overview.openRfis}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowWarnings((s) => !s)}
          >
            {showWarnings ? 'Tutup Peringatan' : 'Lihat Peringatan'}
          </Button>
          <a href="/api/tenant/field/export?type=operation_hours">
            <Button size="sm" variant="outline">
              <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
              Ekspor Jam Alat (.xlsx)
            </Button>
          </a>
          <a href="/api/tenant/field/export?type=equipment_costs">
            <Button size="sm" variant="outline">
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Ekspor Biaya Alat (.xlsx)
            </Button>
          </a>
          <Button
            size="sm"
            className="bg-[#0F2744] hover:bg-[#16365D]"
            onClick={handlePrintExecutivePdf}
          >
            <Printer className="mr-1.5 h-3.5 w-3.5" />
            Cetak PDF Berkop
          </Button>
        </div>
      </div>

      {showWarnings && data.warnings.length > 0 && (
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {data.warnings.slice(0, 8).map((w, idx) => (
            <div
              key={`${w.category}-${idx}`}
              className={`rounded-md border px-3 py-2 text-xs ${
                w.severity === 'critical'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <div className="font-semibold">{w.title}</div>
              <div className="mt-0.5 opacity-90">
                {w.detail} {w.projectName ? `(${w.projectName})` : ''}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
