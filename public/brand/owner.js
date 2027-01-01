// Generated from checked TypeScript; edit src/browser or src/publisher.mts. MIT.
// MIT. App-owned login, configuration and photo moderation controls.
const client = document.querySelector("script[data-owner-client]");
const base = client?.dataset.base ?? "";
const output = document.querySelector("main [role=status]");
async function api(path, data) {
    const response = await fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
    });
    const value = await response.json();
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw Error("The server returned an invalid response.");
    const result = value;
    if (!response.ok)
        throw Error(typeof result.error === "string" ? result.error : "Request failed");
    return result;
}
function report(error) {
    if (output)
        output.textContent = error instanceof Error ? error.message : String(error);
}
const login = document.querySelector("#login");
login?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
        await api("/api/login", { token: new FormData(login).get("token") });
        location.reload();
    }
    catch (error) {
        report(error);
    }
});
document.querySelector("#logout")?.addEventListener("click", async () => {
    try {
        await api("/api/logout", {});
        location.reload();
    }
    catch (error) {
        report(error);
    }
});
const config = document.querySelector("#config");
config?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
        const values = new FormData(config);
        const changedFields = [];
        for (const [name, value] of values) {
            const field = config.elements.namedItem(name);
            const changed = field instanceof HTMLSelectElement
                ? value !==
                    (field.querySelector("option[selected]") ??
                        field.options[0])?.value
                : (field instanceof HTMLInputElement ||
                    field instanceof HTMLTextAreaElement) &&
                    value !== field.defaultValue;
            if (changed)
                changedFields.push(name);
        }
        if (!changedFields.includes("guestAccess"))
            values.delete("guestAccess");
        await api("/api/config", { ...Object.fromEntries(values), changedFields });
        location.reload();
    }
    catch (error) {
        report(error);
    }
});
const pendingOnly = document.querySelector("#pending-only");
if (pendingOnly) {
    const cards = document.querySelectorAll("[data-review-state]");
    const empty = document.querySelector("#nothing-pending");
    document.querySelector("#pending-filter").hidden = false;
    const filter = () => {
        let visible = 0;
        for (const card of cards) {
            card.hidden =
                pendingOnly.checked && card.dataset.reviewState !== "pending";
            if (!card.hidden)
                visible++;
        }
        empty.hidden = visible > 0 || !pendingOnly.checked;
    };
    if (location.hash === "#review-pending")
        pendingOnly.checked = true;
    pendingOnly.addEventListener("change", () => {
        filter();
        history.replaceState(null, "", pendingOnly.checked ? "#review-pending" : "#review");
    });
    if (["#review", "#review-pending"].includes(location.hash)) {
        const heading = document.getElementById("review");
        heading?.focus({ preventScroll: true });
        requestAnimationFrame(() => heading?.scrollIntoView({ block: "start" }));
    }
    filter();
}
for (const button of document.querySelectorAll("[data-status]"))
    button.addEventListener("click", async () => {
        if (button.dataset.status === "deleted" &&
            !confirm("Delete the original photo? This cannot be undone."))
            return;
        const controls = button
            .closest("article")
            ?.querySelectorAll("[data-status]");
        controls?.forEach((control) => (control.disabled = true));
        try {
            await api("/api/moderate", {
                id: button.dataset.id,
                status: button.dataset.status,
                revision: Number(button.dataset.revision),
            });
            history.replaceState(null, "", pendingOnly?.checked ? "#review-pending" : "#review");
            location.reload();
        }
        catch (error) {
            controls?.forEach((control) => (control.disabled = false));
            button.focus();
            const message = button
                .closest("article")
                ?.querySelector("[data-review-result]");
            if (message)
                message.textContent =
                    error instanceof Error ? error.message : String(error);
            else
                report(error);
        }
    });
const upload = document.querySelector("#upload");
upload?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = upload.querySelector("button");
    button.disabled = true;
    try {
        const values = new FormData(upload), file = values.get("image");
        if (!(file instanceof File))
            throw Error("Choose an image.");
        if (file.size > 10000000)
            throw Error("Choose an image under 10 MB");
        const image = await createImageBitmap(file);
        const scale = Math.min(1, 1200 / image.width, 1200 / image.height), canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const context = canvas.getContext("2d");
        if (!context) {
            image.close();
            throw Error("Your browser could not prepare the image.");
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const png = canvas.toDataURL("image/png").split(",")[1];
        image.close();
        const value = await api("/api/upload", {
            png,
            caption: values.get("caption"),
            author: values.get("author"),
            consent: values.has("consent"),
        });
        if (output)
            output.textContent =
                typeof value.message === "string"
                    ? value.message
                    : "Submitted for review.";
        upload.reset();
    }
    catch (error) {
        report(error);
    }
    finally {
        button.disabled = false;
    }
});
export {};
