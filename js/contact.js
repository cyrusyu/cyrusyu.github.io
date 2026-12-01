/**
 * The email address, kept out of every page's source: stored scrambled and decoded only when
 * the page needs it, so harvesters reading the raw HTML or scripts find no address.
 */
const KEY = [61, 145, 92, 226, 7, 168];
const CODES = [94, 232, 46, 151, 116, 209, 72, 166, 111, 162, 96, 197, 92, 248, 48, 204, 100, 199, 80];

export const emailAddress = () => String.fromCharCode(...CODES.map((code, i) => code ^ KEY[i % KEY.length]));
