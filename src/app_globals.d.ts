// Filled in by Vite's define at build time (vite.config.ts, src/build_version.ts)
declare const __APP_COMMIT__: string;
declare const __APP_BUILT__: string;

// Drawn at build time by src/build/thumbs_plugin.ts: a data: URL picture of each named map, by map id
declare module 'virtual:map-thumbs' {
  const thumbs: Record<string, string>;
  export default thumbs;
}
