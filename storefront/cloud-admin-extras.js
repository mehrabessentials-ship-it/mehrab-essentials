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

export function setupExtras({ find, api, notice, withFeedback, addRow, money }) {
  const expense = find("expense-form");
  const sales = find("sales-import");
  const product = find("product-form");
  let products = [];
  find("sales-template").href = "data:text/csv;charset=utf-8," + encodeURIComponent(headers.join(",") + "\r\n");

  function fillProduct() {
    const selected = products.find(item => item.slug === product.elements.slug.value);
    if (!selected) return;
    product.elements.price.value = selected.price;
    product.elements.rate.value = selected.rate === null ? "" : selected.rate / 100;
    product.elements.available.checked = Boolean(selected.available);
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
    if (view === "products") {
      ({ products } = await api("/admin/products"));
      find("collection-count").textContent = products.filter(p=>p.available).length+" active / "+products.length+" total listings";
      const select = product.elements.slug;
      const current = select.value;
      select.replaceChildren(...products.map(item => new Option(`${item.available ? "Active" : "Inactive"} · ${item.name} · ${item.slug}`, item.slug)));
      if (products.some(item => item.slug === current)) select.value = current;
      fillProduct();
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
      await load("products");notice("Visibility updated.");
    });
  });
  product.elements.slug.addEventListener("change", fillProduct);
  product.addEventListener("submit", event => {
    event.preventDefault();
    withFeedback(product.querySelector("button"), async () => {
      const { slug, price, rate } = Object.fromEntries(new FormData(product));
      await api("/admin/products", {
        slug, price: Number(price), rate: rate === "" ? null : Math.round(Number(rate) * 100),
        available: product.elements.available.checked,
      });
      await load("products");
      notice("Product saved.");
    });
  });

  return { load, clear() {
    find("expense-rows").replaceChildren();
    find("sales-rows").replaceChildren();
    for (const form of [expense, sales, product]) form.reset();
    products = [];
    product.elements.slug.replaceChildren();
    window.dispatchEvent(new Event("mehrab:clear-reports"));
  } };
}

