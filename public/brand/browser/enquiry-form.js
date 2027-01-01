// Generated from checked TypeScript; edit src/browser or src/publisher.mts. MIT.
import { enquiryValues, enquiryLimits, enquiryRecipient, } from "../enquiry-model.js";
// This form keeps private text in the page. Only an opaque delivery intent is
// retained in this tab so an interrupted acknowledgement can be checked later.
(() => {
    const selected = document.querySelector("#private-enquiry");
    if (!selected)
        return;
    const form = selected;
    const required = (selector) => {
        const element = form.querySelector(selector);
        if (!element)
            throw Error("The declared enquiry form is incomplete.");
        return element;
    };
    const status = required("[data-status]"), consent = required("[name=consent]"), send = required("[data-send]"), check = required("[data-check]"), retry = required("[data-retry]"), original = required("[data-original-values]"), receiptPanel = required("[data-receipt-panel]"), intentLabel = required("[data-intent]"), deliverables = required("[data-deliverables]"), add = required("[data-add-deliverable]"), start = required("[name=starting_point]"), existing = required("[data-existing-site]");
    const replyConsent = form.querySelector("[name=replyConsent]");
    const recipient = form.querySelector("[name=recipient]");
    const storageKey = "guestbook.enquiry/1:" + location.origin + location.pathname;
    const intentPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
    let generation = 0, acknowledged = 0, pending = false, uncertain = null;
    let submitted = null;
    let checkedAbsent = false;
    function say(message) {
        status.textContent = message;
    }
    function remember() {
        try {
            if (uncertain)
                sessionStorage.setItem(storageKey, uncertain);
            else
                sessionStorage.removeItem(storageKey);
        }
        catch {
            /* This page still retains the intent if tab storage is unavailable. */
        }
    }
    try {
        const saved = sessionStorage.getItem(storageKey);
        if (saved && intentPattern.test(saved))
            uncertain = saved;
    }
    catch {
        /* No private body is stored in browser storage. */
    }
    function replyChanged() {
        const reply = submitted?.payload.reply;
        return (reply !== undefined &&
            (Boolean(reply) !== replyConsent?.checked ||
                (reply !== null && reply.recipient !== recipient?.value.trim())));
    }
    function retryBlock() {
        if (submitted && !consent.checked)
            return "Review delivery consent before retrying.";
        return replyChanged() ? "Reply choice changed. Retry unavailable." : "";
    }
    function paint() {
        if (replyConsent && recipient) {
            required("[data-reply-address]").hidden =
                !replyConsent.checked;
            recipient.disabled = !replyConsent.checked;
            recipient.required = replyConsent.checked;
            if (!replyConsent.checked)
                recipient.value = "";
        }
        send.disabled = pending || uncertain !== null;
        check.disabled = pending;
        const reason = retryBlock();
        retry.disabled = pending || !checkedAbsent || !submitted || Boolean(reason);
        const label = reason || "Retry exact submitted brief";
        if (retry.textContent !== label)
            retry.textContent = label;
        original.textContent = submitted
            ? JSON.stringify(submitted.payload.values, null, 2)
            : "The original submitted text is no longer in this page. Only its opaque receipt intent was retained in this tab.";
        add.disabled = deliverables.children.length >= enquiryLimits.deliverables;
        receiptPanel.hidden = uncertain === null;
        intentLabel.textContent = uncertain ? "Delivery intent: " + uncertain : "";
        existing.hidden = start.value !== "Existing site";
        required("[name=existing_site]").disabled =
            existing.hidden;
        form.setAttribute("aria-busy", String(pending));
    }
    function changed() {
        generation++;
        paint();
    }
    form.addEventListener("input", changed);
    form.addEventListener("change", changed);
    add.addEventListener("click", () => {
        if (deliverables.children.length >= enquiryLimits.deliverables)
            return;
        const row = document.createElement("div");
        row.className = "enquiry-deliverable";
        const label = document.createElement("label"), input = document.createElement("input");
        label.textContent = "Deliverable";
        input.required = true;
        input.maxLength = enquiryLimits.item;
        input.dataset.item = "";
        label.append(input);
        const detailLabel = document.createElement("label"), detail = document.createElement("textarea");
        detailLabel.textContent = "Useful detail (optional)";
        detail.maxLength = enquiryLimits.detail;
        detail.rows = 2;
        detail.dataset.detail = "";
        detailLabel.append(detail);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "secondary";
        remove.textContent = "Remove deliverable";
        remove.addEventListener("click", () => {
            row.remove();
            changed();
            add.focus();
        });
        row.append(label, detailLabel, remove);
        deliverables.append(row);
        changed();
        input.focus();
    });
    function values() {
        const data = new FormData(form);
        return {
            title: String(data.get("title") ?? ""),
            goal: String(data.get("goal") ?? ""),
            starting_point: start.value,
            ...(start.value === "Existing site" && data.get("existing_site")
                ? { existing_site: String(data.get("existing_site")) }
                : {}),
            deliverables: [...deliverables.children].map((row) => ({
                item: row.querySelector("[data-item]").value,
                detail: row.querySelector("[data-detail]").value,
            })),
        };
    }
    async function request(url, payload) {
        const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 15000);
        let response;
        try {
            response = await fetch(url, {
                method: "POST",
                credentials: "omit",
                redirect: "error",
                headers: {
                    "Content-Type": "application/json",
                    ...(form.dataset.publication
                        ? { "X-Composer-Enquiry-Key": form.dataset.publication }
                        : {}),
                    "X-Guestbook-Enquiry-Source": form.dataset.source,
                    "X-Guestbook-Enquiry-Target": form.dataset.target,
                },
                body: JSON.stringify(payload),
                signal: controller.signal,
            });
        }
        finally {
            clearTimeout(timeout);
        }
        const raw = await response.json();
        if (!response.ok) {
            const message = raw &&
                typeof raw === "object" &&
                "error" in raw &&
                typeof raw.error === "string"
                ? raw.error
                : "The delivery could not be confirmed.";
            throw Error(message);
        }
        return raw;
    }
    function receipt(raw, intent) {
        return Boolean(raw &&
            typeof raw === "object" &&
            "contract" in raw &&
            raw.contract === 1 &&
            "intent" in raw &&
            raw.intent === intent &&
            "received" in raw &&
            typeof raw.received === "boolean" &&
            Object.keys(raw).length === 3);
    }
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (pending || uncertain || !form.reportValidity())
            return;
        let clean;
        try {
            clean = enquiryValues(values());
            if (new TextEncoder().encode(JSON.stringify(clean)).byteLength > 10240)
                throw Error("Keep the private brief within 10 KB of text.");
        }
        catch (error) {
            say(error instanceof Error
                ? error.message
                : "Check the declared brief fields.");
            status.focus();
            return;
        }
        const submittedGeneration = generation, intent = crypto.randomUUID();
        const payload = {
            contract: replyConsent ? 2 : 1,
            ...(replyConsent
                ? {
                    reply: replyConsent.checked
                        ? {
                            version: 2,
                            recipient: recipient?.value.trim() ?? "",
                            consent: true,
                        }
                        : null,
                }
                : {}),
            intent,
            values: clean,
            consent: consent.checked,
        };
        if (payload.reply && !enquiryRecipient(payload.reply.recipient)) {
            say("Check the email address or leave the reply option off.");
            recipient?.focus();
            return;
        }
        if (new TextEncoder().encode(JSON.stringify(payload)).byteLength >
            enquiryLimits.bodyBytes) {
            say("Shorten the brief before sending. Your text is still here.");
            status.focus();
            return;
        }
        // Store the intent before dispatch: a timeout, malformed response or unknown
        // status can follow a committed write. None of those permits another send.
        uncertain = intent;
        submitted = { intent, generation: submittedGeneration, payload };
        checkedAbsent = false;
        remember();
        pending = true;
        paint();
        say("Sending privately… Your text remains editable here.");
        try {
            const result = await request(form.action, payload);
            if (!receipt(result, intent) || !result.received)
                throw Error("The app returned an incomplete delivery receipt.");
            uncertain = null;
            submitted = null;
            remember();
            if (generation === submittedGeneration) {
                form.reset();
                deliverables.replaceChildren();
                generation++;
                acknowledged = generation;
                say("Received privately. No notification or reply was sent. The owner can review this brief for up to 30 days.");
            }
            else {
                say("The submitted brief was received privately. Your newer text is still here and has not been sent.");
            }
        }
        catch (error) {
            say((error instanceof Error
                ? error.message
                : "Delivery could not be confirmed.") +
                " Keep this intent and check its receipt. Nothing will be resent automatically.");
        }
        finally {
            pending = false;
            paint();
        }
    });
    check.addEventListener("click", async () => {
        if (pending || !uncertain)
            return;
        const intent = uncertain;
        pending = true;
        paint();
        say("Checking the bounded delivery receipt…");
        try {
            const result = await request(form.dataset.receipt, {
                contract: 1,
                intent,
            });
            if (!receipt(result, intent))
                throw Error("The receipt response could not be validated.");
            if (!result.received) {
                checkedAbsent = true;
                say("No receipt is currently available. That does not prove delivery failed. Keep your brief and intent; nothing is resent automatically. You may explicitly retry the original snapshot with the same intent while it remains in this page.");
                return;
            }
            uncertain = null;
            remember();
            if (submitted?.intent === intent && submitted.generation === generation) {
                form.reset();
                deliverables.replaceChildren();
                generation++;
                acknowledged = generation;
                submitted = null;
                say("That delivery was received privately. The original submitted form is now clear. No notification or reply was sent.");
                return;
            }
            submitted = null;
            // Never clear a newer draft or a draft whose original generation is unknown.
            say("That delivery was received privately. The text still in this form has been retained; check it before choosing to send a new brief.");
        }
        catch (error) {
            say((error instanceof Error
                ? error.message
                : "The receipt is unavailable.") +
                " Your text and delivery intent are retained.");
        }
        finally {
            pending = false;
            paint();
        }
    });
    retry.addEventListener("click", async () => {
        const snapshot = submitted;
        if (pending ||
            !checkedAbsent ||
            !snapshot ||
            snapshot.intent !== uncertain ||
            retryBlock())
            return;
        pending = true;
        checkedAbsent = false;
        paint();
        say("Retrying only the exact original brief and delivery intent… Newer text stays here.");
        try {
            const result = await request(form.action, snapshot.payload);
            if (!receipt(result, snapshot.intent) || !result.received)
                throw Error("The app did not confirm the exact retry.");
            uncertain = null;
            submitted = null;
            remember();
            if (generation === snapshot.generation) {
                form.reset();
                deliverables.replaceChildren();
                generation++;
                acknowledged = generation;
                say("The original brief was received privately. No new delivery intent was allocated.");
            }
            else
                say("The original brief was received privately using the same intent. Your newer text remains here and has not been sent.");
        }
        catch (error) {
            say((error instanceof Error
                ? error.message
                : "The exact retry is still uncertain.") +
                " Keep its intent and check the receipt before another attempt.");
        }
        finally {
            pending = false;
            paint();
        }
    });
    window.addEventListener("beforeunload", (event) => {
        if (pending || uncertain || generation !== acknowledged) {
            event.preventDefault();
            event.returnValue = "";
        }
    });
    if (uncertain)
        say("An earlier delivery in this tab is still uncertain. Check its receipt before another brief. Private text was not stored in browser storage.");
    paint();
})();
