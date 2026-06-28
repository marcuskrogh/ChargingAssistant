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

    // Car with electric plug symbol
    'car-electric':
      'M17,5H3A2,2 0 0,0 1,7V17H3A3,3 0 0,0 6,20A3,3 0 0,0 9,17H15A3,3 0 0,0 18,20A3,3 0 0,0 21,17H23V11L17,5M3,7H16L20,11H3V7M6,15.5A1.5,1.5 0 0,1 7.5,17A1.5,1.5 0 0,1 6,18.5A1.5,1.5 0 0,1 4.5,17A1.5,1.5 0 0,1 6,15.5M18,15.5A1.5,1.5 0 0,1 19.5,17A1.5,1.5 0 0,1 18,18.5A1.5,1.5 0 0,1 16.5,17A1.5,1.5 0 0,1 18,15.5Z',

    // Battery with charging bolt
    'battery-charging':
      'M15.67,4H14V2H10V4H8.33C7.6,4 7,4.6 7,5.33V20.67C7,21.4 7.6,22 8.33,22H15.67C16.4,22 17,21.4 17,20.67V5.33C17,4.6 16.4,4 15.67,4M11,20V13H9L13,6V11H15L11,20Z',

    // Lightning bolt / flash
    'flash':
      'M7,2V13H10V22L17,10H13L17,2H7Z',

    // Clock with outline
    'clock-outline':
      'M12,20A8,8 0 0,0 20,12A8,8 0 0,0 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22C6.47,22 2,17.5 2,12A10,10 0 0,1 12,2M12.5,7V12.25L17,14.92L16.25,16.15L11,13V7H12.5Z',

    // Euro currency sign
    'currency-eur':
      'M7,10H13.1C13.04,10.33 13,10.66 13,11C13,11.34 13.04,11.67 13.1,12H7V10M7,14H12.74C12.18,15.2 11.67,16.12 11.26,16.8C9.73,16.26 8.5,15.26 7.76,14M9.27,8L9.75,6.5L7.34,5.32C7.79,4.82 8.37,4.42 9,4.14L11.34,5.16L11.8,3.72C11.88,3.72 11.93,3.7 12,3.7C12.07,3.7 12.12,3.72 12.2,3.72L12.66,5.16L15,4.14C15.63,4.42 16.21,4.82 16.66,5.32L14.25,6.5L14.73,8H12.7C12.43,7.63 12.13,7.35 12,7.35C11.87,7.35 11.57,7.63 11.3,8H9.27M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22A10,10 0 0,1 2,12A10,10 0 0,1 12,2M12,4C8.86,4 6.18,5.84 4.8,8.5H5.88L5.11,11H4.09C4.03,11.32 4,11.66 4,12C4,12.34 4.03,12.68 4.09,13H5.11L5.88,15.5H4.8C6.18,18.16 8.86,20 12,20C13.5,20 14.9,19.56 16.1,18.8L14.7,17.64C13.91,18.18 12.98,18.5 12,18.5A6.5,6.5 0 0,1 5.5,12C5.5,11.5 5.55,11 5.65,10.5H8L7.42,8.5H6.06C7.25,6.62 9.47,5.35 12,5.35C12.97,5.35 13.91,5.57 14.7,6L16.1,4.84C14.9,4.14 13.5,4 12,4Z',

    // EV plug Type 2 (Mennekes)
    'ev-plug-type2':
      'M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22A10,10 0 0,1 2,12A10,10 0 0,1 12,2M12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20A8,8 0 0,0 20,12A8,8 0 0,0 12,4M11,7H13V9H11V7M8,7H10V9H8V7M14,7H16V9H14V7M12,10A4,4 0 0,1 16,14H8A4,4 0 0,1 12,10M10,15H14V17H10V15Z',

    // Electricity transmission tower
    'transmission-tower':
      'M6.5,2H8.5L8.5,4L9.5,4L9.5,2H14.5V4H15.5V2H17.5L18,8H15L15.5,10H8.5L9,8H6L6.5,2M9,11H15L15.5,13H8.5L9,11M8,14H16L16.5,16H7.5L8,14M7,17H17L18,22H6L7,17Z',

    // WiFi connected
    'wifi':
      'M1,9L3,11C7.97,6.03 16.03,6.03 21,11L23,9C16.93,2.93 7.08,2.93 1,9M9,17L12,20L15,17C13.35,15.34 10.66,15.34 9,17M5,13L7,15C9.76,12.24 14.24,12.24 17,15L19,13C15.14,9.14 8.87,9.14 5,13Z',

    // WiFi off / disconnected
    'wifi-off':
      'M2.28,3L1,4.27L5.28,8.55C3.29,9.97 1.57,11.69 0.15,13.69L2,15.5C3.26,13.75 4.84,12.23 6.66,11.04L8.57,12.95C7.06,13.85 5.75,15.03 4.69,16.4L6.5,18.2C7.32,17.14 8.33,16.23 9.46,15.54L11.54,17.62L13.5,19.58L12,21L15,24L18.82,20.18L19.73,21.09L21,19.82L2.28,3M16.44,13.96L14.53,12.05L12.62,10.14L18.97,3.79L20.09,4.91L16.44,13.96M6.5,5.3L5.07,3.87C7.29,2.66 9.63,2 12,2C14.37,2 16.71,2.66 18.93,3.87L17,6C15.32,5.07 13.67,4.5 12,4.5C10.33,4.5 8.68,5.07 6.5,5.3Z',

    // Refresh / recalculate
    'refresh':
      'M17.65,6.35C16.2,4.9 14.21,4 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18A6,6 0 0,1 6,12A6,6 0 0,1 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4L17.65,6.35Z',

    // Calendar / scheduling
    'calendar':
      'M19,19H5V8H19M16,1V3H8V1H6V3H5C3.89,3 3,3.89 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V5C21,3.89 20.1,3 19,3H18V1M17,13H12V18H17V13Z',

    // Chart line / forecast graph
    'chart-line':
      'M16,11.78L20.24,4.45L21.97,5.45L16.74,14.5L10.23,10.75L5.46,19H22V21H2V3H4V17.54L9.5,8L16,11.78Z',
  };

  // Register under window.customIcons for HA frontend icon resolution.
  window.customIcons = window.customIcons || {};
  window.customIcons['charging-assistant'] = {
    getIcon(name) {
      // Accept both 'mdi:car-electric' and 'car-electric' as keys.
      const key = name.startsWith('mdi:') ? name.slice(4) : name;
      const path = ICONS[key];
      if (!path) return undefined;
      return { path, viewBox: '0 0 24 24' };
    },
  };

  // Also expose the raw map for internal panel use.
  window.__chargingAssistantIcons = ICONS;
})();
