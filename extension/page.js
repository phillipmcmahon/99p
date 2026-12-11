// Injected into the page's top frame (isolated world) by the service worker,
// or loaded as an optional content script. Finds fields with Proton's
// detection engine (vendor/autofill.js) and fills them.
"use strict";

if (!globalThis.__p99) {
  const visible = el => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none" && !el.disabled && !el.readOnly;
  };
  const labelOf = el => (el.labels && el.labels[0] ? el.labels[0].textContent : "") || el.getAttribute("aria-label") || "";
  const setAny = (el, value) => {
    if (el instanceof HTMLSelectElement) {
      const v = value.trim().toLowerCase();
      const opt = [...el.options].find(o => o.value.toLowerCase() === v || o.text.trim().toLowerCase() === v);
      if (!opt) return;
      el.value = opt.value;
    } else {
      // Use the native setter so frameworks (React etc.) notice the change.
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  // Detection runs again when the page has changed (fields added or
  // removed) or after a second; hover and focus reuse the last result.
  let last = null;
  const stale = () => !last || Date.now() - last.at > 1000 ||
    last.n !== document.querySelectorAll("input, select, textarea").length ||
    last.forms.some(f => f.fields.some(x => !x.el.isConnected));
  const detect = () => {
    if (stale()) {
      const n = document.querySelectorAll("input, select, textarea").length;
      let forms = [];
      try { forms = globalThis.P99Detect ? P99Detect.run() : []; } catch { /* never break the page */ }
      last = { n, at: Date.now(), forms: forms.map(f => ({ ...f, plan: P99.plan(f) })) };
    }
    return last.forms;
  };
  const formOf = el => el && detect().find(f => f.fields.some(x => x.el === el));
  // A visible password field the engine did not type still gets a login fill.
  const bare = el => ({ form: el.form, type: "login", fields: [{ el, type: "password" }],
    plan: { mode: "login", passwords: [0], otp: null, username: null, hiddenUsername: null, identity: [] } });
  const usernameField = el => ["text", "email"].includes(el.type) && (
    (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).includes("username") ||
    [el.name, el.id, el.placeholder, labelOf(el)].some(s => /^user[ _-]?name$/i.test((s || "").trim()))
  );
  const looseForm = el => {
    if (!(el instanceof HTMLInputElement) || !visible(el)) return null;
    if (el.type === "password") return bare(el);
    if (!usernameField(el)) return null;
    const fields = [{ el, type: "username" }];
    return { form: el.form, type: "noop", fields, plan: P99.plan({ type: "noop", fields }) };
  };
  const targetOf = el => {
    const detected = formOf(el);
    if (detected?.plan.mode && !(detected.plan.mode === "identity" && usernameField(el))) return detected;
    return looseForm(el) || detected;
  };

  // The form to fill: the one holding the focused field, else the first
  // login, signup, change or code form, else an identity form.
  const targets = new Map();
  let selection;
  const formProperty = (form, name) => Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, name).get.call(form);
  const formDestination = (form, sensitive, allowImplicit = false) => {
    // Named controls can shadow form properties. Use the native accessors.
    const action = formProperty(form, "action");
    const method = formProperty(form, "method");
    const routes = [[action, method]];
    // form.elements omits image submitters. Owner lookup also covers controls
    // associated with this form from elsewhere in the same tree.
    const overrides = Node.prototype.getRootNode.call(form).querySelectorAll(
      "input[formaction], input[formmethod], button[formaction], button[formmethod]",
    );
    for (const el of overrides) {
      if (el.form !== form || !["submit", "image"].includes(el.type)) continue;
      routes.push([el.hasAttribute("formaction") ? el.formAction : action,
        el.hasAttribute("formmethod") ? el.formMethod : method]);
    }
    // Never treat an explicit GET, action or submit override as an omitted method.
    if (allowImplicit && method === "get" && routes.length === 1 &&
        !Element.prototype.hasAttribute.call(form, "method") &&
        !Element.prototype.hasAttribute.call(form, "action") &&
        action === location.href) return "implicit";
    return routes.every(([action, method]) => {
      if (sensitive && method !== "post") return false;
      try {
        const url = new URL(action, location.href);
        return url.protocol === "https:" && url.origin === location.origin && !url.username && !url.password;
      } catch { return false; }
    }) ? JSON.stringify(routes) : null;
  };
  const pick = () => {
    const el = document.activeElement;
    const own = targetOf(el);
    if (own && own.plan.mode) return own;
    const forms = detect();
    const pw = [...document.querySelectorAll("input[type=password]")].find(visible);
    return forms.find(f => ["login", "signup", "change", "totp", "username"].includes(f.plan.mode)) ||
      (pw && bare(pw)) ||
      [...document.querySelectorAll("input")].filter(usernameField).map(looseForm).find(Boolean) ||
      forms.find(f => f.plan.mode === "identity") || null;
  };
  const els = (f, list) => list.map(i => f.fields[i].el);

  // Identity fields of `f`: the engine's, then hints for the fields it left
  // untyped in the same form (selects, textareas, address line 2...).
  const identityTargets = (f, focused) => {
    const scope = f.form;
    const owner = scope instanceof HTMLFormElement ? scope : null;
    const inGroup = el => el.form === owner && (scope !== null || el === focused);
    const out = f.plan.identity.map(({ i, key }) => ({ el: f.fields[i].el, key })).filter(({ el }) => inGroup(el));
    if (!scope) return out;
    const typed = new Set(f.fields.map(x => x.el));
    for (const el of scope.querySelectorAll("input, select, textarea")) {
      if (!inGroup(el) || typed.has(el) || !visible(el)) continue;
      if (["hidden", "submit", "button", "checkbox", "radio", "file", "image", "reset"].includes(el.type)) continue;
      const key = P99.identityKey({ type: el.type, autocomplete: el.getAttribute("autocomplete") || "", name: el.name,
        id: el.id, placeholder: el.placeholder || "", label: labelOf(el) });
      if (key) out.push({ el, key });
    }
    return out;
  };

  globalThis.__p99 = {
    // What the field is for: { mode, hasPassword, role: "username"|"password"|"otp"|"identity"|null }.
    // A change-password form reads as a login (fill the current password).
    roleOf(el) {
      const f = targetOf(el);
      if (!f) return { mode: null, hasPassword: false, role: null };
      const p = f.plan;
      const i = f.fields.findIndex(x => x.el === el);
      // An email field fills from an identity, except the username of a login.
      const email = i >= 0 && f.fields[i].type === "email" && !["login", "change", "username"].includes(p.mode);
      const role = email ? "identity" : i === p.username ? "username" : p.passwords.includes(i) ? "password" :
        i === p.otp ? "otp" : p.identity.some(x => x.i === i) ? "identity" : null;
      return { mode: p.mode === "change" ? "login" : p.mode, hasPassword: p.passwords.length > 0, role };
    },
    // force: "signup" (generate), "save" (save what was typed, password
    // included) or "identity" (fill an identity).
    select(id, field) {
      selection = { id, field, owner: field.form, type: field.type, url: location.href };
    },
    probe(id, origin, force, selected) {
      if (location.origin !== origin || document.prerendering) return null;
      let target;
      let focused = document.activeElement;
      if (selected) {
        if (selection?.id !== id) return null;
        const { field, owner, type, url } = selection;
        selection = null;
        if (!field.isConnected || field.form !== owner || field.type !== type || location.href !== url) return null;
        target = targetOf(field);
        focused = field;
      } else {
        target = pick();
      }
      if (!target?.plan.mode) return null;
      const p = target.plan;
      const userEl = target.fields[p.username ?? p.hiddenUsername]?.el;
      const username = userEl && userEl.value ? userEl.value : null;
      let mode = p.mode === "change" ? "login" : p.mode;
      if (force === "save" || (force === "signup" && p.passwords.length && p.mode !== "change")) {
        mode = "signup";
      } else if (force === "identity" && p.identity.length) {
        mode = "identity";
      } else if (p.mode === "login" && userEl && visible(userEl) && !els(target, p.passwords).some(visible) && p.otp === null) {
        mode = "username";
      }
      const identity = mode === "identity" ? identityTargets(target, focused) : [];
      if (mode === "identity" && !identity.length) return null;
      const fields = (mode === "identity" ? identity : target.fields)
        .map(({ el }) => ({ el, owner: el.form, type: el.type }));
      const sensitive = mode !== "username" && mode !== "identity";
      const owners = [...new Set(fields.map(f => f.owner).filter(Boolean))];
      const allowImplicit = mode === "login" && p.mode === "login" && !force &&
        owners.length === 1 && p.passwords.length === 1 &&
        els(target, p.passwords).some(el => el.form === owners[0] && el.type === "password" && visible(el));
      const destinations = owners.map(form => ({ form, route: formDestination(form, sensitive, allowImplicit) }));
      if (destinations.some(({ route }) => route === null)) return null;
      targets.set(id, { target, identity, destinations, fields, sensitive, url: location.href });
      if (force === "save") return { mode, username, password: els(target, p.passwords).map(el => el.value).find(Boolean) || null };
      return { mode, username: mode === "identity" ? null : username };
    },
    cancel(id) { targets.delete(id); },
    fill(id, origin, creds, final) {
      const bound = targets.get(id);
      if (final) targets.delete(id);
      if (!bound || location.origin !== origin || location.href !== bound.url || document.prerendering) return false;
      const { target: f, identity, destinations, fields, sensitive } = bound;
      if (!sensitive && (creds.password || creds.totp)) return false;
      const valid = () => location.href === bound.url && (!f.form || f.form.isConnected) &&
        destinations.every(({ form, route }) => form.isConnected && formDestination(form, sensitive, route === "implicit") === route) &&
        fields.every(({ el, owner, type }) => el.isConnected && el.form === owner && el.type === type);
      if (!valid()) return false;
      const implicit = destinations.find(d => d.route === "implicit");
      if (implicit) {
        if (!creds.password || creds.signup || creds.identity || !els(f, f.plan.passwords).some(visible)) return false;
        // Leave POST in place while credentials may remain in the document.
        Element.prototype.setAttribute.call(implicit.form, "method", "post");
        implicit.route = JSON.stringify([[bound.url, "post"]]);
        if (!valid()) return false;
      }
      const write = (el, value) => {
        if (valid() && fields.some(field => field.el === el) && visible(el)) setAny(el, value);
      };
      const p = f.plan;
      if (creds.identity) {
        for (const { el, key } of identity) {
          const v = P99.identityValue(creds.identity, key);
          if (v && !el.value) write(el, v);
        }
        return true;
      }
      if (creds.username && p.username !== null && !f.fields[p.username].el.value) write(f.fields[p.username].el, creds.username);
      if (implicit && !valid()) return false;
      // A signup fills every password field of the form (password and confirmation).
      const all = f.fields.map((x, i) => i).filter(i => ["password", "new-password"].includes(f.fields[i].type));
      if (creds.password) for (const el of els(f, creds.signup ? all : p.passwords)) write(el, creds.password);
      if (creds.totp && p.otp !== null) write(f.fields[p.otp].el, creds.totp);
      return true;
    },
  };
}
