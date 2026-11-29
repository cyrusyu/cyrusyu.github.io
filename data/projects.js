/**
 * Projects shown on the Projects mountain.
 *
 * Empty for now: the section shows a "coming soon" state until the first
 * project is added. Each project renders as a collapsible card with its own
 * photo gallery (any number of images) and a full-screen viewer.
 *
 * Example:
 *
 *   {
 *     id: "miata-rebuild",
 *     title: "1990 Mazda MX-5 Rebuild",
 *     summary: "Giving a little car the potential to do big car things.",
 *     date: "2024",
 *     tags: ["Automotive", "Fabrication"],
 *     description: "First paragraph.\n\nSecond paragraph.",
 *     images: [
 *       { src: "assets/projects/miata/engine-bay.jpg", alt: "Engine bay after the swap", caption: "Engine bay" },
 *       { src: "assets/projects/miata/track.jpg", alt: "Car on track" },
 *     ],
 *     links: [{ label: "Build log", href: "https://example.com" }],
 *   }
 *
 * @typedef {Object} ProjectImage
 * @property {string} src
 * @property {string} alt        Describe the photo for screen readers.
 * @property {string} [caption]
 *
 * @typedef {Object} ProjectLink
 * @property {string} label
 * @property {string} href
 *
 * @typedef {Object} Project
 * @property {string} id          Unique, URL-safe id. Used for #project-<id> deep links.
 * @property {string} title
 * @property {string} [summary]   One line shown on the collapsed card.
 * @property {string} [date]
 * @property {string[]} [tags]
 * @property {string} [description]  Plain text. Blank lines split paragraphs.
 * @property {ProjectImage[]} [images]  The first image is the card's cover.
 * @property {ProjectLink[]} [links]
 */

/** @type {Project[]} */
export const projects = [];
