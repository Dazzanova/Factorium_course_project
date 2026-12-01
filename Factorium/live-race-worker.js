const MAX_COMPUTE_MS = 30_000;
const DEFAULT_RETRIES = 8;
const DEFAULT_SEED = 1n;
const DEFAULT_BASES = 5;
const DEFAULT_START_BASE = 2n;
const MAX_MODULAR_MULTIPLICATIONS = 1 << 24;

let stopped = false;
let advanceResolver = null;
let clockResolutionMs = null;

self.addEventListener('message', event => {
  const message = event.data;
  if (message.type === 'advance') {
    if (advanceResolver) {
      const resume = advanceResolver;
      advanceResolver = null;
      resume(true);
    }
  } else if (message.type === 'stop') {
    stopped = true;
    if (advanceResolver) {
      const resume = advanceResolver;
      advanceResolver = null;
      resume(false);
    }
  } else if (message.type === 'start' && !stopped) {
    run(message).catch(error => {
      self.postMessage({
        type: 'done',
        algorithm: message.algorithm,
        status: 'error',
        reason: error instanceof Error ? error.message : String(error)
      });
    });
  }
});

function waitForAdvance() {
  if (stopped) return Promise.resolve(false);
  return new Promise(resolve => {
    advanceResolver = resolve;
  });
}

function publishStep(algorithm, payload, elapsedMs) {
  self.postMessage({
    type: 'step',
    algorithm,
    elapsedMs,
    clockResolutionMs,
    ...payload
  });
}

function publishDone(algorithm, status, iterations, elapsedMs, extra = {}) {
  self.postMessage({
    type: 'done',
    algorithm,
    status,
    iterations,
    elapsedMs,
    clockResolutionMs,
    ...extra
  });
}

function measureClockResolutionMs() {
  let previous = performance.now();
  let smallestStep = Infinity;
  for (let i = 0; i < 2048; i++) {
    const current = performance.now();
    const step = current - previous;
    if (step > 0 && step < smallestStep) smallestStep = step;
    previous = current;
  }
  return Number.isFinite(smallestStep) ? smallestStep : null;
}

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function isqrt(n) {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
}

function squareAndMultiply(base, exponent, modulus) {
  if (modulus === 1n) return { residue: 0n, operations: 0 };
  if (exponent === 0n) return { residue: 1n, operations: 0 };

  base %= modulus;
  let highest = 0;
  for (let remaining = exponent >> 1n; remaining !== 0n; remaining >>= 1n) {
    highest++;
  }

  let residue = base;
  let operations = 0;
  for (let bit = highest - 1; bit >= 0; bit--) {
    residue = (residue * residue) % modulus;
    operations++;
    if (((exponent >> BigInt(bit)) & 1n) !== 0n) {
      residue = (residue * base) % modulus;
      operations++;
    }
  }
  return { residue, operations };
}

async function run(message) {
  const { algorithm, n: rawN, maxIterations, smoothnessBound } = message;
  const n = BigInt(rawN);
  if (n < 2n) throw new Error('Live race requires N >= 2.');

  stopped = false;
  clockResolutionMs = measureClockResolutionMs();
  self.postMessage({ type: 'started', algorithm });

  if (n < 4n) {
    publishStep(algorithm, {
      iteration: 0,
      action: 'input-domain',
      status: 'no-factor',
      factor: null,
      cofactor: null,
      explanation: 'The C factor-search functions require N ≥ 4. Inputs 2 and 3 are prime and are outside the search functions’ supported domain.'
    }, 0);
    publishDone(algorithm, 'no-factor', 0, 0, {
      reason: 'The C algorithms require N >= 4; 2 and 3 are prime inputs below their factor-search domain.'
    });
    return;
  }

  if ((n & 1n) === 0n) {
    const startedAt = performance.now();
    const factor = 2n;
    const cofactor = n / factor;
    const elapsedMs = Math.max(0, performance.now() - startedAt);
    const payload = {
      iteration: 0,
      action: 'even-input-shortcut',
      status: 'found',
      factor: factor.toString(),
      cofactor: cofactor.toString(),
      explanation: 'N is even, so 2 is a factor without entering the algorithm loop.'
    };
    publishStep(algorithm, payload, elapsedMs);
    publishDone(algorithm, 'found', 0, elapsedMs, {
      factor: factor.toString(),
      cofactor: cofactor.toString()
    });
    return;
  }

  if (algorithm === 'fermat') {
    await runFermat(n, maxIterations);
  } else if (algorithm === 'rho') {
    await runRho(n, maxIterations);
  } else if (algorithm === 'pminus1') {
    await runPMinusOne(n, smoothnessBound);
  } else {
    throw new Error(`Unknown algorithm: ${algorithm}`);
  }
}

async function runFermat(n, maxIterations) {
  const algorithm = 'fermat';
  const initializationStart = performance.now();
  let a = isqrt(n);
  if (a * a < n) a++;
  let elapsedMs = Math.max(0, performance.now() - initializationStart);

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    if (stopped) return;
    const startedAt = performance.now();
    const aSquared = a * a;
    const difference = aSquared - n;
    const b = isqrt(difference);
    const bSquared = b * b;
    const isPerfectSquare = bSquared === difference;
    const nextA = a + 1n;
    elapsedMs += Math.max(0, performance.now() - startedAt);

    const found = isPerfectSquare && b < a && a - b > 1n;
    const payload = {
      iteration,
      action: 'fermat-check',
      status: found ? 'found' : 'running',
      a: a.toString(),
      aSquared: aSquared.toString(),
      difference: difference.toString(),
      b: b.toString(),
      bSquared: bSquared.toString(),
      isPerfectSquare,
      candidatePair: isPerfectSquare
        ? { left: (a - b).toString(), right: (a + b).toString() }
        : null,
      factor: found ? (a - b).toString() : null,
      cofactor: found ? (a + b).toString() : null,
      explanation: isPerfectSquare
        ? 'The difference is a square, so N = (a − b)(a + b).'
        : 'The difference is not a square; increase a and test the next difference.'
    };
    publishStep(algorithm, payload, elapsedMs);

    if (found) {
      publishDone(algorithm, 'found', iteration, elapsedMs, {
        factor: (a - b).toString(),
        cofactor: (a + b).toString()
      });
      return;
    }
    if (isPerfectSquare) {
      publishDone(algorithm, 'no-factor', iteration, elapsedMs, {
        reason: 'A square difference did not produce a nontrivial split.'
      });
      return;
    }
    if (elapsedMs >= MAX_COMPUTE_MS) {
      publishDone(algorithm, 'timeout', iteration, elapsedMs, {
        reason: 'The 30-second active-compute budget was reached.'
      });
      return;
    }
    a = nextA;
    if (!await waitForAdvance()) return;
  }

  publishDone(algorithm, 'budget-exhausted', maxIterations, elapsedMs, {
    reason: 'The configured Fermat iteration limit was reached.'
  });
}

async function runRho(n, maxIterations) {
  const algorithm = 'rho';
  let elapsedMs = 0;
  let totalIterations = 0;

  for (let attempt = 0; attempt < DEFAULT_RETRIES; attempt++) {
    const x0 = (DEFAULT_SEED + BigInt(attempt)) % (n - 1n) + 1n;
    const c = BigInt(attempt) % n;
    let x = x0;
    let y = x0;
    let divisor = 1n;

    for (let attemptIteration = 1; attemptIteration <= maxIterations; attemptIteration++) {
      if (stopped) return;
      const startedAt = performance.now();
      const xNext = (x * x + c) % n;
      const yOnce = (y * y + c) % n;
      const yNext = (yOnce * yOnce + c) % n;
      const difference = xNext > yNext ? xNext - yNext : yNext - xNext;
      divisor = gcd(difference, n);
      elapsedMs += Math.max(0, performance.now() - startedAt);
      totalIterations++;

      const cycleCollapsed = divisor === n;
      const found = divisor > 1n && !cycleCollapsed;
      const payload = {
        iteration: totalIterations,
        attempt: attempt + 1,
        attemptIteration,
        action: cycleCollapsed ? 'cycle-collapse' : 'floyd-step',
        status: found ? 'found' : 'running',
        c: c.toString(),
        x: xNext.toString(),
        y: yNext.toString(),
        fOfX: xNext.toString(),
        fOfY: yOnce.toString(),
        fOfFY: yNext.toString(),
        difference: difference.toString(),
        gcdInput: difference.toString(),
        gcd: divisor.toString(),
        factor: found ? divisor.toString() : null,
        cofactor: found ? (n / divisor).toString() : null,
        explanation: cycleCollapsed
          ? 'The GCD equals N, so this walk has collapsed without finding a nontrivial factor; retry with the next polynomial.'
          : found
            ? 'The GCD is strictly between 1 and N, so it is a nontrivial factor.'
            : 'The GCD is 1, so this Floyd step did not reveal a factor.'
      };
      publishStep(algorithm, payload, elapsedMs);

      if (found) {
        publishDone(algorithm, 'found', totalIterations, elapsedMs, {
          factor: divisor.toString(),
          cofactor: (n / divisor).toString(),
          attempt: attempt + 1,
          c: c.toString()
        });
        return;
      }
      if (elapsedMs >= MAX_COMPUTE_MS) {
        publishDone(algorithm, 'timeout', totalIterations, elapsedMs, {
          reason: 'The 30-second active-compute budget was reached.'
        });
        return;
      }
      x = xNext;
      y = yNext;
      if (cycleCollapsed) {
        if (!await waitForAdvance()) return;
        break;
      }
      if (!await waitForAdvance()) return;
    }
  }

  publishDone(algorithm, 'budget-exhausted', totalIterations, elapsedMs, {
    reason: `All ${DEFAULT_RETRIES} Rho attempts reached their iteration limit.`
  });
}

function makeSieve(bound) {
  const sieve = new Uint8Array(bound + 1);
  sieve.fill(1);
  sieve[0] = 0;
  if (bound >= 1) sieve[1] = 0;
  for (let prime = 2; prime * prime <= bound; prime++) {
    if (!sieve[prime]) continue;
    for (let composite = prime * prime; composite <= bound; composite += prime) {
      sieve[composite] = 0;
    }
  }
  return sieve;
}

async function runPMinusOne(n, bound) {
  const algorithm = 'pminus1';
  const setupStart = performance.now();
  const sieve = makeSieve(bound);
  let elapsedMs = Math.max(0, performance.now() - setupStart);
  let iterations = 0;
  let totalModularMultiplications = 0;
  let eventIndex = 0;
  let primeCount = 0;
  for (let prime = 2; prime <= bound; prime++) {
    if (sieve[prime]) primeCount++;
  }

  for (let baseIndex = 0; baseIndex < DEFAULT_BASES; baseIndex++) {
    if (stopped) return;
    const base = (DEFAULT_START_BASE + BigInt(baseIndex)) % n;
    iterations++;
    if (base === 0n) {
      publishStep(algorithm, {
        iteration: iterations,
        eventIndex: ++eventIndex,
        operationIndex: 1,
        operationsPerBase: 1,
        operation: 'base-skip',
        action: 'zero-base-skip',
        status: 'running',
        base: base.toString(),
        exponent: null,
        residue: null,
        gcdInput: null,
        gcd: null,
        smoothnessBound: bound,
        modularMultiplications: 0,
        explanation: 'This base is 0 modulo N, so the C implementation skips it without a GCD check.'
      }, elapsedMs);
      if (!await waitForAdvance()) return;
      continue;
    }

    const precheckStart = performance.now();
    const baseGcd = gcd(base, n);
    elapsedMs += Math.max(0, performance.now() - precheckStart);

    publishStep(algorithm, {
      iteration: iterations,
      eventIndex: ++eventIndex,
      operationIndex: 1,
      operationsPerBase: primeCount + 2,
      operation: 'base-gcd',
      action: 'base-check',
      status: baseGcd > 1n ? 'found' : 'running',
      base: base.toString(),
      exponent: null,
      residue: null,
      gcdInput: base.toString(),
      gcd: baseGcd.toString(),
      smoothnessBound: bound,
      modularMultiplications: 0,
      factor: baseGcd > 1n ? baseGcd.toString() : null,
      cofactor: baseGcd > 1n ? (n / baseGcd).toString() : null,
      explanation: 'Check whether the chosen base already shares a factor with N before the p−1 exponentiation.'
    }, elapsedMs);

    if (baseGcd > 1n && baseGcd < n) {
      publishDone(algorithm, 'found', iterations, elapsedMs, {
        factor: baseGcd.toString(),
        cofactor: (n / baseGcd).toString()
      });
      return;
    }
    if (!await waitForAdvance()) return;

    let residue = base;
    let powerIndex = 0;
    for (let prime = 2; prime <= bound; prime++) {
      if (!sieve[prime]) continue;
      if (stopped) return;

      let exponent = BigInt(prime);
      while (exponent <= BigInt(Math.floor(bound / prime))) {
        exponent *= BigInt(prime);
      }
      const startedAt = performance.now();
      const residueBefore = residue;
      const powerResult = squareAndMultiply(residue, exponent, n);
      residue = powerResult.residue;
      totalModularMultiplications += powerResult.operations;
      elapsedMs += Math.max(0, performance.now() - startedAt);
      powerIndex++;

      const workLimitReached = totalModularMultiplications >= MAX_MODULAR_MULTIPLICATIONS;
      publishStep(algorithm, {
        iteration: iterations,
        eventIndex: ++eventIndex,
        operationIndex: powerIndex + 1,
        operationsPerBase: primeCount + 2,
        operation: 'prime-power',
        action: 'modular-exponentiation',
        status: workLimitReached ? 'work-limit' : 'running',
        base: base.toString(),
        prime,
        exponent: exponent.toString(),
        residueBefore: residueBefore.toString(),
        residue: residue.toString(),
        smoothnessBound: bound,
        modularMultiplications: powerResult.operations,
        totalModularMultiplications,
        factor: null,
        cofactor: null,
        explanation: `Raise the running residue to the largest power of ${prime} not exceeding B, modulo N.`
      }, elapsedMs);

      if (workLimitReached) {
        publishDone(algorithm, 'work-limit', iterations, elapsedMs, {
          reason: `The ${MAX_MODULAR_MULTIPLICATIONS.toLocaleString()} modular-multiplication work limit was reached.`
        });
        return;
      }
      if (elapsedMs >= MAX_COMPUTE_MS) {
        publishDone(algorithm, 'timeout', iterations, elapsedMs, {
          reason: 'The 30-second active-compute budget was reached.'
        });
        return;
      }
      if (!await waitForAdvance()) return;
    }

    const startedAt = performance.now();
    const gcdInput = residue === 0n ? n - 1n : residue - 1n;
    const divisor = gcd(gcdInput, n);
    elapsedMs += Math.max(0, performance.now() - startedAt);
    const found = divisor > 1n && divisor < n;
    publishStep(algorithm, {
      iteration: iterations,
      eventIndex: ++eventIndex,
      operationIndex: primeCount + 2,
      operationsPerBase: primeCount + 2,
      operation: 'stage-one-gcd',
      action: 'gcd-check',
      status: found ? 'found' : divisor === n ? 'degenerate' : 'running',
      base: base.toString(),
      exponent: null,
      residue: residue.toString(),
      gcdInput: gcdInput.toString(),
      gcd: divisor.toString(),
      smoothnessBound: bound,
      modularMultiplications: 0,
      factor: found ? divisor.toString() : null,
      cofactor: found ? (n / divisor).toString() : null,
      explanation: found
        ? 'The GCD is a proper divisor of N, so p−1 stage one found a factor.'
        : divisor === n
          ? 'The GCD equals N, so this base is degenerate; try the next base.'
          : 'The GCD is 1, so this base did not expose a factor.'
    }, elapsedMs);

    if (found) {
      publishDone(algorithm, 'found', iterations, elapsedMs, {
        factor: divisor.toString(),
        cofactor: (n / divisor).toString()
      });
      return;
    }
    if (elapsedMs >= MAX_COMPUTE_MS) {
      publishDone(algorithm, 'timeout', iterations, elapsedMs, {
        reason: 'The 30-second active-compute budget was reached.'
      });
      return;
    }
    if (baseIndex < DEFAULT_BASES - 1 && !await waitForAdvance()) return;
  }

  publishDone(algorithm, 'no-factor', iterations, elapsedMs, {
    reason: `No factor was found after ${DEFAULT_BASES} bases with smoothness bound B = ${bound}.`
  });
}
