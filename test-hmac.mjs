/**
 * Script de teste manual para validar a segurança HMAC da API ASA-POS.
 * Execute: node test-hmac.mjs
 * (Com o servidor rodando em npm run dev em outro terminal)
 */
import { createHmac } from 'crypto';

const BASE_URL = 'http://localhost:3000';
const HMAC_SECRET = 'pos_secret_key_change_in_production';

// Contadores do sumário
const results = [];

// Utilitário: gerar assinatura HMAC
function sign(timestamp, body) {
  const payload = `${timestamp}.${JSON.stringify(body)}`;
  return createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');
}

// Utilitário: fazer requisição
async function post(url, body, extraHeaders = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  const correlationId = res.headers.get('x-correlation-id');
  return { status: res.status, data, correlationId };
}

// Utilitário: verificar e registrar resultado do cenário
function check(name, result, expectedStatus, actualStatus) {
  const passed = expectedStatus === actualStatus;
  const icon = passed ? '✅ PASS' : '❌ FAIL';
  const label = passed ? '\x1b[32m' : '\x1b[31m'; // Verde / Vermelho
  const reset = '\x1b[0m';
  console.log(`   ${label}${icon}${reset} → Esperado: ${expectedStatus} | Recebido: ${actualStatus}`);
  if (!passed) {
    console.log(`   📦 Resposta:`, JSON.stringify(result.data, null, 2));
  }
  results.push({ name, passed, expectedStatus, actualStatus });
}

const body = { nsu: '123456', amount: 199.90, terminalId: 'T-1000' };
const url = `${BASE_URL}/v1/pos/transactions/authorize`;

console.log('\n=====================================================');
console.log('         TESTES DE SEGURANÇA HMAC - ASA-POS         ');
console.log('=====================================================\n');

// --- CENÁRIO 1: Sem cabeçalhos de segurança ---
console.log('🔴 Cenário 1: Sem X-Signature e X-Timestamp');
const r1 = await post(url, body);
check('Sem headers de segurança', r1, 401, r1.status);

// --- CENÁRIO 2: Timestamp expirado (replay attack) ---
console.log('\n🔴 Cenário 2: Timestamp expirado (replay attack)');
const oldTs = String(Date.now() - 10 * 60 * 1000);
const r2 = await post(url, body, {
  'X-Timestamp': oldTs,
  'X-Signature': sign(oldTs, body)
});
check('Timestamp expirado', r2, 401, r2.status);

// --- CENÁRIO 3: Assinatura incorreta ---
console.log('\n🔴 Cenário 3: Assinatura inválida');
const ts3 = String(Date.now());
const r3 = await post(url, body, {
  'X-Timestamp': ts3,
  'X-Signature': 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666aaaa1111bbbb2222'
});
check('Assinatura inválida', r3, 401, r3.status);

// --- CENÁRIO 4: Requisição legítima ---
console.log('\n🟢 Cenário 4: Requisição legítima com assinatura correta');
const ts4 = String(Date.now());
const r4 = await post(url, body, {
  'X-Timestamp': ts4,
  'X-Signature': sign(ts4, body),
  'X-Correlation-ID': 'test-run-001'
});
check('Requisição legítima', r4, 200, r4.status);
if (r4.status === 200) {
  console.log(`   📦 Resposta:`, JSON.stringify(r4.data, null, 2));
  console.log(`   🔗 Correlation-ID: ${r4.correlationId}`);
}

// --- CENÁRIO 5: Payload manipulado após assinar ---
console.log('\n🔴 Cenário 5: Payload manipulado após geração da assinatura');
const ts5 = String(Date.now());
const sig5 = sign(ts5, body);                         // assina payload original
const tamperedBody = { ...body, amount: 0.01 };       // altera o valor depois
const r5 = await post(url, tamperedBody, {
  'X-Timestamp': ts5,
  'X-Signature': sig5
});
check('Payload adulterado', r5, 401, r5.status);

// --- SUMÁRIO FINAL ---
const total = results.length;
const passed = results.filter(r => r.passed).length;
const failed = total - passed;

console.log('\n╔═════════════════════════════════════════════════╗');
console.log('║                    SUMÁRIO                     ║');
console.log('╠═════════════════════════════════════════════════╣');
results.forEach(r => {
  const icon = r.passed ? '✅' : '❌';
  const status = r.passed ? 'PASS' : 'FAIL';
  console.log(`║  ${icon} ${status} │ ${r.name.padEnd(36)}║`);
});
console.log('╠═════════════════════════════════════════════════╣');
console.log(`║  Total: ${total}  │  ✅ Passou: ${passed}  │  ❌ Falhou: ${failed}          ║`);
console.log('╚═════════════════════════════════════════════════╝\n');

if (failed > 0) {
  process.exit(1); // código de saída não-zero para pipelines CI/CD
}
