// lib/pages.js: memory for the keys and values of many texts, in pages of 16 characters. For Chapter 19.
//#region pages
const SIZE = 16;                          // characters in a page
class Pages {
  constructor(count) {
    this.free = Array.from({ length: count }, (_, i) => count - 1 - i);
    this.users = new Array(count).fill(0);
  }
  take() {
    if (!this.free.length) throw new Error('no page is free');
    const p = this.free.pop();
    this.users[p] = 1;
    return p;
  }
  // room for one more character; returns [page, place in the page]
  add(text) {
    const place = text.length % SIZE, last = text.pages.length - 1;
    if (place === 0) text.pages.push(this.take());
    else if (this.users[text.pages[last]] > 1) {
      this.users[text.pages[last]]--;     // others read it too: before
      const mine = this.take();           // writing, make a copy
      this.copy?.(text.pages[last], mine);
      text.pages[last] = mine;
    }
    text.length++;
    return [text.pages.at(-1), place];
  }
  // a second text that begins like this one
  fork({ length, pages }) {
    for (const p of pages) this.users[p]++;
    return { length, pages: [...pages] };
  }
  release(text) {
    for (const p of text.pages) if (--this.users[p] === 0) this.free.push(p);
    text.pages = [];
  }
}
//#endregion
module.exports = { Pages, SIZE };
