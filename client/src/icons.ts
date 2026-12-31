const paths = {
  history: '<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2"/>',
  save: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  zoom: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',
  wider: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6"/>',
  swap: '<path d="M3 7h17l-4-4M21 17H4l4 4"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>',
  play: '<path d="M6 4v16l14-8z" fill="currentColor"/>',
  edit: '<path d="m14 5 5 5M4 15l12-12a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1Z"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 4a11 11 0 0 1 0 16"/>',
  muted: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"/>',
  full: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  exit: '<path d="M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8m-4-4v8"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M16 5a3.5 3.5 0 0 1 0 6.5M18 14a6 5 0 0 1 4 5v1"/>',
  arrow: '<path d="m5 5 6 7-6 7m9-14 6 7-6 7"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2.25c-1 .8-2 1-2 2.75m0 3v.1"/>',
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zm0 20V12L3 7m9 5 9-5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  lan: '<rect x="8" y="2" width="8" height="6" rx="1"/><path d="M12 8v4m-7 4v-4h14v4"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H4v13h1"/>',
  back: '<path d="M20 12H4l7-7m-7 7 7 7"/>',
  check: '<path d="m4 12 5 5 11-11"/>',
  share: '<path d="M12 16V3m-5 5 5-5 5 5M5 12H3v9h18v-9h-2"/>',
  retry: '<path d="M4 4v6h6M4 10a8 8 0 1 1 1 7"/>',
}
export function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`
}
