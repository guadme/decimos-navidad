const API = 'https://api-loteria.pabloclementeperez.com/output/';
const STORAGE_KEY = 'decimos-navidad';
const DECIMOS_PER_SERIE = 10;
const TAX_FREE = 40000;
const TAX_RATE = 0.2;
const TOP_PRIZES = [
  'El Gordo', 'Segundo premio', 'Tercer premio',
  'Cuarto premio', 'Cuarto premio',
  ...Array(8).fill('Quinto premio'),
];

const $ = (id) => document.getElementById(id);
const euros = (n) => new Intl.NumberFormat('es-ES', {
  style: 'currency', currency: 'EUR', useGrouping: 'always',
  minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
}).format(n);

let tickets = loadTickets();
let draw = null;

function loadTickets() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
    return saved.filter((t) => /^\d{5}$/.test(t.number) && Number.isInteger(t.quantity) && t.quantity > 0);
  } catch {
    return [];
  }
}

function saveTickets() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tickets));
  } catch {
    $('number-error').textContent = 'Este navegador no permite guardar los décimos: se perderán al cerrar la página.';
  }
}

async function getJson(file) {
  const response = await fetch(API + file, { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function fetchDraw() {
  const [prizes, summary, current] = await Promise.all([
    getJson('LoteriaNavidad.json'),
    getJson('LoteriaNavidadResumen.json'),
    getJson('LoteriaNavidadCurrentStatus.json'),
  ]);
  const year = Number(current.year);
  const status = Number(prizes.year) === year ? Number(prizes.status) : 0;
  if (!year || !Number.isInteger(status)) throw new Error('Respuesta no válida');

  const topPrizes = new Map();
  if (Number(summary.year) === year) {
    TOP_PRIZES.forEach((name, i) => {
      const number = Number(summary[`numero${i + 1}`]);
      if (number >= 0) topPrizes.set(number, name);
    });
  }
  return {
    year,
    started: status > 0,
    finished: status >= 2,
    updated: status > 0 && summary.timestamp ? new Date(summary.timestamp * 1000) : null,
    prizes,
    topPrizes,
  };
}

function resultFor(ticket) {
  const key = Number(ticket.number);
  const prize = Number(draw.prizes[key] ?? 0) / DECIMOS_PER_SERIE;
  const net = prize - Math.max(0, prize - TAX_FREE) * TAX_RATE;
  return { prize, net, name: draw.topPrizes.get(key) };
}

function resultText(ticket) {
  if (!draw) return 'Sin comprobar';
  if (!draw.started) return 'Aún no hay resultados';
  const { prize, net, name } = resultFor(ticket);
  if (!prize) return draw.finished ? 'No premiado' : 'Sin premio por ahora';
  return [
    name && `${name}:`,
    `${euros(prize)}${ticket.quantity > 1 ? ' por décimo' : ''}`,
    net < prize && `(${euros(net)} tras impuestos)`,
  ].filter(Boolean).join(' ');
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function stubButton(action, number, text, label) {
  const button = element('button', '', text);
  button.type = 'button';
  button.dataset.action = action;
  button.dataset.number = number;
  button.setAttribute('aria-label', label);
  return button;
}

function renderTicket(ticket) {
  const { number, quantity } = ticket;
  const won = draw?.started && resultFor(ticket).prize > 0;
  const item = element('li', won ? 'ticket won' : 'ticket');

  const main = element('div', 'main');
  main.append(element('div', 'number', number), element('p', 'result', resultText(ticket)));

  const minus = stubButton('less', number, '−', `Un décimo menos del ${number}`);
  minus.disabled = quantity === 1;
  const amount = element('span', 'quantity', quantity);
  amount.title = 'Décimos de este número';
  const stub = element('div', 'stub');
  stub.append(
    minus,
    amount,
    stubButton('more', number, '+', `Un décimo más del ${number}`),
    stubButton('remove', number, '×', `Quitar el ${number}`),
  );

  item.append(main, stub);
  return item;
}

function renderSummary() {
  const summary = $('summary');
  summary.replaceChildren();
  if (!draw) return;

  if (!draw.started) {
    summary.append(element('p', 'total', `Aún no hay resultados del sorteo de ${draw.year}`));
    return;
  }
  const total = tickets.reduce((sum, t) => sum + resultFor(t).prize * t.quantity, 0);
  const text = total
    ? `${draw.finished ? 'Has ganado' : 'De momento has ganado'} ${euros(total)}`
    : draw.finished ? 'Ningún décimo premiado' : 'De momento, ningún décimo premiado';
  summary.append(element('p', total ? 'total won' : 'total', text));
  if (!draw.finished) {
    summary.append(element('p', '', 'El sorteo no ha terminado: vuelve a comprobar más tarde.'));
  }
}

function render() {
  $('tickets').replaceChildren(...tickets.map(renderTicket));
  $('empty').hidden = tickets.length > 0;
  $('check-bar').hidden = tickets.length === 0;
  renderSummary();

  if (draw) {
    const state = !draw.started ? 'sin resultados todavía' : draw.finished ? 'terminado' : 'en curso';
    const updated = draw.updated?.toLocaleString('es-ES', {
      day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
    });
    $('draw').textContent = `Sorteo de ${draw.year}, ${state}.${updated ? ` Datos del ${updated} (hora peninsular).` : ''}`;
  }
}

$('add').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('number');
  const numbers = input.value.split(/[\s,;.]+/).filter(Boolean);
  const valid = numbers.length > 0 && numbers.every((n) => /^\d{1,5}$/.test(n));
  $('number-error').textContent = valid ? '' : 'Escribe un número de hasta 5 cifras.';
  input.setAttribute('aria-invalid', String(!valid));
  input.focus();
  if (!valid) return;

  const repeated = [];
  for (const raw of numbers) {
    const number = raw.padStart(5, '0');
    if (tickets.some((t) => t.number === number)) repeated.push(number);
    else tickets.push({ number, quantity: 1 });
  }
  if (repeated.length) {
    $('number-error').textContent = `Ya tienes el ${repeated.join(', ')}. Usa + si llevas más de un décimo.`;
  }
  input.value = '';
  saveTickets();
  render();
});

$('tickets').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action, number } = button.dataset;
  const ticket = tickets.find((t) => t.number === number);
  if (action === 'more') ticket.quantity += 1;
  if (action === 'less') ticket.quantity -= 1;
  if (action === 'remove') tickets = tickets.filter((t) => t !== ticket);
  saveTickets();
  render();
  const next = document.querySelector(`button[data-action="${action}"][data-number="${number}"]:not(:disabled)`);
  (next ?? $('number')).focus({ preventScroll: true });
});

$('check').addEventListener('click', async () => {
  const button = $('check');
  button.disabled = true;
  button.textContent = 'Comprobando…';
  try {
    draw = await fetchDraw();
    render();
  } catch (error) {
    console.error(error);
    draw = null;
    render();
    $('summary').append(element('p', 'error', 'No se han podido consultar los resultados. Inténtalo de nuevo en un momento.'));
  } finally {
    button.disabled = false;
    button.textContent = 'Comprobar mis décimos';
  }
});

render();
