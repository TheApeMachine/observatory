// Palette
// Six hue families. Each category picks one family and one of its accents (see data.js).
export const config = {
    palette: {
      families: {
        edge: {
          body: "#2FB3A5",
          deep: "#16786F",
          accents: ["#FF7C5C", "#FFC845", "#B79BFF"]
        },
        compute: { body: "#5A6CF2", deep: "#3341B0", accents: ["#FFB547"] },
        data: {
          body: "#F2A23A",
          deep: "#B76A12",
          accents: ["#3B7BF6", "#22B8CC", "#7C5CF2"]
        },
        flow: {
          body: "#E4587F",
          deep: "#A12D55",
          accents: ["#47D3A5", "#FFD45C"]
        },
        platform: {
          body: "#6C86AA",
          deep: "#40567A",
          accents: ["#FF9B57", "#F2D45A", "#FF6E8E"]
        },
        ai: { body: "#8B5CF6", deep: "#5B2FC4", accents: ["#C8F150", "#45E0CF"] }
      },
      graphite: "#262A33",
      plinth: "#F3F1EC",
      paper: "#FBFAF7",
      levels: {
        ok: "#2FD38A",
        busy: "#43B8FF",
        warn: "#FFB21F",
        crit: "#FF4A5C",
        off: "#3A404C"
      }
    },
  
    // Status lamp patterns: seconds per blink cycle and the dimmest intensity reached
    lamp: {
      ok: { period: 0, peak: 1.4, low: 1.4 },
      busy: { period: 1.8, peak: 1.4, low: 0.45 },
      warn: { period: 0.9, peak: 1.6, low: 0.12 },
      crit: { period: 0.34, peak: 1.8, low: 0.05 },
      off: { period: 0, peak: 0, low: 0 }
    },
  
    // Scene
    camera: {
      azimuth: 45,
      elevation: 35.264,
      distance: 24,
      padding: 1.24,
      shift: 0.1
    },
    renderer: { maxPixelRatio: 2, shadowMapSize: 1024 },
    lights: {
      hemi: { sky: "#FFFFFF", ground: "#B9B2A8", intensity: 1.6 },
      key: { position: [2, 6, 4], intensity: 2.0 },
      contactShadow: 0.26
    },
    plinth: { size: 3, height: 0.32, portSpacing: 0.56 },
  
    // Motion, in seconds
    motion: {
      turn: 0.7,
      swap: 0.5,
      action: 1.1,
      packet: 0.9,
      packetTravel: 1.5,
      packetTrain: 3,
      meter: 0.5,
      sheet: 0.32
    },
  
    // Index
    thumb: { size: 112, padding: 1.08 },
    swipeThreshold: 40,
    shortcuts: { search: "/", rotateLeft: "[", rotateRight: "]", reset: "0" }
  };
  