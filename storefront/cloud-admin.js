const find = id => document.getElementById(id);
const login = find("login-form");
const stockForm = find("stock-form");
const mapping = find("mapping-form");
let csrf = "";
let products = [];

function notice(message) {
  find("notice").textContent = message;
}

function viewOwner(signedIn) {
  find("login").hidden = signedIn;
  find("owner").hidden = !signedIn;
  if (!signedIn) {
    csrf = "";
    stockForm.hidden = true;
    stockForm.reset();
    find("stock-rows").replaceChildren();
    find("order-rows").replaceChildren();
  }
}

async function api(path, body) {
  const options = { credentials: "same-origin", cache: "no-store" };
  if (body !== undefined) {
    options.method = "POST";
    options.headers = { "Content-Type": "application/json", "X-CSRF-Token": csrf };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== "/admin/login") viewOwner(false);
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

function addRow(container, values) {
  const row = container.insertRow();
  for (const value of values) {
    const cell = row.insertCell();
    if (value instanceof HTMLElement) cell.append(value);
    else cell.textContent = value;
  }
  return row;
}

function chooseStock(pool) {
  stockForm.reset();
  stockForm.elements.pool.value = pool.name;
  stockForm.elements.before.value = pool.quantity;
  stockForm.elements.quantity.value = pool.quantity;
  find("stock-form-title").textContent = `Adjust stock for ${pool.name} (current: ${pool.quantity})`;
  stockForm.hidden = false;
  stockForm.elements.quantity.focus();
}

function option(label, value) {
  const element = document.createElement("option");
  element.textContent = label;
  element.value = value;
  return element;
}

function setSizes() {
  const product = products.find(item => item.slug === mapping.elements.slug.value);
  const sizes = product?.collectionSlugs?.includes("unstitched") || product?.name.toLowerCase().includes("unstitched")
    ? [] : product?.sizes ?? [];
  mapping.elements.size.replaceChildren(...(sizes.length ? sizes : ["-"]).map(size =>
    option(size === "-" ? "One size / unstitched" : size, size)));
}

async function refresh() {
  const [inventory, orders, catalog] = await Promise.all([
    api("/admin/stock"), api("/admin/orders"), api("/admin/catalog"),
  ]);
  const stock = find("stock-rows");
  stock.replaceChildren();
  for (const pool of inventory.pools) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Adjust";
    edit.setAttribute("aria-label", `Adjust stock for ${pool.name}`);
    edit.addEventListener("click", () => chooseStock(pool));
    addRow(stock, [pool.name, pool.quantity, edit]);
  }
  if (!inventory.pools.length) addRow(stock, ["No stock pools yet", "", ""]);

  const rows = find("order-rows");
  rows.replaceChildren();
  for (const order of orders.orders) {
    const date = new Date(order.created).toLocaleString("en-PK", { timeZone: "Asia/Karachi" });
    const total = `PKR ${Number(order.subtotal + order.delivery_fee).toLocaleString("en-PK")}`;
    addRow(rows, [order.id, date, order.status, total]);
  }
  if (!orders.orders.length) addRow(rows, ["No orders yet", "", "", ""]);

  products = catalog.products;
  const selected = mapping.elements.slug.value;
  mapping.elements.slug.replaceChildren(...products.map(product => option(product.name, product.slug)));
  if (products.some(product => product.slug === selected)) mapping.elements.slug.value = selected;
  setSizes();
}

async function withFeedback(button, action) {
  button.disabled = true;
  notice("");
  try { await action(); }
  catch (error) { notice(error.message); }
  finally { button.disabled = false; }
}

login.addEventListener("submit", event => {
  event.preventDefault();
  withFeedback(login.querySelector("button"), async () => {
    const session = await api("/admin/login", Object.fromEntries(new FormData(login)));
    csrf = session.csrf;
    login.elements.password.value = "";
    viewOwner(true);
    await refresh();
    notice("Signed in.");
  });
});

stockForm.addEventListener("submit", event => {
  event.preventDefault();
  withFeedback(stockForm.querySelector("button"), async () => {
    const { pool, before, quantity, reason } = Object.fromEntries(new FormData(stockForm));
    await api("/admin/stock", { pool, before: Number(before), quantity: Number(quantity), reason });
    stockForm.hidden = true;
    await refresh();
    notice("Stock updated.");
  });
});

mapping.elements.slug.addEventListener("change", setSizes);
mapping.addEventListener("submit", event => {
  event.preventDefault();
  withFeedback(mapping.querySelector("button"), async () => {
    await api("/admin/stock/mapping", Object.fromEntries(new FormData(mapping)));
    mapping.elements.pool.value = "";
    await refresh();
    notice("Product size linked to stock pool.");
  });
});

find("refresh").addEventListener("click", event => withFeedback(event.currentTarget, async () => {
  stockForm.hidden = true;
  await refresh();
  notice("Inventory and orders refreshed.");
}));
find("logout").addEventListener("click", event => withFeedback(event.currentTarget, async () => {
  await api("/admin/logout", {});
  viewOwner(false);
  notice("Signed out.");
}));

try {
  const session = await api("/admin/session");
  csrf = session.csrf;
  viewOwner(true);
  await refresh();
} catch (error) {
  if (error.message !== "Sign in first.") notice(error.message);
}
