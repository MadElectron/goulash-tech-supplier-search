CREATE TABLE "ImportReview" (
  "id" TEXT NOT NULL,
  "sourceName" TEXT NOT NULL,
  "sourceUrl" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "rawData" JSONB NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ImportReview_sourceName_sourceUrl_key" ON "ImportReview"("sourceName", "sourceUrl");
