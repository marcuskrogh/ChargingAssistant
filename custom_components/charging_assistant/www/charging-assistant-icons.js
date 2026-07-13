/**
 * charging-assistant-icons.js
 *
 * Registers a small MDI icon subset for the Charging Assistant integration.
 *
 * Icons are exposed via window.customIcons['charging-assistant'] so that the
 * HA frontend icon resolver can pick them up anywhere an icon string is used.
 *
 * MDI path data is sourced from the Material Design Icons project (Apache 2.0).
 * ViewBox: 0 0 24 24.
 */

(function () {
  const ICONS = {
    // Integration logo — HA house + EV-charging bolt (single-colour glyph
    // matching icon.svg). Drawn as outer house (CW) + inner house (CCW hole)
    // + bolt (CW), so the non-zero fill-rule renders a hollow house outline
    // with a solid bolt in a single fill colour.
    'logo':
      'M12 3 L21.6 11.2 V19.4 a2 2 0 0 1 -2 2 H4.4 a2 2 0 0 1 -2 -2 V11.2 Z' +
      'M12 5.6 L4.4 12.1 V18.8 a0.8 0.8 0 0 0 0.8 0.8 H18.8 a0.8 0.8 0 0 0 0.8 -0.8 V12.1 Z' +
      'M13.2 8.4 L9.3 14.0 H11.6 L10.9 18.0 L15.0 12.1 H12.7 Z',
  };

  // Register under window.customIcons for HA frontend icon resolution.
  window.customIcons = window.customIcons || {};
  window.customIcons['charging-assistant'] = {
    getIcon(name) {
      // Accept both 'charging-assistant:logo' and 'logo' as keys.
      const key = name.startsWith('mdi:') ? name.slice(4) : name;
      const path = ICONS[key];
      if (!path) return undefined;
      return { path, viewBox: '0 0 24 24' };
    },
  };
})();
