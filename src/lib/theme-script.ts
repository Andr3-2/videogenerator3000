// Kept out of theme.ts (a client module) so the server layout can inline it.
export const THEME_KEY = "vg-theme";

/** Runs in <head> before paint: sets html.dark from the saved choice (or the system setting) and the sidebar state. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);if(localStorage.getItem("vg-rail")==="1")document.documentElement.dataset.rail="1";}catch(e){}})();`;
