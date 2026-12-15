// Generated from checked TypeScript; edit src/browser or src/publisher.mts. MIT.
"use strict";
(() => {
    const form = document.querySelector("#guest-postcard");
    if (!form)
        return;
    const preview = document.querySelector("#postcard-preview");
    if (preview && window.matchMedia("(min-width: 821px)").matches)
        preview.open = true;
    const appearance = document.querySelector("[data-postcard-solid]");
    const workbench = appearance?.closest(".postcard-workbench");
    if (appearance && workbench) {
        const appearanceKey = "guestbook:postcard-solid";
        const applyAppearance = (solid) => {
            workbench.toggleAttribute("data-postcard-solid", solid);
            appearance.setAttribute("aria-pressed", String(solid));
        };
        try {
            applyAppearance(localStorage.getItem(appearanceKey) === "true");
        }
        catch {
            applyAppearance(false);
        }
        appearance.hidden = false;
        appearance.addEventListener("click", () => {
            const solid = appearance.getAttribute("aria-pressed") !== "true";
            applyAppearance(solid);
            try {
                localStorage.setItem(appearanceKey, String(solid));
            }
            catch {
                // The active page can still use the selected appearance.
            }
        });
    }
    const canvas = document.querySelector("#postcard-canvas");
    const status = document.querySelector("#postcard-status");
    const fieldset = form.querySelector("fieldset");
    const button = form.querySelector('button[type="submit"]');
    const context = canvas.getContext("2d");
    const ticket = document.querySelector('input[name="ticket"]');
    if (!context && !ticket) {
        status.textContent =
            "Your browser could not prepare the image. Copy your message before trying another browser. Nothing was sent.";
    }
    let busy = false, sent = false;
    const uncertain = new Map();
    const uncertainMessages = () => [...uncertain.values()].join(" Earlier message: ");
    if (!ticket)
        console.info("  [ postcard ]\nA familiar password joke opens the letterbox: hunter2\nGuest code → new pending postcard. Owner approval → public.\nSource: https://github.com/loftwah/app-composer-guestbook");
    const caption = form.elements.namedItem("caption");
    const count = document.querySelector("#message-count");
    const copy = document.querySelector("#copy-message");
    const copied = document.querySelector("#copy-status");
    if (copy && copied) {
        copy.hidden = false;
        copy.onclick = async () => {
            const message = caption.value;
            if (!message.trim())
                return;
            try {
                await navigator.clipboard.writeText(message);
                if (caption.value === message)
                    copied.textContent = "Message copied.";
            }
            catch {
                if (caption.value !== message)
                    return;
                caption.focus();
                caption.select();
                copied.textContent = "Use Copy to keep the selected message.";
            }
        };
        caption.addEventListener("input", () => {
            copied.textContent = "";
        });
    }
    const authorField = form.elements.namedItem("author");
    const picker = document.querySelector("#photo-picker");
    const file = document.querySelector("#photo-file");
    const remove = document.querySelector("#photo-remove");
    const photoStatus = document.querySelector("#photo-status");
    const framing = document.querySelector("#photo-framing");
    const fill = document.querySelector("#photo-fill");
    const position = document.querySelector("#photo-position");
    const pan = document.querySelector("#photo-pan");
    let photo;
    let preparing = false;
    if (!ticket &&
        context &&
        picker &&
        file &&
        remove &&
        photoStatus &&
        typeof createImageBitmap === "function") {
        picker.hidden = false;
        const clearConsent = () => {
            const consent = form.querySelector('input[name="consent"]');
            if (consent)
                consent.checked = false;
        };
        if (fill && pan && position) {
            fill.oninput = () => {
                pan.hidden = !fill.checked;
                clearConsent();
            };
            position.oninput = clearConsent;
        }
        const reset = (clearFile = true) => {
            photo?.close();
            photo = undefined;
            if (clearFile)
                file.value = "";
            remove.hidden = true;
            photoStatus.textContent = "";
            if (framing)
                framing.hidden = true;
            if (fill)
                fill.checked = false;
            if (pan)
                pan.hidden = true;
            if (position)
                position.value = "50";
            clearConsent();
            form.dispatchEvent(new Event("input"));
        };
        remove.onclick = () => {
            reset();
            file.focus();
        };
        file.onchange = async () => {
            const picked = file.files?.[0];
            reset(false);
            if (!picked)
                return;
            preparing = true;
            file.disabled = button.disabled = true;
            photoStatus.textContent = "Preparing your photo…";
            try {
                if (!["image/jpeg", "image/png", "image/webp"].includes(picked.type) ||
                    picked.size > 10000000)
                    throw Error();
                photo = await createImageBitmap(picked);
                if (!photo.width || !photo.height)
                    throw Error();
                if (framing) {
                    const wide = photo.width * 535 > photo.height * 490;
                    framing.hidden = photo.width * 535 === photo.height * 490;
                    framing.querySelector("#photo-direction").textContent = wide
                        ? "Horizontal position"
                        : "Vertical position";
                    framing.querySelector("#photo-start").textContent = wide
                        ? "Left"
                        : "Top";
                    framing.querySelector("#photo-end").textContent = wide
                        ? "Right"
                        : "Bottom";
                }
                remove.hidden = false;
                if (preview)
                    preview.open = true;
                photoStatus.textContent =
                    "Photo added. Check the preview before sending.";
            }
            catch {
                reset();
                photoStatus.textContent =
                    "Photo not added. Choose a JPEG, PNG or WebP up to 10 MB.";
            }
            finally {
                preparing = file.disabled = false;
                form.dispatchEvent(new Event("input"));
            }
        };
    }
    const resource = new URL(form.action).pathname.match(/\/r\/([a-z0-9-]{6,64})\/api\/guest-postcard$/)?.[1];
    const save = document.querySelector("#save-postcard");
    const contentKey = () => JSON.stringify([
        caption.value.trim().replace(/\s+/gu, " "),
        authorField.value.trim(),
    ]);
    const identifier = (value) => typeof value === "string" && /^[a-z0-9-]{6,64}$/.test(value);
    function unknown(content, message, reference) {
        const notice = message +
            " " +
            (reference
                ? `Reference: ${resource ? resource + "/" : ""}${reference}. `
                : "No receipt reference was returned. ") +
            "Keep this page and ask the owner to check whether it arrived before resending. Your message is retained here.";
        uncertain.set(content, notice);
        status.textContent = uncertainMessages();
        button.textContent = "Check with owner before resending";
        sent = false;
    }
    const segmenter = typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
        : undefined;
    function draw() {
        if (count)
            count.textContent = `${caption.value.length} / ${caption.maxLength}`;
        if (copy)
            copy.disabled = !caption.value.trim();
        if (!context)
            return;
        if (save)
            save.disabled = preparing || !caption.value.trim();
        const message = caption.value.trim().replace(/\s+/gu, " ") ||
            "A little piece of your day…";
        const author = authorField.value.trim();
        context.fillStyle = "#f4f0e7";
        context.fillRect(0, 0, 1200, 900);
        context.strokeStyle = "#758174";
        context.lineWidth = 2;
        context.strokeRect(48, 48, 1104, 804);
        context.fillStyle = "#a63d08";
        context.font = "600 28px system-ui";
        context.fillText("HERE  /  THERE", 92, 128);
        context.fillStyle = "#166054";
        context.fillRect(981, 78, 135, 116);
        context.fillStyle = "#f4f0e7";
        context.font = "600 24px system-ui";
        context.fillText("POST", 1016, 144);
        context.fillStyle = "#a63d08";
        for (let i = 0; i < 3; i++)
            context.fillRect(847, 130 + i * 20, 146, 3);
        context.fillStyle = "#20241e";
        context.font = "40px system-ui";
        if (photo) {
            const crop = fill?.checked && position;
            const ratio = (crop ? Math.max : Math.min)(490 / photo.width, 535 / photo.height);
            const w = crop ? 490 : photo.width * ratio, h = crop ? 535 : photo.height * ratio;
            const sourceWidth = Math.min(photo.width, w / ratio);
            const sourceHeight = Math.min(photo.height, h / ratio);
            const offset = crop ? crop.valueAsNumber / 100 : 0;
            context.fillStyle = "#fff";
            context.fillRect(848 - w / 2 - 12, 480.5 - h / 2 - 12, w + 24, h + 24);
            context.drawImage(photo, (photo.width - sourceWidth) * offset, (photo.height - sourceHeight) * offset, sourceWidth, sourceHeight, 848 - w / 2, 480.5 - h / 2, w, h);
            context.fillStyle = "#20241e";
            context.font = "32px system-ui";
        }
        const maxWidth = photo ? 470 : 1016;
        const lines = [];
        let line = "";
        for (const word of message.split(" ")) {
            const combined = line ? line + " " + word : word;
            if (context.measureText(combined).width <= maxWidth) {
                line = combined;
                continue;
            }
            if (line)
                lines.push(line);
            if (context.measureText(word).width <= maxWidth) {
                line = word;
                continue;
            }
            // Only a token wider than the whole card needs to break inside a word.
            const characters = segmenter
                ? Array.from(segmenter.segment(word), ({ segment }) => segment)
                : Array.from(word);
            line = "";
            for (const character of characters) {
                if (line && context.measureText(line + character).width > maxWidth) {
                    lines.push(line);
                    line = "";
                }
                line += character;
            }
        }
        lines.push(line);
        const leading = Math.min(62, 470 / Math.max(1, lines.length - 1));
        if (photo && leading < 38)
            context.font = Math.floor(leading * 0.83) + "px system-ui";
        lines.forEach((text, index) => {
            context.fillText(text, 92, 250 + index * leading, maxWidth);
        });
        context.font = "28px system-ui";
        // The full alias remains accessible in the page and caption metadata, even if unusually wide in the preview.
        context.fillText(author ? "From " + author : "From a passing visitor", 92, 790, 1016);
    }
    // Keep the original preview and download. Only shrink the copy used by
    // code-protected submissions when the browser encodes a large PNG.
    function uploadImage() {
        try {
            for (const width of [
                1200,
                960,
                720,
                600,
                480,
                360,
                ...(photo ? [300, 240, 196] : []),
            ]) {
                let image = canvas;
                if (width < 1200) {
                    image = document.createElement("canvas");
                    image.width = width;
                    image.height = (width * 3) / 4;
                    const brush = image.getContext("2d");
                    if (!brush)
                        break;
                    brush.imageSmoothingQuality = "high";
                    brush.drawImage(canvas, 0, 0, width, image.height);
                }
                const encoded = image.toDataURL("image/png");
                const prefix = "data:image/png;base64,";
                if (!encoded.startsWith(prefix))
                    break;
                const data = encoded.slice(prefix.length);
                const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
                if (data && (data.length * 3) / 4 - padding <= 100000)
                    return data;
            }
        }
        catch {
            // No request has started. A retry is safe.
        }
        return null;
    }
    save?.addEventListener("click", () => {
        if (!caption.value.trim())
            return;
        draw();
        const link = document.createElement("a");
        try {
            link.href = canvas.toDataURL("image/png");
            if (!link.href.startsWith("data:image/png;base64,"))
                throw Error();
        }
        catch {
            if (copied)
                copied.textContent =
                    "The image could not be saved. You can still copy the message.";
            return;
        }
        link.download = "postcard.png";
        link.click();
    });
    form.addEventListener("input", () => {
        sent = false;
        draw();
    });
    window.addEventListener("beforeunload", (event) => {
        if (busy ||
            uncertain.size > 0 ||
            (!sent &&
                (caption.value.trim().replace(/\s+/gu, " ") ||
                    authorField.value.trim()))) {
            event.preventDefault();
            event.returnValue = "";
        }
    });
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (preparing || busy || sent || (!context && !ticket))
            return;
        const content = contentKey();
        if (uncertain.has(content)) {
            status.textContent = uncertainMessages();
            button.disabled = true;
            return;
        }
        const values = new FormData(form);
        draw();
        const png = ticket ? undefined : uploadImage();
        if (!ticket && !png) {
            status.textContent =
                "Nothing was sent. We couldn’t prepare the image. Copy your message before trying another browser.";
            status.focus();
            return;
        }
        const payload = {
            caption: values.get("caption"),
            author: values.get("author"),
            consent: values.has("consent"),
            ...(ticket
                ? { ticket: ticket.value }
                : {
                    code: values.get("code"),
                    png,
                }),
        };
        busy = true;
        fieldset.disabled = true;
        button.textContent = "Sending message…";
        status.textContent = "Sending privately for owner review…";
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20000);
        try {
            const response = await fetch(form.action, {
                signal: controller.signal,
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            const result = await response.json();
            if (!result || typeof result !== "object" || Array.isArray(result))
                throw Error("The server returned an invalid postcard response.");
            const reply = result;
            const sameResource = resource
                ? reply.resource === resource
                : reply.resource === undefined;
            const message = typeof reply.message === "string" && reply.message.length <= 1000
                ? reply.message
                : "The response did not confirm whether your message arrived. It may already be waiting for review.";
            if (reply.outcome === "unknown") {
                unknown(content, message, sameResource && identifier(reply.id) ? reply.id : undefined);
                status.focus();
                return;
            }
            if (!response.ok &&
                response.status >= 400 &&
                response.status < 500 &&
                typeof reply.error === "string") {
                status.textContent = reply.error;
                status.focus();
                button.textContent = "Send for approval";
                return;
            }
            if (!response.ok ||
                reply.outcome !== undefined ||
                reply.status !== "pending" ||
                !identifier(reply.id) ||
                !sameResource)
                throw Error("The server did not return a confirmed pending postcard receipt.");
            sent = true;
            status.textContent =
                typeof reply.message === "string"
                    ? reply.message
                    : "Your message is waiting for owner review.";
            if (uncertain.size > 0)
                status.textContent += " Earlier message: " + uncertainMessages();
            button.textContent = "Message sent";
            if (ticket) {
                // Keep the optional local download usable after sending.
                caption.readOnly = authorField.readOnly = true;
                const consent = document.querySelector('input[name="consent"]');
                if (consent)
                    consent.disabled = true;
            }
            status.focus();
        }
        catch (error) {
            unknown(content, error instanceof Error && error.name === "AbortError"
                ? "The connection timed out. Your message may already be waiting for review."
                : "The response did not confirm whether your message arrived. It may already be waiting for review.");
            status.focus();
        }
        finally {
            clearTimeout(timeout);
            busy = false;
            fieldset.disabled = false;
            button.disabled = sent || uncertain.has(contentKey());
        }
    });
    form.addEventListener("input", () => {
        if (!busy && (context || ticket)) {
            const blocked = uncertain.has(contentKey());
            button.disabled = preparing || blocked;
            button.textContent = blocked
                ? "Check with owner before resending"
                : "Send for approval";
            if (uncertain.size > 0)
                status.textContent = uncertainMessages();
        }
    });
    draw();
    button.disabled = !context && !ticket;
})();
