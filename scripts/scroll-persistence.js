function appElement(app) {
  try { return app.element; } catch (_) { return null; }
}

function rootElement(element) {
  return element?.nodeType === 1 ? element : element?.[0]?.nodeType === 1 ? element[0] : null;
}

function pathFromRoot(root, node) {
  const path = [];
  for (let current = node; current && current !== root; current = current.parentElement) {
    const parent = current.parentElement;
    if (!parent?.children) return null;
    const index = Array.prototype.indexOf.call(parent.children, current);
    if (index < 0) return null;
    path.unshift(index);
  }
  let found = root;
  for (const index of path) found = found?.children?.[index];
  return found === node ? path : null;
}

function nodeAtPath(root, path) {
  let current = root;
  for (const index of path) {
    current = current?.children?.[index];
    if (!current) return null;
  }
  return current;
}

export function captureAppScroll(element) {
  const root = rootElement(element);
  if (!root) return [];
  const all = [root, ...(root.querySelectorAll?.('*') ?? [])];
  const snapshot = [];
  for (const node of all) {
    const top = Number(node.scrollTop) || 0;
    const left = Number(node.scrollLeft) || 0;
    if (top <= 0 && left <= 0) continue;
    const path = pathFromRoot(root, node);
    if (!path) continue;
    snapshot.push({ path, top, left, tag: node.tagName, className: typeof node.className === 'string' ? node.className : '' });
  }
  return snapshot;
}

export function restoreAppScroll(element, snapshot) {
  const root = rootElement(element);
  if (!root || !snapshot?.length) return;
  for (const record of [...snapshot].sort((a, b) => a.path.length - b.path.length)) {
    let node = nodeAtPath(root, record.path);
    if (!node || node.tagName !== record.tag || (record.className && node.className !== record.className)) {
      const classes = record.className?.split(/\s+/).filter(cls => /^gfoe-|^window-content$/.test(cls));
      node = classes?.length ? root.querySelector?.(`.${classes[0]}`) : null;
      if (!node || node.tagName !== record.tag) continue;
    }
    node.scrollTop = record.top;
    node.scrollLeft = record.left;
  }
}

export function withScrollPreservationV2(Base) {
  return class extends Base {
    async render(options = {}) {
      const current = captureAppScroll(appElement(this));
      if (current.length && !this._gfoeScrollPending) this._gfoeScrollPending = current;
      this._gfoeRenderCount = (this._gfoeRenderCount ?? 0) + 1;
      try {
        const result = await super.render(options);
        restoreAppScroll(appElement(this), this._gfoeScrollPending ?? current);
        return result;
      } finally {
        this._gfoeRenderCount -= 1;
        if (this._gfoeRenderCount === 0) this._gfoeScrollPending = null;
      }
    }
  };
}

export function withLegacyScrollPreservation(Base) {
  return class extends Base {
    async _render(force, options = {}) {
      const snapshot = captureAppScroll(appElement(this));
      try {
        return await super._render(force, options);
      } finally {
        restoreAppScroll(appElement(this), snapshot);
      }
    }
  };
}
