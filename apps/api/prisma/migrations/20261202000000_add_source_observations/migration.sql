CREATE TYPE "SourceCollectionStatus" AS ENUM ('SUCCESS', 'NEEDS_REVIEW', 'ERROR');
CREATE TYPE "FieldAvailability" AS ENUM ('AVAILABLE', 'NOT_FOUND', 'PAYWALLED', 'AUTH_REQUIRED', 'UNKNOWN');
CREATE TYPE "ObservedField" AS ENUM ('PRICE', 'MIN_ORDER', 'PHONE', 'EMAIL', 'WEBSITE', 'DELIVERY_TERMS', 'DELIVERY_REGIONS', 'CERTIFICATES');

CREATE TABLE "SourceRecord" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "externalId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3) NOT NULL,
    "status" "SourceCollectionStatus" NOT NULL DEFAULT 'SUCCESS',
    CONSTRAINT "SourceRecord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SupplierFieldObservation" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "offerId" TEXT,
    "field" "ObservedField" NOT NULL,
    "availability" "FieldAvailability" NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    CONSTRAINT "SupplierFieldObservation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SourceRecord_sourceName_externalId_idx" ON "SourceRecord"("sourceName", "externalId");
CREATE UNIQUE INDEX "SourceRecord_id_supplierId_key" ON "SourceRecord"("id", "supplierId");
CREATE UNIQUE INDEX "SourceRecord_supplierId_sourceUrl_key" ON "SourceRecord"("supplierId", "sourceUrl");
CREATE INDEX "SupplierFieldObservation_supplierId_field_idx" ON "SupplierFieldObservation"("supplierId", "field");
CREATE INDEX "SupplierFieldObservation_sourceId_supplierId_idx" ON "SupplierFieldObservation"("sourceId", "supplierId");
CREATE INDEX "SupplierFieldObservation_offerId_supplierId_idx" ON "SupplierFieldObservation"("offerId", "supplierId");
CREATE UNIQUE INDEX "ProductOffer_id_supplierId_key" ON "ProductOffer"("id", "supplierId");

ALTER TABLE "SourceRecord" ADD CONSTRAINT "SourceRecord_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierFieldObservation" ADD CONSTRAINT "SupplierFieldObservation_sourceId_supplierId_fkey" FOREIGN KEY ("sourceId", "supplierId") REFERENCES "SourceRecord"("id", "supplierId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierFieldObservation" ADD CONSTRAINT "SupplierFieldObservation_offerId_supplierId_fkey" FOREIGN KEY ("offerId", "supplierId") REFERENCES "ProductOffer"("id", "supplierId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing source metadata is preserved without claiming that its fields were verified.
INSERT INTO "SourceRecord" ("id", "supplierId", "sourceName", "sourceUrl", "collectedAt", "status")
SELECT 'legacy:' || "id", "id", "sourceName", "sourceUrl", "sourceCollectedAt", 'NEEDS_REVIEW'
FROM "Supplier";
