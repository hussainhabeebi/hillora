// data.js is a browser script that sets window.HILLORA. Give it a `window` to write to
// so the Worker can import it as the first content. Must be imported before ../data.js.
globalThis.window = globalThis.window || {};
