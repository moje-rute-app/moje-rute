// Samo provjera nedefiniranih varijabli (npr. "files is not defined"), bez pravila o stilu.
// Pokretanje iz korijena repoa: npx --yes eslint@10.17.0 --no-warn-ignored -c tools/eslint.config.mjs www/*.js
// Popis globala je namjerno kratak: novi preglednički API dodaj ovdje kad ga app počne koristiti.
const ro = (names) => Object.fromEntries(names.split(/\s+/).map((n) => [n, "readonly"]));

const browser = ro(`AbortController Blob DOMParser DecompressionStream File FileReader Headers Image
IntersectionObserver Option Path2D ResizeObserver TextDecoder TextEncoder URL URLSearchParams alert caches
cancelAnimationFrame clearInterval clearTimeout confirm console document fetch history indexedDB localStorage
location navigator performance prompt requestAnimationFrame sessionStorage setInterval setTimeout window`);
const vendor = ro("L THREE maplibregl");
const worker = ro("Request Response URL caches clearTimeout crypto fetch self setTimeout");

const rules = { "no-undef": "error" };

export default [
  { ignores: ["www/tracks_data*.js"] },
  { files: ["www/*.js"], ignores: ["www/sw.js"], languageOptions: { sourceType: "script", globals: { ...browser, ...vendor } }, rules },
  { files: ["www/sw.js"], languageOptions: { sourceType: "script", globals: worker }, rules },
];
