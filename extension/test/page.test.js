"use strict";
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { createContext, runInContext } = require("node:vm");
const P99 = require("../lib.js");

const origin = "https://example.com";
const source = readFileSync(require.resolve("../page.js"), "utf8");

function loginPage() {
  class Input {
    constructor(form, type) {
      this.form = form;
      this.type = type;
      this.attributes = new Map();
      this.isConnected = true;
      this.value = "";
    }

    get value() { return this.text; }
    set value(text) { this.text = text; }
    getBoundingClientRect() { return { width: 100, height: 24 }; }
    dispatchEvent() {}
    hasAttribute(name) { return this.attributes.has(name); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    get formAction() { return this.getAttribute("formaction"); }
    get formMethod() { return this.getAttribute("formmethod"); }
  }

  class Node {
    getRootNode() { return document; }
  }
  class Element extends Node {
    hasAttribute(key) { return this.attributes.has(key); }
    setAttribute(key, value) { this.attributes.set(key, value); }
  }
  class Form extends Element {
    constructor() {
      super();
      this.attributes = new Map();
      this.action = origin + "/login";
      this.method = "post";
      this.isConnected = true;
    }
    get action() { return this.actionUrl; }
    set action(url) { this.actionUrl = url; }
    get method() { return this.attributes.get("method") || "get"; }
    set method(name) { this.attributes.set("method", name); }
    querySelectorAll() { return this.elements; }
  }
  const form = new Form();
  const password = new Input(form, "password");
  form.elements = [password];
  const external = [];
  const location = { origin, href: origin + "/login" };
  const document = {
    activeElement: password, prerendering: false,
    querySelectorAll(selector) {
      const controls = [...form.elements, ...external];
      return selector.includes("[formaction]") ? controls.filter(el => el.hasAttribute("formaction") || el.hasAttribute("formmethod")) : controls;
    },
  };
  const detected = { form, type: "login", fields: [{ el: password, type: "password" }] };
  const P99Detect = { run: () => [detected] };
  const context = createContext({
    URL, Node, Element, document, location, P99, P99Detect, HTMLFormElement: Form, HTMLInputElement: Input,
    HTMLSelectElement: class {}, HTMLTextAreaElement: class {}, Event: class {},
    getComputedStyle: () => ({ display: "block", visibility: "visible" }),
  });
  runInContext(source, context);
  return { api: context.__p99, detected, document, external, form, location, password, Input };
}

test("fills the original field only for an active request", () => {
  const { api, password } = loginPage();
  assert.equal(api.probe("one", origin, null).mode, "login");
  assert.equal(api.fill("one", origin, { password: "test password" }, true), true);
  assert.equal(password.value, "test password");
  assert.equal(api.fill("one", origin, { password: "another value" }, true), false);
});

test("stops filling when the route, form destination or original field changes", () => {
  for (const update of [
    ({ location }) => { location.href = origin + "/account"; },
    ({ form }) => { form.action = origin + "/other-action"; },
    ({ form }) => { form.method = "dialog"; },
    ({ password, form, document, Input }) => {
      password.isConnected = false;
      form.elements = [new Input(form, "password")];
      document.activeElement = form.elements[0];
    },
  ]) {
    const page = loginPage();
    assert.equal(page.api.probe("one", origin, null).mode, "login");
    update(page);
    assert.equal(page.api.fill("one", origin, { password: "test password" }, false), false);
    assert.equal(page.password.value, "");
    assert.equal(page.form.elements[0].value, "");
  }
});

test("an inline selection stays on the field the user selected", () => {
  const { api, document, form, password, Input } = loginPage();
  const focused = new Input(form, "password");
  form.elements.push(focused);
  document.activeElement = focused;
  api.select("selected", password);
  assert.equal(api.probe("selected", origin, null, true).mode, "login");
  api.fill("selected", origin, { password: "test password" }, true);
  assert.equal(password.value, "test password");
  assert.equal(focused.value, "");
  assert.equal(api.probe("selected", origin, null, true), null);
});

test("native credential forms must use POST and username-only forms can use GET", () => {
  const { api, detected, form, password, Input } = loginPage();
  form.method = "get";
  assert.equal(api.probe("password", origin, null), null);

  const usernameStep = loginPage();
  const username = new Input(usernameStep.form, "text");
  username.attributes.set("autocomplete", "username");
  usernameStep.form.method = "get";
  usernameStep.form.elements = [username];
  usernameStep.document.activeElement = username;
  usernameStep.detected.fields = [{ el: username, type: "username" }];
  assert.equal(usernameStep.api.probe("username", origin, null).mode, "username");
  assert.equal(usernameStep.api.fill("username", origin, { username: "alice" }, true), true);
  assert.equal(username.value, "alice");

  detected.form = null;
  password.form = null;
  assert.equal(api.probe("standalone", origin, null).mode, "login");
  assert.equal(api.fill("standalone", origin, { password: "test password" }, true), true);
});

test("an external image submitter's declared route stays bound to the fill", () => {
  const { api, external, form, password, Input } = loginPage();
  const image = new Input(form, "image");
  image.attributes.set("formaction", origin + "/submit");
  image.attributes.set("formmethod", "post");
  external.push(image);
  assert.equal(api.probe("one", origin, null).mode, "login");
  image.attributes.set("formaction", origin + "/other-action");
  assert.equal(api.fill("one", origin, { password: "test password" }, true), false);
  assert.equal(password.value, "");
  assert.equal(api.probe("two", origin, null).mode, "login");
  image.attributes.set("formmethod", "dialog");
  assert.equal(api.fill("two", origin, { password: "test password" }, true), false);
  assert.equal(password.value, "");
});

test("identity hints stay inside the selected formless group", () => {
  const { api, detected, document, external, form, Input } = loginPage();
  const email = new Input(null, "email");
  const city = new Input(null, "text");
  city.attributes.set("autocomplete", "address-level2");
  const unrelated = new Input(form, "email");
  const elsewhere = new Input(null, "email");
  external.push(email, city, unrelated, elsewhere);
  detected.form = { isConnected: true, querySelectorAll: () => [email, city, unrelated] };
  detected.type = "noop";
  detected.fields = [{ el: email, type: "email" }];
  document.activeElement = email;
  assert.equal(api.probe("identity", origin, null).mode, "identity");
  assert.equal(api.fill("identity", origin, { identity: { email: "alice@example.com", city: "Bristol" } }, true), true);
  assert.equal(email.value, "alice@example.com");
  assert.equal(city.value, "Bristol");
  assert.equal(unrelated.value, "");
  assert.equal(elsewhere.value, "");
});

function implicitLogin(url = "https://example.com/app/#/login") {
  const page = loginPage();
  page.form.attributes.clear();
  page.location.href = page.form.action = url;
  page.location.origin = new URL(url).origin;
  return page;
}

for (const inline of [true, false]) {
  for (const url of ["https://example.com:5001/#/signin/password", "https://example.com/app/#/login"]) {
    test("implicit login requires POST before writing " + url + " inline=" + inline, () => {
      const { api, form, password, location, Input, detected } = implicitLogin(url);
      if (!url.includes("5001")) {
        const user = new Input(form, "text");
        form.elements.unshift(user);
        detected.fields.unshift({ el: user, type: "username" });
      }
      if (inline) api.select("a", password);
      assert.equal(api.probe("a", location.origin, null, inline).mode, "login");
      assert.equal(form.method, "get");
      password.dispatchEvent = () => assert.equal(form.method, "post");
      assert.equal(api.fill("a", location.origin, { username: "tester", password: "dummy" }, true), true);
      assert.equal(password.value, "dummy");
      assert.equal(form.method, "post");
      if (form.elements.length === 2) assert.equal(form.elements[0].value, "tester");
    });
  }
}

for (const [label, change] of [
  ["explicit GET", ({form}) => {form.method = "get";}],
  ["empty method", ({form}) => {form.method = "";}],
  ["explicit action", ({form}) => form.attributes.set("action", "")],
  ["another port", ({form}) => {form.action = "https://example.com:8443/";}],
  ["external override", ({form, Input, external}) => {
    const button = new Input(form, "submit");
    button.attributes.set("formmethod", "post");
    external.push(button);
  }],
]) {
  test("reject " + label + " before and after probe", () => {
    const page = implicitLogin();
    assert.ok(page.api.probe("a", origin, null));
    change(page);
    assert.equal(page.api.probe("b", origin, null), null);
    assert.equal(page.api.fill("a", origin, {password:"dummy"}, true), false);
    assert.equal(page.password.value, "");
  });
}
test("cancel and save never modify a form", () => {
  const {api,form}=implicitLogin();
  api.probe("a", origin, null);
  api.cancel("a");
  assert.equal(api.probe("save",origin,"save"),null);
  assert.equal(api.fill("a",origin,{password:"dummy"},true),false);
  assert.equal(form.hasAttribute("method"),false);
});
test("revalidate after a username input handler removes POST", () => {
  const {api,form,password,Input,detected}=implicitLogin();
  const user=new Input(form,"text");
  form.elements.unshift(user);
  detected.fields.unshift({el:user,type:"username"});
  user.dispatchEvent=()=>form.attributes.clear();
  api.probe("a",origin,null);
  assert.equal(api.fill("a",origin,{username:"tester",password:"dummy"},true),false);
  assert.equal(password.value,"");
});
