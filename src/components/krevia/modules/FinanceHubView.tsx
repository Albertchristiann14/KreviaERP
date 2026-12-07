'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { FinanceSetupSection } from './FinanceSetupSection'
import { FinanceJournalSection } from './FinanceJournalSection'
import { FinanceApSection } from './FinanceApSection'
import { FinanceCashBankSection } from './FinanceCashBankSection'
import { FinanceArSection } from './FinanceArSection'
import { FinanceProjectAccountingSection } from './FinanceProjectAccountingSection'
import { FinanceReportsSection } from './FinanceReportsSection'

export function FinanceHubView({
  defaultTab = 'setup',
}: {
  defaultTab?: 'setup' | 'jurnal' | 'ap' | 'cash' | 'ar' | 'proyek' | 'reports'
}) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
          Finance &amp; Akuntansi Konstruksi
        </h1>
        <p className="mt-1 text-sm text-muted">
          Double-entry accounting, COA, pemetaan akun, hutang/piutang, kas &amp; bank, biaya proyek, serta laporan keuangan.
        </p>
      </div>

      <Tabs defaultValue={defaultTab}>
        <TabsList>
          <TabsTrigger value="setup">COA, Pemetaan &amp; Periode</TabsTrigger>
          <TabsTrigger value="jurnal">Jurnal &amp; Buku Besar</TabsTrigger>
          <TabsTrigger value="ap">Hutang (AP)</TabsTrigger>
          <TabsTrigger value="cash">Kas &amp; Bank</TabsTrigger>
          <TabsTrigger value="ar">Piutang (AR)</TabsTrigger>
          <TabsTrigger value="proyek">Biaya Proyek &amp; PSAK 72</TabsTrigger>
          <TabsTrigger value="reports">Laporan &amp; Pajak</TabsTrigger>
        </TabsList>

        <TabsContent value="setup" className="pt-4">
          <FinanceSetupSection />
        </TabsContent>
        <TabsContent value="jurnal" className="pt-4">
          <FinanceJournalSection />
        </TabsContent>
        <TabsContent value="ap" className="pt-4">
          <FinanceApSection />
        </TabsContent>
        <TabsContent value="cash" className="pt-4">
          <FinanceCashBankSection />
        </TabsContent>
        <TabsContent value="ar" className="pt-4">
          <FinanceArSection />
        </TabsContent>
        <TabsContent value="proyek" className="pt-4">
          <FinanceProjectAccountingSection />
        </TabsContent>
        <TabsContent value="reports" className="pt-4">
          <FinanceReportsSection />
        </TabsContent>
      </Tabs>
    </div>
  )
}
