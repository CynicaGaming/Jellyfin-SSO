// The sign-in page inside the settings: storage of its own, so that it neither knows nor changes who is signed in.
(() => {
  const kept = new Map();
  const value = {
    getItem: (key) => kept.get(String(key)) ?? null,
    setItem: (key, text) => void kept.set(String(key), String(text)),
    removeItem: (key) => void kept.delete(String(key)),
    clear: () => kept.clear(),
    key: (at) => [...kept.keys()][at] ?? null,
    get length() {
      return kept.size;
    },
  };
  Object.defineProperty(window, 'localStorage', { value });
  // Jellyfin's cache, which it can do without.
  IDBFactory.prototype.open = () => {
    throw new DOMException('Not in the preview', 'SecurityError');
  };
  // Jellyfin puts the cursor in its first field, and would take it away from the settings.
  HTMLElement.prototype.focus = () => {};
})();
