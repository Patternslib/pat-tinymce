import Pattern from "./tinymce";
import events from "@patternslib/patternslib/src/core/events";
import utils from "@patternslib/patternslib/src/core/utils";

// jsdom does not implement CSS.escape, which TinyMCE uses for schema selectors.
window.CSS = {
    ...window.CSS,
    escape: (value) =>
        value.replace(
            /[^a-zA-Z0-9_-]/g,
            (char) => `\\${char.codePointAt(0).toString(16)} `,
        ),
};

// Resolves when the pattern was initialized or not initialized. Patternslib
// 9.12 does not initialize patterns which were destroyed before init.
const init_done = (el) =>
    Promise.race([
        events.await_event(el, "init.tinymce.patterns"),
        events.await_event(el, "not-init.tinymce.patterns"),
    ]);

describe("pat-tinymce", () => {
    afterEach(() => {
        window.tinymce?.remove();
    });

    beforeEach(() => {
        document.body.innerHTML = "";
    });

    it("is initialized correctly", async () => {
        const text_1 = "<h1>first</h1>";

        document.body.innerHTML = `
            <textarea
                class="pat-tinymce"
                data-pat-tinymce="inline: false">${text_1}</textarea>
        `;

        new Pattern(document.querySelector(".pat-tinymce"));
        // In iframe mode, the TinyMCE initialization does not finish in jsdom.
        // Wait for the editor DOM instead of the pattern initialization.
        while (!document.querySelector("iframe")) {
            await utils.timeout(10);
        }

        // Textarea is hidden
        expect(
            document.querySelector("textarea.pat-tinymce").hasAttribute("aria-hidden"),
        ).toBeTruthy();

        // TinyMCE application wrapper exists
        expect(document.querySelector("div[role=application]")).toBeTruthy();

        // TinyMCE iframe exists
        expect(document.querySelector("iframe")).toBeTruthy();
    });

    it("Updates the hidden textarea in inline mode", async () => {
        const text_1 = "<h1>first</h1>";
        const text_2 = "<h2>second</h2>";

        document.body.innerHTML = `
            <textarea
                class="pat-tinymce"
                data-pat-tinymce="inline: true;">${text_1}</textarea>
        `;

        const instance = new Pattern(document.querySelector(".pat-tinymce"));
        await events.await_pattern_init(instance);

        const textarea = document.querySelector("textarea");
        const tiny_el = document.querySelector("div[contenteditable]");
        expect(tiny_el).toBeTruthy();

        tiny_el.innerHTML += text_2;
        tiny_el.dispatchEvent(new Event("input"));
        await utils.timeout(1);

        expect(textarea.value).toBe(text_1 + text_2);
    });

    it("Updates the hidden textarea in inline mode correctly with multiple instances", async () => {
        const text_1 = "<h1>first</h1>";
        const text_2 = "<h2>second</h2>";
        const text_3 = "<h1>third</h1>";
        const text_4 = "<h2>forth</h2>";

        document.body.innerHTML = `
            <textarea
                class="pat-tinymce"
                data-pat-tinymce="inline: true;">${text_1}</textarea>

            <textarea
                class="pat-tinymce"
                data-pat-tinymce="inline: true;">${text_3}</textarea>
        `;

        const instance_1 = new Pattern(document.querySelectorAll(".pat-tinymce")[0]);
        await events.await_pattern_init(instance_1);
        const instance_2 = new Pattern(document.querySelectorAll(".pat-tinymce")[1]);
        await events.await_pattern_init(instance_2);

        // The instances do not share state.
        expect(instance_1.tinymce).not.toBe(instance_2.tinymce);
        expect(instance_1.plugins).not.toBe(instance_2.plugins);

        const textarea_1 = document.querySelectorAll("textarea.pat-tinymce")[0];
        const tiny_el_1 = document.querySelectorAll("div[contenteditable]")[0];
        expect(tiny_el_1).toBeTruthy();

        tiny_el_1.innerHTML += text_2;
        tiny_el_1.dispatchEvent(new Event("input"));
        await utils.timeout(1);

        const textarea_2 = document.querySelectorAll("textarea.pat-tinymce")[1];
        const tiny_el_2 = document.querySelectorAll("div[contenteditable]")[1];
        expect(tiny_el_2).toBeTruthy();

        tiny_el_2.innerHTML += text_4;
        tiny_el_2.dispatchEvent(new Event("input"));
        await utils.timeout(1);

        expect(textarea_1.value).toBe(text_1 + text_2);
        expect(textarea_2.value).toBe(text_3 + text_4);
    });

    it("Restores the textarea in inline mode on destroy", async () => {
        const text_1 = "<h1>first</h1>";
        const text_2 = "<h2>second</h2>";

        document.body.innerHTML = `
            <textarea
                class="pat-tinymce"
                data-pat-tinymce="inline: true;">${text_1}</textarea>
        `;

        const textarea = document.querySelector("textarea");
        const instance = new Pattern(textarea);
        await events.await_pattern_init(instance);

        const editor = instance.tinymce;
        const tiny_el = document.querySelector("div[contenteditable]");
        expect(textarea.hasAttribute("hidden")).toBe(true);

        // Changes which were not yet synced are saved back on destroy.
        tiny_el.innerHTML += text_2;

        instance.destroy();

        expect(instance.tinymce).toBe(null);
        expect(editor.removed).toBe(true);
        expect(tiny_el.isConnected).toBe(false);
        expect(textarea.hasAttribute("hidden")).toBe(false);
        expect(textarea.value).toBe(text_1 + text_2);
        expect(textarea["pattern-tinymce"]).toBeUndefined();
    });

    it("Can be destroyed before the editor was initialized", async () => {
        document.body.innerHTML = `<div class="pat-tinymce"></div>`;
        const el = document.querySelector(".pat-tinymce");
        const done = init_done(el);
        const instance = new Pattern(el);
        instance.destroy();
        expect(instance.tinymce).toBe(null);
        await done;
        instance.destroy();
        expect(el["pattern-tinymce"]).toBeUndefined();
    });

    it("Does not create the editor when destroyed while loading", async () => {
        document.body.innerHTML = `
            <textarea class="pat-tinymce" data-pat-tinymce="inline: true;">text</textarea>
        `;
        const textarea = document.querySelector("textarea");
        const done = init_done(textarea);
        const instance = new Pattern(textarea);
        // Emulate a destroy while the dependencies are loading. BasePattern
        // sets this flag in destroy() since Patternslib 9.12.
        instance.destroyed = true;
        await done;

        expect(instance.tinymce).toBeFalsy();
        expect(document.querySelector("div[contenteditable]")).toBe(null);
        expect(textarea.hasAttribute("hidden")).toBe(false);
    });

    it("Destroys the editor when destroyed while the editor was initializing", async () => {
        const TinyMCE = (await import("tinymce")).default;
        const original_init = TinyMCE.init.bind(TinyMCE);
        let instance;
        const spy = jest.spyOn(TinyMCE, "init").mockImplementation(async (config) => {
            const editors = await original_init(config);
            // Emulate a destroy while the editor was initializing.
            instance.destroyed = true;
            return editors;
        });

        document.body.innerHTML = `
            <textarea class="pat-tinymce" data-pat-tinymce="inline: true;">text</textarea>
        `;
        const textarea = document.querySelector("textarea");
        instance = new Pattern(textarea);
        await events.await_pattern_init(instance);

        expect(spy).toHaveBeenCalled();
        expect(instance.tinymce).toBe(null);
        expect(window.tinymce.get().length).toBe(0);
        expect(document.querySelector("div[contenteditable]")).toBe(null);
        expect(textarea.hasAttribute("hidden")).toBe(false);
        spy.mockRestore();
    });
});
