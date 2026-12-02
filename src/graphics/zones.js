import * as THREE from 'three';

// Every 1,000 m the light changes, so long runs visibly move through the day.
export const ZONES = [
  { name: 'MORNING TRAIL', sky: '#bbcbb0', hemi: '#fff0cc', sun: '#fff1cf', sunI: 3.4, hemiI: 2.4 },
  { name: 'GOLDEN HOUR', sky: '#e8c08c', hemi: '#ffd9a0', sun: '#ffc27a', sunI: 3.6, hemiI: 2.2 },
  { name: 'DUSK FOREST', sky: '#a98fa6', hemi: '#e9c6d8', sun: '#ff9d7a', sunI: 2.6, hemiI: 2.0 },
  {
    name: 'MOONLIT EXPRESS',
    sky: '#5d7690',
    hemi: '#b8d0ee',
    sun: '#cfe0ff',
    sunI: 2.0,
    hemiI: 1.9,
  },
].map((z) => ({
  ...z,
  sky: new THREE.Color(z.sky),
  hemi: new THREE.Color(z.hemi),
  sun: new THREE.Color(z.sun),
}));
