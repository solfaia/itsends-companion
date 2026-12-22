'use strict';
// Optional itsends.app badge for videos (off unless the owner or their agent turns it on: style.watermark).
// Placement is chosen per aspect ratio so the badge never sits under a platform's own interface:
//   9:16 (Reels, TikTok, Shorts): top bar, right-hand action buttons and the bottom caption/username area are all
//   covered; our own captions sit at 78 % height and the title at the top. One 9:16 file goes to several
//   platforms, so we use the zone that is clear on every chosen platform.
//   16:9 (YouTube, X, LinkedIn): players show controls along the bottom only while hovering or paused; the badge goes
//   bottom-right, above the progress bar area.
//   1:1 and 4:5 (feed posts): no overlay in the feed; bottom-right.
// Coordinates are fractions of the frame: x/y = the badge's top-left corner, w = badge width. The renderer draws it.

// Areas each platform covers with its own interface on 9:16, as frame fractions [x0, y0, x1, y1].
const BUSY_9X16 = {
  tiktok: [[0, 0, 1, .09], [.84, .38, 1, .88], [0, .76, 1, 1]],
  instagram: [[0, 0, 1, .08], [.85, .52, 1, .9], [0, .79, 1, 1]],
  youtube: [[0, 0, 1, .075], [.84, .44, 1, .86], [0, .8, 1, 1]],
  // Our own layout: title block at the top, word captions around 78 %.
  itsends: [[.08, .02, .92, .16], [.08, .7, .92, .86]]
};
const PLATFORMS = ['tiktok', 'instagram', 'youtube', 'x', 'linkedin', 'facebook', 'threads'];
// Candidate spots for 9:16, best first: left side between our title and captions, then top-left, then top-right.
const CANDIDATES_9X16 = [{x: .045, y: .6}, {x: .045, y: .17}, {x: .7, y: .17}];

const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Normalise the option: false/undefined = off; true = on for every platform; {enabled, platforms, opacity}. */
function watermarkOption(value) {
  if (!value) return null;
  const o = value === true ? {enabled: true} : value;
  if (o.enabled === false) return null;
  const platforms = Array.isArray(o.platforms) && o.platforms.length ? o.platforms.filter(p => PLATFORMS.includes(p)) : ['tiktok', 'instagram', 'youtube'];
  const opacity = Number.isFinite(o.opacity) ? Math.max(.4, Math.min(1, o.opacity)) : .92;
  return {platforms: platforms.length ? platforms : ['tiktok', 'instagram', 'youtube'], opacity};
}

/** Where the badge goes for one aspect ratio ('9x16' | '16x9' | '1x1' | '4x5'). */
function placement(ratio, option) {
  const o = watermarkOption(option); if (!o) return null;
  if (ratio === '9x16') {
    const w = .3, h = w * (1080 / 1920) * .3; // badge is about 3.3 : 1 (width : height) in pixels
    const busy = [...o.platforms.filter(p => BUSY_9X16[p]).flatMap(p => BUSY_9X16[p]), ...BUSY_9X16.itsends];
    const spot = CANDIDATES_9X16.find(c => !busy.some(z => overlaps([c.x, c.y, c.x + w, c.y + h], z))) || CANDIDATES_9X16[0];
    return {x: spot.x, y: spot.y, w, opacity: o.opacity};
  }
  if (ratio === '16x9') return {x: 1 - .03 - .15, y: 1 - .1 - .15 * (1920 / 1080) * .3, w: .15, opacity: o.opacity};
  if (ratio === '1x1' || ratio === '4x5') return {x: 1 - .04 - .24, y: ratio === '1x1' ? 1 - .04 - .24 * .3 : 1 - .04 - .24 * .3 * (1080 / 1350), w: .24, opacity: o.opacity};
  return null;
}

// The mascot outline (same shape as the app's mascot), in a -74..42 × -44..44 box, for drawing the badge.
const MASCOT = 'M36.5 0.0L37.0 1.9L36.9 3.9L36.4 5.8L35.6 7.6L34.5 9.2L33.2 10.8L31.8 12.2L30.3 13.5L28.9 14.7L27.4 15.8L26.0 16.9L24.6 17.8L23.2 18.8L21.8 19.6L20.4 20.4L19.1 21.2L17.8 22.0L16.5 22.7L15.2 23.4L13.9 24.1L12.6 24.7L11.3 25.3L10.0 26.0L8.6 26.6L7.3 27.2L5.9 27.8L4.5 28.4L3.0 28.9L1.5 29.5L0.0 30.1L-1.6 30.7L-3.3 31.3L-5.1 31.9L-6.9 32.5L-8.9 33.1L-10.9 33.7L-13.2 34.3L-15.5 34.8L-18.0 35.4L-20.7 35.9L-23.6 36.3L-26.6 36.6L-29.7 36.6L-32.7 36.3L-35.5 35.5L-38.1 34.3L-40.2 32.6L-41.8 30.4L-42.7 27.8L-42.6 24.6L-40.7 20.7L-35.6 15.8L-30.4 11.7L-28.3 9.2L-27.2 7.3L-26.4 5.6L-26.0 4.1L-25.7 2.7L-25.6 1.3L-25.6 0.0L-25.7 -1.3L-26.1 -2.7L-26.5 -4.2L-27.2 -5.8L-28.3 -7.6L-30.0 -9.8L-33.7 -13.0L-38.8 -17.3L-41.5 -21.1L-42.2 -24.4L-41.9 -27.2L-40.8 -29.7L-39.2 -31.7L-37.1 -33.4L-34.8 -34.8L-32.2 -35.7L-29.4 -36.3L-26.6 -36.6L-23.7 -36.5L-20.8 -36.1L-18.1 -35.6L-15.5 -34.9L-13.1 -34.1L-10.8 -33.4L-8.7 -32.5L-6.7 -31.8L-4.9 -31.0L-3.2 -30.3L-1.5 -29.5L-0.0 -28.8L1.5 -28.2L2.9 -27.5L4.2 -26.8L5.6 -26.2L6.8 -25.5L8.1 -24.8L9.3 -24.2L10.5 -23.5L11.6 -22.9L12.8 -22.2L13.9 -21.5L15.1 -20.8L16.2 -20.0L17.4 -19.3L18.5 -18.5L19.7 -17.7L20.8 -16.9L22.0 -16.0L23.2 -15.1L24.4 -14.1L25.7 -13.1L26.9 -12.0L28.2 -10.8L29.5 -9.6L30.8 -8.3L32.1 -6.8L33.4 -5.3L34.6 -3.6L35.7 -1.9Z';
const mascotPoints = () => [...MASCOT.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]);

/** What the renderer needs: placements per format plus the mascot outline. Null when the badge is off. */
function watermarkPlan(option, formats = ['9x16', '16x9']) {
  if (!watermarkOption(option)) return null;
  return {text: 'itsends.app', mascot: mascotPoints(), placements: Object.fromEntries(formats.map(f => [f, placement(f, option)]))};
}

module.exports = {watermarkOption, placement, watermarkPlan, BUSY_9X16, PLATFORMS};
