import { RES, RES_NAME, RULES, costText, type Cost } from '../data/defs';
import type { ClientState } from '../game/client';
import type { GameOptions } from '../game/game';
import { resIcon } from '../render/sprites';

export function production(c: ClientState) {
  const stock = c.mePlayer?.res;
  if (!stock) return [];
  const rows = [];
  for (const b of c.buildings.values()) {
    if (b.o !== c.me) continue;
    const d = c.bdl(b);
    if (!d.produce && !d.process && b.t !== 'markt') continue;
    const process = d.process;
    const recipe = process ? costText(process.input) + ' → ' + costText(process.output)
      : d.produce ? d.produce.amount + ' ' + RES_NAME[d.produce.res] + (d.produce.perWorker ? ' je Arbeiter' : '') : 'Waren → Taler und Prestige';
    let status = 'Produziert', problem = false;
    if (!b.b) status = 'Im Bau · ' + b.p + ' %';
    else if (b.t === 'markt') {
      const need = RULES.marketSell.waren - Math.floor(stock.waren);
      problem = need > 0;
      status = (b.as ? 'Automatisch' : 'Manuell') + (problem ? ' · noch ' + need + ' Waren nötig' : ' · Verkauf möglich');
    } else if (b.s?.startsWith('Speicher voll')) {
      status = 'Lager voll · verbrauchen oder Speicher bauen';
      problem = true;
    } else if (b.ha) {
      status = b.ac ? 'Hält nach diesem Durchgang an' : 'Angehalten · Produktion fortsetzen';
      problem = true;
    } else if (process && !b.ac) {
      const missing: Cost = {};
      for (const r of RES) {
        const input = process.input[r];
        if (!input) continue;
        const n = input + (RULES.processReserve[r] ?? 0) - Math.floor(stock[r]);
        if (n > 0) missing[r] = n;
      }
      problem = !!Object.keys(missing).length;
      status = problem ? 'Es fehlen ' + costText(missing) + ' inkl. Reserve' : 'Bereit';
    } else if (d.produce?.perWorker) {
      const staff = b.st?.length ?? 0;
      problem = !staff;
      status = staff ? `${staff}/${d.staffSlots} Arbeiter · ${b.ac ? 'aktiv' : 'unterwegs'}` : 'Arbeiter zuweisen';
      if (b.t === 'bauernhof' && (b.f?.length ?? 0) < 3) {
        problem = true;
        status += ' · wenig Platz für Felder';
      }
    }
    rows.push({ id: b.i, name: c.bname(b), recipe, status, problem });
  }
  return rows.sort((a, b) => Number(b.problem) - Number(a.problem) || a.id - b.id);
}

export function ledger(c: ClientState, campaign?: GameOptions['campaign']) {
  const rows = production(c);
  const p = c.mePlayer;
  const mission = campaign ? `<section class="mission"><small>${campaign.chapter.place} · ${campaign.chapter.year}</small>
    <h3>${campaign.chapter.title}</h3><p>${campaign.chapter.order}</p>
    ${campaign.goals().map(g => `<div class="objective"><span>${g.label}</span><progress value="${g.value}" max="${g.target}"></progress><b>${g.value} / ${g.target}</b></div>`).join('')}</section>` : '';
  return `${mission}<div class="stock">${RES.map(r => `<div><img alt="" src="${resIcon(r)}">${RES_NAME[r]} <b>${Math.floor(p?.res?.[r] ?? 0)}${p?.cap && r !== 'taler' ? ' / '+p.cap : ''}</b></div>`).join('')}</div>
    <h3>Betriebe · ${rows.filter(r => r.problem).length} mit Handlungsbedarf</h3>
    ${rows.length ? '<p class="note">Wählt einen Betrieb, um ihn auf der Karte zu öffnen.</p>' : '<p>Baut einen Bauernhof und weist ihm Arbeiter zu. Eine Mühle verarbeitet das Getreide zu Waren für den Markt.</p>'}
    ${rows.map(r => `<button type="button" class="ledger-row ${r.problem ? 'warn' : ''}" data-focus="${r.id}"><span><strong>${r.name}</strong><small>${r.recipe}</small></span><span>${r.status}</span><b>›</b></button>`).join('')}`;
}
