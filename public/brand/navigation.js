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
// Collection filtering stays app-owned; the shared launcher only finds apps.
const search = document.querySelector("#gallery-search");
const items = [
    ...document.querySelectorAll("[data-gallery-item]"),
];
const count = document.querySelector("#gallery-count");
const empty = document.querySelector("#gallery-empty");
function filterCollection() {
    const query = search?.value.trim().toLocaleLowerCase() ?? "";
    let visible = 0;
    for (const item of items) {
        item.hidden = !(item.textContent ?? "").toLocaleLowerCase().includes(query);
        if (!item.hidden)
            visible++;
    }
    if (count)
        count.textContent = `${visible} of ${items.length} moments`;
    if (empty)
        empty.hidden = visible !== 0;
}
if (search) {
    search.addEventListener("input", filterCollection);
    filterCollection();
}
