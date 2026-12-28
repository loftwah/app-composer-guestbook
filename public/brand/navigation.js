// Generated from checked TypeScript; edit src/browser or src/publisher.mts. MIT.
"use strict";
// App-owned theme/gallery behaviour. Common launcher: /brand/launcher.js.
const theme = document.querySelector("#reader-theme");
const app = document.documentElement.dataset.app;
const key = document.documentElement.dataset.themeKey || app + ":reader-theme";
function themeLabel() {
    const control = theme;
    const dark = document.documentElement.dataset.theme !== "light";
    control.setAttribute("aria-label", "Dark theme");
    control.setAttribute("aria-pressed", String(dark));
    control.title = dark ? "Switch to light theme" : "Switch to dark theme";
}
themeLabel();
theme.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
        localStorage.setItem(key, next);
    }
    catch { }
    themeLabel();
});
// Keep the existing postcard preference on the wall, detail and review pages.
const materialKey = "guestbook:postcard-solid";
const solidButtons = document.querySelectorAll("button[data-book-solid],button[data-postcard-solid]");
function displaySolid(on) {
    document.documentElement.toggleAttribute("data-book-solid", on);
    for (const button of solidButtons) {
        button.hidden = false;
        button.setAttribute("aria-pressed", String(on));
    }
}
displaySolid(document.documentElement.hasAttribute("data-book-solid"));
for (const button of solidButtons) {
    button.addEventListener("click", () => {
        const on = button.getAttribute("aria-pressed") !== "true";
        displaySolid(on);
        try {
            localStorage.setItem(materialKey, String(on));
        }
        catch {
            // Storage can be disabled. The choice still applies on this page.
        }
    });
}
window.addEventListener("storage", (event) => {
    if (event.key === materialKey)
        displaySolid(event.newValue === "true");
});
const sheet = document.querySelector("#contact-sheet");
if (sheet) {
    sheet.hidden = false;
    if (window.history?.state?.guestbookCompact === true)
        sheet.setAttribute("aria-pressed", "true");
    sheet.addEventListener("click", () => {
        const pressed = sheet.getAttribute("aria-pressed") === "true";
        sheet.setAttribute("aria-pressed", String(!pressed));
        try {
            const state = window.history.state;
            if (state != null && (typeof state !== "object" || Array.isArray(state)))
                return;
            const next = { ...state };
            if (pressed)
                delete next.guestbookCompact;
            else
                next.guestbookCompact = true;
            window.history.replaceState(next, "");
        }
        catch {
            // Keep the layout usable if the browser disallows history updates.
        }
    });
}
// Collection filtering stays app-owned; the shared launcher only finds apps.
const search = document.querySelector("#gallery-search");
const items = [
    ...document.querySelectorAll("[data-gallery-item]"),
];
const count = document.querySelector("#gallery-count");
const empty = document.querySelector("#gallery-empty");
// Match every word on the same postcard, in either caption or alias order.
const fold = (text) => text
    .toLowerCase()
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1");
const index = items.map((item) => ({
    item,
    text: fold(item.textContent ?? ""),
}));
function filterCollection() {
    const terms = fold(search?.value.trim() ?? "").split(/\s+/);
    let visible = 0;
    for (const { item, text } of index) {
        item.hidden = !terms.every((term) => text.includes(term));
        if (!item.hidden)
            visible++;
    }
    if (count)
        count.textContent = `${visible} of ${items.length} moments`;
    if (empty)
        empty.hidden = visible !== 0;
}
if (search) {
    // Keep the filter with this entry only. A shared link or a fresh visit
    // starts with the full wall, and search text never goes in the URL.
    const saved = window.history?.state?.guestbookSearch;
    if (typeof saved === "string")
        search.value = saved;
    const remember = () => {
        try {
            const state = window.history.state;
            if (state != null && (typeof state !== "object" || Array.isArray(state)))
                return;
            const next = { ...state };
            if (search.value)
                next.guestbookSearch = search.value;
            else
                delete next.guestbookSearch;
            window.history.replaceState(next, "");
        }
        catch {
            // The browser can limit history writes. Filtering still works.
        }
    };
    search.addEventListener("input", () => {
        filterCollection();
        remember();
    });
    document.querySelector("#show-wall")?.addEventListener("click", () => {
        search.value = "";
        filterCollection();
        remember();
        search.focus();
    });
    search.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing || !search.value.trim())
            return;
        items
            .find((item) => !item.hidden)
            ?.querySelector("a")
            ?.focus();
    });
    search.addEventListener("change", remember);
    window.addEventListener("pageshow", filterCollection);
    filterCollection();
}
