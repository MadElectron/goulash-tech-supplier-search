CREATE TABLE "CsvReview" (
  "id" TEXT NOT NULL, "sourceName" TEXT NOT NULL, "externalId" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL, "sourceUrl" TEXT NOT NULL, "rawData" JSONB NOT NULL,
  "reason" TEXT NOT NULL, "supplierId" TEXT, "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
  "decision" JSONB, "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "decidedAt" TIMESTAMP(3),
  CONSTRAINT "CsvReview_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "CsvImportRecord" ADD COLUMN "createdSupplier" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX "CsvReview_sourceName_externalId_contentHash_key" ON "CsvReview"("sourceName", "externalId", "contentHash");
ALTER TABLE "CsvReview" ADD CONSTRAINT "CsvReview_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
