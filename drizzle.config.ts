import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './src/db/control/schema.ts',
  out: './drizzle/control',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgresql://krevia:krevia_secret@localhost:5432/krevia_erp',
  },
  schemaFilter: ['public'],
})
