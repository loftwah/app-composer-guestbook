// MIT. Recreate the wall from the browser's history entry after a detail visit.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(
  new URL("../public/brand/navigation.js", import.meta.url),
  "utf8",
);

function wall(history) {
  const search = new EventTarget();
  search.value = "";
  const count = {};
  const items = [{ textContent: "High tide José" }, { textContent: "Sunset" }];
  const document = {
    documentElement: {
      dataset: { app: "guestbook" },
      hasAttribute() {
        return false;
      },
      toggleAttribute() {},
    },
    querySelector(selector) {
      if (selector === "#reader-theme")
        return { setAttribute() {}, addEventListener() {} };
      if (selector === "#gallery-search") return search;
      if (selector === "#gallery-count") return count;
    },
    querySelectorAll(selector) {
      return selector === "[data-gallery-item]" ? items : [];
    },
  };
  runInNewContext(script, {
    document,
    window: { history, addEventListener() {} },
  });
  return {
    count,
    items,
    search,
    enter(value) {
      search.value = value;
      search.dispatchEvent(new Event("input"));
    },
  };
}

test("Back restores this wall's filter without editing the URL or other state", () => {
  const history = {
    state: { prior: 17 },
    replaceState(state, title, url) {
      assert.equal(url, undefined);
      this.state = state;
    },
  };
  wall(history).enter("Tide");
  assert.equal(history.state.prior, 17);
  const back = wall(history);
  assert.equal(back.search.value, "Tide");
  assert.equal(back.count.textContent, "1 of 2 moments");
  assert.equal(back.items[1].hidden, true);
  assert.equal(wall({}).search.value, "");
  back.enter("");
  assert.equal(wall(history).count.textContent, "2 of 2 moments");
  assert.deepEqual(Object.keys(history.state), ["prior"]);
});

test("search still works when the browser denies history writes", () => {
  const visit = wall({
    replaceState() {
      throw Error("denied");
    },
  });
  visit.enter("missing");
  assert.equal(visit.count.textContent, "0 of 2 moments");
});

test("all words must belong to one card, in any order across caption and alias", () => {
  const visit = wall({});
  visit.enter("JOSE   tide");
  assert.equal(visit.count.textContent, "1 of 2 moments");
  assert.equal(visit.items[0].hidden, false);
  visit.enter("José sunset");
  assert.equal(visit.count.textContent, "0 of 2 moments");
  visit.enter("  ");
  assert.equal(visit.count.textContent, "2 of 2 moments");
});
