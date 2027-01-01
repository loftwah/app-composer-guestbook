// Generated from checked TypeScript; edit src/browser or src/publisher.mts. MIT.
import { validateContentModel, validateModelValues, } from "./enquiry-model-validator.js";
export const enquiryModelVersion = 1;
// The form markup, browser check, server protocol and stored model all read
// these values. They must not become four copies that drift apart.
export const enquiryLimits = Object.freeze({
    title: 120,
    goal: 2000,
    existingSite: 240,
    deliverables: 8,
    item: 120,
    detail: 300,
    bodyBytes: 12288,
});
export const enquiryBodyLimit = enquiryLimits.bodyBytes;
export function enquiryRecipient(value) {
    return (typeof value === "string" &&
        value.length <= 254 &&
        /^[a-z0-9.!#$%&'*+/=?^_{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value) &&
        !value.startsWith(".") &&
        !value.includes("..") &&
        !value.includes(".@"));
}
// One declared model, never a schema supplied by a visitor.
const model = validateContentModel({
    schema: "app-composer.content-model",
    version: 1,
    collection: "enquiries",
    label: "Project enquiries",
    groups: ["The brief", "What is needed"],
    fields: [
        {
            key: "title",
            label: "Project or enquiry name",
            type: "string",
            required: true,
            group: "The brief",
            validation: {
                maxLength: enquiryLimits.title,
            },
        },
        {
            key: "goal",
            label: "What should this achieve?",
            type: "text",
            required: true,
            group: "The brief",
            validation: {
                maxLength: enquiryLimits.goal,
            },
        },
        {
            key: "starting_point",
            label: "Starting point",
            type: "select",
            required: true,
            group: "The brief",
            choices: ["New idea", "Existing site"],
        },
        {
            key: "existing_site",
            label: "Existing website",
            type: "url",
            required: false,
            group: "The brief",
            when: {
                field: "starting_point",
                equals: "Existing site",
            },
        },
        {
            key: "deliverables",
            label: "Requested deliverables",
            type: "repeater",
            required: false,
            group: "What is needed",
            limit: enquiryLimits.deliverables,
            fields: [
                {
                    key: "item",
                    label: "Deliverable",
                    type: "string",
                    required: true,
                },
                {
                    key: "detail",
                    label: "Useful detail",
                    type: "text",
                    required: false,
                },
            ],
        },
    ],
});
export const enquiryRowLimits = Object.freeze({
    item: enquiryLimits.item,
    detail: enquiryLimits.detail,
});
export function enquiryModel() {
    return validateContentModel(model);
}
export function enquiryValues(value) {
    const clean = validateModelValues(model, value);
    if (typeof clean.existing_site === "string" &&
        clean.existing_site.length > enquiryLimits.existingSite)
        throw Error("Use an HTTPS address within 240 characters after URL normalization.");
    // The captured general model does not support custom nested limits. These
    // declared private-delivery admission bounds are shared with the actual form.
    for (const row of clean.deliverables) {
        for (const key of ["item", "detail"]) {
            const text = row[key];
            if (typeof text === "string" && text.length > enquiryRowLimits[key]) {
                throw Error("Each deliverable " +
                    key +
                    " supports at most " +
                    enquiryRowLimits[key] +
                    " characters.");
            }
        }
    }
    return clean;
}
