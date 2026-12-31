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
