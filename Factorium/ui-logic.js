(function (root) {
  const MAX_U64 = (1n << 64n) - 1n;

  function validateFactorizerInput(raw) {
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return { valid: false, message: 'Enter a whole number using digits only.' };
    const normalized = raw.replace(/^0+(?=\d)/, '');
    if (normalized.length > 20) return { valid: false, message: 'Value is outside the supported range (2 to 2^64 − 1).' };
    const value = BigInt(normalized);
    if (value < 2n) return { valid: false, message: 'Enter an integer of at least 2.' };
    if (value > MAX_U64) return { valid: false, message: 'Value is outside the supported range (2 to 2^64 − 1).' };
    return { valid: true, value };
  }

  function rankRaceResults(results, timingsIndistinguishable) {
    const successful = results.filter(result => result.found);
    const measured = successful
      .filter(result => Number.isFinite(result.runtimeMs))
      .sort((a, b) => a.runtimeMs - b.runtimeMs);

    for (const result of results) delete result.rank;
    let groupStart = 0;
    while (groupStart < measured.length) {
      let groupEnd = groupStart + 1;
      while (groupEnd < measured.length && timingsIndistinguishable(measured[groupStart], measured[groupEnd])) groupEnd++;
      const tieGroup = measured.slice(groupStart, groupEnd).sort((a, b) =>
        (Number.isFinite(a.iterations) ? a.iterations : Infinity) - (Number.isFinite(b.iterations) ? b.iterations : Infinity)
      );
      let offset = 0;
      while (offset < tieGroup.length) {
        let tieEnd = offset + 1;
        while (tieEnd < tieGroup.length && tieGroup[tieEnd].iterations === tieGroup[offset].iterations) tieEnd++;
        const rank = groupStart + offset + 1;
        for (let i = offset; i < tieEnd; i++) tieGroup[i].rank = rank;
        offset = tieEnd;
      }
      groupStart = groupEnd;
    }
    return { mode: measured.length ? 'runtime-primary' : 'no-measured-success', measured, successful };
  }

  const api = { validateFactorizerInput, rankRaceResults };
  root.FactoriumUILogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
