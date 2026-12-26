import { postage } from "./postage.ts";
export function postcardForm(submissionBase: string, assetBase: string, codeHint: string, ticket = '', photos = false) {
  return `${postage(assetBase, "Leave a message", ticket ? "The owner reviews your note before it appears here." : photos ? "Write a note or add a photo. The owner reviews your postcard before it can go on the wall." : "Use a guest code to send a message for the owner to review.")}
    ${photos ? `<details class="postcard-help"><summary>Who can see my photo?</summary>
      <p>The original stays on your device. When you send the postcard, the owner sees the finished image, your message and any name you add. If approved, anyone can see it, save it or follow a link to it from Linkarooie.</p>
      <p>Only want a copy? Open the preview and choose Download PNG. You can skip the guest code.</p>
      <a href="https://composer.loftwah.com/share/artwork/composer-tool-herethere" referrerpolicy="no-referrer">See the Here / there artwork in Maestro</a>
    </details>` : ''}
    <div class="postcard-workbench">
      <form id="guest-postcard" method="post" action="${submissionBase}/api/guest-postcard">
        <fieldset>
          <legend>Guestbook entry</legend>
          <div class="postcard-grid"><div class="postcard-inputs">
          <label>Your message<textarea id="postcard-message" name="caption" maxlength="160" rows="4" required aria-describedby="postcard-message-hint message-count"></textarea></label>
          <p class="small" id="postcard-message-hint">Up to 160 characters. ${ticket ? 'No links or contact details.' : 'Leave out private contact details.'}</p>
          <div class="message-tools">
            <span class="small" id="message-count"></span>
            <button type="button" id="copy-message" class="secondary" hidden>Copy message</button>
            <span id="copy-status" class="small" role="status"></span>
          </div>
          <label>Name or alias (optional)<input name="author" maxlength="60" autocomplete="off"></label>

          ${photos ? `<div id="photo-picker" hidden>
            <label><svg class="postcard-glyph" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/></svg>Add a photo (optional)<input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help"></label>
            <p class="small" id="photo-help">JPEG, PNG or WebP up to 10 MB. Describe the photo in your message. Check faces and private details before sending.</p>
            <button type="button" id="photo-remove" class="secondary" hidden>Remove photo</button>
            <p class="small" id="photo-status" role="status"></p>
          </div>` : ''}
          </div>
      <details class="postcard-preview" id="postcard-preview">
        <summary>Preview or save a copy</summary>
        <div class="postcard-preview-controls">
          <h2>Message preview</h2>
          <button class="secondary" type="button" data-postcard-solid aria-pressed="false" hidden>Solid</button>
        </div>
        <figure>
          <canvas id="postcard-canvas" width="1200" height="900" aria-hidden="true"></canvas>
          ${photos ? `<div id="photo-framing" hidden>
            <label class="postcard-consent"><input id="photo-fill" type="checkbox"><span>Fill the frame and crop the edges</span></label>
            <label id="photo-pan" hidden><span id="photo-direction">Photo position</span>
              <input id="photo-position" type="range" min="0" max="100" value="50">
              <span class="small" aria-hidden="true"><span id="photo-start"></span><span id="photo-end"></span></span>
            </label>
          </div>` : ''}
          <figcaption>${ticket ? 'This image is yours to keep. Only your text and optional name go to the owner.' : photos ? 'Only the finished postcard, message and optional name go to the owner. The original photo stays on your device.' : 'We turn your text into this image automatically. Save a copy without sending it or entering a code.'}</figcaption>
        </figure>
        <button type="button" id="save-postcard" disabled>Download PNG</button>
        <a class="postcard-preview-link" href="#postcard-message">Edit message</a>
      </details>
          <div class="postcard-actions">
            <h2><svg class="postcard-glyph" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z"/><path d="m8 12 3 3 5-6"/></svg>Send your message</h2>
            ${ticket ? '<input type="hidden" name="ticket" value="' + ticket + '">' : `<label>Guest code<input name="code" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="32" required aria-describedby="postcard-code-hint"></label>
            <div class="small" id="postcard-code-hint">${codeHint}</div>`}
            <label class="postcard-consent"><input name="consent" type="checkbox" required><span>${photos ? 'I have permission to share this postcard. The owner may publish my message, photo and name.' : 'I wrote this message and agree that the owner may publish it with the name I entered.'}</span></label>
            <button type="submit" disabled>Send for approval</button>
            <noscript><p>JavaScript is needed to send your message. Nothing is sent without it.</p></noscript>
          </div>
          </div>
        </fieldset>
        <p id="postcard-status" role="status" aria-live="polite" tabindex="-1"></p>
      </form>
    </div>
    <script src="${assetBase}/brand/guest-postcard.js" defer></script>`;
}
