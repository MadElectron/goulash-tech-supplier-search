ALTER TABLE "SupplierFieldObservation" ADD COLUMN "observedValue" JSONB;

-- Restricted or unobserved information must not be stored as a retrieved value.
ALTER TABLE "SupplierFieldObservation" ADD CONSTRAINT "observation_value_requires_available"
CHECK ("availability" = 'AVAILABLE' OR "observedValue" IS NULL);
