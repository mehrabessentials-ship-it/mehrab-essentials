const find = id => document.getElementById(id);
const login = find("login-form");
const stockForm = find("stock-form");
const mapping = find("mapping-form");
let csrf = "";
let products = [];
let selectedOrder;
const orderForm = find("order-form");
const settingForms = [
  ["fee-settings", "delivery_fee", Number],
  ["discount-settings", "store_discount", value => Math.round(Number(value) * 100)],
  ["whatsapp-settings", "whatsapp_draft_template", value => value.trim()],
];

function pakistanTime(value) {
  return new Date(value).toLocaleString("en-PK", { timeZone: "Asia/Karachi" });
}

function money(value) {
  return `PKR ${Number(value).toLocaleString("en-PK")}`;
}

function chooseOrder(order) {
  selectedOrder = order;
  find("order-form-title").textContent = `Edit ${order.id}`;
  find("order-customer").textContent = [order.customer, order.phone, order.email, order.address, order.city]
    .filter(Boolean).join(" · ");
  const lines = JSON.parse(order.lines);
  find("order-items").replaceChildren(...lines.map(line => {
    const item = document.createElement("li");
    item.textContent = `${line.name || line.slug} · ${line.size || "One size"} · × ${line.qty}`;
    return item;
  }));
  for (const field of orderForm.elements) {
    if (field.name) field.value = order[field.name];
  }
  const link = find("order-whatsapp");
  let phone = order.phone.replace(/\D/g, "");
  if (phone.startsWith("00")) phone = phone.slice(2);
  if (/^03\d{9}$/.test(phone)) phone = "92" + phone.slice(1);
  link.hidden = !/^[1-9]\d{7,14}$/.test(phone);
  if (!link.hidden) {
    const values = {
      customer: order.customer, order_number: order.id, status: order.status,
      subtotal: money(order.subtotal), delivery_fee: money(order.delivery_fee),
      total: money(order.subtotal + order.delivery_fee), order_datetime: pakistanTime(order.created),
      delivery_address: [order.address, order.city].filter(Boolean).join(", "),
      delivery_date: order.tentative_delivery_date || "To be confirmed",
      tracking: order.tracking_number ? [order.courier, order.tracking_number].filter(Boolean).join(" · ") : "",
    };
    const template = find("whatsapp-settings").elements.value.value;
    const message = template.replace(/\{([a-z_]+)\}/g, (match, key) => values[key] ?? match);
    link.href = `https://wa.me/${phone}?text=${encodeURIComponent(message.trim())}`;
  }
  orderForm.hidden = false;
}


function notice(message) {
  find("notice").textContent = message;
}

function viewOwner(signedIn) {
  find("login").hidden = signedIn;
  find("owner").hidden = !signedIn;
  if (!signedIn) {
    csrf = "";
    selectedOrder = undefined;
    orderForm.hidden = true;
    orderForm.reset();
    find("order-customer").replaceChildren();
    find("order-form-title").replaceChildren();
    find("order-items").replaceChildren();
    find("order-whatsapp").removeAttribute("href");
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
  const [inventory, orders, catalog, settings] = await Promise.all([
    api("/admin/stock"), api("/admin/orders"), api("/admin/catalog"), api("/admin/settings"),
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
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Open";
    edit.setAttribute("aria-label", `Open order ${order.id}`);
    edit.addEventListener("click", () => {
      chooseOrder(order);
      orderForm.elements.status.focus();
    });
    addRow(rows, [order.id, pakistanTime(order.created), order.status, money(order.subtotal + order.delivery_fee), edit]);
  }
  if (!orders.orders.length) addRow(rows, ["No orders yet", "", "", "", ""]);

  find("fee-settings").elements.value.value = settings.fee;
  find("discount-settings").elements.value.value = settings.rate;
  find("whatsapp-settings").elements.value.value = settings.template;
  find("whatsapp-placeholders").textContent = settings.placeholders.map(field => `{${field}}`).join(" ");
  const current = orders.orders.find(order => order.id === selectedOrder?.id);
  if (current) chooseOrder(current);
  else orderForm.hidden = true;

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

orderForm.addEventListener("submit", event => {
  event.preventDefault();
  withFeedback(orderForm.querySelector("button"), async () => {
    const fields = Object.fromEntries(new FormData(orderForm));
    await api("/admin/orders", { ...fields, id: selectedOrder.id, revision: selectedOrder.revision,
      paid: Number(fields.paid), delivery_fee: Number(fields.delivery_fee) });
    await refresh();
    notice("Order saved.");
  });
});

for (const [id, key, convert] of settingForms) {
  const form = find(id);
  form.addEventListener("submit", event => {
    event.preventDefault();
    withFeedback(form.querySelector("button"), async () => {
      await api("/admin/settings", { key, value: convert(form.elements.value.value) });
      if (selectedOrder && id === "whatsapp-settings") chooseOrder(selectedOrder);
      notice("Setting saved.");
    });
  });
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
