/*
 * Mood = the light and colour of the whole scene: a theme combined with the time of day.
 *
 *   PP.mood.THEMES            ready-made looks; 'custom' takes its colours from the settings
 *   PP.mood.get(theme, hour)  { water, sky, skyAmount, grade, rays, glow }; hour = null: always noon
 *
 *   water       '#rrggbb' base water colour
 *   sky         [r, g, b] light that enters at the surface; skyAmount: how much of it (0..1)
 *   grade       [r, g, b] 0..1, the whole scene is multiplied by it (1, 1, 1 = daylight)
 *   rays, glow  strength of the light rays and of the plankton (1 = normal)
 *   christmas   true when the pond is decorated (main.js adds it, see festive.js)
 */
(function (PP) {
  'use strict';

  // Every theme keeps the meaning of the colours: games are red, apps yellow to green,
  // background programs violet, system processes pale. Only shades that would get lost
  // in the theme's water differ.
  const COLORS = {
    game: ['#e5383b', '#d6337f'],
    app: ['#ffc21a', '#52c95a'],
    background: ['#c792ff', '#7d8cff'],
    system: ['#7ff5d0', '#8ac8ff'],
  };
  const THEMES = {
    reef: { water: '#2a8ccf', colors: COLORS },
    deep: { water: '#17599c', colors: COLORS, sky: [120, 180, 225], grade: [0.62, 0.74, 0.95], rays: 0.4, glow: 1.5 },
    lake: { water: '#3f8f78', colors: Object.assign({}, COLORS, { app: ['#ffe14d', '#ff9a3d'], system: ['#e2f58a', '#a8f5d8'] }), sky: [238, 246, 200], grade: [0.97, 1, 0.88] },
    lagoon: { water: '#17b0c4', colors: Object.assign({}, COLORS, { app: ['#ffd21a', '#8fd62e'], background: ['#b06bff', '#5f6fff'] }), sky: [244, 255, 250], rays: 1.2 },
    custom: { water: '#2a8ccf', colors: COLORS },
  };

  // The day, hour by hour; values in between are blended. Equal neighbours = no change.
  const NIGHT = { grade: [0.36, 0.44, 0.68], sky: [120, 160, 215], skyAmount: 0.35, rays: 0.15, glow: 1.6 };
  const DAY = { grade: [1, 1, 1], sky: [235, 250, 255], skyAmount: 0.5, rays: 1, glow: 1 };
  const HOURS = [
    [0, NIGHT],
    [4.5, NIGHT],
    [6.5, { grade: [0.9, 0.82, 0.88], sky: [255, 214, 196], skyAmount: 0.55, rays: 0.6, glow: 1.2 }],
    [8.5, DAY],
    [17, DAY],
    [19, { grade: [0.94, 0.8, 0.86], sky: [255, 178, 122], skyAmount: 0.62, rays: 0.8, glow: 1.1 }],
    [20.5, { grade: [0.62, 0.58, 0.8], sky: [205, 130, 165], skyAmount: 0.5, rays: 0.35, glow: 1.4 }],
    [22, NIGHT],
    [24, NIGHT],
  ];

  const lerp = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * t) : a + (b - a) * t);

  function light(hour) {
    if (hour === null) return DAY;
    let i = 1;
    while (i < HOURS.length - 1 && hour > HOURS[i][0]) i++;
    const [h0, a] = HOURS[i - 1], [h1, b] = HOURS[i];
    if (a === b) return a;
    const t = Math.max(0, Math.min(1, (hour - h0) / (h1 - h0)));
    const out = {};
    for (const k of Object.keys(a)) out[k] = lerp(a[k], b[k], t);
    return out;
  }

  function get(theme, hour) {
    const l = light(hour);
    const g = theme.grade || [1, 1, 1], s = theme.sky || DAY.sky;
    return {
      water: theme.water,
      // The theme colours the daylight; the hour colours the result.
      sky: l.sky.map((v, i) => v * s[i] / DAY.sky[i]).map((v) => Math.min(255, v)),
      skyAmount: l.skyAmount,
      grade: l.grade.map((v, i) => Math.max(0.27, v * g[i])),
      rays: l.rays * (theme.rays || 1),
      glow: l.glow * (theme.glow || 1),
    };
  }

  PP.mood = { THEMES, get };
})(window.ProcessPond = window.ProcessPond || {});
