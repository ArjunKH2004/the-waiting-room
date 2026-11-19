// Preset characters: fixed, complete appearances chosen from a gallery. A look that is a
// preset is just { preset: id }; it can't be customised. The label is only shown in the
// character editor - it never replaces the player's own name.
// `base` is the nearest ordinary look, used for anything a preset doesn't draw itself.
export const PRESETS = [
  { id: 'darkknight', label: 'Dark Knight', base: { skin: 'light', hair: 'none', outfit: 'suit', outfitColor: 'charcoal' } },
  { id: 'heisenberg', label: 'Heisenberg', base: { skin: 'light', hair: 'none', outfit: 'raincoat', outfitColor: 'mustard' } },
  { id: 'harwood', label: 'Harwood Butcher', base: { skin: 'tan', hair: 'swept', hairColor: 'espresso', outfit: 'tee', outfitColor: 'teal' } },
  { id: 'spidey', label: 'Spidey', base: { skin: 'light', hair: 'none', outfit: 'tracksuit', outfitColor: 'rust' } },
  { id: 'steve', label: 'Steve', base: { skin: 'warm', hair: 'short', hairColor: 'espresso', outfit: 'tee', outfitColor: 'teal' } },
  { id: 'mj', label: 'MJ', base: { skin: 'olive', hair: 'curly', hairColor: 'black', outfit: 'jacket', outfitColor: 'rust' } },
  { id: 'pirateking', label: 'Pirate King', base: { skin: 'light', hair: 'spiky', hairColor: 'black', outfit: 'cardigan', outfitColor: 'rust' } },
  { id: 'namo', label: 'NaMo', base: { skin: 'tan', hair: 'short', hairColor: 'white', outfit: 'cardigan', outfitColor: 'mustard' } },
];
export const PRESET_IDS = PRESETS.map((p) => p.id);
export const presetById = (id) => PRESETS.find((p) => p.id === id) || null;
