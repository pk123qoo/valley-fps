const media = q => typeof matchMedia === 'function' && matchMedia(q).matches;
/** A device with nothing but a touch screen: a phone or a tablet. */
export const PHONE = media('(pointer: coarse)') && !media('(any-pointer: fine)');

/**
 * How much is drawn. Phones get by with far less: the parked vehicles alone would be over a million triangles in the maker's models.
 * ratio: pixels per CSS pixel: least, at the start, most. beams: sunlight in the air. mirror: reflection: share of the screen's resolution, drawn every so many frames. fade: metres over which trees turn into pictures. grass: tufts along the side of the field around the camera.
 * ground: metres of fine terrain. originals: metres within which the maker's vehicle models are shown. people: metres to load and to drop them. car: metres of the car model in full. far, stones: metres to the last car or scooter, and to the last rock. shadow: pixels of the figure's own shadow map. sharp: texture filtering along flat surfaces. some: share of smoke puffs and loose pieces. arms: weapons loaded.
 */
export const LOOKS = PHONE
  ? { ratio: [.5, .85, 1], beams: false, mirror: [.3, 2], fade: [22, 29], grass: 50, ground: 38, originals: [0, 0], people: [32, 42], car: 9, far: 75, stones: 80, shadow: 512, sharp: 1, some: .5, arms: 1 }
  : { ratio: [.6, 1, 1.25], beams: true, mirror: [.5, 1], fade: [46, 58], grass: 88, ground: 85, originals: [55, 62], people: [95, 110], car: 32, far: 240, stones: 260, shadow: 1024, sharp: 4, some: 1, arms: Infinity };

/** Pictures that have a smaller copy in assets/small (tools/small.py). */
const SMALL = new Set('arm c_grass c_impostors c_leaf c_leaf2 c_pine diff hero-color hero-normal hero-orm light_structures light_terrain m_asphalt m_bark m_brick m_cloth m_concrete m_metal m_noise m_plaster m_steel m_wood macro nor sky splat t_dirt t_forest t_grass t_rock'.split(' '));
/** The address of a picture: on phones that of its smaller copy, a quarter of the download and of the memory or less. */
export const picture = url => { const m = PHONE && /^(.*?assets\/)(?:vehicles\/)?([\w-]+)\.(?:webp|jpg)$/.exec(url); return m && SMALL.has(m[2]) ? `${m[1]}small/${m[2]}.webp` : url; };
