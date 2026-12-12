export interface Skin {
  id: string;
  name: string;
  bg: [string, string];
  ink: string;
  wood: [string, string, string]; // light, mid, dark
  inside: string;
  stripes: string[]; // painted bands on the cup, top to bottom
  ball: string;
  ballBand: string | null;
  string: string;
  glow: string | null;
}

export const SKINS: Skin[] = [
  {
    id: 'wood',
    name: 'Classic Wood',
    bg: ['#f6f2ea', '#e3ddd2'],
    ink: '#3a2a1a',
    wood: ['#e9c99a', '#cfa36b', '#9c7140'],
    inside: '#7a5530',
    stripes: [],
    ball: '#e8cfa6',
    ballBand: null,
    string: '#f4efe2',
    glow: null,
  },
  {
    id: 'rainbow',
    name: 'Rainbow',
    bg: ['#fff8e8', '#ffe2b8'],
    ink: '#2b2b2b',
    wood: ['#f3d6a8', '#dcb27c', '#a97b47'],
    inside: '#8d6234',
    stripes: ['#e53935', '#fdd835', '#4fc3f7'],
    ball: '#e8322b',
    ballBand: '#ffffff',
    string: '#ffffff',
    glow: null,
  },
  {
    id: 'party',
    name: 'Party Mode',
    bg: ['#2a0b4a', '#0b0420'],
    ink: '#ffffff',
    wood: ['#ff7ad9', '#e0369f', '#8e1764'],
    inside: '#3d0a2c',
    stripes: ['#39ff14', '#00e5ff'],
    ball: '#fff35c',
    ballBand: '#ff3df2',
    string: '#00e5ff',
    glow: '#ff3df2',
  },
];
