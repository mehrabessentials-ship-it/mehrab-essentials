import {setupReleases} from './releases.js?v=1';
import {setupReviews} from "./reviews-admin.js";
import {editDetails, itemChanges} from "./order-editor.js?v=measure1";
import {setupSeo} from "./seo-admin.js?v=growth1";
import {setupPopups} from "./popups.js";
import {setupCheck} from "./verify.js";
let signInCheck;
import { setupExtras } from "./cloud-admin-extras.js";

const find = id => document.getElementById(id);
const login = find("login-form");
const stockForm = find("stock-form");
const mapping = find("mapping-form");
let csrf = "";

let selectedOrder;
let orderList = [], choices = [];
const orderForm = find("order-form");
const settingForms = [
  ["discount-settings", "store_discount", value => Math.round(Number(value) * 100)],
  ["whatsapp-settings", "whatsapp_draft_template", value => value.trim()],
];

function pakistanTime(value) {
  return new Date(value).toLocaleString("en-PK", { timeZone: "Asia/Karachi" });
}

function money(value) {
  return `PKR ${Number(value).toLocaleString("en-PK")}`;
}

import {openReceipt} from "./receipt.js?v=share1";
find("print-order").onclick=()=>{if(selectedOrder)openReceipt(selectedOrder)};

find('fabric-sale').onclick=()=>{
  const p=choices.find(x=>x.fabric);
  if(!p)return notice('No available unstitched products.');
  chooseOrder({create:true,id:'',revision:0,order_number:'',customer:'',phone:'',email:'',city:'',address:'',
    status:'New',payment:'Pending',paid:0,delivery_fee:0,delivery_time:'',tracking_number:'',courier:'',tentative_delivery_date:'',
    lines:JSON.stringify([{slug:p.slug,name:p.name,qty:1,meters:4,suit_price:p.price,discount_rate:p.rate}])});
  find('new-number').click();
  orderForm.elements.customer.focus();
};
function chooseOrder(order) {
  for(const id of ['delete-order','print-order','edit-log'])find(id).hidden=!!order.create;
  orderForm.elements.status.disabled=!!order.create;
  orderForm.elements.order_number.readOnly=!!order.create;
  selectedOrder = order;
  find("order-form-title").textContent = order.create?"New fabric order":`Edit ${order.order_number}`;
  find("order-customer").textContent = [order.customer, order.phone, order.email, order.address, order.city]
    .filter(Boolean).join(" · ");
  let mail=find("order-email-status");
  if(!mail){
    mail=document.createElement("p");mail.id="order-email-status";
    mail.style.cssText="white-space:pre-line;overflow-wrap:anywhere";
    find("order-customer").after(mail);
  }
  mail.textContent=(order.mail||[]).join("\n");
  const lines = JSON.parse(order.lines);
  find("order-items").replaceChildren(...lines.map(line => {
    const item = document.createElement("li");
    item.textContent = `${line.name || line.slug} · ${line.display_size || line.size || (line.source_row ? "Control Center row " + line.source_row : "One size")} · ${line.meters?line.meters+' m' + (line.note?' · '+line.note:''):'× '+line.qty}`;
    if(line.measurements){
      const values=document.createElement('p');
      values.textContent='Finished measurements · '+MehrabFit.summary(line.measurements);
      item.append(values);
    }
    return item;
  }));
  for (const field of orderForm.elements) {
    if (field.name) field.value = order[field.name];
  }
  const link = find("order-whatsapp");
  let confirmOrder = find("confirm-cod");
  if (!confirmOrder) {
    confirmOrder = link.cloneNode(false);
    confirmOrder.id = "confirm-cod";
    confirmOrder.textContent = "Confirm COD via WhatsApp";
    link.after(document.createTextNode(" "),confirmOrder);
  }
  let phone = order.phone.replace(/\D/g, "");
  if (phone.startsWith("00")) phone = phone.slice(2);
  if (/^03\d{9}$/.test(phone)) phone = "92" + phone.slice(1);
  link.hidden = !/^[1-9]\d{7,14}$/.test(phone);
  confirmOrder.hidden = link.hidden || order.payment==="Paid" || ["Cancelled","Delivered"].includes(order.status);
  confirmOrder.removeAttribute("href");
  if (!link.hidden) {
    const values = {
      customer: order.customer, order_number: order.order_number, status: order.status,
      subtotal: money(order.subtotal), delivery_fee: money(order.delivery_fee),
      total: money(order.subtotal + order.delivery_fee), order_datetime: pakistanTime(order.created),
      delivery_address: [order.address, order.city].filter(Boolean).join(", "),
      delivery_date: order.tentative_delivery_date ? new Date(order.tentative_delivery_date+"T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}) : "To be confirmed",
      delivery_time: order.delivery_time ? new Date("2000-01-01T"+order.delivery_time+":00Z").toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit",timeZone:"UTC"})+" PKT" : "To be confirmed",
      tracking_link: /^[A-Za-z0-9_-]{32}$/.test(order.tracking_token || "") ? "Track here 👇\n"+location.origin+"/track/"+order.tracking_token : "",
      tracking: order.tracking_number ? [order.courier, order.tracking_number].filter(Boolean).join(" · ") : "",
    };
    if (!confirmOrder.hidden) {
      const draft = `Hey ${order.customer} 👋 Your *Mehrab* order is in!

📦 *${order.order_number}* · *${values.status}*
💵 Cash on delivery: *${values.total}*
📅 Estimated delivery: *${values.delivery_date}*
🕒 Time: *${values.delivery_time}*

Reply *YES* to confirm or *NO* if this wasn’t you. 🤍`;
      confirmOrder.href = "https://wa.me/" + phone + "?text=" + encodeURIComponent(draft);
    }
    const template = find("whatsapp-settings").elements.value.value;
    const message = template.replace(/\{([a-z_]+)\}/g, (match, key) => values[key] ?? match);
    link.href = `https://wa.me/${phone}?text=${encodeURIComponent(message.trim())}`;
  }
  orderForm.hidden = false;
  editDetails(order,order.create?choices.filter(x=>x.fabric):choices,api);
}


function notice(message) {
  find("notice").textContent = message;
}

const extras = setupExtras({ find, api, notice, withFeedback, addRow, money, refreshStock });

window.addEventListener("mehrab:stock-link", ({detail}) => {
  stockForm.hidden=true;
  mapping.reset();
  mapping.elements.slug.value = detail.slug;
  find("mapping-name").textContent=detail.name;
  find("link-size").disabled=false;
  setSizes(detail);
  const tools = find("stock-tools");
  tools.open = true;
  mapping.closest("details").open = true;
  find("mapped-pools")?.remove();
  const options=document.createElement("div");
  options.id="mapped-pools";options.className="cloud-admin-actions";
  for(const [name,qty] of new Map(detail.stock.map(s=>[s.pool,s.quantity]))){
    const adjust=document.createElement("button");
    adjust.type="button";adjust.textContent="Adjust "+name+" ("+qty+") · "+detail.stock.filter(s=>s.pool===name).map(s=>s.size==="-"?"One size":s.size).join(", ");
    adjust.onclick=()=>chooseStock({name,quantity:qty});
    options.append(adjust);
  }
  mapping.prepend(options);
  mapping.elements.size.focus();
  mapping.scrollIntoView({block:"center"});
});
find("add-listing").onclick=event=>withFeedback(event.currentTarget,async()=>{
  const {openStudio}=await import("./studio-create.js");
  openStudio(api,async (data,name)=>{
    find("catalog-search").value=name;
    find("catalog-state").value="";
    find("catalog-style").value="";
    notice(data.slugs.length+" listing(s) saved. "+(data.existingPool?"Existing shared stock kept.":data.quantity?"Shared stock added.":"Zero stock · sold out."));
    await extras.load(location.hash==="#inventory"?"inventory":"products");
  });
});
const loadSeo=setupSeo(find,api);
const reviews=setupReviews(find,api);
const popups=setupPopups(find,api,notice,withFeedback);
async function loadTraffic(){
  const {renderTraffic}=await import('./traffic.js?v=mail2');
  return renderTraffic(api);
}
find('traffic-range').onchange=()=>loadTraffic().catch(e=>notice(e.message));
const releases=setupReleases(api);
function showView() {
  const links = [...document.querySelectorAll("[data-view]")];
  const active = links.find(link => link.hash === location.hash) || links[0];
  for (const link of links) {
    if (link === active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== active.dataset.view;
  }
  find("page-title").textContent = active.textContent;
  if(csrf && active.dataset.view==="releases")releases.load();
  if(csrf && active.dataset.view==="traffic")loadTraffic().catch(e=>notice(e.message));
  if (csrf && active.dataset.view==="reviews") reviews.load().catch(error=>notice(error.message));
  if (csrf && active.dataset.view==="seo") loadSeo().catch(error=>notice(error.message));
  if (csrf && active.dataset.view==="popups") popups.load().catch(error=>notice(error.message));
  if (csrf) extras.load(active.dataset.view).catch(error => notice(error.message));
}

window.addEventListener("hashchange", showView);
find("order-search").addEventListener("input", renderOrders);

function viewOwner(signedIn) {
  document.body.classList.toggle("admin-signed-in", signedIn);
  find("login-header").hidden = signedIn;
  if (signedIn) showView();
  find("login").hidden = signedIn;
  if (signedIn) {
    signInCheck?.remove();
    signInCheck = undefined;
  } else if (!signInCheck) signInCheck = setupCheck(login.querySelector("button"), "admin_login");
  find("owner").hidden = !signedIn;
  if (!signedIn) {
    csrf = "";
    find("traffic-body").replaceChildren();
    releases.clear();
    popups.clear();
    reviews.clear();
    extras.clear();
    find("create-studio")?.close();
    selectedOrder = undefined;
    orderList = [];
    find("order-search").value = "";
    orderForm.hidden = true;
    orderForm.reset();
    find("order-customer").replaceChildren();
    find("order-form-title").replaceChildren();
    find("order-items").replaceChildren();
    find("confirm-cod")?.removeAttribute("href");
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
    if(body instanceof FormData){
      delete options.headers["Content-Type"];
      options.body=body;
    } else options.body = JSON.stringify(body);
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

function setSizes(product) {
  const sizes = product?.collectionSlugs?.includes("unstitched") || product?.name.toLowerCase().includes("unstitched")
    ? [] : product?.sizes ?? [];
  if(!product){mapping.elements.size.replaceChildren();return;}
  mapping.elements.size.replaceChildren(...(sizes.length ? sizes : ["-"]).map(size =>
    option(size === "-" ? "One size / unstitched" : size, size)));
}

function renderOrders() {
  const rows = find("order-rows");
  rows.replaceChildren();
  const query = find("order-search").value.trim().toLowerCase();
  const matches = orderList.filter(order => [order.id, order.order_number, order.phone, order.customer, order.status, order.payment]
    .some(value => (value ?? "").toLowerCase().includes(query)));
  for (const order of matches) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit order";
    edit.setAttribute("aria-label", `Edit order ${order.order_number}`);
    edit.addEventListener("click", () => {
      chooseOrder(order);
      orderForm.elements.order_number.focus();
    });
    const status = document.createElement("span");
    status.className = "cloud-status";
    status.textContent = order.status;
    const actions=document.createElement("div");
    actions.className="bill-actions";
    const print=document.createElement("button");
    print.type="button";
    print.textContent="Print bill";
    print.setAttribute("aria-label","Print bill "+order.order_number);
    print.onclick=()=>openReceipt(order);
    actions.append(edit,print);
    addRow(rows, [order.order_number, order.customer, status, order.payment, money(order.subtotal + order.delivery_fee), actions]);
  }
  if (!matches.length) addRow(rows, [query ? "No matching orders" : "No orders yet", "", "", "", "", ""]);

}

async function refreshStock() {
  stockForm.hidden = true;
  find("mapped-pools")?.remove();
  renderStock(await api("/admin/stock"));
}

function renderStock(inventory) {
  const stock = find("stock-rows");
  stock.replaceChildren();
  for (const pool of inventory.pools) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Adjust";
    edit.setAttribute("aria-label", `Adjust stock for ${pool.name}`);
    edit.addEventListener("click", () => chooseStock(pool));
    addRow(stock, [pool.name, pool.quantity+" suits · "+(pool.quantity*4)+" m", edit]);
  }
  if (!inventory.pools.length) addRow(stock, ["No stock pools yet", "", ""]);
}

async function refresh() {
  const [inventory, orders, settings] = await Promise.all([
    api("/admin/stock"), api("/admin/orders"), api("/admin/settings"),
  ]);
  renderStock(inventory);
  orderList = orders.orders; choices = orders.choices;
  find("order-count").textContent = orders.total;
  find("pending-count").textContent = orders.pending;
  renderOrders();

  const delivery = find("fee-settings").elements;
  delivery.value.value = settings.fee;
  delivery.threshold.value = settings.threshold;
  delivery.cities.value = Object.entries(settings.cities).map(([city, fee]) => `${city}=${fee}`).join("\n");
  find("discount-settings").elements.value.value = settings.rate;
  find("whatsapp-settings").elements.value.value = settings.template;
  find("whatsapp-placeholders").textContent = settings.placeholders.map(field => `{${field}}`).join(" ");
  const current = orders.orders.find(order => order.id === selectedOrder?.id);
  if (current) chooseOrder(current);
  else orderForm.hidden = true;


  mapping.reset();
  mapping.elements.slug.value="";
  find("link-size").disabled=true;
  find("mapped-pools")?.remove();
  find("mapping-name").textContent="Choose Stock on a product above";
  setSizes();

}

async function withFeedback(button, action) {
  button.disabled = true;
  notice("");
  try { await action(); }
  catch (error) { notice(error.message); }
  finally { button.disabled = false; }
}

find("delete-order").addEventListener("click", event => {
  if (!selectedOrder) return;
  const {id, revision, order_number:number, customer, status, paid} = selectedOrder;
  const stock = status === "Cancelled" ? "Stock is already released." : "Reserved stock will be returned.";
  const warning = paid || ["Dispatched","Delivered"].includes(status) ? "No refund or courier cancellation will be issued. " : "";
  if (!window.confirm(`Delete order ${number} for ${customer} (${status})?\n\n${warning}${stock} This removes it from Orders and sales reports. An audit record is retained.`)) return;
  withFeedback(event.currentTarget, async () => {
    await api("/admin/orders/delete", {id, revision, number});
    if (selectedOrder?.id === id) {
      selectedOrder = undefined;
      orderForm.hidden = true;
    }
    orderList = orderList.filter(order => order.id !== id);
    renderOrders();
    await refresh();
    notice(`Order ${number} deleted.`);
  });
});

orderForm.addEventListener("submit", event => {
  event.preventDefault();
  withFeedback(orderForm.querySelector('button[type="submit"]'), async () => {
    const fields = Object.fromEntries(new FormData(orderForm));
    const result=await api("/admin/orders", { ...fields, ...(selectedOrder.create?{create:true,status:"New"}:{}), ...itemChanges(), id: selectedOrder.id, revision: selectedOrder.revision,
      paid: Number(fields.paid), delivery_fee: Number(fields.delivery_fee) });
    if(result.id)selectedOrder={id:result.id};
    await refresh();
    notice("Order saved.");
  });
});

find("fee-settings").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.currentTarget;
  withFeedback(form.querySelector("button"), async () => {
    const { value, cities, threshold } = Object.fromEntries(new FormData(form));
    await api("/admin/settings", {
      key: "delivery_rules", value: { fee: Number(value), cities, threshold: Number(threshold) },
    });
    notice("Delivery rules saved.");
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
    if (!signInCheck) throw new Error("Wait for the security check.");
    const verification = signInCheck.take();
    const session = await api("/admin/login", {...Object.fromEntries(new FormData(login)),verification})
      .catch(error => {signInCheck.reset();throw error;});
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
    showView();
    notice("Stock updated.");
  });
});


mapping.addEventListener("submit", event => {
  event.preventDefault();
  withFeedback(mapping.querySelector("button"), async () => {
    await api("/admin/stock/mapping", Object.fromEntries(new FormData(mapping)));
    mapping.elements.pool.value = "";
    await refresh();
    showView();
    notice("Product size linked to stock pool.");
  });
});

find("refresh").addEventListener("click", event => withFeedback(event.currentTarget, async () => {
  if(location.hash==='#releases')return releases.load();
  stockForm.hidden = true;
  await refresh();
  showView();
  notice("Admin refreshed.");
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
  if (!csrf) viewOwner(false);
  if (error.message !== "Sign in first.") notice(error.message);
}
