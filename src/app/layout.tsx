import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import { Toaster } from 'sonner'
import { PwaRegisterAndInstall } from '@/components/krevia/pwa/PwaRegisterAndInstall'
import './globals.css'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Krevia — ERP Konstruksi Multi-Tenant by Krevia Digital',
  description: 'Satu sistem untuk seluruh bisnis konstruksi Anda.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/krevia-logo.png',
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="id" className={inter.variable}>
      <body className="min-h-screen bg-page text-ink font-sans antialiased">
        {children}
        <PwaRegisterAndInstall />
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  )
}
