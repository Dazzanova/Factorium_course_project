const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const workerSource = fs.readFileSync(
  path.join(__dirname, '..', 'live-race-worker.js'),
  'utf8'
);

function createWorkerHarness(autoAdvance) {
  const messages = [];
  const listeners = [];
  let messageHandler;

  const context = {
    performance,
    self: {
      addEventListener(type, handler) {
        assert.equal(type, 'message');
        messageHandler = handler;
      },
      postMessage(message) {
        messages.push(message);
        for (const listener of listeners) listener(message);
        if (autoAdvance && message.type === 'step') {
          setImmediate(() => messageHandler({ data: { type: 'advance' } }));
        }
      }
    }
  };
  vm.runInNewContext(workerSource, context, { filename: 'live-race-worker.js' });

  return {
    messages,
    start(algorithm, n, maxIterations = 100, smoothnessBound = 100) {
      messageHandler({
        data: { type: 'start', algorithm, n, maxIterations, smoothnessBound }
      });
    },
    send(type) {
      messageHandler({ data: { type } });
    },
    waitFor(predicate, timeoutMs = 5000) {
      const existing = messages.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = listeners.indexOf(onMessage);
          if (index >= 0) listeners.splice(index, 1);
          reject(new Error('Timed out waiting for worker message.'));
        }, timeoutMs);
        function onMessage(message) {
          if (!predicate(message)) return;
          clearTimeout(timer);
          listeners.splice(listeners.indexOf(onMessage), 1);
          resolve(message);
        }
        listeners.push(onMessage);
      });
    }
  };
}

function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

async function runToCompletion(algorithm, n, maxIterations, smoothnessBound) {
  const harness = createWorkerHarness(true);
  const done = harness.waitFor(message => message.type === 'done');
  harness.start(algorithm, n, maxIterations, smoothnessBound);
  return { harness, result: await done };
}

async function testFermatTrace() {
  const { harness, result } = await runToCompletion('fermat', '10403', 100, 100);
  assert.equal(result.status, 'found');
  assert.equal(BigInt(result.factor) * BigInt(result.cofactor), 10403n);
  const step = harness.messages.find(message => message.type === 'step');
  assert.equal(BigInt(step.aSquared) - 10403n, BigInt(step.difference));
  assert.equal(BigInt(step.b) * BigInt(step.b), BigInt(step.bSquared));
  assert.equal(step.isPerfectSquare, true);
  assert.equal(result.iterations, step.iteration);
}

async function testRhoTrace() {
  const { harness, result } = await runToCompletion('rho', '15', 20, 100);
  assert.equal(result.status, 'found');
  assert.equal(BigInt(result.factor) * BigInt(result.cofactor), 15n);
  const step = harness.messages.find(message => message.type === 'step');
  const n = 15n;
  const c = BigInt(step.c);
  const x = BigInt(step.x);
  const y = BigInt(step.y);
  const difference = BigInt(step.difference);
  assert.equal((BigInt(step.fOfX) * 1n) % n, x);
  assert.equal((BigInt(step.fOfFY) * 1n) % n, y);
  assert.equal(difference, x > y ? x - y : y - x);
  assert.equal(BigInt(step.gcd), gcd(difference, n));
  assert.equal((2n * 2n + c) % n, BigInt(step.fOfX));
}

async function testPMinusOneTrace() {
  const n = 29n * 1000000007n;
  const { harness, result } = await runToCompletion('pminus1', n.toString(), 100, 100);
  assert.equal(result.status, 'found');
  assert.equal(BigInt(result.factor) * BigInt(result.cofactor), n);
  assert.equal(n % BigInt(result.factor), 0n);
  const step = harness.messages.find(message =>
    message.type === 'step' && message.operation === 'prime-power'
  );
  assert.ok(step);
  const expected = (BigInt(step.residueBefore) ** BigInt(step.exponent)) % n;
  assert.equal(BigInt(step.residue), expected);
  assert.ok(step.modularMultiplications > 0);
}

async function testPrimeAndSmallInputs() {
  const prime = await runToCompletion('fermat', '101', 3, 10);
  assert.equal(prime.result.status, 'budget-exhausted');
  assert.equal(prime.result.factor, undefined);
  const smallPrime = await runToCompletion('rho', '3', 10, 10);
  assert.equal(smallPrime.result.status, 'no-factor');
  assert.equal(smallPrime.result.iterations, 0);
}

async function testStepGate() {
  const harness = createWorkerHarness(false);
  const firstStep = harness.waitFor(message => message.type === 'step');
  harness.start('fermat', '303', 100, 100);
  await firstStep;
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(harness.messages.filter(message => message.type === 'step').length, 1);

  const secondStep = harness.waitFor(message => message.type === 'step' && message.iteration === 2);
  harness.send('advance');
  await secondStep;
  assert.equal(harness.messages.filter(message => message.type === 'step').length, 2);
  harness.send('stop');
}

async function main() {
  await testFermatTrace();
  await testRhoTrace();
  await testPMinusOneTrace();
  await testPrimeAndSmallInputs();
  await testStepGate();
  console.log('Live race worker tests passed.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
