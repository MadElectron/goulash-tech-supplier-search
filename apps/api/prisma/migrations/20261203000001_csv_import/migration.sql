CREATE TABLE "CsvImportRecord" (
  "id" TEXT NOT NULL,
  "sourceName" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CsvImportRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CsvImportRecord_sourceName_externalId_key" ON "CsvImportRecord"("sourceName", "externalId");
ALTER TABLE "CsvImportRecord" ADD CONSTRAINT "CsvImportRecord_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
