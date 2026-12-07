/**
 * Vercel entry point.
 *
 * Every request is rewritten here by vercel.json, and the compiled Node handler
 * from `dist/server.js` (built by `npm run build`) serves it — the same router,
 * forms and rendering as local development.
 *
 * Plain CommonJS on purpose: Vercel runs this file as-is, and `require` of
 * ../dist lets Vercel's file tracing pull in the compiled app.
 */
const { nodeHandler } = require("../dist/server.js");

module.exports = nodeHandler;
