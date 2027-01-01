/*
 * A hand-drawn, much simplified outline of Tāmaki Makaurau for thumbnail-sized
 * locator maps. Points are [longitude, latitude]. It is a drawing, not data:
 * good to a kilometre or so, and only meant to be recognisable when small.
 */

export type CoastPoint = readonly [lng: number, lat: number];

/** The area the locator shows: the bounds of the All Auckland map. */
export const COAST_FRAME = { south: -37.12, west: 174.45, north: -36.55, east: 175.2 };

/** Land masses that reach the edge of the frame, as closed rings. */
export const COAST_LAND: readonly (readonly CoastPoint[])[] = [
  // The mainland: north, the isthmus between the two harbours, then south and east.
  [
    [174.48, -36.55],
    [174.71, -36.55],
    // East coast to the Whangaparāoa peninsula
    [174.7, -36.575],
    [174.705, -36.595],
    [174.72, -36.61],
    [174.76, -36.605],
    [174.8, -36.6],
    [174.845, -36.605],
    [174.83, -36.625],
    [174.79, -36.635],
    [174.755, -36.64],
    [174.735, -36.65],
    // The East Coast Bays down to North Head
    [174.745, -36.665],
    [174.755, -36.685],
    [174.755, -36.715],
    [174.762, -36.745],
    [174.775, -36.77],
    [174.785, -36.79],
    [174.805, -36.81],
    [174.815, -36.828],
    // Waitematā Harbour, north shore, heading west
    [174.795, -36.834],
    [174.775, -36.832],
    [174.775, -36.815],
    [174.765, -36.805],
    [174.75, -36.815],
    [174.745, -36.828],
    [174.72, -36.822],
    [174.7, -36.818],
    [174.685, -36.795],
    [174.665, -36.775],
    [174.64, -36.765],
    // Waitematā Harbour, south shore, heading east
    [174.65, -36.785],
    [174.665, -36.8],
    [174.645, -36.815],
    [174.637, -36.838],
    [174.655, -36.826],
    [174.67, -36.855],
    [174.695, -36.873],
    [174.705, -36.85],
    [174.73, -36.842],
    [174.77, -36.84],
    [174.815, -36.85],
    [174.86, -36.85],
    [174.876, -36.846],
    // Tāmaki River, down to the portage at Ōtāhuhu and back out
    [174.88, -36.865],
    [174.866, -36.905],
    [174.856, -36.94],
    [174.875, -36.93],
    [174.89, -36.9],
    [174.905, -36.848],
    // Howick to the Hūnua coast
    [174.918, -36.868],
    [174.945, -36.902],
    [174.965, -36.915],
    [174.985, -36.89],
    [175.005, -36.878],
    [175.045, -36.878],
    [175.088, -36.892],
    [175.155, -36.945],
    [175.2, -36.95],
    [175.2, -37.12],
    // Manukau Harbour, south and east shores
    [174.745, -37.12],
    [174.78, -37.1],
    [174.82, -37.085],
    [174.89, -37.07],
    [174.935, -37.065],
    [174.92, -37.05],
    [174.865, -37.053],
    [174.845, -37.02],
    [174.815, -36.995],
    [174.8, -37.025],
    [174.745, -37.015],
    [174.742, -36.97],
    [174.76, -36.95],
    [174.785, -36.945],
    [174.84, -36.943],
    // Manukau Harbour, north shore, out to the heads
    [174.83, -36.932],
    [174.785, -36.93],
    [174.75, -36.937],
    [174.7, -36.932],
    [174.68, -36.937],
    [174.655, -36.948],
    [174.635, -36.975],
    [174.605, -37.012],
    [174.565, -37.0],
    [174.505, -37.045],
    // The west coast
    [174.475, -36.99],
    [174.465, -36.955],
    [174.455, -36.925],
    [174.45, -36.905],
    [174.45, -36.635],
    [174.465, -36.6],
  ],
  // Āwhitu peninsula, south of the Manukau Heads
  [
    [174.578, -37.12],
    [174.555, -37.085],
    [174.537, -37.055],
    [174.56, -37.047],
    [174.61, -37.05],
    [174.66, -37.055],
    [174.675, -37.08],
    [174.665, -37.12],
  ],
  // Waiheke
  [
    [174.985, -36.785],
    [175.0, -36.772],
    [175.025, -36.778],
    [175.045, -36.77],
    [175.085, -36.782],
    [175.11, -36.775],
    [175.135, -36.762],
    [175.17, -36.755],
    [175.19, -36.775],
    [175.185, -36.8],
    [175.2, -36.825],
    [175.17, -36.845],
    [175.135, -36.835],
    [175.105, -36.842],
    [175.075, -36.83],
    [175.05, -36.815],
    [175.03, -36.822],
    [175.015, -36.805],
    [174.995, -36.813],
  ],
];

/** Smaller islands, as ellipses: centre, then radii in degrees of longitude and latitude. */
export const COAST_ISLANDS: readonly {
  centre: CoastPoint;
  radii: readonly [lng: number, lat: number];
}[] = [
  { centre: [174.86, -36.787], radii: [0.032, 0.026] }, // Rangitoto
  { centre: [174.915, -36.765], radii: [0.027, 0.019] }, // Motutapu
  { centre: [174.945, -36.81], radii: [0.012, 0.008] }, // Motuihe
  { centre: [174.895, -36.83], radii: [0.006, 0.005] }, // Motukorea
  { centre: [175.185, -36.875], radii: [0.018, 0.028] }, // Pōnui
  { centre: [174.89, -36.6], radii: [0.012, 0.008] }, // Tiritiri Matangi
];
