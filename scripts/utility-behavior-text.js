// ==================================================================
// ===== UTILITY-BEHAVIOR-TEXT.JS ===================================
// ==================================================================
// Show Toast and Post to Chat, which a region and a tile both offer: the fields, and what is made from them.
// Who sees it, what an empty title falls back to and the hints that differ for that are the caller's.

import { MODULE } from './const.js';

const L = (key) => `${MODULE.ID}.${key}`;

/** A multi-line text field. A form draws a StringField as one line; this one asks for a textarea. */
export const longText = (fields, options) => new (class extends fields.StringField {
    _toInput(config) {
        config.elementType = 'textarea';
        return super._toInput(config);
    }
})(options);

/** @param {{ title: string, subtitle?: string }} hints - Localization keys that differ by caller */
export const toastFields = (fields, hints) => ({
    title: new fields.StringField({
        required: false, blank: true, initial: '',
        label: L('regionShowToast-Title-Label'), hint: hints.title
    }),
    subtitle: new fields.StringField({
        required: false, blank: true, initial: '',
        label: L('regionShowToast-Subtitle-Label'), hint: hints.subtitle ?? L('regionShowToast-Subtitle-Hint')
    }),
    icon: new fields.StringField({
        required: false, blank: true, initial: 'fa-solid fa-bullhorn',
        label: L('regionShowToast-Icon-Label'), hint: L('regionShowToast-Icon-Hint')
    }),
    size: new fields.StringField({
        required: true, blank: false, initial: 'normal',
        choices: { normal: 'Notice (top of the screen)', small: 'Billboard: small', medium: 'Billboard: medium', large: 'Billboard: large', fullscreen: 'Billboard: full screen' },
        label: L('regionShowToast-Size-Label'), hint: L('regionShowToast-Size-Hint')
    }),
    animation: new fields.StringField({
        required: true, blank: false, initial: 'none',
        choices: { none: 'None', pop: 'Pop', reveal: 'Reveal', pulse: 'Pulse', slam: 'Slam', shake: 'Shake' },
        label: L('regionShowToast-Animation-Label'), hint: L('regionShowToast-Animation-Hint')
    }),
    duration: new fields.NumberField({
        required: true, nullable: false, min: 0, initial: 8,
        label: L('regionShowToast-Duration-Label'), hint: L('regionShowToast-Duration-Hint')
    })
});

/** What `toast.show` takes, from those fields. */
export const toastConfig = (settings, fallbackTitle) => ({
    title: settings.title || fallbackTitle,
    subtitle: settings.subtitle || undefined,
    icon: settings.icon || undefined,
    duration: settings.duration,
    size: settings.size === 'normal' ? undefined : settings.size,
    animation: settings.animation === 'none' ? undefined : settings.animation
});

/** @param {{ title: string, text?: string }} hints - Localization keys that differ by caller */
export const chatFields = (fields, hints) => ({
    title: new fields.StringField({
        required: false, blank: true, initial: '',
        label: L('regionPostToChat-Title-Label'), hint: hints.title
    }),
    text: longText(fields, {
        required: false, blank: true, initial: '',
        label: L('regionPostToChat-Text-Label'), hint: hints.text ?? L('regionPostToChat-Text-Hint')
    }),
    icon: new fields.StringField({
        required: false, blank: true, initial: 'fa-solid fa-message',
        label: L('regionPostToChat-Icon-Label'), hint: L('regionPostToChat-Icon-Hint')
    })
});

/** A user and the GMs: who a private card is whispered to. */
export const userAndGMs = (userId) => [...new Set([userId, ...game.users.filter((user) => user.isGM).map((user) => user.id)])];

/**
 * Post the text as a themed card (`api.chatCards`), one paragraph a line.
 * @returns {Promise<boolean>} False when there is no text to post
 */
export async function postTextCard(settings, { type, fallbackTitle, whisper }) {
    const paragraphs = String(settings.text ?? '').split(/\n+/).map((line) => line.trim()).filter(Boolean);
    if (!paragraphs.length) return false;
    await game.modules.get(MODULE.ID)?.api?.chatCards?.post({
        moduleId: MODULE.ID,
        type,
        whisper,
        parts: [
            { part: 'header', ...(settings.icon ? { icon: settings.icon } : {}), title: settings.title || fallbackTitle },
            { part: 'prose', blocks: paragraphs.map((text) => ({ type: 'paragraph', text })) }
        ]
    });
    return true;
}
