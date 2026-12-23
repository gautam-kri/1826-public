/** sessionStorage key set once the opening intro has played in this browser session. */
export const INTRO_FLAG = "1826:intro";

/**
 * Runs from the root layout before first paint: marks `<html data-intro="done">`
 * when the intro already played this session, or on a page that never shows
 * it, so the overlay is hidden by CSS before it can flash.
 */
export const INTRO_SKIP_SCRIPT = `try{var p=location.pathname;if(sessionStorage.getItem("${INTRO_FLAG}")||p==="/login"||p==="/offline"||p==="/wallpaper")document.documentElement.setAttribute("data-intro","done")}catch(e){}`;
