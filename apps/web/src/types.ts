export interface Category {
  id?: string;
  slug: string;
  name: string;
}
export interface Region {
  id: string;
  name: string;
}
export interface Contact {
  type: 'PHONE' | 'EMAIL' | 'WEBSITE' | 'TELEGRAM';
  value: string;
  label: string | null;
  isPrimary: boolean;
}
export interface Offer {
  id: string;
  name: string;
  priceFrom: string | null;
  priceUnit: string | null;
  category: Category | null;
}
export interface Supplier {
  id: string;
  name: string;
  type: string;
  city: string | null;
  region: string | null;
  matchingOffers: Offer[];
  deliveryRegions: Region[];
  supplierCategories: Category[];
  minOrderValue: string | null;
  minOrderUnit: string | null;
  deliveryTerms: string | null;
  website: string | null;
  contacts: Contact[];
  certificates: { status: 'UNVERIFIED' | 'DECLARED' | 'VERIFIED'; count: number };
  source: { name: string; url: string; collectedAt: string };
}
export interface SearchResult {
  items: Supplier[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface AvailabilityFilters {
  hasContacts: boolean;
  hasPrice: boolean;
  hasDelivery: boolean;
  hasDocuments: boolean;
}
export type SupplierFilters = AvailabilityFilters & {
  category: string;
  regionId: string;
  page: number;
};
