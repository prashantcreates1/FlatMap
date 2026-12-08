import type { CSSProperties } from 'react';
import { apartmentPriceLabel } from '../shared/model.ts';
import { visitorPanelAttributes } from '../shared/visitor-gallery.ts';
import { emptyFilters, hasVisitorFilters } from './visitor-filters.ts';
import type { VisitorFilters } from './visitor-filters.ts';

type Bounds = { min: number; max: number; step: number };

function RangeFilter({ name, bounds, lower, upper, format, change }: {
  name: string; bounds?: Bounds; lower?: number; upper?: number;
  format(value: number): string; change(edge: 'min' | 'max', value: number | undefined): void;
}) {
  if (!bounds) return null;
  const { min, max, step } = bounds;
  const low = lower ?? min;
  const high = upper ?? max;
  const percentages = max === min ? {} : {
    '--range-from': (low - min) / (max - min) * 100 + '%',
    '--range-to': (high - min) / (max - min) * 100 + '%',
  } as CSSProperties;

  return <fieldset className="visitor-range">
    <legend>{name}</legend>
    <div className="visitor-range-values"><span>{format(low)}</span>{low !== high && <span>{format(high)}</span>}</div>
    {min < max && <div className="visitor-range-track" style={percentages}>
      <input className={low === max ? 'range-thumb-front' : ''} type="range" min={min} max={max} step={step} value={low}
        aria-label={'Minimum ' + name.toLowerCase()} aria-valuetext={format(low)}
        onChange={event => {
          const next = Math.min(high, event.currentTarget.valueAsNumber);
          change('min', next === min ? undefined : next);
        }} />
      <input type="range" min={min} max={max} step={step} value={high}
        aria-label={'Maximum ' + name.toLowerCase()} aria-valuetext={format(high)}
        onChange={event => {
          const next = Math.max(low, event.currentTarget.valueAsNumber);
          change('max', next === max ? undefined : next);
        }} />
    </div>}
  </fieldset>;
}

export function VisitorFilterPanel({ filters, onChange, types, count, total, markings, onMarkings, sizeBounds, priceBounds, defaultOpen }: {
  filters: VisitorFilters; onChange(next: VisitorFilters): void; types: string[];
  count: number; total: number; markings: 'auto' | 'all' | 'hidden';
  onMarkings?(next: 'auto' | 'all' | 'hidden'): void; sizeBounds?: Bounds; priceBounds?: Bounds; defaultOpen?: boolean;
}) {
  const active = hasVisitorFilters(filters);
  return <details {...visitorPanelAttributes(defaultOpen)} className="visitor-filters visitor-surface">
    <summary>Filters{active && <span className="visitor-active-dot" aria-label="active filters" />}</summary>
    <div className="visitor-filter-body">
      <div className="visitor-filter-caption"><p aria-live="polite">{active ? count + ' of ' + total : total} apartments</p>
        {active && <button onClick={() => onChange(emptyFilters)}>Reset</button>}</div>
      {(types.length > 0 || filters.types.length > 0) && <div className="visitor-type-chips" aria-label="Apartment types">
        {[...new Set([...types, ...filters.types])].map(type => <button key={type} aria-pressed={filters.types.includes(type)}
          onClick={() => onChange({ ...filters, types: filters.types.includes(type) ?
            filters.types.filter(item => item !== type) : [...filters.types, type] })}>{type}</button>)}
      </div>}
      <RangeFilter name="Size (sq ft)" bounds={sizeBounds}
        lower={filters.minSize ? Number(filters.minSize) : undefined} upper={filters.maxSize ? Number(filters.maxSize) : undefined}
        format={value => value.toLocaleString('en-IN')}
        change={(edge, value) => onChange({ ...filters, [edge === 'min' ? 'minSize' : 'maxSize']: value?.toString() ?? '' })} />
      <RangeFilter name="Price" bounds={priceBounds}
        lower={filters.minPrice ? Math.round(Number(filters.minPrice) * 100_000) : undefined}
        upper={filters.maxPrice ? Math.round(Number(filters.maxPrice) * 100_000) : undefined}
        format={value => value === 0 ? '₹0' : apartmentPriceLabel({ min: value, max: null })}
        change={(edge, value) => onChange({ ...filters, [edge === 'min' ? 'minPrice' : 'maxPrice']: value === undefined ? '' : String(value / 100_000) })} />
      {onMarkings && <div className="visitor-markings" role="group" aria-label="Inventory markings">
        <span>Markings</span>
        {([['auto', 'Auto'], ['all', 'Show all'], ['hidden', 'Hide']] as const).map(([mode, label]) =>
          <button key={mode} aria-pressed={markings === mode} onClick={() => onMarkings(mode)}>{label}</button>)}
      </div>}
    </div>
  </details>;
}
