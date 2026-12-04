import type { SimpleChartProps } from '@/components/krevia/SimpleChart'

export interface HubKpiSpec {
  label: string
  value: number
  prefix?: string
  suffix?: string
  delta: string
  iconName: string
}

export interface HubActivitySpec {
  title: string
  subtitle: string
  columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>
  rows: Array<Record<string, string>>
}

export interface ModuleHubContent {
  kpis: HubKpiSpec[]
  charts: SimpleChartProps[]
  activity: HubActivitySpec
}

const C_PRIMARY = '#1E4A9E'
const C_SOFT = '#4F7CC9'
const C_SLATE = '#94A3B8'

export const MODULE_HUB_DATA: Record<string, ModuleHubContent> = {
  'dashboard-reporting': {
    kpis: [
      { label: 'Total Nilai Kontrak Aktif', value: 48_500_000_000, prefix: 'Rp', delta: '+14% kuartal ini', iconName: 'TrendingUp' },
      { label: 'Realisasi Biaya Proyek', value: 31_200_000_000, prefix: 'Rp', delta: '64,3% terserap', iconName: 'Wallet' },
      { label: 'Proyek Aktif', value: 12, delta: '3 proyek baru', iconName: 'FolderKanban' },
      { label: 'Pengguna Aktif', value: 46, delta: 'Di kantor & lapangan', iconName: 'Users' },
    ],
    charts: [
      {
        title: 'Pendapatan Termin vs Biaya Proyek',
        subtitle: '6 bulan terakhir',
        type: 'line',
        unit: 'currency',
        axisKey: 'bulan',
        series: [
          { key: 'termin', label: 'Termin Masuk', color: C_PRIMARY },
          { key: 'biaya', label: 'Biaya Proyek', color: C_SLATE },
        ],
        data: [
          { bulan: 'Jul', termin: 4_200_000_000, biaya: 3_100_000_000 },
          { bulan: 'Agu', termin: 4_850_000_000, biaya: 3_420_000_000 },
          { bulan: 'Sep', termin: 5_100_000_000, biaya: 3_890_000_000 },
          { bulan: 'Okt', termin: 5_600_000_000, biaya: 4_150_000_000 },
          { bulan: 'Nov', termin: 6_250_000_000, biaya: 4_480_000_000 },
          { bulan: 'Des', termin: 6_800_000_000, biaya: 4_720_000_000 },
        ],
      },
      {
        title: 'Serapan Anggaran per Divisi',
        subtitle: 'Desember 2026',
        type: 'bar',
        unit: 'currency',
        axisKey: 'divisi',
        series: [{ key: 'nilai', label: 'Realisasi', color: C_PRIMARY }],
        data: [
          { divisi: 'Sipil', nilai: 14_200_000_000 },
          { divisi: 'MEP', nilai: 8_400_000_000 },
          { divisi: 'Alat Berat', nilai: 4_900_000_000 },
          { divisi: 'Logistik', nilai: 3_700_000_000 },
        ],
      },
    ],
    activity: {
      title: 'Aktivitas Pelaporan Terbaru',
      subtitle: 'Konsolidasi proyek & keuangan',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'aktivitas', label: 'Aktivitas' },
        { key: 'unit', label: 'Unit' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', aktivitas: 'Laporan konsolidasi proyek Q4', unit: 'Manajemen Proyek', status: 'Selesai' },
        { tanggal: '03 Des 2026', aktivitas: 'Ekspor S-Curve Proyek Tower B', unit: 'Engineering', status: 'Selesai' },
        { tanggal: '02 Des 2026', aktivitas: 'Rekonsiliasi termin owner #TRM-09', unit: 'Finance', status: 'Dalam Proses' },
      ],
    },
  },

  'project-management': {
    kpis: [
      { label: 'Proyek Berjalan', value: 8, delta: '2 tahap finishing', iconName: 'FolderKanban' },
      { label: 'Rata-rata Progres Fisik', value: 68.4, suffix: '%', delta: '+4,2% bulan ini', iconName: 'TrendingUp' },
      { label: 'Proyek Terlambat', value: 2, delta: 'Deviasi > 5%', iconName: 'ShieldAlert' },
      { label: 'Nilai Kontrak', value: 48_500_000_000, prefix: 'Rp', delta: '8 kontrak aktif', iconName: 'Receipt' },
    ],
    charts: [
      {
        title: 'S-Curve: Rencana vs Realisasi Fisik',
        subtitle: 'Akumulasi progres seluruh proyek (%)',
        type: 'line',
        unit: 'percent',
        axisKey: 'bulan',
        series: [
          { key: 'rencana', label: 'Rencana', color: C_SLATE },
          { key: 'aktual', label: 'Aktual', color: C_PRIMARY },
        ],
        data: [
          { bulan: 'Jul', rencana: 18, aktual: 16 },
          { bulan: 'Agu', rencana: 32, aktual: 29 },
          { bulan: 'Sep', rencana: 46, aktual: 44 },
          { bulan: 'Okt', rencana: 58, aktual: 56 },
          { bulan: 'Nov', rencana: 67, aktual: 64 },
          { bulan: 'Des', rencana: 72, aktual: 68.4 },
        ],
      },
      {
        title: 'Progres Fisik per Proyek',
        subtitle: 'Desember 2026 (%)',
        type: 'bar',
        unit: 'percent',
        axisKey: 'proyek',
        series: [{ key: 'progres', label: 'Progres', color: C_PRIMARY }],
        data: [
          { proyek: 'Tower A', progres: 84 },
          { proyek: 'Jembatan C', progres: 62 },
          { proyek: 'Gedung RS', progres: 45 },
          { proyek: 'Gudang D', progres: 91 },
        ],
      },
    ],
    activity: {
      title: 'Update Progres & Milestone Proyek',
      subtitle: 'Catatan terbaru tim proyek',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'proyek', label: 'Proyek' },
        { key: 'aktivitas', label: 'Pekerjaan / Milestone' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', proyek: 'Tower Perkantoran A', aktivitas: 'Pengecoran lantai 12 selesai', status: 'Selesai' },
        { tanggal: '03 Des 2026', proyek: 'Jembatan Sungai C', aktivitas: 'Pemasangan girder bentang 2', status: 'Dalam Proses' },
        { tanggal: '02 Des 2026', proyek: 'Gedung RS Sentosa', aktivitas: 'Keterlambatan pengiriman chiller MEP', status: 'Terlambat' },
      ],
    },
  },

  'rab-estimasi-biaya': {
    kpis: [
      { label: 'Total RAB', value: 42_800_000_000, prefix: 'Rp', delta: '8 proyek aktif', iconName: 'Calculator' },
      { label: 'RAB Disetujui', value: 38_400_000_000, prefix: 'Rp', delta: '89,7% final', iconName: 'BadgeCheck' },
      { label: 'Menunggu Revisi', value: 3, delta: 'CCO & penyesuaian AHSP', iconName: 'FileDiff' },
      { label: 'Selisih RAB vs Realisasi', value: 1_240_000_000, prefix: 'Rp', delta: 'Hemat 2,9%', iconName: 'TrendingUp' },
    ],
    charts: [
      {
        title: 'RAB vs Realisasi Biaya',
        subtitle: '6 bulan terakhir',
        type: 'bar',
        unit: 'currency',
        axisKey: 'bulan',
        series: [
          { key: 'rab', label: 'RAB', color: C_SLATE },
          { key: 'realisasi', label: 'Realisasi', color: C_PRIMARY },
        ],
        data: [
          { bulan: 'Jul', rab: 4_500_000_000, realisasi: 4_320_000_000 },
          { bulan: 'Agu', rab: 4_800_000_000, realisasi: 4_650_000_000 },
          { bulan: 'Sep', rab: 5_200_000_000, realisasi: 5_080_000_000 },
          { bulan: 'Okt', rab: 5_600_000_000, realisasi: 5_410_000_000 },
          { bulan: 'Nov', rab: 6_100_000_000, realisasi: 5_920_000_000 },
          { bulan: 'Des', rab: 6_400_000_000, realisasi: 6_180_000_000 },
        ],
      },
    ],
    activity: {
      title: 'Aktivitas RAB & AHSP',
      subtitle: 'Penyusunan dan revisi terbaru',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'dokumen', label: 'Dokumen' },
        { key: 'proyek', label: 'Proyek' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', dokumen: 'RAB-REV-03 · Pekerjaan Struktur', proyek: 'Tower A', status: 'Disetujui' },
        { tanggal: '03 Des 2026', dokumen: 'BOQ-MEP-012 · Panel Listrik', proyek: 'Gedung RS', status: 'Menunggu' },
        { tanggal: '01 Des 2026', dokumen: 'AHSP-2026 · Update Harga Beton K350', proyek: 'Master AHSP', status: 'Selesai' },
      ],
    },
  },

  'subkontraktor-opname': {
    kpis: [
      { label: 'Subkon Aktif', value: 18, delta: 'Di 6 proyek berjalan', iconName: 'HardHat' },
      { label: 'Nilai Kontrak Subkon', value: 16_800_000_000, prefix: 'Rp', delta: '24 SPK aktif', iconName: 'FileSignature' },
      { label: 'Opname Bulan Ini', value: 2_350_000_000, prefix: 'Rp', delta: '7 berita acara opname', iconName: 'ClipboardList' },
      { label: 'Retensi Tertahan', value: 840_000_000, prefix: 'Rp', delta: '5% jaminan pemeliharaan', iconName: 'Wallet' },
    ],
    charts: [
      {
        title: 'Nilai Opname Subkontraktor',
        subtitle: '6 bulan terakhir',
        type: 'bar',
        unit: 'currency',
        axisKey: 'bulan',
        series: [{ key: 'opname', label: 'Opname', color: C_PRIMARY }],
        data: [
          { bulan: 'Jul', opname: 1_420_000_000 },
          { bulan: 'Agu', opname: 1_680_000_000 },
          { bulan: 'Sep', opname: 1_910_000_000 },
          { bulan: 'Okt', opname: 2_050_000_000 },
          { bulan: 'Nov', opname: 2_190_000_000 },
          { bulan: 'Des', opname: 2_350_000_000 },
        ],
      },
    ],
    activity: {
      title: 'Opname & Termin Subkon Terbaru',
      subtitle: 'Verifikasi progres lapangan',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'subkon', label: 'Subkontraktor' },
        { key: 'pekerjaan', label: 'Paket Pekerjaan' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', subkon: 'CV Baja Perkasa', pekerjaan: 'Opname Baja Atap 85%', status: 'Disetujui' },
        { tanggal: '03 Des 2026', subkon: 'PT Cahaya MEP', pekerjaan: 'Termin 3 Instalasi Pipa', status: 'Menunggu' },
        { tanggal: '01 Des 2026', subkon: 'UD Karya Keramik', pekerjaan: 'Opname Finishing Lantai 4', status: 'Selesai' },
      ],
    },
  },

  'termin-penagihan-owner': {
    kpis: [
      { label: 'Total Tagihan Owner', value: 29_400_000_000, prefix: 'Rp', delta: '14 termin diterbitkan', iconName: 'Receipt' },
      { label: 'Terbayar', value: 22_150_000_000, prefix: 'Rp', delta: '75,3% tertagih', iconName: 'BadgeCheck' },
      { label: 'Belum Dibayar', value: 7_250_000_000, prefix: 'Rp', delta: '3 termin berjalan', iconName: 'Coins' },
      { label: 'Retensi Owner', value: 1_470_000_000, prefix: 'Rp', delta: '5% masa pemeliharaan', iconName: 'Wallet' },
    ],
    charts: [
      {
        title: 'Penagihan vs Penerimaan Termin',
        subtitle: '6 bulan terakhir',
        type: 'line',
        unit: 'currency',
        axisKey: 'bulan',
        series: [
          { key: 'tagihan', label: 'Tagihan', color: C_SLATE },
          { key: 'terima', label: 'Terbayar', color: C_PRIMARY },
        ],
        data: [
          { bulan: 'Jul', tagihan: 3_600_000_000, terima: 3_400_000_000 },
          { bulan: 'Agu', tagihan: 4_100_000_000, terima: 3_950_000_000 },
          { bulan: 'Sep', tagihan: 4_500_000_000, terima: 4_200_000_000 },
          { bulan: 'Okt', tagihan: 5_000_000_000, terima: 4_600_000_000 },
          { bulan: 'Nov', tagihan: 5_800_000_000, terima: 5_100_000_000 },
          { bulan: 'Des', tagihan: 6_400_000_000, terima: 5_900_000_000 },
        ],
      },
    ],
    activity: {
      title: 'Berita Acara & Faktur Owner',
      subtitle: 'Status penagihan terbaru',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'nomor', label: 'No. Termin' },
        { key: 'owner', label: 'Owner / Klien' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', nomor: 'TRM-2026-014', owner: 'PT Properti Sentosa', status: 'Terkirim' },
        { tanggal: '02 Des 2026', nomor: 'TRM-2026-013', owner: 'Dinas PUPR Daerah', status: 'Lunas' },
        { tanggal: '29 Nov 2026', nomor: 'TRM-2026-012', owner: 'RS Harapan Kita', status: 'Dalam Proses' },
      ],
    },
  },

  'laporan-harian-lapangan': {
    kpis: [
      { label: 'Laporan Masuk Hari Ini', value: 8, delta: 'Dari 8 site aktif', iconName: 'ClipboardList' },
      { label: 'Total Tenaga Kerja Site', value: 412, delta: 'Pekerja & mandor', iconName: 'Users' },
      { label: 'Jam Hujan Tercatat', value: 3.5, suffix: 'jam', delta: 'Site Jembatan C', iconName: 'ShieldAlert' },
      { label: 'Foto Progres Diunggah', value: 64, delta: 'Terverifikasi tanggal', iconName: 'FileStack' },
    ],
    charts: [
      {
        title: 'Kehadiran Tenaga Kerja Lapangan',
        subtitle: '6 hari terakhir',
        type: 'bar',
        unit: 'count',
        axisKey: 'hari',
        series: [{ key: 'pekerja', label: 'Pekerja', color: C_PRIMARY }],
        data: [
          { hari: 'Sen', pekerja: 398 },
          { hari: 'Sel', pekerja: 405 },
          { hari: 'Rab', pekerja: 410 },
          { hari: 'Kam', pekerja: 402 },
          { hari: 'Jum', pekerja: 415 },
          { hari: 'Sab', pekerja: 412 },
        ],
      },
    ],
    activity: {
      title: 'Log Laporan Harian Proyek',
      subtitle: 'Laporan pelaksana site',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'proyek', label: 'Proyek' },
        { key: 'cuaca', label: 'Cuaca' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', proyek: 'Tower Perkantoran A', cuaca: 'Cerah', status: 'Disetujui' },
        { tanggal: '04 Des 2026', proyek: 'Jembatan Sungai C', cuaca: 'Hujan Ringan', status: 'Menunggu' },
        { tanggal: '03 Des 2026', proyek: 'Gedung RS Sentosa', cuaca: 'Cerah', status: 'Disetujui' },
      ],
    },
  },

  'manajemen-alat-berat': {
    kpis: [
      { label: 'Total Alat Berat', value: 24, delta: 'Excavator, crane, dump truck', iconName: 'Construction' },
      { label: 'Sedang Beroperasi', value: 19, delta: '79,2% utilisasi', iconName: 'TrendingUp' },
      { label: 'Dalam Maintenance', value: 3, delta: 'Servis berkala & perbaikan', iconName: 'Wrench' },
      { label: 'Biaya BBM Bulan Ini', value: 184_500_000, prefix: 'Rp', delta: '14.200 liter solar', iconName: 'Wallet' },
    ],
    charts: [
      {
        title: 'Jam Operasi Alat Berat',
        subtitle: '6 bulan terakhir (jam)',
        type: 'line',
        unit: 'count',
        axisKey: 'bulan',
        series: [{ key: 'jam', label: 'Jam Operasi', color: C_PRIMARY }],
        data: [
          { bulan: 'Jul', jam: 2840 },
          { bulan: 'Agu', jam: 3010 },
          { bulan: 'Sep', jam: 2950 },
          { bulan: 'Okt', jam: 3240 },
          { bulan: 'Nov', jam: 3390 },
          { bulan: 'Des', jam: 3480 },
        ],
      },
    ],
    activity: {
      title: 'Log Operasi & Maintenance Alat',
      subtitle: 'Pemakaian BBM dan servis',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'alat', label: 'Unit Alat' },
        { key: 'lokasi', label: 'Lokasi Site' },
        { key: 'status', label: 'Kondisi', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', alat: 'Excavator CAT 320D #04', lokasi: 'Jembatan C', status: 'Beroperasi' },
        { tanggal: '03 Des 2026', alat: 'Tower Crane Potain #02', lokasi: 'Tower A', status: 'Beroperasi' },
        { tanggal: '02 Des 2026', alat: 'Vibro Roller Bomag #01', lokasi: 'Workshop Pusat', status: 'Maintenance' },
      ],
    },
  },

  'purchase-procurement': {
    kpis: [
      { label: 'PR Menunggu PO', value: 14, delta: 'Permintaan material site', iconName: 'ShoppingCart' },
      { label: 'PO Berjalan', value: 29, delta: 'Nilai Rp 4,1 M', iconName: 'Receipt' },
      { label: 'Pengiriman On-Time', value: 91.5, suffix: '%', delta: 'SLA supplier', iconName: 'Truck' },
      { label: 'Supplier Aktif', value: 64, delta: 'Besi, beton, MEP', iconName: 'UsersRound' },
    ],
    charts: [
      {
        title: 'Nilai PO per Bulan',
        subtitle: '6 bulan terakhir',
        type: 'bar',
        unit: 'currency',
        axisKey: 'bulan',
        series: [{ key: 'po', label: 'Nilai PO', color: C_PRIMARY }],
        data: [
          { bulan: 'Jul', po: 2_800_000_000 },
          { bulan: 'Agu', po: 3_150_000_000 },
          { bulan: 'Sep', po: 3_420_000_000 },
          { bulan: 'Okt', po: 3_680_000_000 },
          { bulan: 'Nov', po: 3_950_000_000 },
          { bulan: 'Des', po: 4_100_000_000 },
        ],
      },
    ],
    activity: {
      title: 'Purchase Order Terbaru',
      subtitle: 'Pengadaan material proyek',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'nomor', label: 'No. PO' },
        { key: 'supplier', label: 'Supplier' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', nomor: 'PO-2026-1192', supplier: 'PT Krakatau Baja', status: 'Disetujui' },
        { tanggal: '03 Des 2026', nomor: 'PO-2026-1191', supplier: 'PT Pionirbeton Industri', status: 'Menunggu' },
        { tanggal: '01 Des 2026', nomor: 'PO-2026-1188', supplier: 'CV Kabel Nusantara', status: 'Selesai' },
      ],
    },
  },

  inventory: {
    kpis: [
      { label: 'Total SKU Material', value: 1248, delta: '+36 item baru', iconName: 'Warehouse' },
      { label: 'Nilai Persediaan', value: 6_350_000_000, prefix: 'Rp', delta: 'Gudang pusat & site', iconName: 'Package' },
      { label: 'PO Menunggu Terima', value: 18, delta: 'Dalam perjalanan', iconName: 'Truck' },
      { label: 'Stok Menipis', value: 24, delta: 'Di bawah minimum', iconName: 'ShieldAlert' },
    ],
    charts: [
      {
        title: 'Pergerakan Stok Material',
        subtitle: '6 bulan terakhir (item)',
        type: 'bar',
        unit: 'count',
        axisKey: 'bulan',
        series: [
          { key: 'masuk', label: 'Masuk', color: C_PRIMARY },
          { key: 'keluar', label: 'Keluar', color: C_SOFT },
        ],
        data: [
          { bulan: 'Jul', masuk: 1240, keluar: 1105 },
          { bulan: 'Agu', masuk: 1380, keluar: 1220 },
          { bulan: 'Sep', masuk: 1190, keluar: 1310 },
          { bulan: 'Okt', masuk: 1520, keluar: 1385 },
          { bulan: 'Nov', masuk: 1640, keluar: 1490 },
          { bulan: 'Des', masuk: 1710, keluar: 1610 },
        ],
      },
    ],
    activity: {
      title: 'Mutasi Material Terakhir',
      subtitle: 'Gudang pusat & proyek',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'dokumen', label: 'Dokumen' },
        { key: 'gudang', label: 'Gudang' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', dokumen: 'GRN-2026-0452 · Besi Ulir D16', gudang: 'Site Tower A', status: 'Selesai' },
        { tanggal: '03 Des 2026', dokumen: 'TRF-2026-0189 · Semen PC 50kg', gudang: 'Gudang Pusat', status: 'Dalam Proses' },
      ],
    },
  },

  finance: {
    kpis: [
      { label: 'Kas & Bank', value: 8_920_000_000, prefix: 'Rp', delta: '+6,3% bulan ini', iconName: 'Wallet' },
      { label: 'Total Hutang Usaha', value: 2_140_000_000, prefix: 'Rp', delta: '38 tagihan terbuka', iconName: 'Receipt' },
      { label: 'Total Piutang Termin', value: 7_250_000_000, prefix: 'Rp', delta: 'Termasuk retensi', iconName: 'Coins' },
      { label: 'Laba Bulan Ini', value: 1_670_000_000, prefix: 'Rp', delta: '+9,2% vs bulan lalu', iconName: 'TrendingUp' },
    ],
    charts: [
      {
        title: 'Arus Kas Operasional',
        subtitle: '6 bulan terakhir',
        type: 'line',
        unit: 'currency',
        axisKey: 'bulan',
        series: [
          { key: 'masuk', label: 'Kas Masuk', color: C_PRIMARY },
          { key: 'keluar', label: 'Kas Keluar', color: C_SLATE },
        ],
        data: [
          { bulan: 'Jul', masuk: 2_940_000_000, keluar: 2_120_000_000 },
          { bulan: 'Agu', masuk: 3_180_000_000, keluar: 2_260_000_000 },
          { bulan: 'Sep', masuk: 3_260_000_000, keluar: 2_310_000_000 },
          { bulan: 'Okt', masuk: 3_540_000_000, keluar: 2_480_000_000 },
          { bulan: 'Nov', masuk: 3_760_000_000, keluar: 2_590_000_000 },
          { bulan: 'Des', masuk: 3_980_000_000, keluar: 2_640_000_000 },
        ],
      },
    ],
    activity: {
      title: 'Jurnal & Pembayaran Terbaru',
      subtitle: 'Transaksi buku besar',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'dokumen', label: 'Dokumen' },
        { key: 'keterangan', label: 'Keterangan' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', dokumen: 'JV-2026-12-0142', keterangan: 'Penyusutan alat & aset tetap', status: 'Posted' },
        { tanggal: '03 Des 2026', dokumen: 'PV-2026-0087', keterangan: 'Pembayaran termin CV Baja Perkasa', status: 'Lunas' },
      ],
    },
  },

  asset: {
    kpis: [
      { label: 'Total Aset', value: 384, delta: '+12 bulan ini', iconName: 'Package' },
      { label: 'Nilai Perolehan', value: 28_600_000_000, prefix: 'Rp', delta: 'Termasuk alat & kendaraan', iconName: 'Wallet' },
      { label: 'Nilai Buku', value: 19_400_000_000, prefix: 'Rp', delta: 'Setelah penyusutan', iconName: 'Calculator' },
      { label: 'Aset Rusak', value: 7, delta: 'Perlu perbaikan', iconName: 'ShieldAlert' },
    ],
    charts: [
      {
        title: 'Nilai Buku per Kategori',
        subtitle: 'Desember 2026',
        type: 'bar',
        unit: 'currency',
        axisKey: 'kategori',
        series: [{ key: 'nilai', label: 'Nilai Buku', color: C_PRIMARY }],
        data: [
          { kategori: 'Alat Berat', nilai: 9_800_000_000 },
          { kategori: 'Kendaraan', nilai: 4_150_000_000 },
          { kategori: 'Bangunan', nilai: 3_200_000_000 },
          { kategori: 'IT & Survey', nilai: 2_250_000_000 },
        ],
      },
    ],
    activity: {
      title: 'Aktivitas Aset Terbaru',
      subtitle: 'Mutasi dan perawatan',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'aset', label: 'Aset' },
        { key: 'lokasi', label: 'Lokasi' },
        { key: 'status', label: 'Kondisi', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', aset: 'Total Station Leica TS07', lokasi: 'Site Jembatan C', status: 'Baik' },
        { tanggal: '02 Des 2026', aset: 'Genset Cummins 150 kVA', lokasi: 'Workshop', status: 'Perlu Perawatan' },
      ],
    },
  },

  hris: {
    kpis: [
      { label: 'Total Karyawan', value: 186, delta: 'Kantor & staf proyek', iconName: 'Users' },
      { label: 'Hadir Hari Ini', value: 174, delta: '93,5% kehadiran', iconName: 'BadgeCheck' },
      { label: 'Cuti Berjalan', value: 8, delta: '2 menunggu approval', iconName: 'ClipboardList' },
      { label: 'Kontrak Segera Berakhir', value: 5, delta: 'Dalam 30 hari', iconName: 'ShieldAlert' },
    ],
    charts: [
      {
        title: 'Kehadiran Karyawan',
        subtitle: '6 bulan terakhir (%)',
        type: 'line',
        unit: 'percent',
        axisKey: 'bulan',
        series: [{ key: 'hadir', label: 'Kehadiran', color: C_PRIMARY }],
        data: [
          { bulan: 'Jul', hadir: 94.2 },
          { bulan: 'Agu', hadir: 95.1 },
          { bulan: 'Sep', hadir: 93.8 },
          { bulan: 'Okt', hadir: 96.0 },
          { bulan: 'Nov', hadir: 95.4 },
          { bulan: 'Des', hadir: 96.3 },
        ],
      },
    ],
    activity: {
      title: 'Aktivitas Kepegawaian Terbaru',
      subtitle: 'Absensi, cuti, dan kontrak',
      columns: [
        { key: 'tanggal', label: 'Tanggal' },
        { key: 'karyawan', label: 'Karyawan' },
        { key: 'aktivitas', label: 'Aktivitas' },
        { key: 'status', label: 'Status', align: 'right' },
      ],
      rows: [
        { tanggal: '04 Des 2026', karyawan: 'Andi Prasetyo', aktivitas: 'Pengajuan cuti tahunan', status: 'Menunggu' },
        { tanggal: '02 Des 2026', karyawan: 'Rizky Hidayat', aktivitas: 'Perpanjangan kontrak Site IT', status: 'Disetujui' },
      ],
    },
  },
}
