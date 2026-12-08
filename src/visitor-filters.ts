import type { Section } from '../shared/model.ts';

export type VisitorFilters = {
  types: string[];
  minSize: string;
  maxSize: string;
  minPrice: string;
  maxPrice: string;
};

export const emptyFilters: VisitorFilters = { types: [], minSize: '', maxSize: '', minPrice: '', maxPrice: '' };

export function hasVisitorFilters(filters: VisitorFilters) {
  return Boolean(filters.types.length || filters.minSize || filters.maxSize || filters.minPrice || filters.maxPrice);
}

export function matchesVisitorFilters(apartment: Section, filters: VisitorFilters) {
  if (filters.types.length && !filters.types.includes(apartment.apartmentType)) return false;
  const size = apartment.apartmentSizeSqFt;
  if ((filters.minSize || filters.maxSize) && (size == null ||
    size < (filters.minSize ? Number(filters.minSize) : 0) || size > (filters.maxSize ? Number(filters.maxSize) : Infinity))) return false;
  if (filters.minPrice || filters.maxPrice) {
    const price = apartment.apartmentPrice;
    const min = filters.minPrice ? Math.round(Number(filters.minPrice) * 100_000) : 0;
    const max = filters.maxPrice ? Math.round(Number(filters.maxPrice) * 100_000) : Infinity;
    if (!price || !('min' in price) || min > max || price.min > max || (price.max ?? price.min) < min) return false;
  }
  return true;
}
