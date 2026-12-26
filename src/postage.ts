// The station illustration belongs to the app. Never present it as a visitor's submission.
export function postage(base: string, title: string, description: string) {
  return `<div class="postage">
    <div><h1>${title}</h1><p>${description}</p></div>
    <img src="${base}/brand/herethere-art-v4-480.webp" width="480" height="480" alt="">
  </div>`;
}

export const postageStyle = `
  .postage {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:clamp(12px,3vw,40px);max-width:920px;margin:20px 0}
  .postage h1 {font:600 clamp(2rem,5vw,4rem)/1.04 Space,system-ui;letter-spacing:-.035em;margin:0;max-width:none}
  .postage p {margin:12px 0 0}
  .postage img {width:clamp(78px,19vw,165px);height:auto;transform:rotate(5deg);border:6px solid #fff;outline:2px dashed #fff;box-shadow:2px 4px 10px #19152238}
  .postcard-help {margin-block:0 20px;max-width:65ch}
  .postcard-help summary {font-weight:600;cursor:pointer;min-height:44px;padding:10px 0}
  .postcard-help a {text-decoration:underline}
  .postcard-glyph {vertical-align:middle;margin-right:6px}
  #postcard-status[data-pending] {border-inline-start:5px solid #f8661a}
  #postcard-status[data-pending]::before {content:"";display:inline-block;width:18px;height:14px;border:2px solid currentColor;border-radius:3px;background:linear-gradient(33deg,transparent 45%,currentColor 46% 56%,transparent 57%) left top/50% 68% no-repeat,linear-gradient(-33deg,transparent 45%,currentColor 46% 56%,transparent 57%) right top/50% 68% no-repeat;margin-right:8px}
  #review + p {margin-bottom:20px}
  [data-review-state] .badge::before {display:inline-block;content:"";width:.6em;height:.6em;border-radius:50%;background:currentColor;margin-inline-end:.5em}
  [data-review-state="pending"] .badge::before {background:#f8661a}
  [data-review-state="approved"] .badge::before {background:#13a087}
  @media(max-width:560px){
    .postage {grid-template-columns:1fr 78px;row-gap:6px;margin-block:16px}
    .postage>div {display:contents}
    .postage p {grid-column:1/-1}
    .postage img {grid-column:2;grid-row:1;width:72px;border-width:4px}
  }
`;
