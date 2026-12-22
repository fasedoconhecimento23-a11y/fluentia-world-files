// Backends de armazenamento para testes e para a demo web.
// O contrato e sempre { readState(): string|null, writeState(texto): void }.

export function createMemoryBackend(initialRaw = null) {
  let raw = initialRaw === undefined ? null : initialRaw;
  const writes = [];
  return {
    readState() {
      return raw;
    },
    writeState(text) {
      raw = String(text);
      writes.push(raw);
    },
    get raw() {
      return raw;
    },
    get writes() {
      return writes.length;
    },
    get writeLog() {
      return [...writes];
    },
    setRaw(value) {
      raw = value;
    },
  };
}

// Backend que simula falhas de escrita.
// mode 'before-write': lanca antes de escrever (ficheiro antigo intacto).
// mode 'after-write': escreve e lanca depois (ficheiro novo ja gravado).
export function createFaultyBackend(initialRaw, mode = 'none') {
  const inner = createMemoryBackend(initialRaw);
  return {
    readState: () => inner.readState(),
    writeState(text) {
      if (mode === 'before-write') {
        const error = new Error('BENCH_FAULT_BEFORE_WRITE');
        error.code = 'BENCH_FAULT_BEFORE_WRITE';
        throw error;
      }
      inner.writeState(text);
      if (mode === 'after-write') {
        const error = new Error('BENCH_FAULT_AFTER_WRITE');
        error.code = 'BENCH_FAULT_AFTER_WRITE';
        throw error;
      }
    },
    get raw() {
      return inner.raw;
    },
    get writes() {
      return inner.writes;
    },
  };
}
