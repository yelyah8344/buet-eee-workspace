/* Puts the screens that Blood draws on the page, and sends presses back. A node is
   [tag, attributes, children] and a child is a node or plain text. See blood/view.blood. */
(function () {
  "use strict";
  const drawn = new WeakMap(); // element -> its attributes
  const runners = new WeakMap(); // root -> what to do with an action
  const PROPERTIES = new Set(["value", "checked", "defaultValue", "open", "inert"]);

  function set(node, name, value) {
    if (name === "do") return;
    if (name === "style") node.style.cssText = value || "";
    else if (PROPERTIES.has(name) && name in node && node.localName !== "option") { if (node[name] !== value) node[name] = value ?? ""; }
    else if (value === false || value == null) node.removeAttribute(name);
    else node.setAttribute(name, value === true ? "" : value);
  }

  function fill(node, [, attrs, kids]) {
    const old = drawn.get(node) || {};
    for (const name of Object.keys(old)) if (!(name in attrs)) set(node, name, null);
    for (const [name, value] of Object.entries(attrs)) {
      // Selects need their options in place before the browser can select a value.
      if (name === "value" && node.localName === "select") continue;
      if (old[name] !== value || PROPERTIES.has(name)) set(node, name, value);
    }
    drawn.set(node, attrs);
    patch(node, kids);
    if (node.localName === "select" && "value" in attrs) set(node, "value", attrs.value);
  }

  const element = (tag, parent) => tag === "svg" || parent?.namespaceURI?.endsWith("/svg")
    ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);

  // Nodes that stay keep their element, so the focus and the scroll position stay too.
  function patch(parent, kids) {
    kids.forEach((kid, i) => {
      const at = (parent.childNodes ?? parent.children)[i], words = typeof kid === "string";
      if (words && at?.nodeType === 3) { if (at.data !== kid) at.data = kid; return; }
      if (!words && at?.localName === kid[0] && drawn.has(at)) { fill(at, kid); return; }
      const made = words ? document.createTextNode(kid) : element(kid[0], parent);
      if (!words) fill(made, kid);
      if (at) at.replaceWith(made); else parent.append(made);
    });
    while ((parent.childNodes ?? parent.children).length > kids.length) parent.lastChild.remove();
  }

  function pathOf(event) {
    if (typeof event.composedPath === "function") return event.composedPath();
    const path = [];
    for (let node = event.target; node; node = node.parentNode) path.push(node);
    const stop = event.currentTarget ?? event.target;
    if (!path.includes(stop)) path.push(stop);
    return path;
  }

  function send(event) {
    // Only the nearest screen handles the action, even if it redraws while bubbling.
    let action;
    const current = event.currentTarget ?? event.target;
    for (const node of pathOf(event)) {
      if (node === current) {
        if (action) runners.get(node)?.(action, event);
        return;
      }
      if (runners.has(node)) return;
      action ??= drawn.get(node)?.do?.[event.type];
    }
  }

  function listen(root, run) {
    if (!runners.has(root) && typeof root.addEventListener === "function") for (const type of ["click", "input", "change", "keydown"]) root.addEventListener(type, send);
    runners.set(root, run);
  }

  function draw(root, kids, run) {
    listen(root, run);
    patch(root, kids);
  }

  // Lists that intentionally discard their previous rows and focus on refresh.
  function replace(root, kids, run) {
    listen(root, run);
    root.replaceChildren(...kids.map(create));
  }

  // A screen embedded among siblings owned by another module.
  function create(tree) {
    const root = element(tree[0]);
    fill(root, tree);
    return root;
  }

  function mount(parent, tree, run) {
    const root = create(tree);
    listen(root, run);
    parent.appendChild(root);
    return root;
  }

  // Every date in the records, in the reader's own language.
  function dates(value) {
    const found = new Set(JSON.stringify(value).match(/\b\d{4}-\d\d-\d\d\b/g));
    const words = (date, style) => new Date(date + "T12:00").toLocaleDateString(undefined, style);
    return Object.fromEntries([...found].map(date => [date, {
      label: words(date, { weekday: "short", month: "short", day: "numeric" }),
      monthDay: words(date, { month: "short", day: "numeric" }),
      short: words(date, { weekday: "short" }), long: words(date, { weekday: "long" }),
    }]));
  }

  const ask = (op, input) => window.PlannerBlood.ask("screen_tool", op, { ...input, dates: dates(input) });
  window.PlannerView = Object.freeze({ draw, replace, ask, mount, create, fill });
})();
