/**
 * Script de teste manual para validar o Circuit Breaker da API ASA-POS.
 *
 * ⚠️  IMPORTANTE: Este script precisa que o servidor esteja rodando com
 * configuração específica para forçar falhas no gateway.
 *
 * Passos:
 *   1. No .env, configure:
 *        MOCK_GATEWAY_DELAY_MS=500
 *        TRANSACTION_TIMEOUT_MS=200
 *        CB_FAILURE_THRESHOLD=3
 *        CB_RESET_TIMEOUT_MS=10000
 *
 *   2. Inicie o servidor:  npm run dev
 *   3. Em outro terminal:  node test-circuit-breaker.mjs
 */
import { createHmac } from 'crypto';

const BASE_URL = 'http://localhost:3000';
const HMAC_SECRET = 'pos_secret_key_change_in_production';

const results = [];

// ─── Utilitários ──────────────────────────────────────────────────────────────

function sign(timestamp, body) {
  const payload = `${timestamp}.${JSON.stringify(body)}`;
  return createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');
}

async function post(url, body) {
  const timestamp = String(Date.now());
  const signature = sign(timestamp, body);

  const start = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Timestamp': timestamp,
      'X-Signature': signature
    },
    body: JSON.stringify(body)
  });
  const elapsed = Date.now() - start;
  const data = await res.json();
  return { status: res.status, data, elapsed };
}

function check(name, result, expectedStatus) {
  const passed = expectedStatus === result.status;
  const icon = passed ? '✅ PASS' : '❌ FAIL';
  const label = passed ? '\x1b[32m' : '\x1b[31m';
  const reset = '\x1b[0m';
  console.log(`   ${label}${icon}${reset} → Esperado: ${expectedStatus} | Recebido: ${result.status} | Tempo: ${result.elapsed}ms`);
  if (!passed) {
    console.log(`   📦 Resposta:`, JSON.stringify(result.data, null, 2));
  }
  results.push({ name, passed, expectedStatus, actualStatus: result.status, elapsed: result.elapsed });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

const body = { nsu: '123456', amount: 199.90, terminalId: 'T-1000' };
const url = `${BASE_URL}/v1/pos/transactions/authorize`;

console.log('\n═══════════════════════════════════════════════════════');
console.log('        TESTE DO CIRCUIT BREAKER - ASA-POS            ');
console.log('═══════════════════════════════════════════════════════');
console.log('\n⚙️  Configuração esperada:');
console.log('   MOCK_GATEWAY_DELAY_MS=500 (acima do timeout)');
console.log('   TRANSACTION_TIMEOUT_MS=200');
console.log('   CB_FAILURE_THRESHOLD=3');
console.log('   CB_RESET_TIMEOUT_MS=10000\n');

// ──────────────────────────────────────────────────────────────────────────────
// FASE 1: Disparar falhas para abrir o circuito
// ──────────────────────────────────────────────────────────────────────────────
console.log('─── FASE 1: Forçando falhas (gateway lento → timeout) ───\n');

for (let i = 1; i <= 3; i++) {
  console.log(`📡 Requisição ${i}/3 (deve dar timeout → 504):`);
  const r = await post(url, body);
  check(`Timeout ${i}/3`, r, 504);
  console.log('');
}

// ──────────────────────────────────────────────────────────────────────────────
// FASE 2: Verificar que o circuito está OPEN (fail-fast → 503)
// ──────────────────────────────────────────────────────────────────────────────
console.log('─── FASE 2: Circuito deve estar OPEN (fail-fast → 503) ───\n');

for (let i = 1; i <= 3; i++) {
  console.log(`⚡ Requisição ${i}/3 (deve ser rejeitada instantaneamente → 503):`);
  const r = await post(url, body);
  check(`Fail-fast ${i}/3`, r, 503);

  // Verifica que a resposta foi realmente rápida (< 50ms = não esperou o gateway)
  if (r.elapsed < 50) {
    console.log(`   ⏱️  Tempo de ${r.elapsed}ms confirma fail-fast (não esperou o gateway)`);
  } else {
    console.log(`   ⚠️  Tempo de ${r.elapsed}ms — possível que o circuito não esteja aberto`);
  }
  console.log('');
}

// ──────────────────────────────────────────────────────────────────────────────
// FASE 3: Aguardar reset e verificar HALF_OPEN → OPEN (gateway ainda lento)
// ──────────────────────────────────────────────────────────────────────────────
console.log('─── FASE 3: Aguardando reset do Circuit Breaker (10s)... ───\n');
const resetMs = 10000;

for (let remaining = resetMs / 1000; remaining > 0; remaining--) {
  process.stdout.write(`   ⏳ ${remaining}s restantes...\r`);
  await sleep(1000);
}
console.log('   ⏳ Reset expirado! Testando recovery...              \n');

console.log('📡 Requisição de teste HALF_OPEN (gateway ainda lento → volta para OPEN):');
const rHalfOpen = await post(url, body);
// Com gateway ainda lento (500ms > 200ms), a chamada de teste vai dar timeout
// O circuit breaker detecta a falha e volta para OPEN
check('HALF_OPEN → timeout → OPEN', rHalfOpen, 504);
console.log('');

console.log('⚡ Confirmação: circuito deve estar OPEN novamente (503):');
const rOpenAgain = await post(url, body);
check('OPEN novamente (fail-fast)', rOpenAgain, 503);
console.log('');

// ──────────────────────────────────────────────────────────────────────────────
// SUMÁRIO
// ──────────────────────────────────────────────────────────────────────────────
const total = results.length;
const passed = results.filter(r => r.passed).length;
const failed = total - passed;

console.log('╔══════════════════════════════════════════════════════════╗');
console.log('║                     SUMÁRIO                            ║');
console.log('╠══════════════════════════════════════════════════════════╣');
results.forEach(r => {
  const icon = r.passed ? '✅' : '❌';
  const status = r.passed ? 'PASS' : 'FAIL';
  console.log(`║  ${icon} ${status} │ ${r.name.padEnd(38)} ${String(r.elapsed).padStart(4)}ms ║`);
});
console.log('╠══════════════════════════════════════════════════════════╣');
console.log(`║  Total: ${total}  │  ✅ Passou: ${passed}  │  ❌ Falhou: ${failed}               ║`);
console.log('╚══════════════════════════════════════════════════════════╝\n');

if (failed > 0) {
  process.exit(1);
}
