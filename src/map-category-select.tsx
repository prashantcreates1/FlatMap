import { mapCategories } from '../shared/model.ts';
import { categoryAppearance, categoryTitle, type MapPresentation } from '../shared/visitor-gallery.ts';

type Category = typeof mapCategories[number];

export function MapCategorySelect({ category, customCategory, presentation, allowRoad, onChange }: {
  category: Category;
  customCategory?: string;
  presentation?: MapPresentation;
  allowRoad?: boolean;
  onChange: (category: Category, customCategory?: string) => void;
}) {
  const namedCategories = Object.keys(presentation?.categories ?? {}).filter(name =>
    name !== 'Project' && name !== 'Uncategorized' && !mapCategories.some(item => item === name));
  const selectedName = category === 'Custom' && namedCategories.includes(customCategory ?? '') ? customCategory : undefined;

  return <select value={selectedName ? 'named:' + selectedName : category} onChange={event => {
    const value = event.target.value;
    const selected = mapCategories.find(item => item === value);
    if (selected) onChange(selected, selected === 'Custom' && !selectedName ? customCategory : undefined);
    else onChange('Custom', value.slice('named:'.length));
  }}>
    {mapCategories.filter(item => allowRoad || item !== 'Road').map(item => {
      const deleted = item !== 'Custom' && categoryAppearance(presentation, item)?.deleted;
      if (deleted && item !== category) return null;
      return <option key={item} value={item} disabled={deleted}>
        {item === 'Custom' ? 'Custom' : deleted ? 'Uncategorized' : categoryTitle(presentation, item)}
      </option>;
    })}
    {namedCategories.map(name => {
      const deleted = categoryAppearance(presentation, name)?.deleted;
      if (deleted && name !== selectedName) return null;
      return <option key={name} value={'named:' + name} disabled={deleted}>
        {deleted ? 'Uncategorized' : categoryTitle(presentation, name)}
      </option>;
    })}
  </select>;
}

export function usesFreeTextCategory(presentation: MapPresentation | undefined, customCategory: string | undefined) {
  return !customCategory || customCategory === 'Project' || customCategory === 'Uncategorized' ||
    mapCategories.some(item => item === customCategory) || !categoryAppearance(presentation, customCategory);
}
