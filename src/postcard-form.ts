export function postcardForm(submissionBase: string, assetBase: string, codeHint: string) {
  return `<h1>Leave a postcard.</h1>
    <p class="lede">Your postcard stays private unless the owner approves it.</p>
    <div class="postcard-workbench">
      <form id="guest-postcard" method="post" action="${submissionBase}/api/guest-postcard">
        <fieldset>
          <legend>Your postcard</legend>
          <label>Guest code<input name="code" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="32" required aria-describedby="postcard-code-hint"></label>
          <p class="small" id="postcard-code-hint">${codeHint}</p>
          <label>Your message<textarea name="caption" maxlength="160" rows="4" required aria-describedby="postcard-message-hint"></textarea></label>
          <p class="small" id="postcard-message-hint">Up to 160 characters. Leave out private contact details.</p>
          <label>Name or alias (optional)<input name="author" maxlength="60" autocomplete="off"></label>
          <a class="postcard-preview-link" id="postcard-preview-link" href="#postcard-preview">Check the preview</a>
          <div class="postcard-actions">
            <label class="postcard-consent"><input name="consent" type="checkbox" required><span>I wrote this and agree that the owner may publish my postcard and alias.</span></label>
            <button disabled>Send for approval</button>
            <noscript><p>JavaScript is needed to prepare your postcard image. Nothing is sent without it.</p></noscript>
          </div>
        </fieldset>
        <p id="postcard-status" role="status" aria-live="polite" tabindex="-1"></p>
      </form>
      <section class="postcard-preview" id="postcard-preview" tabindex="-1" aria-labelledby="postcard-preview-title">
        <div class="postcard-preview-controls">
          <h2 id="postcard-preview-title">Postcard preview</h2>
          <button class="secondary" type="button" data-postcard-solid aria-pressed="false" hidden>Solid</button>
        </div>
        <figure>
          <canvas id="postcard-canvas" width="1200" height="900" aria-hidden="true"></canvas>
          <figcaption>Your message and alias appear in the submitted image.</figcaption>
        </figure>
        <a class="postcard-preview-link" href="#postcard-preview-link">Back to the form</a>
      </section>
    </div>
    <script src="${assetBase}/brand/guest-postcard.js" defer></script>`;
}
