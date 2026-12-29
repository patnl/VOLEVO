// Draai met:  node --test tests/agenda.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { maakAgenda } from '../scripts/build_agenda.mjs';

const DS1 = 'VOLEVO DS 1', L3 = 'VOLEVO L3 3';
const KOOG = { hal: 'De Koog', adres: 'Sportlaan 1', postcode: '1541AA', plaats: 'Koog aan de Zaan', lat: 52.4606, lon: 4.8056 };
const FLUIT = { hal: 'De Fluit', plaats: 'Leidschendam', lat: 52.09332, lon: 4.39517 };

function afspraken(opties) {
  const ics = maakAgenda({ officials: {}, correcties: {}, metReis: true, nu: Date.parse('2026-12-29T08:00:00Z'), ...opties });
  return ics.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1).map((blok) => {
    const veld = (naam) => new RegExp('^' + naam + '[^:\\r]*:(.*)\\r$', 'm').exec(blok)?.[1];
    return { titel: veld('SUMMARY'), van: veld('DTSTART'), tot: veld('DTEND'), plek: veld('LOCATION'), uid: veld('UID'), uitleg: veld('DESCRIPTION') };
  });
}
const kern = (lijst) => lijst.map((a) => [a.van, a.tot, a.titel]);

test('uitwedstrijd: reistijd vanaf De Fluit, 45 minuten opwarmen, de wedstrijd en terug; zonder reistijd alleen opwarmen en de wedstrijd', () => {
  const wedstrijden = [{ tijdstip: '2027-01-16T13:00:00+01:00', thuis: 'Zaanstad DS 3', uit: DS1, status: 'gepland', ...KOOG }];
  assert.deepEqual(kern(afspraken({ wedstrijden, team: DS1 })), [
    ['20270116T101500Z', '20270116T111500Z', 'Reistijd Dames 1 naar De Koog'],
    ['20270116T111500Z', '20270116T120000Z', 'Opwarmen Dames 1'],
    ['20270116T120000Z', '20270116T140000Z', 'Dames 1 uit tegen Zaanstad DS 3'],
    ['20270116T140000Z', '20270116T150000Z', 'Reistijd Dames 1 terug naar De Fluit']]);
  assert.match(afspraken({ wedstrijden, team: DS1 })[1].plek, /^De Koog/);
  assert.deepEqual(kern(afspraken({ wedstrijden, team: DS1, metReis: false })), [
    ['20270116T111500Z', '20270116T120000Z', 'Opwarmen Dames 1'],
    ['20270116T120000Z', '20270116T140000Z', 'Dames 1 uit tegen Zaanstad DS 3']]);
});

test('een toernooi met korte wedstrijden in dezelfde hal is één afspraak met één keer heen en terug', () => {
  const wedstrijden = ['09:30', '09:50', '10:30'].map((t, i) => ({ tijdstip: '2027-01-16T' + t + ':00+01:00', thuis: 'Club ' + i, uit: L3, status: 'gepland', ...KOOG }));
  const lijst = afspraken({ wedstrijden, team: L3 });
  assert.deepEqual(lijst.map((a) => a.titel), ['Reistijd L3 3 naar De Koog', 'Opwarmen L3 3', 'L3 3: 3 wedstrijden', 'Reistijd L3 3 terug naar De Fluit']);
  assert.deepEqual([lijst[2].van, lijst[2].tot], ['20270116T083000Z', '20270116T100000Z']);
  assert.match(lijst[2].uitleg, /09:30 tegen Club 0\\n09:50 tegen Club 1\\n10:30 tegen Club 2/);
});

test('een toernooi met wedstrijden om het uur eindigt een uur na de laatste start, niet na een half uur', () => {
  const wedstrijden = ['14:00', '15:00'].map((t) => ({ tijdstip: '2027-01-09T' + t + ':00+01:00', thuis: 'Club', uit: L3, status: 'gepland', ...KOOG }));
  assert.deepEqual(kern(afspraken({ wedstrijden, team: L3 })).slice(2), [
    ['20270109T130000Z', '20270109T150000Z', 'L3 3: 2 wedstrijden'],
    ['20270109T150000Z', '20270109T160000Z', 'Reistijd L3 3 terug naar De Fluit']]);
});

test('een dag in dezelfde hal is één keer heen, opwarmen en terug, ook met uren ertussen; een andere hal of dag heeft eigen reistijd en opwarmen', () => {
  const om = (tijdstip, hal) => ({ tijdstip, thuis: 'Club ' + tijdstip.slice(8, 16), uit: L3, status: 'gepland', ...KOOG, hal });
  const wedstrijden = [om('2027-01-09T09:45:00+01:00', 'De Koog'), om('2027-01-09T11:45:00+01:00', 'De Koog'), om('2027-01-09T20:00:00+01:00', 'De Reiger'), om('2027-01-10T09:45:00+01:00', 'De Reiger')];
  assert.deepEqual(kern(afspraken({ wedstrijden, team: L3 })), [
    ['20270109T070000Z', '20270109T080000Z', 'Reistijd L3 3 naar De Koog'],
    ['20270109T080000Z', '20270109T084500Z', 'Opwarmen L3 3'],
    ['20270109T084500Z', '20270109T104500Z', 'L3 3 uit tegen Club 09T09:45'],
    ['20270109T104500Z', '20270109T124500Z', 'L3 3 uit tegen Club 09T11:45'],
    ['20270109T124500Z', '20270109T134500Z', 'Reistijd L3 3 terug naar De Fluit'],
    ['20270109T171500Z', '20270109T181500Z', 'Reistijd L3 3 naar De Reiger'],
    ['20270109T181500Z', '20270109T190000Z', 'Opwarmen L3 3'],
    ['20270109T190000Z', '20270109T210000Z', 'L3 3 uit tegen Club 09T20:00'],
    ['20270109T210000Z', '20270109T220000Z', 'Reistijd L3 3 terug naar De Fluit'],
    ['20270110T070000Z', '20270110T080000Z', 'Reistijd L3 3 naar De Reiger'],
    ['20270110T080000Z', '20270110T084500Z', 'Opwarmen L3 3'],
    ['20270110T084500Z', '20270110T104500Z', 'L3 3 uit tegen Club 10T09:45'],
    ['20270110T104500Z', '20270110T114500Z', 'Reistijd L3 3 terug naar De Fluit']]);
});

test('een thuiswedstrijd in De Fluit krijgt wel opwarmen, geen reistijd', () => {
  const wedstrijden = [{ tijdstip: '2027-01-30T17:30:00+01:00', thuis: DS1, uit: 'Volley Zuid DS 1', status: 'gepland', ...FLUIT }];
  assert.deepEqual(kern(afspraken({ wedstrijden, team: DS1 })), [
    ['20270130T154500Z', '20270130T163000Z', 'Opwarmen Dames 1'],
    ['20270130T163000Z', '20270130T183000Z', 'Dames 1 thuis tegen Volley Zuid DS 1']]);
});

test('elke afspraak heeft een eigen UID, ook reistijd, opwarmen en een beurt bij de eigen wedstrijd', () => {
  const uit = (tijdstip) => ({ tijdstip, thuis: 'Zaanstad DS 3', uit: DS1, status: 'gepland', ...KOOG });
  const wedstrijden = [uit('2027-01-16T13:00:00+01:00'), uit('2027-03-06T13:00:00+01:00')];
  const officials = { '2027-01-16T13:00:00+01:00|Zaanstad DS 3|VOLEVO DS 1': [{ taak: 'teller', team: 'DS 1' }] };
  const uids = afspraken({ wedstrijden, officials, team: DS1 }).map((a) => a.uid);
  assert.equal(uids.length, 9);
  assert.equal(new Set(uids).size, 9);
});

test('vervallen wedstrijden verdwijnen, ook hun reistijd en beurten; een onbekende tijd wordt een hele dag', () => {
  const vervallen = { tijdstip: '2027-01-16T13:00:00+01:00', thuis: 'VOLEVO MA 1', uit: DS1, status: 'vervallen', ...KOOG };
  const zonderTijd = { tijdstip: '2027-01-23T00:00:00+01:00', thuis: 'Zaanstad DS 3', uit: DS1, status: 'concept', ...KOOG };
  const officials = { '2027-01-16T13:00:00+01:00|VOLEVO MA 1|VOLEVO DS 1': [{ taak: 'teller', team: 'DS 1' }] };
  assert.deepEqual(kern(afspraken({ wedstrijden: [vervallen, zonderTijd], officials, team: DS1 })), [['20270123', '20270124', 'Dames 1 uit tegen Zaanstad DS 3']]);
});

test('twee taken bij dezelfde wedstrijd zijn één afspraak in De Fluit, zonder reistijd', () => {
  const w = { tijdstip: '2027-01-16T13:00:00+01:00', thuis: 'VOLEVO JA 1', uit: 'ZVH JA 2', status: 'gepland', ...FLUIT };
  const officials = { '2027-01-16T13:00:00+01:00|VOLEVO JA 1|ZVH JA 2': [{ taak: 'teller', team: 'DS 1' }, { taak: 'dwf', team: 'DS 1' }] };
  const lijst = afspraken({ wedstrijden: [w], officials, team: DS1 });
  assert.deepEqual(lijst.map((a) => a.titel), ['Dames 1: tellen en digitaal wedstrijdformulier bij JA 1 tegen ZVH JA 2']);
  assert.equal(lijst[0].plek, 'Sporthal De Fluit\\, Fluitpolderplein 3\\, 2262 ED Leidschendam');
});

test('geen regel is langer dan 75 bytes, ook niet met letters buiten ASCII', () => {
  const wedstrijden = [{ tijdstip: '2027-01-16T13:00:00+01:00', thuis: 'Één heel lange clubnaam met ë en ü, die maar doorgaat DS 3', uit: DS1, status: 'gepland', ...KOOG }];
  const regels = maakAgenda({ wedstrijden, officials: {}, correcties: {}, team: DS1, metReis: true, nu: 0 }).split('\r\n');
  assert.deepEqual(regels.filter((r) => Buffer.byteLength(r) > 75), []);
});
