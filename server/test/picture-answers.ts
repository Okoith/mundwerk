// The ten dishes of design/illustrationen/probelauf/, written by hand as Claude would
// answer. They show what the blocks can do, without a call of the paid API.
import type { Layer, Scene } from '../src/picture-scene.ts';

const layer = (block: Layer['block'], changes: Partial<Layer> = {}): Layer => ({ block, tone: 'own', count: 1, size: 'normal', place: 'all', ...changes });
const answer = (ground: Scene['ground'], vessel: Partial<Scene['vessel']>, layers: Layer[], cutlery: Scene['cutlery'] = 'none') => ({
  fits: true,
  ground,
  vessel: { kind: 'plate', tone: 'cream', filling: 'none', ...vessel } as Scene['vessel'],
  cutlery,
  layers,
});

export const ANSWERS: Record<string, ReturnType<typeof answer>> = {
  Lasagne: answer({ pattern: 'cloth', tone: 'green' }, { kind: 'baking-dish', tone: 'red', filling: 'tomato' }, [
    layer('gratin'),
    layer('cuts'),
    layer('leaves', { count: 3, place: 'middle' }),
  ]),
  Linseneintopf: answer({ pattern: 'wood', tone: 'brown' }, { kind: 'bowl', tone: 'blue', filling: 'brown' }, [
    layer('lentils', { count: 150 }),
    layer('cubes', { count: 10, tone: 'butter', size: 'small' }),
    layer('carrot-slices', { count: 8 }),
    layer('sausage-slices', { count: 6 }),
    layer('chopped-herbs', { count: 30 }),
  ], 'spoon'),
  'Schnitzel mit Bratkartoffeln': answer({ pattern: 'cloth', tone: 'red' }, {}, [
    layer('fried-potatoes', { count: 15, place: 'bottom' }),
    layer('cutlets', { place: 'top' }),
    layer('lemon-slices', { place: 'top' }),
    layer('chopped-herbs', { count: 12, place: 'bottom' }),
    layer('leaves', { count: 2, place: 'right', size: 'small' }),
  ], 'fork'),
  Käsekuchen: answer({ pattern: 'wood', tone: 'green' }, {}, [layer('cakes')]),
  'Griechischer Salat': answer({ pattern: 'wood', tone: 'yellow' }, { kind: 'bowl', filling: 'lime' }, [
    layer('salad-leaves', { count: 10 }),
    layer('cucumber-slices', { count: 10 }),
    layer('tomato-wedges', { count: 8 }),
    layer('cubes', { count: 8 }),
    layer('olives', { count: 8 }),
    layer('onion-rings', { count: 6 }),
    layer('chopped-herbs', { count: 20 }),
  ], 'spoon'),
  Shakshuka: answer({ pattern: 'cloth', tone: 'beige' }, { kind: 'pan', tone: 'dark', filling: 'tomato' }, [
    layer('pepper-strips', { count: 15, tone: 'orange' }),
    layer('pepper-strips', { count: 12 }),
    layer('fried-eggs', { count: 4 }),
    layer('cubes', { count: 6, size: 'small' }),
    layer('chopped-herbs', { count: 45 }),
  ]),
  'Spaghetti Bolognese': answer({ pattern: 'wood', tone: 'green' }, {}, [
    layer('noodles'),
    layer('sauce', { place: 'middle' }),
    layer('mince', { count: 60, place: 'middle' }),
    layer('grated-cheese', { count: 20, place: 'middle' }),
    layer('leaves', { count: 2, place: 'middle' }),
  ], 'fork'),
  'Pfannkuchen mit Beeren': answer({ pattern: 'cloth', tone: 'green' }, {}, [
    layer('pancakes'),
    layer('sauce', { tone: 'gold', place: 'inner' }),
    layer('butter-pats'),
    layer('berries', { count: 6, place: 'inner' }),
    layer('raspberries', { count: 5, place: 'inner' }),
    layer('leaves', { count: 2, place: 'top', size: 'small' }),
  ], 'fork'),
  'Pizza Margherita': answer({ pattern: 'wood', tone: 'brown' }, { kind: 'none' }, [
    layer('pizzas'),
    layer('melted-cheese', { count: 10, place: 'inner' }),
    layer('leaves', { count: 6, place: 'inner' }),
  ]),
  'Rinderroulade mit Rotkohl und Klößen': answer({ pattern: 'cloth', tone: 'beige' }, {}, [
    layer('sauce', { tone: 'brown', place: 'top' }),
    layer('roulades', { count: 2, place: 'top' }),
    layer('dumplings', { count: 2, place: 'bottom-left' }),
    layer('cabbage-strands', { count: 60, place: 'bottom-right' }),
    layer('chopped-herbs', { count: 12, place: 'bottom-left' }),
    layer('leaves', { count: 2, place: 'top', size: 'small' }),
  ]),
};

const cloth = (tone: Scene['ground']['tone']) => ({ pattern: 'cloth', tone }) as const;

/**
 * What went wrong in the trial with the real Claude (2.1.0). Vessel, blocks, numbers and
 * places as far as they were noted down, the rest is filled in by hand.
 */
export const MISTAKES: Record<string, ReturnType<typeof answer>> = {
  'Pizza Margherita': answer(cloth('green'), { kind: 'board' }, [
    layer('pizzas', { place: 'middle' }),
    layer('melted-cheese', { count: 8, place: 'inner' }),
    layer('leaves', { count: 8, place: 'inner' }),
  ]),
  Käsekuchen: answer(cloth('blue'), {}, [layer('cakes', { place: 'middle' })]),
  'Pfannkuchen mit Beeren': answer(cloth('green'), {}, [
    layer('pancakes', { place: 'middle' }),
    layer('butter-pats', { place: 'middle' }),
    layer('berries', { count: 12, place: 'inner' }),
    layer('raspberries', { count: 10, place: 'inner' }),
  ]),
  Shakshuka: answer(cloth('blue'), { kind: 'pan', tone: 'dark', filling: 'tomato' }, [
    layer('pepper-strips', { count: 12 }),
    layer('fried-eggs', { count: 4, place: 'inner' }),
    layer('chopped-herbs', { count: 30 }),
  ]),
  Linseneintopf: answer(cloth('green'), { kind: 'bowl', filling: 'brown' }, [
    layer('lentils', { count: 150 }),
    layer('carrot-slices', { count: 12, place: 'inner' }),
    layer('cubes', { count: 12, tone: 'butter' }),
    layer('sausage-slices', { count: 12, place: 'inner' }),
    layer('chopped-herbs', { count: 30 }),
  ], 'spoon'),
};
