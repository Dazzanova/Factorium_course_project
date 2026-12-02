const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { validateFactorizerInput, rankRaceResults } = require('../ui-logic.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function indistinguishable(a, b) {
  return Math.abs(a.runtimeMs - b.runtimeMs) <= Math.max(a.resolutionMs || 0, b.resolutionMs || 0);
}

function testFactorizerInputValidation() {
  assert.equal(validateFactorizerInput('2').valid, true);
  assert.equal(validateFactorizerInput('000000000000000000000000002').value, 2n);
  assert.equal(validateFactorizerInput('18446744073709551615').valid, true);
  assert.equal(validateFactorizerInput('1').valid, false);
  assert.equal(validateFactorizerInput('12.5').valid, false);
  assert.equal(validateFactorizerInput('-4').valid, false);
  assert.match(validateFactorizerInput('18446744073709551616').message, /supported range/);
}

function testRaceRankingUsesSuccessfulMeasuredResultsOnly() {
  const failure = { name: 'failed-fast', found: false, runtimeMs: 0.001, iterations: 1 };
  const slow = { name: 'slow-success', found: true, runtimeMs: 2, iterations: 3, resolutionMs: 0.001 };
  const fast = { name: 'fast-success', found: true, runtimeMs: 1, iterations: 8, resolutionMs: 0.001 };
  const result = rankRaceResults([failure, slow, fast], indistinguishable);
  assert.equal(fast.rank, 1);
  assert.equal(slow.rank, 2);
  assert.equal(failure.rank, undefined);
  assert.deepEqual(result.measured.map(item => item.name), ['fast-success', 'slow-success']);
}

function testIterationCountOnlyBreaksResolutionTies() {
  const moreSteps = { name: 'more', found: true, runtimeMs: 1, iterations: 7, resolutionMs: 0.1 };
  const fewerSteps = { name: 'fewer', found: true, runtimeMs: 1.05, iterations: 2, resolutionMs: 0.1 };
  rankRaceResults([moreSteps, fewerSteps], indistinguishable);
  assert.equal(fewerSteps.rank, 1);
  assert.equal(moreSteps.rank, 2);
}

function testUnmeasuredSuccessIsNotRankedByIterations() {
  const success = { name: 'success', found: true, runtimeMs: null, iterations: 1 };
  const result = rankRaceResults([success], indistinguishable);
  assert.equal(result.mode, 'no-measured-success');
  assert.equal(success.rank, undefined);
}

function testCOnlyFactorizerAndFillOnlySamples() {
  assert.doesNotMatch(html, /id="engine-mode"|Auto \(C Backend → JS Fallback\)|Browser JS BigInt/);
  assert.match(html, /fetch\('\/api\/factor'/);
  assert.match(html, /C CLI via server\.py/);
  assert.match(html, /C Engine Error/);
  const preset = html.match(/function applyFactorizerPreset\(n, algo, bound, iters\) \{([\s\S]*?)\n    \}/);
  assert.ok(preset);
  assert.doesNotMatch(preset[1], /runFactorization\(/);
  assert.match(html, /aria-describedby="factorizer-help factorizer-error"/);
  assert.match(html, /boundInput\.value === '' \? 10000 : Number\(boundInput\.value\)/);
  assert.match(html, /iterationsInput\.value === '' \? 250000 : Number\(iterationsInput\.value\)/);
  assert.match(html, /Advanced options/);
  const factorizer = html.match(/async function runFactorization\(\) \{([\s\S]*?)\n    \}\n\n    function renderFactorPills/);
  assert.ok(factorizer);
  assert.doesNotMatch(factorizer[1], /decompose\(|Browser JS BigInt|fermatFactor\(/);
  assert.match(html, /grid-cols-1 xl:grid-cols-3/);
  assert.match(html, /aria-live="polite"/);
}

function testInlineScriptsParse() {
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 2);
  scripts.forEach((match, index) => new vm.Script(match[1], { filename: `inline-script-${index}.js` }));
}

function testRaceSeparatesUnsuccessfulRunsAndLabelsSteps() {
  assert.match(html, /Not ranked · no successful factor/);
  assert.match(html, /successful\.map\(result => result\.name\)/);
  assert.match(html, /algorithm-specific steps \(one step is not equivalent work across algorithms\)/i);
  assert.match(html, /rank successful runs by median runtime/i);
  assert.match(html, /Next Trace Event/);
}

testFactorizerInputValidation();
testRaceRankingUsesSuccessfulMeasuredResultsOnly();
testIterationCountOnlyBreaksResolutionTies();
testUnmeasuredSuccessIsNotRankedByIterations();
testCOnlyFactorizerAndFillOnlySamples();
testInlineScriptsParse();
testRaceSeparatesUnsuccessfulRunsAndLabelsSteps();
console.log('UI logic tests passed.');
