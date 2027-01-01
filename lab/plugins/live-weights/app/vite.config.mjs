// Builds app/panel.js from app/src: one ES module, lit and the stylesheets inside it.
//
//   TANDEMAPP=/path/to/TandemApp vite build --config vite.config.mjs .
//
// The panel's sources import `lit` and `lit/decorators.js`; both are resolved through the TandemApp
// checkout named by TANDEMAPP (its dashboard/node_modules), so nothing is linked or copied here.
// This file imports nothing itself: the plugin directory has no node_modules of its own.

const nm = process.env.TANDEMAPP ? `${process.env.TANDEMAPP}/dashboard/node_modules` : null;
if (!nm) throw new Error('set TANDEMAPP to a TandemApp checkout with dashboard/node_modules installed');

export default {
  resolve: {
    alias: [
      { find: /^lit$/, replacement: `${nm}/lit` },
      { find: /^lit\/decorators\.js$/, replacement: `${nm}/lit/decorators.js` },
    ],
  },
  build: {
    // beside this file: panel.js is the module the Lab page loads. Vite warns that outDir is the
    // root; emptyOutDir false keeps it from touching anything else here.
    outDir: '.',
    emptyOutDir: false,
    target: 'es2022',
    minify: true,
    cssCodeSplit: false,
    lib: { entry: 'src/panel.ts', formats: ['es'], fileName: () => 'panel.js', cssFileName: 'panel' },
  },
};
