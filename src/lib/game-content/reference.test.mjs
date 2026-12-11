import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCENARIOS, RUN_MANIFEST, RULES_VERSION, MANIFEST_ID, getScenario,
  buildRoundOptions, settleRound, competitionRanks, formatCents, COPY,
  getResultTitle, getRevealNarration, optionExplanation, finalAwardExplanation,
  computerLabel, computerNotice, roundHeading,
} from './index.ts';
const market = getScenario('precio-mercado-v1');
const opening = getScenario('precio-apertura-v1');
const players = (choices, totals = []) => choices.map((choice_option_id, i) => ({
  participant_id: `p${i + 1}`, choice_option_id, total_cents: totals[i] ?? 0,
}));
const awards = result => result.results.map(row => row.award_cents);

test('documented Precio fixtures: crowd split, ties, no-choice, remainder, final floor order', () => {
  const vectors = [
    [market, ['precio-100','precio-100','precio-150','precio-250'], 1, [1200,1200,2400,2000]],
    [market, Array(4).fill('precio-100'), 1, [600,600,600,600]],
    [market, ['precio-250','precio-250','precio-250',null], 1, [666,666,666,0]],
    [market, ['precio-250','precio-250','precio-250',null], 2, [1332,1332,1332,0]],
    [opening, ['precio-100','precio-150','precio-200',null], 1, [2400,2400,2400,0]],
    [market, [null,null,null,null], 1, [0,0,0,0]],
  ];
  for (const [scenario, choices, multiplier, expected] of vectors) {
    assert.deepEqual(awards(settleRound(scenario, players(choices), multiplier)), expected);
  }
  const result = settleRound(market, players(['precio-250','precio-250','precio-250',null]), 2);
  assert.equal(result.options[2].discarded_remainder_cents, 2);
  assert.equal(result.options[0].unclaimed_pool_cents, 2400);
  assert.equal(result.options[0].discarded_remainder_cents, 0);
  assert.deepEqual(settleRound(market, players([null,null])).winner_ids, []);
});

test('Lugar and Evento fixtures match the common pool split', () => {
  assert.deepEqual(awards(settleRound(getScenario('lugar-salida-v1'), players([
    'lugar-parque','lugar-mercado','lugar-mercado','lugar-terminal',
  ]))), [2400,1500,1500,1800]);
  assert.deepEqual(awards(settleRound(getScenario('evento-fiesta-v1'), players([
    'evento-queso','evento-queso','evento-revueltas','evento-frijol',
  ]))), [1200,1200,3000,1800]);
});

test('pool conservation, equal awards and missing-choice roster invariants across distributions', () => {
  for (const definition of SCENARIOS) {
    for (const N of [1,2,3,4,7,12,50]) {
      // Full distributions for small rosters; representative boundaries at room capacity.
      const counts = N === 50 ? [0,1,17,25,49,50] : Array.from({length:N+1}, (_, i) => i);
      for (const a of counts) for (const b of counts) for (const c of counts) {
        if (a+b+c > N) continue;
        const choices = [a,b,c].flatMap((count, i) => Array(count).fill(definition.options[i].option_id));
        choices.push(...Array(N-choices.length).fill(null));
        for (const multiplier of [1,2]) {
          const result = settleRound(definition, players(choices), multiplier);
          for (const option of result.options) {
            const rows = result.results.filter(row => row.choice_option_id === option.option_id);
            assert.equal(rows.reduce((sum,row) => sum + row.award_cents, 0), option.count * option.payout_cents);
            assert.ok(option.count * option.payout_cents <= option.pool_cents * multiplier);
            assert.equal(option.count * option.base_payout_cents + option.discarded_remainder_cents + option.unclaimed_pool_cents, option.pool_cents);
            assert.ok(rows.every(row => row.award_cents === option.payout_cents));
          }
          assert.ok(result.results.filter(row => row.choice_option_id === null).every(row => row.award_cents === 0));
        }
      }
    }
  }
});

test('competition ranks, cumulative totals, stable identity and no input mutation', () => {
  assert.deepEqual(competitionRanks([5000,5000,3000]), [1,1,3]);
  const input = Object.freeze(players(['precio-100','precio-150','precio-250'], [0,0,999]).map(Object.freeze));
  const result = settleRound(market, input);
  assert.deepEqual(result.results.map(row => row.run_rank_after), [2,2,1]);
  assert.deepEqual(result.results.map(row => row.total_after_cents), [1800,1800,2499]);
  assert.deepEqual(result.winner_ids, ['p1','p2']);
  assert.deepEqual(settleRound(market, input), result);
  assert.equal(input[2].total_cents, 999);
  assert.ok(Object.isFrozen(SCENARIOS[0].options[0]));
  assert.ok(Object.isFrozen(RUN_MANIFEST.rounds[0]));
});

test('invalid catalogs, identities, choices, arithmetic and bounds fail closed', () => {
  for (const N of [0,51,-1,1.5,NaN,Infinity]) assert.throws(() => buildRoundOptions(market, N));
  assert.throws(() => settleRound(market, players(['wrong'])));
  assert.throws(() => settleRound(market, [{participant_id:'x',choice_option_id:null,total_cents:0},{participant_id:'x',choice_option_id:null,total_cents:0}]));
  assert.throws(() => settleRound(market, players(['precio-100'], [-1])));
  assert.throws(() => settleRound(market, players(['precio-100'], [20_000_000])));
  assert.throws(() => settleRound(market, players(['precio-100']), 3));
  assert.throws(() => buildRoundOptions({...market, options:[market.options[0],market.options[0]]}, 3));
  assert.throws(() => buildRoundOptions({...market, rules_version:'unknown'}, 3));
  assert.throws(() => buildRoundOptions({...market, options:[{...market.options[0],pool_cents_per_participant:1},market.options[1]]}, 3));
  assert.throws(() => formatCents(1.5));
});

test('live manifest is three Precio rounds, ends with double earnings and totals match settlements', () => {
  assert.equal(RULES_VERSION, 'sales-pool-v1');
  assert.equal(MANIFEST_ID, 'tres-precios-v1');
  assert.equal(RUN_MANIFEST.rules_version, RULES_VERSION);
  assert.equal(RUN_MANIFEST.manifest_id, MANIFEST_ID);
  assert.deepEqual(RUN_MANIFEST.rounds.map(round => round.scenario_id), [opening.scenario_id, market.scenario_id, market.scenario_id]);
  assert.ok(RUN_MANIFEST.rounds.every(round => getScenario(round.scenario_id).type === 'precio'));
  assert.deepEqual(RUN_MANIFEST.rounds.map(round => round.payout_multiplier), [1,1,2]);
  // Lugar and Evento stay authored in the catalog even though the live run omits them.
  assert.deepEqual(SCENARIOS.map(item => item.scenario_id), ['precio-apertura-v1','precio-mercado-v1','lugar-salida-v1','evento-fiesta-v1']);
  let totals = [0,0,0];
  let sumAwards = [0,0,0];
  for (const round of RUN_MANIFEST.rounds) {
    const definition = getScenario(round.scenario_id);
    const result = settleRound(definition, players(definition.options.map(option => option.option_id), totals), round.payout_multiplier);
    totals = result.results.map(row => row.total_after_cents);
    sumAwards = sumAwards.map((total,i) => total + result.results[i].award_cents);
  }
  assert.deepEqual(totals, sumAwards);
  assert.deepEqual(totals, [7200,7200,6300]);
});

test('authored narration prioritizes nobody, then tie, then unique crowd; uses server awards', () => {
  function narrate(choices, isFinal = false) {
    const settled = settleRound(market, players(choices));
    return getRevealNarration({
      options:settled.options.map((option,i) => ({...option,label:market.options[i].label})),
      results:settled.results, isFinal,
    });
  }
  assert.equal(narrate([null,null]).id, 'no-choices');
  assert.match(narrate([null,null],true).text, /Terminó la partida/);
  assert.doesNotMatch(narrate([null,null],true).text, /próxima/);
  assert.equal(narrate(['precio-100','precio-100']).id, 'tie');
  assert.equal(narrate(['precio-100','precio-100','precio-150','precio-250']).id, 'crowded');
  assert.equal(narrate(['precio-100','precio-250']).id, 'generic');
  assert.match(getRevealNarration({options:[{option_id:'x',label:'X',count:2,pool_cents:99,base_payout_cents:49,payout_cents:98}],results:[{award_cents:98},{award_cents:98}]}).text, /\$0\.98/);
});

test('result titles, Spanish headings, honest computer labels and exact currency', () => {
  const title = (accepted,total,rank,champions) => getResultTitle({accepted_choice_count:accepted,total_cents:total,rank,champion_count:champions});
  assert.equal(title(0,0,1,0), 'El comal te espera');
  assert.equal(title(3,5000,1,1), 'La corona del comal');
  assert.equal(title(3,5000,1,2), 'Corona compartida');
  assert.equal(title(1,0,1,0), 'Comal con futuro');
  assert.equal(title(3,3000,3,2), 'Comal con futuro');
  assert.equal(formatCents(666), '$6.66');
  assert.equal(formatCents(0), '$0.00');
  assert.equal(formatCents(20_000_000), '$200000.00');
  assert.equal(computerLabel('Comal 1'), 'Comal 1 · computadora');
  assert.equal(computerNotice(2), 'Jugás con 2 computadoras.');
  assert.equal(computerNotice(1), 'Jugás con 1 computadora.');
  assert.equal(roundHeading(3,3,2), 'Ronda 3 de 3 · ganancias ×2');
  assert.equal(COPY.finished, 'FIN DE LA PARTIDA');
  assert.equal(COPY.record, 'RÉCORD');
  const option = {option_id:'x',label:'Parque',count:1,pool_cents:2400,base_payout_cents:2400,payout_cents:2400};
  assert.equal(optionExplanation(option), 'Parque: 1 puesto lo eligió y vendió $24.00.');
  assert.match(optionExplanation({...option,count:0}), /nadie lo eligió/);
  assert.equal(finalAwardExplanation(666,1332), 'Tu venta: $6.66 × 2 = $13.32.');
});
