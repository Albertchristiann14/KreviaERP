# Krevia ERP — Multi-Tenant SaaS Konstruksi (Fase 1 & Fase 2)

Sistem ERP multi-tenant **Krevia** (*by Krevia Digital*) berbasis **Next.js 15 (App Router)**, **PostgreSQL (Schema-per-Tenant)**, **Drizzle ORM**, **Tailwind CSS**, dan **shadcn/ui** untuk perusahaan konstruksi.

---

## 1. Arsitektur Singkat

- **Dua Aplikasi dalam Satu Codebase**:
  - **Krevia Console** (`src/app/(console)/console/...`): panel khusus developer pada host `console.localhost:3000`.
  - **Aplikasi Tenant** (`src/app/(tenant)/tenant/...`): workspace perusahaan pada host `<slug>.localhost:3000` atau domain kustom.
  - [src/middleware.ts](file:///d:/Perkuliahan/Krevia/Krevia/src/middleware.ts) membaca header `Host`, memisahkan Console vs Tenant, dan menolak domain tidak dikenal atau tenant berstatus `dihentikan`.
- **Isolasi Data Schema-per-Tenant (PostgreSQL)**:
  - Schema `public` menyimpan **control plane** (`tenants`, `tenant_domains`, `plans`, `plan_modules`, `modules`, `module_features`, `tenant_modules`, `subscriptions`, `invoices`, `console_users`, `audit_logs`).
  - Setiap perusahaan memiliki schema sendiri `tenant_<slug>` dengan pencatatan versi migrasi di tabel `schema_migrations`.
  - Seluruh query tenant wajib melalui `withTenant(tenant, fn)` di [src/db/tenant-context.ts](file:///d:/Perkuliahan/Krevia/Krevia/src/db/tenant-context.ts) yang menjalankan `SET LOCAL search_path TO tenant_<slug>, public`.
- **Penegakan Akses & Mutasi Server** ([src/lib/access.ts](file:///d:/Perkuliahan/Krevia/Krevia/src/lib/access.ts), [src/lib/mutate.ts](file:///d:/Perkuliahan/Krevia/Krevia/src/lib/mutate.ts)):
  - `executeTenantMutation` mengeksekusi validasi sesi, `assertModuleAccess` (modul aktif global, paket/override, RBAC aksi, status `suspended`), validasi Zod, transaksi DB via `withTenant()`, dan penanganan `OptimisticLockError` (409) / `BusinessRuleError` (422).

---

## 2. Alur Kerja Fase 2 (Buat Proyek sampai RAB Disetujui)

1. **Pengaturan Tenant & RBAC** (`/tenant/settings` & modul **Keamanan & Akses**):
   - Lengkapi profil perusahaan (nama, NPWP, alamat, telepon, email) untuk kop surat PDF.
   - Konfigurasi format penomoran otomatis (`{KODE}/{PERUSAHAAN}/{TAHUN}/{BULAN}/{URUT:4}`), template cetak RAB (`ringkas` / `rinci`, teks terbilang, urutan penandatangan), serta alur approval berjenjang nominal di modul **Workflow & Approval**.
2. **Master Data Management**:
   - Kelola Perusahaan/Cabang, Departemen, Jabatan, Customer/Owner, Vendor/Subkon, Material, Satuan, Kategori Biaya, Pajak (PPN/PPh dinamis tanpa hardcode), dan Rekening Bank — lengkap dengan impor Excel.
3. **Pembuatan Proyek, WBS, Jadwal, & S-Curve** (modul **Project Management**):
   - Buat proyek baru (kode otomatis, owner, nilai kontrak, periode, retensi, DP, PPN).
   - Susun **WBS bertingkat** dengan validasi bobot anak total **100%** terhadap induknya, pantau **Gantt** + **Milestone**, dan input progres mingguan/bulanan yang otomatis menghitung **S-Curve** rencana vs realisasi.
4. **Master Harga Dasar, AHSP, BOQ, & RAB** (modul **RAB & Estimasi Biaya**):
   - Kelola **Master Harga Dasar** (bahan, upah, alat) dan susun **Master AHSP** (koefisien x harga dasar) dengan sumber referensi bebas (*Permen PUPR*, *SNI*, *Internal*).
   - Buat dokumen **RAB** untuk proyek, isi item BOQ secara manual atau melalui **Import Wizard Fleksibel** (upload Excel/CSV, pemetaan kolom custom, deteksi header bagian, simpan template mapping).
   - Hitung otomatis subtotal langsung, overhead & profit (%), PPN (%), pembulatan, bobot %, serta rekap per kategori biaya.
5. **Pengajuan, Approval, Budget Terkunci, & Cetak**:
   - Ajukan RAB ke **Inbox Approval**; approver menyetujui/mengembalikan/menolak sesuai jenjang nominal (mendukung delegasi).
   - Setelah **Disetujui**, RAB otomatis berstatus **Budget Aktif Terkunci (`locked_at`)** dan tidak dapat diedit langsung (perubahan dilakukan lewat **Revisi RAB** versi baru + alasan + approval ulang).
   - Cetak & ekspor RAB atau Ringkasan Proyek ke **PDF** (dengan kop perusahaan, terbilang, dan tanda tangan approver) maupun **Excel (.xlsx)**.

---

## 3. Keputusan Desain Penting

- **Fixed-Point Financial Math (`NUMERIC(20,2)` & `NUMERIC(20,4)`)**: Seluruh kalkulasi uang dan koefisien menggunakan integer skala `100` / `10000` di [src/lib/decimal.ts](file:///d:/Perkuliahan/Krevia/Krevia/src/lib/decimal.ts) di sisi server (tidak pernah menggunakan `float` atau mempercayai total dari klien).
- **Optimistic Locking (`version`)**: Dokumen proyek, progres, dan RAB memakai pengecekan `WHERE id = ... AND version = ...` untuk mencegah dua pengguna saling menimpa perubahan.
- **Penomoran Anti-Race Condition**: `nextDocumentNumber()` di [src/lib/numbering.ts](file:///d:/Perkuliahan/Krevia/Krevia/src/lib/numbering.ts) mengunci baris `document_sequences` menggunakan `SELECT ... FOR UPDATE` dalam transaksi DB.
- **Storage Provider Terabstraksi**: Lampiran file disimpan per tenant di disk lokal melalui interface `StorageProvider` ([src/lib/storage.ts](file:///d:/Perkuliahan/Krevia/Krevia/src/lib/storage.ts)) dengan validasi tipe, ukuran, dan kuota storage tenant agar mudah dipindahkan ke S3/R2.
- **Import & Cetak Adaptif**: Format Excel/CSV klien yang beragam ditangani lewat column mapping yang dapat disimpan per tenant (`import_mapping_templates`), dan layout cetak PDF dikendalikan oleh `print_config`.

---

## 3B. Alur Kerja & Keputusan Desain Fase 3 (Vendor, Procurement, & Inventory)

- **Alur Utama**: `RAB disetujui` → `Material Request (MR)` → `Purchase Request (PR)` (cek Budget Control) → `RFQ & Perbandingan Penawaran` → `Purchase Order (PO)` (validasi vendor & pajak dinamis) → `Penerimaan Barang (GRN)` → `Stok Gudang / Direct Site` → `Pemakaian Material` → `Budget vs Realisasi` & `accounting_outbox`.
- **Ledger Stok Immutable (`stock_movements`)**: Saldo persediaan tidak pernah diedit manual; seluruh mutasi (Saldo Awal, GRN, Retur, Pemakaian, Transfer, Opname, Reversal) bersifat *append-only* dengan penguncian transaksi per `(gudang, material)` dan mendukung dual satuan.
- **Valuasi Persediaan (Average Cost & FIFO)**: Dikonfigurasi per tenant dan otomatis dikunci setelah transaksi pertama tercatat (perubahan hanya oleh `super_admin` dengan alasan wajib & audit trail).
- **Budget Control & Pengecualian**: PR dan PO divalidasi terhadap budget RAB aktif (dikurangi *committed* PO dan *realisasi* `project_cost_entries`). Proyek tanpa RAB disetujui diblokir, dan kelebihan budget dapat melalui alur **Permohonan Pengecualian Budget**.
- **Segregation of Duties & Concurrency Lock**: Pembuat dokumen tidak dapat menyetujui dokumennya sendiri pada `processApprovalAction`, dan posting GRN menggunakan `SELECT ... FOR UPDATE` untuk mencegah stok ganda.
- **Jembatan Finance (`project_cost_entries` & `accounting_outbox`)**: Setiap posting biaya mencatat ledger biaya proyek (*append-only*) serta menulis event outbox untuk dikonsumsi modul Finance Fase 4.

## 3C. Alur Kerja & Keputusan Desain Fase 4 (Finance & Akuntansi)

- **Alur Utama**: `GRN / Pemakaian / Opname` → `accounting_outbox` (consumer idempotent) → `Jurnal Otomatis` → `Invoice Vendor (Three-Way Matching)` → `Approval & Pembayaran (Batch CSV)` → `Kas & Bank / Rekonsiliasi` → `Laporan Keuangan & Rekonsiliasi Antar Modul` → `Tutup Periode & Tahun`.
- **Buku Besar Immutable (`journal_entries` & `journal_lines`)**: Jurnal yang sudah diposting bersifat *append-only* dan dijaga hingga level trigger database PostgreSQL (`UPDATE` dan `DELETE` ditolak). Koreksi hanya dilakukan melalui jurnal pembalik (*reversal*) dengan alasan wajib dan referensi ke jurnal asal.
- **Consumer Outbox Idempotent**: Memproses event `accounting_outbox` dalam transaksi DB dengan penguncian baris (`FOR UPDATE SKIP LOCKED`), memastikan satu event tidak pernah dijurnal dua kali, dan mengarahkan kegagalan pemetaan ke antrean *Gagal Jurnal* untuk diperbaiki dan diproses ulang.
- **Pemetaan Akun & Periode Akuntansi**: Seluruh akun otomatis (persediaan, GRNI, hutang, PPN, beban proyek, selisih) dikonfigurasi via Account Mapping & tabel konfigurasi pajak, serta posting ditolak di server jika periode bulanan berstatus tertutup.
- **Biaya Proyek, PSAK 72, & Alokasi Overhead**: Laporan biaya proyek bersumber langsung dari buku besar dan direkonsiliasi dengan `project_cost_entries`, dilengkapi pengakuan pendapatan periodik (`physical_progress` dan `cost_to_cost`, bertanda *perlu validasi akuntan/PSAK 72*) serta alokasi overhead proyek.

## 3D. Alur Kerja & Keputusan Desain Fase 5 (Kontrak Owner, Subkon, Opname, Termin, VO & Addendum)

- **Alur Utama**: `Kontrak Owner` → `Kontrak Subkon (SPK + Budget Control + Jaminan)` → `Opname Progres` → `Termin / Sertifikat Pembayaran & Faktur Termin` → `accounting_outbox` (Jurnal Otomatis AP/AR) → `Pembayaran` → `Retensi & Denda` → `Variation Order & Addendum (+ Versi RAB Draft)` → `Serah Terima PHO / FHO`.
- **Nilai Kontrak Efektif**: Selalu dihitung dari `nilai_kontrak_awal + total_addendum` yang disetujui (tidak diketik manual), dan akumulasi tagihan/opname dikunci & divalidasi di server (`SELECT ... FOR UPDATE` pada `owner_contracts`).
- **Rumus Termin Baku**: `Nilai Periode Ini = Kumulatif − Sebelumnya`, dikurangi `Uang Muka (%)` proporsional, `Retensi (%)`, serta `Potongan Lain` (denda keterlambatan & free issue material dari Inventory) `= DPP`, ditambah `PPN`, dikurangi `PPh` (tarif dari konfigurasi `master_taxes`, bertanda *perlu divalidasi akuntan/konsultan pajak*).
- **Aturan Pendapatan vs Faktur Termin**: Kontrak Owner default memakai mode `close_unbilled_ar` — saat Faktur Termin disetujui, jurnal menutup akun `Aset Kontrak / Unbilled AR` yang sebelumnya diakui melalui Pengakuan Pendapatan Periodik PSAK 72 (Fase 4) sebelum mengakui selisihnya sebagai pendapatan, sehingga pendapatan tidak terhitung ganda.
- **Retensi & Perubahan RAB via Addendum**: Saldo retensi dihitung dari `total retensi dipotong − total pencairan retensi disetujui`; penerbitan Addendum Owner otomatis membuat versi RAB baru berstatus `DRAFT` agar budget resmi hanya berubah setelah approval RAB (Fase 2).

## 3E. Alur Kerja & Keputusan Desain Fase 6 (PWA Lapangan, Laporan Harian, Dokumen Proyek, QC, K3, & Alat Berat)

- **PWA Lapangan Offline-First (`/m/...`)**: Menggunakan Service Worker (`public/sw.js`), Web App Manifest (`public/manifest.webmanifest`), dan IndexedDB (`src/lib/offline-db.ts`) untuk menyimpan draf dan antrean sinkronisasi (`client_id` UUID idempoten). Foto dikompres di sisi klien dengan metadata cap waktu & GPS (`src/lib/photo-compress.ts`), dokumen terkunci di server menolak timpa diam-diam (`409 Conflict`), dan tenant berstatus `suspended` otomatis diblokir untuk mutasi.
- **Laporan Harian & Mingguan**: Satu laporan per proyek per tanggal (`daily_reports`) yang dapat diverifikasi dan dikunci; koreksi dilakukan lewat revisi ber-alasan (`is_revision`, `parent_report_id`).
- **Dokumen Proyek**: Pengendalian revisi gambar (`project_drawings` dengan penandaan otomatis `superseded`), Transmittal, RFI (dapat ditautkan ke Variation Order), Submittal/Shop Drawing, Notulen, dan Korespondensi.
- **QC Lapangan**: Template checklist mutu (*contoh, sesuaikan dengan spesifikasi proyek*), Inspeksi Pekerjaan, QC Hold Point yang menahan progres WBS melebihi ambang tanpa inspeksi lulus, Punch List, NCR, dan Uji Material.
- **K3 Konstruksi (HSE)**: Pelaporan Insiden & Near-miss dengan penyamaran otomatis data cedera personal (`korbanNama`, `bagianTubuhCedera`, `tingkatCedera`) di sisi server bagi peran tanpa izin `approve` K3 maupun pada ringkasan direksi/ekspor, Inspeksi K3, Izin Kerja (PTW + JSA), Registri Pekerja & Sertifikat, Toolbox Meeting, APD, serta perhitungan LTIFR/TRIR (*validasi dengan ahli K3/regulasi*).
- **Manajemen & Biaya Alat Berat**: Registrasi alat, penugasan proyek, catatan Hour Meter (validasi anti-mundur & deteksi lonjakan anomali), log BBM & spare part maintenance yang memotong stok Inventory secara otomatis (`material_issues`), operator & SIO, serta pembebanan biaya alat periodik (`equipment_periodic_charges`) yang masuk ke `project_cost_entries` (kategori `alat`) dan dijurnal otomatis lewat `accounting_outbox` (`equipment_charge_posted`, *perlu divalidasi akuntan*).

---

## 4. Langkah Menjalankan (Lokal)

1. **Salin environment & install dependencies**:
   ```powershell
   copy .env.example .env
   npm install
   ```
2. **Siapkan PostgreSQL** (via Docker `npm run db:up` atau PostgreSQL lokal di port `5432`), lalu jalankan migrasi & seed:
   ```powershell
   npm run db:migrate
   npm run db:seed
   npm run db:migrate:tenants
   ```
3. *(Opsional)* **Seed Data Contoh Konstruksi Realistis** (khusus tenant seed `bangunjaya`):
   ```powershell
   npm run db:seed:sample
   npm run db:seed:sample:fase3
   npm run db:seed:sample:fase4
   npm run db:seed:sample:fase5
   ```
4. **Jalankan Server Development**:
   ```powershell
   npm run dev
   ```
5. **Jalankan Pengujian**:
   ```powershell
   npm test                # Unit test Vitest (AHSP, RAB, WBS, penomoran, approval, RBAC/lock)
   npm run typecheck       # TypeScript check
   npm run test:isolation  # Integration test isolasi schema & akses modul (butuh DB aktif)
   npm run test:fase2      # Integration test Fase 2: isolasi, izin, lock, RAB terkunci (butuh DB aktif)
   npm run test:fase3      # Integration test Fase 3: GRN concurrency, stok, izin gudang, rekonsiliasi (butuh DB aktif)
   npm run test:fase4      # Integration test Fase 4: trigger immutability, periode tertutup, isolasi jurnal, outbox (butuh DB aktif)
   npm run test:fase5      # Integration test Fase 5: opname, batas kontrak efektif, addendum RAB draft, retensi, isolasi (butuh DB aktif)
   ```

---

## 5. Daftar URL Lokal & Kredensial Dummy

Browser modern otomatis me-resolve `*.localhost` tanpa perlu mengedit file `hosts`.

| Aplikasi | URL Lokal | Email | Password |
| :--- | :--- | :--- | :--- |
| **Krevia Console (Developer)** | `http://console.localhost:3000` | `developer@krevia.id` | `Krevia123!` |
| **PT Bangun Jaya Konstruksi** (`aktif`, Professional) | `http://bangunjaya.localhost:3000` | `admin@bangunjaya.test` | `Krevia123!` |
| **PT Nusa Marga Persada** (`trial`, Starter + override Alat Berat) | `http://nusamarga.localhost:3000` | `admin@nusamarga.test` | `Krevia123!` |
| **PT Mitra Teknik Utama** (`jatuh_tempo`, Enterprise) | `http://mitrateknik.localhost:3000` | `admin@mitrateknik.test` | `Krevia123!` |

User peran lain per tenant juga tersedia: `pm@<slug>.test`, `finance@<slug>.test`, `site@<slug>.test` (password: `Krevia123!`).

---

## 6. Langkah Menuju Produksi VPS

1. **Reverse Proxy & On-Demand TLS (Caddy)**:
   - Gunakan **Caddy** di depan Next.js (`reverse_proxy localhost:3000`) dengan `on_demand_tls` yang memanggil endpoint verifikasi domain (`ask https://console.krevia.id/api/internal/resolve-tenant`).
2. **Backup per Schema (`pg_dump -n`)**:
   - Backup control plane: `pg_dump -n public $DATABASE_URL > backup_public.sql`
   - Backup per perusahaan: `pg_dump -n tenant_bangunjaya $DATABASE_URL > backup_bangunjaya.sql`
3. **Monitoring Storage & Migrasi ke Object Storage (S3 / Cloudflare R2 / MinIO)**:
   - Implementasikan `StorageProvider` untuk S3-compatible bucket dengan prefix `<tenant_slug>/...` dan signed URL berjangka waktu.
