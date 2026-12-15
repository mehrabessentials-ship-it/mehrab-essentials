const headers = ["date", "order", "line", "customer", "suit", "sku", "variant", "status", "payment",
  "units", "sales", "delivery", "discount", "received"];
const numeric = new Set(["units", "sales", "delivery", "discount", "received"]);

function readCsv(text) {
  const rows = [];
  let cells = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        value += char;
        index++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (char === "," || char === "\n")) {
      cells.push(value.trim());
      value = "";
      if (char === "\n") {
        if (cells.some(Boolean)) rows.push(cells);
        cells = [];
      }
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted field.");
  if (value || cells.length) rows.push([...cells, value.trim()]);
  const columns = rows.shift()?.map(key => key.toLowerCase());
  if (!columns || new Set(columns).size !== headers.length ||
      columns.length !== headers.length || !headers.every(key => columns.includes(key))) {
    throw new Error("Use the Sales Log CSV template headers.");
  }
  return rows.map(row => {
    if (row.length !== columns.length) throw new Error("A CSV row has the wrong number of columns.");
    return Object.fromEntries(columns.map((key, i) => [key, numeric.has(key) ? Number(row[i]) : row[i]]));
  });
}

export function setupExtras({ find, api, notice, withFeedback, addRow, money, refreshStock }) {
  const expense = find("expense-form");
  const sales = find("sales-import");
  const product = find("product-form");
  let products = [];
  find("sales-template").href = "data:text/csv;charset=utf-8," + encodeURIComponent(headers.join(",") + "\r\n");

  const tiles=find("product-tiles"), dialog=find("product-dialog");
  const search=find("catalog-search"), state=find("catalog-state"), style=find("catalog-style");
  let revision=0;
  const el=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  function image(p) {
    const img=el("img");
    img.alt=p.name;
    img.loading="lazy";
    const fallback=()=>img.replaceWith(el("span","Photo unavailable","missing-photo"));
    img.onerror=fallback;
    if(p.image?.startsWith("https://res.cloudinary.com/"))img.src=p.image;
    else if(p.image)img.src="/"+p.image.replace(/^\/+/, "");
    else return el("span","No photo","missing-photo");
    return img;
  }
  let quantityFields = [];
  function edit(p) {
    const area = find("edit-quantities");
    area.replaceChildren();
    const pools = new Map(p.stock.map(row => [row.pool,row.quantity]));
    quantityFields = Array.from(pools, ([pool,before]) => {
      const sizes = p.stock.filter(row => row.pool === pool && row.size !== "-").map(row => row.size);
      const label = el("label", "Quantity" + (pools.size > 1 && sizes.length ? " · " + sizes.join(", ") : ""));
      const input = el("input");
      Object.assign(input, {type:"number", min:"0", max:"100000", step:"1", required:true, value:String(before)});
      label.append(input);
      area.append(label);
      if (p.stock.some(row => row.pool === pool && row.shared))
        area.append(el("small", "Shared stock · " + pool + ". Changes apply to every linked size and variant."));
      return {pool,before,input};
    });
    if (pools.size) area.append(el("small", "Enter the total available. Set to 0 for sold out."));
    if (p.stock.length < Math.max(1,p.sizes.length))
      area.append(el("small", "Link missing stock in Inventory → Stock to edit its quantity."));
    product.elements.slug.value=p.slug;
    product.elements.namedItem("title").value=p.name;
    product.elements.price.value=p.price;
    product.elements.rate.value=p.rate===null?"":p.rate/100;
    product.elements.available.checked=Boolean(p.available);
    find("edit-photo").replaceChildren(image(p));
    find("edit-code").textContent=p.slug;
    find("save-error").textContent="";
    dialog.showModal();
    product.elements.namedItem("title").focus();
  }
  function render(){
    const terms=search.value.trim().toLowerCase().split(/\s+/);
    const rows=products.filter(p=>(!state.value||Number(state.value)===Number(p.available))
      && p.slug.includes(style.value)
      && terms.every(term=>(p.name+" "+p.slug).toLowerCase().includes(term)));
    find("collection-count").textContent=rows.length+" shown · "+products.filter(p=>p.available).length+" active · "+products.length+" total";
    const cards=rows.map(p=>{
      const card=el("article",undefined,"product-tile");
      const photo=el("button",undefined,"tile-photo");
      photo.type="button";photo.setAttribute("aria-label","Edit "+p.name);
      photo.append(image(p));photo.onclick=()=>edit(p);
      const caption=el("div",undefined,"tile-caption");
      const status=el("button",p.available?"Active":"Inactive","listing-switch");
      status.type="button";status.setAttribute("role","switch");
      status.setAttribute("aria-checked",String(Boolean(p.available)));
      status.setAttribute("aria-label","Listed in store: "+p.name);
      status.onclick=()=>withFeedback(status,async()=>{
        const available=!p.available;
        await api("/admin/products",{slug:p.slug,visibilityOnly:true,available});
        p.available=Number(available);
        render();notice(p.name+(available?" is active.":" is hidden."));
      });
      const pools=new Map(p.stock.map(s=>[s.pool,s.quantity]));
      const qty=[...pools.values()].reduce((a,b)=>a+b,0);
      const info=el("div",undefined,"tile-info");
      info.append(el("strong",money(p.price)),status);
      const stock=el("small",!pools.size?"Stock not linked":
        (qty===0?(p.stock.length<Math.max(1,p.sizes.length)?"0 linked units":"Sold out"):qty+" in stock")+(p.stock.length<Math.max(1,p.sizes.length)?" · Partial mapping":"")+
        (p.stock.some(s=>s.shared)?" · Shared stock":""),"tile-stock");
      const actions=el("div",undefined,"tile-actions");
      const button=el("button","Edit product");
      button.onclick=()=>edit(p);actions.append(button);
      if(find("inventory-grid").contains(tiles)){
        const link=el("button","Stock");
        link.onclick=()=>window.dispatchEvent(new CustomEvent("mehrab:stock-link",{detail:p}));
        actions.append(link);
      }
      caption.append(el("h3",p.name),info,stock,actions);
      card.append(photo,caption);return card;
    });
    tiles.replaceChildren(...(cards.length?cards:[el("p","No matching products. Try another name or filter.")]));
  }
  search.oninput=state.onchange=style.onchange=render;
  find("cancel-product").onclick=()=>dialog.close();
  async function reload(){
    const id=++revision;
    const data=await api("/admin/products");
    if(id!==revision)return;
    products=data.products;
    render();
  }
  async function load(view) {
    if (view === "reports") window.dispatchEvent(new Event("mehrab:load-reports"));
    if (view === "expenses") {
      const { expenses } = await api("/admin/expenses");
      const table = find("expense-rows");
      table.replaceChildren();
      for (const row of expenses) addRow(table, [row.date, row.vendor, row.category, row.type, money(row.amount)]);
      if (!expenses.length) addRow(table, ["No expenses yet", "", "", "", ""]);
    }
    if (view === "sales-log") {
      const { sales } = await api("/admin/sales-log");
      const table = find("sales-rows");
      table.replaceChildren();
      for (const row of sales) addRow(table, [row.date, row.order, row.customer, row.suit, row.units, money(row.sales - row.discount)]);
      if (!sales.length) addRow(table, ["No historical sales imported", "", "", "", "", ""]);
    }
    if (view==="products" || view==="inventory"){
      find(view==="products"?"product-grid-home":"inventory-grid").append(find("product-browser"));
      await reload();
    }
  }

  expense.addEventListener("submit", event => {
    event.preventDefault();
    withFeedback(expense.querySelector("button"), async () => {
      const values = Object.fromEntries(new FormData(expense));
      await api("/admin/expenses", { ...values, amount: Number(values.amount) });
      expense.reset();
      await load("expenses");
      notice("Expense saved.");
    });
  });
  sales.addEventListener("submit", event => {
    event.preventDefault();
    withFeedback(sales.querySelector("button"), async () => {
      const file = sales.querySelector("input").files[0];
      if (!file || file.size > 1000000) throw new Error("Choose a Sales Log CSV under 1 MB.");
      const rows = readCsv(await file.text());
      const { imported, skipped } = await api("/admin/sales-log", { rows });
      sales.reset();
      await load("sales-log");
      notice(`Imported ${imported} sales rows. Skipped ${skipped} existing rows.`);
    });
  });
  const bulk=find("bulk-visibility");
  bulk.addEventListener("click",event=>{
    const button=event.target.closest("button[data-set]");
    if(!button)return;
    const mode=button.dataset.set, scope=mode==="restore"?"restore":bulk.elements.scope.value;
    const label=scope==="restore"?"Restore the original visibility and hide the new collection":button.textContent+" for "+bulk.elements.scope.selectedOptions[0].text;
    if(!confirm(label+"? Orders and quantities will stay unchanged."))return;
    withFeedback(button,async()=>{
      await api("/admin/products",{scope,available:mode==="1"});
      await reload();notice("Visibility updated.");
    });
  });

  product.addEventListener("submit", event => {
    event.preventDefault();
    withFeedback(product.querySelector("button"), async () => {
      const {slug,title,price,rate}=Object.fromEntries(new FormData(product));
      find("save-error").textContent="";
      const quantities = quantityFields.map(({pool,before,input}) => ({pool,before,quantity:input.valueAsNumber}))
        .filter(change => change.quantity !== change.before);
      try {
        await api("/admin/products",{
          quantities,
          slug,name:title.trim(),price:Number(price),rate:rate===""?null:Math.round(Number(rate)*100),
          available:product.elements.available.checked
        });
      } catch(error){find("save-error").textContent=error.message;return;}
      dialog.close();
      await reload();
      if (quantities.length) await refreshStock();
      notice(quantities.length ? "Product and stock saved." : "Product saved.");
    });
  });

  return { load, clear() {
    find("expense-rows").replaceChildren();
    find("sales-rows").replaceChildren();
    for (const form of [expense, sales, product]) form.reset();
    products = [];
    revision++;dialog.close();tiles.replaceChildren();search.value=state.value=style.value="";
    window.dispatchEvent(new Event("mehrab:clear-reports"));
  } };
}

