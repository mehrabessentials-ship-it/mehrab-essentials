const el = id => document.getElementById(id);
const control = key => el('report-' + key);
const form = control('form');
const canvas = el('chart');
const ctx = canvas.getContext('2d');
const palette = ['#22584d','#4b769c','#ad674f','#678442','#82679a','#997739','#536569'];
const locale = new Intl.NumberFormat('en-PK', {maximumFractionDigits: 3});
const salesGroups = {month:'Month', date:'Day', customer:'Customer', suit:'Suit / Color', sku:'Product SKU', variant:'Variant / Size', status:'Order status', payment:'Payment status', source:'Order source'};
const expenseGroups = {month:'Month', date:'Day', vendor:'Expense / Vendor', category:'Category', type:'Expense type'};
const salesMetrics = {units:'Suit equivalents', meters:'Unstitched fabric (m)', orders:'Unique orders', sales:'Item sales before discounts', total:'Order value after discounts + delivery', delivery:'Delivery charged', discount:'Discounts', received:'Amount received'};
const expenseMetrics = {amount:'Expense amount', count:'Expense entries'};
let dataset;
let reportRows = [];
let reportRequest = 0;

function normalized(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function options(select, values, anyLabel) {
  select.replaceChildren();
  if (anyLabel) select.add(new Option(anyLabel, ''));
  for (const [value, label] of values) select.add(new Option(label, value));
}

function filterOptions(key, rows, property, label) {
  const values = new Map();
  for (const row of rows) {
    const value = row[property];
    if (normalized(value)) values.set(normalized(value), value);
  }
  options(control(key), Array.from(values).sort((a,b) => a[1].localeCompare(b[1])), label);
}

function updateMode() {
  const sales = control('data').value === 'sales';
  for (const item of form.querySelectorAll('.sales-filter')) item.hidden = !sales;
  for (const item of form.querySelectorAll('.expense-filter')) item.hidden = sales;
  options(control('group'), Object.entries(sales ? salesGroups : expenseGroups));
  options(control('metric'), Object.entries(sales ? salesMetrics : expenseMetrics));
  if (sales) control('metric').value = 'units';
}

function collect(sales, group, metric) {
  const from = control('from').value;
  const to = control('to').value;
  const filters = sales ? {customer:'customer', suit:'suit', status:'status', payment:'payment', origin:'source'} : {category:'category'};
  const matches = (sales ? dataset.sales : dataset.expenses).filter(row => {
    if ((from && (!row.date || row.date < from)) || (to && (!row.date || row.date > to))) return false;
    return Object.entries(filters).every(([key, property]) => {
      const selected = control(key).value;
      if (selected) return normalized(row[property]) === selected;
      return !sales || key !== 'status' || normalized(row.status) !== 'cancelled';
    });
  });
  const groups = new Map();
  for (const row of matches) {
    const name = (group === 'month' ? row.date.slice(0,7) : row[group]) || 'Unspecified';
    const key = normalized(name);
    if (!groups.has(key)) groups.set(key, {name, value:0, orders:new Set()});
    const entry = groups.get(key);
    if (metric === 'orders') entry.orders.add(normalized(row.order));
    else if (metric === 'count') entry.value += 1;
    else if (metric === 'total') entry.value += row.sales - row.discount + row.delivery;
    else entry.value += row[metric]??0;
  }
  const dated = group === 'month' || group === 'date';
  const rows = [...groups.values()].map(x => ({name:x.name, value:metric === 'orders' ? x.orders.size : x.value}));
  rows.sort((a,b) => dated ? a.name.localeCompare(b.name) : b.value-a.value || a.name.localeCompare(b.name));
  const count = metric === 'orders' ? new Set(matches.map(x => normalized(x.order))).size :
    rows.reduce((sum,row) => sum+row.value,0);
  return {rows,count};
}

function download(data, name) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  const raw = String(value);
  const safe = typeof value === 'string' && /^\s*[=+\-@]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

function clipped(value, length) {
  return value.length > length ? value.slice(0,length-1) + '…' : value;
}

function axes(rows, kind, format) {
  const min = Math.min(0, ...rows.map(x => x.value));
  const max = Math.max(0, ...rows.map(x => x.value));
  const span = max-min || 1;
  const horizontal = kind === 'horizontal';
  const left = horizontal ? 295 : 108;
  const right = 1040, top = 67, bottom = 385;
  const width = right-left, height = bottom-top;
  const step = (horizontal ? height : width)/rows.length;
  const zero = horizontal ? left-min/span*width : bottom+min/span*height;
  ctx.font = '15px system-ui';
  for (let i=0;i<=4;i++) {
    const value = min+span*i/4;
    const x = horizontal ? left + width*i/4 : left;
    const y = horizontal ? top : bottom-height*i/4;
    ctx.strokeStyle = '#d7e1dd';
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(horizontal ? x : right, horizontal ? bottom : y);ctx.stroke();
    ctx.fillStyle = '#4f6163';
    ctx.textAlign = horizontal ? 'center' : 'right';
    ctx.fillText(format(value),horizontal ? x : left-12,horizontal ? bottom+25 : y+5);
  }
  const points = rows.map((row,i) => {
    const x = horizontal ? left+(row.value-min)/span*width : left+(i+.5)*step;
    const y = horizontal ? top+(i+.5)*step : bottom-(row.value-min)/span*height;
    ctx.fillStyle = palette[i%palette.length];
    if (kind === 'bar') ctx.fillRect(x-step*.29,Math.min(y,zero),step*.58,Math.abs(y-zero));
    if (horizontal) ctx.fillRect(Math.min(x,zero),y-step*.28,Math.abs(x-zero),step*.56);
    ctx.fillStyle = '#182824';
    ctx.save();
    if (horizontal) {
      ctx.textAlign = 'right';
      ctx.fillText(clipped(row.name,31),left-12,y+5);
    } else {
      ctx.translate(x,bottom+17);ctx.rotate(-.48);ctx.textAlign='right';
      ctx.fillText(clipped(row.name,19),0,4);
    }
    ctx.restore();
    return [x,y];
  });
  if (kind === 'line') {
    ctx.strokeStyle=palette[0];ctx.lineWidth=3;ctx.beginPath();
    points.forEach(([x,y],i)=>i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.stroke();ctx.lineWidth=1;ctx.fillStyle=palette[0];
    for (const [x,y] of points) { ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill(); }
  }
}

function doughnut(rows, format) {
  const positive = rows.filter(x => x.value > 0);
  const total = positive.reduce((sum,x)=>sum+x.value,0);
  let start = -Math.PI/2;
  ctx.font = '16px system-ui';
  for (const [i,row] of positive.entries()) {
    const end = start + row.value/total*Math.PI*2;
    ctx.fillStyle = palette[i%palette.length];
    ctx.beginPath();ctx.arc(340,250,155,start,end);ctx.arc(340,250,96,end,start,true);ctx.closePath();ctx.fill();
    ctx.fillRect(590,80+i*26,14,14);
    ctx.fillStyle='#182824';ctx.fillText(clipped(row.name,38),615,93+i*26);
    ctx.textAlign='right';ctx.fillText(format(row.value),1045,93+i*26);ctx.textAlign='left';
    start=end;
  }
}

function render() {
  const sales = control('data').value === 'sales';
  const group = control('group').value;
  const metric = control('metric').value;
  const kind = control('chart').value;
  const groupLabel = (sales ? salesGroups : expenseGroups)[group];
  const metricLabel = (sales ? salesMetrics : expenseMetrics)[metric];
  const format = value => ['units','meters','orders','count'].includes(metric) ? locale.format(value) : 'Rs ' + locale.format(value);
  const title = metricLabel + ' by ' + groupLabel.toLowerCase();
  control('title').textContent = title;
  const invalid = control('from').value && control('to').value && control('from').value > control('to').value;
  const result = invalid ? {rows:[],count:0} : collect(sales,group,metric);
  reportRows = result.rows;
  control('summary').textContent = invalid ? 'Start date must be before or equal to the end date.' :
    reportRows.length ? `${reportRows.length} groups · Total ${format(result.count)}` : 'No matching records';
  const table = control('table');
  table.tHead.rows[0].cells[0].textContent = groupLabel;
  table.tHead.rows[0].cells[1].textContent = metricLabel;
  const body = table.tBodies[0];
  body.replaceChildren();
  for (const row of reportRows) {
    const line = body.insertRow();
    line.insertCell().textContent = row.name;
    line.insertCell().textContent = format(row.value);
  }
  const compatible = kind !== 'doughnut' || (reportRows.some(x=>x.value>0) && reportRows.every(x=>x.value>=0));
  const limit = kind === 'doughnut' ? 12 : 14;
  const drawn = kind !== 'table' && reportRows.length > 0 && compatible;
  const notes = [];
  if (drawn && reportRows.length > limit) notes.push(`Chart shows the first ${limit} groups. Table and CSV include all groups.`);
  if (!compatible) notes.push('Doughnut charts require non-negative values and at least one positive value.');
  if (sales) notes.push('Cancelled orders are excluded unless selected. Amounts use recorded order and sales values. Blank fees, discounts and receipts count as zero.');
  if (metric === 'orders') notes.push('An order with multiple suits can count in several groups. The report total counts each order once.');
  control('note').textContent = notes.join(' ');
  control('canvas').hidden = !drawn;
  control('png').disabled = !drawn;
  control('csv').disabled = !reportRows.length;
  control('csv').onclick = () => {
    const lines = [[groupLabel,metricLabel], ...reportRows.map(x=>[x.name,x.value])];
    download(new Blob(['\ufeff'+lines.map(x=>x.map(csvCell).join(',')).join('\r\n')], {type:'text/csv;charset=utf-8'}), 'mehrab-report.csv');
  };
  if (!drawn) return;
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#182824';ctx.font='24px system-ui';ctx.textAlign='left';ctx.fillText(title,30,38);
  if (kind === 'doughnut') doughnut(reportRows.slice(0,limit),format);
  else axes(reportRows.slice(0,limit),kind,format);
  control('png').onclick = () => canvas.toBlob(blob => { if (blob) download(blob,'mehrab-chart.png'); },'image/png');
}

async function start() {
  const request = ++reportRequest;
  try {
    const response = await fetch('/admin/reports/data', {headers:{Accept:'application/json'}});
    if (!response.ok || response.redirected) throw Error();
    const data = await response.json();
    if (request !== reportRequest) return;
    dataset = data;
    control('source').textContent = (dataset.sourceLabel || 'Local storefront and Control Center snapshot') + (dataset.snapshotDate ? ' · ' + dataset.snapshotDate : '');
    for (const [key, property, label] of [['customer','customer','All customers'],['suit','suit','All suits'],
      ['status','status','All active statuses'],['payment','payment','All payments'],['origin','source','All sources']]) {
      filterOptions(key,dataset.sales,property,label);
    }
    filterOptions('category',dataset.expenses,'category','All categories');
    updateMode();
    render();
    form.onsubmit = event => event.preventDefault();
    form.onchange = event => {
      if (event.target === control('data')) updateMode();
      render();
    };
  } catch {
    if (request !== reportRequest) return;
    control('source').textContent = 'Unable to load reports. Sign in again and reopen Reports.';
  }
}
if (form.dataset.load === 'on-demand') {
  window.addEventListener('mehrab:load-reports', start);
  window.addEventListener('mehrab:clear-reports', () => {
    reportRequest++;
    dataset = undefined;
    reportRows = [];
    form.onchange = null;
    for (const field of form.querySelectorAll('select')) field.replaceChildren(...(field.id === 'report-data' ||
      field.id === 'report-chart' ? [...field.options] : []));
    for (const key of ['source', 'summary', 'note']) control(key).textContent = '';
    control('table').tBodies[0].replaceChildren();
    control('canvas').hidden = true;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const key of ['csv', 'png']) {
      control(key).disabled = true;
      control(key).onclick = null;
    }
  });
} else {
  start();
}
