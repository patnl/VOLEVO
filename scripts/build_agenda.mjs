import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Wedstrijden from '../shared/wedstrijden.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MINUUT = 60e3, DUUR = 120, DUUR_TOERNOOIWEDSTRIJD = 30, VOORAF = 45;
const DE_FLUIT = { hal: 'De Fluit', plaats: 'Leidschendam' };

const tijdOnbekend = (w) => !/T(?!00:00)/.test(w.tijdstip);
const start = (w) => new Date(w.tijdstip).getTime();
const klok = (w) => w.tijdstip.slice(11, 16);
const plek = (w) => { const l = Wedstrijden.locatie(w); return [l.naam, l.adres].filter(Boolean).join(', '); };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

function perToernooi(wedstrijden) {
  const groepen = [];
  for (const w of wedstrijden) {
    const vorige = groepen.at(-1)?.at(-1);
    if (vorige && !tijdOnbekend(w) && !tijdOnbekend(vorige) && vorige.hal === w.hal && start(w) - start(vorige) < DUUR * MINUUT) groepen.at(-1).push(w);
    else groepen.push([w]);
  }
  return groepen;
}

function wedstrijdAfspraken(groep, team, correcties, metReis) {
  const [w] = groep, naam = Wedstrijden.teamNaam(team), toernooi = groep.length > 1;
  const tegen = (x) => { const p = Wedstrijden.perspectief(x, team); return (p.eigenThuis ? 'thuis' : 'uit') + ' tegen ' + p.tegen; };
  const id = slug(w.tijdstip + ' ' + w.thuis + ' ' + w.uit);
  const uitleg = [
    ...(toernooi ? groep.map((x) => klok(x) + ' tegen ' + Wedstrijden.perspectief(x, team).tegen) : [Wedstrijden.veldTekst(w, correcties)]),
    tijdOnbekend(w) ? 'De aanvangstijd is nog niet bekend.' : '',
    w.status === 'concept' ? 'Dit staat bij Nevobo nog als concept en kan veranderen.' : ''
  ];
  const afspraak = { id, titel: naam + (toernooi ? ': ' + groep.length + ' wedstrijden' : ' ' + tegen(w)), plek: plek(w), uitleg, voorlopig: w.status === 'concept' };
  if (tijdOnbekend(w)) return [{ ...afspraak, dag: w.tijdstip.slice(0, 10) }];
  const van = start(w), tot = start(groep.at(-1)) + (toernooi ? DUUR_TOERNOOIWEDSTRIJD : DUUR) * MINUUT;
  const reis = metReis ? Wedstrijden.reis(w) : null;
  if (!reis) return [{ ...afspraak, van, tot }];
  const schatting = 'Ongeveer ' + reis.minuten + ' minuten (' + reis.km + ' km). Dit is een schatting, zonder files.';
  return [
    { id: 'heen-' + id, titel: 'Reistijd ' + naam + ' naar ' + w.hal, plek: plek(DE_FLUIT), van: reis.vertrek.getTime(), tot: van - VOORAF * MINUUT,
      uitleg: ['Verzamelen en vertrekken bij De Fluit, om ' + VOORAF + ' minuten voor de aanvang in de zaal te zijn.', schatting], voorlopig: afspraak.voorlopig },
    { ...afspraak, van, tot },
    { id: 'terug-' + id, titel: 'Reistijd ' + naam + ' terug naar De Fluit', plek: plek(w), van: tot, tot: tot + reis.minuten * MINUUT, uitleg: [schatting], voorlopig: afspraak.voorlopig }
  ];
}

function beurtAfspraken(beurten, team, correcties) {
  return Object.values(Object.groupBy(beurten, (b) => b.sleutel)).map((taken) => {
    const [b] = taken, w = b.wedstrijd || b;
    const kort = (naam) => Wedstrijden.teamCode(naam) || naam;
    const soorten = [...new Set(taken.map((t) => t.soort.toLowerCase()))];
    return { id: 'beurt-' + slug(b.sleutel), titel: Wedstrijden.teamNaam(team) + ': ' + soorten.join(' en ') + ' bij ' + kort(b.thuis) + ' tegen ' + kort(b.uit),
      plek: b.wedstrijd ? plek(w) : '', van: start(b), tot: start(b) + DUUR * MINUUT,
      uitleg: [b.wedstrijd ? Wedstrijden.veldTekst(w, correcties) : '', ...new Set(taken.map((t) => t.opmerking || ''))] };
  });
}

const tekst = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const datum = (dag, erbij = 0) => new Date(Date.parse(dag + 'T00:00:00Z') + erbij * 864e5).toISOString().slice(0, 10).replace(/-/g, '');

function vouw(regel) {
  const delen = [''];
  let bytes = 0;
  for (const teken of regel) {
    const n = Buffer.byteLength(teken);
    if (bytes + n > 74) { delen.push(''); bytes = 0; }
    delen[delen.length - 1] += teken;
    bytes += n;
  }
  return delen.join('\r\n ');
}

function vevent(a, team, stempel) {
  const uitleg = [...a.uitleg.filter(Boolean), 'Actuele stand: https://volevo.app/app/team.html'].join('\n');
  return ['BEGIN:VEVENT', 'UID:' + slug(Wedstrijden.teamCode(team)) + '-' + a.id + '@volevo.app', 'DTSTAMP:' + stempel,
    ...(a.dag ? ['DTSTART;VALUE=DATE:' + datum(a.dag), 'DTEND;VALUE=DATE:' + datum(a.dag, 1)] : ['DTSTART:' + utc(a.van), 'DTEND:' + utc(a.tot)]),
    'SUMMARY:' + tekst(a.titel), ...(a.plek ? ['LOCATION:' + tekst(a.plek)] : []), 'DESCRIPTION:' + tekst(uitleg),
    'STATUS:' + (a.voorlopig ? 'TENTATIVE' : 'CONFIRMED'), 'END:VEVENT'];
}

export function maakAgenda({ wedstrijden, officials, correcties, team, metReis, nu }) {
  const eigen = Wedstrijden.speelbaar(wedstrijden).filter((w) => w.tijdstip && (w.thuis === team || w.uit === team)).sort((a, b) => start(a) - start(b));
  const afspraken = [
    ...perToernooi(eigen).flatMap((g) => wedstrijdAfspraken(g, team, correcties, metReis)),
    ...beurtAfspraken(Wedstrijden.beurten(wedstrijden, officials, Wedstrijden.teamCode(team)), team, correcties)
  ];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VOLEVO//Teamagenda//NL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + tekst('VOLEVO ' + Wedstrijden.teamNaam(team)), 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
    ...afspraken.flatMap((a) => vevent(a, team, utc(nu))), 'END:VCALENDAR'].map(vouw).join('\r\n') + '\r\n';
}

const lees = (pad) => JSON.parse(readFileSync(join(ROOT, pad), 'utf8'));

async function leesCorrecties() {
  const api = /VOLEVO_API = '([^']+)'/.exec(readFileSync(join(ROOT, 'overrides.js'), 'utf8'))?.[1];
  try {
    const r = await fetch(api + '/overrides', { signal: AbortSignal.timeout(10e3) });
    if (r.status === 200) return (await r.json()).velden || {};
    if (r.status !== 204) throw new Error('status ' + r.status);
  } catch (e) {
    console.warn('Beheer-API niet bereikbaar (' + e.message + '); de velden komen uit data/overrides.json');
  }
  return lees('data/overrides.json').velden || {};
}

function schrijfAlsAnders(pad, inhoud) {
  const zonderStempel = (s) => s.replace(/^DTSTAMP:.*\r\n/gm, '');
  let oud = '';
  try { oud = readFileSync(pad, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (zonderStempel(oud) === zonderStempel(inhoud)) return 0;
  writeFileSync(pad, inhoud);
  return 1;
}

async function main() {
  const { wedstrijden } = lees('data/matches.json'), officials = lees('data/officials.json').perWedstrijd;
  if (!wedstrijden?.length || !officials) throw new Error('Wedstrijden of beurten ontbreken; de agenda\'s blijven zoals ze waren');
  const correcties = await leesCorrecties(), nu = Date.now(), map = join(ROOT, 'agenda');
  const teams = new Set([...wedstrijden.flatMap((w) => [w.thuis, w.uit]), ...Object.keys(lees('data/teamstanden.json').teams)].filter((n) => Wedstrijden.teamCode(n)));
  mkdirSync(map, { recursive: true });
  let gewijzigd = 0;
  for (const team of teams) for (const metReis of [false, true])
    gewijzigd += schrijfAlsAnders(join(map, Wedstrijden.agendaBestand(team, metReis)), maakAgenda({ wedstrijden, officials, correcties, team, metReis, nu }));
  console.log(teams.size + ' teams, ' + gewijzigd + ' agendabestanden gewijzigd');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
